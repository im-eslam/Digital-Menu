import pg from "pg";

const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error("DATABASE_URL is not set");

if (process.env.NODE_ENV === "production") {
  throw new Error("Refusing to reset a production database");
}

const client = new pg.Client({ connectionString: url });
await client.connect();

try {
  await client.query(`
    DROP SCHEMA IF EXISTS drizzle CASCADE;
    DROP SCHEMA public CASCADE;
    CREATE SCHEMA public;
  `);
  console.log("Database reset.");
} finally {
  await client.end();
}
