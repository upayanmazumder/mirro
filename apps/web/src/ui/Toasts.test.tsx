import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "../test/render";
import { showToast, toasts, Toasts } from "./Toasts";

afterEach(() => {
  act(() => toasts.clear());
});

describe("Toasts", () => {
  it("runs the action once and closes the toast", async () => {
    const onAction = vi.fn();
    render(<Toasts />);
    act(() => {
      showToast({
        title: "Board deleted",
        tone: "success",
        action: { label: "Undo", onAction },
      });
    });
    expect(await axeViolations(document.body)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Board deleted")).not.toBeInTheDocument();
  });

  it("gives people longer to reach a toast with an action", () => {
    const add = vi.spyOn(toasts, "add");
    showToast({ title: "Saved" });
    showToast({
      title: "Board deleted",
      action: { label: "Undo", onAction: () => undefined },
    });
    const [plain, withAction] = add.mock.calls.map(([, options]) => options);
    expect(withAction?.timeout).toBeGreaterThan(plain?.timeout ?? Infinity);
  });

  it("shows a toast without an action only with its close button", () => {
    render(<Toasts />);
    act(() => {
      showToast({ title: "Version restored" });
    });
    expect(screen.getByText("Version restored")).toBeVisible();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Close the message" }),
    ).toBeVisible();
  });
});
