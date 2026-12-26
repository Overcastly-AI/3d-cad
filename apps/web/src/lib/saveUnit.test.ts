import { beforeEach, expect, it } from "vitest";

import { noteOwnVersion } from "../api/ownWrites";
import { type LastUnit, saveUnit, type UnitAt } from "./saveUnit";

type Unit = UnitAt["unit"];
let docs = 0;
let doc: string;
let stored: UnitAt;
let shown: UnitAt;
let last: LastUnit;
let offline: boolean;
/** What becomes of the next write. */
let fate: "answered" | "lost" | "cut";

beforeEach(() => {
  docs += 1;
  doc = `unit ${docs}`;
  stored = { version: 3, unit: "mm" };
  shown = stored;
  last = { current: null };
  offline = false;
  fate = "answered";
});

const theirs = (unit: Unit) => {
  stored = { version: stored.version + 1, unit };
};
const choose = (next: Unit) =>
  saveUnit({
    doc,
    last,
    shown,
    next,
    fetch: async () => {
      if (offline) throw new TypeError("Failed to fetch");
      return stored;
    },
    send: async (unit, version) => {
      expect(version).toBe(stored.version);
      theirs(unit);
      const met = fate;
      fate = "answered";
      offline = met === "cut";
      if (met !== "answered") throw new TypeError("Failed to fetch");
      noteOwnVersion(doc, stored.version);
    },
  });

it("does not replace a unit chosen in another window", async () => {
  theirs("in");
  await expect(choose("cm")).rejects.toThrow("changed in another window");
  expect(stored.unit).toBe("in");
  // Seen, it is this user's to change.
  shown = stored;
  await choose("cm");
  expect(stored.unit).toBe("cm");
});

it("counts a choice whose reply was lost once", async () => {
  fate = "lost";
  await choose("cm");
  expect(stored).toEqual({ version: 4, unit: "cm" });
});

it("takes a choice it never heard of again for its own", async () => {
  fate = "cut";
  await expect(choose("cm")).rejects.toThrow("Failed to fetch");
  offline = false;
  await choose("in");
  expect(stored.unit).toBe("in");
});

it("asks when that one was undone in another window", async () => {
  fate = "cut";
  await expect(choose("cm")).rejects.toThrow("Failed to fetch");
  offline = false;
  theirs("mm");
  await expect(choose("in")).rejects.toThrow("changed in another window");
});
