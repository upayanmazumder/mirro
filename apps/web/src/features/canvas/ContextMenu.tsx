import type { Point } from "@mirro/board-model";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Lock,
  LockOpen,
  Maximize,
  MessageSquarePlus,
  Palette,
  SquareDashedMousePointer,
  StickyNote,
  Trash2,
  Undo2,
  Vote,
} from "lucide-react";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { Keyboard } from "react-aria-components";
import { useStore } from "zustand";
import { Menu, MenuItem, SubmenuTrigger } from "../../ui/Menu";
import { STICKY_FILLS } from "../../ui/ColorSwatches";
import { toCanvas } from "./camera";
import { clipboard } from "./clipboard";
import { duplicate, setLocked, setStyle, toBack, toFront } from "./commands";
import { HIT_PIXELS } from "./gesture";
import { PointPopover } from "./PointPopover";
import { editable, screenBox } from "./selection-style";
import type { CanvasSession } from "./session";
import type { VoteState } from "./vote-state";
import { deleteSelection, pasteCopies, placeShape } from "./shortcuts";

/** Where the menu opens, in canvas element pixels, and whether it is about the selection. */
export interface MenuAnchor {
  x: number;
  y: number;
  onObject: boolean;
  /** True when the keyboard opened the menu over empty space, so the point is only the middle of the view. */
  atMiddle?: boolean;
}

const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl";

interface ContextMenuProps {
  session: Pick<CanvasSession, "doc" | "scene" | "store" | "host">;
  userId: string;
  canEdit: boolean;
  announce: (message: string) => void;
  anchor: MenuAnchor | null;
  onAnchorChange: (anchor: MenuAnchor | null) => void;
  /** Opens the comment form at the point. Without it the menu has no Add comment item. */
  onComment?: (at: Point) => void;
  onFit: () => void;
  /** Dot voting. While it is active a sticky has Vote and Remove my vote items. */
  votes?: VoteState;
}

function Shortcut({ children }: { children: string }) {
  return (
    <Keyboard className="text-muted ml-auto pl-4 text-sm">{children}</Keyboard>
  );
}

function Row({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <>
      <span className="text-muted grid size-4 place-items-center">{icon}</span>
      {children}
    </>
  );
}

/** The menu opens beside the selection when the keyboard asks for it. */
function selectionAnchor(
  session: ContextMenuProps["session"],
  width: number,
  height: number,
): MenuAnchor {
  const { scene, store } = session;
  const { selection, camera } = store.getState();
  const box = screenBox(
    selection.flatMap((id) => scene.get(id) ?? []),
    camera,
  );
  if (box === null)
    return { x: width / 2, y: height / 2, onObject: false, atMiddle: true };
  return {
    x: Math.min(Math.max(box.x + box.w, 0), width),
    y: Math.min(Math.max(box.y, 0), height),
    onObject: true,
  };
}

/**
 * Picks what the menu is about at a canvas element point. An object under the point joins the selection
 * unless it is already in it, and empty space clears the selection.
 */
export function anchorAt(
  { scene, store }: Pick<ContextMenuProps["session"], "scene" | "store">,
  local: Point,
): MenuAnchor {
  const state = store.getState();
  const hit = scene.hitAt(
    toCanvas(state.camera, local),
    HIT_PIXELS / state.camera.zoom,
  );
  if (hit === null) state.select([]);
  else if (!state.selection.includes(hit.id)) state.select([hit.id]);
  return { ...local, onObject: hit !== null };
}

/**
 * Listens for a right click on the canvas and for Shift+F10 or the Menu key.
 * A click on an object selects it first, so the menu acts on what the person pointed at.
 */
