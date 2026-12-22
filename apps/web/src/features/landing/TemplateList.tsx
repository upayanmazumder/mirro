import { getTemplate, type Template } from "@mirro/board-model";
import { TemplateThumb } from "./TemplateThumb";

/** Blank has no template objects, so it shows an empty board. */
const TEMPLATES: readonly { name: string; template: Template | null }[] = [
  { name: "Blank", template: null },
  { name: "Retrospective", template: getTemplate("retro") ?? null },
  { name: "User journey", template: getTemplate("user-journey") ?? null },
  { name: "Welcome", template: getTemplate("welcome") ?? null },
];

export function TemplateList() {
  return (
    <ul className="grid grid-cols-2 gap-x-5 gap-y-6 lg:grid-cols-4">
      {TEMPLATES.map(({ name, template }) => (
        <li key={name} className="flex min-w-0 flex-col gap-2">
          <TemplateThumb template={template} />
          <span className="font-bold break-words">{name}</span>
        </li>
      ))}
    </ul>
  );
}
