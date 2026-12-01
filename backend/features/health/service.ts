// import { sql } from "drizzle-orm";
// import { logger } from "../../util/logger.ts";
// import { Result } from "../../common/results.ts";
// import { db } from "../../data/db.ts";
// import type { HealthReadDto } from "./dtos.ts";
// import { HealthErrors } from "./errors.ts";

// const CHECK_TIMEOUT_MS = 5_000;

// async function pingDatabase(): Promise<void> {
//   let timer: ReturnType<typeof setTimeout> | undefined;
//   const timeout = new Promise<never>((_, reject) => {
//     timer = setTimeout(
//       () =>
//         reject(new Error(`Database check timed out (${CHECK_TIMEOUT_MS}ms)`)),
//       CHECK_TIMEOUT_MS
//     );
//   });

//   try {
//     await Promise.race([db.execute(sql`SELECT 1`), timeout]);
//   } finally {
//     clearTimeout(timer);
//   }
// }

// export const healthService = {
//   async check(): Promise<Result<HealthReadDto>> {
//     try {
//       await pingDatabase();
//       return Result.ok({ status: "up", database: "up" });
//     } catch (error) {
//       logger.error("Health database ping failed", {
//         message: error instanceof Error ? error.message : String(error),
//       });
//       return Result.fail("Unavailable", HealthErrors.Unavailable);
//     }
//   },
// } as const;
