import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureClient } from "../../api/client";
import { jsonResponse, renderWithProviders } from "../../test/render";
import { toasts } from "../../ui/Toasts";
import { session } from "../auth/session";
import { DeleteWorkspace } from "./DeleteWorkspace";

configureClient();

const workspaceId = "3f2a9c10-5b7d-4e81-a6c4-9d0e1f2a3b4c";
const olive = {
  id: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  email: "olive@mirro.demo",
  name: "Olive",
  avatar_url: null,
};

function stubApi(capabilities: string[], deleteStatus = 204) {
  const fetchMock = vi.fn((request: Request) => {
    if (request.method === "DELETE")
      return Promise.resolve(
        deleteStatus === 204
          ? new Response(null, { status: 204 })
          : jsonResponse(deleteStatus, {
              error: { code: "forbidden", message: "Not allowed." },
            }),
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
        capabilities,
      }),
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderSection() {
  return renderWithProviders(
    <Suspense fallback={null}>
      <DeleteWorkspace workspaceId={workspaceId} />
    </Suspense>,
  );
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole("button", { name: "Delete workspace" }),
  );
  return screen.findByRole("dialog", { name: "Delete workspace" });
}

describe("DeleteWorkspace", () => {
  beforeEach(() => {
    session.signIn({
      access_token: "token",
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      user: olive,
    });
  });

  afterEach(async () => {
    toasts.clear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null)));
    await session.signOut();
    vi.unstubAllGlobals();
  });

  it("shows nothing to people who cannot manage members", async () => {
    stubApi(["board.read"]);
    renderSection();
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: "Delete workspace" }),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("button", { name: "Delete workspace" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the delete button disabled until the typed name matches", async () => {
    const fetchMock = stubApi(["member.manage"]);
    const user = userEvent.setup();
    renderSection();
    await openDialog(user);
    const confirm = await screen.findByRole("button", {
      name: "Delete workspace",
    });
    expect(confirm).toBeDisabled();
    const field = screen.getByLabelText("Type the workspace name to confirm");
    await user.type(field, "Studi");
    expect(confirm).toBeDisabled();
    await user.type(field, "o2");
    expect(confirm).toBeDisabled();
    await user.clear(field);
    await user.type(field, "  Studio ");
    expect(confirm).toBeEnabled();
    expect(
      fetchMock.mock.calls.some(([request]) => request.method === "DELETE"),
    ).toBe(false);
  });

  it("deletes the workspace, shows a toast and goes home", async () => {
    const fetchMock = stubApi(["member.manage"]);
    const user = userEvent.setup();
    const { router } = renderSection();
    const navigate = vi.spyOn(router, "navigate");
    await openDialog(user);
    await user.type(
      screen.getByLabelText("Type the workspace name to confirm"),
      "Studio",
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Delete workspace",
      }),
    );
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(
        expect.objectContaining({ to: "/", replace: true }),
      ),
    );
    const deletes = fetchMock.mock.calls
      .map(([request]) => request)
      .filter((request) => request.method === "DELETE")
      .map((request) => new URL(request.url).pathname);
    expect(deletes).toEqual([`/api/workspaces/${workspaceId}`]);
    expect(toasts.visibleToasts.map((toast) => toast.content.title)).toContain(
      "Workspace deleted.",
    );
  });

  it("shows the server error inside the dialog", async () => {
    stubApi(["member.manage"], 403);
    const user = userEvent.setup();
    renderSection();
    await openDialog(user);
    await user.type(
      screen.getByLabelText("Type the workspace name to confirm"),
      "Studio",
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Delete workspace",
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(/\S/);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(toasts.visibleToasts).toHaveLength(0);
  });
});
