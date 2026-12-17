from pydantic import BaseModel, Field, ConfigDict
from typing import Optional

class ProductCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    sku: str = Field(min_length=1, max_length=80)
    category_id: Optional[int] = None
    description: Optional[str] = None
    fabric: Optional[str] = None
    colour: Optional[str] = None
    size: Optional[str] = None
    hsn_code: Optional[str] = None
    cost_price: float = 0
    mrp: float = 0
    selling_price: float = Field(gt=0)
    gst_rate: float = Field(default=5, ge=0, le=100)
    stock_qty: float = Field(default=0, ge=0)
    reorder_level: float = Field(default=1, ge=0)
    barcode: Optional[str] = None
    image_url: Optional[str] = None
    is_published: bool = False

class ProductOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    slug: str
    sku: str
    barcode: Optional[str]
    description: Optional[str]
    fabric: Optional[str]
    colour: Optional[str]
    size: Optional[str]
    hsn_code: Optional[str]
    mrp: float
    selling_price: float
    gst_rate: float
    stock_qty: float
    image_url: Optional[str]
    is_published: bool

class SaleLineIn(BaseModel):
    product_id: int
    quantity: float = Field(gt=0)
    discount_amount: float = Field(default=0, ge=0)

class SaleCreate(BaseModel):
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    place_of_supply: str = "Tamil Nadu"
    payment_method: str = "CASH"
    discount_amount: float = Field(default=0, ge=0)
    items: list[SaleLineIn] = Field(min_length=1)
