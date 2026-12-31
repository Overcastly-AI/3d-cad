/** A save goes over what the form was opened from or what this window sent
 * itself, and over nothing else. */
import { describe, expect, it, vi } from "vitest";

import { onlyOwnSince } from "../api/ownWrites";
import {
  basisOf,
  ChangedElsewhereError,
  formulaHolds,
  holdsSent,
  saveOver,
} from "./saveOver";

class StaleTreeVersionError extends Error {
  override name = "StaleTreeVersionError";
}

/** A server holding one number, and a form opened at 20. */
let documents = 0;
function setup(doc = `over ${(documents += 1)}`) {
  const server = { version: 1, now: 20 };
  const basis = basisOf<number>(20);
  let lose = 0;
  const send = vi.fn(async (version: number, value: number) => {
    if (version !== server.version) throw new StaleTreeVersionError("stale");
    server.now = value;
    server.version += 1;
    if (lose > 0) {
      lose -= 1;
      throw new TypeError("Failed to fetch");
    }
    return "saved";
  });
  const save = (value: number, cached = { version: 1, now: 20 }) =>
    saveOver<number, number, string>({
      doc,
      basis,
      cached,
      fetch: async () => ({ ...server }),
      changed: (opened, now) => opened !== now,
      holds: (sent, now) => sent === now,
      payload: () => value,
      send,
      landed: () => "landed",
      refusal: (now) => new ChangedElsewhereError("This", now),
    });
  return {
    server,
    basis,
    send,
    save,
    loseReplies: (count: number) => (lose = count),
  };
}

describe("saveOver", () => {
  it("counts the version of a save found stored as this window's own", async () => {
    const { save, loseReplies } = setup("lost and found");
    expect(onlyOwnSince("lost and found", 1, 2)).toBe(false);
    loseReplies(1);
    await expect(save(28)).resolves.toBe("landed");
    expect(onlyOwnSince("lost and found", 1, 2)).toBe(true);
  });

  it("does not count another window's version that says the same", async () => {
    const { save, server } = setup("both the same");
    Object.assign(server, { version: 2, now: 28 });
    await expect(save(28)).resolves.toBe("landed");
    expect(onlyOwnSince("both the same", 1, 2)).toBe(false);
  });

  it("takes a save whose reply was lost as saved, once", async () => {
    const { save, send, server, loseReplies, basis } = setup();
    loseReplies(1);
    await expect(save(28)).resolves.toBe("landed");
    expect(send).toHaveBeenCalledTimes(1);
    expect(server).toEqual({ version: 2, now: 28 });
    expect(basis).toEqual(basisOf(28));
  });

  it("goes on from an older unconfirmed save, not only the newest", async () => {
    const { save, server, basis } = setup();
    // 28 landed, 29 never did, and neither was answered.
    server.now = 28;
    server.version = 2;
    basis.sent = [28, 29];
    basis.sentAt = 1;
    await expect(save(31)).resolves.toBe("saved");
    expect(server.now).toBe(31);
  });

  it("still refuses another window's change after a lost reply", async () => {
    const { save, server, basis, send } = setup();
    basis.sent = [28];
    basis.sentAt = 1;
    server.now = 44;
    server.version = 3;
    await expect(save(31)).rejects.toMatchObject({ now: 44 });
    expect(send).not.toHaveBeenCalled();
    expect(server.now).toBe(44);
  });

  it("asks the server before refusing over what it had read itself", async () => {
    const { save, server } = setup();
    await expect(save(28, { version: 0, now: 12 })).resolves.toBe("saved");
    expect(server.now).toBe(28);
  });
});

describe("holdsSent", () => {
  it("takes nothing for saved on the word of an old read", async () => {
    const { save, send, server, basis } = setup();
    // Told that another window made it 30; this one could not re-read it.
    Object.assign(server, { version: 2, now: 30 });
    Object.assign(basis, basisOf(30));
    await expect(save(20)).resolves.toBe("saved");
    expect(send).toHaveBeenLastCalledWith(2, 20);
    expect(server.now).toBe(20);
  });

  it("allows what the server adds and nothing else", () => {
    const sent = { depth: 5, at: [{ x: 1 }], note: null };
    const stored = { depth: 5, at: [{ x: 1, id: "p" }], merge: true, cap: 0 };
    expect(holdsSent(sent, stored, { merge: true })).toBe(true);
    // A default that was not there before could be another window's.
    expect(holdsSent(sent, stored, { merge: false })).toBe(false);
    expect(holdsSent({ ...sent, depth: 6 }, stored, stored)).toBe(false);
    expect(holdsSent({ depth: 0 }, { depth: null })).toBe(false);
  });

  it("lets the server work out a formula's number", () => {
    const sent = { kind: "distance", value_mm: 5, expression: "w + 1" };
    const stored = { kind: "distance", value_mm: 9, expression: "w + 1 in" };
    expect(holdsSent(sent, stored)).toBe(true);
    expect(holdsSent(sent, { ...stored, expression: "w + 2 in" })).toBe(false);
    expect(
      holdsSent({ depth: 5 }, { depth: 9 }, undefined, new Set(["/depth"])),
    ).toBe(true);
    expect(formulaHolds("2 mm + w/2", "2 in + w/2")).toBe(false);
  });
});
