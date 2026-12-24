import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Logo } from "./Logo";
import { Mo } from "./Mo";

describe("Mo", () => {
  it("is decorative unless it has a label", () => {
    const { container } = render(<Mo pose="idle" />);
    const drawing = container.querySelector("svg");
    expect(drawing).toHaveAttribute("aria-hidden", "true");
    expect(drawing).not.toHaveAttribute("role");
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("names the drawing when it has a label", () => {
    render(<Mo pose="cheer" label="Mo is cheering" />);
    expect(screen.getByRole("img", { name: "Mo is cheering" })).toBeVisible();
  });

  it("draws the flying pose, which the loader uses", () => {
    const { container } = render(<Mo pose="fly" />);
    expect(container.querySelector("svg")).toHaveClass("mo", "mo-fly");
  });

  it("keeps the 4 to 3 shape at any size", () => {
    const { container } = render(<Mo pose="flap" size={120} />);
    const drawing = container.querySelector("svg");
    expect(drawing).toHaveAttribute("width", "120");
    expect(drawing).toHaveAttribute("height", "90");
  });
});

describe("Logo", () => {
  it("names the mark when it stands alone", () => {
    render(<Logo />);
    expect(screen.getByRole("img", { name: "Mirro" })).toBeVisible();
  });

  it("lets the wordmark name the logo", () => {
    render(<Logo wordmark />);
    expect(screen.getByText("Mirro")).toBeVisible();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
