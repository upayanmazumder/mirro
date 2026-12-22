import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ChevronsUpDown, Plus } from "lucide-react";
import { useState } from "react";
import { MenuTrigger } from "react-aria-components";
import { Button } from "../../ui/Button";
import { Menu, MenuItem, MenuSection } from "../../ui/Menu";
import { Popover } from "../../ui/Popover";
import { lazyDialog } from "../../lib/lazyDialog";
import { workspacesQuery } from "./queries";
import { WorkspaceIcon } from "./WorkspaceIcon";

const CreateWorkspaceDialog = lazyDialog(() =>
  import("./CreateWorkspaceDialog").then((m) => m.CreateWorkspaceDialog),
);

const NEW_WORKSPACE = "new-workspace";

/**
 * Moves between workspaces from any page. The button shows the open workspace when there is one.
 * Its name is the visible workspace name, and the menu role tells screen readers that it opens a list.
 */
export function WorkspaceSwitcher({ currentId }: { currentId?: string }) {
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const query = useInfiniteQuery(workspacesQuery());
  const workspaces = query.data?.pages.flatMap((page) => page.items) ?? [];
  const current = workspaces.find((workspace) => workspace.id === currentId);

  return (
    <>
      <MenuTrigger>
        <Button variant="quiet" className="max-w-[min(14rem,40vw)] px-2">
          {current ? <WorkspaceIcon workspace={current} size={24} /> : null}
          {/* Phones have no room for the name next to the search and account buttons, so the tile stands in. The name stays for screen readers. */}
          <span className={current ? "truncate max-sm:sr-only" : "truncate"}>
            {current?.name ?? "Workspaces"}
          </span>
          <ChevronsUpDown aria-hidden size={16} className="text-muted" />
        </Button>
        <Popover placement="bottom start" className="w-64">
          <Menu
            onAction={(key) => {
              if (key === NEW_WORKSPACE) setCreating(true);
              else
                void navigate({
                  to: "/w/$workspaceId",
                  params: { workspaceId: String(key) },
                });
            }}
          >
            {workspaces.length > 0 ? (
              <MenuSection title="Workspaces">
                {workspaces.map((workspace) => (
                  <MenuItem
                    key={workspace.id}
                    id={workspace.id}
                    textValue={workspace.name}
                  >
                    <WorkspaceIcon workspace={workspace} size={24} />
                    <span className="truncate">{workspace.name}</span>
                  </MenuItem>
                ))}
              </MenuSection>
            ) : null}
            <MenuSection aria-label="Create">
              <MenuItem id={NEW_WORKSPACE} textValue="New workspace">
                <Plus aria-hidden size={16} />
                New workspace
              </MenuItem>
            </MenuSection>
          </Menu>
        </Popover>
      </MenuTrigger>
      <CreateWorkspaceDialog isOpen={creating} onOpenChange={setCreating} />
    </>
  );
}
