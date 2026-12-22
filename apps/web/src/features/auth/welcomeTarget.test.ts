import { afterEach, describe, expect, it, vi } from "vitest";
import { configureClient } from "../../api/client";
import { jsonResponse } from "../../test/render";
import { welcomeTarget } from "./welcomeTarget";

configureClient();

const WORKSPACE = "6a0e1f52-5a1b-4b0e-9d52-2d1d8b0f4c11";
const BOARD = "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const USER = "7c1d3e5f-2a4b-4c6d-8e9f-1a2b3c4d5e6f";
const AT = "2026-01-01T00:00:00Z";

const workspace = {
  id: WORKSPACE,
  name: "Wen's workspace",
  icon: null,
  color: "tomato",
  created_by: USER,
  created_at: AT,
  role: "owner",
  capabilities: [],
};
const board = {
  id: BOARD,
  workspace_id: WORKSPACE,
  name: "Welcome to Mirro",
  template: "welcome",
  created_by: USER,
  created_at: AT,
  updated_at: AT,
  preview_updated_at: null,
  role: "owner",
  capabilities: [],
};

const page = (items: unknown[]) =>
  jsonResponse(200, { items, next_cursor: null });

describe("welcomeTarget", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("opens the first board of the first workspace", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(page([workspace]))
      .mockResolvedValueOnce(page([board]));
    vi.stubGlobal("fetch", fetch);
    await expect(welcomeTarget()).resolves.toBe(`/b/${BOARD}`);
    const urls = fetch.mock.calls.map(([request]) => (request as Request).url);
    expect(urls[1]).toContain(`/api/workspaces/${WORKSPACE}/boards`);
  });

  it("goes home when the workspace has no board", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(page([workspace]))
        .mockResolvedValueOnce(page([])),
    );
    await expect(welcomeTarget()).resolves.toBe("/");
  });

  it("goes home when there is no workspace", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(page([])));
    await expect(welcomeTarget()).resolves.toBe("/");
  });

  it("goes home when a request fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(welcomeTarget()).resolves.toBe("/");
  });
});
