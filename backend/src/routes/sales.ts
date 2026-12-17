import { Router } from "express";
import { z } from "zod";
import { prisma, type Tx } from "../db.js";
import { requireRoles } from "../auth.js";
import { calculateBill } from "../billing.js";
import { HttpError, slugify } from "../util.js";

const router = Router();

const saleInput = z.object({
  customer_name: z.string().nullish().transform((v) => v || null),
  customer_phone: z.string().nullish().transform((v) => v || null),
  place_of_supply: z.string().default("Tamil Nadu"),
  payment_method: z.string().default("CASH"),
  discount_amount: z.number().min(0).default(0),
  items: z.array(z.object({
    product_id: z.number().int(),
    quantity: z.number().gt(0),
    discount_amount: z.number().min(0).default(0),
  })).min(1),
});
type SaleInput = z.infer<typeof saleInput>;

async function priceSale(db: Tx | typeof prisma, input: SaleInput) {
  const ids = [...new Set(input.items.map((i) => i.product_id))];
  const products = await db.product.findMany({ where: { id: { in: ids } } });
  return calculateBill(input.items, new Map(products.map((p) => [p.id, p])), {
    placeOfSupply: input.place_of_supply,
    shopState: process.env.SHOP_STATE || "Tamil Nadu",
    billDiscount: input.discount_amount,
    checkStock: true,
  });
}

function totals(bill: Awaited<ReturnType<typeof priceSale>>) {
  return {
    subtotal: bill.subtotal.toNumber(), discount_amount: bill.discount_amount.toNumber(), taxable_amount: bill.taxable_amount.toNumber(),
    cgst_amount: bill.cgst_amount.toNumber(), sgst_amount: bill.sgst_amount.toNumber(), igst_amount: bill.igst_amount.toNumber(),
    grand_total: bill.grand_total.toNumber(),
  };
}

function monthPrefix(base: string, date = new Date()) {
  return `${base}-${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}`;
}

router.post("/sales/preview", async (req, res) => {
  res.json(totals(await priceSale(prisma, saleInput.parse(req.body))));
});

router.post("/sales", ...requireRoles("OWNER", "MANAGER", "CASHIER", "SALESPERSON"), async (req, res) => {
  const input = saleInput.parse(req.body);
  const user = req.user!;

  const sale = await prisma.$transaction(async (tx) => {
    const bill = await priceSale(tx, input);

    // Atomic per-month invoice counter (INSERT ... ON CONFLICT DO UPDATE).
    const prefix = monthPrefix("BT");
    const sequence = await tx.invoiceSequence.upsert({
      where: { prefix },
      create: { prefix, last_number: 1 },
      update: { last_number: { increment: 1 } },
    });
    const invoice_number = `${prefix}-${String(sequence.last_number).padStart(5, "0")}`;

    const created = await tx.sale.create({
      data: {
        invoice_number, customer_name: input.customer_name, customer_phone: input.customer_phone, place_of_supply: input.place_of_supply,
        ...totals(bill), payment_method: input.payment_method.toUpperCase(),
        items: {
          create: bill.items.map((l) => ({
            product_id: l.product.id, product_name_snapshot: l.product.name, sku_snapshot: l.product.sku, hsn_snapshot: l.product.hsn_code,
            quantity: l.quantity, unit_price: l.product.selling_price, discount_amount: l.discount, taxable_amount: l.taxable,
            gst_rate: l.rate, cgst_amount: l.cgst, sgst_amount: l.sgst, igst_amount: l.igst, total_amount: l.total,
          })),
        },
      },
    });

    for (const line of bill.items) {
      // Deduct stock only if enough is still there, so two tills selling the last piece can't both succeed.
      const updated = await tx.product.updateMany({
        where: { id: line.product.id, stock_qty: { gte: line.quantity } },
        data: { stock_qty: { decrement: line.quantity } },
      });
      if (updated.count === 0) throw new HttpError(409, `Insufficient stock for ${line.product.name}`);
      const after = (await tx.product.findUniqueOrThrow({ where: { id: line.product.id }, select: { stock_qty: true } })).stock_qty;
      await tx.stockMovement.create({
        data: {
          product_id: line.product.id, quantity_delta: line.quantity.neg(), quantity_before: after.add(line.quantity), quantity_after: after,
          movement_type: "SALE", reference_type: "SALE", reference_id: String(created.id), reason: "POS sale", actor: user.username,
        },
      });
    }

    await tx.auditLog.create({
      data: { actor: user.username, action: "SALE_CREATED", entity_type: "Sale", entity_id: String(created.id), details: `Invoice ${invoice_number}; total ${created.grand_total.toFixed(2)}` },
    });
    return created;
  });

  res.json({
    id: sale.id, invoice_number: sale.invoice_number, grand_total: sale.grand_total.toNumber(), taxable_amount: sale.taxable_amount.toNumber(),
    cgst_amount: sale.cgst_amount.toNumber(), sgst_amount: sale.sgst_amount.toNumber(), igst_amount: sale.igst_amount.toNumber(),
    payment_method: sale.payment_method, created_at: sale.created_at.toISOString(),
  });
});

