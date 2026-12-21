export const OBJECT_TYPES = [
  "sticky",
  "rect",
  "ellipse",
  "text",
  "connector",
  "frame",
  "path",
] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];
export type ShapeType = Exclude<ObjectType, "connector" | "path">;

export const ANCHORS = ["top", "right", "bottom", "left", "center"] as const;
export type Anchor = (typeof ANCHORS)[number];

export const TEXT_ALIGNS = ["left", "center", "right"] as const;
export type TextAlign = (typeof TEXT_ALIGNS)[number];

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Style {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  fontSize?: number;
  align?: TextAlign;
}

export interface Endpoint {
  objectId: string | null;
  anchor: Anchor;
  x: number;
  y: number;
}

interface ObjectBase extends Rect {
  id: string;
  rotation: number;
  text: string;
  z: string;
  parent: string | null;
  style: Style;
  locked: boolean;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface ShapeObject extends ObjectBase {
  type: ShapeType;
}

/** A connector's x, y, w, and h are the bounding box of its path. */
export interface ConnectorObject extends ObjectBase {
  type: "connector";
  from: Endpoint;
  to: Endpoint;
}

export interface PathObject extends ObjectBase {
  type: "path";
  points: number[];
}

export type BoardObject = ShapeObject | ConnectorObject | PathObject;

export interface ObjectInput extends Rect {
  type: ObjectType;
  text?: string;
  rotation?: number;
  z?: string;
  parent?: string | null;
  style?: Style;
  locked?: boolean;
  points?: number[];
  from?: Endpoint;
  to?: Endpoint;
}

export interface ObjectPatch extends Partial<Rect> {
  text?: string;
  rotation?: number;
  z?: string;
  parent?: string | null;
  style?: Style;
  locked?: boolean;
  points?: number[];
  from?: Endpoint;
  to?: Endpoint;
}
