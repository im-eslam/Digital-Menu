import { defineConfig } from "drizzle-kit";
import { env } from "./backend/util/env.ts";

export default defineConfig({
  dialect: "postgresql",
  schema: "./backend/data/schema.ts",
  out: "./backend/drizzle",
  dbCredentials: { url: env.databaseUrl },
});
