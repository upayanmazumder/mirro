import type { QueryClient } from "@tanstack/react-query";
import { session } from "../features/auth/session";
import { toApiError } from "./errors";
import { env } from "../env";
import { client } from "./gen/client.gen";
import { getConfigOptions } from "./gen/@tanstack/react-query.gen";
import {
  getBoardPreview,
  getConfig,
  getVersionObjects,
  putBoardPreview,
} from "./gen/sdk.gen";
import { getValidRequestBody } from "./gen/core/utils.gen";

/** Loads a saved version without restoring it or changing the live board. */
export async function loadVersionObjects(
  boardId: string,
  versionId: string,
  signal?: AbortSignal,
) {
  const { data } = await getVersionObjects({
    path: { board_id: boardId, version_id: versionId },
    signal,
    throwOnError: true,
  });
  return data.objects;
}

const validateResponses = env.MODE !== "production";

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
    baseUrl: window.location.origin,
    auth: (auth) =>
      auth.scheme === "bearer" ? session.accessToken() : undefined,
  });

  client.interceptors.request.use((request, options) => {
    // Production skips response validation so that an additive server change cannot break the app.
    if (!validateResponses) options.responseValidator = undefined;
    return isAuthRoute(request.url)
      ? new Request(request, { credentials: "include" })
      : request;
  });

  client.interceptors.response.use(async (response, request, options) => {
    if (response.status !== 401 || !request.headers.has("Authorization"))
      return response;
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
      keepalive: request.keepalive,
    });
    return (options.fetch ?? fetch)(retry);
  });

  client.interceptors.error.use((error, response) => {
    if (error instanceof DOMException && error.name === "AbortError")
      return error;
    return toApiError(error, response);
  });
}

/** Asks the API for its public configuration, to learn whether it answers. The answer itself does not matter. */
export async function apiAnswers(): Promise<boolean> {
  try {
    await getConfig({
      responseValidator: undefined,
      signal: AbortSignal.timeout(4_000),
      throwOnError: true,
    });
    return true;
  } catch {
    return false;
  }
}

/** Binary payloads bypass the generator's string validators, but retain its typed route and authentication. */
export async function loadBoardPreview(boardId: string): Promise<Blob> {
  const { response } = await getBoardPreview({
    path: { board_id: boardId },
    parseAs: "stream",
    responseValidator: undefined,
    throwOnError: true,
  });
  return response.blob();
}

export function uploadBoardPreview(
  boardId: string,
  body: Blob,
  keepalive = false,
) {
  return putBoardPreview({
    path: { board_id: boardId },
    body,
    keepalive,
    headers: { "Content-Type": body.type },
    requestValidator: undefined,
    throwOnError: true,
  });
}

/** The app reads GET /api/config from its own origin. A fixed base URL keeps the query key stable. */
export const configQuery = () => ({
  ...getConfigOptions({ baseUrl: window.location.origin }),
  staleTime: Infinity,
});

/** Loads the public configuration once, before any other API call, and points the client at the API host. */
export async function loadClientConfig(
  queryClient: QueryClient,
): Promise<void> {
  const config = await queryClient.query(configQuery());
  client.setConfig({ baseUrl: config.api_url });
}