router.get("/sales", async (_req, res) => {
  const rows = await prisma.sale.findMany({ orderBy: { created_at: "desc" }, take: 200 });
  res.json(rows.map((s) => ({
    id: s.id, invoice_number: s.invoice_number, customer_name: s.customer_name, grand_total: s.grand_total.toNumber(),
    payment_method: s.payment_method, created_at: s.created_at.toISOString(),
  })));
});

router.get("/reports/dashboard", async (_req, res) => {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const [sales, products] = await Promise.all([
    prisma.sale.findMany({ where: { created_at: { gte: start, lt: end } }, orderBy: { created_at: "desc" } }),
    prisma.product.findMany({ where: { is_active: true }, select: { stock_qty: true, reorder_level: true } }),
  ]);
  const todaySales = sales.reduce((sum, s) => sum + s.grand_total.toNumber(), 0);
  res.json({
    today_sales: Math.round(todaySales * 100) / 100,
    today_invoices: sales.length,
    product_count: products.length,
    low_stock_count: products.filter((p) => p.stock_qty.lessThanOrEqualTo(p.reorder_level)).length,
    recent_sales: sales.slice(0, 5).map((s) => ({ invoice_number: s.invoice_number, customer_name: s.customer_name, grand_total: s.grand_total.toNumber() })),
  });
});

const DEMO_PRODUCTS = [
  { name: "Kanchipuram Silk Saree", sku: "SAR-0001", category: "Sarees", price: 7999, mrp: 8500, stock: 3, fabric: "Silk", colour: "Maroon" },
  { name: "Cotton Printed Kurti", sku: "KUR-0001", category: "Kurtis", price: 899, mrp: 1199, stock: 12, fabric: "Cotton", colour: "Blue" },
  { name: "Anarkali Dress", sku: "DRS-0001", category: "Dresses", price: 1899, mrp: 2499, stock: 5, fabric: "Rayon", colour: "Green" },
  { name: "Women Casual Top", sku: "TOP-0001", category: "Tops", price: 599, mrp: 799, stock: 10, fabric: "Cotton", colour: "White" },
];

router.post("/seed-demo", ...requireRoles("OWNER", "MANAGER"), async (_req, res) => {
  if (await prisma.product.findFirst({ select: { id: true } })) {
    res.json({ message: "Demo data already exists" });
    return;
  }
  await prisma.$transaction(async (tx) => {
    for (const item of DEMO_PRODUCTS) {
      const slug = slugify(item.category);
      const category = await tx.category.upsert({ where: { slug }, create: { name: item.category, slug }, update: {} });
      await tx.product.create({
        data: {
          name: item.name, slug: slugify(item.name), sku: item.sku, category_id: category.id, selling_price: item.price, mrp: item.mrp,
          gst_rate: 5, stock_qty: item.stock, reorder_level: 2, fabric: item.fabric, colour: item.colour, is_published: true,
          description: `Beautiful ${item.fabric.toLowerCase()} collection piece.`,
        },
      });
    }
  });
  res.json({ message: "Demo products created", count: DEMO_PRODUCTS.length });
});

export default router;
