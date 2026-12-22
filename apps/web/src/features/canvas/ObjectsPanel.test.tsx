import { createObject, type BoardObject } from "@mirro/board-model";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { axeViolations } from "../../test/render";
import { groupByFrame, objectLabel, ObjectsPanel } from "./ObjectsPanel";
import { createCanvasSession } from "./session";

const USER = "0b9e7c34-5c1a-4f1e-9a51-3b8d2c7a9e10";

function board() {
  const session = createCanvasSession("board-1");
  const { doc } = session;
  const frame = createObject(
    doc,
    { type: "frame", x: 0, y: 0, w: 500, h: 500, text: "Ideas", z: "a0" },
    { createdBy: USER },
  );
  const inside = createObject(
    doc,
    {
      type: "sticky",
      x: 10,
      y: 10,
      w: 100,
      h: 100,
      text: "Ship  it",
      z: "a1",
      parent: frame,
    },
    { createdBy: USER },
  );
  const loose = createObject(
    doc,
    { type: "rect", x: 900, y: 900, w: 50, h: 50, z: "a2" },
    { createdBy: USER },
  );
  session.scene.connect();
  return { session, frame, inside, loose };
}

describe("objectLabel", () => {
  it("names the type and the text", () => {
    const object = { type: "sticky", text: " Plan\nQ3 " } as BoardObject;
    expect(objectLabel(object)).toBe("Sticky note: Plan Q3");
    expect(objectLabel({ type: "rect", text: "" } as BoardObject)).toBe(
      "Rectangle",
    );
  });
});

describe("objectLabel for a connector", () => {
  const { session, inside, loose } = board();
  const at = (objectId: string | null) => ({
    objectId,
    anchor: "right" as const,
    x: 0,
    y: 0,
  });
  const connect = (from: string | null, to: string | null) =>
    session.scene.get(
      createObject(
        session.doc,
        {
          type: "connector",
          x: 0,
          y: 0,
          w: 10,
          h: 10,
          from: at(from),
          to: at(to),
        },
        { createdBy: USER },
      ),
    ) as BoardObject;
  const label = (connector: BoardObject) =>
    objectLabel(connector, session.scene.get);

  it("names the two objects that it joins", () => {
    expect(label(connect(inside, loose))).toBe(
      "Connector: Ship it to Rectangle",
    );
  });

  it("cuts long text and stays plain while an end is free", () => {
    const long = session.scene.get(
      createObject(
        session.doc,
        {
          type: "sticky",
          x: 0,
          y: 0,
          w: 10,
          h: 10,
          text: "A very long note that goes on and on",
        },
        { createdBy: USER },
      ),
    ) as BoardObject;
    expect(label(connect(long.id, inside))).toBe(
      "Connector: A very long note that g… to Ship it",
    );
    expect(label(connect(inside, null))).toBe("Connector");
    expect(label(connect("gone", inside))).toBe("Connector");
  });
});

describe("groupByFrame", () => {
  it("puts each frame first in its group and loose objects last", () => {
    const { session, frame, inside, loose } = board();
    const groups = groupByFrame(session.scene.all());
    expect(groups.map((group) => group.name)).toEqual([
      "Frame: Ideas",
      "Not in a frame",
    ]);
    expect(groups[0]?.objects.map((object) => object.id)).toEqual([
      frame,
      inside,
    ]);
    expect(groups[1]?.objects.map((object) => object.id)).toEqual([loose]);
  });
});

