import pino from "pino";
import { env } from "./env.ts";

const SECRET_FIELDS = [
  "password",
  "newPassword",
  "currentPassword",
  "token",
  "accessToken",
  "refreshToken",
  "authorization",
  "cookie",
] as const;

export const logger = pino({
  level: "info",
  formatters: {
    level: (label) => ({ level: label }),
  },
  redact: {
    paths: [
      ...SECRET_FIELDS,
      ...SECRET_FIELDS.map((field) => `*.${field}`),
    ],
    censor: "[redacted]",
  },
  transport:
    env.nodeEnv === "production"
      ? undefined
      : {
          target: "pino-pretty",
          options: { colorize: true, ignore: "pid,hostname" },
        },
});
