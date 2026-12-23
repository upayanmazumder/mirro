import { NOTES, PEOPLE, type SceneFrame } from "./script";

const num = (value: number): string => value.toFixed(1);
const fine = (value: number): string => value.toFixed(3);

function need(root: HTMLElement, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (element === null) throw new Error(`The scene has no ${selector}.`);
  return element;
}

/**
 * Finds the scene's parts once, and returns a function that draws one frame.
 * A frame sets custom properties and attributes, and CSS turns them into the picture.
 * React never re-renders for a frame, so 60 frames a second cost a few style writes.
 */
export function bindScene(root: HTMLElement): (frame: SceneFrame) => void {
  const cursors = PEOPLE.map((person) => ({
    id: person.id,
    element: need(root, `[data-cursor="${person.id}"]`),
  }));
  const notes = NOTES.map((note) => ({
    id: note.id,
    element: need(root, `[data-note="${note.id}"]`),
  }));
  const ship = need(root, `[data-note="ship"]`);
  const phones = need(root, `[data-note="phones"]`);
  const typed = need(phones, "[data-typed]");
  const arrow = need(root, "[data-arrow]");
  const arrowHead = need(root, "[data-arrow-head]");

  return (frame) => {
    for (const { id, element } of cursors) {
      const at = frame.cursors[id];
      element.style.setProperty("--x", num(at.x));
      element.style.setProperty("--y", num(at.y));
    }
    ship.style.setProperty("--x", num(frame.ship.x));
    ship.style.setProperty("--y", num(frame.ship.y));
    ship.style.setProperty("--r", num(frame.ship.rot));
    ship.style.setProperty("--lift", fine(frame.ship.lift));
    ship.toggleAttribute("data-lifted", frame.ship.lift > 0.05);

    phones.style.setProperty("--show", fine(frame.phones.show));
    phones.toggleAttribute("data-focused", frame.phones.focused);
    if (typed.textContent !== frame.phones.text) {
      typed.textContent = frame.phones.text;
    }

    for (const { id, element } of notes) {
      const ring = frame.rings[id];
      if (ring) element.style.setProperty("--ring", ring);
      else element.style.removeProperty("--ring");
    }

    const { progress, opacity } = frame.arrow;
    arrow.style.strokeDashoffset = fine(1 - progress);
    arrow.style.opacity = progress > 0 ? fine(opacity) : "0";
    arrowHead.style.opacity = progress >= 0.98 ? fine(opacity) : "0";
  };
}
