import type { ReactNode } from "react";
import { useTitle } from "../../lib/useTitle";
import { Link } from "../../ui/Link";

const CONTACT = "upayanm3@gmail.com";
const UPDATED = "26 December 2026";

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-2xl">{title}</h2>
      {children}
    </section>
  );
}

/** The public privacy policy. Keep it true to what the code stores and sends. */
export function PrivacyPage() {
  useTitle("Privacy policy");
  return (
    <main className="mx-auto flex max-w-prose flex-col gap-8 px-6 py-12 leading-relaxed">
      <Link
        to="/welcome"
        className="rounded-control self-start underline underline-offset-4"
      >
        Back to Mirro
      </Link>
      <header className="flex flex-col gap-2">
        <h1 className="text-4xl">Privacy policy</h1>
        <p className="text-muted">Last updated {UPDATED}.</p>
      </header>
      <p>
        Mirro is a shared whiteboard run by Upayan Mazumder. This page tells you
        what Mirro stores, why it stores it, and how you can remove it. Mirro
        does not sell your data and does not show ads.
      </p>

      <Part title="What Mirro stores">
        <ul className="flex list-disc flex-col gap-2 pl-6">
          <li>
            <strong>Your account:</strong> your email, display name and picture.
            With a password, Mirro stores only a hash of it.
          </li>
          <li>
            <strong>Sign-in with Google or GitHub:</strong> Mirro receives your
            account ID, email, name and picture from the provider. Mirro asks
            only for the <code>openid</code>, <code>email</code> and{" "}
            <code>profile</code> scopes from Google. Mirro does not read your
            mail, files or contacts.
          </li>
          <li>
            <strong>Your work:</strong> workspaces, boards, notes, comments,
            board history and the members you invite.
          </li>
          <li>
            <strong>Notifications:</strong> if you turn on notifications, Mirro
            stores the push address that your browser gives it.
          </li>
          <li>
            <strong>Sessions and security:</strong> a sign-in cookie, session
            records, and IP addresses in short-lived logs. Mirro uses them to
            keep you signed in, to limit abuse and to find faults.
          </li>
          <li>
            <strong>Settings on your device:</strong> your theme and the hints
            you closed stay in your browser storage.
          </li>
        </ul>
        <p>
          Mirro counts page views with Vercel Web Analytics. It uses no cookies
          and does not identify you. Mirro uses no tracking or advertising
          cookies.
        </p>
      </Part>

      <Part title="Mo, the AI helper">
        <p>
          When you ask Mo to do something, Mirro sends the board content that
          the request needs to an AI model provider, at present Groq. The
          provider returns the result to Mirro. Mirro turns voice notes into
          text on its own server, then deletes the audio. Mo runs only when
          someone asks it to.
        </p>
      </Part>

      <Part title="Who else handles your data">
        <ul className="flex list-disc flex-col gap-2 pl-6">
          <li>Cloudflare carries traffic to Mirro.</li>
          <li>Vercel hosts the web app and counts page views.</li>
          <li>Groq runs the AI model for Mo requests.</li>
          <li>
            Your browser maker delivers push notifications, if you turn them on.
          </li>
          <li>Google and GitHub, if you sign in with them.</li>
        </ul>
        <p>
          Mirro shares your data with no one else, except when the law requires
          it.
        </p>
      </Part>

      <Part title="How long Mirro keeps it">
        <p>
          Mirro keeps your account and work until you delete them. You can
          restore a deleted board for 30 days. To erase a deleted board
          completely, email us. When you delete a workspace, Mirro removes its
          boards, comments and history at once.
        </p>
      </Part>

      <Part title="Your choices">
        <ul className="flex list-disc flex-col gap-2 pl-6">
          <li>Edit your name and picture in your profile.</li>
          <li>Turn notifications off in your browser or in Mirro.</li>
          <li>Delete boards and workspaces that you own.</li>
          <li>
            To get a copy of your data or to delete your account, email{" "}
            <a
              className="underline underline-offset-4"
              href={`mailto:${CONTACT}`}
            >
              {CONTACT}
            </a>
            . Mirro answers within 30 days.
          </li>
        </ul>
      </Part>

      <Part title="Changes and contact">
        <p>
          If this policy changes, this page shows the new date. For questions,
          email{" "}
          <a
            className="underline underline-offset-4"
            href={`mailto:${CONTACT}`}
          >
            {CONTACT}
          </a>
          .
        </p>
      </Part>
    </main>
  );
}
