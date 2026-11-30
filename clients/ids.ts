export const CLIENT_IDS = ["898", "roast"] as const;

export type ClientId = (typeof CLIENT_IDS)[number];

export const DEFAULT_CLIENT_ID: ClientId = "898";

export function isClientId(value: string): value is ClientId {
  return (CLIENT_IDS as readonly string[]).includes(value);
}

const IPV4_PATTERN = /^\d{1,3}(\.\d{1,3}){3}$/;

export function extractSubdomain(hostname: string): string | null {
  const trimmed = hostname.trim().toLowerCase();
  if (
    !trimmed ||
    trimmed.startsWith("[") ||
    trimmed.indexOf(":") !== trimmed.lastIndexOf(":")
  ) {
    return null;
  }

  const host = trimmed.split(":")[0];
  if (!host || host === "localhost" || IPV4_PATTERN.test(host)) {
    return null;
  }

  const parts = host.split(".");
  if (parts.length === 2 && parts[1] === "localhost") {
    return parts[0] || null;
  }
  if (parts.length >= 3) {
    return parts[0] === "www" ? null : parts[0];
  }

  return null;
}
