/** The assembly command band: Move, Copy, the mates, and what holds them. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AssemblyCommandBand } from "./AssemblyCommandBand";

function renderBand(
  props: Partial<Parameters<typeof AssemblyCommandBand>[0]> = {},
) {
  return render(
    <AssemblyCommandBand
      historyReady
      canUndo={false}
      canRedo={false}
      historyHold={null}
      onUndo={vi.fn()}
      onRedo={vi.fn()}
      newComponentBlocker={null}
      onNewComponent={vi.fn()}
      canAddPart
      onAddPart={vi.fn()}
      moveActive={false}
      moveBlocker={null}
      onMove={vi.fn()}
      copyBlocker={null}
      onCopy={vi.fn()}
      canMate={false}
      activeTool={null}
      onToggleTool={vi.fn()}
      canCheckInterference={false}
      interferenceBusy={false}
      onCheckInterference={vi.fn()}
      {...props}
    />,
  );
}

describe("AssemblyCommandBand: parts", () => {
  it("makes a new component, first in its group, or says what it waits for", () => {
    const onNewComponent = vi.fn();
    const { unmount } = renderBand({ onNewComponent });
    fireEvent.click(screen.getByRole("button", { name: "New component" }));
    expect(onNewComponent).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Link a part" })).toBeEnabled();
    unmount();
    renderBand({
      newComponentBlocker: "Loading the assembly…",
      onNewComponent,
    });
    const button = screen.getByTestId("new-component");
    expect(button).toHaveAccessibleDescription("Loading the assembly…");
    fireEvent.click(button);
    expect(onNewComponent).toHaveBeenCalledTimes(1);
  });
});

describe("AssemblyCommandBand — move", () => {
  it("says why Move is unavailable for a grounded component", () => {
    const onMove = vi.fn();
    renderBand({ moveBlocker: "Grounded components stay put.", onMove });
    const button = screen.getByTestId("move-instance");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription("Grounded components stay put.");
    button.click();
    expect(onMove).not.toHaveBeenCalled();
  });

  it("leads the Mate group with Joint (J) and arms it", () => {
    const onToggleTool = vi.fn();
    renderBand({ canMate: true, onToggleTool });
    const joint = screen.getByTestId("mate-joint");
    expect(joint).toHaveAccessibleName(/Joint/);
    joint.click();
    expect(onToggleTool).toHaveBeenCalledWith("joint");
  });

  it("keeps the five relation mates, with their keys, under More", () => {
    const onToggleTool = vi.fn();
    renderBand({ canMate: true, onToggleTool });
    expect(screen.queryByTestId("mate-coincident")).toBeNull();
    fireEvent.click(screen.getByTestId("mate-more"));
    for (const tool of ["coincident", "concentric", "distance", "angle"]) {
      expect(screen.getByTestId(`mate-${tool}`)).toBeEnabled();
    }
    expect(screen.getByTestId("mate-lock")).toHaveTextContent("K");
    fireEvent.click(screen.getByTestId("mate-lock"));
    expect(onToggleTool).toHaveBeenCalledWith("lock");
  });

  it("marks More armed while one of its mates is the active tool", () => {
    renderBand({ canMate: true, activeTool: "distance" });
    expect(screen.getByTestId("mate-more")).toHaveAttribute(
      "data-active",
      "true",
    );
    expect(screen.getByTestId("mate-joint")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("reads armed while a move is open, and a press ends it", () => {
    const onMove = vi.fn();
    renderBand({ moveActive: true, moveBlocker: null, onMove });
    const button = screen.getByTestId("move-instance");
    expect(button).toHaveAttribute("aria-pressed", "true");
    button.click();
    expect(onMove).toHaveBeenCalledOnce();
  });
});

describe("AssemblyCommandBand — copy", () => {
  it("sits next to Move with its chord, and copies on a press", () => {
    const onCopy = vi.fn();
    renderBand({ onCopy });
    const button = screen.getByTestId("copy-instance");
    expect(button).toHaveAccessibleName(/^Copy — (Ctrl\+D|⌘D)$/);
    // In the Component group, the cell right after Move, and before the
    // Mate group (Joint, then the legacy mates under More).
    const component = screen.getByRole("group", { name: "Component" });
    expect(component).toContainElement(button);
    expect(component).toContainElement(screen.getByTestId("move-instance"));
    const cells = [...document.querySelectorAll("[data-testid]")].map((el) =>
      el.getAttribute("data-testid"),
    );
    const copyAt = cells.indexOf("copy-instance");
    expect(copyAt).toBe(cells.indexOf("move-instance") + 1);
    expect(copyAt).toBeLessThan(cells.indexOf("mate-joint"));
    expect(copyAt).toBeLessThan(cells.indexOf("mate-more"));
    expect(screen.getByRole("group", { name: "Joints" })).not.toContainElement(
      button,
    );
    button.click();
    expect(onCopy).toHaveBeenCalledOnce();
  });

  it("says why it is unavailable with nothing selected", () => {
    const onCopy = vi.fn();
    renderBand({ copyBlocker: "Select a component to copy", onCopy });
    const button = screen.getByTestId("copy-instance");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription("Select a component to copy");
    button.click();
    expect(onCopy).not.toHaveBeenCalled();
  });
});
