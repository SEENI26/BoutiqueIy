import "dotenv/config";
import { createApp } from "./app.js";
import { bootstrapAdmin } from "./auth.js";
import { prisma } from "./db.js";

const port = Number(process.env.PORT || 8000);

await bootstrapAdmin();
const server = createApp().listen(port, () => {
  console.log(`Boutique API listening on http://localhost:${port}/api/v1`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => void prisma.$disconnect().then(() => process.exit(0)));
  });
}
