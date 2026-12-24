import {
  keepPreviousData,
  useInfiniteQuery,
  useQueries,
  useQuery,
} from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import {
  Bell,
  Clock,
  Download,
  FolderPlus,
  Keyboard,
  LayoutGrid,
  type LucideIcon,
  Monitor,
  Moon,
  Plus,
  Search,
  Sun,
} from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Autocomplete,
  Dialog,
  Input,
  Modal,
  ModalOverlay,
  SearchField,
} from "react-aria-components";
import type { Workspace } from "../api/gen";
import { listBoardsOptions } from "../api/gen/@tanstack/react-query.gen";
import { getInstallMode, installMirro, subscribeInstall } from "../lib/install";
import { MOD, useTouchFirst } from "../lib/keys";
import { listRecent, subscribeRecent } from "../lib/recent";
import { setTheme } from "../lib/theme";
import { Kbd } from "../ui/Kbd";
import { Menu, MenuItem, MenuSection } from "../ui/Menu";
import { useUser } from "../features/auth/useUser";
import { NewBoardDialog } from "../features/boards/NewBoardDialog";
import { boardQuery } from "../features/boards/queries";
import { CreateWorkspaceDialog } from "../features/workspaces/CreateWorkspaceDialog";
import { workspacesQuery } from "../features/workspaces/queries";
import { filterRows } from "../features/palette/filter";
import {
  usePalette,
  type PaletteAction,
} from "../features/palette/PaletteProvider";

/** Board search waits for a pause in typing, so each key press does not send requests. */
const SEARCH_DELAY_MS = 200;
/** The palette searches this many workspaces and shows this many boards from each. */
const SEARCHED_WORKSPACES = 5;
const BOARDS_PER_WORKSPACE = 5;
const SHOWN_RECENT = 5;

interface Row {
  id: string;
  name: string;
  icon: LucideIcon;
  /** Muted text after the name, such as the workspace of a board. */
  detail?: string;
  shortcut?: string;
  run: () => void;
}

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/**
 * Boards whose names match the query, from the first workspaces of this account.
 * `settled` is false while the search for the current text is still on its way.
 * The boards of the last search stay in view until the new ones arrive.
 */
function useBoardResults(query: string, enabled: boolean) {
  const q = useDebounced(query.trim(), SEARCH_DELAY_MS);
  const workspaces = useInfiniteQuery({ ...workspacesQuery(), enabled });
  const searched = (workspaces.data?.pages[0]?.items ?? []).slice(
    0,
    SEARCHED_WORKSPACES,
  );
  const results = useQueries({
    queries: searched.map((workspace) => ({
      ...listBoardsOptions({
        path: { workspace_id: workspace.id },
        query: { q, limit: BOARDS_PER_WORKSPACE },
      }),
      enabled: enabled && q !== "",
      placeholderData: keepPreviousData,
    })),
  });
  const all = workspaces.data?.pages.flatMap((page) => page.items) ?? [];
  // Signed-out visitors have no boards to search, so nothing is on its way for them.
  if (!enabled) return { workspaces: all, boards: [], settled: true };
  if (q === "")
    return { workspaces: all, boards: [], settled: query.trim() === "" };
  const boards = results.flatMap((result, index) =>
    (result.data?.items ?? []).map((board) => ({
      board,
      workspaceName: searched[index]?.name,
    })),
  );
  const settled =
    q === query.trim() &&
    !workspaces.isLoading &&
    results.every((result) => !result.isFetching);
  return { workspaces: all, boards, settled };
}

type Creating = "board" | "workspace" | null;

/** The workspace that "New board" uses: the open one, or the first where this account can add boards. */
function useNewBoardTarget(workspaces: readonly Workspace[]): string | null {
  const params = useParams({ strict: false });
  const board = useQuery({
    ...boardQuery(params.boardId ?? ""),
    enabled: params.boardId !== undefined,
  });
  const open = params.workspaceId ?? board.data?.workspace_id;
  const canAdd = workspaces.filter((workspace) =>
    workspace.capabilities.includes("board.edit"),
  );
  return (
    canAdd.find((workspace) => workspace.id === open)?.id ??
    canAdd[0]?.id ??
    null
  );
}

/** Finds boards and runs actions from anywhere. Ctrl K or ⌘ K opens it. PaletteOverlays loads it on the first open. */
export function CommandPalette({ isOpen }: { isOpen: boolean }) {
  const { setOpen } = usePalette();
  const [creating, setCreating] = useState<Creating>(null);
  const [target, setTarget] = useState<string | null>(null);
  return (
    <>
      <ModalOverlay
        isOpen={isOpen}
        onOpenChange={setOpen}
        isDismissable
        className="bg-ink/30 motion-fade fixed inset-0 z-30 flex items-start justify-center p-4 pt-[12dvh]"
      >
        <Modal className="rounded-card border-line bg-surface text-ink shadow-float motion-pop w-full max-w-xl overflow-hidden border">
          <Dialog aria-label="Find anything" className="outline-none">
            {({ close }) => (
              <PaletteSearch
                close={close}
                onCreate={(kind, workspaceId) => {
                  setTarget(workspaceId);
                  setCreating(kind);
                }}
              />
            )}
          </Dialog>
        </Modal>
      </ModalOverlay>
      <CreateWorkspaceDialog
        isOpen={creating === "workspace"}
        onOpenChange={(open) => setCreating(open ? "workspace" : null)}
      />
      {target === null ? null : (
        <NewBoardDialog
          workspaceId={target}
          isOpen={creating === "board"}
          onOpenChange={(open) => setCreating(open ? "board" : null)}
        />
      )}
    </>
  );
}

