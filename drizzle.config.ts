import { defineConfig } from "drizzle-kit";
import { env } from "./backend/lib/env.ts";

export default defineConfig({
  dialect: "postgresql",
  schema: "./backend/models",
  out: "./backend/versions",
  dbCredentials: { url: env.databaseUrl },
});
