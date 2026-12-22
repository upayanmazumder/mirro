import { createStore, type StoreApi } from "zustand/vanilla";
import type { Camera } from "./camera";
import type { ToolId } from "./tools";

interface CanvasState {
  tool: ToolId;
  selection: string[];
  camera: Camera;
  editing: string | null;
  /** The awareness client id of the person whose view this canvas follows. */
  following: number | null;
  setTool: (tool: ToolId) => void;
  select: (ids: string[]) => void;
  /** Moves the camera for this user's own input, so it also stops following. */
  setCamera: (camera: Camera) => void;
  /** Moves the camera to the followed person's view and keeps following. */
  followCamera: (camera: Camera) => void;
  follow: (clientId: number | null) => void;
  edit: (id: string | null) => void;
}

/** One store per open board holds the canvas UI state. Board content stays in the Y.Doc. */
export type CanvasStore = StoreApi<CanvasState>;

export function createCanvasStore(camera: Camera): CanvasStore {
  return createStore<CanvasState>()((set) => ({
    tool: "select",
    selection: [],
    camera,
    editing: null,
    following: null,
    setTool: (tool) => set({ tool }),
    select: (selection) => set({ selection }),
    setCamera: (next) => set({ camera: next, following: null }),
    followCamera: (next) => set({ camera: next }),
    follow: (following) => set({ following }),
    edit: (editing) => set({ editing }),
  }));
}
