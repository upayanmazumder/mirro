import type { BoardObject } from "./types";
import { OBJECT_TYPES } from "./types";

export type ObjectField =
  | "x"
  | "y"
  | "w"
  | "h"
  | "rotation"
  | "text"
  | "z"
  | "parent"
  | "style"
  | "from"
  | "to"
  | "points"
  | "locked";

const OBJECT_FIELDS: readonly ObjectField[] = [
  "x",
  "y",
  "w",
  "h",
  "rotation",
  "text",
  "z",
  "parent",
  "style",
  "from",
  "to",
  "points",
  "locked",
];

export interface FieldChange {
  id: string;
  field: ObjectField;
  before: unknown;
  after: unknown;
}

/** What one BoardSync ApplyMutations call changed. RevertChangeset reads the same shape. */
export interface ObjectChangeset {
  created: string[];
  updated: FieldChange[];
  deleted: BoardObject[];
}

/** What an AI critique job added. Revert deletes these comment threads. */
export interface CommentChangeset {
  comment_thread_ids: string[];
}

export type Changeset = ObjectChangeset | CommentChangeset;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function isFieldChange(value: unknown): value is FieldChange {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    OBJECT_FIELDS.some((field) => field === value.field) &&
    "before" in value &&
    "after" in value
  );
}

function isDeletedObject(value: unknown): value is BoardObject {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    OBJECT_TYPES.some((type) => type === value.type)
  );
}

/**
 * Checks a changeset from an AI job, which the HTTP contract types as a free-form object.
 * Returns null when the value has neither known shape.
 */
export function parseChangeset(value: unknown): Changeset | null {
  if (!isRecord(value)) return null;
  if (isStringArray(value.comment_thread_ids))
    return { comment_thread_ids: value.comment_thread_ids };
  const { created, updated, deleted } = value;
  if (
    isStringArray(created) &&
    Array.isArray(updated) &&
    updated.every(isFieldChange) &&
    Array.isArray(deleted) &&
    deleted.every(isDeletedObject)
  ) {
    return { created, updated, deleted };
  }
  return null;
}
