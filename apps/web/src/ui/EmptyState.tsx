import type { ReactNode } from "react";
import { Mo, type MoPose } from "./brand/Mo";

type EmptyStateProps = {
  pose: MoPose;
  title: string;
  body?: string;
  /** The next step, such as a button that creates the first item. */
  action?: ReactNode;
};

export function EmptyState({ pose, title, body, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <Mo pose={pose} size={96} />
      <h3 className="font-heading text-xl">{title}</h3>
      {body === undefined ? null : (
        <p className="text-muted max-w-sm">{body}</p>
      )}
      {action}
    </div>
  );
}
