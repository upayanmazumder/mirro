import { LOCAL_ORIGIN, objectsMap } from "@mirro/board-model";
import * as Y from "yjs";

/** Local edits closer together than this merge into one undo step, so one gesture undoes at once. */
export const CAPTURE_TIMEOUT = 400;

/** A local entry undoes this user's own edits. An AI entry reverts the AI job that this user applied. */
export type UndoEntry = { kind: "local" } | { kind: "ai"; jobId: string };

export type Revert = (jobId: string) => Promise<unknown>;

const isLocal = (entry: UndoEntry) => entry.kind === "local";

/**
 * The per-user undo stack. A Y.UndoManager tracks only LOCAL_ORIGIN, so edits from other people
 * and from AI jobs never enter it. AI jobs enter the stack through `pushAi` and undo through revert.
 */
export class AppUndoStack {
  private manager: Y.UndoManager | null = null;
  private undoEntries: UndoEntry[] = [];
  private redoEntries: UndoEntry[] = [];
  private replaying = false;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly doc: Y.Doc,
    private readonly revert: Revert,
  ) {}

  /** Starts tracking local edits. Returns a function that stops tracking and empties the stack. */
  connect(): () => void {
    const manager = new Y.UndoManager(objectsMap(this.doc), {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
      captureTimeout: CAPTURE_TIMEOUT,
    });
    manager.on("stack-item-added", ({ type }: { type: "undo" | "redo" }) => {
      if (this.replaying || type !== "undo") return;
      this.undoEntries.push({ kind: "local" });
      this.redoEntries = [];
      this.emit();
    });
    this.manager = manager;
    return () => {
      manager.destroy();
      this.manager = null;
      this.undoEntries = [];
      this.redoEntries = [];
      this.emit();
    };
  }

  /** True when an undo would change something. The undo button reads it. */
  readonly canUndo = (): boolean => this.undoEntries.length > 0;

  readonly canRedo = (): boolean => this.redoEntries.length > 0;

  /** Calls the listener after each change to the stack. Returns a function that stops the calls. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  /** Adds an applied AI job on top of the stack. */
  pushAi(jobId: string): void {
    if (this.manager === null) return;
    // A later local edit must not merge into the step below the AI entry.
    this.manager.stopCapturing();
    this.manager.clear(false, true);
    this.undoEntries.push({ kind: "ai", jobId });
    this.redoEntries = [];
    this.emit();
  }

  /** Undoes the top entry. It rejects when the revert of an AI job fails, and the entry stays on the stack. */
  async undo(): Promise<void> {
    const manager = this.manager;
    const entry = this.undoEntries.pop();
    if (manager === null || entry === undefined) return;
    if (entry.kind === "local") {
      this.replay(() => manager.undo());
      this.redoEntries.push(entry);
      this.trim(this.undoEntries, manager.undoStack.length);
      this.emit();
      return;
    }
    // A revert is a new change on the server, so nothing above it can redo.
    manager.clear(false, true);
    this.redoEntries = [];
    this.emit();
    try {
      await this.revert(entry.jobId);
    } catch (error) {
      this.undoEntries.push(entry);
      this.emit();
      throw error;
    }
  }

  /** Redoes the last undone local entry. A reverted AI job cannot redo. */
  redo(): void {
    const manager = this.manager;
    const entry = this.redoEntries.pop();
    if (manager === null || entry === undefined) return;
    this.replay(() => manager.redo());
    this.undoEntries.push(entry);
    this.trim(this.redoEntries, manager.redoStack.length);
    this.emit();
  }

  private replay(step: () => void): void {
    this.replaying = true;
    try {
      step();
    } finally {
      this.replaying = false;
    }
  }

  /**
   * The UndoManager skips steps that no longer change anything, for example when another person
   * deleted the object. Drop the local entries that it skipped, so the counts stay equal.
   */
  private trim(entries: UndoEntry[], items: number): void {
    let locals = entries.filter(isLocal).length;
    for (
      let index = entries.length - 1;
      index >= 0 && locals > items;
      index--
    ) {
      if (entries[index]?.kind !== "local") continue;
      entries.splice(index, 1);
      locals--;
    }
  }
}
