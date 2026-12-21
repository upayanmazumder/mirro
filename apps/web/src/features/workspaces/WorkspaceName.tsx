import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { toUserMessage } from "../../api/errors";
import { mutations } from "../../api/mutations";
import { FormError } from "../../ui/FormError";
import { NameField } from "../../ui/NameField";
import { workspaceQuery } from "./queries";

/** Workspace rename shares the owner-only rule of board rename, so it uses the same capability. */
export function WorkspaceName({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient();
  const { data: workspace } = useSuspenseQuery(workspaceQuery(workspaceId));
  const rename = useMutation({
    ...mutations.updateWorkspace(),
    onSuccess: (updated) =>
      queryClient.setQueryData(workspaceQuery(workspaceId).queryKey, updated),
  });
  return (
    <div className="flex flex-col gap-1">
      <NameField
        label="Workspace name"
        value={workspace.name}
        isDisabled={!workspace.capabilities.includes("board.rename")}
        onSave={(name) =>
          rename.mutate({ path: { workspace_id: workspaceId }, body: { name } })
        }
      />
      <FormError message={rename.error ? toUserMessage(rename.error) : null} />
    </div>
  );
}
