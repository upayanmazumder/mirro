import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  axeViolations,
  jsonResponse,
  renderWithProviders,
} from "../../test/render";
import { AuthPage } from "./AuthPage";

function stubConfig({ github = false, google = false }) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      jsonResponse(200, {
        api_url: "https://api.example.test",
        sync_url: "wss://sync.example.test",
        github_enabled: github,
        google_enabled: google,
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

// Let the config response land before asserting what is absent.
async function settleConfig() {
  await screen.findByRole("button", { name: "Sign in" });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe("AuthPage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("opens the privacy policy in a new tab and keeps sign-in in this one", async () => {
    stubConfig({ github: true });
    renderPage();
    const privacy = await screen.findByRole("link", {
      name: "Privacy policy (opens in a new tab)",
    });
    expect(privacy).toHaveAttribute("href", "/privacy");
    expect(privacy).toHaveAttribute("target", "_blank");
    expect(privacy).toHaveAttribute("rel", "noopener");
    const github = await screen.findByRole("link", {
      name: "Continue with GitHub",
    });
    expect(github).not.toHaveAttribute("target");
  });

  it("shows the or divider and the GitHub mark when GitHub sign-in is on", async () => {
    stubConfig({ github: true });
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
    expect(
      screen.queryByRole("link", { name: "Continue with Google" }),
    ).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the Google button when Google sign-in is on", async () => {
    stubConfig({ google: true });
    const { container } = renderPage();
    const link = await screen.findByRole("link", {
      name: "Continue with Google",
    });
    expect(link).toHaveAttribute(
      "href",
      "https://api.example.test/api/auth/google/start",
    );
    expect(screen.getByText("or")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Continue with GitHub" }),
    ).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows both buttons when both providers are on", async () => {
    stubConfig({ github: true, google: true });
    renderPage();
    expect(
      await screen.findByRole("link", { name: "Continue with GitHub" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Continue with Google" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("or")).toHaveLength(1);
  });

  it("shows no divider and no provider button when both providers are off", async () => {
    stubConfig({});
    const { container } = renderPage();
    await settleConfig();
    expect(
      screen.queryByRole("link", { name: "Continue with GitHub" }),
    ).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Continue with Google" }),
    ).toBeNull();
    expect(screen.queryByText("or")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });
});
