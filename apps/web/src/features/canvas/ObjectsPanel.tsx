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
} from "react-aria-components";
import { useStore } from "zustand";
import { centerOn } from "./camera";
import { animateCamera } from "./motion";
import { drawOrder } from "./scene";
import type { CanvasSession } from "./session";

const TYPE_NAMES: Record<ObjectType, string> = {
  sticky: "Sticky note",
  rect: "Rectangle",
  ellipse: "Ellipse",
  text: "Text",
  connector: "Connector",
  frame: "Frame",
  path: "Drawing",
};

export function objectLabel(object: BoardObject): string {
  const text = object.text.trim().replace(/\s+/g, " ");
  const name = TYPE_NAMES[object.type];
  return text === "" ? name : `${name}: ${text}`;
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

export function ObjectsPanel({ session }: { session: CanvasSession }) {
  const { scene, store } = session;
  const objects = useSyncExternalStore(scene.subscribe, scene.snapshot);
  const selection = useStore(store, (state) => state.selection);
  const groups = groupByFrame(objects);
  return (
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
      renderEmptyState={() => "The objects on this board show here."}
      className="flex flex-col gap-2"
    >
      {groups.map((group) => (
        <GridListSection key={group.id} id={`group-${group.id}`}>
          <GridListHeader className="text-ink/70 pt-2 text-sm font-bold">
            {group.name}
          </GridListHeader>
          {group.objects.map((object) => (
            <GridListItem
              key={object.id}
              id={object.id}
              textValue={objectLabel(object)}
              className="rounded-control hover:bg-paper selected:bg-accent/15 cursor-default truncate px-2 py-1"
            >
              {objectLabel(object)}
            </GridListItem>
          ))}
        </GridListSection>
      ))}
    </GridList>
  );
}
