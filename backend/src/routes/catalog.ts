import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireRoles } from "../auth.js";
import { HttpError, plain, slugify } from "../util.js";
import type { Product } from "../generated/prisma/client.js";

const router = Router();
const INVENTORY_ROLES = ["OWNER", "MANAGER", "INVENTORY_MANAGER"];

const optionalText = z.string().nullish().transform((v) => (v === undefined || v === null || v.trim() === "" ? null : v));

export const productInput = z.object({
  name: z.string().min(2).max(200),
  sku: z.string().min(1).max(80),
  category_id: z.number().int().nullish().transform((v) => v ?? null),
  description: optionalText,
  fabric: optionalText,
  colour: optionalText,
  size: optionalText,
  hsn_code: optionalText,
  cost_price: z.number().default(0),
  mrp: z.number().default(0),
  selling_price: z.number().gt(0),
  gst_rate: z.number().min(0).max(100).default(5),
  stock_qty: z.number().min(0).default(0),
  reorder_level: z.number().min(0).default(1),
  barcode: optionalText,
  image_url: optionalText,
  is_published: z.boolean().default(false),
});

/** The fields the API returns for a product (same as the old ProductOut schema). */
export function productOut(p: Product) {
  return plain({
    id: p.id, name: p.name, slug: p.slug, sku: p.sku, barcode: p.barcode, description: p.description, fabric: p.fabric,
    colour: p.colour, size: p.size, hsn_code: p.hsn_code, mrp: p.mrp, selling_price: p.selling_price, gst_rate: p.gst_rate,
    stock_qty: p.stock_qty, image_url: p.image_url, is_published: p.is_published,
  });
}

function publicProduct(p: Product) {
  return {
    id: p.id, name: p.name, slug: p.slug, sku: p.sku, description: p.description, fabric: p.fabric, colour: p.colour, size: p.size,
    mrp: p.mrp.toNumber(), selling_price: p.selling_price.toNumber(), image_url: p.image_url, in_stock: p.stock_qty.greaterThan(0),
  };
}

function searchFilter(q: unknown) {
  const text = typeof q === "string" ? q.trim() : "";
  if (!text) return {};
  return { OR: [{ name: { contains: text, mode: "insensitive" as const } }, { sku: { contains: text, mode: "insensitive" as const } }] };
}

router.get("/categories", async (_req, res) => {
  res.json(await prisma.category.findMany({ where: { is_active: true }, orderBy: { name: "asc" } }));
});

router.post("/categories", ...requireRoles(...INVENTORY_ROLES), async (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  if (!name) throw new HttpError(400, "Category name is required");
  const slug = slugify(name);
  if (await prisma.category.findUnique({ where: { slug } })) throw new HttpError(409, "Category already exists");
  res.json(await prisma.category.create({ data: { name, slug } }));
});

router.get("/products", async (req, res) => {
  const rows = await prisma.product.findMany({ where: { is_active: true, ...searchFilter(req.query.q) }, orderBy: { created_at: "desc" } });
  res.json(rows.map(productOut));
});

router.post("/products", ...requireRoles(...INVENTORY_ROLES), async (req, res) => {
  const data = productInput.parse(req.body);
  if (await prisma.product.findUnique({ where: { sku: data.sku } })) throw new HttpError(409, "SKU already exists");
  if (data.barcode && (await prisma.product.findUnique({ where: { barcode: data.barcode } }))) throw new HttpError(409, "Barcode already exists");
  let slug = slugify(data.name);
  if (await prisma.product.findUnique({ where: { slug } })) slug = `${slug}-${data.sku.toLowerCase()}`;
  res.json(productOut(await prisma.product.create({ data: { ...data, slug } })));
});

router.put("/products/:id", ...requireRoles(...INVENTORY_ROLES), async (req, res) => {
  const id = Number(req.params.id);
  const data = productInput.parse(req.body);
  if (!Number.isInteger(id) || !(await prisma.product.findUnique({ where: { id } }))) throw new HttpError(404, "Product not found");
  res.json(productOut(await prisma.product.update({ where: { id }, data })));
});

router.delete("/products/:id", ...requireRoles(...INVENTORY_ROLES), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || !(await prisma.product.findUnique({ where: { id } }))) throw new HttpError(404, "Product not found");
  await prisma.product.update({ where: { id }, data: { is_active: false, is_published: false } });
  res.json({ message: "Product deactivated" });
});

router.get("/products/barcode/:code", async (req, res) => {
  const row = await prisma.product.findFirst({ where: { barcode: req.params.code, is_active: true } });
  if (!row) throw new HttpError(404, "Barcode not found");
  res.json(productOut(row));
});

router.get("/public/home", async (_req, res) => {
  const [products, categories] = await Promise.all([
    prisma.product.findMany({ where: { is_published: true, is_active: true }, orderBy: { created_at: "desc" }, take: 8 }),
    prisma.category.findMany({ where: { is_active: true } }),
  ]);
  res.json({
    shop_name: process.env.SHOP_NAME || "Boutique",
    categories: categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug })),
    featured_products: products.map(publicProduct),
  });
});

router.get("/public/products", async (req, res) => {
  const categoryId = req.query.category_id ? Number(req.query.category_id) : undefined;
  const rows = await prisma.product.findMany({
    where: { is_published: true, is_active: true, ...searchFilter(req.query.q), ...(categoryId ? { category_id: categoryId } : {}) },
    orderBy: { created_at: "desc" },
  });
  res.json(rows.map(publicProduct));
});

router.get("/public/products/:slug", async (req, res) => {
  const row = await prisma.product.findFirst({ where: { slug: req.params.slug, is_published: true, is_active: true } });
  if (!row) throw new HttpError(404, "Product not found");
  res.json(publicProduct(row));
});

export default router;
