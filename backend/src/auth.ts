import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import { prisma } from "./db.js";
import { HttpError } from "./util.js";
import type { User } from "./generated/prisma/client.js";

declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

const ROUNDS = 120000;

function secret(): string {
  return process.env.SECRET_KEY || "change-this-secret";
}

/** Same format as the Python backend (pbkdf2_sha256$rounds$salt$hash), so existing users keep working. */
export function passwordHash(password: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.pbkdf2Sync(password, salt, ROUNDS, 32, "sha256");
  return `pbkdf2_sha256$${ROUNDS}$${salt.toString("base64")}$${derived.toString("base64")}`;
}

export function verifyPassword(password: string, encoded: string): boolean {
  try {
    const [, rounds, saltB64, hashB64] = encoded.split("$");
    const expected = Buffer.from(hashB64, "base64");
    const actual = crypto.pbkdf2Sync(password, Buffer.from(saltB64, "base64"), Number(rounds), expected.length, "sha256");
    return expected.length > 0 && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function createAccessToken(username: string): string {
  const minutes = Number(process.env.ACCESS_TOKEN_MINUTES || 60);
  return jwt.sign({ sub: username }, secret(), { algorithm: "HS256", expiresIn: minutes * 60 });
}

export async function currentUser(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization || "";
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) throw new HttpError(401, "Authentication required");
  let username: string | undefined;
  try {
    const payload = jwt.verify(token, secret(), { algorithms: ["HS256"] });
    username = typeof payload === "object" ? (payload.sub as string | undefined) : undefined;
  } catch {
    throw new HttpError(401, "Invalid or expired token");
  }
  const user = username ? await prisma.user.findFirst({ where: { username, is_active: true } }) : null;
  if (!user) throw new HttpError(401, "Invalid or inactive user");
  req.user = user;
  next();
}

/** Middleware list: authenticate, then require one of the given roles. */
export function requireRoles(...roles: string[]) {
  return [
    currentUser,
    (req: Request, _res: Response, next: NextFunction) => {
      if (!req.user || !roles.includes(req.user.role)) throw new HttpError(403, "Insufficient permission");
      next();
    },
  ];
}

export async function bootstrapAdmin() {
  const existing = await prisma.user.findFirst();
  if (existing) return;
  await prisma.user.create({
    data: {
      username: process.env.BOOTSTRAP_ADMIN_USERNAME || "admin",
      password_hash: passwordHash(process.env.BOOTSTRAP_ADMIN_PASSWORD || "admin123"),
      full_name: "Store Administrator",
      role: "OWNER",
    },
  });
}
