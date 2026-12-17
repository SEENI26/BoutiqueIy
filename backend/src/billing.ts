import { Decimal, HttpError, ZERO, money } from "./util.js";

export interface PricedProduct {
  id: number;
  name: string;
  is_active: boolean;
  selling_price: Decimal;
  gst_rate: Decimal;
  stock_qty: Decimal;
}

export interface SaleLineInput {
  product_id: number;
  quantity: number;
  discount_amount: number;
}

export interface BillLine<P extends PricedProduct = PricedProduct> {
  product: P;
  quantity: Decimal;
  gross: Decimal;
  discount: Decimal;
  taxable: Decimal;
  rate: Decimal;
  cgst: Decimal;
  sgst: Decimal;
  igst: Decimal;
  total: Decimal;
}

export interface Bill<P extends PricedProduct = PricedProduct> {
  subtotal: Decimal;
  discount_amount: Decimal;
  taxable_amount: Decimal;
  cgst_amount: Decimal;
  sgst_amount: Decimal;
  igst_amount: Decimal;
  grand_total: Decimal;
  items: BillLine<P>[];
}

/** Same rule as the original backend: interstate unless the place of supply is (part of) the shop's state. */
export function isInterstate(placeOfSupply: string, shopState: string): boolean {
  return !shopState.toLowerCase().includes(placeOfSupply.trim().toLowerCase());
}

function splitTax(line: BillLine, interstate: boolean) {
  const tax = money(line.taxable.mul(line.rate).div(100));
  line.cgst = interstate ? ZERO : money(tax.div(2));
  line.sgst = interstate ? ZERO : tax.sub(line.cgst);
  line.igst = interstate ? tax : ZERO;
  line.total = line.taxable.add(tax);
}

/**
 * Price a cart: per-line discounts, then a bill-level discount shared across lines in proportion
 * to their taxable value, then GST per line (CGST+SGST within the state, IGST otherwise).
 */
export function calculateBill<P extends PricedProduct>(
  lines: SaleLineInput[],
  products: Map<number, P>,
  opts: { placeOfSupply: string; shopState: string; billDiscount: number; checkStock: boolean },
): Bill<P> {
  const interstate = isInterstate(opts.placeOfSupply, opts.shopState);
  const items: BillLine<P>[] = [];

  for (const input of lines) {
    const product = products.get(input.product_id);
    if (!product || !product.is_active) throw new HttpError(404, `Product ${input.product_id} not found`);
    const quantity = new Decimal(input.quantity);
    if (opts.checkStock && product.stock_qty.lessThan(quantity)) {
      throw new HttpError(409, `Insufficient stock for ${product.name}`);
    }
    const gross = money(product.selling_price.mul(quantity));
    const discount = money(input.discount_amount);
    const taxable = Decimal.max(ZERO, gross.sub(discount));
    const line: BillLine<P> = { product, quantity, gross, discount, taxable, rate: product.gst_rate, cgst: ZERO, sgst: ZERO, igst: ZERO, total: ZERO };
    splitTax(line, interstate);
    items.push(line);
  }

  const billDiscount = money(opts.billDiscount);
  const taxableBefore = items.reduce((sum, l) => sum.add(l.taxable), ZERO);
  if (billDiscount.greaterThan(taxableBefore)) throw new HttpError(400, "Bill discount cannot exceed taxable amount");

  if (billDiscount.greaterThan(0)) {
    // Share the bill discount in proportion to each line's taxable value; the last line takes the
    // rounding remainder so the shares add up exactly to the bill discount.
    let allocated = ZERO;
    items.forEach((line, index) => {
      const share = index === items.length - 1
        ? billDiscount.sub(allocated)
        : money(billDiscount.mul(line.taxable).div(taxableBefore));
      allocated = allocated.add(share);
      line.taxable = line.taxable.sub(share);
      splitTax(line, interstate);
    });
  }

  const sum = (pick: (l: BillLine<P>) => Decimal) => items.reduce((acc, l) => acc.add(pick(l)), ZERO);
  const taxable_amount = sum((l) => l.taxable);
  const cgst_amount = sum((l) => l.cgst);
  const sgst_amount = sum((l) => l.sgst);
  const igst_amount = sum((l) => l.igst);
  return {
    subtotal: sum((l) => l.gross),
    discount_amount: billDiscount.add(sum((l) => l.discount)),
    taxable_amount,
    cgst_amount,
    sgst_amount,
    igst_amount,
    grand_total: taxable_amount.add(cgst_amount).add(sgst_amount).add(igst_amount),
    items,
  };
}
