// @vitest-environment jsdom
/**
 * ContextMenu — the reusable right-click menu. jsdom has no layout, so the
 * clamp math is exercised only insofar as it doesn't crash; the behaviour that
 * matters (renders sections/items, selecting fires the action AND closes,
 * disabled rows are inert, Escape closes) is asserted here. The real pointer
 * positioning is covered by the Playwright specs in apps/web/e2e.
 */
import "@testing-library/jest-dom/vitest";

import {
  configure,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ContextMenu, type ContextMenuSection } from "./ContextMenu";

// As the app runs: every effect starts twice.
configure({ reactStrictMode: true });

afterEach(cleanup);

function sections(
  onFit: () => void,
  onDelete: () => void,
  onTop: () => void = () => {},
): ContextMenuSection[] {
  return [
    {
      key: "view",
      label: "View",
      items: [
        { key: "fit", label: "Fit", onSelect: onFit, "data-testid": "fit" },
        {
          key: "top",
          label: "Top",
          onSelect: onTop,
          disabled: true,
          disabledReason: "Model a body first",
          "data-testid": "top",
        },
      ],
    },
    {
      key: "edit",
      items: [
        {
          key: "delete",
          label: "Delete",
          danger: true,
          onSelect: onDelete,
          "data-testid": "delete",
        },
      ],
    },
  ];
}

describe("ContextMenu", () => {
  it("renders nothing when closed", () => {
    const { container } = render(
      <ContextMenu
        open={false}
        x={0}
        y={0}
        aria-label="Menu"
        sections={sections(
          () => {},
          () => {},
        )}
        onClose={() => {}}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders section labels + items with a menu role", () => {
    render(
      <ContextMenu
        open
        x={10}
        y={10}
        aria-label="Viewport actions"
        sections={sections(
          () => {},
          () => {},
        )}
        onClose={() => {}}
      />,
    );
    expect(
      screen.getByRole("menu", { name: "Viewport actions" }),
    ).toBeInTheDocument();
    expect(screen.getByText("View")).toBeInTheDocument();
    expect(screen.getAllByRole("menuitem")).toHaveLength(3);
  });

  it("fires the action and closes on select", () => {
    const onFit = vi.fn();
    const onClose = vi.fn();
    render(
      <ContextMenu
        open
        x={0}
        y={0}
        aria-label="Menu"
        sections={sections(onFit, () => {})}
        onClose={onClose}
      />,
    );
    fireEvent.click(screen.getByTestId("fit"));
    expect(onFit).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("leaves a disabled row inert but reachable, and lets it say why", () => {
    const onClose = vi.fn();
    const onTop = vi.fn();
    render(
      <ContextMenu
        open
        x={0}
        y={0}
        aria-label="Menu"
        sections={sections(
          () => {},
          () => {},
          onTop,
        )}
        onClose={onClose}
      />,
    );
    const row = screen.getByTestId("top");
    // `aria-disabled`, NOT the native attribute: a natively disabled row leaves
    // the a11y tree and refuses hover, so a gated verb has nowhere to explain
    // itself (UI-REVIEW 2026-07-30 P2).
    expect(row).toHaveAttribute("aria-disabled", "true");
    expect(row).not.toBeDisabled();
    // Inert all the same — clicking it neither fires nor closes.
    fireEvent.click(row);
    expect(onTop).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    // And the reason reaches both the pointer and the a11y tree.
    expect(row).toHaveAttribute("title", "Model a body first");
    const describedBy = row.getAttribute("aria-describedby");
    expect(describedBy).not.toBeNull();
    expect(document.getElementById(describedBy!)).toHaveTextContent(
      "Model a body first",
    );
  });

  it("skips a gated row with the arrow keys", () => {
    render(
      <ContextMenu
        open
        x={0}
        y={0}
        aria-label="Menu"
        sections={sections(
          () => {},
          () => {},
        )}
        onClose={() => {}}
      />,
    );
    // "top" is gated, so opening focuses the first SELECTABLE row instead.
    expect(screen.getByTestId("fit")).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
    expect(screen.getByTestId("top")).not.toHaveFocus();
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(
      <ContextMenu
        open
        x={0}
        y={0}
        aria-label="Menu"
        sections={sections(
          () => {},
          () => {},
        )}
        onClose={onClose}
      />,
    );
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  /**
   * FINDINGS burn-down 2026-07-25 #9: the docstring promised focus return; it
   * now happens. Closing the menu hands focus back to whatever opened it (the
   * feature row), so a keyboard user never lands on <body>.
   */
  it("returns focus to the trigger when it closes", () => {
    function Harness({ open }: { open: boolean }) {
      return (
        <>
          <button type="button" data-testid="trigger">
            Feature row
          </button>
          <ContextMenu
            open={open}
            x={0}
            y={0}
            aria-label="Menu"
            sections={sections(
              () => {},
              () => {},
            )}
            onClose={() => {}}
          />
        </>
      );
    }
    const { rerender } = render(<Harness open={false} />);
    const trigger = screen.getByTestId("trigger");
    trigger.focus();
    expect(trigger).toHaveFocus();

    rerender(<Harness open />);
    expect(screen.getByTestId("fit")).toHaveFocus();

    // Escape → closed → focus is back where the user left it.
    rerender(<Harness open={false} />);
    expect(trigger).toHaveFocus();
  });

  it("defers to a focus move the picked action made", () => {
    function Harness({ open }: { open: boolean }) {
      return (
        <>
          <button type="button" data-testid="trigger">
            Feature row
          </button>
          <input data-testid="rename" />
          <ContextMenu
            open={open}
            x={0}
            y={0}
            aria-label="Menu"
            sections={sections(
              () => {},
              () => {},
            )}
            onClose={() => {}}
          />
        </>
      );
    }
    const { rerender } = render(<Harness open={false} />);
    screen.getByTestId("trigger").focus();
    rerender(<Harness open />);

    // The action focused its own field (Rename → inline editor); closing the
    // menu must NOT snatch that focus back to the trigger.
    screen.getByTestId("rename").focus();
    rerender(<Harness open={false} />);
    expect(screen.getByTestId("rename")).toHaveFocus();
  });

  it("closes on a scroll that moves its anchor, and on no other", () => {
    // Both halves of the frame clock: StrictMode's first effect cancels its own.
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
    });
    const at = (element: HTMLElement, top: number) => {
      element.getBoundingClientRect = () => new DOMRect(0, top, 200, 200);
    };
    try {
      const onClose = vi.fn();
      const menu = (close: () => void) => (
        <>
          <div data-testid="list" />
          <div data-testid="elsewhere" />
          <ContextMenu
            open
            x={50}
            y={50}
            aria-label="Actions"
            data-testid="menu"
            sections={sections(vi.fn(), vi.fn())}
            onClose={close}
          />
        </>
      );
      render(menu(onClose));
      const list = screen.getByTestId("list");
      at(list, 0);
      at(screen.getByTestId("elsewhere"), 600);

      // Made before the menu opened, told of just after.
      fireEvent.scroll(list);
      expect(onClose).not.toHaveBeenCalled();
      vi.advanceTimersToNextFrame();
      fireEvent.scroll(screen.getByTestId("elsewhere"));
      fireEvent.scroll(screen.getByTestId("menu"));
      expect(onClose).not.toHaveBeenCalled();
      fireEvent.scroll(list);
      expect(onClose).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
