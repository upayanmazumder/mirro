import { createFileRoute, redirect } from "@tanstack/react-router";
import { AuthPage } from "../features/auth/AuthPage";
import { LoginForm } from "../features/auth/LoginForm";
import { nextSearch } from "../features/auth/next";
import { session } from "../features/auth/session";
import { Link } from "../ui/Link";

export const Route = createFileRoute("/login")({
  validateSearch: nextSearch,
  beforeLoad: ({ search }) => {
    if (session.user()) throw redirect({ href: search.next, replace: true });
  },
  component: LoginPage,
});

function LoginPage() {
  const { next, demo } = Route.useSearch();
  return (
    <AuthPage
      title="Sign in"
      heading="Welcome back"
      footer={
        <>
          <span className="block">You do not have an account?</span>
          <Link
            to="/signup"
            search={{ next }}
            className="text-accent inline-block font-bold underline"
          >
            Create an account
          </Link>
        </>
      }
    >
      <LoginForm next={next} demo={demo === "editor"} />
    </AuthPage>
  );
}
