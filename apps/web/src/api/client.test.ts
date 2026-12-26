import { afterEach, describe, expect, it, vi } from "vitest";
import { session } from "../features/auth/session";
import { jsonResponse } from "../test/render";
import { QueryClient } from "@tanstack/react-query";
import {
  configureClient,
  loadBoardPreview,
  loadClientConfig,
  loadVersionObjects,
  uploadBoardPreview,
} from "./client";
import { getMe, listWorkspaces } from "./gen";

configureClient();

const user = {
  id: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  email: "olive@mirro.demo",
  name: "Olive",
  avatar_url: null,
};
const sessionWith = (token: string) => ({
  access_token: token,
  expires_at: new Date(Date.now() + 600_000).toISOString(),
  user,
});

describe("configured client", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads a saved version without calling restore", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(200, { objects: [] }));
    vi.stubGlobal("fetch", fetch);
    const boardId = "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
    const versionId = "cb5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
    expect(await loadVersionObjects(boardId, versionId)).toEqual([]);
    const request = fetch.mock.calls[0]?.[0] as Request;
    expect(new URL(request.url).pathname).toBe(
      `/api/boards/${boardId}/versions/${versionId}/objects`,
    );
    expect(request.method).toBe("GET");
  });

  it("sends the bearer token and keeps cookies off non-auth routes", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(200, user));
    vi.stubGlobal("fetch", fetch);
    session.signIn(sessionWith("first.token.value"));

    await getMe({ throwOnError: true });

    const request = fetch.mock.calls[0]?.[0] as Request;
    expect(request.headers.get("Authorization")).toBe(
      "Bearer first.token.value",
    );
    expect(request.credentials).not.toBe("include");
  });

  it("refreshes once and replays a request that failed with token_expired", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(401, {
          error: { code: "token_expired", message: "x", request_id: "r" },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, sessionWith("second.token.value")),
      )
      .mockResolvedValueOnce(jsonResponse(200, user));
    vi.stubGlobal("fetch", fetch);
    session.signIn(sessionWith("first.token.value"));

    const { data } = await getMe({ throwOnError: true });

    expect(data.email).toBe(user.email);
    const [, refreshRequest, replay] = fetch.mock.calls.map(
      ([request]) => request as Request,
    );
    expect(new URL(refreshRequest?.url ?? "").pathname).toBe(
      "/api/auth/refresh",
    );
    expect(refreshRequest?.credentials).toBe("include");
    expect(replay?.headers.get("Authorization")).toBe(
      "Bearer second.token.value",
    );
  });

  it("rejects a response that does not match its schema in development builds", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse(200, { items: "wrong" })),
    );
    session.signIn(sessionWith("first.token.value"));
    await expect(listWorkspaces({ throwOnError: true })).rejects.toMatchObject({
      code: "invalid_response",
    });
  });

  it("turns a failed fetch into a network error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    session.signIn(sessionWith("first.token.value"));
    await expect(getMe({ throwOnError: true })).rejects.toMatchObject({
      code: "network_error",
    });
  });
});

describe("board preview requests", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("loads preview bytes without interpreting them as JSON or text", async () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff]);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(bytes, {
          status: 200,
          headers: { "Content-Type": "image/png" },
        }),
      ),
    );

    const preview = await loadBoardPreview(user.id);

    expect(preview.type).toBe("image/png");
    expect(new Uint8Array(await preview.arrayBuffer())).toEqual(bytes);
  });

  it("uploads a binary PNG with its content type and keepalive option", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff]);

    // Response supplies a native Blob that Vitest's fetch bridge can read.
    const body = await new Response(bytes, {
      headers: { "Content-Type": "image/png" },
    }).blob();

    await uploadBoardPreview(user.id, body, true);

    const request = fetch.mock.calls[0]?.[0] as Request;
    expect(request.headers.get("Content-Type")).toBe("image/png");
    expect(request.keepalive).toBe(true);
    expect(new Uint8Array(await request.arrayBuffer())).toEqual(bytes);
  });
});

describe("loadClientConfig", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads the config from the app origin once and then calls api_url", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          api_url: "https://api.example.test",
          sync_url: "wss://sync.example.test",
          github_enabled: false,
          google_enabled: false,
          ai_user_id: "018f0000-0000-7000-8000-0000000000a1",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, user));
    vi.stubGlobal("fetch", fetch);
    const queryClient = new QueryClient();
    session.signIn(sessionWith("first.token.value"));

    await loadClientConfig(queryClient);
    await loadClientConfig(queryClient);
    await getMe({ throwOnError: true });

    const urls = fetch.mock.calls.map(([request]) => (request as Request).url);
    expect(urls).toEqual([
      `${window.location.origin}/api/config`,
      "https://api.example.test/api/me",
    ]);
  });
});
