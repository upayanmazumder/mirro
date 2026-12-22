import { compareZ, type BoardObject, type Endpoint } from "@mirro/board-model";
import { queryOptions } from "@tanstack/react-query";
import { loadVersionObjects } from "../../api/client";
import type { BoardObject as ApiObject } from "../../api/gen";

const LOOSE_END: Endpoint = { objectId: null, anchor: "center", x: 0, y: 0 };

/** Fills the fields that the API may leave out, so a saved object paints like a live one. */
function fromApiObject(object: ApiObject): BoardObject {
  const base = {
    id: object.id,
    x: object.x,
    y: object.y,
    w: object.w,
    h: object.h,
    text: object.text,
    rotation: object.rotation ?? 0,
    parent: object.parent ?? null,
    style: object.style ?? {},
    locked: object.locked ?? false,
    z: object.z ?? "",
    createdBy: object.createdBy ?? "",
    createdAt: object.createdAt ?? 0,
    updatedAt: object.updatedAt ?? 0,
  };
  switch (object.type) {
    case "connector":
      return {
        ...base,
        type: "connector",
        from: object.from ?? LOOSE_END,
        to: object.to ?? LOOSE_END,
      };
    case "path":
      return { ...base, type: "path", points: object.points ?? [] };
    default:
      return { ...base, type: object.type };
  }
}

/** The objects of a saved version in stacking order. A version never changes, so it loads once. */
export const versionObjectsQuery = (boardId: string, versionId: string) =>
  queryOptions({
    queryKey: ["versionObjects", boardId, versionId],
    queryFn: async ({ signal }) =>
      (await loadVersionObjects(boardId, versionId, signal))
        .map(fromApiObject)
        .sort(compareZ),
    staleTime: Infinity,
  });
