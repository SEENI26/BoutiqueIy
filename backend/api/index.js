// Vercel serverless entry: serves the compiled Express app (built by `npm run vercel-build`).
import { createApp } from "../dist/app.js";
import { bootstrapAdmin } from "../dist/auth.js";

try {
  await bootstrapAdmin();
} catch (err) {
  console.error("bootstrapAdmin failed", err);
}

export default createApp();
