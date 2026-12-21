import { Maximize, Minus, Plus } from "lucide-react";
import { Group } from "react-aria-components";
import { Button } from "../../ui/Button";

export function ZoomControls() {
  return (
    <Group
      aria-label="Zoom"
      className="rounded-control border-grid bg-rail absolute end-3 bottom-3 flex items-center gap-1 border p-1"
    >
      <Button variant="quiet" aria-label="Zoom out" isDisabled>
        <Minus aria-hidden size={16} />
      </Button>
      <output aria-label="Zoom level" className="min-w-12 text-center">
        100%
      </output>
      <Button variant="quiet" aria-label="Zoom in" isDisabled>
        <Plus aria-hidden size={16} />
      </Button>
      <Button variant="quiet" aria-label="Fit the board" isDisabled>
        <Maximize aria-hidden size={16} />
      </Button>
    </Group>
  );
}
