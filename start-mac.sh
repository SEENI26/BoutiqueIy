#!/usr/bin/env bash
# Start the Boutique API (Node.js) and the React frontend for local development.
# Needs Node.js 20+ and a running Postgres (e.g. Postgres.app).
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"

cd "$ROOT/backend"
[ -f .env ] || { cp .env.example .env; echo "Created backend/.env - edit DATABASE_URL, then re-run."; exit 1; }
npm install
npx prisma migrate deploy

cd "$ROOT/frontend"
npm install

cd "$ROOT"
echo "API: http://localhost:8000/api/v1   App: http://localhost:5173   (Ctrl+C stops both)"
trap 'kill 0' EXIT
(cd backend && npm run dev) &
(cd frontend && npm run dev) &
wait
