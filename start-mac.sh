#!/usr/bin/env bash
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
echo "Open two Terminal tabs and run the commands below:"
echo "Backend: cd '$ROOT/backend' && cp -n .env.example .env && python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt && set -a && source .env && set +a && uvicorn app.main:app --reload --port 8000"
echo "Frontend: cd '$ROOT/frontend' && npm install && npm run dev"
