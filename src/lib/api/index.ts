import type { Localized } from "@/lib/i18n";

const TIMEOUT_MS = 20_000;

let activeClientId = "898";

export function setActiveClientId(clientId: string): void {
  activeClientId = clientId;
}

export type ClientErrorCode = "NETWORK" | "TIMEOUT" | "UNKNOWN";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly localized: Localized<string> | null;

  constructor(
    status: number,
    code: string,
    message: string,
    localized: Localized<string> | null = null
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.localized = localized;
  }
}

interface BackendErrorBody {
  errorCode?: unknown;
  errorMessageEn?: unknown;
  errorMessageAr?: unknown;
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
    const en =
      typeof data?.errorMessageEn === "string" ? data.errorMessageEn : null;
    const ar =
      typeof data?.errorMessageAr === "string" ? data.errorMessageAr : null;

    throw new ApiError(
      response.status,
      code,
      en ?? response.statusText ?? "Request failed",
      en && ar ? { en, ar } : null
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
