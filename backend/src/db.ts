import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, Prisma } from "./generated/prisma/client.js";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
}

// DB_SCHEMA lets the tables live in their own schema inside a shared Postgres project.
const schema = process.env.DB_SCHEMA?.trim() || undefined;

export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }, schema ? { schema } : undefined),
});

export { Prisma };
export type Tx = Prisma.TransactionClient;
