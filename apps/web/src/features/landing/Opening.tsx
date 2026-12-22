import { Logo } from "../../ui/brand/Logo";
import { Mo } from "../../ui/brand/Mo";
import { Link } from "../../ui/Link";
import { StickyNote } from "../../ui/Paper";

export const primaryLink =
  "rounded-control bg-accent text-on-accent hovered:bg-accent-hover pressed:scale-[.98] inline-flex min-h-12 items-center justify-center px-6 text-lg font-bold transition-[transform,background-color] duration-(--dur-fast) ease-out";

export const quietLink =
  "rounded-control text-ink hovered:text-accent font-bold underline underline-offset-4";

/**
 * The first screen: one sentence with Mo at its pause, then what Mirro does and how to try it.
 * The grid comes from the taste-skill "sentence" opening. Phones keep the title, context, and action in one column.
 */
export function Opening() {
  return (
    <section
      aria-labelledby="landing-title"
      className="mx-auto grid max-w-6xl grid-cols-1 gap-x-[clamp(.85rem,1.65vw,2rem)] gap-y-6 px-5 pt-5 pb-8 sm:px-8 lg:grid-cols-[2fr_5fr_2fr] lg:gap-y-12 lg:pt-8"
    >
      <nav
        aria-label="Mirro"
        className="col-span-full flex flex-wrap items-center justify-between gap-4 self-start"
      >
        <Link to="/welcome" className="rounded-control">
          <Logo size={36} wordmark />
        </Link>
        <span className="flex items-center gap-5">
          <Link to="/login" className={quietLink}>
            Sign in
          </Link>
          <Link to="/signup" className={quietLink}>
            Create account
          </Link>
        </span>
      </nav>
      <h1
        id="landing-title"
        tabIndex={-1}
        className="text-display col-span-full max-w-[18ch] leading-[1.07] outline-none max-[360px]:text-[2.125rem] lg:max-w-none"
      >
        Think out loud{" "}
        <span className="inline-block w-[1.2em] align-[-0.12em] [&_svg]:h-auto [&_svg]:w-full">
          <Mo pose="idle" />
        </span>{" "}
        on one shared board.
      </h1>
      <p className="max-w-[41ch] text-lg lg:self-start lg:text-[clamp(1.125rem,1.56vw,1.5rem)]">
        Add notes with your team, and let Mo group them, draw diagrams and write
        the summary.
      </p>
      <div aria-hidden="true" className="relative hidden h-36 lg:block">
        <StickyNote className="top-2 left-[8%] h-24 w-32 -rotate-3">
          Release went out on Friday
        </StickyNote>
        <StickyNote fill="mint" className="top-6 left-[38%] h-24 w-32 rotate-2">
          Flaky checkout test
        </StickyNote>
        <StickyNote fill="sky" className="top-0 left-[68%] h-24 w-32 -rotate-1">
          Move standup to 10:00
        </StickyNote>
      </div>
      <div className="flex flex-col items-start gap-3 lg:items-end lg:self-start">
        <Link to="/login" search={{ demo: "editor" }} className={primaryLink}>
          Try the demo board
        </Link>
        <Link to="/signup" className={quietLink}>
          Create an account
        </Link>
      </div>
    </section>
  );
}
