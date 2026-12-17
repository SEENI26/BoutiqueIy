# Boutique Management & Billing — Build Notes

## Business scope
Public catalogue + private admin/POS for sarees, kurtis, dresses, tops and women's clothing.

## Implemented MVP flows
1. Admin lists and creates products.
2. Published products are available through public catalogue endpoints.
3. POS adds products by search; scanner input can be entered in the search box and submitted with Enter when it matches barcode/SKU.
4. Checkout sends product IDs and quantities to the API.
5. Backend reads price and GST rate from database, calculates tax, creates invoice and sale item snapshots, and deducts stock in a database transaction.
6. Product enquiry opens WhatsApp click-to-chat.

## GST calculation model
The MVP treats stored selling price as a tax-exclusive taxable price. It calculates tax per line. Same-state supply splits the applicable tax into CGST and SGST; interstate supply uses IGST. The shop's state is configured by `SHOP_STATE`. Before production, support tax-inclusive pricing, discount allocation auditability, place-of-supply validation, invoice series controls and professional GST review.

## Main entities
- Category
- Product
- Customer
- Sale
- SaleItem

## Planned entities for production expansion
- Role, User, Permission
- ProductVariant, ProductImage
- Supplier, Purchase, PurchaseItem
- Inventory, StockMovement, StockAdjustment
- Payment, SalesReturn, SalesReturnItem
- InvoiceSequence, ShopSetting, AuditLog, WhatsAppLog
