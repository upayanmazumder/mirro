import { getTemplate, type BoardObject } from "@mirro/board-model";
import { BoardThumbnail, templateObjects } from "../canvas/BoardThumbnail";

const objectsOf = (id: string): BoardObject[] => {
  const template = getTemplate(id);
  return template ? templateObjects(template) : [];
};

/** Blank has no template objects, so it shows an empty board. */
const TEMPLATES: readonly { name: string; objects: BoardObject[] }[] = [
  { name: "Blank", objects: [] },
  { name: "Retrospective", objects: objectsOf("retro") },
  { name: "User journey", objects: objectsOf("user-journey") },
  { name: "Welcome", objects: objectsOf("welcome") },
];

export function TemplateList() {
  return (
    <ul className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-x-5 gap-y-6 lg:grid-cols-[repeat(4,minmax(0,1fr))]">
      {TEMPLATES.map(({ name, objects }) => (
        <li key={name} className="flex min-w-0 flex-col gap-2">
          <BoardThumbnail
            objects={objects}
            width={320}
            height={200}
            className="rounded-card border-line bg-paper block aspect-[16/10] w-full border"
          />
          <span className="font-bold break-words">{name}</span>
        </li>
      ))}
    </ul>
  );
}
