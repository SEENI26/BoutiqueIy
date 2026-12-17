import os, re, hashlib, secrets, base64, shutil, sqlite3, tempfile
from decimal import Decimal, ROUND_HALF_UP
from datetime import datetime
from datetime import timedelta
from fastapi import FastAPI, Depends, HTTPException, Query, status, UploadFile, File
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session
from sqlalchemy import select, func
from jose import JWTError, jwt
import httpx
from .database import Base, engine, get_db, DATABASE_URL
from . import models, schemas

Base.metadata.create_all(bind=engine)
app = FastAPI(title="Boutique Management API", version="1.0.0", description="Public catalogue, POS billing and inventory API")
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:5173").split(","), allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

# Vercel's filesystem is read-only except /tmp; real image storage there is Vercel Blob.
UPLOAD_DIR = "/tmp/uploads" if os.getenv("VERCEL") else os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "uploads"))
os.makedirs(UPLOAD_DIR, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")

bearer_scheme = HTTPBearer(auto_error=False)
JWT_ALGORITHM = "HS256"

def password_hash(password):
    salt = secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 120000)
    return "pbkdf2_sha256$120000$" + base64.b64encode(salt).decode() + "$" + base64.b64encode(derived).decode()

def verify_password(password, encoded):
    try:
        _, rounds, salt_b64, hash_b64 = encoded.split("$", 3)
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(hash_b64)
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, int(rounds))
        return secrets.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False

def create_access_token(subject):
    expires = datetime.utcnow() + timedelta(minutes=int(os.getenv("ACCESS_TOKEN_MINUTES", "60")))
    return jwt.encode({"sub": subject, "exp": expires}, os.getenv("SECRET_KEY", "change-this-secret"), algorithm=JWT_ALGORITHM)

def current_user(credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme), db: Session = Depends(get_db)):
    if not credentials:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Authentication required")
    try:
        payload = jwt.decode(credentials.credentials, os.getenv("SECRET_KEY", "change-this-secret"), algorithms=[JWT_ALGORITHM])
        username = payload.get("sub")
    except JWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token")
    user = db.scalar(select(models.User).where(models.User.username == username, models.User.is_active == True))
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or inactive user")
    return user

def require_roles(*roles):
    def guard(user=Depends(current_user)):
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Insufficient permission")
        return user
    return guard

@app.post("/api/v1/uploads/product-image")
async def upload_product_image(file: UploadFile = File(...), user=Depends(require_roles("OWNER","MANAGER","INVENTORY_MANAGER"))):
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(400, "Only image files are allowed")
    extension=os.path.splitext(file.filename or "")[1].lower()
    if extension not in {".jpg",".jpeg",".png",".webp",".gif"}:
        raise HTTPException(400, "Unsupported image format")
    filename=f"{secrets.token_hex(16)}{extension}"
    blob_token=os.getenv("BLOB_READ_WRITE_TOKEN")
    if blob_token:
        response=httpx.put(f"https://blob.vercel-storage.com/products/{filename}", content=await file.read(), headers={"authorization": f"Bearer {blob_token}", "x-api-version": "7", "x-content-type": file.content_type}, timeout=30)
        if response.status_code >= 400:
            raise HTTPException(502, "Image upload to storage failed")
        return {"url": response.json()["url"]}
    path=os.path.join(UPLOAD_DIR, filename)
    with open(path,"wb") as target:
        shutil.copyfileobj(file.file,target)
    public_base=os.getenv("PUBLIC_API_BASE","http://localhost:8000")
    return {"url":f"{public_base}/uploads/{filename}"}

