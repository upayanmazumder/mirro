import { z } from "zod/mini";

/** Accepts only same-origin paths, so a crafted link cannot send the user to another site after sign-in. */
export function safeNext(value: unknown): string {
  return typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\")
    ? value
    : "/";
}

export const nextSearch = z.object({
  next: z.pipe(
    z.optional(z.string()),
    z.transform<string | undefined, string>(safeNext),
  ),
  /** Fills the sign-in form with the shared demo account. */
  demo: z.catch(z.optional(z.literal("editor")), undefined),
});