describe("ObjectsPanel", () => {
  it("lists objects by frame, syncs the selection, and passes axe", async () => {
    const { session, inside } = board();
    const { container } = render(<ObjectsPanel session={session} synced />);
    const grid = screen.getByRole("grid", { name: "Objects" });
    expect(within(grid).getByText("Not in a frame")).toBeDefined();
    await userEvent.click(
      within(grid).getByRole("row", { name: "Sticky note: Ship it" }),
    );
    expect(session.store.getState().selection).toEqual([inside]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows a message when the board is empty, and passes axe", async () => {
    const { container } = render(
      <ObjectsPanel session={createCanvasSession("board-2")} synced />,
    );
    expect(screen.getByText("Add a note and it shows up here.")).toBeDefined();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows placeholder rows, not the empty message, until the board has synced", async () => {
    const session = createCanvasSession("board-2");
    session.scene.connect();
    const { container, rerender } = render(
      <ObjectsPanel session={session} synced={false} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading the board.");
    expect(
      screen.queryByText("Add a note and it shows up here."),
    ).not.toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    rerender(<ObjectsPanel session={session} synced />);
    expect(screen.getByText("Add a note and it shows up here.")).toBeVisible();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("never shows the empty message while a first sync brings the objects", () => {
    const session = createCanvasSession("board-4");
    const disconnect = session.scene.connect();
    const { rerender } = render(
      <ObjectsPanel session={session} synced={false} />,
    );
    // Like the QA probe, read the text of everything that was added or removed, and every text change,
    // since a flash can end within one frame.
    const seen: string[] = [];
    const watcher = new MutationObserver((records) => {
      for (const record of records)
        for (const node of [
          ...record.addedNodes,
          ...record.removedNodes,
          ...(record.type === "characterData" ? [record.target] : []),
        ])
          if (node.textContent?.includes("Add a note"))
            seen.push(node.textContent);
    });
    watcher.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    // The doc fills and the connection reports synced in one step, as the first server copy arrives.
    act(() => {
      createObject(
        session.doc,
        { type: "sticky", x: 0, y: 0, w: 100, h: 100, text: "From server" },
        { createdBy: USER },
      );
      rerender(<ObjectsPanel session={session} synced />);
    });
    expect(
      screen.getByRole("row", { name: "Sticky note: From server" }),
    ).toBeDefined();
    // The watcher reports after the step, so the check waits for it.
    return Promise.resolve().then(() => {
      watcher.disconnect();
      disconnect();
      expect(seen).toEqual([]);
    });
  });

  it("lists an object that another client creates after the panel shows", () => {
    const session = createCanvasSession("board-3");
    const other = new Y.Doc();
    // The second client sends its updates to this client as a remote transaction, as the realtime provider does.
    other.on("update", (update: Uint8Array) =>
      Y.applyUpdate(session.doc, update, "remote"),
    );
    const disconnect = session.scene.connect();
    render(<ObjectsPanel session={session} synced />);
    act(() => {
      createObject(
        other,
        { type: "sticky", x: 0, y: 0, w: 100, h: 100, text: "From Ana" },
        { createdBy: USER },
      );
    });
    expect(
      screen.getByRole("row", { name: "Sticky note: From Ana" }),
    ).toBeDefined();
    disconnect();
  });
});

describe("ObjectsPanel votes", () => {
  const votesFor = (counts: Record<string, number>, revealed: boolean) => ({
    active: !revealed,
    revealed,
    count: (id: string) => counts[id] ?? 0,
    cast: () => false,
  });

  it("shows your own votes while voting runs", () => {
    const { session, inside } = board();
    render(
      <ObjectsPanel
        session={session}
        synced
        votes={votesFor({ [inside]: 2 }, false)}
      />,
    );
    expect(
      screen.getByRole("row", { name: /Ship it, Your votes: 2/ }),
    ).toBeInTheDocument();
  });

  it("lists the most voted notes first after the vote ends, with the frame on top", () => {
    const session = createCanvasSession("board-2");
    const make = (text: string, z: string) =>
      createObject(
        session.doc,
        { type: "sticky", x: 0, y: 0, w: 100, h: 100, text, z },
        { createdBy: USER },
      );
    const first = make("First", "a0");
    const second = make("Second", "a1");
    session.scene.connect();
    render(
      <ObjectsPanel
        session={session}
        synced
        votes={votesFor({ [first]: 1, [second]: 3 }, true)}
      />,
    );
    const rows = screen
      .getAllByRole("row")
      .map((row) => row.getAttribute("aria-label"))
      .filter((name) => name !== null);
    expect(rows).toEqual([
      "Sticky note: Second, 3 votes",
      "Sticky note: First, 1 vote",
    ]);
  });
});
