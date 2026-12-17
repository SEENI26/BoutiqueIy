import { Router } from "express";
import { prisma } from "../db.js";
import { requireRoles } from "../auth.js";
import { HttpError, ZERO, dec, money, optInt, optStr, plain } from "../util.js";

const router = Router();

router.get("/customers", async (_req, res) => {
  res.json(plain(await prisma.customer.findMany({ orderBy: { created_at: "desc" } })));
});

router.post("/customers", ...requireRoles("OWNER", "MANAGER", "CASHIER", "SALESPERSON"), async (req, res) => {
  const body = req.body ?? {};
  const name = String(body.name ?? "").trim();
  if (!name) throw new HttpError(400, "Customer name is required");
  const phone = optStr(body.phone);
  if (phone && (await prisma.customer.findFirst({ where: { phone } }))) throw new HttpError(409, "Customer with this phone already exists");
  const row = await prisma.customer.create({
    data: {
      name, phone, gstin: optStr(body.gstin), email: optStr(body.email), address: optStr(body.address),
      alternate_phone: optStr(body.alternate_phone), notes: optStr(body.notes),
    },
  });
  res.json(plain(row));
});

router.get("/suppliers", async (_req, res) => {
  res.json(plain(await prisma.supplier.findMany({ where: { is_active: true }, orderBy: { name: "asc" } })));
});

router.post("/suppliers", ...requireRoles("OWNER", "MANAGER", "INVENTORY_MANAGER"), async (req, res) => {
  const body = req.body ?? {};
  const name = String(body.name ?? "").trim();
  if (!name) throw new HttpError(400, "Supplier name is required");
  const row = await prisma.supplier.create({
    data: { name, phone: optStr(body.phone), email: optStr(body.email), gstin: optStr(body.gstin), address: optStr(body.address) },
  });
  res.json(plain(row));
});

router.get("/variants", async (_req, res) => {
  res.json(plain(await prisma.productVariant.findMany({ orderBy: { id: "desc" } })));
});

router.post("/variants", ...requireRoles("OWNER", "MANAGER", "INVENTORY_MANAGER"), async (req, res) => {
  const body = req.body ?? {};
  const productId = optInt(body.product_id) ?? 0;
  if (!(await prisma.product.findUnique({ where: { id: productId } }))) throw new HttpError(404, "Product not found");
  const sku = String(body.sku ?? "").trim();
  const barcode = optStr(body.barcode);
  if (!sku) throw new HttpError(400, "Variant SKU is required");
  if (await prisma.productVariant.findUnique({ where: { sku } })) throw new HttpError(409, "Variant SKU already exists");
  if (barcode && (await prisma.productVariant.findUnique({ where: { barcode } }))) throw new HttpError(409, "Variant barcode already exists");
  const row = await prisma.productVariant.create({
    data: { product_id: productId, sku, barcode, size: optStr(body.size), colour: optStr(body.colour), stock_qty: dec(body.stock_qty) },
  });
  res.json(plain(row));
});

router.get("/purchases", async (_req, res) => {
  const rows = await prisma.purchase.findMany({ orderBy: { created_at: "desc" } });
  res.json(rows.map((p) => ({
    id: p.id, purchase_number: p.purchase_number, supplier_id: p.supplier_id, purchase_date: p.purchase_date.toISOString(),
    total_amount: p.total_amount.toNumber(), paid_amount: p.paid_amount.toNumber(), status: p.status,
  })));
});