interface PaletteSearchProps {
  close: () => void;
  onCreate: (kind: "board" | "workspace", workspaceId: string | null) => void;
}

function PaletteSearch({ close, onCreate }: PaletteSearchProps) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  // The dialog focuses itself unless focus is already inside, so the search field takes focus first.
  useEffect(() => input.current?.focus(), []);
  const navigate = useNavigate();
  const user = useUser();
  const signedIn = user !== null;
  const { registry, setShortcutsOpen } = usePalette();
  const pageActions = useSyncExternalStore(registry.subscribe, registry.get);
  const recent = useSyncExternalStore(subscribeRecent, listRecent);
  const installable =
    useSyncExternalStore(subscribeInstall, getInstallMode) !== "none";
  const touchFirst = useTouchFirst();
  const { workspaces, boards, settled } = useBoardResults(query, signedIn);
  const newBoardIn = useNewBoardTarget(workspaces);

  const openBoard = (boardId: string) =>
    void navigate({ to: "/b/$boardId", params: { boardId } });
  const action = ({ id, name, icon, shortcut, onAction }: PaletteAction) => ({
    id: `action:${id}`,
    name,
    icon,
    shortcut,
    run: onAction,
  });
  const accountActions: Row[] = signedIn
    ? [
        ...(newBoardIn === null
          ? []
          : [
              {
                id: "new-board",
                name: "New board",
                icon: Plus,
                run: () => onCreate("board", newBoardIn),
              },
            ]),
        {
          id: "new-workspace",
          name: "New workspace",
          icon: FolderPlus,
          run: () => onCreate("workspace", null),
        },
        {
          id: "notifications",
          name: "Go to notifications",
          icon: Bell,
          run: () => void navigate({ to: "/notifications" }),
        },
      ]
    : [];
  const sections: { title: string; rows: Row[] }[] = [
    {
      title: "Recent boards",
      rows: signedIn
        ? filterRows(recent, query)
            .slice(0, SHOWN_RECENT)
            .map((entry) => ({
              id: `recent:${entry.id}`,
              name: entry.name,
              icon: Clock,
              run: () => openBoard(entry.id),
            }))
        : [],
    },
    {
      title: "Boards",
      rows: boards.map(({ board, workspaceName }) => ({
        id: `board:${board.id}`,
        name: board.name,
        icon: LayoutGrid,
        detail: workspaceName,
        run: () => openBoard(board.id),
      })),
    },
    {
      title: "Actions",
      rows: filterRows(
        [
          ...pageActions.map(action),
          ...accountActions,
          {
            id: "theme-light",
            name: "Switch to light theme",
            icon: Sun,
            run: () => setTheme("light"),
          },
          {
            id: "theme-dark",
            name: "Switch to dark theme",
            icon: Moon,
            run: () => setTheme("dark"),
          },
          {
            id: "theme-system",
            name: "Use system theme",
            icon: Monitor,
            run: () => setTheme("system"),
          },
          ...(installable
            ? [
                {
                  id: "install",
                  name: "Install Mirro",
                  icon: Download,
                  run: installMirro,
                },
              ]
            : []),
          ...(touchFirst
            ? []
            : [
                {
                  id: "shortcuts",
                  name: "Show keyboard shortcuts",
                  icon: Keyboard,
                  shortcut: "?",
                  run: () => setShortcutsOpen(true),
                },
              ]),
        ],
        query,
      ),
    },
  ].filter((section) => section.rows.length > 0);
  const rows = new Map(
    sections.flatMap((section) => section.rows.map((row) => [row.id, row])),
  );

  return (
    <Autocomplete inputValue={query} onInputChange={setQuery}>
      <SearchField
        aria-label="Search boards and actions"
        className="border-line flex items-center gap-2 border-b px-4"
      >
        <Search aria-hidden size={18} className="text-muted shrink-0" />
        <Input
          ref={input}
          placeholder="Search boards and actions"
          className="placeholder:text-muted min-h-14 flex-1 bg-transparent text-lg outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        <Kbd>Esc</Kbd>
      </SearchField>
      <div className="max-h-[min(60dvh,28rem)] overflow-auto">
        <Menu
          aria-label="Results"
          onAction={(key) => {
            const row = rows.get(String(key));
            close();
            row?.run();
          }}
        >
          {sections.map((section) => (
            <MenuSection key={section.title} title={section.title}>
              {section.rows.map((row) => (
                <MenuItem key={row.id} id={row.id} textValue={row.name}>
                  <row.icon aria-hidden size={18} className="text-muted" />
                  <span className="truncate">{row.name}</span>
                  {row.detail === undefined ? null : (
                    <span className="text-muted truncate text-sm">
                      {row.detail}
                    </span>
                  )}
                  {row.shortcut === undefined ? null : (
                    <span className="ms-auto">
                      <Kbd>{row.shortcut}</Kbd>
                    </span>
                  )}
                </MenuItem>
              ))}
            </MenuSection>
          ))}
        </Menu>
        {sections.length > 0 ? null : (
          // The menu builds its rows a moment after this render, and its own empty text would read the new
          // `settled` against the old, empty rows. So the text comes from the rows of this render.
          <p role="status" className="text-muted px-4 py-8 text-center">
            {settled ? `Nothing matches “${query.trim()}”.` : "Searching"}
          </p>
        )}
      </div>
      <p className="border-line text-muted touch:hidden flex items-center gap-1.5 border-t px-4 py-2 text-sm">
        <Kbd>{MOD}</Kbd>
        <Kbd>K</Kbd>
        <span>opens this from any page.</span>
      </p>
    </Autocomplete>
  );
}
