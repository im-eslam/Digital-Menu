import { client898 } from "./898";
import {
  DEFAULT_CLIENT_ID,
  extractSubdomain,
  isClientId,
  type ClientId,
} from "./ids";
import { clientRoast } from "./roast";
import type { ClientConfig } from "./types";

const CLIENTS: Record<ClientId, ClientConfig> = {
  "898": client898,
  roast: clientRoast,
};

export interface ResolvedClient {
  readonly id: ClientId;
  readonly config: ClientConfig;
}

export function resolveClient(
  hostname: string,
  search = ""
): ResolvedClient | null {
  const subdomain = extractSubdomain(hostname);
  if (subdomain) {
    return isClientId(subdomain)
      ? { id: subdomain, config: CLIENTS[subdomain] }
      : null;
  }

  const param = new URLSearchParams(search).get("client")?.trim().toLowerCase();
  if (param) {
    return isClientId(param) ? { id: param, config: CLIENTS[param] } : null;
  }

  return { id: DEFAULT_CLIENT_ID, config: CLIENTS[DEFAULT_CLIENT_ID] };
}

export { type ClientConfig } from "./types";
export {
  CLIENT_IDS,
  DEFAULT_CLIENT_ID,
  isClientId,
  type ClientId,
} from "./ids";
