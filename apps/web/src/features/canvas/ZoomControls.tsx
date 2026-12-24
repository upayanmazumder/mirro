import { Maximize, Minus, Plus } from "lucide-react";
import { Group } from "react-aria-components";
import { Button } from "../../ui/Button";
import { Tooltip } from "../../ui/Tooltip";
import { MAX_ZOOM, MIN_ZOOM } from "./camera";

/** One zoom step from the buttons. */
const ZOOM_STEP = 1.25;

interface ZoomControlsProps {
  zoom: number;
  onZoom: (factor: number) => void;
  onFit: () => void;
}

/**
 * The zoom controls sit at the bottom right. The tool dock is 588 px wide for people who can edit, and it stays centered,
 * so the two clear each other only when the canvas is about 980 px wide or more (measured at 320 to 2560 px).
 * Below 63rem the controls move up above the dock. The minimap uses the same width to stay above them.
 */
export function ZoomControls({ zoom, onZoom, onFit }: ZoomControlsProps) {
  return (
    <Group
      aria-label="Zoom"
      data-corner-control
      className="rounded-card border-line bg-surface shadow-float absolute end-3 bottom-3 z-10 flex items-center gap-0.5 border p-1 @max-[63rem]:bottom-[4.5rem]"
    >
      <Tooltip label="Zoom out">
        <Button
          variant="quiet"
          isIconOnly
          aria-label="Zoom out"
          isDisabled={zoom <= MIN_ZOOM}
          onPress={() => onZoom(1 / ZOOM_STEP)}
        >
          <Minus aria-hidden size={20} />
        </Button>
      </Tooltip>
      <output
        aria-label="Zoom level"
        className="text-muted min-w-12 text-center text-sm tabular-nums"
      >
        {Math.round(zoom * 100)}%
      </output>
      <Tooltip label="Zoom in">
        <Button
          variant="quiet"
          isIconOnly
          aria-label="Zoom in"
          isDisabled={zoom >= MAX_ZOOM}
          onPress={() => onZoom(ZOOM_STEP)}
        >
          <Plus aria-hidden size={20} />
        </Button>
      </Tooltip>
      <Tooltip label="Fit the board">
        <Button
          variant="quiet"
          isIconOnly
          aria-label="Fit the board"
          onPress={onFit}
        >
          <Maximize aria-hidden size={20} />
        </Button>
      </Tooltip>
    </Group>
  );
}
