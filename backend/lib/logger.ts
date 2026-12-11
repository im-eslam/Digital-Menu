import pino from "pino";
import { env } from "./env.ts";

export const logger = pino({
  level: "info",
  formatters: {
    level: (label) => ({ level: label }),
  },
  redact: {
    paths: [
      "password",
      "newPassword",
      "currentPassword",
      "token",
      "accessToken",
      "refreshToken",
      "authorization",
      "cookie",
      "*.password",
      "*.newPassword",
      "*.currentPassword",
      "*.token",
      "*.accessToken",
      "*.refreshToken",
      "*.authorization",
      "*.cookie",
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
