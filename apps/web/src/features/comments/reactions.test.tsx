import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CommentReaction, Thread } from "../../api/gen";
import { configureClient } from "../../api/client";
import { jsonResponse, renderWithProviders } from "../../test/render";
import { CommentsPanel } from "./CommentsPanel";
import { toggleReaction } from "./reactions";

configureClient();

const boardId = "7d1f5a40-0c3e-4b8a-9f61-2a4b6c8d0e12";
const olive = {
  id: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  email: "olive@mirro.demo",
  name: "Olive",
  avatar_url: null,
};
const commentId = "6d3f0c82-4b5e-4a7f-9c1d-2e3f4a5b6c7d";

function thread(reactions: CommentReaction[]): Thread {
  return {
    id: "5c2e9b71-3a4d-4f6e-8b0c-1d2e3f4a5b6c",
    board_id: boardId,
    object_id: null,
    anchor_x: 0,
    anchor_y: 0,
    resolved_at: null,
    created_by: olive.id,
    author: olive,
    created_at: "2026-12-21T10:00:00Z",
    comments: [
      {
        id: commentId,
        thread_id: "5c2e9b71-3a4d-4f6e-8b0c-1d2e3f4a5b6c",
        author_id: olive.id,
        author: olive,
        body: "Ship it",
        mentions: [],
        reactions,
        created_at: "2026-12-21T10:00:00Z",
        edited_at: null,
        deleted_at: null,
      },
    ],
  };
}

describe("toggleReaction", () => {
  it("adds this user's reaction in API order and removes it down to zero", () => {
    const start: CommentReaction[] = [
      { reaction: "eyes", count: 2, mine: false },
    ];
    const added = toggleReaction(start, "heart", true);
    expect(added).toEqual([
      { reaction: "heart", count: 1, mine: true },
      { reaction: "eyes", count: 2, mine: false },
    ]);
    expect(toggleReaction(added, "eyes", true)).toContainEqual({
      reaction: "eyes",
      count: 3,
      mine: true,
    });
    expect(toggleReaction(added, "heart", false)).toEqual(start);
  });

  it("ignores a second add of the same reaction", () => {
    const mine: CommentReaction[] = [
      { reaction: "tada", count: 1, mine: true },
    ];
    expect(toggleReaction(mine, "tada", true)).toEqual(mine);
  });
});

describe("ReactionBar", () => {
  afterEach(() => vi.unstubAllGlobals());

  function serve(reactionStatus: number) {
    let resolveReaction: (response: Response) => void = () => undefined;
    const fetch = vi.fn((request: Request) => {
      if (new URL(request.url).pathname.includes("/reactions/"))
        return new Promise<Response>((resolve) => {
          resolveReaction = resolve;
        });
      return Promise.resolve(
        jsonResponse(200, {
          items: [thread([{ reaction: "heart", count: 1, mine: false }])],
          next_cursor: null,
        }),
      );
    });
    vi.stubGlobal("fetch", fetch);
    return {
      fetch,
      answer: () =>
        resolveReaction(
          reactionStatus === 204
            ? new Response(null, { status: 204 })
            : jsonResponse(reactionStatus, {
                error: { code: "internal", message: "Something failed." },
              }),
        ),
    };
  }

  async function openThread() {
    renderWithProviders(
      <CommentsPanel boardId={boardId} user={olive} canComment doc={null} />,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: /Ship it/ }),
    );
    return screen.getByRole("list", { name: "Reactions" });
  }

  it("counts the reaction before the server answers", async () => {
    const { fetch, answer } = serve(204);
    const bar = await openThread();
    await userEvent.click(
      within(bar).getByRole("button", { name: "Heart, 1 person" }),
    );
    expect(
      within(bar).getByRole("button", { name: "Heart, 2 people" }),
    ).toHaveAttribute("aria-pressed", "true");
    const put = fetch.mock.calls
      .map(([request]) => request)
      .find((request) => request.method === "PUT");
    expect(new URL(put?.url ?? "", "http://x").pathname).toMatch(
      new RegExp(`/comments/${commentId}/reactions/heart$`),
    );
    answer();
  });

  it("puts the old count back when the server refuses", async () => {
    const { answer } = serve(500);
    const bar = await openThread();
    await userEvent.click(
      within(bar).getByRole("button", { name: "Heart, 1 person" }),
    );
    expect(
      within(bar).getByRole("button", { name: "Heart, 2 people" }),
    ).toBeInTheDocument();
    answer();
    await waitFor(() =>
      expect(
        within(bar).getByRole("button", { name: "Heart, 1 person" }),
      ).toHaveAttribute("aria-pressed", "false"),
    );
  });
});
