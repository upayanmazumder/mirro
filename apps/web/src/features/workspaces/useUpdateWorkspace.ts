import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toUserMessage } from "../../api/errors";
import type { Workspace } from "../../api/gen";
import { mutations } from "../../api/mutations";
import { showToast } from "../../ui/Toasts";
import { workspaceQuery, workspacesQuery } from "./queries";

type Change = Partial<Pick<Workspace, "name" | "icon" | "color">>;

/** Copies the changed fields, so a patch without a field keeps its old value. */
function applyChange(workspace: Workspace, change: Change): Workspace {
  return {
    ...workspace,
    ...(change.name === undefined ? {} : { name: change.name }),
    ...(change.icon === undefined ? {} : { icon: change.icon }),
    ...(change.color === undefined ? {} : { color: change.color }),
  };
}

/**
 * Saves a workspace name, icon, or color. The page, the switcher, and the home list show it before the server answers.
 * A failed save puts the old values back and says why in a toast.
 */
export function useUpdateWorkspace(workspaceId: string) {
  const queryClient = useQueryClient();
  const oneKey = workspaceQuery(workspaceId).queryKey;
  const listKey = workspacesQuery().queryKey;
  return useMutation({
    ...mutations.updateWorkspace(),
    onMutate: async ({ body }) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: oneKey }),
        queryClient.cancelQueries({ queryKey: listKey }),
      ]);
      const previousOne = queryClient.getQueryData<Workspace>(oneKey);
      const previousList = queryClient.getQueryData(listKey);
      if (previousOne)
        queryClient.setQueryData(oneKey, applyChange(previousOne, body));
      if (previousList)
        queryClient.setQueryData(listKey, {
          ...previousList,
          pages: previousList.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.id === workspaceId ? applyChange(item, body) : item,
            ),
          })),
        });
      return { previousOne, previousList };
    },
    onError: (error, _variables, context) => {
      if (context?.previousOne)
        queryClient.setQueryData(oneKey, context.previousOne);
      if (context?.previousList)
        queryClient.setQueryData(listKey, context.previousList);
      showToast({ title: toUserMessage(error), tone: "danger" });
    },
    onSuccess: (updated) => queryClient.setQueryData(oneKey, updated),
    onSettled: () => queryClient.invalidateQueries({ queryKey: listKey }),
  });
}
