from datetime import datetime
from typing import Optional
from sqlalchemy import String, Boolean, DateTime, ForeignKey, Numeric, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from .database import Base

class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    full_name: Mapped[str] = mapped_column(String(150))
    role: Mapped[str] = mapped_column(String(30), default="CASHIER", index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[int] = mapped_column(primary_key=True)
    actor: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    action: Mapped[str] = mapped_column(String(100), index=True)
    entity_type: Mapped[str] = mapped_column(String(80), index=True)
    entity_id: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    details: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class StockMovement(Base):
    __tablename__ = "stock_movements"
    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    quantity_delta: Mapped[float] = mapped_column(Numeric(12,3))
    quantity_before: Mapped[float] = mapped_column(Numeric(12,3))
    quantity_after: Mapped[float] = mapped_column(Numeric(12,3))
    movement_type: Mapped[str] = mapped_column(String(30), index=True)
    reference_type: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    reference_id: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    reason: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    actor: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class InvoiceSequence(Base):
    __tablename__ = "invoice_sequences"
    id: Mapped[int] = mapped_column(primary_key=True)
    prefix: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    last_number: Mapped[int] = mapped_column(default=0)

class ShopSettings(Base):
    __tablename__ = "shop_settings"
    id: Mapped[int] = mapped_column(primary_key=True)
    shop_name: Mapped[str] = mapped_column(String(150), default="Boutique")
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    phone: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    email: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    gstin: Mapped[Optional[str]] = mapped_column(String(15), nullable=True)
    state: Mapped[str] = mapped_column(String(100), default="Tamil Nadu")
    invoice_prefix: Mapped[str] = mapped_column(String(20), default="BT")
    invoice_footer: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    currency: Mapped[str] = mapped_column(String(10), default="INR")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class Category(Base):
    __tablename__ = "categories"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True, index=True)
    slug: Mapped[str] = mapped_column(String(120), unique=True, index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

class ProductVariant(Base):
    __tablename__ = "product_variants"
    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    sku: Mapped[str] = mapped_column(String(100), unique=True, index=True)
    barcode: Mapped[Optional[str]] = mapped_column(String(100), unique=True, nullable=True, index=True)
    size: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    colour: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    stock_qty: Mapped[float] = mapped_column(Numeric(12,3), default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

class Product(Base):
    __tablename__ = "products"
    id: Mapped[int] = mapped_column(primary_key=True)
    category_id: Mapped[Optional[int]] = mapped_column(ForeignKey("categories.id"), nullable=True)
    name: Mapped[str] = mapped_column(String(200), index=True)
    slug: Mapped[str] = mapped_column(String(220), unique=True, index=True)
    sku: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    barcode: Mapped[Optional[str]] = mapped_column(String(100), unique=True, nullable=True, index=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    fabric: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    colour: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    size: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    hsn_code: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    cost_price: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    mrp: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    selling_price: Mapped[float] = mapped_column(Numeric(12,2))
    gst_rate: Mapped[float] = mapped_column(Numeric(5,2), default=5)
    stock_qty: Mapped[float] = mapped_column(Numeric(12,3), default=0)
    reorder_level: Mapped[float] = mapped_column(Numeric(12,3), default=1)
    image_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    is_published: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    category = relationship("Category")

class Customer(Base):
    __tablename__ = "customers"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(150))
    phone: Mapped[Optional[str]] = mapped_column(String(20), nullable=True, index=True)
    gstin: Mapped[Optional[str]] = mapped_column(String(15), nullable=True)
    email: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    alternate_phone: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class Sale(Base):
    __tablename__ = "sales"
    id: Mapped[int] = mapped_column(primary_key=True)
    invoice_number: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    customer_id: Mapped[Optional[int]] = mapped_column(ForeignKey("customers.id"), nullable=True)
    customer_name: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    customer_phone: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    place_of_supply: Mapped[str] = mapped_column(String(100), default="Tamil Nadu")
    subtotal: Mapped[float] = mapped_column(Numeric(12,2))
    discount_amount: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    taxable_amount: Mapped[float] = mapped_column(Numeric(12,2))
    cgst_amount: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    sgst_amount: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    igst_amount: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    grand_total: Mapped[float] = mapped_column(Numeric(12,2))
    payment_method: Mapped[str] = mapped_column(String(30), default="CASH")
    payment_status: Mapped[str] = mapped_column(String(30), default="PAID")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    items = relationship("SaleItem", back_populates="sale", cascade="all, delete-orphan")

class SaleItem(Base):
    __tablename__ = "sale_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    sale_id: Mapped[int] = mapped_column(ForeignKey("sales.id"))
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    product_name_snapshot: Mapped[str] = mapped_column(String(200))
    sku_snapshot: Mapped[str] = mapped_column(String(80))
    hsn_snapshot: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    quantity: Mapped[float] = mapped_column(Numeric(12,3))
    unit_price: Mapped[float] = mapped_column(Numeric(12,2))
    discount_amount: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    taxable_amount: Mapped[float] = mapped_column(Numeric(12,2))
    gst_rate: Mapped[float] = mapped_column(Numeric(5,2))
    cgst_amount: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    sgst_amount: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    igst_amount: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    total_amount: Mapped[float] = mapped_column(Numeric(12,2))
    sale = relationship("Sale", back_populates="items")

class Supplier(Base):
    __tablename__ = "suppliers"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(150), index=True)
    phone: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    email: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    gstin: Mapped[Optional[str]] = mapped_column(String(15), nullable=True)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class Purchase(Base):
    __tablename__ = "purchases"
    id: Mapped[int] = mapped_column(primary_key=True)
    purchase_number: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    supplier_id: Mapped[Optional[int]] = mapped_column(ForeignKey("suppliers.id"), nullable=True)
    purchase_date: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    subtotal: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    tax_amount: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    total_amount: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    paid_amount: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    status: Mapped[str] = mapped_column(String(30), default="DRAFT")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class PurchaseItem(Base):
    __tablename__ = "purchase_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    purchase_id: Mapped[int] = mapped_column(ForeignKey("purchases.id"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    quantity: Mapped[float] = mapped_column(Numeric(12,3))
    purchase_price: Mapped[float] = mapped_column(Numeric(12,2))
    tax_amount: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    total_amount: Mapped[float] = mapped_column(Numeric(12,2))

class Payment(Base):
    __tablename__ = "payments"
    id: Mapped[int] = mapped_column(primary_key=True)
    party_type: Mapped[str] = mapped_column(String(20), index=True)
    party_id: Mapped[Optional[int]] = mapped_column(nullable=True)
    invoice_type: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    invoice_id: Mapped[Optional[int]] = mapped_column(nullable=True)
    amount: Mapped[float] = mapped_column(Numeric(12,2))
    payment_method: Mapped[str] = mapped_column(String(30), default="CASH")
    reference: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class Expense(Base):
    __tablename__ = "expenses"
    id: Mapped[int] = mapped_column(primary_key=True)
    expense_date: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    category: Mapped[str] = mapped_column(String(50), index=True)
    amount: Mapped[float] = mapped_column(Numeric(12,2))
    payment_method: Mapped[str] = mapped_column(String(30), default="CASH")
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class SalesReturn(Base):
    __tablename__ = "sales_returns"
    id: Mapped[int] = mapped_column(primary_key=True)
    sale_id: Mapped[int] = mapped_column(ForeignKey("sales.id"), index=True)
    reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(30), default="PENDING_INSPECTION")
    refund_amount: Mapped[float] = mapped_column(Numeric(12,2), default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
