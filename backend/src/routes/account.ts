import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { prisma } from "../db.js";
import { createAccessToken, currentUser, passwordHash, requireRoles, verifyPassword } from "../auth.js";
import { HttpError } from "../util.js";

export const UPLOAD_DIR = process.env.VERCEL ? "/tmp/uploads" : path.resolve(process.cwd(), "uploads");
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

const router = Router();

router.post("/auth/login", async (req, res) => {
  const username = String(req.body?.username ?? "").trim();
  const password = String(req.body?.password ?? "");
  const user = await prisma.user.findFirst({ where: { username, is_active: true } });
  if (!user || !verifyPassword(password, user.password_hash)) throw new HttpError(401, "Invalid username or password");
  res.json({ access_token: createAccessToken(user.username), token_type: "bearer", username: user.username, role: user.role });
});

router.get("/auth/me", currentUser, (req, res) => {
  const user = req.user!;
  res.json({ username: user.username, full_name: user.full_name, role: user.role });
});

router.post("/auth/change-password", currentUser, async (req, res) => {
  const user = req.user!;
  const currentPassword = String(req.body?.current_password ?? "");
  const newPassword = String(req.body?.new_password ?? "");
  if (!verifyPassword(currentPassword, user.password_hash)) throw new HttpError(400, "Current password is incorrect");
  if (newPassword.length < 8) throw new HttpError(400, "New password must be at least 8 characters");
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { password_hash: passwordHash(newPassword) } }),
    prisma.auditLog.create({ data: { actor: user.username, action: "PASSWORD_CHANGED", entity_type: "User", entity_id: String(user.id), details: "Password changed" } }),
  ]);
  res.json({ message: "Password changed successfully" });
});

const SETTINGS_FIELDS = ["shop_name", "address", "phone", "email", "gstin", "state", "invoice_prefix", "invoice_footer", "currency"] as const;

function settingsOut(s: Awaited<ReturnType<typeof prisma.shopSettings.create>>) {
  return {
    shop_name: s.shop_name, address: s.address ?? "", phone: s.phone ?? "", email: s.email ?? "", gstin: s.gstin ?? "",
    state: s.state, invoice_prefix: s.invoice_prefix, invoice_footer: s.invoice_footer ?? "", currency: s.currency,
  };
}

router.get("/settings", currentUser, async (_req, res) => {
  let settings = await prisma.shopSettings.findFirst();
  if (!settings) {
    settings = await prisma.shopSettings.create({
      data: { shop_name: process.env.SHOP_NAME || "Boutique", gstin: process.env.SHOP_GSTIN || "", state: process.env.SHOP_STATE || "Tamil Nadu" },
    });
  }
  res.json(settingsOut(settings));
});

router.put("/settings", ...requireRoles("OWNER", "MANAGER"), async (req, res) => {
  const user = req.user!;
  const data: Record<string, string> = {};
  for (const field of SETTINGS_FIELDS) {
    if (req.body && field in req.body) data[field] = String(req.body[field] ?? "").trim();
  }
  const saved = await prisma.$transaction(async (tx) => {
    const existing = await tx.shopSettings.findFirst();
    const row = existing
      ? await tx.shopSettings.update({ where: { id: existing.id }, data: { ...data, updated_at: new Date() } })
      : await tx.shopSettings.create({ data: { ...data, updated_at: new Date() } });
    await tx.auditLog.create({ data: { actor: user.username, action: "SETTINGS_UPDATED", entity_type: "ShopSettings", entity_id: String(row.id), details: "Shop settings updated" } });
    return row;
  });
  res.json(settingsOut(saved));
});

router.post("/uploads/product-image", ...requireRoles("OWNER", "MANAGER", "INVENTORY_MANAGER"), upload.single("file"), async (req, res) => {
  const file = req.file;
  if (!file || !file.mimetype.startsWith("image/")) throw new HttpError(400, "Only image files are allowed");
  const extension = path.extname(file.originalname || "").toLowerCase();
  if (!IMAGE_EXTENSIONS.has(extension)) throw new HttpError(400, "Unsupported image format");
  const filename = `${crypto.randomBytes(16).toString("hex")}${extension}`;

  const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
  if (blobToken) {
    const response = await fetch(`https://blob.vercel-storage.com/products/${filename}`, {
      method: "PUT",
      body: new Uint8Array(file.buffer),
      headers: { authorization: `Bearer ${blobToken}`, "x-api-version": "7", "x-content-type": file.mimetype },
    });
    if (!response.ok) throw new HttpError(502, "Image upload to storage failed");
    const body = (await response.json()) as { url: string };
    res.json({ url: body.url });
    return;
  }

  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  await fs.writeFile(path.join(UPLOAD_DIR, filename), file.buffer);
  const publicBase = process.env.PUBLIC_API_BASE || "http://localhost:8000";
  res.json({ url: `${publicBase}/uploads/${filename}` });
});

// The SQLite file backup/restore of the old backend does not apply to Postgres; use the database provider's backups.
router.get("/admin/backup", ...requireRoles("OWNER"), () => {
  throw new HttpError(400, "Backup is available only for the configured SQLite database");
});
router.post("/admin/restore", ...requireRoles("OWNER"), () => {
  throw new HttpError(400, "Restore is available only for the configured SQLite database");
});

export default router;
