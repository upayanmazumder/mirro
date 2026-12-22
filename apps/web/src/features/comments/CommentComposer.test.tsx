import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { configureClient } from "../../api/client";
import { jsonResponse, renderWithProviders } from "../../test/render";
import { CommentComposer } from "./CommentComposer";

configureClient();

const boardId = "7d1f5a40-0c3e-4b8a-9f61-2a4b6c8d0e12";
const olive = {
  id: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  email: "olive@mirro.demo",
  name: "Olive",
  avatar_url: null,
};
const mira = {
  id: "1c6f305b-2d3e-4f60-9bac-1d2e3f4a5b6c",
  email: "mira@mirro.demo",
  name: "Mira",
  avatar_url: null,
};

/** The member search answers with the members whose name starts with q. */
function stubMembers() {
  const fetch = vi.fn((request: Request) => {
    const q = (new URL(request.url).searchParams.get("q") ?? "").toLowerCase();
    const items = [olive, mira]
      .filter((user) => user.name.toLowerCase().startsWith(q))
      .map((user) => ({ user, role: "editor" }));
    return Promise.resolve(jsonResponse(200, { items, next_cursor: null }));
  });
  vi.stubGlobal("fetch", fetch);
}

async function field() {
  const onSubmit = vi.fn(() => Promise.resolve(true));
  // A popover or dialog around the field closes on an Escape that reaches the document.
  const onKeyDown = vi.fn();
  document.addEventListener("keydown", onKeyDown);
  onTestFinished(() => document.removeEventListener("keydown", onKeyDown));
  renderWithProviders(
    <CommentComposer
      boardId={boardId}
      label="Reply"
      submitLabel="Reply"
      isPending={false}
      onSubmit={onSubmit}
    />,
  );
  return { onSubmit, onKeyDown, box: await screen.findByLabelText("Reply") };
}

describe("CommentComposer mentions", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lists members after an @, and the arrow keys with Enter pick one", async () => {
    stubMembers();
    const { box } = await field();
    await userEvent.type(box, "Hi @");
    expect(await screen.findAllByRole("option")).toHaveLength(2);
    expect(box).toHaveAttribute("aria-activedescendant");

    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(box).toHaveValue(`Hi @[Mira](user:${mira.id}) `);
    expect(screen.queryByRole("listbox")).toBeNull();

    await userEvent.type(box, "thanks");
    expect(box).toHaveValue(`Hi @[Mira](user:${mira.id}) thanks`);
  });

  it("narrows the list as letters follow the @", async () => {
    stubMembers();
    const { box } = await field();
    await userEvent.type(box, "@Ol");
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    expect(screen.getByRole("option", { name: "Olive" })).toBeVisible();
    await userEvent.click(screen.getByRole("option", { name: "Olive" }));
    expect(box).toHaveValue(`@[Olive](user:${olive.id}) `);
  });

  it("does not offer a member from the search before the one for the new letters", async () => {
    stubMembers();
    const { box } = await field();
    await userEvent.type(box, "@");
    expect(await screen.findAllByRole("option")).toHaveLength(2);
    // The search for "Ol" has not run yet, so the list still holds both members.
    await userEvent.type(box, "Ol");
    expect(screen.getAllByRole("option")).toHaveLength(1);
    await userEvent.keyboard("{Enter}");
    expect(box).toHaveValue(`@[Olive](user:${olive.id}) `);
  });

  it("closes on Escape without passing the key on, and an email opens nothing", async () => {
    stubMembers();
    const { box, onKeyDown } = await field();
    await userEvent.type(box, "@");
    await screen.findAllByRole("option");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onKeyDown).not.toHaveBeenCalledWith(
      expect.objectContaining({ key: "Escape" }),
    );
    await userEvent.type(box, "ol");
    expect(screen.queryByRole("listbox")).toBeNull();

    await userEvent.clear(box);
    await userEvent.type(box, "mail me@mirro.dev");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByText("No member has this name.")).toBeNull();
  });
});
