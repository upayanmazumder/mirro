import { Download } from "lucide-react";
import { useState } from "react";
import { MenuButton } from "../../ui/MenuButton";
import type { ExportFormat } from "./export/run";
import type { Scene } from "./scene";

const FORMATS: { id: ExportFormat; name: string }[] = [
  { id: "png", name: "PNG image" },
  { id: "svg", name: "SVG image" },
  { id: "pdf", name: "PDF document" },
];

interface ExportMenuProps {
  scene: Scene;
  /** The board name. The file name comes from it. */
  name: string;
}

export function ExportMenu({ scene, name }: ExportMenuProps) {
  const [status, setStatus] = useState("");
  const [isPending, setPending] = useState(false);

  async function run(format: ExportFormat) {
    setPending(true);
    setStatus("");
    try {
      // The export code and jsPDF load only when someone exports.
      const { exportBoard } = await import("./export/run");
      const saved = await exportBoard(scene, format, name);
      setStatus(
        saved
          ? `The ${format.toUpperCase()} file is ready.`
          : "The board is empty. Add an object, then export again.",
      );
    } catch {
      setStatus("The export did not finish. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="absolute end-3 top-3 flex flex-col items-end gap-1">
      <MenuButton
        label="Export the board"
        items={FORMATS}
        onAction={(format) => void run(format)}
        isPending={isPending}
      >
        <Download aria-hidden size={16} />
        Export
      </MenuButton>
      <p role="status" className="text-ink text-sm">
        {status}
      </p>
    </div>
  );
}
