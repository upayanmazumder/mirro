import { templates } from "./templates.gen";

export { templates };

export type Template = (typeof templates)[number];
export type TemplateId = Template["id"];
export type TemplateObject = Template["objects"][number];

export function getTemplate(id: string): Template | undefined {
  return templates.find((template) => template.id === id);
}
