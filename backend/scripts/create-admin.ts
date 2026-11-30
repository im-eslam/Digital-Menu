import { CLIENT_IDS, isClientId } from "../../clients/ids.ts";
import { pool } from "../data/db.ts";
import { adminService } from "../features/admin/service.ts";
import { applyMigrations } from "./migrate.ts";

const [rawClientId, username, password] = process.argv.slice(2);
const clientId = rawClientId?.trim().toLowerCase();

if (!clientId || !username || !password) {
  console.error(
    "Usage: npm run db:admin -- <clientId> <username> <password>\n" +
      `Valid clientIds: ${CLIENT_IDS.join(", ")}\n` +
      "Example: npm run db:admin -- 898 admin supersecret123"
  );
  process.exit(1);
}

if (!isClientId(clientId)) {
  console.error(
    `Unknown clientId "${clientId}". Valid clientIds: ${CLIENT_IDS.join(", ")}`
  );
  process.exit(1);
}

await applyMigrations();

const result = await adminService.upsertAdmin(clientId, username, password);

if (result.isFailure) {
  console.error(`Error [${result.error.code}]: ${result.error.detail}`);
  await pool.end();
  process.exit(1);
}

console.log(
  result.value.created
    ? `Created admin "${result.value.admin.username}" for cafe "${result.value.admin.clientId}".`
    : `Updated password for admin "${result.value.admin.username}" (cafe "${result.value.admin.clientId}").`
);
await pool.end();
