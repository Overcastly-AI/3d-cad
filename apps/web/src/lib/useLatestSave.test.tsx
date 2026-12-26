import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { useLatestSave } from "./useLatestSave";

/** Saves that finish when told to, over a stored value they change. */
function setUp() {
  const saves: { value: string; done: () => void; fail: () => void }[] = [];
  let stored = "mm";
  const save = vi.fn(
    (value: string) =>
      new Promise<void>((resolve, reject) => {
        saves.push({
          value,
          done: () => {
            stored = value;
            resolve();
          },
          fail: () => reject(new Error("no connection")),
        });
      }),
  );
  const view = renderHook(
    ({ id }: { id: string }) =>
      useLatestSave({ id, stored, save, what: "The unit" }),
    { initialProps: { id: "a" } },
  );
  return {
    view,
    saved: () => saves.map((one) => one.value),
    choose: (value: string) => act(() => view.result.current.choose(value)),
    end: (index: number, how: "done" | "fail" = "done") =>
      act(async () => {
        saves[index]?.[how]();
        await Promise.resolve();
      }),
  };
}

it("ends on the last of three quick choices, skipping the one between", async () => {
  const { view, saved, choose, end } = setUp();
  choose("cm");
  choose("m");
  choose("in");
  expect(view.result.current).toMatchObject({ value: "in", busy: true });
  await end(0);
  expect(view.result.current).toMatchObject({ value: "in", busy: true });
  await end(1);
  expect(saved()).toEqual(["cm", "in"]);
  expect(view.result.current).toMatchObject({
    value: "in",
    busy: false,
    error: null,
  });
});

it("goes back when the first value is chosen again", async () => {
  const { view, saved, choose, end } = setUp();
  choose("cm");
  choose("mm");
  await end(0);
  await end(1);
  expect(saved()).toEqual(["cm", "mm"]);
  expect(view.result.current).toMatchObject({ value: "mm", busy: false });
});

it("says what was not saved, shows what is stored, and can be tried again", async () => {
  const { view, saved, choose, end } = setUp();
  choose("cm");
  await end(0, "fail");
  expect(view.result.current).toMatchObject({ value: "mm", busy: false });
  expect(view.result.current.error).toContain("The unit");
  choose("cm");
  expect(view.result.current.error).toBeNull();
  await end(1);
  expect(saved()).toEqual(["cm", "cm"]);
});

it("still saves the last choice when the one before it failed", async () => {
  const { view, choose, end } = setUp();
  choose("cm");
  choose("in");
  await end(0, "fail");
  await end(1);
  expect(view.result.current).toMatchObject({ value: "in", error: null });
});

it("does not take a choice to another document", async () => {
  const { view, saved, choose, end } = setUp();
  choose("cm");
  view.rerender({ id: "b" });
  expect(view.result.current).toMatchObject({ value: "mm", busy: false });
  choose("in");
  expect(saved()).toEqual(["cm", "in"]);
  await end(0);
  expect(view.result.current).toMatchObject({ value: "in", busy: true });
});
