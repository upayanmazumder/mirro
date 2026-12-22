import { createFileRoute, redirect } from "@tanstack/react-router";
import { session } from "../features/auth/session";
import { LandingPage } from "../features/landing/LandingPage";

export const Route = createFileRoute("/welcome")({
  beforeLoad: () => {
    if (session.user()) throw redirect({ to: "/", replace: true });
  },
  component: LandingPage,
});
