export const TOOLS = [
  { id: "select", name: "Select", key: "V", edits: false },
  { id: "sticky", name: "Sticky note", key: "S", edits: true },
  { id: "rect", name: "Rectangle", key: "R", edits: true },
  { id: "ellipse", name: "Ellipse", key: "O", edits: true },
  { id: "text", name: "Text", key: "T", edits: true },
  { id: "connector", name: "Connector", key: "C", edits: true },
  { id: "frame", name: "Frame", key: "F", edits: true },
  { id: "pen", name: "Pen", key: "P", edits: true },
  { id: "pan", name: "Pan", key: "H", edits: false },
] as const;

export type ToolId = (typeof TOOLS)[number]["id"];

/** Returns the tool for a shortcut key. Viewers get only the tools that do not edit. */
export function toolForKey(key: string, canEdit: boolean): ToolId | null {
  const tool = TOOLS.find((entry) => entry.key === key.toUpperCase());
  if (tool === undefined || (tool.edits && !canEdit)) return null;
  return tool.id;
}
