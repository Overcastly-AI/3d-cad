import { BufferGeometry } from "three";
import { afterEach, describe, expect, it } from "vitest";

import { bodiesOfMesh, bodyKey, usePartViewStore } from "./partView";

const body = (id: string) => ({ key: bodyKey(id), label: id, lumps: 1 });
const store = () => usePartViewStore.getState();

afterEach(() => usePartViewStore.setState({ meshBodies: new Map() }));

describe("the bodies of the mesh on screen", () => {
  it("are the mesh's own, not the finished part's by position", () => {
    usePartViewStore.setState({ bodies: [body("a"), body("c")] });
    store().setMeshBodies("earlier", [body("a"), body("b")]);
    expect(bodiesOfMesh(store(), "earlier").map((b) => b.key)).toEqual([
      bodyKey("a"),
      bodyKey("b"),
    ]);
    expect(bodiesOfMesh(store(), "unknown")).toBe(store().bodies);
  });

  it("are kept for the mesh on screen while others come and go", () => {
    store().setMeshBodies("drawn", [body("a")]);
    store().setPickGeometry(new BufferGeometry(), "drawn");
    for (let i = 0; i < 20; i += 1) store().setMeshBodies(`m${i}`, [body("x")]);
    expect(store().meshBodies.size).toBeLessThanOrEqual(8);
    expect(bodiesOfMesh(store(), "drawn")).toEqual([body("a")]);
    store().releasePickSubject();
    expect(store().pickMeshId).toBeNull();
  });
});
