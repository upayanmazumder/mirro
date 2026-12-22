import { createFileRoute, redirect } from "@tanstack/react-router";
import { AuthPage } from "../features/auth/AuthPage";
import { nextSearch } from "../features/auth/next";
import { session } from "../features/auth/session";
import { SignupForm } from "../features/auth/SignupForm";
import { Link } from "../ui/Link";

export const Route = createFileRoute("/signup")({
  validateSearch: nextSearch,
  beforeLoad: ({ search }) => {
    if (session.user()) throw redirect({ href: search.next, replace: true });
  },
  component: SignupPage,
});

function SignupPage() {
  const { next } = Route.useSearch();
  return (
    <AuthPage
      title="Create an account"
      heading="Create your account"
      footer={
        <>
          You have an account?{" "}
          <Link
            to="/login"
            search={{ next }}
            className="text-accent font-bold underline"
          >
            Sign in
          </Link>
        </>
      }
    >
      <SignupForm next={next} />
    </AuthPage>
  );
}
