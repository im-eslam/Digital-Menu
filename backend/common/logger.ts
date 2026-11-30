type LogLevel = "INFO" | "WARN" | "ERROR";

function write(
  level: LogLevel,
  message: string,
  meta?: Record<string, unknown>
): void {
  const time = new Date().toISOString();
  const suffix = meta ? ` ${JSON.stringify(meta)}` : "";
  const line = `[${time}] ${level}: ${message}${suffix}`;

  if (level === "ERROR") console.error(line);
  else if (level === "WARN") console.warn(line);
  else console.log(line);
}

export const logger = {
  info: (message: string, meta?: Record<string, unknown>) =>
    write("INFO", message, meta),
  warn: (message: string, meta?: Record<string, unknown>) =>
    write("WARN", message, meta),
  error: (message: string, meta?: Record<string, unknown>) =>
    write("ERROR", message, meta),
} as const;
