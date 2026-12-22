import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureClient } from "../../api/client";
import {
  axeViolations,
  jsonResponse,
  renderWithProviders,
} from "../../test/render";
import { SignupForm } from "./SignupForm";

configureClient();

async function fillForm() {
  await userEvent.type(await screen.findByLabelText("Name"), "Olive Owner");
  await userEvent.type(screen.getByLabelText("Email"), "olive@mirro.demo");
  await userEvent.type(screen.getByLabelText(/^Password/), "correct horse");
}

describe("SignupForm", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses sign-up autocomplete values, describes the password rule, and passes axe", async () => {
    const { container } = renderWithProviders(<SignupForm next="/" />);
    expect(await screen.findByLabelText("Name")).toHaveAttribute(
      "autocomplete",
      "name",
    );
    const password = screen.getByLabelText(/^Password/);
    expect(password).toHaveAttribute("autocomplete", "new-password");
    expect(password).toHaveAccessibleDescription("Use 10 to 128 characters.");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("focuses the first empty required field", async () => {
    renderWithProviders(<SignupForm next="/" />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Create account" }),
    );
    const name = screen.getByLabelText("Name");
    await waitFor(() => expect(name).toHaveFocus());
    expect(name).toHaveAccessibleDescription("Name is required.");
  });

  it("shows the server field error on the matching field", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(422, {
          error: {
            code: "validation_error",
            message: "x",
            request_id: "r2",
            details: [{ field: "email", code: "invalid_format", message: "x" }],
          },
        }),
      ),
    );
    renderWithProviders(<SignupForm next="/" />);
    await fillForm();
    await userEvent.click(
      screen.getByRole("button", { name: "Create account" }),
    );
    const email = screen.getByLabelText("Email");
    await waitFor(() => expect(email).toHaveFocus());
    expect(email).toHaveAccessibleDescription("Email has an invalid format.");
  });

  it("sends a new idempotency key for each press", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(409, {
          error: {
            code: "idempotency_in_progress",
            message: "x",
            request_id: "r3",
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(201, {
          access_token: "a.b.c",
          expires_at: new Date(Date.now() + 600_000).toISOString(),
          user: {
            id: "0b5e2f4a-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
            email: "olive@mirro.demo",
            name: "Olive Owner",
            avatar_url: null,
          },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    const { router } = renderWithProviders(<SignupForm next="/" />);
    await fillForm();
    await userEvent.click(
      screen.getByRole("button", { name: "Create account" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This is still being saved. Wait a moment.",
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Create account" }),
    );
    // The third call looks for the welcome board. The mock has no answer, so the page stays at home.
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    const [first, second] = fetch.mock.calls.map(([request]) =>
      (request as Request).headers.get("Idempotency-Key"),
    );
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).not.toBe(first);
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });
});
