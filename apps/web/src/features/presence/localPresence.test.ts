import { describe, expect, it } from "vitest";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { createLocalPresence } from "./localPresence";
import { MAX_SELECTION } from "./state";

describe("createLocalPresence", () => {
  it("sends at most the selection that peers draw", () => {
    const awareness = new Awareness(new Y.Doc());
    const presence = createLocalPresence(awareness, {
      id: "u1",
      name: "Mira",
      color: "#2F5FD0",
    });
    presence.start();
    presence.setSelection(
      Array.from(
        { length: MAX_SELECTION + 50 },
        (_, index) => `object-${index}`,
      ),
    );
    presence.stop();
    presence.start();
    const state = awareness.getLocalState() as { selection: string[] };
    expect(state.selection).toHaveLength(MAX_SELECTION);
    awareness.destroy();
  });
});
