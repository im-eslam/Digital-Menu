import { parseArgs } from "node:util";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../data/db.ts";
import { CLIENT_LIMITS, clients } from "../data/schema.ts";
import { ScriptError } from "./util/error-shape.ts";

const USAGE = `Usage: npm run clients -- <command> [arguments] [options]

Commands:
  help
  list                   Show every client and whether it is active
  create <slug> <name>   Create an active client
  edit <slug> [options]  Change a client. At least one option is required
  delete <slug> --yes    Permanently delete a client and all its admins and reviews

Options for edit:
  --name <name>          New display name
  --slug <new-slug>      New slug, the identifier used in URLs
  --active <true|false>  true enables the client, false disables it. Data is kept either way

Options for delete:
  --yes                  Required. Confirms the permanent delete, which cannot be undone

Quote values that contain spaces.`;

const EXIT_CODE = {
  success: 0,
  invalidOptions: 1,
  noCommand: 2,
  unknownCommand: 3,
  wrongArguments: 4,
  editWithoutOptions: 5,
  deleteWithoutConfirmation: 6,
  invalidSlug: 7,
  invalidName: 8,
  invalidActive: 9,
  clientNotFound: 10,
  duplicateSlug: 11,
  unexpectedError: 12,
} as const;

const Command = {
  help: "help",
  list: "list",
  create: "create",
  edit: "edit",
  delete: "delete",
} as const;

type Command = (typeof Command)[keyof typeof Command];

class Validate {
  static slugSchema = z
    .string()
    .min(CLIENT_LIMITS.slug.min)
    .max(CLIENT_LIMITS.slug.max)
    .regex(CLIENT_LIMITS.slug.pattern)
    .refine(
      (slug) =>
        !(CLIENT_LIMITS.slug.reserved as readonly string[]).includes(slug)
    );

  static nameSchema = z
    .string()
    .trim()
    .min(CLIENT_LIMITS.name.min)
    .max(CLIENT_LIMITS.name.max);

  static slug(raw: string): string {
    if ((CLIENT_LIMITS.slug.reserved as readonly string[]).includes(raw)) {
      throw new ScriptError(
        `Slug "${raw}" is reserved and cannot be used for a client.`,
        EXIT_CODE.invalidSlug
      );
    }
    const result = Validate.slugSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid slug "${raw}". Use ${CLIENT_LIMITS.slug.min}–${CLIENT_LIMITS.slug.max} lowercase letters or digits, separated by single hyphens.`,
        EXIT_CODE.invalidSlug
      );
    }
    return result.data;
  }

  static name(raw: string): string {
    const result = Validate.nameSchema.safeParse(raw);
    if (!result.success) {
      throw new ScriptError(
        `Invalid name "${raw}". Use ${CLIENT_LIMITS.name.min}–${CLIENT_LIMITS.name.max} characters.`,
        EXIT_CODE.invalidName
      );
    }
    return result.data;
  }

  static active(raw: string): boolean {
    if (raw === "true") return true;
    if (raw === "false") return false;
    throw new ScriptError(
      `Invalid --active "${raw}". Use true or false.`,
      EXIT_CODE.invalidActive
    );
  }
}

async function list(): Promise<void> {
  const rows = await db
    .select({
      slug: clients.slug,
      name: clients.name,
      isActive: clients.isActive,
    })
    .from(clients)
    .orderBy(asc(clients.slug));

  if (rows.length === 0) {
    console.log("No clients yet. Create one with: create <slug> <name>");
    return;
  }

  console.table(rows);
}

async function create(rawSlug: string, rawName: string): Promise<void> {
  const slug = Validate.slug(rawSlug);
  const name = Validate.name(rawName);

  const [taken] = await db
    .select({ slug: clients.slug })
    .from(clients)
    .where(eq(clients.slug, slug))
    .limit(1);

  if (taken) {
    throw new ScriptError(
      `Slug "${slug}" is already taken`,
      EXIT_CODE.duplicateSlug
    );
  }

  await db.insert(clients).values({ slug, name });
  console.log(`Created "${slug}"`);
}

async function edit(
  rawSlug: string,
  options: { name?: string; slug?: string; active?: string }
): Promise<void> {
  const name =
    options.name !== undefined ? Validate.name(options.name) : undefined;
  const slug =
    options.slug !== undefined ? Validate.slug(options.slug) : undefined;
  const isActive =
    options.active !== undefined ? Validate.active(options.active) : undefined;

  const [current] = await db
    .select()
    .from(clients)
    .where(eq(clients.slug, rawSlug))
    .limit(1);

  if (!current) {
    throw new ScriptError(`No client "${rawSlug}"`, EXIT_CODE.clientNotFound);
  }

  if (slug !== undefined && slug !== current.slug) {
    const [taken] = await db
      .select({ slug: clients.slug })
      .from(clients)
      .where(eq(clients.slug, slug))
      .limit(1);

    if (taken) {
      throw new ScriptError(
        `Slug "${slug}" is already taken`,
        EXIT_CODE.duplicateSlug
      );
    }
  }

  await db
    .update(clients)
    .set({ name, slug, isActive, updatedAt: new Date() })
    .where(eq(clients.slug, current.slug));

  console.log(`Updated "${slug ?? current.slug}"`);
}

async function remove(rawSlug: string): Promise<void> {
  const [current] = await db
    .select()
    .from(clients)
    .where(eq(clients.slug, rawSlug))
    .limit(1);

  if (!current) {
    throw new ScriptError(`No client "${rawSlug}"`, EXIT_CODE.clientNotFound);
  }

  await db.delete(clients).where(eq(clients.slug, current.slug));
  console.log(`Deleted "${current.slug}" and all of its data`);
}

async function main(): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        name: { type: "string" },
        slug: { type: "string" },
        active: { type: "string" },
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
    await list();
    return EXIT_CODE.success;
  }

  if (command === Command.create && args.length === 2) {
    await create(args[0], args[1]);
    return EXIT_CODE.success;
  }

  if (command === Command.edit && args.length === 1) {
    if (
      values.name === undefined &&
      values.slug === undefined &&
      values.active === undefined
    ) {
      console.error(
        `edit needs at least one option: --name, --slug, or --active\n\n${USAGE}`
      );
      return EXIT_CODE.editWithoutOptions;
    }
    await edit(args[0], values);
    return EXIT_CODE.success;
  }

  if (command === Command.delete && args.length === 1) {
    if (!values.yes) {
      console.error(`delete is permanent. Add --yes to confirm.\n\n${USAGE}`);
      return EXIT_CODE.deleteWithoutConfirmation;
    }
    await remove(args[0]);
    return EXIT_CODE.success;
  }

  if (!command) {
    console.error(`No command given\n\n${USAGE}`);
    return EXIT_CODE.noCommand;
  }

  if (
    command !== Command.help &&
    command !== Command.list &&
    command !== Command.create &&
    command !== Command.edit &&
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
