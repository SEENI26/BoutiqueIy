# Boutique Management & Billing Software (MVP)

A starter application for a saree and women's clothing boutique. It contains a public product catalogue, admin dashboard, product management, POS checkout, GST calculation, barcode lookup API, sales history and basic stock deduction.

## Stack
- Frontend: React 18 + TypeScript + Vite
- Backend: FastAPI + SQLAlchemy
- Database: SQLite for quick local evaluation; MySQL 8 supported through `DATABASE_URL`

## Requirements
- Python 3.11+
- Node.js 20+
- npm

## Run locally on macOS

### 1. Start backend

```bash
cd backend
cp .env.example .env
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
set -a; source .env; set +a
uvicorn app.main:app --reload --port 8000
```

API docs: http://localhost:8000/docs

### 2. Start frontend in another terminal

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173

### 3. Load sample products

Click **Load demo data** on the dashboard, or run:

```bash
curl -X POST http://localhost:8000/api/v1/seed-demo
```

The sample products are illustrative. Replace them with the boutique's real product, HSN and GST information.

## MySQL configuration

Create a database and user in MySQL 8, then update `backend/.env`:

```env
DATABASE_URL=mysql+pymysql://boutique_user:YOUR_PASSWORD@127.0.0.1:3306/boutique_db
SECRET_KEY=replace-with-a-long-random-secret
SHOP_NAME=Your Boutique Name
SHOP_STATE=Tamil Nadu
```

The SQLAlchemy models support SQLite and MySQL. For production, add Alembic migrations before changing the schema.

## Current MVP functionality
- Dashboard summary and recent sale data
- Product create/list/update/deactivate
- Product category creation API
- Public published-product listing and product detail API
- Product search and barcode lookup endpoint
- POS cart and checkout
- Backend-side tax calculation using each product's configured GST rate
- Same-state CGST/SGST and interstate IGST split based on configured shop state
- Sale record and sale-item snapshots
- Stock deduction during sale transaction
- WhatsApp click-to-chat links for product enquiry and invoice summary
- Responsive web layout

## Important implementation gaps before production
This is a functional MVP foundation, not a certified production billing system. Before using it for live GST invoicing:
1. Implement authentication, refresh-token rotation, role-based permissions and audit logs. The current admin interface is a development UI and API write routes are not yet protected.
2. Implement a proper invoice PDF/print template and test the exact 58mm/80mm printer model. Current print action uses the browser print dialog; direct ESC/POS printing requires a supported local bridge.
3. Implement invoice sequence locking, idempotency keys, payment ledger, partial payments, refunds, credit/debit notes and return workflows.
4. Implement full stock movement ledger and purchase receiving; current MVP deducts stock on sale but does not yet provide full purchase/adjustment workflows.
5. Add image upload/storage, multiple product images and variant-level stock. Current initial product model has one product record with colour/size fields; the full variant model remains a next phase.
6. Implement WhatsApp Business Platform only if automatic outbound messaging is needed. Current sharing opens a user-initiated WhatsApp message.
7. Add automated tests, database migrations, backup/restore drills, monitoring, rate limiting and deployment hardening.
8. Validate HSN classifications and applicable GST rates with the boutique's tax professional. Do not assume all apparel has one GST rate.

## API endpoints implemented
- `GET /api/v1/health`
- `GET, POST /api/v1/categories`
- `GET, POST /api/v1/products`
- `PUT, DELETE /api/v1/products/{id}`
- `GET /api/v1/products/barcode/{code}`
- `GET /api/v1/public/home`
- `GET /api/v1/public/products`
- `GET /api/v1/public/products/{slug}`
- `POST /api/v1/sales/preview`
- `POST /api/v1/sales`
- `GET /api/v1/sales`
- `GET /api/v1/reports/dashboard`
- `POST /api/v1/seed-demo`

## Suggested next development sequence
1. Authentication and role permissions
2. Proper product variants and image uploads
3. Purchases, stock movements, returns and audit trail
4. GST-compliant invoice PDF and printer adapter
5. Customer records, payment ledger and reports
6. Automated tests and production deployment
