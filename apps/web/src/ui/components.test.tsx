import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MenuTrigger } from "react-aria-components";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "../test/render";
import { Button } from "./Button";
import { ColorSwatches } from "./ColorSwatches";
import { EmptyState } from "./EmptyState";
import { Menu, MenuItem, MenuSection, SubmenuTrigger } from "./Menu";
import { Popover } from "./Popover";
import { Skeleton } from "./Skeleton";
import { Tooltip } from "./Tooltip";

describe("ColorSwatches", () => {
  it("names each fill and reports the chosen hex", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <ColorSwatches label="Color" value="#FFE38A" onChange={onChange} />,
    );
    for (const name of ["Butter", "Tomato", "Mint", "Sky", "Lilac", "Sand"])
      expect(screen.getByRole("option", { name })).toBeVisible();
    expect(screen.getByRole("option", { name: "Butter" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole("option", { name: "Mint" }));
    expect(onChange).toHaveBeenCalledWith("#B6E8C8");
  });

  it("selects no fill for a mixed selection", () => {
    render(<ColorSwatches label="Color" value={null} onChange={vi.fn()} />);
    for (const option of screen.getAllByRole("option"))
      expect(option).toHaveAttribute("aria-selected", "false");
  });
});

describe("Menu", () => {
  it("groups items, marks the chosen one, and opens a submenu", async () => {
    const onTheme = vi.fn();
    render(
      <MenuTrigger>
        <Button aria-label="Account">Account</Button>
        <Popover>
          <Menu>
            <MenuSection title="Olive">
              <MenuItem id="profile">Edit profile</MenuItem>
            </MenuSection>
            <MenuSection aria-label="Display">
              <SubmenuTrigger label="Theme">
                <MenuSection
                  aria-label="Theme"
                  selectionMode="single"
                  selectedKeys={["dark"]}
                  onSelectionChange={onTheme}
                >
                  <MenuItem id="light">Light</MenuItem>
                  <MenuItem id="dark">Dark</MenuItem>
                </MenuSection>
              </SubmenuTrigger>
            </MenuSection>
          </Menu>
        </Popover>
      </MenuTrigger>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Account" }));
    expect(screen.getByRole("group", { name: "Olive" })).toBeVisible();
    await userEvent.click(screen.getByRole("menuitem", { name: "Theme" }));
    expect(screen.getByRole("menuitemradio", { name: "Dark" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    // Menus render in a portal, so the scan covers the whole page.
    expect(await axeViolations(document.body)).toEqual([]);
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Light" }));
    expect(onTheme).toHaveBeenCalledTimes(1);
    expect([...(onTheme.mock.calls[0]?.[0] as Set<string>)]).toEqual(["light"]);
  });
});

describe("EmptyState", () => {
  it("shows the title, the help, and the next step without naming the drawing", () => {
    render(
      <EmptyState
        pose="sleep"
        title="No boards yet"
        body="Boards you make show here."
        action={<Button>New board</Button>}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "No boards yet" }),
    ).toBeVisible();
    expect(screen.getByText("Boards you make show here.")).toBeVisible();
    expect(screen.getByRole("button", { name: "New board" })).toBeVisible();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});

describe("Skeleton", () => {
  it("stays hidden from screen readers", () => {
    const { container } = render(<Skeleton className="h-4" />);
    expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
  });
});

describe("Tooltip", () => {
  it("shows the label and the key when the control gets keyboard focus", async () => {
    const { container } = render(
      <Tooltip label="Sticky note" shortcut="S">
        <Button aria-label="Sticky note">S</Button>
      </Tooltip>,
    );
    await userEvent.tab();
    const tip = await screen.findByRole("tooltip");
    expect(tip).toHaveTextContent("Sticky note·S");
    expect(screen.getByRole("button", { name: "Sticky note" })).toHaveAttribute(
      "aria-describedby",
      tip.id,
    );
    // The tooltip renders in a portal outside the container.
    expect(await axeViolations(container)).toEqual([]);
    expect(await axeViolations(tip)).toEqual([]);
  });
});
