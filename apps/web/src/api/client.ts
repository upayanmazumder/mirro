import { session } from "../features/auth/session";
import { toApiError } from "./errors";
import { client } from "./gen/client.gen";
import { getValidRequestBody } from "./gen/core/utils.gen";

const validateResponses = import.meta.env.MODE !== "production";

function isAuthRoute(url: string): boolean {
  return new URL(url, window.location.href).pathname.startsWith("/api/auth/");
}

async function errorCode(response: Response): Promise<unknown> {
  try {
    const body: unknown = await response.clone().json();
    return (body as { error?: { code?: unknown } }).error?.code;
  } catch {
    return undefined;
  }
}

export function configureClient(): void {
  client.setConfig({
    // The API host comes from GET /api/config once it carries one. Until then the app calls its own origin.
    baseUrl: "",
    auth: (auth) => (auth.scheme === "bearer" ? session.accessToken() : undefined),
  });

  client.interceptors.request.use((request, options) => {
    // Production skips response validation so that an additive server change cannot break the app.
    if (!validateResponses) options.responseValidator = undefined;
    return isAuthRoute(request.url) ? new Request(request, { credentials: "include" }) : request;
  });

  client.interceptors.response.use(async (response, request, options) => {
    if (response.status !== 401 || !request.headers.has("Authorization")) return response;
    if ((await errorCode(response)) !== "token_expired") return response;
    const renewed = await session.refresh();
    if (!renewed) return response;
    const headers = new Headers(request.headers);
    headers.set("Authorization", `Bearer ${renewed.access_token}`);
    const retry = new Request(request.url, {
      method: request.method,
      headers,
      body: getValidRequestBody(options) as BodyInit | null | undefined,
      credentials: request.credentials,
      signal: request.signal,
    });
    return (options.fetch ?? fetch)(retry);
  });

  client.interceptors.error.use((error, response) => {
    if (error instanceof DOMException && error.name === "AbortError") return error;
    return toApiError(error, response);
  });
}
