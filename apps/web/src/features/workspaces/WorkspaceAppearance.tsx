import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Workspace } from "../../api/gen";
import { Button } from "../../ui/Button";
import { ColorSwatches, STICKY_FILLS } from "../../ui/ColorSwatches";
import { Form } from "../../ui/Form";
import { TextField } from "../../ui/TextField";
import { showToast } from "../../ui/Toasts";
import { workspaceQuery } from "./queries";
import { useUpdateWorkspace } from "./useUpdateWorkspace";
import { WorkspaceIcon } from "./WorkspaceIcon";

type Color = Workspace["color"];

/** The API stores the color by name, and the swatches use the same names as the sticky fills. */
const colorHex = (color: Color) =>
  STICKY_FILLS.find((fill) => fill.name.toLowerCase() === color)?.hex ?? null;

const graphemes = new Intl.Segmenter();
/** The API keeps at most 8 characters, which fits one emoji with its modifiers. */
const MAX_ICON_LENGTH = 8;

function iconProblem(icon: string): string | null {
  if (icon === "") return null;
  const single = Array.from(graphemes.segment(icon)).length === 1;
  const emoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(icon);
  if (!single || !emoji) return "Enter one emoji, or leave the field empty.";
  if (Array.from(icon).length > MAX_ICON_LENGTH)
    return "This emoji is too long. Choose a simpler one.";
  return null;
}

/** The owner picks the workspace's emoji and color. Everyone sees them next to the workspace name. */
export function WorkspaceAppearance({ workspaceId }: { workspaceId: string }) {
  const { data: workspace } = useSuspenseQuery(workspaceQuery(workspaceId));
  const [icon, setIcon] = useState(workspace.icon ?? "");
  const [color, setColor] = useState<Color>(workspace.color);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useUpdateWorkspace(workspaceId);

  function submit() {
    const trimmed = icon.trim();
    const problem = iconProblem(trimmed);
    setErrors(problem === null ? {} : { icon: problem });
    if (problem !== null) return;
    save.mutate(
      {
        path: { workspace_id: workspaceId },
        body: { icon: trimmed === "" ? null : trimmed, color },
      },
      {
        onSuccess: () =>
          showToast({ title: "Workspace look saved", tone: "success" }),
      },
    );
  }

  return (
    <Form label="Workspace look" errors={errors} onSubmit={submit}>
      <div className="flex items-start gap-3">
        <div className="w-32">
          <TextField
            label="Icon (optional)"
            name="icon"
            description="One emoji, or empty for initials."
            autoComplete="off"
            value={icon}
            onChange={setIcon}
          />
        </div>
        {/* The margin skips the 30px label and centers the 40px preview on the 44px input. */}
        <div className="mt-8">
          <WorkspaceIcon
            workspace={{
              name: workspace.name,
              icon: icon.trim() || null,
              color,
            }}
            size={40}
          />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="font-bold">Color</span>
        <ColorSwatches
          label="Color"
          value={colorHex(color)}
          onChange={(hex) => {
            const fill = STICKY_FILLS.find((option) => option.hex === hex);
            if (fill) setColor(fill.name.toLowerCase() as Color);
          }}
        />
      </div>
      <div>
        <Button type="submit" variant="primary">
          Save changes
        </Button>
      </div>
    </Form>
  );
}
