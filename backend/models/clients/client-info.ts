import { sql } from "drizzle-orm";
import { check, jsonb, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";
import { CLIENT_LIMITS, clients } from "./clients.ts";

export type ClientWorkingHours = readonly {
  readonly day: number;
  readonly open: string | null;
  readonly close: string | null;
}[];

export const DEFAULT_WORKING_HOURS: ClientWorkingHours = Array.from(
  { length: 7 },
  (_, day) => ({ day, open: null, close: null })
);

export const CLIENT_INFO_LIMITS = {
  phone: { max: 30, pattern: /^[+\d][\d\s().-]*$/ },
  url: { max: 500 },
  workingHours: {
    days: 7,
    openPattern: /^(?:[01]\d|2[0-3]):[0-5]\d$/,
    closePattern: /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/,
  },
} as const;

export const clientInfo = pgTable(
  "client_info",
  {
    clientId: varchar("client_id", { length: CLIENT_LIMITS.id.max })
      .primaryKey()
      .references(() => clients.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),

    phone: varchar("phone", { length: CLIENT_INFO_LIMITS.phone.max })
      .notNull()
      .default(""),

    googleReviewUrl: varchar("google_review_url", {
      length: CLIENT_INFO_LIMITS.url.max,
    })
      .notNull()
      .default(""),

    instagramUrl: varchar("instagram_url", {
      length: CLIENT_INFO_LIMITS.url.max,
    })
      .notNull()
      .default(""),
    tiktokUrl: varchar("tiktok_url", {
      length: CLIENT_INFO_LIMITS.url.max,
    })
      .notNull()
      .default(""),
    facebookUrl: varchar("facebook_url", {
      length: CLIENT_INFO_LIMITS.url.max,
    })
      .notNull()
      .default(""),
    xUrl: varchar("x_url", {
      length: CLIENT_INFO_LIMITS.url.max,
    })
      .notNull()
      .default(""),
    whatsappUrl: varchar("whatsapp_url", {
      length: CLIENT_INFO_LIMITS.url.max,
    })
      .notNull()
      .default(""),
    snapchatUrl: varchar("snapchat_url", {
      length: CLIENT_INFO_LIMITS.url.max,
    })
      .notNull()
      .default(""),
    youtubeUrl: varchar("youtube_url", {
      length: CLIENT_INFO_LIMITS.url.max,
    })
      .notNull()
      .default(""),
    websiteUrl: varchar("website_url", {
      length: CLIENT_INFO_LIMITS.url.max,
    })
      .notNull()
      .default(""),

    workingHours: jsonb("working_hours")
      .$type<ClientWorkingHours>()
      .notNull()
      .default(DEFAULT_WORKING_HOURS),

    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "ck_client_info_phone_pattern",
      sql`${t.phone} = '' OR ${t.phone} ~ '^[+0-9][0-9 ().-]*$'`
    ),
    check(
      "ck_client_info_working_hours_shape",
      sql`jsonb_typeof(${t.workingHours}) = 'array' AND jsonb_array_length(${t.workingHours}) = ${CLIENT_INFO_LIMITS.workingHours.days}`
    ),
    check(
      "ck_client_info_working_hours_entries",
      sql`(SELECT bool_and(elem ? 'day' AND elem ? 'open' AND elem ? 'close') FROM jsonb_array_elements(${t.workingHours}) elem)`
    ),
  ]
);

export type ClientInfo = typeof clientInfo.$inferSelect;
