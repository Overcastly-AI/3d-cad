import { beforeEach, expect, it } from "vitest";

import { noteOwnVersion } from "../api/ownWrites";
import { type LastChoice, saveSetting, type SettingAt } from "./saveSetting";

type Unit = "mm" | "cm" | "in";
let docs = 0;
let doc: string;
let stored: SettingAt<Unit>;
let shown: SettingAt<Unit>;
let last: LastChoice<Unit>;
let offline: boolean;
/** What becomes of the next write. */
let fate: "answered" | "lost" | "cut";

beforeEach(() => {
  docs += 1;
  doc = `unit ${docs}`;
  stored = { version: 3, value: "mm" };
  shown = stored;
  last = { current: null };
  offline = false;
  fate = "answered";
});

const theirs = (value: Unit) => {
  stored = { version: stored.version + 1, value };
};
const choose = (next: Unit) =>
  saveSetting<Unit>({
    doc,
    what: "The unit",
    last,
    shown,
    next,
    fetch: async () => {
      if (offline) throw new TypeError("Failed to fetch");
      return stored;
    },
    send: async (value, version) => {
      expect(version).toBe(stored.version);
      theirs(value);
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
  expect(stored.value).toBe("in");
  // Seen, it is this user's to change.
  shown = stored;
  await choose("cm");
  expect(stored.value).toBe("cm");
});

it("counts a choice whose reply was lost once", async () => {
  fate = "lost";
  await choose("cm");
  expect(stored).toEqual({ version: 4, value: "cm" });
});

it("takes a choice it never heard of again for its own", async () => {
  fate = "cut";
  await expect(choose("cm")).rejects.toThrow("Failed to fetch");
  offline = false;
  await choose("in");
  expect(stored.value).toBe("in");
});

it("asks when that one was undone in another window", async () => {
  fate = "cut";
  await expect(choose("cm")).rejects.toThrow("Failed to fetch");
  offline = false;
  theirs("mm");
  await expect(choose("in")).rejects.toThrow("changed in another window");
});
