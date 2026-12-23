/**
 * The picked edges as the Fillet and Chamfer dialogs name them, in pick order,
 * each with its overlay index (to light it), its corner and tangent count, and
 * whether the shaded preview says it fails.
 */
import type { LengthUnit } from "@loft/design";
import { useMemo, useRef } from "react";

import type { EdgeSignature } from "../api/parts";
import {
  failedPicks,
  useBlendPreviewStore,
} from "../features/blendPreviewStore";
import { edgeSignatureKey } from "../features/edge";
import {
  edgeNumberName,
  type PickFacts,
  pickedEdgeName,
  pickFacts,
} from "../features/edgeNames";
import { useEdgePickStore } from "../features/edgePickStore";
import { useEdgePreviewStore } from "../features/edgePreviewStore";

export interface PickedEdgeRow {
  key: string;
  signature: EdgeSignature;
  /** `overlay.edges` index, or undefined while the overlay is not here. */
  index: number | undefined;
  /** "Edge 37". */
  short: string;
  /** "Edge 37 · 76 mm · concave". */
  name: string;
  facts: PickFacts | undefined;
  failed: boolean;
}

export function usePickedEdges(unit: LengthUnit): PickedEdgeRow[] {
  const picked = useEdgePickStore((s) => s.picked);
  const overlay = useEdgePickStore((s) => s.overlay);
  const result = useEdgePreviewStore((s) => s.result);
  const request = useEdgePreviewStore((s) => s.request);
  const failure = useBlendPreviewStore((s) => s.failure);

  const indexOf = useMemo(
    () =>
      new Map(
        (overlay?.edges ?? []).map((edge, i) => [
          edgeSignatureKey(edge.signature),
          i,
        ]),
      ),
    [overlay],
  );
  // The next pick's answer is a moment away: a row keeps what was last known
  // about its edge meanwhile, so the list does not blink on every click.
  const known = useRef(new Map<string, PickFacts>());
  return useMemo(() => {
    // Positions in the answer are positions in ITS request's refs, which is a
    // render behind the picks right after a click.
    const asked =
      request?.edges.kind === "edges"
        ? request.edges.refs.map((ref) =>
            edgeSignatureKey(ref.selector.signature),
          )
        : [];
    if (result !== null) {
      known.current = new Map(
        [...pickFacts(result.edges)].flatMap(([pick, facts]) => {
          const key = asked[pick];
          return key === undefined ? [] : [[key, facts] as const];
        }),
      );
    }
    const failed = new Set(
      failedPicks(failure, result?.edges ?? []).map((pick) => asked[pick]),
    );
    return picked.map((signature) => {
      const key = edgeSignatureKey(signature);
      const index = indexOf.get(key);
      const facts = known.current.get(key);
      return {
        key,
        signature,
        index,
        short: edgeNumberName(index),
        name: pickedEdgeName(signature, index, facts?.corner, unit),
        facts,
        failed: failed.has(key),
      };
    });
  }, [picked, indexOf, result, request, failure, unit]);
}
