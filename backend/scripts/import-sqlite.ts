/**
 * Copy all data from the old Python backend's SQLite file into the Postgres database in DATABASE_URL.
 *
 *   npx tsx scripts/import-sqlite.ts ../path/to/boutique.db            # only into an empty database
 *   npx tsx scripts/import-sqlite.ts ../path/to/boutique.db --replace  # wipe the target tables first
 *
 * Table and column names are the same in both databases, and row ids are kept.
 */
import "dotenv/config";
import { DatabaseSync } from "node:sqlite";
import pg from "pg";

// Parents before children, so foreign keys are satisfied.
const TABLES = [
  "users", "audit_logs", "shop_settings", "invoice_sequences", "categories", "suppliers", "customers",
  "products", "product_variants", "stock_movements", "purchases", "purchase_items", "sales", "sale_items",
  "sales_returns", "payments", "expenses",
];

const [file, flag] = process.argv.slice(2);
if (!file) {
  console.error("Usage: npx tsx scripts/import-sqlite.ts <boutique.db> [--replace]");
  process.exit(1);
}
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");

const sqlite = new DatabaseSync(file, { readOnly: true });
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const schema = process.env.DB_SCHEMA?.trim();
if (schema) await client.query(`SET search_path TO "${schema.replace(/"/g, "")}"`);

try {
  await client.query("BEGIN");
  const existing = await client.query<{ n: string }>("SELECT (SELECT count(*) FROM products) + (SELECT count(*) FROM sales) AS n");
  if (Number(existing.rows[0].n) > 0) {
    if (flag !== "--replace") throw new Error("The target database already has products or sales. Re-run with --replace to wipe it first.");
  }
  // Also clears the auto-created admin user, which would otherwise clash with the imported one.
  await client.query(`TRUNCATE ${TABLES.join(", ")} RESTART IDENTITY CASCADE`);

  for (const table of TABLES) {
    const exists = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
    if (!exists) {
      console.log(`${table}: not in SQLite file, skipped`);
      continue;
    }
    const targetColumns = new Set(
      (await client.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_name=$1 AND table_schema=current_schema()", [table],
      )).rows.map((r) => r.column_name),
    );
    const rows = sqlite.prepare(`SELECT * FROM "${table}"`).all() as Record<string, unknown>[];
    for (const row of rows) {
      const columns = Object.keys(row).filter((c) => targetColumns.has(c));
      // Values go over as text; Postgres casts them to each column's type (numeric, boolean 0/1, timestamp).
      const values = columns.map((c) => (row[c] === null || row[c] === undefined ? null : String(row[c])));
      await client.query(
        `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
        values,
      );
    }
    // Continue auto-numbering after the highest imported id.
    await client.query(`SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), GREATEST((SELECT max(id) FROM "${table}"), 1), (SELECT max(id) FROM "${table}") IS NOT NULL)`);
    console.log(`${table}: ${rows.length} rows`);
  }
  await client.query("COMMIT");
  console.log("Import finished.");
} catch (error) {
  await client.query("ROLLBACK");
  console.error("Import failed, nothing was changed:", (error as Error).message);
  process.exitCode = 1;
} finally {
  await client.end();
  sqlite.close();
}
