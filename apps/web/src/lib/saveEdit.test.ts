import { describe, expect, it, vi } from "vitest";

import { asRefusal } from "../api/envelope";
import { type EditOf, saveEdit } from "./saveEdit";
import { ChangedElsewhereError } from "./saveOver";

class StaleTreeVersionError extends Error {
  override name = "StaleTreeVersionError";
}

interface Doc {
  version: number;
  name: string | null;
  size: number;
}

const doc = (version: number, name: string | null, size = 1): Doc => ({
  version,
  name,
  size,
});
const rename = (to: string): EditOf<Doc> => ({
  what: "This name",
  of: (now) => now.name,
  done: (now) => now.name === to,
});

/** Each run has a document of its own. */
let documents = 0;

/** Edit *shown* on a server that holds *stored*. */
function run(
  edit: EditOf<Doc>,
  shown: Doc,
  stored: Doc,
  { current, lose = false }: { current?: Doc; lose?: boolean } = {},
) {
  const send = vi.fn((version: number) => {
    if (lose && send.mock.calls.length === 1) {
      return Promise.reject(new TypeError("Failed to fetch"));
    }
    return version === stored.version
      ? Promise.resolve(version + 1)
      : Promise.reject(new StaleTreeVersionError("stale"));
  });
  const result = saveEdit<Doc, number>({
    doc: `edit ${(documents += 1)}`,
    edit,
    shown,
    ...(current === undefined ? {} : { current }),
    version: (current ?? shown).version,
    versionOf: (now) => now.version,
    fetch: () => Promise.resolve(stored),
    send,
    landed: (now) => now.version,
  });
  return { result, send };
}

describe("saveEdit", () => {
  it("does not repeat what the server refused to do", async () => {
    const busy = asRefusal(
      { error: { code: "documents_over_budget", message: "Too busy." } },
      new Error("Too busy."),
    );
    const send = vi.fn(() => Promise.reject(busy));
    const fetch = vi.fn(() => Promise.resolve(doc(1, "A")));
    await expect(
      saveEdit<Doc, number>({
        doc: "refused",
        edit: rename("C"),
        shown: doc(1, "A"),
        version: 1,
        versionOf: (now) => now.version,
        fetch,
        send,
        landed: (now) => now.version,
      }),
    ).rejects.toBe(busy);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("goes through beside a change to something else", async () => {
    const { result, send } = run(rename("C"), doc(1, "A"), doc(5, "A", 9));
    await expect(result).resolves.toBe(6);
    expect(send.mock.calls.map(([version]) => version)).toEqual([1, 5]);
  });

  it("does not replace another window's change, however fresh the version", async () => {
    for (const current of [undefined, doc(5, "B")]) {
      const { result, send } = run(
        rename("C"),
        doc(1, "A"),
        doc(5, "B"),
        current === undefined ? {} : { current },
      );
      await expect(result).rejects.toThrow(ChangedElsewhereError);
      expect(send.mock.calls.every(([version]) => version === 1)).toBe(true);
    }
  });

  it("counts a value added or taken away as a change", async () => {
    await expect(
      run(rename("C"), doc(1, null), doc(5, "B")).result,
    ).rejects.toThrow("was changed in another window");
    await expect(
      run(rename("C"), doc(1, "A"), doc(5, null)).result,
    ).rejects.toThrow("was changed in another window");
  });

  it("is done when it is stored already: a lost reply, or both did the same", async () => {
    const lost = run(rename("C"), doc(1, "A"), doc(2, "C"), { lose: true });
    await expect(lost.result).resolves.toBe(2);
    expect(lost.send).toHaveBeenCalledTimes(1);
    await expect(
      run(rename("C"), doc(1, "A"), doc(5, "C")).result,
    ).resolves.toBe(5);
  });

  it("sends again when a request was lost on its way", async () => {
    const { result, send } = run(rename("C"), doc(1, "A"), doc(1, "A"), {
      lose: true,
    });
    await expect(result).resolves.toBe(2);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("is not sent again over an undo of it", async () => {
    // Lost at version 1, stored as 2, undone as 3: back to what was shown.
    const { result, send } = run(rename("C"), doc(1, "A"), doc(3, "A"), {
      lose: true,
    });
    await expect(result).rejects.toThrow("was changed in another window");
    expect(send).toHaveBeenCalledTimes(1);
  });
});
