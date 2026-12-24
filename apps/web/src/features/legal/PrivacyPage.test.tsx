import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { axeViolations, renderWithProviders } from "../../test/render";
import { PrivacyPage } from "./PrivacyPage";

describe("PrivacyPage", () => {
  it("names the data processors and a contact for deletion", async () => {
    const { container } = renderWithProviders(<PrivacyPage />);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Privacy policy" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Groq/).length).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("link", { name: "upayanm3@gmail.com" })[0],
    ).toHaveAttribute("href", "mailto:upayanm3@gmail.com");
    expect(document.title).toBe("Privacy policy · Mirro");
    expect(await axeViolations(container)).toEqual([]);
  });
});