function useMenuTriggers(
  session: ContextMenuProps["session"],
  open: (anchor: MenuAnchor) => void,
): void {
  const { host } = session;
  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const fromKeyboard = () =>
      open(selectionAnchor(session, element.clientWidth, element.clientHeight));
    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      if (!(event.target instanceof HTMLCanvasElement)) {
        // A menu key press fires on the focused canvas element instead of under the pointer.
        if (event.target === element) fromKeyboard();
        return;
      }
      const box = element.getBoundingClientRect();
      open(
        anchorAt(session, {
          x: event.clientX - box.left,
          y: event.clientY - box.top,
        }),
      );
    };
    const onKey = (event: KeyboardEvent) => {
      const menuKey =
        event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");
      if (!menuKey || event.target !== element) return;
      event.preventDefault();
      fromKeyboard();
    };
    element.addEventListener("contextmenu", onContextMenu);
    element.addEventListener("keydown", onKey);
    return () => {
      element.removeEventListener("contextmenu", onContextMenu);
      element.removeEventListener("keydown", onKey);
    };
  }, [host, open, session]);
}

/** The right-click menu of the canvas. It has selection items over objects and board items over empty space. */
export function ContextMenu({
  session,
  userId,
  canEdit,
  announce,
  anchor,
  onAnchorChange,
  onComment,
  onFit,
  votes,
}: ContextMenuProps) {
  const { doc, scene, store } = session;
  useMenuTriggers(session, onAnchorChange);
  const selection = useStore(store, (state) => state.selection);
  const all = useSyncExternalStore(scene.subscribe, scene.snapshot);
  if (anchor === null) return null;
  const chosen = new Set(selection);
  const objects = all.filter((object) => chosen.has(object.id));
  const onObject = anchor.onObject && objects.length > 0;
  const fills = editable(objects, "fill");
  const locking = objects.some((object) => !object.locked);
  const canPaste = canEdit && !clipboard.isEmpty;
  const close = () => onAnchorChange(null);
  const at = (): Point => toCanvas(store.getState().camera, anchor);
  const only = objects.length === 1 ? objects[0] : undefined;
  const voteFor =
    votes?.active === true && canEdit && only?.type === "sticky"
      ? { votes, id: only.id }
      : null;
  const actions: Record<string, () => void> = {
    copy: () => clipboard.copy(scene, selection),
    paste: () =>
      pasteCopies({ doc, scene, store, userId }, onObject ? undefined : at()),
    duplicate: () =>
      store.getState().select(duplicate(doc, scene, selection, userId)),
    front: () => toFront(doc, scene, selection),
    back: () => toBack(doc, scene, selection),
    lock: () => setLocked(doc, selection, locking),
    comment: () => onComment?.(anchor),
    delete: () => deleteSelection({ doc, scene, store, announce }),
    note: () =>
      placeShape(
        { doc, scene, store, userId },
        "sticky",
        at(),
        anchor.atMiddle === true,
      ),
    all: () => store.getState().select(scene.all().map((object) => object.id)),
    fit: onFit,
    vote: () => voteFor?.votes.cast(voteFor.id, false),
    unvote: () => voteFor?.votes.cast(voteFor.id, true),
  };

  return (
    <PointPopover
      x={anchor.x}
      y={anchor.y}
      isOpen
      onClose={close}
      className="min-w-60"
    >
      <Menu
        aria-label={onObject ? "Selection actions" : "Board actions"}
        // eslint-disable-next-line jsx-a11y/no-autofocus -- A menu opened without a trigger button must take focus itself, as the ARIA menu pattern asks.
        autoFocus="first"
        onAction={(key) => {
          close();
          actions[String(key)]?.();
        }}
      >
        {onObject ? (
          <>
            {voteFor !== null ? (
              <>
                <MenuItem id="vote" textValue="Vote for this note">
                  <Row icon={<Vote aria-hidden size={16} />}>
                    Vote for this note
                  </Row>
                </MenuItem>
                {voteFor.votes.count(voteFor.id) > 0 ? (
                  <MenuItem id="unvote" textValue="Remove my vote">
                    <Row icon={<Undo2 aria-hidden size={16} />}>
                      Remove my vote
                    </Row>
                  </MenuItem>
                ) : null}
              </>
            ) : null}
            <MenuItem id="copy" textValue="Copy">
              <Row icon={<Copy aria-hidden size={16} />}>Copy</Row>
              <Shortcut>{`${MOD} C`}</Shortcut>
            </MenuItem>
            {canPaste ? (
              <MenuItem id="paste" textValue="Paste">
                <Row icon={<ClipboardPaste aria-hidden size={16} />}>Paste</Row>
                <Shortcut>{`${MOD} V`}</Shortcut>
              </MenuItem>
            ) : null}
            {canEdit ? (
              <>
                <MenuItem id="duplicate" textValue="Duplicate">
                  <Row icon={<CopyPlus aria-hidden size={16} />}>Duplicate</Row>
                  <Shortcut>{`${MOD} D`}</Shortcut>
                </MenuItem>
                <MenuItem id="front" textValue="Bring to front">
                  <Row icon={<ArrowUpToLine aria-hidden size={16} />}>
                    Bring to front
                  </Row>
                </MenuItem>
                <MenuItem id="back" textValue="Send to back">
                  <Row icon={<ArrowDownToLine aria-hidden size={16} />}>
                    Send to back
                  </Row>
                </MenuItem>
                {fills.length > 0 ? (
                  <SubmenuTrigger
                    textValue="Color"
                    label={
                      <Row icon={<Palette aria-hidden size={16} />}>Color</Row>
                    }
                  >
                    {STICKY_FILLS.map((fill) => (
                      <MenuItem
                        key={fill.hex}
                        id={fill.hex}
                        textValue={fill.name}
                        onAction={() => {
                          close();
                          setStyle(
                            doc,
                            fills.map((object) => object.id),
                            { fill: fill.hex },
                          );
                        }}
                      >
                        <span
                          aria-hidden
                          className="border-ink/15 size-4 rounded-full border"
                          style={{ backgroundColor: fill.hex }}
                        />
                        {fill.name}
                      </MenuItem>
                    ))}
                  </SubmenuTrigger>
                ) : null}
                <MenuItem id="lock" textValue={locking ? "Lock" : "Unlock"}>
                  <Row
                    icon={
                      locking ? (
                        <Lock aria-hidden size={16} />
                      ) : (
                        <LockOpen aria-hidden size={16} />
                      )
                    }
                  >
                    {locking ? "Lock" : "Unlock"}
                  </Row>
                </MenuItem>
              </>
            ) : null}
            {onComment === undefined ? null : (
              <MenuItem id="comment" textValue="Add comment">
                <Row icon={<MessageSquarePlus aria-hidden size={16} />}>
                  Add comment
                </Row>
              </MenuItem>
            )}
            {canEdit ? (
              <MenuItem id="delete" textValue="Delete">
                <Row icon={<Trash2 aria-hidden size={16} />}>Delete</Row>
                <Shortcut>Del</Shortcut>
              </MenuItem>
            ) : null}
          </>
        ) : (
          <>
            {canPaste ? (
              <MenuItem id="paste" textValue="Paste">
                <Row icon={<ClipboardPaste aria-hidden size={16} />}>Paste</Row>
                <Shortcut>{`${MOD} V`}</Shortcut>
              </MenuItem>
            ) : null}
            {canEdit ? (
              <MenuItem id="note" textValue="Add a note here">
                <Row icon={<StickyNote aria-hidden size={16} />}>
                  Add a note here
                </Row>
              </MenuItem>
            ) : null}
            <MenuItem id="all" textValue="Select all">
              <Row icon={<SquareDashedMousePointer aria-hidden size={16} />}>
                Select all
              </Row>
              <Shortcut>{`${MOD} A`}</Shortcut>
            </MenuItem>
            <MenuItem id="fit" textValue="Fit the board">
              <Row icon={<Maximize aria-hidden size={16} />}>Fit the board</Row>
            </MenuItem>
          </>
        )}
      </Menu>
    </PointPopover>
  );
}
