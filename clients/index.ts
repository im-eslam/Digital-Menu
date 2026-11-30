import client898 from "./898/config.json" with { type: "json" };
import clientRoast from "./roast/config.json" with { type: "json" };

const DEFAULT_CLIENT_ID = "898";

const CLIENTS: Record<string, Record<string, unknown>> = {
  "898": client898,
  roast: clientRoast,
};

export interface ResolvedClient {
  readonly id: string;
  readonly config: Record<string, unknown>;
}

function extractSubdomain(hostname: string): string | null {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") {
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

export function resolveClient(
  hostname: string,
  search = ""
): ResolvedClient | null {
  const subdomain = extractSubdomain(hostname);
  if (subdomain) {
    const config = CLIENTS[subdomain];
    return config ? { id: subdomain, config } : null;
  }

  const param = new URLSearchParams(search).get("client")?.trim().toLowerCase();
  if (param) {
    const config = CLIENTS[param];
    return config ? { id: param, config } : null;
  }

  const fallback = CLIENTS[DEFAULT_CLIENT_ID];
  return fallback ? { id: DEFAULT_CLIENT_ID, config: fallback } : null;
}
