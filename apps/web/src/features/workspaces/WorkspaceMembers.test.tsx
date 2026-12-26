import { screen, within } from "@testing-library/react";
import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureClient } from "../../api/client";
import { jsonResponse, renderWithProviders } from "../../test/render";
import { session } from "../auth/session";
import { WorkspaceMembers } from "./WorkspaceMembers";

configureClient();

const workspaceId = "3f2a9c10-5b7d-4e81-a6c4-9d0e1f2a3b4c";
const olive = {
  id: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  email: "olive@mirro.demo",
  name: "Olive",
  avatar_url: null,
};
const eli = {
  id: "1c6f3a5b-2d3e-4f60-9bac-1d2e3f4a5b6c",
  email: "eli@mirro.demo",
  name: "Eli",
  avatar_url: null,
};

function stubApi(members: { user: typeof olive; role: string }[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn((request: Request) => {
      const path = new URL(request.url).pathname;
      if (path.endsWith("/members"))
        return Promise.resolve(
          jsonResponse(200, { items: members, next_cursor: null }),
        );
      return Promise.resolve(
        jsonResponse(200, {
          id: workspaceId,
          name: "Studio",
          icon: null,
          color: "sky",
          created_by: olive.id,
          created_at: "2026-12-21T10:00:00Z",
          role: "owner",
          capabilities: ["member.manage"],
        }),
      );
    }),
  );
}

function renderMembers() {
  return renderWithProviders(
    <Suspense fallback={null}>
      <WorkspaceMembers workspaceId={workspaceId} />
    </Suspense>,
  );
}

/** The first two member rows, in list order. */
async function memberRows() {
  const [first, second] = await screen.findAllByRole("listitem");
  if (!first || !second) throw new Error("Expected two member rows.");
  return { own: first, other: second };
}

describe("WorkspaceMembers", () => {
  beforeEach(() => {
    session.signIn({
      access_token: "token",
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      user: olive,
    });
  });

  afterEach(async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null)));
    await session.signOut();
    vi.unstubAllGlobals();
  });

  it("explains why the only owner cannot change their role or leave", async () => {
    stubApi([
      { user: olive, role: "owner" },
      { user: eli, role: "editor" },
    ]);
    renderMembers();
    const { own } = await memberRows();
    expect(own).toHaveTextContent(
      "You are the only owner. To change your role or leave, make another member an owner first.",
    );
    expect(
      within(own).getByRole("button", { name: /Role for Olive/ }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Leave workspace" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Remove Eli" }),
    ).toBeInTheDocument();
  });

  it("lets an owner leave when another owner exists", async () => {
    stubApi([
      { user: olive, role: "owner" },
      { user: eli, role: "owner" },
    ]);
    renderMembers();
    const { own, other } = await memberRows();
    expect(screen.queryByText(/only owner/)).not.toBeInTheDocument();
    expect(
      within(own).getByRole("button", { name: /Role for Olive/ }),
    ).toBeEnabled();
    expect(
      within(own).getByRole("button", { name: "Leave workspace" }),
    ).toBeInTheDocument();
    expect(
      within(other).getByRole("button", { name: "Remove Eli" }),
    ).toBeInTheDocument();
  });
});
