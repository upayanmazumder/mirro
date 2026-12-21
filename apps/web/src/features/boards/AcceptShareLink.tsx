import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { mutations } from "../../api/mutations";
import { Link } from "../../ui/Link";

/** Accepts the link once on arrival. Accepting twice is safe because the server never lowers a role. */
export function AcceptShareLink({ token }: { token: string }) {
  const navigate = useNavigate();
  const accept = useMutation({
    ...mutations.acceptShareLink(),
    onSuccess: (board) =>
      navigate({
        to: "/b/$boardId",
        params: { boardId: board.id },
        replace: true,
      }),
  });
  const { mutate } = accept;

  useEffect(() => {
    mutate({ path: { token } });
  }, [mutate, token]);

  if (accept.isError) {
    return (
      <div className="flex flex-col gap-3">
        <p role="alert">{accept.error.message}</p>
        <Link to="/">Go to your workspaces</Link>
      </div>
    );
  }
  return <p>Opening the shared board.</p>;
}
