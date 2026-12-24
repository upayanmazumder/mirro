import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as Y from "yjs";
import { describe, expect, it } from "vitest";
import { SessionBanners } from "./SessionBanners";
import { SessionDock, SessionMore } from "./SessionDock";
import { readTimer, startTimer, stopTimer } from "./timer";
import { endVoting, readVoting, startVoting } from "./votes";

const USER = "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10";

describe("SessionDock", () => {
  it("names each action in the Vote and Timer popovers", async () => {
    const doc = new Y.Doc();
    render(<SessionDock doc={doc} userId={USER} />);

    await userEvent.click(screen.getByRole("button", { name: "Vote" }));
    expect(
      screen.getByRole("dialog", { name: "Vote on notes" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Start voting" }));
    expect(readVoting(doc, USER).voting?.active).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Vote" }));
    expect(
      screen.getByText("Everyone gets 3 votes. Select a note to vote."),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "End voting" }));

    await userEvent.click(screen.getByRole("button", { name: "Timer" }));
    await userEvent.click(screen.getByRole("button", { name: "Start timer" }));
    expect(readTimer(doc)).not.toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Timer" }));
    expect(
      screen.getByRole("button", { name: "Restart timer" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Stop timer" }));
    expect(readTimer(doc)).toBeNull();
  });
});

describe("SessionMore", () => {
  it("holds both the voting and the timer controls for phones", async () => {
    const doc = new Y.Doc();
    render(<SessionMore doc={doc} userId={USER} />);

    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const dialog = screen.getByRole("dialog", { name: "More" });
    expect(dialog).toContainElement(
      screen.getByRole("button", { name: "Start voting" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Start timer" }));
    expect(readTimer(doc)).not.toBeNull();
  });

  it("puts the page's tools above Vote and Timer and lets them close the sheet", async () => {
    const doc = new Y.Doc();
    render(
      <SessionMore
        doc={doc}
        userId={USER}
        tools={(close) => (
          <button type="button" onClick={close}>
            Rectangle
          </button>
        )}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const dialog = screen.getByRole("dialog", { name: "More" });
    const pick = within(dialog).getByRole("button", { name: "Rectangle" });
    expect(
      pick.compareDocumentPosition(
        within(dialog).getByRole("button", { name: "Start voting" }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await userEvent.click(pick);
    expect(screen.queryByRole("dialog", { name: "More" })).toBeNull();
  });
});

describe("SessionBanners", () => {
  it("tells people who cannot edit that only editors vote", () => {
    const doc = new Y.Doc();
    startVoting(doc, USER, 3);
    render(<SessionBanners doc={doc} userId={USER} canEdit={false} />);
    expect(
      screen.getByText("Voting is on. Only editors can vote."),
    ).toBeInTheDocument();
  });

  it("keeps one timer pill in place while the clock ticks and other banners come and go", async () => {
    const doc = new Y.Doc();
    render(<SessionBanners doc={doc} userId={USER} canEdit />);
    act(() => startTimer(doc, USER, 180_000));
    const pill = screen.getByRole("timer", { name: "Time left" }).parentElement;
    expect(pill).toHaveTextContent("3:00Stop timer");

    // Count what mounts and unmounts from here on, as the QA probe does.
    const changes: string[] = [];
    const note = (records: MutationRecord[]) => {
      for (const record of records) {
        for (const node of record.addedNodes)
          if (node.nodeType === 1) changes.push(`added ${node.textContent}`);
        for (const node of record.removedNodes)
          if (node.nodeType === 1) changes.push(`removed ${node.textContent}`);
      }
    };
    const watcher = new MutationObserver(note);
    watcher.observe(document.body, { childList: true, subtree: true });
    // The clock ticks four times a second, and the vote banner above the pill comes and goes.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    act(() => startVoting(doc, USER, 3));
    expect(screen.getByText(/Voting: 3 of 3/)).toBeVisible();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    act(() => endVoting(doc));
    note(watcher.takeRecords());
    watcher.disconnect();

    expect(screen.getByRole("timer", { name: "Time left" }).parentElement).toBe(
      pill,
    );
    expect(pill).toBeInTheDocument();
    expect(
      changes.filter((change) => /Stop timer|\d:\d\d/.test(change)),
    ).toEqual([]);
    act(() => stopTimer(doc));
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
  });
});
