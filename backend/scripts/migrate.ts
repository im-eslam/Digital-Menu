import path from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import pg from "pg";
import { db, env, pool } from "../data/db.ts";

async function ensureDatabaseExists(): Promise<void> {
  const parsed = new URL(env.databaseUrl);
  const dbName = parsed.pathname.replace(/^\//, "");
  if (!dbName || !/^[a-zA-Z0-9_]+$/.test(dbName)) return;

  parsed.pathname = "/postgres";
  const adminClient = new pg.Client({ connectionString: parsed.toString() });
  await adminClient.connect();
  try {
    const res = await adminClient.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [dbName]
    );
    if (res.rowCount === 0) {
      await adminClient.query(`CREATE DATABASE "${dbName}"`);
    }
  } finally {
    await adminClient.end();
  }
}

export async function applyMigrations(): Promise<void> {
  await ensureDatabaseExists();

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
      client_id VARCHAR(50) NOT NULL,
      username VARCHAR(50) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      language VARCHAR(5) NOT NULL DEFAULT 'en',
      deleted_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT now(),
      updated_at TIMESTAMP NOT NULL DEFAULT now()
    );
  `);

  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS ix_admin_users_client_username_active
      ON admin_users (client_id, username)
      WHERE deleted_at IS NULL;
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash VARCHAR(64) PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT now()
    );
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
      client_id VARCHAR(50) NOT NULL,
      name VARCHAR(80) NOT NULL DEFAULT '',
      contact VARCHAR(120) NOT NULL DEFAULT '',
      message VARCHAR(1000) NOT NULL,
      deleted_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT now(),
      updated_at TIMESTAMP NOT NULL DEFAULT now()
    );
  `);

  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS ix_reviews_client_created_active
      ON reviews (client_id, created_at DESC, id DESC)
      WHERE deleted_at IS NULL;
  `);
}

const isDirectRun =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  await applyMigrations();
  console.log("PostgreSQL migrations applied.");
  await pool.end();
}
