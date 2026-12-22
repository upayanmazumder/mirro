import { Mo, type MoPose } from "../../ui/brand/Mo";

const SKILLS: readonly { title: string; text: string; pose: MoPose }[] = [
  { title: "Group notes", text: "Puts similar notes together.", pose: "think" },
  {
    title: "Draw a diagram",
    text: "Turns a short description into boxes and arrows.",
    pose: "cheer",
  },
  {
    title: "Summarize",
    text: "Writes the main points as a note.",
    pose: "land",
  },
  {
    title: "Review a design",
    text: "Leaves comments on weak spots.",
    pose: "idle",
  },
  {
    title: "Voice notes",
    text: "Turns a short recording into notes.",
    pose: "idle",
  },
];

/** What Mo does on a board, one row each. */
export function SkillList() {
  return (
    <ul className="grid gap-x-12 gap-y-8 md:grid-cols-2">
      {SKILLS.map((skill) => (
        <li key={skill.title} className="flex flex-wrap items-center gap-5">
          <Mo pose={skill.pose} size={80} />
          <div className="flex min-w-0 flex-col gap-1">
            <h3 className="text-xl font-bold">{skill.title}</h3>
            <p className="text-muted text-lg">{skill.text}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
