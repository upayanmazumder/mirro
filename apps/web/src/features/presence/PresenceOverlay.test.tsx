import { createObject } from "@mirro/board-model";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
} from "y-protocols/awareness";
import * as Y from "yjs";
import type { User } from "../../api/gen";
import type { OverlayCamera } from "./camera";
import { PeopleList } from "./PeopleList";
import { PresenceOverlay } from "./PresenceOverlay";

const self = {
  id: "me",
  name: "Me",
  email: "me@example.com",
  avatar_url: null,
} as unknown as User;

const camera: OverlayCamera = {
  zoom: 2,
  toScreen: (point) => ({ x: point.x * 2 + 10, y: point.y * 2 + 10 }),
  toWorld: (point) => ({ x: (point.x - 10) / 2, y: (point.y - 10) / 2 }),
};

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
    const { container } = render(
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
    const surface = container.firstElementChild as HTMLElement;
    fireEvent.pointerMove(surface, { clientX: 30, clientY: 50 });
    act(() => {
      vi.advanceTimersByTime(33);
    });
    expect(awareness.getLocalState()).toMatchObject({
      user: { id: "me", name: "Me" },
      cursor: { x: 10, y: 20 },
      selection: ["a"],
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