@app.on_event("startup")
def bootstrap_admin():
    if sqlite_database_path() and os.path.isfile(sqlite_database_path()):
        connection=sqlite3.connect(sqlite_database_path())
        columns={row[1] for row in connection.execute("PRAGMA table_info(customers)").fetchall()}
        for name,type_name in (("email","VARCHAR(150)"),("address","TEXT"),("alternate_phone","VARCHAR(20)"),("notes","TEXT"),("created_at","DATETIME")):
            if name not in columns:
                connection.execute(f"ALTER TABLE customers ADD COLUMN {name} {type_name}")
        connection.commit(); connection.close()
    db = next(get_db())
    try:
        if not db.scalar(select(models.User).limit(1)):
            db.add(models.User(username=os.getenv("BOOTSTRAP_ADMIN_USERNAME", "admin"), password_hash=password_hash(os.getenv("BOOTSTRAP_ADMIN_PASSWORD", "admin123")), full_name="Store Administrator", role="OWNER"))
            db.commit()
    finally:
        db.close()

@app.post("/api/v1/auth/login")
def login(payload: dict, db: Session = Depends(get_db)):
    username = str(payload.get("username", "")).strip()
    password = str(payload.get("password", ""))
    user = db.scalar(select(models.User).where(models.User.username == username, models.User.is_active == True))
    if not user or not verify_password(password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid username or password")
    return {"access_token": create_access_token(user.username), "token_type": "bearer", "username": user.username, "role": user.role}

@app.get("/api/v1/auth/me")
def me(user=Depends(current_user)):
    return {"username": user.username, "full_name": user.full_name, "role": user.role}

@app.post("/api/v1/auth/change-password")
def change_password(payload: dict, user=Depends(current_user), db: Session = Depends(get_db)):
    current_password=str(payload.get("current_password", ""))
    new_password=str(payload.get("new_password", ""))
    if not verify_password(current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is incorrect")
    if len(new_password) < 8:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "New password must be at least 8 characters")
    user.password_hash=password_hash(new_password)
    db.add(models.AuditLog(actor=user.username, action="PASSWORD_CHANGED", entity_type="User", entity_id=str(user.id), details="Password changed"))
    db.commit()
    return {"message":"Password changed successfully"}

@app.get("/api/v1/settings")
def get_settings(user=Depends(current_user), db: Session = Depends(get_db)):
    settings=db.scalar(select(models.ShopSettings).limit(1))
    if not settings:
        settings=models.ShopSettings(shop_name=os.getenv("SHOP_NAME","Boutique"), gstin=os.getenv("SHOP_GSTIN",""), state=os.getenv("SHOP_STATE","Tamil Nadu"))
        db.add(settings); db.commit(); db.refresh(settings)
    return {"shop_name":settings.shop_name,"address":settings.address or "","phone":settings.phone or "","email":settings.email or "","gstin":settings.gstin or "","state":settings.state,"invoice_prefix":settings.invoice_prefix,"invoice_footer":settings.invoice_footer or "","currency":settings.currency}

@app.put("/api/v1/settings")
def update_settings(payload: dict, user=Depends(require_roles("OWNER","MANAGER")), db: Session = Depends(get_db)):
    settings=db.scalar(select(models.ShopSettings).limit(1))
    if not settings:
        settings=models.ShopSettings(); db.add(settings); db.flush()
    for field in ("shop_name","address","phone","email","gstin","state","invoice_prefix","invoice_footer","currency"):
        if field in payload:
            setattr(settings, field, str(payload[field]).strip())
    settings.updated_at=datetime.utcnow()
    db.add(models.AuditLog(actor=user.username, action="SETTINGS_UPDATED", entity_type="ShopSettings", entity_id=str(settings.id), details="Shop settings updated"))
    db.commit(); db.refresh(settings)
    return {"shop_name":settings.shop_name,"address":settings.address or "","phone":settings.phone or "","email":settings.email or "","gstin":settings.gstin or "","state":settings.state,"invoice_prefix":settings.invoice_prefix,"invoice_footer":settings.invoice_footer or "","currency":settings.currency}

def sqlite_database_path():
    url=DATABASE_URL
    if not url.startswith("sqlite:///"):
        return None
    path=url[len("sqlite:///"):]
    return path if os.path.isabs(path) else os.path.abspath(path)

@app.get("/api/v1/admin/backup")
def backup_database(user=Depends(require_roles("OWNER"))):
    path=sqlite_database_path()
    if not path or not os.path.isfile(path):
        raise HTTPException(400, "Backup is available only for the configured SQLite database")
    backup=os.path.join(tempfile.gettempdir(), f"boutique-{datetime.utcnow().strftime('%Y%m%d-%H%M%S')}.db")
    shutil.copy2(path, backup)
    return FileResponse(backup, filename=os.path.basename(backup), media_type="application/octet-stream")

@app.post("/api/v1/admin/restore")
async def restore_database(file: UploadFile = File(...), user=Depends(require_roles("OWNER")), db: Session = Depends(get_db)):
    path=sqlite_database_path()
    if not path:
        raise HTTPException(400, "Restore is available only for the configured SQLite database")
    uploaded=tempfile.NamedTemporaryFile(delete=False,suffix=".db")
    try:
        uploaded.write(await file.read())
        uploaded.close()
        connection=sqlite3.connect(uploaded.name)
        connection.execute("PRAGMA integrity_check").fetchone()
        connection.close()
        engine.dispose()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        shutil.copy2(uploaded.name, path)
        db.close()
        engine.dispose()
    finally:
        os.unlink(uploaded.name)
    return {"message":"Database restored. Restart the application before continuing."}

def money(value):
    return Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

def slugify(value):
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")

@app.get("/api/v1/health")
def health():
    return {"status": "ok", "service": "boutique-api"}

@app.get("/api/v1/categories")
def categories(db: Session = Depends(get_db)):
    return db.scalars(select(models.Category).where(models.Category.is_active == True).order_by(models.Category.name)).all()

@app.post("/api/v1/categories")
def create_category(payload: dict, db: Session = Depends(get_db), user=Depends(require_roles("OWNER", "MANAGER", "INVENTORY_MANAGER"))):
    name = str(payload.get("name", "")).strip()
    if not name: raise HTTPException(400, "Category name is required")
    slug = slugify(name)
    if db.scalar(select(models.Category).where(models.Category.slug == slug)): raise HTTPException(409, "Category already exists")
    row = models.Category(name=name, slug=slug)
    db.add(row); db.commit(); db.refresh(row)
    return row

@app.get("/api/v1/products", response_model=list[schemas.ProductOut])
def list_products(q: str | None = None, db: Session = Depends(get_db)):
    stmt = select(models.Product).where(models.Product.is_active == True).order_by(models.Product.created_at.desc())
    if q: stmt = stmt.where(models.Product.name.ilike(f"%{q}%") | models.Product.sku.ilike(f"%{q}%"))
    return db.scalars(stmt).all()

@app.post("/api/v1/products", response_model=schemas.ProductOut)
def create_product(payload: schemas.ProductCreate, db: Session = Depends(get_db), user=Depends(require_roles("OWNER", "MANAGER", "INVENTORY_MANAGER"))):
    if db.scalar(select(models.Product).where(models.Product.sku == payload.sku)): raise HTTPException(409, "SKU already exists")
    if payload.barcode and db.scalar(select(models.Product).where(models.Product.barcode == payload.barcode)): raise HTTPException(409, "Barcode already exists")
    slug = slugify(payload.name)
    if db.scalar(select(models.Product).where(models.Product.slug == slug)): slug = f"{slug}-{payload.sku.lower()}"
    row = models.Product(**payload.model_dump(), slug=slug)
    db.add(row); db.commit(); db.refresh(row)
    return row

@app.put("/api/v1/products/{product_id}", response_model=schemas.ProductOut)
def update_product(product_id: int, payload: schemas.ProductCreate, db: Session = Depends(get_db), user=Depends(require_roles("OWNER", "MANAGER", "INVENTORY_MANAGER"))):
    row = db.get(models.Product, product_id)
    if not row: raise HTTPException(404, "Product not found")
    for key, value in payload.model_dump().items(): setattr(row, key, value)
    db.commit(); db.refresh(row); return row

@app.delete("/api/v1/products/{product_id}")
def deactivate_product(product_id: int, db: Session = Depends(get_db), user=Depends(require_roles("OWNER", "MANAGER", "INVENTORY_MANAGER"))):
    row = db.get(models.Product, product_id)
    if not row: raise HTTPException(404, "Product not found")
    row.is_active = False; row.is_published = False; db.commit()
    return {"message": "Product deactivated"}

@app.get("/api/v1/products/barcode/{code}", response_model=schemas.ProductOut)
def barcode_lookup(code: str, db: Session = Depends(get_db)):
    row = db.scalar(select(models.Product).where(models.Product.barcode == code, models.Product.is_active == True))
    if not row: raise HTTPException(404, "Barcode not found")
    return row

@app.get("/api/v1/public/home")
def public_home(db: Session = Depends(get_db)):
    products = db.scalars(select(models.Product).where(models.Product.is_published == True, models.Product.is_active == True).order_by(models.Product.created_at.desc()).limit(8)).all()
    cats = db.scalars(select(models.Category).where(models.Category.is_active == True)).all()
    return {"shop_name": os.getenv("SHOP_NAME", "Boutique"), "categories": [{"id": c.id, "name": c.name, "slug": c.slug} for c in cats], "featured_products": [public_product(p) for p in products]}

def public_product(p):
    return {"id": p.id, "name": p.name, "slug": p.slug, "sku": p.sku, "description": p.description, "fabric": p.fabric, "colour": p.colour, "size": p.size, "mrp": float(p.mrp), "selling_price": float(p.selling_price), "image_url": p.image_url, "in_stock": float(p.stock_qty) > 0}

@app.get("/api/v1/public/products")
def public_products(q: str | None = None, category_id: int | None = None, db: Session = Depends(get_db)):
    stmt = select(models.Product).where(models.Product.is_published == True, models.Product.is_active == True)
    if q: stmt = stmt.where(models.Product.name.ilike(f"%{q}%") | models.Product.sku.ilike(f"%{q}%"))
    if category_id: stmt = stmt.where(models.Product.category_id == category_id)
    return [public_product(p) for p in db.scalars(stmt.order_by(models.Product.created_at.desc())).all()]

@app.get("/api/v1/public/products/{slug}")
def public_product_detail(slug: str, db: Session = Depends(get_db)):
    p = db.scalar(select(models.Product).where(models.Product.slug == slug, models.Product.is_published == True, models.Product.is_active == True))
    if not p: raise HTTPException(404, "Product not found")
    return public_product(p)

@app.post("/api/v1/sales/preview")
def sale_preview(payload: schemas.SaleCreate, db: Session = Depends(get_db)):
    result = calculate_sale(payload, db, check_stock=True)
    result.pop("items", None)
    return result

def calculate_sale(payload, db, check_stock=True):
    lines=[]; subtotal=Decimal("0.00"); cgst=Decimal("0.00"); sgst=Decimal("0.00"); igst=Decimal("0.00"); taxable_total=Decimal("0.00")
    interstate = payload.place_of_supply.strip().lower() not in os.getenv("SHOP_STATE", "Tamil Nadu").lower()
    for line in payload.items:
        product=db.get(models.Product, line.product_id)
        if not product or not product.is_active: raise HTTPException(404, f"Product {line.product_id} not found")
        qty=Decimal(str(line.quantity))
        if check_stock and Decimal(str(product.stock_qty)) < qty: raise HTTPException(409, f"Insufficient stock for {product.name}")
        gross=money(Decimal(str(product.selling_price))*qty)
        discount=money(line.discount_amount)
        taxable=max(Decimal("0.00"), gross-discount)
        rate=Decimal(str(product.gst_rate)); tax=money(taxable*rate/100)
        line_cgst=Decimal("0.00") if interstate else money(tax/2)
        line_sgst=Decimal("0.00") if interstate else tax-line_cgst
        line_igst=tax if interstate else Decimal("0.00")
        total=taxable+tax
        subtotal+=gross; taxable_total+=taxable; cgst+=line_cgst; sgst+=line_sgst; igst+=line_igst
        lines.append({"product":product,"quantity":qty,"gross":gross,"discount":discount,"taxable":taxable,"rate":rate,"cgst":line_cgst,"sgst":line_sgst,"igst":line_igst,"total":total})
    bill_discount=money(payload.discount_amount)
    if bill_discount > taxable_total: raise HTTPException(400, "Bill discount cannot exceed taxable amount")
    # Allocate bill-level discount proportionally and recompute tax per line for correct tax treatment.
    if bill_discount:
        cgst=sgst=igst=taxable_total=Decimal("0.00")
        for item in lines:
            allocation=money(bill_discount*item["taxable"]/sum(x["taxable"] for x in lines)) if sum(x["taxable"] for x in lines) else Decimal("0.00")
            item["taxable"]-=allocation
            tax=money(item["taxable"]*item["rate"]/100)
            item["cgst"]=Decimal("0.00") if interstate else money(tax/2)
            item["sgst"]=Decimal("0.00") if interstate else tax-item["cgst"]
            item["igst"]=tax if interstate else Decimal("0.00")
            item["total"]=item["taxable"]+tax
            taxable_total+=item["taxable"]; cgst+=item["cgst"]; sgst+=item["sgst"]; igst+=item["igst"]
    total=taxable_total+cgst+sgst+igst
    return {"subtotal":float(subtotal),"discount_amount":float(bill_discount+sum(x["discount"] for x in lines)),"taxable_amount":float(taxable_total),"cgst_amount":float(cgst),"sgst_amount":float(sgst),"igst_amount":float(igst),"grand_total":float(total),"items":lines}

@app.post("/api/v1/sales")
def create_sale(payload: schemas.SaleCreate, db: Session = Depends(get_db), user=Depends(require_roles("OWNER", "MANAGER", "CASHIER", "SALESPERSON"))):
    try:
        result=calculate_sale(payload, db, check_stock=True)
        prefix=f"BT-{datetime.now().strftime('%Y%m')}"
        sequence=db.scalar(select(models.InvoiceSequence).where(models.InvoiceSequence.prefix == prefix).with_for_update())
        if not sequence:
            sequence=models.InvoiceSequence(prefix=prefix,last_number=0)
            db.add(sequence); db.flush()
        sequence.last_number += 1
        invoice=f"{prefix}-{sequence.last_number:05d}"
        sale=models.Sale(invoice_number=invoice, customer_name=payload.customer_name, customer_phone=payload.customer_phone, place_of_supply=payload.place_of_supply, subtotal=result["subtotal"], discount_amount=result["discount_amount"], taxable_amount=result["taxable_amount"], cgst_amount=result["cgst_amount"], sgst_amount=result["sgst_amount"], igst_amount=result["igst_amount"], grand_total=result["grand_total"], payment_method=payload.payment_method.upper())
        db.add(sale); db.flush()
        for item in result["items"]:
            product=item["product"]
            before=Decimal(str(product.stock_qty))
            product.stock_qty=Decimal(str(product.stock_qty))-item["quantity"]
            db.add(models.StockMovement(product_id=product.id, quantity_delta=-item["quantity"], quantity_before=before, quantity_after=product.stock_qty, movement_type="SALE", reference_type="SALE", reference_id=str(sale.id), reason="POS sale", actor=user.username))
            sale.items.append(models.SaleItem(product_id=product.id, product_name_snapshot=product.name, sku_snapshot=product.sku, hsn_snapshot=product.hsn_code, quantity=item["quantity"], unit_price=product.selling_price, discount_amount=item["discount"], taxable_amount=item["taxable"], gst_rate=item["rate"], cgst_amount=item["cgst"], sgst_amount=item["sgst"], igst_amount=item["igst"], total_amount=item["total"]))
        db.add(models.AuditLog(actor=user.username, action="SALE_CREATED", entity_type="Sale", entity_id=str(sale.id), details=f"Invoice {invoice}; total {sale.grand_total}"))
        db.commit(); db.refresh(sale)
        return {"id":sale.id,"invoice_number":sale.invoice_number,"grand_total":float(sale.grand_total),"taxable_amount":float(sale.taxable_amount),"cgst_amount":float(sale.cgst_amount),"sgst_amount":float(sale.sgst_amount),"igst_amount":float(sale.igst_amount),"payment_method":sale.payment_method,"created_at":sale.created_at.isoformat()}
    except HTTPException:
        db.rollback(); raise
    except Exception as exc:
        db.rollback(); raise HTTPException(500, "Sale could not be created") from exc

@app.get("/api/v1/sales")
def sales_history(db: Session = Depends(get_db)):
    rows=db.scalars(select(models.Sale).order_by(models.Sale.created_at.desc()).limit(200)).all()
    return [{"id":s.id,"invoice_number":s.invoice_number,"customer_name":s.customer_name,"grand_total":float(s.grand_total),"payment_method":s.payment_method,"created_at":s.created_at.isoformat()} for s in rows]

@app.get("/api/v1/reports/dashboard")
def dashboard(db: Session = Depends(get_db)):
    today=datetime.utcnow().date()
    sales=db.scalars(select(models.Sale).where(func.date(models.Sale.created_at)==str(today))).all()
    products=db.scalars(select(models.Product).where(models.Product.is_active==True)).all()
    return {"today_sales":round(sum(float(s.grand_total) for s in sales),2),"today_invoices":len(sales),"product_count":len(products),"low_stock_count":sum(1 for p in products if float(p.stock_qty)<=float(p.reorder_level)),"recent_sales":[{"invoice_number":s.invoice_number,"customer_name":s.customer_name,"grand_total":float(s.grand_total)} for s in sales[-5:][::-1]]}

@app.post("/api/v1/seed-demo")
def seed_demo(db: Session = Depends(get_db), user=Depends(require_roles("OWNER", "MANAGER"))):
    if db.scalar(select(models.Product.id).limit(1)): return {"message":"Demo data already exists"}
    categories=[]
    for name in ["Sarees","Kurtis","Dresses","Tops"]:
        c=models.Category(name=name,slug=slugify(name)); db.add(c); categories.append(c)
    db.flush()
    demo=[("Kanchipuram Silk Saree","SAR-0001",0,7999,8500,5,3,"Silk","Maroon"),("Cotton Printed Kurti","KUR-0001",1,899,1199,5,12,"Cotton","Blue"),("Anarkali Dress","DRS-0001",2,1899,2499,5,5,"Rayon","Green"),("Women Casual Top","TOP-0001",3,599,799,5,10,"Cotton","White")]
    for name,sku,ci,price,mrp,rate,stock,fabric,colour in demo:
        db.add(models.Product(name=name,slug=slugify(name),sku=sku,category_id=categories[ci].id,selling_price=price,mrp=mrp,gst_rate=rate,stock_qty=stock,reorder_level=2,fabric=fabric,colour=colour,is_published=True,description=f"Beautiful {fabric.lower()} collection piece."))
    db.commit(); return {"message":"Demo products created","count":len(demo)}

# P1 ERP foundations
@app.get("/api/v1/customers")
def customers(db: Session = Depends(get_db)):
    return db.scalars(select(models.Customer).order_by(models.Customer.created_at.desc())).all()

@app.post("/api/v1/customers")
def create_customer(payload: dict, db: Session = Depends(get_db), user=Depends(require_roles("OWNER","MANAGER","CASHIER","SALESPERSON"))):
    name=str(payload.get("name","")).strip()
    if not name: raise HTTPException(400,"Customer name is required")
    phone=str(payload.get("phone","")).strip() or None
    if phone and db.scalar(select(models.Customer).where(models.Customer.phone==phone)):
        raise HTTPException(409,"Customer with this phone already exists")
    row=models.Customer(name=name,phone=phone,gstin=payload.get("gstin") or None,email=payload.get("email") or None,address=payload.get("address") or None,alternate_phone=payload.get("alternate_phone") or None,notes=payload.get("notes") or None)
    db.add(row); db.commit(); db.refresh(row)
    return row

@app.get("/api/v1/suppliers")
def suppliers(db: Session = Depends(get_db)):
    return db.scalars(select(models.Supplier).where(models.Supplier.is_active == True).order_by(models.Supplier.name)).all()

@app.post("/api/v1/suppliers")
def create_supplier(payload: dict, db: Session = Depends(get_db), user=Depends(require_roles("OWNER","MANAGER","INVENTORY_MANAGER"))):
    name=str(payload.get("name","")).strip()
    if not name: raise HTTPException(400,"Supplier name is required")
    row=models.Supplier(name=name,phone=payload.get("phone"),email=payload.get("email"),gstin=payload.get("gstin"),address=payload.get("address"))
    db.add(row); db.commit(); db.refresh(row)
    return row

@app.get("/api/v1/variants")
def variants(db: Session = Depends(get_db)):
    return db.scalars(select(models.ProductVariant).order_by(models.ProductVariant.id.desc())).all()

@app.post("/api/v1/variants")
def create_variant(payload: dict, db: Session = Depends(get_db), user=Depends(require_roles("OWNER","MANAGER","INVENTORY_MANAGER"))):
    product_id=int(payload.get("product_id",0))
    if not db.get(models.Product,product_id): raise HTTPException(404,"Product not found")
    sku=str(payload.get("sku","")).strip()
    barcode=str(payload.get("barcode","")).strip() or None
    if not sku: raise HTTPException(400,"Variant SKU is required")
    if db.scalar(select(models.ProductVariant).where(models.ProductVariant.sku==sku)): raise HTTPException(409,"Variant SKU already exists")
    if barcode and db.scalar(select(models.ProductVariant).where(models.ProductVariant.barcode==barcode)): raise HTTPException(409,"Variant barcode already exists")
    row=models.ProductVariant(product_id=product_id,sku=sku,barcode=barcode,size=payload.get("size"),colour=payload.get("colour"),stock_qty=Decimal(str(payload.get("stock_qty",0))))
    db.add(row); db.commit(); db.refresh(row)
    return row

@app.get("/api/v1/purchases")
def purchases(db: Session = Depends(get_db)):
    rows=db.scalars(select(models.Purchase).order_by(models.Purchase.created_at.desc())).all()
    return [{"id":p.id,"purchase_number":p.purchase_number,"supplier_id":p.supplier_id,"purchase_date":p.purchase_date.isoformat(),"total_amount":float(p.total_amount),"paid_amount":float(p.paid_amount),"status":p.status} for p in rows]

@app.post("/api/v1/purchases")
def create_purchase(payload: dict, db: Session = Depends(get_db), user=Depends(require_roles("OWNER","MANAGER","INVENTORY_MANAGER"))):
    items=payload.get("items") or []
    if not items: raise HTTPException(400,"At least one purchase item is required")
    seq=db.scalar(select(func.count(models.Purchase.id))) or 0
    number=f"PUR-{datetime.now().strftime('%Y%m')}-{seq+1:05d}"
    purchase=models.Purchase(purchase_number=number,supplier_id=payload.get("supplier_id"),paid_amount=Decimal(str(payload.get("paid_amount",0))),status=payload.get("status","RECEIVED"))
    db.add(purchase); db.flush()
    subtotal=Decimal("0"); tax_total=Decimal("0")
    for line in items:
        product=db.get(models.Product,int(line["product_id"]))
        if not product: raise HTTPException(404,f"Product {line.get('product_id')} not found")
        quantity=Decimal(str(line["quantity"]))
        price=Decimal(str(line["purchase_price"]))
        gst=Decimal(str(line.get("gst_rate",product.gst_rate)))
        line_subtotal=quantity*price
        line_tax=money(line_subtotal*gst/100)
        line_total=line_subtotal+line_tax
        subtotal+=line_subtotal; tax_total+=line_tax
        db.add(models.PurchaseItem(purchase_id=purchase.id,product_id=product.id,quantity=quantity,purchase_price=price,tax_amount=line_tax,total_amount=line_total))
        before=Decimal(str(product.stock_qty)); product.stock_qty=before+quantity
        db.add(models.StockMovement(product_id=product.id,quantity_delta=quantity,quantity_before=before,quantity_after=product.stock_qty,movement_type="PURCHASE",reference_type="PURCHASE",reference_id=str(purchase.id),reason="Purchase received",actor=user.username))
    purchase.subtotal=subtotal; purchase.tax_amount=tax_total; purchase.total_amount=subtotal+tax_total
    db.commit(); db.refresh(purchase)
    return {"id":purchase.id,"purchase_number":purchase.purchase_number,"total_amount":float(purchase.total_amount),"status":purchase.status}

@app.get("/api/v1/payments")
def payments(db: Session = Depends(get_db)):
    rows=db.scalars(select(models.Payment).order_by(models.Payment.created_at.desc())).all()
    return [{"id":p.id,"party_type":p.party_type,"party_id":p.party_id,"invoice_type":p.invoice_type,"invoice_id":p.invoice_id,"amount":float(p.amount),"payment_method":p.payment_method,"reference":p.reference,"created_at":p.created_at.isoformat()} for p in rows]

@app.post("/api/v1/payments")
def create_payment(payload: dict, db: Session = Depends(get_db), user=Depends(require_roles("OWNER","MANAGER","CASHIER"))):
    amount=Decimal(str(payload.get("amount",0)))
    if amount<=0: raise HTTPException(400,"Payment amount must be greater than zero")
    row=models.Payment(party_type=str(payload.get("party_type","CUSTOMER")).upper(),party_id=payload.get("party_id"),invoice_type=payload.get("invoice_type"),invoice_id=payload.get("invoice_id"),amount=amount,payment_method=str(payload.get("payment_method","CASH")).upper(),reference=payload.get("reference"),note=payload.get("note"))
    db.add(row); db.commit(); db.refresh(row)
    return {"id":row.id,"amount":float(row.amount),"payment_method":row.payment_method}

@app.get("/api/v1/expenses")
def expenses(db: Session = Depends(get_db)):
    rows=db.scalars(select(models.Expense).order_by(models.Expense.created_at.desc())).all()
    return [{"id":e.id,"expense_date":e.expense_date.isoformat(),"category":e.category,"amount":float(e.amount),"payment_method":e.payment_method,"description":e.description} for e in rows]

@app.post("/api/v1/expenses")
def create_expense(payload: dict, db: Session = Depends(get_db), user=Depends(require_roles("OWNER","MANAGER"))):
    amount=Decimal(str(payload.get("amount",0)))
    if amount<=0: raise HTTPException(400,"Expense amount must be greater than zero")
    row=models.Expense(category=str(payload.get("category","Other")).strip(),amount=amount,payment_method=str(payload.get("payment_method","CASH")).upper(),description=payload.get("description"))
    db.add(row); db.commit(); db.refresh(row)
    return {"id":row.id,"category":row.category,"amount":float(row.amount)}

@app.post("/api/v1/returns")
def create_return(payload: dict, db: Session = Depends(get_db), user=Depends(require_roles("OWNER","MANAGER","CASHIER"))):
    sale_id=int(payload.get("sale_id",0))
    if not db.get(models.Sale,sale_id): raise HTTPException(404,"Sale not found")
    row=models.SalesReturn(sale_id=sale_id,reason=payload.get("reason"),status="PENDING_INSPECTION",refund_amount=Decimal(str(payload.get("refund_amount",0))))
    db.add(row); db.commit(); db.refresh(row)
    return {"id":row.id,"sale_id":row.sale_id,"status":row.status,"refund_amount":float(row.refund_amount)}
