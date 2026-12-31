/**
 * A save's reply belongs to the editor that was saved. The server can be slow
 * and Escape closes the editor meanwhile: what comes back then must not close,
 * lock or put its error in the editor the user has opened since.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { forgetInMemory } from "../../api/ownWrites";
import * as parts from "../../api/parts";
import type { FeatureMutationResponse, FeatureResponse } from "../../api/parts";
import type { OpenEditor } from "./openEditor";
import { useEditorSeat } from "./useEditorSeat";
import { useFeatureSubmit } from "./useFeatureSubmit";

const feature = (id: string, name: string, type: string, params: object) =>
  ({
    id,
    name,
    updated_at: "then",
    feature: { type, version: 1, params },
  }) as unknown as FeatureResponse;
const A = feature("a", "Extrude1", "extrude", { distance_mm: 20 });
const B = feature("b", "Fillet1", "fillet", { radius_mm: 2 });
const FEATURES = [A, B];

const editA = { kind: "extrude", mode: "edit", featureId: "a" } as OpenEditor;
const editB = { kind: "fillet", mode: "edit", featureId: "b" } as OpenEditor;
const newExtrude = () => ({ kind: "extrude", mode: "create" }) as OpenEditor;

interface Sent {
  name: string;
  land: () => Promise<void>;
  fail: (error: Error) => Promise<void>;
}
let sent: Sent[];
let rebuilt: () => Promise<void>;
let told: (message: string) => void;

const settle = () => act(async () => void (await vi.runAllTimersAsync()));

function mount(first: OpenEditor) {
  const client = new QueryClient();
  client.setQueryData(["features", "p"], {
    tree_version: 1,
    features: FEATURES,
  });
  let finish = () => undefined as void;
  const refreshTreeAndBody = vi.fn(
    () => new Promise<void>((resolve) => (finish = resolve)),
  );
  rebuilt = async () => {
    finish();
    await settle();
  };
  const plumbing = {
    partId: "p",
    lengthUnit: "mm" as const,
    formulaSession: null,
    features: FEATURES,
    refreshTreeAndBody,
    beginTreeWrite: vi.fn(),
    endTreeWrite: vi.fn(),
    noteWrittenTreeVersion: vi.fn(),
  };
  const { result } = renderHook(
    () => {
      const [editor, setEditorState] = useState<OpenEditor | null>(first);
      const seat = useEditorSeat({
        editor,
        setEditorState,
        features: FEATURES,
      });
      const submit = useFeatureSubmit({
        ...plumbing,
        ...seat,
        editor,
        onClosedFailure: told,
      });
      return { editor, seat, submit };
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  return {
    now: () => result.current,
    open: (editor: OpenEditor | null) =>
      act(() => {
        result.current.seat.setEditor(editor);
        result.current.seat.setEditorError(null);
      }),
    ok: async () => {
      act(() => {
        const { editor, submit } = result.current;
        if (editor?.kind === "extrude")
          submit.submitExtrude({ distance_mm: 30 } as never);
        else submit.submitFillet({ radius_mm: 3 } as never);
      });
      await settle();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  told = vi.fn();
  let version = 1;
  const answer = (name: string, stored: FeatureResponse) =>
    new Promise<FeatureMutationResponse>((resolve, reject) => {
      sent.push({
        name,
        land: async () => {
          version += 1;
          resolve({ feature: stored, tree_version: version } as never);
          await settle();
        },
        fail: async (error) => {
          reject(error);
          await settle();
        },
      });
    });
  vi.spyOn(parts, "fetchFeatureTree").mockImplementation(
    async () => ({ tree_version: version, features: FEATURES }) as never,
  );
  vi.spyOn(parts, "updateFeature").mockImplementation((_, id) => {
    const stored = id === "a" ? A : B;
    return answer(stored.name, stored);
  });
  vi.spyOn(parts, "createFeature").mockImplementation((_, body) =>
    answer(body.name, feature(`new ${body.name}`, body.name, "extrude", {})),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  forgetInMemory();
});

it("closes the editor it saved", async () => {
  const page = mount(editA);
  await page.ok();
  expect(page.now().seat.editorSaving).toBe(true);
  await sent[0]!.land();
  expect(page.now().editor).toBeNull();
  expect(page.now().seat.selectedFeatureId).toBe("a");
});

it("leaves alone an editor opened since", async () => {
  const page = mount(editA);
  await page.ok();
  page.open(null);
  page.open(editB);
  act(() => page.now().seat.setSelectedFeatureId("b"));
  await sent[0]!.land();
  expect(page.now().editor).toBe(editB);
  expect(page.now().seat.selectedFeatureId).toBe("b");
  expect(told).not.toHaveBeenCalled();
});

it("leaves alone the same feature opened again", async () => {
  const page = mount(editA);
  await page.ok();
  page.open(null);
  const again = { ...editA };
  page.open(again);
  await sent[0]!.land();
  expect(page.now().editor).toBe(again);
});

it("says a failure in the editor while that is still open", async () => {
  const page = mount(editA);
  await page.ok();
  vi.mocked(parts.fetchFeatureTree).mockRejectedValue(new Error("offline"));
  await sent[0]!.fail(new Error("The server is away."));
  expect(page.now().editor).toBe(editA);
  expect(page.now().seat.editorError).not.toBeNull();
  expect(page.now().seat.editorSaving).toBe(false);
  expect(told).not.toHaveBeenCalled();
});

it.each([
  ["another editor is open", editB],
  ["none is", null],
])("names the feature that was not saved when %s", async (_, next) => {
  const page = mount(editA);
  await page.ok();
  page.open(null);
  page.open(next);
  vi.mocked(parts.updateFeature).mockRejectedValue(
    new Error("The server is away."),
  );
  await sent[0]!.fail(new Error("The server is away."));
  expect(page.now().editor).toBe(next);
  expect(page.now().seat.editorError).toBeNull();
  expect(told).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/^Saving Extrude1 failed\. .*The server is away\./),
  );
});

it("tells of another window's change without asking for an OK that is gone", async () => {
  const page = mount(editA);
  await page.ok();
  page.open(null);
  page.open(editB);
  vi.mocked(parts.fetchFeatureTree).mockResolvedValue({
    tree_version: 5,
    features: [
      {
        ...feature("a", "Extrude1", "extrude", { distance_mm: 99 }),
        updated_at: "since",
      },
      B,
    ],
  } as never);
  await sent[0]!.fail(new parts.StaleTreeVersionError("stale"));
  expect(page.now().seat.editorError).toBeNull();
  expect(told).toHaveBeenCalledExactlyOnceWith(
    "Saving Extrude1 failed. It was changed after you opened it, so nothing was saved.",
  );
});

it("saves the next editor after the first one's reply, not its rebuild", async () => {
  const page = mount(editA);
  await page.ok();
  page.open(null);
  page.open(editB);
  // Not its save, so not "Saving…".
  expect(page.now().seat.editorSaving).toBe(false);
  await page.ok();
  // One write at a time: the second is planned on what the first one leaves.
  expect(sent.map((one) => one.name)).toEqual(["Extrude1"]);
  expect(page.now().seat.editorSaving).toBe(true);
  await sent[0]!.land();
  expect(page.now().seat.editorSaving).toBe(true);
  expect(sent.map((one) => one.name)).toEqual(["Extrude1", "Fillet1"]);
  await sent[1]!.land();
  expect(page.now().editor).toBeNull();
  expect(page.now().seat.editorSaving).toBe(false);
  await rebuilt();
});

it("names a second new feature apart from one still being listed", async () => {
  const page = mount(newExtrude());
  await page.ok();
  await sent[0]!.land();
  // The list is still being read again: it has no Extrude2 yet.
  page.open(newExtrude());
  await page.ok();
  expect(sent.map((one) => one.name)).toEqual(["Extrude2", "Extrude3"]);
});

it("sends two OKs in one breath once", async () => {
  const page = mount(newExtrude());
  act(() => {
    const { submit } = page.now();
    submit.submitExtrude({ distance_mm: 30 } as never);
    submit.submitExtrude({ distance_mm: 30 } as never);
  });
  await settle();
  await sent[0]!.land();
  expect(sent).toHaveLength(1);
});
