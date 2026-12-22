import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureClient } from "../../api/client";
import {
  axeViolations,
  jsonResponse,
  renderWithProviders,
} from "../../test/render";
import { LoginForm } from "./LoginForm";
import { session } from "./session";

configureClient();

const validSession = {
  access_token: "header.payload.signature",
  expires_at: new Date(Date.now() + 600_000).toISOString(),
  user: {
    id: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
    email: "olive@mirro.demo",
    name: "Olive",
    avatar_url: null,
  },
};

describe("LoginForm", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("labels every field, sets autocomplete, and passes axe", async () => {
    const { container } = renderWithProviders(<LoginForm next="/" />);
    const email = await screen.findByLabelText("Email");
    expect(email).toHaveAttribute("autocomplete", "email");
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "autocomplete",
      "current-password",
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it("fills the demo account, says it is shared, and focuses Sign in", async () => {
    renderWithProviders(<LoginForm next="/" demo />);
    const button = await screen.findByRole("button", { name: "Sign in" });
    expect(screen.getByLabelText("Email")).toHaveValue("editor@mirro.demo");
    expect(screen.getByLabelText("Password")).toHaveValue("mirro-demo-2026");
    expect(
      screen.getByText("This is a shared demo account."),
    ).toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("shows field errors, links them to the inputs, and focuses the first invalid field", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { container } = renderWithProviders(<LoginForm next="/" />);
    await userEvent.type(await screen.findByLabelText("Password"), "short");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    const email = screen.getByLabelText("Email");
    await waitFor(() => expect(email).toHaveFocus());
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAccessibleDescription("Email has an invalid format.");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
      "Password must have at least 10 characters.",
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the catalog message when the server rejects the credentials", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(401, {
          error: {
            code: "invalid_credentials",
            message: "nope",
            request_id: "r1",
          },
        }),
      ),
    );
    renderWithProviders(<LoginForm next="/" />);
    await userEvent.type(
      await screen.findByLabelText("Email"),
      "olive@mirro.demo",
    );
    await userEvent.type(screen.getByLabelText("Password"), "correct horse");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The email or password is incorrect.",
    );
  });

  it("signs in, sends the cookie, and goes to the next page", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(200, validSession));
    vi.stubGlobal("fetch", fetch);
    const { router } = renderWithProviders(<LoginForm next="/w/1" />);
    await userEvent.type(
      await screen.findByLabelText("Email"),
      "olive@mirro.demo",
    );
    await userEvent.type(screen.getByLabelText("Password"), "correct horse");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/w/1"));
    const request = fetch.mock.calls[0]?.[0] as Request;
    expect(new URL(request.url).pathname).toBe("/api/auth/login");
    expect(request.credentials).toBe("include");
    expect(session.user()?.email).toBe("olive@mirro.demo");
  });
});
