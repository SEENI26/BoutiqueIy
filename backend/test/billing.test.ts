import { test } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "../src/generated/prisma/client.js";
import { calculateBill, isInterstate } from "../src/billing.js";

const D = (v: number) => new Prisma.Decimal(v);
const products = new Map([
  [1, { id: 1, name: "Saree", is_active: true, selling_price: D(1000), gst_rate: D(5), stock_qty: D(10) }],
  [2, { id: 2, name: "Kurti", is_active: true, selling_price: D(899), gst_rate: D(12), stock_qty: D(1) }],
]);
const opts = { placeOfSupply: "Tamil Nadu", shopState: "Tamil Nadu", billDiscount: 0, checkStock: true };

test("intra-state sale splits GST into CGST + SGST", () => {
  const bill = calculateBill([{ product_id: 1, quantity: 2, discount_amount: 0 }], products, opts);
  assert.equal(bill.subtotal.toNumber(), 2000);
  assert.equal(bill.cgst_amount.toNumber(), 50);
  assert.equal(bill.sgst_amount.toNumber(), 50);
  assert.equal(bill.igst_amount.toNumber(), 0);
  assert.equal(bill.grand_total.toNumber(), 2100);
});

test("inter-state sale charges IGST only", () => {
  const bill = calculateBill([{ product_id: 1, quantity: 1, discount_amount: 0 }], products, { ...opts, placeOfSupply: "Kerala" });
  assert.equal(bill.igst_amount.toNumber(), 50);
  assert.equal(bill.cgst_amount.toNumber() + bill.sgst_amount.toNumber(), 0);
  assert.equal(isInterstate("tamil nadu ", "Tamil Nadu"), false);
});

test("odd paise of tax: SGST takes the remainder so CGST + SGST = tax", () => {
  // 899 * 12% = 107.88 -> 53.94 + 53.94; 1 * 999.99 @5% = 50.00 (rounded)
  const bill = calculateBill([{ product_id: 2, quantity: 1, discount_amount: 0.01 }], products, opts);
  const tax = bill.cgst_amount.add(bill.sgst_amount);
  assert.equal(tax.toNumber(), Math.round(898.99 * 12) / 100);
  assert.equal(bill.grand_total.toNumber(), bill.taxable_amount.add(tax).toNumber());
});

test("bill discount is shared across lines and adds up exactly", () => {
  const bill = calculateBill(
    [{ product_id: 1, quantity: 1, discount_amount: 0 }, { product_id: 2, quantity: 1, discount_amount: 0 }],
    products,
    { ...opts, billDiscount: 100 },
  );
  assert.equal(bill.taxable_amount.toNumber(), 1000 + 899 - 100);
  assert.equal(bill.discount_amount.toNumber(), 100);
});

test("rejects too much discount, missing products and short stock", () => {
  assert.throws(() => calculateBill([{ product_id: 1, quantity: 1, discount_amount: 0 }], products, { ...opts, billDiscount: 5000 }), /cannot exceed/);
  assert.throws(() => calculateBill([{ product_id: 99, quantity: 1, discount_amount: 0 }], products, opts), /not found/);
  assert.throws(() => calculateBill([{ product_id: 2, quantity: 2, discount_amount: 0 }], products, opts), /Insufficient stock/);
});
