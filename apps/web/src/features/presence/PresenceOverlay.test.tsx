import { createObject } from "@mirro/board-model";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
} from "y-protocols/awareness";
import * as Y from "yjs";
import type { User } from "../../api/gen";
import type { OverlayCamera } from "./camera";
import { FollowBanner } from "./FollowBanner";
import { PeopleList } from "./PeopleList";
import { PresenceOverlay } from "./PresenceOverlay";

const self = {
  id: "me",
  name: "Me",
  email: "me@example.com",
  avatar_url: null,
} as unknown as User;

const camera: OverlayCamera = { x: -5, y: -5, zoom: 2 };

function addPeer(awareness: Awareness, state: Record<string, unknown>) {
  const peer = new Awareness(new Y.Doc());
  peer.setLocalState(state);
  act(() =>
    applyAwarenessUpdate(
      awareness,
      encodeAwarenessUpdate(peer, [peer.clientID]),
      "remote",
    ),
  );
  return peer;
}

describe("PresenceOverlay", () => {
  // jsdom has no ResizeObserver. This one reports a 400 by 300 overlay once.
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly report: () => void) {}
        observe() {
          this.report();
        }
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("draws remote cursors with names and remote selection outlines", () => {
    const doc = new Y.Doc();
    const id = createObject(
      doc,
      { type: "rect", x: 5, y: 5, w: 20, h: 10 },
      { createdBy: "u2" },
    );
    const awareness = new Awareness(doc);
    render(
      <div>
        <PresenceOverlay
          awareness={awareness}
          doc={doc}
          user={self}
          camera={camera}
          selection={[]}
        />
      </div>,
    );
    addPeer(awareness, {
      user: { id: "u2", name: "Ravi", color: "#1F7A4D" },
      cursor: { x: 1, y: 2 },
      selection: [id, "missing"],
    });

    expect(screen.getByText("Ravi")).toBeInTheDocument();
    expect(screen.getByTestId("remote-cursor")).toHaveStyle({
      transform: "translate(12px, 14px)",
    });
    const outline = screen.getByTestId("remote-selection");
    expect(outline).toHaveStyle({ width: "40px", height: "20px" });
    expect(screen.getAllByTestId("remote-selection")).toHaveLength(1);
    awareness.destroy();
  });

  it("publishes the local cursor in board coordinates", () => {
    vi.useFakeTimers();
    const doc = new Y.Doc();
    const awareness = new Awareness(doc);
    render(
      <div>
        <PresenceOverlay
          awareness={awareness}
          doc={doc}
          user={self}
          camera={camera}
          selection={["a"]}
        />
      </div>,
    );
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 400, height: 300 }),
    );
    fireEvent.pointerMove(window, { clientX: 30, clientY: 50 });
    act(() => {
      vi.advanceTimersByTime(33);
    });
    expect(awareness.getLocalState()).toMatchObject({
      user: { id: "me", name: "Me" },
      cursor: { x: 10, y: 20 },
      selection: ["a"],
      view: { x: -5, y: -5, zoom: 2, w: 400, h: 300 },
    });
    awareness.destroy();
    vi.useRealTimers();
  });
});

describe("PeopleList", () => {
  it("lists each person once", () => {
    const awareness = new Awareness(new Y.Doc());
    render(<PeopleList awareness={awareness} self={self} />);
    const ravi = { id: "u2", name: "Ravi", color: "#1F7A4D" };
    addPeer(awareness, { user: ravi, cursor: null, selection: [] });
    addPeer(awareness, { user: ravi, cursor: null, selection: [] });
    addPeer(awareness, { user: { id: "me", name: "Me", color: "#1F7A4D" } });

    const list = screen.getByRole("list", { name: "People on this board" });
    expect(list.querySelectorAll("li")).toHaveLength(2);
    expect(screen.getByRole("img", { name: "Ravi" })).toBeInTheDocument();
    awareness.destroy();
  });
});

describe("following", () => {
  const ravi = { id: "u2", name: "Ravi", color: "#1F7A4D" };
  const view = { x: 10, y: 20, zoom: 1, w: 800, h: 600 };

  it("follows a person from the people list and stops on a second press", async () => {
    const awareness = new Awareness(new Y.Doc());
    const onFollow = vi.fn();
    const { rerender } = render(
      <PeopleList
        awareness={awareness}
        self={self}
        follow={{ following: null, onFollow }}
      />,
    );
    addPeer(awareness, { user: ravi, cursor: null, selection: [] });
    const leader = addPeer(awareness, {
      user: ravi,
      cursor: null,
      selection: [],
      view,
    });
    const button = screen.getByRole("button", { name: "Follow Ravi" });
    await userEvent.click(button);
    expect(onFollow).toHaveBeenLastCalledWith(leader.clientID);

    rerender(
      <PeopleList
        awareness={awareness}
        self={self}
        follow={{ following: leader.clientID, onFollow }}
      />,
    );
    expect(button).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(button);
    expect(onFollow).toHaveBeenLastCalledWith(null);
    awareness.destroy();
  });

  it("offers no follow button for a person whose client sends no view", () => {
    const awareness = new Awareness(new Y.Doc());
    render(
      <PeopleList
        awareness={awareness}
        self={self}
        follow={{ following: null, onFollow: vi.fn() }}
      />,
    );
    addPeer(awareness, { user: ravi, cursor: null, selection: [] });
    expect(screen.getByRole("img", { name: "Ravi" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Follow Ravi" }),
    ).not.toBeInTheDocument();
    awareness.destroy();
  });

  it("passes the leader's view on, names the leader, and stops when the leader leaves", async () => {
    const awareness = new Awareness(new Y.Doc());
    const leader = addPeer(awareness, {
      user: ravi,
      cursor: null,
      selection: [],
      view,
    });
    const onView = vi.fn();
    const onStop = vi.fn();
    render(
      <FollowBanner
        awareness={awareness}
        following={leader.clientID}
        onView={onView}
        onStop={onStop}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Following Ravi");
    expect(onView).toHaveBeenCalledWith(view);
    // A cursor move with the same view does not move the camera again.
    leader.setLocalStateField("cursor", { x: 1, y: 1 });
    act(() =>
      applyAwarenessUpdate(
        awareness,
        encodeAwarenessUpdate(leader, [leader.clientID]),
        "remote",
      ),
    );
    expect(onView).toHaveBeenCalledTimes(1);

    await userEvent.click(
      screen.getByRole("button", { name: "Stop following" }),
    );
    expect(onStop).toHaveBeenCalledTimes(1);

    leader.setLocalState(null);
    act(() =>
      applyAwarenessUpdate(
        awareness,
        encodeAwarenessUpdate(leader, [leader.clientID]),
        "remote",
      ),
    );
    expect(onStop).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Following Ravi")).not.toBeInTheDocument();
    awareness.destroy();
  });
});
