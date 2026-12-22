import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as Y from "yjs";
import { describe, expect, it } from "vitest";
import { SessionBanners } from "./SessionBanners";
import { SessionDock, SessionMore } from "./SessionDock";
import { readTimer } from "./timer";
import { readVoting, startVoting } from "./votes";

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
      screen.getByText("Everyone gets 3 votes. Click a note to vote."),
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
    const dialog = screen.getByRole("dialog", { name: "Vote and timer" });
    expect(dialog).toContainElement(
      screen.getByRole("button", { name: "Start voting" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Start timer" }));
    expect(readTimer(doc)).not.toBeNull();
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
});
