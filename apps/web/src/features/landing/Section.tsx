import type { ReactNode } from "react";

/** One landing section with its heading. The id names the heading for the section landmark. */
export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-12 sm:px-8 sm:py-16"
    >
      <h2 id={id} className="text-3xl break-words">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A short text beside a drawing. `flip` puts the drawing first on wide screens. */
export function Feature({
  title,
  text,
  drawing,
  flip = false,
}: {
  title: string;
  text: string;
  drawing: ReactNode;
  flip?: boolean;
}) {
  const id = title.toLowerCase().replaceAll(" ", "-");
  return (
    <section
      aria-labelledby={id}
      className={`mx-auto grid max-w-6xl grid-cols-1 items-center gap-8 px-5 py-12 sm:px-8 sm:py-16 md:gap-16 ${flip ? "md:grid-cols-[3fr_2fr]" : "md:grid-cols-[2fr_3fr]"}`}
    >
      <div className={`flex flex-col gap-4 ${flip ? "md:order-last" : ""}`}>
        <h2 id={id} className="text-3xl break-words">
          {title}
        </h2>
        <p className="max-w-prose text-lg">{text}</p>
      </div>
      <div className="min-w-0">{drawing}</div>
    </section>
  );
}
