import { deleteObjects, objectsMap, updateObject } from "@mirro/board-model";
import { useEffect, useRef, useSyncExternalStore } from "react";
import type * as Y from "yjs";
import { useStore } from "zustand";
import { showToast } from "../../ui/Toasts";
import { toScreen } from "./camera";
import { FONT_FAMILY, LINE_HEIGHT, textLayout } from "./draw";
import type { Scene } from "./scene";
import type { CanvasStore } from "./store";

interface TextEditorProps {
  doc: Y.Doc;
  scene: Scene;
  store: CanvasStore;
}

/**
 * Edits the text of one object in a textarea over the canvas.
 * Each change goes through board-model, which applies a fast-diff to the Y.Text.
 */
export function TextEditor({ doc, scene, store }: TextEditorProps) {
  const editing = useStore(store, (state) => state.editing);
  const camera = useStore(store, (state) => state.camera);
  const edit = useStore(store, (state) => state.edit);
  // The scene replaces an object when it changes, so this snapshot gives the React Compiler a new value to memoize on.
  const object = useSyncExternalStore(scene.subscribe, () =>
    editing === null ? undefined : scene.get(editing),
  );
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const element = field.current;
    if (element === null) return;
    element.focus();
    // A textarea starts with the caret at the start, so typing would go in front of the text.
    const end = element.value.length;
    element.setSelectionRange(end, end);
  }, [editing]);

  // Delete wins. When someone else deletes the note while this person types in it, the editor closes,
  // so the toast says why the text is gone. A removal by this browser, such as an emptied text object, stays quiet.
  useEffect(() => {
    if (editing === null) return;
    const map = objectsMap(doc);
    const onChange = (
      event: { keysChanged: Set<string> },
      tx: { local: boolean },
    ) => {
      if (tx.local || !event.keysChanged.has(editing) || map.has(editing))
        return;
      edit(null);
      showToast({ title: "Someone deleted this note.", tone: "neutral" });
    };
    map.observe(onChange);
    return () => map.unobserve(onChange);
  }, [doc, editing, edit]);

  if (
    object === undefined ||
    object.type === "connector" ||
    object.type === "path"
  )
    return null;
  const layout = textLayout(object);
  const at = toScreen(camera, object);
  const finish = () => {
    if (object.type === "text" && scene.get(object.id)?.text.trim() === "")
      deleteObjects(doc, [object.id]);
    edit(null);
  };

  return (
    <textarea
      ref={field}
      aria-label={object.type === "frame" ? "Frame title" : "Object text"}
      value={object.text}
      onChange={(event) =>
        updateObject(doc, object.id, { text: event.target.value })
      }
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.currentTarget.blur();
      }}
      spellCheck
      className="text-ink absolute resize-none overflow-hidden border-0 bg-transparent outline-none"
      style={{
        left: at.x,
        top: at.y,
        width: object.w * camera.zoom,
        height: object.h * camera.zoom,
        padding: layout.padding * camera.zoom,
        fontFamily: FONT_FAMILY,
        fontSize: layout.size * camera.zoom,
        fontWeight: object.type === "frame" ? 600 : undefined,
        lineHeight: LINE_HEIGHT,
        textAlign: layout.align,
        color:
          object.type === "text" || object.type === "frame"
            ? undefined
            : "#17212b",
        transform:
          object.rotation === 0 ? undefined : `rotate(${object.rotation}deg)`,
      }}
    />
  );
}
