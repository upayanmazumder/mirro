import { createObject } from "@mirro/board-model";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Thread } from "../../api/gen";
import { configureClient } from "../../api/client";
import {
  axeViolations,
  jsonResponse,
  renderWithProviders,
} from "../../test/render";
import { CommentPins } from "./CommentPins";
import { CommentsPanel } from "./CommentsPanel";

configureClient();

const boardId = "7d1f5a40-0c3e-4b8a-9f61-2a4b6c8d0e12";
const olive = {
  id: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  email: "olive@mirro.demo",
  name: "Olive",
  avatar_url: null,
};
const thread: Thread = {
  id: "5c2e9b71-3a4d-4f6e-8b0c-1d2e3f4a5b6c",
  board_id: boardId,
  object_id: "gone",
  anchor_x: 0,
  anchor_y: 0,
  resolved_at: null,
  created_by: olive.id,
  author: olive,
  created_at: "2026-12-21T10:00:00Z",
  comments: [
    {
      id: "6d3f0c82-4b5e-4a7f-9c1d-2e3f4a5b6c7d",
      thread_id: "5c2e9b71-3a4d-4f6e-8b0c-1d2e3f4a5b6c",
      author_id: olive.id,
      author: olive,
      body: `Ask @[Olive](user:${olive.id})`,
      mentions: [olive.id],
      reactions: [],
      created_at: "2026-12-21T10:00:00Z",
      edited_at: null,
      deleted_at: null,
    },
  ],
};

function stubApi(threads: Thread[] = [thread]) {
  const fetch = vi.fn((request: Request) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/members")) {
      return Promise.resolve(
        jsonResponse(200, {
          items: [{ user: olive, role: "editor" }],
          next_cursor: null,
        }),
      );
    }
    if (request.method === "POST" || request.method === "PATCH") {
      return Promise.resolve(jsonResponse(201, thread));
    }
    return Promise.resolve(
      jsonResponse(200, { items: threads, next_cursor: null }),
    );
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const sent = (fetch: ReturnType<typeof stubApi>, method: string) =>
  fetch.mock.calls
    .map(([request]) => request)
    .filter((request) => request.method === method);

function boardDoc() {
  const doc = new Y.Doc();
  createObject(
    doc,
    {
      type: "sticky",
      x: 10,
      y: 20,
      w: 100,
      h: 50,
      text: "Ship it",
    },
    { createdBy: olive.id },
  );
  return doc;
}

describe("CommentsPanel", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows a thread whose object is gone under detached comments, and passes axe", async () => {
    stubApi();
    const { container } = renderWithProviders(
      <CommentsPanel
        boardId={boardId}
        userId={olive.id}
        canComment
        doc={boardDoc()}
      />,
    );
    const detached = await screen.findByRole("list", {
      name: "Detached comments",
    });
    expect(detached).toHaveTextContent("Ask @Olive");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows API author names and avatars for system and former members", async () => {
    const ai = {
      id: "7e4f1d93-5c6e-4b80-8d2e-3f4a5b6c7d8e",
      name: "Mirro AI",
      avatar_url: null,
    };
    const former = {
      id: "8f502ea4-6d7f-4c91-9e3f-4a5b6c7d8e9f",
      name: "Former editor",
      avatar_url: "https://avatars.githubusercontent.com/u/123",
    };
    const aiThread = {
      ...thread,
      created_by: ai.id,
      author: ai,
      comments: thread.comments.flatMap((comment) => [
        {
          ...comment,
          author_id: ai.id,
          author: ai,
        },
        {
          ...comment,
          id: "90613fb5-7e80-4da2-8f40-5b6c7d8e9f00",
          author_id: former.id,
          author: former,
          body: "I agree.",
        },
      ]),
    };
    stubApi([aiThread]);
    renderWithProviders(
      <CommentsPanel
        boardId={boardId}
        userId={olive.id}
        canComment={false}
        doc={null}
      />,
    );

    await userEvent.click(
      await screen.findByRole("button", { name: /Mirro AI/ }),
    );
    const comments = screen.getByRole("list", { name: "Comments" });
    expect(within(comments).getByText("Mirro AI")).toBeVisible();
    expect(within(comments).getByText("Former editor")).toBeVisible();
    expect(
      within(comments).getByRole("img", { name: "Former editor" }),
    ).toHaveAttribute("src", former.avatar_url);
    expect(screen.queryByText("A board member")).toBeNull();
  });

  it("lets a viewer read threads but not add comments", async () => {
    stubApi();
    renderWithProviders(
      <CommentsPanel
        boardId={boardId}
        userId="viewer"
        canComment={false}
        doc={null}
      />,
    );
    await screen.findByText(
      "You can read comments on this board but not add them.",
    );
    expect(screen.queryByRole("form", { name: "New comment" })).toBeNull();
  });

  it("adds a mention from the picker and creates a pinned thread on the object", async () => {
    const fetch = stubApi();
    renderWithProviders(
      <CommentsPanel
        boardId={boardId}
        userId={olive.id}
        canComment
        doc={boardDoc()}
      />,
    );
    const form = await screen.findByRole("form", { name: "New comment" });
    await userEvent.click(screen.getByRole("button", { name: /Comment on/ }));
    await userEvent.click(
      await screen.findByRole("option", { name: "Sticky: Ship it" }),
    );
    await userEvent.type(within(form).getByLabelText("New comment"), "Ask");
    await userEvent.type(
      within(form).getByRole("combobox", { name: "Mention a board member" }),
      "Ol",
    );
    await userEvent.click(await screen.findByRole("option", { name: "Olive" }));
    expect(within(form).getByLabelText("New comment")).toHaveValue(
      `Ask @[Olive](user:${olive.id}) `,
    );
    await userEvent.click(
      within(form).getByRole("button", { name: "Add comment" }),
    );

    await waitFor(() => expect(sent(fetch, "POST")).toHaveLength(1));
    const [create] = sent(fetch, "POST");
    expect(create?.headers.get("Idempotency-Key")).toBeTruthy();
    const body = (await create?.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      anchor_x: 110,
      anchor_y: 20,
      body: `Ask @[Olive](user:${olive.id})`,
    });
    expect(body.object_id).toEqual(expect.any(String));
  });

  it("resolves a thread with the toggle", async () => {
    const fetch = stubApi();
    renderWithProviders(
      <CommentsPanel
        boardId={boardId}
        userId={olive.id}
        canComment
        doc={null}
      />,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: /Ask @Olive/ }),
    );
    await userEvent.click(screen.getByRole("switch", { name: "Resolved" }));
    await waitFor(() => expect(sent(fetch, "PATCH")).toHaveLength(1));
    expect(await sent(fetch, "PATCH")[0]?.json()).toEqual({ resolved: true });
  });

  it("pins an open thread at its anchor in screen space", async () => {
    const pinned = { ...thread, object_id: null, anchor_x: 110, anchor_y: 20 };
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          jsonResponse(200, { items: [pinned], next_cursor: null }),
        ),
      ),
    );
    renderWithProviders(
      <CommentPins
        boardId={boardId}
        userId={olive.id}
        canComment
        doc={null}
        camera={{ x: 10, y: 0, zoom: 2 }}
      />,
    );
    const pin = await screen.findByRole("button", {
      name: /Comment thread by Olive/,
    });
    expect(pin.parentElement).toHaveStyle({ left: "200px", top: "40px" });
  });
});
