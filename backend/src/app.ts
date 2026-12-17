import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import multer from "multer";
import { ZodError } from "zod";
import { Prisma } from "./db.js";
import { HttpError } from "./util.js";
import account, { UPLOAD_DIR } from "./routes/account.js";
import catalog from "./routes/catalog.js";
import sales from "./routes/sales.js";
import erp from "./routes/erp.js";

function isClientError(err: unknown): err is { status: number; message: string } {
  const status = (err as { status?: unknown })?.status;
  return typeof status === "number" && status >= 400 && status < 500;
}

export function createApp() {
  const app = express();
  app.disable("x-powered-by");

  const origins = (process.env.CORS_ORIGINS || "http://localhost:5173").split(",").map((o) => o.trim()).filter(Boolean);
  app.use(cors({ origin: origins, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use("/uploads", express.static(UPLOAD_DIR, { fallthrough: false }));

  const api = express.Router();
  api.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "boutique-api" });
  });
  api.use(account);
  api.use(catalog);
  api.use(sales);
  api.use(erp);
  app.use("/api/v1", api);

  app.use((_req, res) => {
    res.status(404).json({ detail: "Not Found" });
  });

  // Every error becomes { detail: "..." } like the original FastAPI backend, which the React app reads.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ detail: err.message });
    } else if (err instanceof ZodError) {
      const issue = err.issues[0];
      res.status(422).json({ detail: issue ? `${issue.path.join(".") || "body"}: ${issue.message}` : "Invalid request" });
    } else if (err instanceof multer.MulterError) {
      res.status(400).json({ detail: err.message });
    } else if (err instanceof SyntaxError && "body" in err) {
      res.status(400).json({ detail: "Invalid JSON body" });
    } else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      res.status(409).json({ detail: "A record with this value already exists" });
    } else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
      res.status(404).json({ detail: "Record not found" });
    } else if (isClientError(err)) {
      // Errors raised by Express itself (missing static file, body too large, ...) carry their own 4xx status.
      res.status(err.status).json({ detail: err.status === 404 ? "Not Found" : err.message });
    } else {
      console.error(err);
      res.status(500).json({ detail: "Internal server error" });
    }
  });

  return app;
}
