import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../test/render";
import { PasswordField } from "./PasswordField";

describe("PasswordField", () => {
  it("toggles the input type and the button label", async () => {
    renderWithProviders(
      <PasswordField label="Password" autoComplete="current-password" />,
    );
    const input = await screen.findByLabelText("Password");
    expect(input).toHaveAttribute("type", "password");
    expect(input).toHaveAttribute("autocomplete", "current-password");

    await userEvent.click(
      screen.getByRole("button", { name: "Show password" }),
    );
    expect(input).toHaveAttribute("type", "text");
    await userEvent.click(
      screen.getByRole("button", { name: "Hide password" }),
    );
    expect(input).toHaveAttribute("type", "password");
  });

  it("keeps focus and the caret in the input when the button is pressed", async () => {
    renderWithProviders(<PasswordField label="Password" />);
    const input = await screen.findByLabelText<HTMLInputElement>("Password");
    await userEvent.type(input, "secret-word");
    input.setSelectionRange(3, 3);
    await userEvent.click(
      screen.getByRole("button", { name: "Show password" }),
    );
    expect(input).toHaveFocus();
    expect(input.selectionStart).toBe(3);
  });

  it("stays reachable by keyboard", async () => {
    renderWithProviders(<PasswordField label="Password" />);
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Show password" })).toHaveFocus();
  });
});
