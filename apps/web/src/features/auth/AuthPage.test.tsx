import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  axeViolations,
  jsonResponse,
  renderWithProviders,
} from "../../test/render";
import { AuthPage } from "./AuthPage";

function stubConfig(githubEnabled: boolean) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      jsonResponse(200, {
        api_url: "https://api.example.test",
        sync_url: "wss://sync.example.test",
        github_enabled: githubEnabled,
        ai_user_id: "018f0000-0000-7000-8000-0000000000a1",
      }),
    ),
  );
}

function renderPage() {
  return renderWithProviders(
    <AuthPage title="Sign in" heading="Welcome back" footer="Footer">
      <button type="button">Sign in</button>
    </AuthPage>,
  );
}

describe("AuthPage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows the or divider and the GitHub mark when GitHub sign-in is on", async () => {
    stubConfig(true);
    const { container } = renderPage();
    const link = await screen.findByRole("link", {
      name: "Continue with GitHub",
    });
    expect(link).toHaveAttribute(
      "href",
      "https://api.example.test/api/auth/github/start",
    );
    expect(link.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    expect(screen.getByText("or")).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows neither the divider nor the mark when GitHub sign-in is off", async () => {
    stubConfig(false);
    const { container } = renderPage();
    await screen.findByRole("button", { name: "Sign in" });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    // Let the config response land before asserting what is absent.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      screen.queryByRole("link", { name: "Continue with GitHub" }),
    ).toBeNull();
    expect(screen.queryByText("or")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });
});
