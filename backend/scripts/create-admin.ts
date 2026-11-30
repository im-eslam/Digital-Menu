import { pool } from "../data/db.ts";
import { adminService } from "../features/admin/service.ts";
import { applyMigrations } from "./migrate.ts";

const [clientId, username, password] = process.argv.slice(2);

if (!clientId || !username || !password) {
  console.error(
    "Usage: npm run db:admin -- <clientId> <username> <password>\n" +
      "Example: npm run db:admin -- 898 admin supersecret123"
  );
  process.exit(1);
}

await applyMigrations();

const result = await adminService.upsertAdmin(
  clientId.trim().toLowerCase(),
  username,
  password
);

if (result.isFailure) {
  console.error(`Error [${result.error.code}]: ${result.error.messageEn}`);
  await pool.end();
  process.exit(1);
}

console.log(
  result.value.created
    ? `Created admin "${result.value.admin.username}" for cafe "${result.value.admin.clientId}".`
    : `Updated password for admin "${result.value.admin.username}" (cafe "${result.value.admin.clientId}").`
);
await pool.end();
