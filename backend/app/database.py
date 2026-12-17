import os
from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from sqlalchemy.pool import NullPool


def _database_url():
    # Vercel's Neon integration sets DATABASE_URL (or POSTGRES_URL) as postgres://...
    url = os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL") or "sqlite:///./boutique.db"
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


DATABASE_URL = _database_url()
if DATABASE_URL.startswith("sqlite"):
    engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False}, pool_pre_ping=True)
else:
    # Serverless functions should not hold a connection pool; Neon's pooler handles pooling.
    engine = create_engine(DATABASE_URL, poolclass=NullPool, pool_pre_ping=True)

    # Keep this app's tables in their own schema (e.g. "boutique" inside a shared Supabase project).
    DB_SCHEMA = os.getenv("DB_SCHEMA", "").strip()
    if DB_SCHEMA:
        if not DB_SCHEMA.replace("_", "").isalnum():
            raise ValueError("DB_SCHEMA must contain only letters, digits and underscores")

        @event.listens_for(engine, "connect")
        def _set_search_path(dbapi_connection, _record):
            with dbapi_connection.cursor() as cursor:
                cursor.execute(f'CREATE SCHEMA IF NOT EXISTS "{DB_SCHEMA}"')
                cursor.execute(f'SET search_path TO "{DB_SCHEMA}"')
            dbapi_connection.commit()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

class Base(DeclarativeBase):
    pass

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
