import { Prisma } from "./generated/prisma/client.js";

export const Decimal = Prisma.Decimal;
export type Decimal = Prisma.Decimal;
export type DecimalInput = string | number | Prisma.Decimal;

/** Error that becomes an HTTP response of the form { detail: message }, like FastAPI. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const ZERO = new Decimal(0);

/** Round to 2 decimal places, half up (same as Python's ROUND_HALF_UP). */
export function money(value: DecimalInput): Decimal {
  return new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function dec(value: unknown, fallback: DecimalInput = 0): Decimal {
  if (value === null || value === undefined || value === "") return new Decimal(fallback);
  try {
    return new Decimal(value as DecimalInput);
  } catch {
    throw new HttpError(400, `Invalid number: ${String(value)}`);
  }
}

export function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Empty strings become null, other values become trimmed strings. */
export function optStr(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text === "" ? null : text;
}

export function optInt(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n)) throw new HttpError(400, `Invalid id: ${String(value)}`);
  return n;
}

/** Convert Prisma Decimals to numbers and Dates to ISO strings, recursively, for JSON responses. */
export function plain<T>(value: T): unknown {
  if (value === null || value === undefined) return value;
  if (Decimal.isDecimal(value)) return (value as unknown as Decimal).toNumber();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, plain(v)]));
  }
  return value;
}
