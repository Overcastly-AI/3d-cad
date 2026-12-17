import { describe, expect, it } from "vitest";

import { commandScore, rankCommands, type CommandEntry } from "./commandSearch";

const entry = (
  id: string,
  label: string,
  extra: Partial<CommandEntry> = {},
): CommandEntry => ({
  id,
  label,
  group: "Create",
  unavailable: null,
  run: () => {},
  ...extra,
});

const COMMANDS = [
  entry("extrude", "Extrude", { keywords: ["pad", "pocket"] }),
  entry("draft", "Draft", { unavailable: "needs a body" }),
  entry("view-top", "Top view", { group: "View" }),
  entry("shell", "Shell", { unavailable: "needs a body" }),
  entry("sheet", "Keyboard shortcuts", { group: "Help" }),
];

describe("command search ranking", () => {
  it("lists everything for an empty query, in the given order", () => {
    expect(rankCommands(COMMANDS, "").map((c) => c.id)).toEqual([
      "extrude",
      "view-top",
      "sheet",
      "draft",
      "shell",
    ]);
  });

  it("finds by prefix, by word and by keyword", () => {
    expect(rankCommands(COMMANDS, "dra").map((c) => c.id)).toEqual(["draft"]);
    expect(rankCommands(COMMANDS, "top").map((c) => c.id)).toEqual([
      "view-top",
    ]);
    expect(rankCommands(COMMANDS, "pocket").map((c) => c.id)).toEqual([
      "extrude",
    ]);
    expect(rankCommands(COMMANDS, "short").map((c) => c.id)).toEqual(["sheet"]);
  });

  it("ranks a label prefix above a word match", () => {
    const sh = rankCommands(COMMANDS, "sh").map((c) => c.id);
    expect(sh[0]).toBe("shell");
    expect(sh).toContain("sheet");
    expect(commandScore(COMMANDS[0]!, "zzz")).toBe(0);
  });
});
