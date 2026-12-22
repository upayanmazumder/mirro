import { Fragment } from "react";
import { MOD } from "../lib/keys";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Kbd } from "../ui/Kbd";
import { TOOLS } from "../features/canvas/tools";
import { usePalette } from "../features/palette/PaletteProvider";

interface Shortcut {
  name: string;
  /** Keys pressed together. Alternatives such as the four arrows go in one string. */
  keys: readonly string[];
}

// These rows mirror features/canvas/shortcuts.ts and the canvas input, so a key changed there changes here too.
const groups: { title: string; shortcuts: readonly Shortcut[] }[] = [
  {
    title: "Tools",
    shortcuts: TOOLS.map((tool) => ({ name: tool.name, keys: [tool.key] })),
  },
  {
    title: "Editing",
    shortcuts: [
      { name: "Undo", keys: [MOD, "Z"] },
      { name: "Redo", keys: [MOD, "Shift", "Z"] },
      { name: "Duplicate", keys: [MOD, "D"] },
      { name: "Delete", keys: ["Delete"] },
      { name: "Bring forward", keys: ["]"] },
      { name: "Send backward", keys: ["["] },
      { name: "Edit text", keys: ["Enter"] },
      { name: "Clear selection", keys: ["Esc"] },
    ],
  },
  {
    title: "Moving around",
    shortcuts: [
      { name: "Move", keys: ["Arrow keys"] },
      { name: "Move a little", keys: ["Shift", "Arrow keys"] },
      { name: "Pan while held", keys: ["Space"] },
      { name: "Find anything", keys: [MOD, "K"] },
      { name: "Show shortcuts", keys: ["?"] },
    ],
  },
];

/** Lists every key the board and the app answer to. The ? key and the account menu open it. */
export function ShortcutsSheet({ isOpen }: { isOpen: boolean }) {
  const { setShortcutsOpen } = usePalette();
  return (
    <Dialog
      title="Keyboard shortcuts"
      size="lg"
      isOpen={isOpen}
      onOpenChange={setShortcutsOpen}
    >
      {({ close }) => (
        <>
          <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
            {groups.map((group) => (
              <section
                key={group.title}
                aria-labelledby={`shortcuts-${group.title}`}
                className="flex flex-col gap-2"
              >
                <h3 id={`shortcuts-${group.title}`} className="font-bold">
                  {group.title}
                </h3>
                <dl className="flex flex-col gap-1.5">
                  {group.shortcuts.map((shortcut) => (
                    <div
                      key={shortcut.name}
                      className="flex items-center justify-between gap-3"
                    >
                      <dt>{shortcut.name}</dt>
                      <dd className="flex shrink-0 items-center gap-1">
                        {shortcut.keys.map((key, index) => (
                          <Fragment key={key}>
                            {index > 0 ? (
                              <span aria-hidden className="text-muted text-xs">
                                +
                              </span>
                            ) : null}
                            <Kbd>{key}</Kbd>
                          </Fragment>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
          <div className="flex justify-end">
            <Button variant="primary" onPress={close}>
              Close
            </Button>
          </div>
        </>
      )}
    </Dialog>
  );
}
