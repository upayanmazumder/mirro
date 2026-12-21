import { createLink } from "@tanstack/react-router";
import { Link as AriaLink } from "react-aria-components";

/** A router link with React Aria focus and press handling. */
export const Link = createLink(AriaLink);
