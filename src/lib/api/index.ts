import { DEFAULT_CLIENT_ID, type ClientId } from "@clients/ids";

const TIMEOUT_MS = 20_000;

let activeClientId: ClientId = DEFAULT_CLIENT_ID;

export function setActiveClientId(clientId: ClientId): void {
  activeClientId = clientId;
}

export type ClientErrorCode = "NETWORK" | "TIMEOUT" | "UNKNOWN";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly traceId: string | null;

  constructor(
    status: number,
    code: string,
    message: string,
    traceId: string | null = null
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.traceId = traceId;
  }
}

interface BackendErrorBody {
  errorCode?: unknown;
  traceId?: unknown;
}

export async function apiRequest<T = void>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown
): Promise<T> {
  const hasBody = body !== undefined;

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: "include",
      headers: {
        Accept: "application/json",
        "X-Client-Id": activeClientId,
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
      },
      body: hasBody ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new ApiError(0, "TIMEOUT", "Request timed out");
    }
    throw new ApiError(0, "NETWORK", "Network error");
  }

  if (!response.ok) {
    const data = (await response
      .json()
      .catch(() => null)) as BackendErrorBody | null;
    const code =
      typeof data?.errorCode === "string" ? data.errorCode : "UNKNOWN";
    const traceId = typeof data?.traceId === "string" ? data.traceId : null;

    throw new ApiError(
      response.status,
      code,
      response.statusText || code,
      traceId
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
