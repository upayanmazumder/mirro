import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "../features/auth/AppHeader";
import { AcceptShareLink } from "../features/boards/AcceptShareLink";
import { PageLayout } from "../ui/PageLayout";

export const Route = createFileRoute("/_auth/s/$token")({
  component: SharePage,
});

function SharePage() {
  const { token } = Route.useParams();
  return (
    <PageLayout header={<AppHeader />} title="Shared board">
      <AcceptShareLink token={token} />
    </PageLayout>
  );
}
