import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonResponse } from "../test/render";
import { configureClient } from "./client";
import { mutations } from "./mutations";

configureClient();

describe("mutations", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reuses one idempotency key across the retries of one action", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(503, {
          error: { code: "service_unavailable", message: "x", request_id: "r" },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(201, {
          id: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
          name: "Team",
          icon: null,
          color: "tomato",
          created_by: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5c",
          created_at: "2026-12-21T10:00:00Z",
          role: "owner",
          capabilities: ["board.read"],
        }),
      );
    vi.stubGlobal("fetch", fetch);
    const observer = new MutationObserver(new QueryClient(), {
      ...mutations.createWorkspace(),
      retry: 1,
      retryDelay: 0,
    });

    await observer.mutate({ body: { name: "Team" } });

    const keys = fetch.mock.calls.map(([request]) =>
      (request as Request).headers.get("Idempotency-Key"),
    );
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it("rejects with a normalized error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(409, {
          error: { code: "last_owner", message: "x", request_id: "r" },
        }),
      ),
    );
    const observer = new MutationObserver(
      new QueryClient(),
      mutations.removeWorkspaceMember(),
    );
    await expect(
      observer.mutate({
        path: {
          workspace_id: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
          user_id: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5c",
        },
      }),
    ).rejects.toMatchObject({ name: "ApiError", code: "last_owner" });
  });
});
