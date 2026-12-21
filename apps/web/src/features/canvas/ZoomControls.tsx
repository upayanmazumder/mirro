import { Maximize, Minus, Plus } from "lucide-react";
import { Group } from "react-aria-components";
import { Button } from "../../ui/Button";
import { MAX_ZOOM, MIN_ZOOM } from "./camera";

/** One zoom step from the buttons. */
const ZOOM_STEP = 1.25;

interface ZoomControlsProps {
  zoom: number;
  onZoom: (factor: number) => void;
  onFit: () => void;
}

export function ZoomControls({ zoom, onZoom, onFit }: ZoomControlsProps) {
  return (
    <Group
      aria-label="Zoom"
      className="rounded-control border-grid bg-rail absolute end-3 bottom-3 flex items-center gap-1 border p-1"
    >
      <Button
        variant="quiet"
        aria-label="Zoom out"
        isDisabled={zoom <= MIN_ZOOM}
        onPress={() => onZoom(1 / ZOOM_STEP)}
      >
        <Minus aria-hidden size={16} />
      </Button>
      <output aria-label="Zoom level" className="min-w-12 text-center">
        {Math.round(zoom * 100)}%
      </output>
      <Button
        variant="quiet"
        aria-label="Zoom in"
        isDisabled={zoom >= MAX_ZOOM}
        onPress={() => onZoom(ZOOM_STEP)}
      >
        <Plus aria-hidden size={16} />
      </Button>
      <Button variant="quiet" aria-label="Fit the board" onPress={onFit}>
        <Maximize aria-hidden size={16} />
      </Button>
    </Group>
  );
}
