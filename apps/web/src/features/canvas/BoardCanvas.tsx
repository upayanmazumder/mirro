import { bounds, type BoardObject, type Point } from "@mirro/board-model";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type * as Y from "yjs";
import { useStore } from "zustand";
import { useTouchFirst } from "../../lib/keys";
import { themeStore } from "../../lib/theme";
import { debounce } from "../../lib/timing";
import { useMediaQuery } from "../../lib/useMediaQuery";
import { watchRemoteChanges } from "./announcer";
import { Dialog } from "react-aria-components";
import { authorLabel } from "./authors";
import { anchorAt, ContextMenu, type MenuAnchor } from "./ContextMenu";
import { zoomAt } from "./camera";
import { readTheme } from "./draw";
import { attachInput } from "./input";
import { ExportMenu } from "./ExportMenu";
import { Minimap } from "./Minimap";
import { animateCamera } from "./motion";
import { LockHint } from "./LockHint";
import { emptyOverlay } from "./overlay";
import { firstOpenCamera, saveCamera } from "./persist";
import { PointPopover } from "./PointPopover";
import { Renderer } from "./renderer";
import { SelectionToolbar } from "./SelectionToolbar";
import { createCanvasSession, fitBoard, type CanvasSession } from "./session";
import { StartHint } from "./StartHint";
import { TextEditor } from "./TextEditor";
import { ToolDock } from "./ToolDock";
import { TopStack } from "./TopStack";
import type { VoteState } from "./vote-state";
import { ZoomControls } from "./ZoomControls";

interface BoardCanvasProps {
  boardId: string;
  userId: string;
  canEdit: boolean;
  /** The board name. Exported files take their name from it. */
  name?: string;
  /** The board document. Without it the canvas edits a local document. */
  doc?: Y.Doc;
  /** The state that the canvas shares with the Objects panel. Without it the canvas makes its own. */
  session?: CanvasSession;
  /**
   * Renders a DOM layer over the canvas, such as remote cursors and selections.
   * A canvas point (px, py) shows at ((px - x) * zoom, (py - y) * zoom) in the layer.
   * The layer also gets the ids that this user has selected.
   */
  layer?: (
    camera: { x: number; y: number; zoom: number },
    selection: readonly string[],
  ) => ReactNode;
  /** Controls that the page adds at the end of the tool dock. */
  dockEnd?: ReactNode;
  /**
   * True once the doc holds the server copy. With it the canvas shows the start hint on an empty board.
   * Without it the canvas never shows the hint.
   */
  synced?: boolean;
  /** Names of the people on the board by user id. Stickies show their author's initials. */
  authors?: ReadonlyMap<string, string>;
  /** The system user that Mo's objects are credited to. It is not a board member, so its stickies show "Mo". */
  aiUserId?: string;
  /**
   * Renders the form that adds a comment to the object. The canvas shows it in a popover at the selection.
   * Without it the canvas offers no comment action.
   */
  comment?: (object: BoardObject, close: () => void) => ReactNode;
  /** Dot voting. While it is active a click on a sticky places a vote. */
  votes?: VoteState;
  /** Buttons that the page adds to the tool dock, after Undo and Redo. */
  dockActions?: ReactNode;
  /** Renders the reaction control of the selection toolbar for the selected sticky notes. */
  react?: (ids: readonly string[]) => ReactNode;
  /** How far the chips under a note reach below it on screen. The selection toolbar stays clear of them. */
  reserve?: (object: BoardObject, zoom: number) => number;
  /** Controls for people who can edit on phones, where the dock has no room for dockActions. */
  dockMore?: ReactNode;
  /** Banners for the top center, such as voting and the result from Mo. The canvas stacks them in a column. */
  top?: ReactNode;
}

/** The map needs room beside the tool dock, so it shows on wide screens only. */
const MAP_QUERY = "(min-width: 1024px)";
/** The selection toolbar needs room beside the dock, so phones go without it. */
const TABLET_QUERY = "(min-width: 768px)";

/** Read by screen readers when the canvas takes focus. Every gesture here is in input.ts and touch.ts. */
const TOUCH_HELP =
  "Tap the sticky note tool, then tap the board to add a note. Tap an object to select it. Drag it to move it. Drag with two fingers to move around the board, or pinch to zoom. Press and hold for more actions.";

const KEY_HELP =
  "Press S for a sticky note, then press Enter to add it in the middle of the view. Use the Objects panel to find objects. Press Enter on an object there to show it here. Press the arrow keys to move the selected object 8 pixels. Hold Shift to move it 1 pixel. Press Enter to edit its text. Press Delete to remove it. Press Control C to copy it and Control V to paste. Press Control A to select everything. Press Shift F10 for more actions. Press Control Z to undo and Control Shift Z to redo. Press Escape to clear the selection.";

