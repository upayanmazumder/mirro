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
    pose: "oops",
  },
  {
    title: "Voice notes",
    text: "Turns a short recording into notes.",
    pose: "flap",
  },
];

/**
 * What Mo does on a board, one row each. Mo stays beside its text from 320 px up:
 * a list with hairlines on phones, two columns from `md`.
 */
export function SkillList() {
  return (
    <ul className="divide-line grid gap-x-12 divide-y md:grid-cols-2 md:gap-y-8 md:divide-y-0">
      {SKILLS.map((skill) => (
        <li
          key={skill.title}
          className="flex items-center gap-4 py-4 first:pt-0 last:pb-0 md:gap-5 md:py-0"
        >
          <span className="w-14 shrink-0 md:w-20 [&>svg]:h-auto [&>svg]:w-full">
            <Mo pose={skill.pose} size={80} />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5 md:gap-1">
            <h3 className="text-lg font-bold md:text-xl">{skill.title}</h3>
            <p className="text-muted md:text-lg">{skill.text}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