router.post("/purchases", ...requireRoles("OWNER", "MANAGER", "INVENTORY_MANAGER"), async (req, res) => {
  const body = req.body ?? {};
  const items: Array<Record<string, unknown>> = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) throw new HttpError(400, "At least one purchase item is required");
  const user = req.user!;

  const purchase = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const count = await tx.purchase.count();
    const purchase_number = `PUR-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}-${String(count + 1).padStart(5, "0")}`;
    const created = await tx.purchase.create({
      data: { purchase_number, supplier_id: optInt(body.supplier_id), paid_amount: dec(body.paid_amount), status: String(body.status ?? "RECEIVED") },
    });

    let subtotal = ZERO;
    let taxTotal = ZERO;
    for (const line of items) {
      const productId = optInt(line.product_id);
      const product = productId ? await tx.product.findUnique({ where: { id: productId } }) : null;
      if (!product) throw new HttpError(404, `Product ${String(line.product_id)} not found`);
      const quantity = dec(line.quantity);
      const price = dec(line.purchase_price);
      const gst = dec(line.gst_rate, product.gst_rate);
      const lineSubtotal = quantity.mul(price);
      const lineTax = money(lineSubtotal.mul(gst).div(100));
      subtotal = subtotal.add(lineSubtotal);
      taxTotal = taxTotal.add(lineTax);
      await tx.purchaseItem.create({
        data: { purchase_id: created.id, product_id: product.id, quantity, purchase_price: price, tax_amount: lineTax, total_amount: lineSubtotal.add(lineTax) },
      });
      const updated = await tx.product.update({ where: { id: product.id }, data: { stock_qty: { increment: quantity } } });
      await tx.stockMovement.create({
        data: {
          product_id: product.id, quantity_delta: quantity, quantity_before: updated.stock_qty.sub(quantity), quantity_after: updated.stock_qty,
          movement_type: "PURCHASE", reference_type: "PURCHASE", reference_id: String(created.id), reason: "Purchase received", actor: user.username,
        },
      });
    }
    return tx.purchase.update({
      where: { id: created.id },
      data: { subtotal, tax_amount: taxTotal, total_amount: subtotal.add(taxTotal) },
    });
  });

  res.json({ id: purchase.id, purchase_number: purchase.purchase_number, total_amount: purchase.total_amount.toNumber(), status: purchase.status });
});

router.get("/payments", async (_req, res) => {
  const rows = await prisma.payment.findMany({ orderBy: { created_at: "desc" } });
  res.json(rows.map((p) => ({
    id: p.id, party_type: p.party_type, party_id: p.party_id, invoice_type: p.invoice_type, invoice_id: p.invoice_id,
    amount: p.amount.toNumber(), payment_method: p.payment_method, reference: p.reference, created_at: p.created_at.toISOString(),
  })));
});

router.post("/payments", ...requireRoles("OWNER", "MANAGER", "CASHIER"), async (req, res) => {
  const body = req.body ?? {};
  const amount = dec(body.amount);
  if (amount.lessThanOrEqualTo(0)) throw new HttpError(400, "Payment amount must be greater than zero");
  const row = await prisma.payment.create({
    data: {
      party_type: String(body.party_type ?? "CUSTOMER").toUpperCase(), party_id: optInt(body.party_id), invoice_type: optStr(body.invoice_type),
      invoice_id: optInt(body.invoice_id), amount, payment_method: String(body.payment_method ?? "CASH").toUpperCase(),
      reference: optStr(body.reference), note: optStr(body.note),
    },
  });
  res.json({ id: row.id, amount: row.amount.toNumber(), payment_method: row.payment_method });
});

router.get("/expenses", async (_req, res) => {
  const rows = await prisma.expense.findMany({ orderBy: { created_at: "desc" } });
  res.json(rows.map((e) => ({
    id: e.id, expense_date: e.expense_date.toISOString(), category: e.category, amount: e.amount.toNumber(),
    payment_method: e.payment_method, description: e.description,
  })));
});

router.post("/expenses", ...requireRoles("OWNER", "MANAGER"), async (req, res) => {
  const body = req.body ?? {};
  const amount = dec(body.amount);
  if (amount.lessThanOrEqualTo(0)) throw new HttpError(400, "Expense amount must be greater than zero");
  const row = await prisma.expense.create({
    data: {
      category: String(body.category ?? "Other").trim() || "Other", amount, payment_method: String(body.payment_method ?? "CASH").toUpperCase(),
      description: optStr(body.description),
    },
  });
  res.json({ id: row.id, category: row.category, amount: row.amount.toNumber() });
});

router.post("/returns", ...requireRoles("OWNER", "MANAGER", "CASHIER"), async (req, res) => {
  const body = req.body ?? {};
  const saleId = optInt(body.sale_id) ?? 0;
  if (!(await prisma.sale.findUnique({ where: { id: saleId } }))) throw new HttpError(404, "Sale not found");
  const row = await prisma.salesReturn.create({
    data: { sale_id: saleId, reason: optStr(body.reason), status: "PENDING_INSPECTION", refund_amount: dec(body.refund_amount) },
  });
  res.json({ id: row.id, sale_id: row.sale_id, status: row.status, refund_amount: row.refund_amount.toNumber() });
});

export default router;
