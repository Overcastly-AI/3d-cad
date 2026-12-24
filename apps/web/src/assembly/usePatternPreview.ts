/**
 * The pattern dialog's server-solved preview: every change re-evaluates the
 * assembly with the dialog's pattern in it (debounced, nothing stored), so the
 * copies are on screen, and a refusal is in the dialog, before OK.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import {
  evaluateAssembly,
  type EvaluateAssemblyRequest,
} from "../api/assemblies";
import type { ComponentPattern } from "../api/patterns";
import { useSettled } from "../lib/useSettled";
import type { PreviewedPart } from "../viewport/PlacementPreviewLayer";
import type { InstanceGeometry } from "../viewport/useInstanceGeometries";
import {
  patternPreviewRequest,
  patternStateOf,
  PREVIEW_PATTERN_ID,
  previewedCopies,
} from "./patternPreview";

/** How long the form must rest before the preview re-solves. */
const PREVIEW_DEBOUNCE_MS = 180;

const NONE: readonly PreviewedPart[] = [];

export interface PatternPreview {
  copies: readonly PreviewedPart[];
  /** Why the server will not place this pattern, or null. */
  problem: string | null;
  /** It places them, but this is worth a look (no component is in a hole). */
  warning: string | null;
  /** The copies on screen are not yet the form's. */
  pending: boolean;
  /** A stored pattern whose own copies the preview stands in for, or null. */
  replaces: string | null;
}

export function usePatternPreview({
  assemblyId,
  worldKey,
  evaluateRequest,
  byMeshId,
  pattern,
  patternId,
}: {
  assemblyId: string;
  /** Changes with anything the solve reads: the graph and its parts. */
  worldKey: string;
  evaluateRequest: EvaluateAssemblyRequest | null;
  byMeshId: ReadonlyMap<string, InstanceGeometry>;
  /** What the form describes, or null while it is not a pattern yet. */
  pattern: ComponentPattern | null;
  /** The stored pattern being edited, or null for a new one. */
  patternId: string | null;
}): PatternPreview {
  // As text, so a re-render with the same form is the same request.
  const formKey = pattern === null ? null : JSON.stringify(pattern);
  const request = useMemo(
    () =>
      evaluateRequest === null || formKey === null
        ? null
        : {
            key: `${patternId ?? "new"}|${formKey}`,
            body: patternPreviewRequest(
              evaluateRequest,
              JSON.parse(formKey) as ComponentPattern,
              patternId,
            ),
          },
    [evaluateRequest, formKey, patternId],
  );
  const settled = useSettled(request, PREVIEW_DEBOUNCE_MS);
  const live = request !== null && settled?.key === request.key;

  const query = useQuery({
    queryKey: [
      "assembly-pattern-preview",
      assemblyId,
      worldKey,
      settled?.key ?? "",
    ],
    enabled: settled !== null,
    queryFn: () =>
      evaluateAssembly((settled as NonNullable<typeof settled>).body),
    staleTime: Infinity,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const solved = request === null ? undefined : query.data;
  const id = patternId ?? PREVIEW_PATTERN_ID;
  const copies = useMemo(
    () => (solved === undefined ? NONE : previewedCopies(solved, id, byMeshId)),
    [solved, id, byMeshId],
  );
  const settledAnswer = live && !query.isPlaceholderData;
  const state =
    settledAnswer && !query.isError && solved !== undefined
      ? patternStateOf(solved, id)
      : null;
  const problem =
    settledAnswer && query.isError
      ? query.error.message
      : (state?.error_message ?? null);
  return {
    copies,
    problem,
    warning: state?.warning_message ?? null,
    pending: request !== null && (!settledAnswer || query.isPending),
    replaces: solved === undefined ? null : patternId,
  };
}
