import pino from "pino";

const isProduction = process.env.NODE_ENV === "production";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  formatters: {
    level: (label) => ({ level: label }),
  },
  redact: {
    paths: [
      "password",
      "newPassword",
      "currentPassword",
      "*.password",
      "*.newPassword",
      "*.currentPassword",
    ],
    censor: "[redacted]",
  },
  transport: !isProduction
    ? {
        target: "pino-pretty",
        options: { colorize: true, ignore: "pid,hostname" },
      }
    : undefined,
});
