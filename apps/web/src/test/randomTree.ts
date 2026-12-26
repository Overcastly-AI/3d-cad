/**
 * Random feature trees for the tests that say something about every tree: some
 * sketches with one user (nested in the browser), some shared, some with none,
 * and built in any order that is legal. Seeded, so a failure repeats.
 */
import type { FeatureResponse } from "../api/parts";

/** A small seeded generator (mulberry32): the next number in [0, 1). */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function made(
  id: string,
  type: "sketch" | "extrude" | "fillet",
  uses: readonly string[],
): FeatureResponse {
  const [profile] = uses;
  const params = {
    sketch: {
      plane: { kind: "datum_plane", plane: "XY" },
      entities: [],
      constraints: [],
    },
    extrude: {
      profile: { kind: "feature", feature_id: profile },
      distance_mm: 10,
      operation: "add",
      direction: "normal",
    },
    fillet: { edges: { kind: "all_edges" }, radius_mm: 1 },
  }[type];
  return {
    id,
    name: id,
    part_id: "p1",
    order_index: 0,
    created_at: "",
    updated_at: "",
    rolled_back: false,
    feature: {
      type,
      version: 1,
      // What the feature is built on besides its profile.
      params: { ...params, refs: uses.map((feature_id) => ({ feature_id })) },
    },
  } as unknown as FeatureResponse;
}

export function randomTree(
  random: () => number,
  size: number,
): FeatureResponse[] {
  const features: FeatureResponse[] = [];
  const sketches: string[] = [];
  const solids: string[] = [];
  const pick = (from: readonly string[]) =>
    from[Math.floor(random() * from.length)];
  for (let i = 0; i < size; i += 1) {
    const roll = random();
    const on = random() < 0.35 ? pick(solids) : undefined;
    const base = on === undefined ? [] : [on];
    const profile = roll < 0.75 ? pick(sketches) : undefined;
    if (roll < 0.4 || (roll < 0.75 && profile === undefined)) {
      const id = `S${i}`;
      features.push(made(id, "sketch", base));
      sketches.push(id);
    } else if (profile !== undefined) {
      const id = `E${i}`;
      features.push(made(id, "extrude", [profile, ...base]));
      solids.push(id);
    } else {
      const id = `F${i}`;
      features.push(made(id, "fillet", base));
      solids.push(id);
    }
  }
  return features;
}