/**
 * The board canvas: a base canvas for objects, an overlay canvas for handles and previews,
 * and a DOM layer for the text editor and any layer that the caller adds.
 */
export function BoardCanvas({
  boardId,
  userId,
  canEdit,
  name = "board",
  doc: shared,
  session: given,
  layer,
  dockEnd,
  synced,
  authors,
  aiUserId = "",
  comment,
  votes,
  dockActions,
  react,
  reserve,
  dockMore,
  top: banners,
}: BoardCanvasProps) {
  const [own] = useState(() => createCanvasSession(boardId, shared));
  const session = given ?? own;
  const { doc, scene, store, undo, motion, highlight } = session;
  const [overlay] = useState(emptyOverlay);
  const [message, setMessage] = useState("");
  const help = useId();
  const { host } = session;
  const base = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  const camera = useStore(store, (state) => state.camera);
  const selection = useStore(store, (state) => state.selection);
  const editing = useStore(store, (state) => state.editing);
  const stack = useRef<HTMLDivElement>(null);
  // The author names arrive after the renderer starts, so the renderer reads the latest names through a ref.
  const painter = useRef<Renderer | null>(null);
  const names = useRef(authors);
  // Input reads the latest vote state through a ref, so a new vote does not reattach the input.
  const voting = useRef(votes);
  const aiUser = useRef(aiUserId);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const [commentAt, setCommentAt] = useState<{
    at: Point;
    object: BoardObject;
  } | null>(null);
  const touchFirst = useTouchFirst();
  const hasMap = useMediaQuery(MAP_QUERY);
  // Phones have no room for the floating toolbar. A long press opens the same actions as a menu.
  const isPhone = !useMediaQuery(TABLET_QUERY);
  // The live region only speaks when its text changes, so a repeated summary gets a different ending.
  const announce = useCallback(
    (text: string) =>
      setMessage((previous) => (previous === text ? `${text}\u00a0` : text)),
    [],
  );

  // The first sync loads the board as it was, so only changes after it are announced.
  // A canvas without a realtime connection has nothing to wait for.
  const hasSynced = useRef(synced !== false);
  useEffect(() => {
    if (synced === true) hasSynced.current = true;
  }, [synced]);

  useEffect(() => {
    const element = host.current;
    if (element === null || base.current === null || top.current === null)
      return;
    const disconnect = scene.connect();
    const disconnectUndo = undo.connect();
    const stopAnnouncer = watchRemoteChanges(
      doc,
      announce,
      () => hasSynced.current,
    );
    const renderer = new Renderer(
      base.current,
      top.current,
      scene,
      () => ({ ...store.getState(), overlay, motion }),
      readTheme(element),
    );
    renderer.setAuthorLabel((id) => {
      return authorLabel(id, names.current, aiUser.current);
    });
    renderer.setVoteCount((id) => voting.current?.count(id) ?? 0);
    painter.current = renderer;
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined)
        renderer.resize(
          entry.contentRect.width,
          entry.contentRect.height,
          devicePixelRatio,
        );
    });
    observer.observe(element);
    const stopScene = scene.subscribe((ids) => renderer.forget(ids));
    const stopMotion = motion.subscribe(() => renderer.invalidate());
    const stopHighlight = highlight.subscribe((ids, until) =>
      renderer.setHighlight(ids, until),
    );
    // The CSS variables change with the theme, so the canvas reads them again.
    const stopTheme = themeStore.subscribe(() =>
      renderer.setTheme(readTheme(element)),
    );
    const save = debounce(300, saveCamera);
    const stopStore = store.subscribe((state, previous) => {
      if (state.camera !== previous.camera) save(boardId, state.camera);
    });
    const detach = attachInput({
      surface: top.current,
      doc,
      scene,
      store,
      renderer,
      overlay,
      userId,
      canEdit,
      undo,
      announce,
      vote: (id, remove) => {
        const state = voting.current;
        if (state === undefined || !state.active) return false;
        if (state.cast(id, remove))
          announce(remove ? "Vote removed." : "Vote added.");
        else
          announce(
            remove
              ? "You have no vote on this note."
              : "You have no votes left.",
          );
        return true;
      },
      onLongPress: (at) => setMenu(anchorAt({ scene, store }, at)),
    });
    return () => {
      detach();
      stopAnnouncer();
      disconnectUndo();
      stopStore();
      save.flush();
      stopMotion();
      stopHighlight();
      stopTheme();
      stopScene();
      observer.disconnect();
      renderer.dispose();
      disconnect();
      if (painter.current === renderer) painter.current = null;
    };
  }, [
    announce,
    boardId,
    canEdit,
    doc,
    highlight,
    host,
    motion,
    overlay,
    scene,
    store,
    undo,
    userId,
  ]);

  useEffect(() => {
    names.current = authors;
    aiUser.current = aiUserId;
    painter.current?.invalidate();
  }, [authors, aiUserId]);

  // A board opened for the first time on this device shows all its content once the server copy arrives.
  const fittedOnOpen = useRef(false);
  useEffect(() => {
    const element = host.current;
    if (synced !== true || fittedOnOpen.current || element === null) return;
    fittedOnOpen.current = true;
    const next = firstOpenCamera(
      boardId,
      store.getState().camera,
      scene.all().map(bounds),
      element.clientWidth,
      element.clientHeight,
    );
    if (next !== null) store.getState().setCamera(next);
  }, [boardId, host, scene, store, synced]);

  useEffect(() => {
    voting.current = votes;
    painter.current?.setVoteCount(votes === undefined ? () => 0 : votes.count);
  }, [votes]);

  const zoomBy = (factor: number) => {
    const { camera } = store.getState();
    const element = host.current;
    if (element === null) return;
    const middle = { x: element.clientWidth / 2, y: element.clientHeight / 2 };
    animateCamera(store, zoomAt(camera, middle, camera.zoom * factor));
  };
  // A thread belongs to one object, so a comment on several goes on the first one.
  const onComment =
    comment === undefined
      ? undefined
      : (at: Point) => {
          const [id] = store.getState().selection;
          const object = id === undefined ? undefined : scene.get(id);
          if (object !== undefined) setCommentAt({ at, object });
        };

  return (
    <section
      ref={host}
      role="application"
      aria-roledescription="whiteboard"
      aria-label="Canvas"
      aria-describedby={help}
      tabIndex={0}
      data-canvas-keys
      className="bg-paper @container relative min-w-0 flex-1 touch-none overflow-hidden outline-offset-[-2px] select-none"
    >
      <p id={help} hidden>
        {touchFirst ? TOUCH_HELP : KEY_HELP}
      </p>
      <p role="status" className="sr-only">
        {message}
      </p>
      <canvas ref={base} aria-hidden className="absolute inset-0 size-full" />
      <canvas ref={top} aria-hidden className="absolute inset-0 size-full" />
      {layer === undefined ? null : (
        // Each layer hides its own decoration from assistive tech, because comment pins are buttons.
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {layer(camera, selection)}
        </div>
      )}
      <TextEditor doc={doc} scene={scene} store={store} />
      <LockHint session={session} camera={camera} />
      {canEdit && selection.length > 0 && editing === null && !isPhone ? (
        <SelectionToolbar
          session={session}
          camera={camera}
          selection={selection}
          onComment={onComment}
          onMore={(at) => setMenu({ ...at, onObject: true })}
          stack={stack}
          react={react}
          reserve={reserve}
        />
      ) : null}
      <ContextMenu
        session={session}
        userId={userId}
        canEdit={canEdit}
        announce={announce}
        anchor={menu}
        onAnchorChange={setMenu}
        onComment={onComment}
        onFit={() => fitBoard(session)}
        votes={votes}
      />
      {commentAt === null || comment === undefined ? null : (
        <PointPopover
          x={commentAt.at.x}
          y={commentAt.at.y}
          isOpen
          onClose={() => setCommentAt(null)}
          className="w-80 p-3"
        >
          <Dialog aria-label="Add a comment" className="outline-none">
            {comment(commentAt.object, () => setCommentAt(null))}
          </Dialog>
        </PointPopover>
      )}
      <TopStack contentRef={stack}>{banners}</TopStack>
      <ExportMenu scene={scene} name={name} />
      {synced === undefined ? null : (
        <StartHint
          scene={scene}
          userId={userId}
          canEdit={canEdit}
          synced={synced}
        />
      )}
      <ToolDock
        session={session}
        canEdit={canEdit}
        announce={announce}
        actions={dockActions}
        more={dockMore}
        end={dockEnd}
      />
      {hasMap ? <Minimap scene={scene} store={store} host={host} /> : null}
      <ZoomControls
        zoom={camera.zoom}
        onZoom={zoomBy}
        onFit={() => fitBoard(session)}
      />
    </section>
  );
}
