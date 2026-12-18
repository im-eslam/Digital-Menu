import { defineConfig } from "drizzle-kit";
import { env } from "./backend/lib/env.ts";

export default defineConfig({
  dialect: "postgresql",
  schema: "./backend/schema/_index.ts",
  out: "./backend/versions",
  dbCredentials: { url: env.databaseUrl },
});
