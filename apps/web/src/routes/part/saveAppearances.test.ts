/** Two windows on one part keep each other's colours. */
import { afterEach, describe, expect, it, vi } from "vitest";

import { placeAppearances, updatePartAppearances } from "../../api/appearances";
import { fetchEvaluationRequest } from "../../api/measure";
import {
  type FaceAppearance,
  fetchPart,
  type PartResponse,
} from "../../api/parts";
import { customChoice } from "../../features/appearances";
import {
  bodyColourPlan,
  dropFaceColoursPlan,
  faceColourPlan,
  type PickedFaces,
  saveAppearances,
} from "./saveAppearances";
import { EditRefusedError } from "./savePart";

vi.mock("../../api/appearances");
vi.mock("../../api/measure");
vi.mock("../../api/parts");

const RED = customChoice("#c0392b")!;
const BLUE = customChoice("#1f6feb")!;
const reference = (name: string, body = "body") => ({
  base_feature_id: body,
  topo_name: name,
});
const REFS = [reference("f:start"), reference("f:end"), null];
const entry = (name: string, look = RED): FaceAppearance => ({
  ...reference(name),
  ...look,
});
/** The part on the server, which another window can change at any time. */
let server: Pick<PartResponse, "tree_version" | "face_appearances">;

function serve(version: number, faces: FaceAppearance[], mesh = "mesh") {
  server = { tree_version: version, face_appearances: faces };
  vi.mocked(fetchPart).mockImplementation(async () => server as PartResponse);
  vi.mocked(updatePartAppearances).mockImplementation(
    async (_id, change, expected) => {
      if (expected !== server.tree_version) throw new Error("stale");
      server = {
        tree_version: expected + 1,
        face_appearances: change.face_appearances ?? [],
      };
      return server as PartResponse;
    },
  );
  vi.mocked(placeAppearances).mockImplementation(
    async (_tree, _bodies, stored) => ({
      mesh_glb_id: mesh,
      palette: [],
      face_colors: [],
      entries: stored.map((one) => ({
        state: "shown" as const,
        faces: [REFS.findIndex((ref) => ref?.topo_name === one.topo_name)],
      })),
      faces: REFS,
    }),
  );
}

/** What a window that read version 1, with no colours, has picked. */
const picks = (...picked: number[]): PickedFaces => ({
  partId: "part",
  meshGlbId: "mesh",
  treeVersion: 1,
  before: undefined,
  picked,
  references: REFS,
  stored: [],
  entries: [],
});

afterEach(() => vi.resetAllMocks());

describe("a face colour written from a window that is behind", () => {
  it("keeps the colours another window has stored since", async () => {
    serve(2, [entry("f:end", BLUE)]);
    await saveAppearances("part", faceColourPlan(picks(0), RED));
    expect(server.face_appearances).toEqual([
      entry("f:end", BLUE),
      entry("f:start", RED),
    ]);
  });

  it("keeps them also when they arrive during the write", async () => {
    serve(1, []);
    vi.mocked(updatePartAppearances).mockImplementationOnce(async () => {
      server = { tree_version: 2, face_appearances: [entry("f:end", BLUE)] };
      throw new Error("stale");
    });
    await saveAppearances("part", faceColourPlan(picks(0), RED));
    expect(server.face_appearances).toHaveLength(2);
  });

  it("is refused in plain words when the shape is another", async () => {
    serve(2, [entry("f:end", BLUE)], "other mesh");
    await expect(
      saveAppearances("part", faceColourPlan(picks(0), RED)),
    ).rejects.toThrow(/changed in another window/);
    expect(updatePartAppearances).not.toHaveBeenCalled();
    expect(server.face_appearances).toEqual([entry("f:end", BLUE)]);
  });
});

it("replaces no colour the window had not shown", async () => {
  serve(2, [entry("f:end", BLUE)]);
  await expect(
    saveAppearances("part", faceColourPlan(picks(1), RED)),
  ).rejects.toThrow("changed in another window");
  expect(server.face_appearances).toEqual([entry("f:end", BLUE)]);
  // Another face's newer colour is not replaced, so nothing is asked.
  expect(await saveAppearances("part", faceColourPlan(picks(0), RED))).toBe(
    true,
  );
  // The look it already has: nothing is stored, and the caller can tell.
  expect(await saveAppearances("part", faceColourPlan(picks(0), RED))).toBe(
    false,
  );
});

it("does not drop a colour given since", async () => {
  serve(2, [entry("f:end", BLUE)]);
  await expect(
    saveAppearances("part", dropFaceColoursPlan([entry("f:end")])),
  ).rejects.toThrow("changed in another window");
  expect(server.face_appearances).toEqual([entry("f:end", BLUE)]);
});

const look = (body: string, choice = RED) => ({
  base_feature_id: body,
  ...choice,
});

it("replaces no body's colour unseen, and keeps the others", async () => {
  serve(2, []);
  Object.assign(server, { appearances: [look("a", BLUE)] });
  await expect(
    saveAppearances("part", bodyColourPlan(["a"], RED), {
      tree_version: 1,
    } as PartResponse),
  ).rejects.toThrow("changed in another window");
  expect(updatePartAppearances).not.toHaveBeenCalled();
  await saveAppearances("part", bodyColourPlan(["b"], RED));
  expect(vi.mocked(updatePartAppearances).mock.calls[0]?.[1]).toEqual({
    appearances: [look("a", BLUE), look("b")],
  });
});

it("asks when a colour with no answer may have been undone since", async () => {
  serve(1, []);
  vi.mocked(updatePartAppearances).mockImplementationOnce(async () => {
    // Stored as version 2, and undone in another window as 3.
    server = { tree_version: 3, face_appearances: [] };
    throw new TypeError("Failed to fetch");
  });
  await expect(
    saveAppearances("part", faceColourPlan(picks(0), RED)),
  ).rejects.toThrow("changed in another window");
  expect(updatePartAppearances).toHaveBeenCalledTimes(1);
});

it("asks for no placing when the window is up to date", async () => {
  serve(1, []);
  await saveAppearances("part", faceColourPlan(picks(1), RED));
  expect(server.face_appearances).toEqual([entry("f:end")]);
  expect(fetchEvaluationRequest).not.toHaveBeenCalled();
});

it("refuses a face that nothing tells from another", async () => {
  serve(1, []);
  await expect(
    saveAppearances("part", faceColourPlan(picks(2), RED)),
  ).rejects.toBeInstanceOf(EditRefusedError);
  expect(updatePartAppearances).not.toHaveBeenCalled();
});

it("drops the named colours and no other window's", async () => {
  serve(5, [entry("f:end", BLUE), entry("f:start")]);
  await saveAppearances("part", dropFaceColoursPlan([entry("f:start")]));
  expect(server.face_appearances).toEqual([entry("f:end", BLUE)]);
  await saveAppearances("part", dropFaceColoursPlan([entry("f:start")]));
  expect(updatePartAppearances).toHaveBeenCalledTimes(1);
  // The other body's face of the same name keeps its colour.
  const other = { ...reference("f:end", "other"), ...RED };
  serve(6, [entry("f:end"), other]);
  await saveAppearances("part", dropFaceColoursPlan([entry("f:end")]));
  expect(server.face_appearances).toEqual([other]);
});
