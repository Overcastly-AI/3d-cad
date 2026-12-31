// @vitest-environment jsdom
/**
 * ToolGroup's menu: every tool of the group by name, then its rarer verbs. What
 * fits on the band is measured by `apps/web/e2e/toolbar-overflow.spec.ts`.
 */
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToolButton } from "./ToolButton";
import { ToolGroup } from "./ToolGroup";

afterEach(cleanup);

describe("ToolGroup more menu", () => {
  it("says its name to a screen reader, and has no menu of nothing", () => {
    render(<ToolGroup eyebrow="Inspect" />);
    expect(screen.getByRole("group", { name: "Inspect" })).toHaveTextContent(
      "",
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("lists all its tools by name, with their key, state and reason", () => {
    const onFillet = vi.fn();
    render(
      <ToolGroup eyebrow="Modify" moreTestId="more">
        <>
          <ToolButton
            icon={<i />}
            label="Fillet"
            shortcut="F"
            data-testid="new-fillet"
            onClick={() => onFillet()}
          />
          <ToolButton icon={<i />} label="Parameters" active />
        </>
        <ToolButton
          icon={<i />}
          label="Hole"
          disabled
          caption="Create a body first"
        />
      </ToolGroup>,
    );
    fireEvent.click(screen.getByTestId("more"));
    expect(
      screen.getByRole("menuitemcheckbox", { name: "Parameters" }),
    ).toBeChecked();
    expect(
      screen.getByRole("menuitem", { name: "Hole — Create a body first" }),
    ).toBeDisabled();
    // One element answers to a tool's test id: the one on the band.
    expect(screen.getAllByTestId("new-fillet")).toHaveLength(1);
    fireEvent.click(screen.getByRole("menuitem", { name: "Fillet" }));
    expect(onFillet).toHaveBeenCalledOnce();
  });

  it("needs no list for two tools", () => {
    render(
      <ToolGroup eyebrow="History" moreTestId="more">
        <ToolButton icon={<i />} label="Undo" />
        <ToolButton icon={<i />} label="Redo" />
      </ToolGroup>,
    );
    expect(screen.queryByTestId("more")).toBeNull();
  });

  it("has a menu for the group's quieter verbs", () => {
    const onPipe = vi.fn();
    render(
      <ToolGroup
        eyebrow="Create"
        moreTestId="create-more"
        more={[
          {
            key: "pipe",
            icon: <svg aria-hidden />,
            label: "Pipe",
            onSelect: onPipe,
            "data-testid": "new-pipe",
          },
          {
            key: "plane",
            icon: <svg aria-hidden />,
            label: "Plane along path",
            onSelect: () => undefined,
            available: false,
            requires: "a sketch curve",
            disabled: true,
          },
        ]}
      />,
    );
    const group = screen.getByRole("group", { name: "Create" });
    // The menu hangs from the group, below its tools.
    expect(group.className).toContain("relative");

    const trigger = screen.getByTestId("create-more");
    expect(trigger).toHaveAccessibleName("More Create tools");
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    fireEvent.click(trigger);
    expect(
      screen.getByRole("menu", { name: "More Create tools" }),
    ).toBeVisible();
    expect(
      screen.getByRole("menuitem", {
        name: "Plane along path — needs a sketch curve",
      }),
    ).toBeDisabled();
    fireEvent.click(screen.getByTestId("new-pipe"));
    expect(onPipe).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
