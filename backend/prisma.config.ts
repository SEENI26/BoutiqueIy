import "dotenv/config";
import { defineConfig, env } from "prisma/config";

// Migrations need a direct (non-pooled) connection when one is available (Neon on Vercel).
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL_UNPOOLED || env("DATABASE_URL") },
});
