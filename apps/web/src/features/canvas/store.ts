import { createStore, type StoreApi } from "zustand/vanilla";
import type { Camera } from "./camera";
import type { ToolId } from "./tools";

interface CanvasState {
  tool: ToolId;
  selection: string[];
  camera: Camera;
  editing: string | null;
  setTool: (tool: ToolId) => void;
  select: (ids: string[]) => void;
  setCamera: (camera: Camera) => void;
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
    setTool: (tool) => set({ tool }),
    select: (selection) => set({ selection }),
    setCamera: (next) => set({ camera: next }),
    edit: (editing) => set({ editing }),
  }));
}
