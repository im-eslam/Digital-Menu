import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PG_BIN =
  process.env.PG_BIN ??
  "C:\\Program Files\\Odoo 18.0.20250910\\PostgreSQL\\bin";
const DATA_DIR = path.resolve("data/pgdata");
const LOG_FILE = path.resolve("data/postgres.log");
const DB_NAME = "platform_898";

function run(exe: string, args: string[]): boolean {
  try {
    execFileSync(path.join(PG_BIN, exe), args, { stdio: "inherit" });
    return true;
  } catch {
    return false;
  }
}

const command = process.argv[2] ?? "start";

if (command === "stop") {
  run("pg_ctl.exe", ["-D", DATA_DIR, "stop", "-m", "fast"]);
  process.exit(0);
}

fs.mkdirSync(path.dirname(DATA_DIR), { recursive: true });

if (!fs.existsSync(path.join(DATA_DIR, "PG_VERSION"))) {
  run("initdb.exe", [
    "-D",
    DATA_DIR,
    "-U",
    "postgres",
    "-A",
    "trust",
    "-E",
    "UTF8",
    "--no-locale",
  ]);
}

const ready = run("pg_isready.exe", ["-h", "localhost", "-p", "5432"]);
if (!ready) {
  run("pg_ctl.exe", ["-D", DATA_DIR, "-l", LOG_FILE, "-o", "-p 5432", "start"]);
}

const hasDb = execFileSync(
  path.join(PG_BIN, "psql.exe"),
  [
    "-h",
    "localhost",
    "-p",
    "5432",
    "-U",
    "postgres",
    "-tAc",
    `SELECT 1 FROM pg_database WHERE datname = '${DB_NAME}'`,
  ],
  { encoding: "utf8" }
).trim();

if (hasDb !== "1") {
  run("createdb.exe", [
    "-h",
    "localhost",
    "-p",
    "5432",
    "-U",
    "postgres",
    DB_NAME,
  ]);
}
