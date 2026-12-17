# Boutique Management & Billing Software (MVP)

A starter application for a saree and women's clothing boutique. It contains a public product catalogue, admin dashboard, product management, POS checkout, GST calculation, barcode lookup API, sales history and basic stock deduction.

## Stack
- Frontend: React 18 + TypeScript + Vite
- Backend: Node.js + Express 5 + TypeScript
- Database: PostgreSQL through Prisma (local Postgres.app, Supabase, Neon or any Postgres)

## Requirements
- Node.js 20+ and npm
- PostgreSQL 14+ (on macOS, [Postgres.app](https://postgresapp.com) is the easiest)

## Run locally on macOS

### Quick start

```bash
createdb boutique_dev          # once
./start-mac.sh                 # first run creates backend/.env; edit DATABASE_URL, then run again
```

### Or step by step

```bash
# 1. API (http://localhost:8000/api/v1)
cd backend
cp .env.example .env           # set DATABASE_URL, SECRET_KEY, BOOTSTRAP_ADMIN_PASSWORD
npm install
npx prisma migrate deploy      # create the tables
npm run dev

# 2. React app (http://localhost:5173), in another terminal
cd frontend
npm install
npm run dev
```

The first time the API starts on an empty database it creates the admin user from `BOOTSTRAP_ADMIN_USERNAME` / `BOOTSTRAP_ADMIN_PASSWORD`.

### Load sample products

Click **Load demo data** on the dashboard, or call `POST /api/v1/seed-demo` as an owner or manager.
The sample products are illustrative. Replace them with the boutique's real product, HSN and GST information.

### Move data from the old Python/SQLite version

```bash
cd backend
npx tsx scripts/import-sqlite.ts ../backups/boutique-sqlite-before-node.db            # into an empty database
npx tsx scripts/import-sqlite.ts ../backups/boutique-sqlite-before-node.db --replace  # wipe the target first
```

Ids, users and passwords are kept, so existing logins keep working.

## Backend commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the API with auto-reload |
| `npm test` | Billing unit tests and API tests (uses the `boutique_test` database; set `TEST_DATABASE_URL` to change it) |
| `npm run build` / `npm start` | Compile to `dist/` and run it |
| `npx prisma migrate dev --name <change>` | Create a migration after editing `prisma/schema.prisma` |
| `npx prisma migrate deploy` | Apply migrations to the database in `DATABASE_URL` |
| `npx prisma studio` | Browse the data in a web UI |

## Configuration (`backend/.env`)

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `DB_SCHEMA` | Optional: keep the tables in their own schema inside a shared database |
| `SECRET_KEY` | Long random string that signs login tokens |
| `ACCESS_TOKEN_MINUTES` | How long a login lasts (default 60) |
| `BOOTSTRAP_ADMIN_USERNAME`, `BOOTSTRAP_ADMIN_PASSWORD` | Admin created on first start |
| `SHOP_NAME`, `SHOP_GSTIN`, `SHOP_STATE` | Shop defaults; `SHOP_STATE` decides CGST+SGST vs IGST |
| `CORS_ORIGINS` | Comma-separated frontend URLs allowed to call the API |
| `PUBLIC_API_BASE` | Base URL for links to locally stored product images |
| `BLOB_READ_WRITE_TOKEN` | Optional: store product images in Vercel Blob instead of `backend/uploads/` |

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
1. Add refresh-token rotation and finer permissions. Write routes require a login with the right role, but several read routes (products, sales, customers, reports) are still open without login.
2. Implement a proper invoice PDF/print template and test the exact 58mm/80mm printer model. Current print action uses the browser print dialog; direct ESC/POS printing requires a supported local bridge.
3. Implement invoice sequence locking, idempotency keys, payment ledger, partial payments, refunds, credit/debit notes and return workflows.
4. Implement full stock movement ledger and purchase receiving; current MVP deducts stock on sale but does not yet provide full purchase/adjustment workflows.
5. Add image upload/storage, multiple product images and variant-level stock. Current initial product model has one product record with colour/size fields; the full variant model remains a next phase.
6. Implement WhatsApp Business Platform only if automatic outbound messaging is needed. Current sharing opens a user-initiated WhatsApp message.
7. Extend the automated tests, set up database backups and restore drills, monitoring, rate limiting and deployment hardening. The in-app SQLite backup/restore buttons do not apply to Postgres; use the database provider's backups.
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
