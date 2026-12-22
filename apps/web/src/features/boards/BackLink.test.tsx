import { screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { configureClient } from "../../api/client";
import { jsonResponse, renderWithProviders } from "../../test/render";
import { BackLink } from "./BackLink";

beforeAll(() => configureClient());
afterEach(() => vi.unstubAllGlobals());

const workspace = {
  id: "11111111-2222-4333-8444-555555555555",
  name: "Design team",
  icon: null,
  color: "tomato",
  created_by: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  created_at: "2026-12-01T10:00:00Z",
  role: "owner",
  capabilities: [],
};

function stubApi(items: unknown[]) {
  const fetch = vi.fn((request: Request) => {
    const path = new URL(request.url).pathname;
    return Promise.resolve(
      path === "/api/workspaces"
        ? jsonResponse(200, { items, next_cursor: null })
        : jsonResponse(404, { error: { code: "not_found", message: "no" } }),
    );
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const paths = (fetch: { mock: { calls: [Request][] } }) =>
  fetch.mock.calls.map(([request]) => new URL(request.url).pathname);

describe("BackLink", () => {
  it("leads a member back to the workspace by name", async () => {
    const fetch = stubApi([workspace]);
    renderWithProviders(<BackLink workspaceId={workspace.id} />);
    const link = await screen.findByRole("link", {
      name: "Back to Design team",
    });
    expect(link).toHaveAttribute("href", `/w/${workspace.id}`);
    expect(paths(fetch)).toEqual(["/api/workspaces"]);
  });

  it("leads a guest home and never asks for the workspace", async () => {
    const fetch = stubApi([
      { ...workspace, id: "99999999-2222-4333-8444-555555555555" },
    ]);
    renderWithProviders(<BackLink workspaceId={workspace.id} />);
    // The link points home from the first paint, so a click never lands on a page the guest cannot open.
    expect(
      await screen.findByRole("link", { name: "Back to home" }),
    ).toHaveAttribute("href", "/");
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByRole("link", { name: "Back to home" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(paths(fetch)).not.toContain(`/api/workspaces/${workspace.id}`);
  });
});
