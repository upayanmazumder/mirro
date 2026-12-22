import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { useState } from "react";
import { toUserMessage } from "../../api/errors";
import type { Workspace } from "../../api/gen";
import { mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { ColorSwatches, STICKY_FILLS } from "../../ui/ColorSwatches";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { TextField } from "../../ui/TextField";
import { showToast } from "../../ui/Toasts";
import { workspaceQuery, workspacesQuery } from "./queries";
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
  const queryClient = useQueryClient();
  const { data: workspace } = useSuspenseQuery(workspaceQuery(workspaceId));
  const [icon, setIcon] = useState(workspace.icon ?? "");
  const [color, setColor] = useState<Color>(workspace.color);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    ...mutations.updateWorkspace(),
    onSuccess: async (updated) => {
      queryClient.setQueryData(workspaceQuery(workspaceId).queryKey, updated);
      await queryClient.invalidateQueries({
        queryKey: workspacesQuery().queryKey,
      });
      showToast({ title: "Workspace look saved", tone: "success" });
    },
  });

  function submit() {
    const trimmed = icon.trim();
    const problem = iconProblem(trimmed);
    setErrors(problem === null ? {} : { icon: problem });
    if (problem !== null) return;
    save.mutate({
      path: { workspace_id: workspaceId },
      body: { icon: trimmed === "" ? null : trimmed, color },
    });
  }

  return (
    <Form label="Workspace look" errors={errors} onSubmit={submit}>
      <div className="flex items-center gap-3">
        <WorkspaceIcon
          workspace={{ name: workspace.name, icon: icon.trim() || null, color }}
          size={48}
        />
        <p className="text-muted text-sm">
          This is how the workspace shows in lists and menus.
        </p>
      </div>
      <div className="max-w-sm">
        <TextField
          label="Icon (optional)"
          name="icon"
          description="One emoji, or leave empty to show initials."
          autoComplete="off"
          value={icon}
          onChange={setIcon}
        />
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
      <FormError message={save.error ? toUserMessage(save.error) : null} />
      <div>
        <Button type="submit" variant="primary" isPending={save.isPending}>
          Save changes
        </Button>
      </div>
    </Form>
  );
}
