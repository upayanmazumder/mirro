import { useEffect } from "react";
import { lazyDialog, whenIdle } from "../lib/lazyDialog";
import { usePalette } from "../features/palette/PaletteProvider";

const CommandPalette = lazyDialog(() =>
  import("./CommandPalette").then((m) => m.CommandPalette),
);
const ShortcutsSheet = lazyDialog(() =>
  import("./ShortcutsSheet").then((m) => m.ShortcutsSheet),
);

/**
 * Mounts the command palette and the shortcuts sheet on their first open.
 * The keys that open them stay in PaletteProvider, and the code downloads when the browser is idle.
 */
export function PaletteOverlays() {
  const { isOpen, shortcutsOpen } = usePalette();
  useEffect(() => {
    whenIdle(() => {
      CommandPalette.preload();
      ShortcutsSheet.preload();
    });
  }, []);
  return (
    <>
      <CommandPalette isOpen={isOpen} />
      <ShortcutsSheet isOpen={shortcutsOpen} />
    </>
  );
}
