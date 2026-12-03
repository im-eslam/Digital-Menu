import { parseArgs } from "node:util";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "../data/db.ts";
import { clients, REVIEW_LIMITS, reviews } from "../data/schema.ts";
import {
  reviewIdSchema,
  reviewPerPageSchema,
} from "../features/reviews/dtos/reviews-write-dto.ts";
import { ScriptError } from "./util/error-shape.ts";

const USAGE = `Usage: npm run reviews -- <command> [arguments] [options]

Commands:
  help
  list [options]                      Show active reviews (all clients, or --client <slug>)
  delete <id> --client <slug> --yes   Soft-delete an active review for a client

Options for list:
  --client <slug>                     Filter reviews by client slug
  --limit <count>                     Max reviews to display (1–${REVIEW_LIMITS.paging.maxPerPage}, default ${REVIEW_LIMITS.paging.defaultPerPage})

Options for delete:
  --client <slug>                     Required. Client slug that owns the review
  --yes                               Required. Confirms deleting the review`;

const EXIT_CODE = {
  success: 0,
  invalidOptions: 1,
  noCommand: 2,
  unknownCommand: 3,
  wrongArguments: 4,
  missingClient: 5,
  deleteWithoutConfirmation: 6,
  invalidId: 7,
  invalidLimit: 8,
  clientNotFound: 9,
  reviewNotFound: 10,
  unexpectedError: 11,
} as const;

const Command = {
  help: "help",
  list: "list",
  delete: "delete",
} as const;

type Command = (typeof Command)[keyof typeof Command];

class Validate {
  static id(raw: string): number {
    const result = reviewIdSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid review id "${raw}". Must be a positive integer.`,
        EXIT_CODE.invalidId
      );
    }
    return result.data;
  }

  static limit(raw: string): number {
    const result = reviewPerPageSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid --limit "${raw}". Use 1–${REVIEW_LIMITS.paging.maxPerPage}.`,
        EXIT_CODE.invalidLimit
      );
    }
    return result.data;
  }
}

async function assertClientExists(slug: string): Promise<void> {
  const [client] = await db
    .select({ slug: clients.slug })
    .from(clients)
    .where(eq(clients.slug, slug))
    .limit(1);

  if (!client) {
    throw new ScriptError(`No client "${slug}"`, EXIT_CODE.clientNotFound);
  }
}

function summarizeMessage(message: string): string {
  const singleLine = message.replace(/\s+/g, " ").trim();
  const chars = [...singleLine];
  return chars.length > 60 ? `${chars.slice(0, 57).join("")}...` : singleLine;
}

async function list(options: {
  client?: string;
  limit?: string;
}): Promise<void> {
  const limit =
    options.limit !== undefined
      ? Validate.limit(options.limit)
      : REVIEW_LIMITS.paging.defaultPerPage;

  if (options.client !== undefined) {
    await assertClientExists(options.client);
  }

  const whereClause =
    options.client !== undefined
      ? and(eq(reviews.clientSlug, options.client), isNull(reviews.deletedAt))
      : isNull(reviews.deletedAt);

  const rows = await db
    .select({
      id: reviews.id,
      clientSlug: reviews.clientSlug,
      name: reviews.name,
      contact: reviews.contact,
      message: reviews.message,
      createdAt: reviews.createdAt,
    })
    .from(reviews)
    .where(whereClause)
    .orderBy(desc(reviews.createdAt), desc(reviews.id))
    .limit(limit);

  if (rows.length === 0) {
    console.log("No active reviews found.");
    return;
  }

  console.table(
    rows.map((row) => ({
      id: row.id,
      client: row.clientSlug,
      name: row.name || "-",
      contact: row.contact || "-",
      message: summarizeMessage(row.message),
      createdAt: row.createdAt.toISOString(),
    }))
  );
}

async function remove(
  rawId: string,
  options: { client?: string }
): Promise<void> {
  if (options.client === undefined) {
    throw new ScriptError("Specify --client <slug>.", EXIT_CODE.missingClient);
  }

  const id = Validate.id(rawId);
  await assertClientExists(options.client);

  const now = new Date();
  const updated = await db
    .update(reviews)
    .set({ deletedAt: now, updatedAt: now })
    .where(
      and(
        eq(reviews.id, id),
        eq(reviews.clientSlug, options.client),
        isNull(reviews.deletedAt)
      )
    )
    .returning({ id: reviews.id });

  if (updated.length === 0) {
    throw new ScriptError(
      `No active review #${id} for "${options.client}"`,
      EXIT_CODE.reviewNotFound
    );
  }

  console.log(`Deleted review #${id} for "${options.client}"`);
}

async function main(): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        client: { type: "string" },
        limit: { type: "string" },
        yes: { type: "boolean" },
      },
    });
  } catch (error) {
    console.error(
      `${error instanceof Error ? error.message : error}\n\n${USAGE}`
    );
    return EXIT_CODE.invalidOptions;
  }

  const { values, positionals } = parsed;
  const [command, ...args] = positionals;

  if (command === Command.help && args.length === 0) {
    console.log(USAGE);
    return EXIT_CODE.success;
  }

  if (command === Command.list && args.length === 0) {
    await list(values);
    return EXIT_CODE.success;
  }

  if (command === Command.delete && args.length === 1) {
    if (!values.yes) {
      console.error(
        `delete requires confirmation. Add --yes to confirm.\n\n${USAGE}`
      );
      return EXIT_CODE.deleteWithoutConfirmation;
    }
    await remove(args[0], values);
    return EXIT_CODE.success;
  }

  if (!command) {
    console.error(`No command given\n\n${USAGE}`);
    return EXIT_CODE.noCommand;
  }

  if (
    command !== Command.help &&
    command !== Command.list &&
    command !== Command.delete
  ) {
    console.error(`Unknown command "${command}"\n\n${USAGE}`);
    return EXIT_CODE.unknownCommand;
  }

  console.error(`Wrong number of arguments for "${command}"\n\n${USAGE}`);
  return EXIT_CODE.wrongArguments;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode =
      error instanceof ScriptError ? error.exitCode : EXIT_CODE.unexpectedError;
  })
  .finally(() => db.$client.end());
