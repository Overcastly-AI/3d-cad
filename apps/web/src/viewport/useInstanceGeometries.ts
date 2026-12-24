/**
 * Parse each UNIQUE part GLB once into a shared `BufferGeometry` (+ its B-rep
 * edge overlay), keyed by content-addressed mesh id. This is the render half
 * of the dedup contract (design §4): two instances of the same part share ONE
 * mesh id, so they parse once and the geometry is drawn N times at N solved
 * poses — never re-parsed, never re-uploaded. GLTF parsing is headless
 * (`parseAsync`), so it runs outside the Canvas.
 *
 * Geometries + edges are disposed when the mesh set changes or the hook
 * unmounts (GPU hygiene, CLAUDE.md viewport discipline).
 */
import { useEffect, useState } from "react";
import { type BufferGeometry, EdgesGeometry } from "three";
import type { LineSegmentsGeometry } from "three-stdlib";

import { inkSegments } from "./EdgeInk";
import { faceBoundaryEdges, loadGlbGeometry } from "./glbGeometry";

export interface InstanceGeometry {
  surface: BufferGeometry;
  /** Every B-rep face boundary, as in the part workspace, ready to ink. */
  edges: LineSegmentsGeometry;
  /** The same edges as plain line segments, for a component drawn small. */
  hairlines: BufferGeometry;
}

export interface InstanceGeometries {
  /** Parsed geometry by content-addressed mesh id (shared across instances). */
  byMeshId: ReadonlyMap<string, InstanceGeometry>;
  /** A parse failure message (first offending mesh), or null. */
  error: string | null;
}

/**
 * Parse `meshes` (mesh id → GLB bytes) into shared geometries. Pass a stable
 * Map identity (memoize on the fetch result) so parsing only re-runs when the
 * fetched byte set actually changes.
 */
export function useInstanceGeometries(
  meshes: ReadonlyMap<string, ArrayBuffer>,
): InstanceGeometries {
  const [state, setState] = useState<InstanceGeometries>({
    byMeshId: new Map(),
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    const built = new Map<string, InstanceGeometry>();
    let error: string | null = null;

    void (async () => {
      for (const [meshId, bytes] of meshes) {
        await loadGlbGeometry(bytes, {
          isCancelled: () => cancelled,
          onGeometry: (geometry) => {
            const lines =
              faceBoundaryEdges(geometry) ?? new EdgesGeometry(geometry, 25);
            built.set(meshId, {
              surface: geometry,
              edges: inkSegments(lines),
              hairlines: lines,
            });
          },
          onError: (cause) => {
            error = error ?? cause.message;
          },
        });
      }
      if (cancelled) {
        for (const g of built.values()) {
          g.surface.dispose();
          g.edges.dispose();
          g.hairlines.dispose();
        }
        return;
      }
      setState({ byMeshId: built, error });
    })();

    return () => {
      cancelled = true;
      for (const g of built.values()) {
        g.surface.dispose();
        g.edges.dispose();
        g.hairlines.dispose();
      }
    };
  }, [meshes]);

  return state;
}
