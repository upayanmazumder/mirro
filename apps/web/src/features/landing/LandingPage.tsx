import { useTitle } from "../../lib/useTitle";
import { Mo } from "../../ui/brand/Mo";
import { Link } from "../../ui/Link";
import { CommentsDrawing, HistoryDrawing, UndoDrawing } from "./Illustrations";
import { MiniBoard } from "./MiniBoard";
import { Opening, primaryLink, quietLink } from "./Opening";
import { Feature, Section } from "./Section";
import { SkillList } from "./SkillList";
import { TemplateList } from "./TemplateList";

const REPO_URL = "https://github.com/upayanmazumder/mirro";

/** The public welcome page. Each section shows one part of Mirro. */
export function LandingPage() {
  useTitle();
  return (
    <>
      <main>
        <Opening />
        <Section title="Try it here" id="try">
          <p className="max-w-prose text-lg">
            Drag the notes around, then ask Mo to group them.
          </p>
          <MiniBoard />
        </Section>
        <Section title="Work together" id="together">
          <p className="max-w-prose text-lg">
            Everyone sees every change as it happens, with names on the cursors.
          </p>
          <picture>
            <source
              type="image/avif"
              srcSet="/landing/board-demo-800.avif 800w, /landing/board-demo-1600.avif 1600w"
              sizes="(min-width: 1200px) 1136px, 100vw"
            />
            <source
              type="image/webp"
              srcSet="/landing/board-demo-800.webp 800w, /landing/board-demo-1600.webp 1600w"
              sizes="(min-width: 1200px) 1136px, 100vw"
            />
            <img
              src="/landing/board-demo-1600.jpg"
              srcSet="/landing/board-demo-800.jpg 800w, /landing/board-demo-1600.jpg 1600w"
              sizes="(min-width: 1200px) 1136px, 100vw"
              width={1600}
              height={1000}
              loading="lazy"
              alt="A retro board with notes in three frames: Went well, Could improve and Actions"
              className="rounded-card border-line shadow-float h-auto w-full border"
            />
          </picture>
        </Section>
        <Section title="What Mo can do" id="mo">
          <SkillList />
        </Section>
        <Feature
          title="Undo anything"
          text="Every change Mo makes can be undone for everyone at once."
          drawing={<UndoDrawing />}
        />
        <Section title="Saved versions" id="versions">
          <p className="max-w-prose text-lg">
            Save a version before big changes and go back with one click.
          </p>
          <HistoryDrawing />
        </Section>
        <Feature
          title="Comments"
          text="Pin a comment to any note and mention a teammate."
          drawing={<CommentsDrawing />}
          flip
        />
        <section
          aria-labelledby="offline"
          className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-5 py-12 sm:px-8 sm:py-16 md:flex-row md:items-center md:gap-12 [&>div]:min-w-0"
        >
          <Mo pose="sleep" size={200} />
          <div className="flex flex-col gap-4">
            <h2 id="offline" className="text-display break-words">
              Works offline
            </h2>
            <p className="max-w-prose text-lg">
              Keep working on a train. Your changes are sent when you are back
              online.
            </p>
          </div>
        </section>
        <Section title="Start from a template" id="templates">
          <TemplateList />
        </Section>
        <Section title="Open a real board" id="start">
          <p className="max-w-prose text-lg">
            The demo workspace has a retro board and a system design. Anyone can
            change them.
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link
              to="/login"
              search={{ demo: "editor" }}
              className={primaryLink}
            >
              Open the demo board
            </Link>
            <Link to="/signup" className={quietLink}>
              Create an account
            </Link>
          </div>
        </Section>
      </main>
      <footer className="text-muted mx-auto flex max-w-6xl flex-wrap justify-between gap-4 px-5 py-8 sm:px-8">
        <a
          href={REPO_URL}
          className="hover:text-ink rounded-control underline underline-offset-4"
        >
          Mirro on GitHub
        </a>
        <span>Made with Mo</span>
      </footer>
    </>
  );
}
