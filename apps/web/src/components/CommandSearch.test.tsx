/** Command search (benchmark 2026-12, item 14): `/` or Ctrl+K, type, Enter. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { CommandEntry } from "../shortcuts/commandSearch";
import { CommandSearchHost } from "./CommandSearch";

function commands() {
  const draft = vi.fn();
  const shell = vi.fn();
  const top = vi.fn();
  const list: CommandEntry[] = [
    {
      id: "draft",
      label: "Draft",
      group: "Model",
      keys: "D",
      unavailable: null,
      run: draft,
    },
    {
      id: "shell",
      label: "Shell",
      group: "Model",
      keys: "H",
      unavailable: "needs a body",
      run: shell,
    },
    {
      id: "view-top",
      label: "Top view",
      group: "View",
      keys: "2",
      unavailable: null,
      run: top,
    },
  ];
  return { list, draft, shell, top };
}

describe("CommandSearchHost", () => {
  it("opens on /, filters as typed, and Enter runs the best match", () => {
    const { list, draft } = commands();
    render(<CommandSearchHost commands={list} />);
    expect(screen.queryByTestId("command-search")).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "/" });
    const input = screen.getByTestId("command-search-input");
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: "dra" } });
    expect(screen.getByTestId("command-draft")).toBeInTheDocument();
    expect(screen.queryByTestId("command-view-top")).not.toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(draft).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("command-search")).not.toBeInTheDocument();
  });

  it("opens on Ctrl+K, walks with the arrows, and never runs an unavailable command", () => {
    const { list, shell, top } = commands();
    render(<CommandSearchHost commands={list} />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = screen.getByTestId("command-search-input");
    fireEvent.change(input, { target: { value: "sh" } });
    expect(screen.getByTestId("command-shell")).toHaveTextContent(
      "needs a body",
    );
    fireEvent.keyDown(input, { key: "Enter" });
    expect(shell).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(top).toHaveBeenCalledOnce();
  });

  it("Escape closes; with no commands (sketching) / does nothing", () => {
    const { list } = commands();
    const { rerender } = render(<CommandSearchHost commands={list} />);
    fireEvent.keyDown(window, { key: "/" });
    fireEvent.keyDown(screen.getByTestId("command-search-input"), {
      key: "Escape",
    });
    expect(screen.queryByTestId("command-search")).not.toBeInTheDocument();
    rerender(<CommandSearchHost commands={null} />);
    fireEvent.keyDown(window, { key: "/" });
    expect(screen.queryByTestId("command-search")).not.toBeInTheDocument();
  });
});
