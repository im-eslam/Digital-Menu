import type { Localized } from "@/lib/i18n";

export function failConfig(path: string, expected: string): never {
  throw new Error(`Invalid config at "${path}": expected ${expected}`);
}

export function asRecord(
  value: unknown,
  path: string
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    failConfig(path, "an object");
  }
  return value as Record<string, unknown>;
}

export function asString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    failConfig(path, "a non-empty string");
  }
  return value;
}

export function asOptionalString(
  value: unknown,
  path: string
): string | undefined {
  if (value === undefined) return undefined;
  return asString(value, path);
}

export function asPositiveNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    failConfig(path, "a positive number");
  }
  return value;
}

export function asOptionalBoolean(
  value: unknown,
  fallback: boolean,
  path: string
): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") failConfig(path, "a boolean");
  return value;
}

export function asLocalized(value: unknown, path: string): Localized<string> {
  const obj = asRecord(value, path);
  return {
    en: asString(obj.en, `${path}.en`),
    ar: asString(obj.ar, `${path}.ar`),
  };
}
