import {
  bounds,
  center,
  type BoardObject,
  type ObjectType,
} from "@mirro/board-model";
import { useSyncExternalStore } from "react";
import {
  GridList,
  GridListHeader,
  GridListItem,
  GridListSection,
  ListLayout,
  Virtualizer,
} from "react-aria-components";
import { useStore } from "zustand";
import { centerOn } from "./camera";
import { animateCamera } from "./motion";
import { drawOrder } from "./scene";
import type { CanvasSession } from "./session";
import { SkeletonRows } from "../../ui/Skeleton";
import type { VoteState } from "./vote-state";

const TYPE_NAMES: Record<ObjectType, string> = {
  sticky: "Sticky note",
  rect: "Rectangle",
  ellipse: "Ellipse",
  text: "Text",
  connector: "Connector",
  frame: "Frame",
  path: "Drawing",
};

const SHORT_LABEL = 24;

/** The text of an object on one line, or the name of its type when it has none. Long text is cut. */
function shortLabel(object: BoardObject): string {
  const text = object.text.trim().replace(/\s+/g, " ");
  if (text === "") return TYPE_NAMES[object.type];
  return text.length > SHORT_LABEL
    ? `${text.slice(0, SHORT_LABEL - 1)}…`
    : text;
}

/**
 * The row label of an object. A connector without text of its own names the two objects it joins,
 * and stays "Connector" while an end is free.
 */
export function objectLabel(
  object: BoardObject,
  resolve: (id: string) => BoardObject | undefined = () => undefined,
): string {
  const text = object.text.trim().replace(/\s+/g, " ");
  const name = TYPE_NAMES[object.type];
  if (text !== "") return `${name}: ${text}`;
  if (object.type !== "connector") return name;
  const { objectId: fromId } = object.from;
  const { objectId: toId } = object.to;
  const from = fromId === null ? undefined : resolve(fromId);
  const to = toId === null ? undefined : resolve(toId);
  return from === undefined || to === undefined
    ? name
    : `${name}: ${shortLabel(from)} to ${shortLabel(to)}`;
}

interface Group {
  id: string;
  name: string;
  objects: BoardObject[];
}

/**
 * Groups the objects by frame, front-most first. Each frame is the first row of its group.
 * Objects outside a frame come last.
 */
export function groupByFrame(objects: readonly BoardObject[]): Group[] {
  const front = [...objects].sort(drawOrder).reverse();
  const groups = new Map<string, Group>();
  for (const object of front)
    if (object.type === "frame")
      groups.set(object.id, {
        id: object.id,
        name: objectLabel(object),
        objects: [object],
      });
  const loose: Group = { id: "loose", name: "Not in a frame", objects: [] };
  for (const object of front) {
    if (object.type === "frame") continue;
    const group =
      object.parent === null ? undefined : groups.get(object.parent);
    (group ?? loose).objects.push(object);
  }
  return [...groups.values(), loose].filter(
    (group) => group.objects.length > 0,
  );
}

/** Fixed sizes let the list place 1,000 rows without measuring them. The classes below match them. */
const ROW_PX = 32;
const HEADER_PX = 36;
/** Below this many objects the list renders every row. */
const VIRTUALIZE_FROM = 200;
const layoutOptions = { rowSize: ROW_PX, headingSize: HEADER_PX };

/** Selects the object, moves the camera to it, and gives the canvas focus for the arrow keys. */
function reveal({ scene, store, host }: CanvasSession, id: string): void {
  const object = scene.get(id);
  const element = host.current;
  if (object === undefined || element === null) return;
  store.getState().select([id]);
  animateCamera(
    store,
    centerOn(
      store.getState().camera,
      center(bounds(object)),
      element.clientWidth,
      element.clientHeight,
    ),
  );
  element.focus();
}

/** After the vote ends, the notes of each group list the most voted first. Frames stay on top. */
function byVotes(group: Group, votes: VoteState): BoardObject[] {
  const [first, ...rest] = group.objects;
  if (first?.type === "frame") return [first, ...sortByVotes(rest, votes)];
  return sortByVotes(group.objects, votes);
}

const sortByVotes = (objects: BoardObject[], votes: VoteState) =>
  [...objects].sort((a, b) => votes.count(b.id) - votes.count(a.id));

/** Says how many votes a note shows, for the row text. */
function voteNote(count: number, votes: VoteState): string {
  if (count === 0) return "";
  if (votes.revealed) return `${count} ${count === 1 ? "vote" : "votes"}`;
  return `Your votes: ${count}`;
}

export function ObjectsPanel({
  session,
  synced,
  votes,
}: {
  session: CanvasSession;
  /** False until the doc has held the server copy. An empty doc before that is not an empty board. */
  synced: boolean;
  votes?: VoteState;
}) {
  const { scene, store } = session;
  const objects = useSyncExternalStore(scene.subscribe, scene.snapshot);
  const selection = useStore(store, (state) => state.selection);
  const groups = groupByFrame(objects);
  const label = (object: BoardObject) => objectLabel(object, scene.get);
  const list = (
    <GridList
      aria-label="Objects"
      selectionMode="multiple"
      selectionBehavior="replace"
      selectedKeys={selection}
      onSelectionChange={(keys) =>
        store
          .getState()
          .select(
            keys === "all"
              ? objects.map((object) => object.id)
              : [...keys].map(String),
          )
      }
      onAction={(key) => reveal(session, String(key))}
      // The list scrolls by itself, because the virtualizer reads the size of its scroll box.
      className={objects.length === 0 ? "" : "h-full overflow-auto"}
    >
      {groups.map((group) => (
        <GridListSection key={group.id} id={`group-${group.id}`}>
          <GridListHeader className="text-ink/70 flex h-9 items-end pb-1 text-sm font-bold">
            {group.name}
          </GridListHeader>
          {(votes?.revealed ? byVotes(group, votes) : group.objects).map(
            (object) => {
              const note = votes ? voteNote(votes.count(object.id), votes) : "";
              return (
                <GridListItem
                  key={object.id}
                  id={object.id}
                  textValue={
                    note === "" ? label(object) : `${label(object)}, ${note}`
                  }
                  className="rounded-control hover:bg-paper selected:bg-accent/15 flex h-8 cursor-default items-center gap-2 px-2"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {label(object)}
                  </span>
                  {note === "" ? null : (
                    <span className="bg-accent-soft text-ink shrink-0 rounded-full px-2 text-xs font-bold">
                      {note}
                    </span>
                  )}
                </GridListItem>
              );
            },
          )}
        </GridListSection>
      ))}
    </GridList>
  );
  // Large boards have thousands of objects, so only the rows in view exist in the DOM.
  // A small board lists every row, so each one stays reachable by the browser find and by tests.
  const shown =
    objects.length > VIRTUALIZE_FROM ? (
      <Virtualizer layout={ListLayout} layoutOptions={layoutOptions}>
        {list}
      </Virtualizer>
    ) : (
      list
    );
  return (
    <>
      {shown}
      {objects.length > 0 ? null : synced ? (
        // The list builds its rows a moment after this render, so its own empty text would read the new
        // `synced` against the old, empty rows and flash on the first sync. This text reads the objects of this render.
        <p className="text-muted">Add a note and it shows up here.</p>
      ) : (
        <SkeletonRows
          label="Loading the board."
          count={4}
          rowClassName="rounded-control h-8"
        />
      )}
    </>
  );
}
