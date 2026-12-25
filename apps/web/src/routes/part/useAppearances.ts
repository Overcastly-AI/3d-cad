/**
 * The part's APPEARANCES (APPEARANCE, APPEARANCE-PER-FACE): the Appearance
 * panel's state, what it colours (the part, a body, or picked faces), the
 * wholesale write under the tree-version guard (retried once on a stale
 * version, as body renames are), and the tints the viewport paints.
 *
 * Which faces the stored colours are on is geometry's answer, asked for only
 * when it can differ from "each body in its colour": a part with coloured
 * faces, or with several bodies.
 */
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import { placeAppearances } from "../../api/appearances";
import type { BodyLumpInfo } from "../../api/materials";
import { fetchEvaluationRequest } from "../../api/measure";
import type { FeatureTreeResponse } from "../../api/parts";
import {
  type AppearanceChoice,
  bodyTints,
  sameAppearances,
  withAppearance,
} from "../../features/appearances";
import {
  hiddenFaceColours,
  placedTints,
  togglePicked,
} from "../../features/faceAppearances";
import { useGlobalKeys } from "../../lib/modalGate";
import { useBodyTintStore } from "../../viewport/bodyTints";
import { useDisplayStyle } from "../../viewport/looks/displayStyle";
import { bodyLooks, placedLooks } from "../../viewport/looks/faceLooks";
import {
  NO_PART_LOOKS,
  usePartLookStore,
} from "../../viewport/looks/lookStore";
import {
  type AppearancePlan,
  dropFaceColoursPlan,
  faceColourPlan,
  saveAppearances,
} from "./saveAppearances";
import type { PartBody } from "./usePartBody";
import type { PartDocument } from "./usePartDocument";

type AppearanceParams = Pick<PartDocument, "partId" | "part" | "queryClient"> &
  Pick<PartBody, "viewMeshGlbId" | "drawnBeforeId" | "body"> & {
    /** The tree's rows: faces are named from them, not from the mesh alone. */
    features: FeatureTreeResponse["features"] | undefined;
    bodyCount: number;
    /** The evaluated bodies, with what each is made of. */
    evaluatedBodies: readonly BodyLumpInfo[] | undefined;
    /** Faces picked before the panel was opened, by number in the mesh. */
    preselected: readonly number[] | null;
    /** Nothing else holds the viewport (no sketch, command or measurement). */
    idle: boolean;
  };

/** What the panel colours: whole bodies, or the picked faces. */
export type AppearanceScope = "bodies" | "faces";

const NO_TINTS: ReadonlyMap<string, string> = new Map();
const NO_FACES: readonly number[] = [];
const NO_BODIES: readonly BodyLumpInfo[] = [];

const revisions = new WeakMap<object, number>();
let lastRevision = 0;
/** A number for these rows. The query cache hands back the same array while the
 * rows are the same, so a colour edit asks nothing again and a tree edit that
 * makes the same mesh does. */
function revisionOf(rows: object | undefined): number {
  if (rows === undefined) return 0;
  const known = revisions.get(rows);
  if (known !== undefined) return known;
  lastRevision += 1;
  revisions.set(rows, lastRevision);
  return lastRevision;
}

export function useAppearances({
  partId,
  part,
  queryClient,
  viewMeshGlbId,
  drawnBeforeId,
  body,
  features,
  bodyCount,
  evaluatedBodies,
  preselected,
  idle,
}: AppearanceParams) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<AppearanceScope>("bodies");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Face numbers mean nothing on another mesh, so a pick is kept with its own.
  const [picks, setPicks] = useState<{
    mesh: string | null;
    faces: readonly number[];
  }>({ mesh: null, faces: NO_FACES });
  const picked = picks.mesh === viewMeshGlbId ? picks.faces : NO_FACES;
  const setPicked = useCallback(
    (faces: readonly number[]) => setPicks({ mesh: viewMeshGlbId, faces }),
    [viewMeshGlbId],
  );

  const appearances = useMemo(
    () => part.data?.appearances ?? [],
    [part.data?.appearances],
  );
  const faceAppearances = useMemo(
    () => part.data?.face_appearances ?? [],
    [part.data?.face_appearances],
  );

  // While an edit shows its input body, the colours are placed on that body.
  const before = drawnBeforeId ?? undefined;
  const revision = revisionOf(features);
  const coloured = appearances.length > 0 || faceAppearances.length > 0;
  // The realistic display style also draws what the bodies are made of, and in a
  // part of several bodies only geometry knows for certain which face is whose.
  const realistic = useDisplayStyle() === "realistic";
  const made = useMemo(
    () =>
      realistic
        ? (evaluatedBodies ?? NO_BODIES).map(
            (one) => `${one.base_feature_id} ${one.material ?? ""}`,
          )
        : null,
    [realistic, evaluatedBodies],
  );
  const mixed = made !== null && bodyCount > 1;
  const placed = useQuery({
    queryKey: [
      "appearance",
      partId,
      viewMeshGlbId,
      revision,
      JSON.stringify([appearances, faceAppearances, made]),
    ],
    queryFn: async () => ({
      mesh: viewMeshGlbId,
      answer: await placeAppearances(
        await fetchEvaluationRequest(partId, before),
        appearances,
        faceAppearances,
        { bodies: realistic },
      ),
      appearances,
      faceAppearances,
    }),
    enabled:
      viewMeshGlbId !== null &&
      (mixed || (coloured && (faceAppearances.length > 0 || bodyCount > 1))),
    staleTime: Infinity,
    retry: false,
    // The colours before a change stay on screen until the new ones are here.
    placeholderData: (last) =>
      last?.mesh === viewMeshGlbId && (coloured || mixed) ? last : undefined,
  });
  // The tree can move between the two requests: an answer for another mesh
  // numbers other faces and is never drawn.
  const answer =
    placed.data?.answer.mesh_glb_id === viewMeshGlbId && (coloured || mixed)
      ? placed.data.answer
      : null;
  const settled = answer !== null && !placed.isPlaceholderData;

  // What to store for each face, while faces are being picked.
  const references = useQuery({
    queryKey: ["appearance-faces", partId, viewMeshGlbId, revision],
    queryFn: async () =>
      placeAppearances(await fetchEvaluationRequest(partId, before), [], [], {
        references: true,
      }),
    enabled: open && scope === "faces" && viewMeshGlbId !== null,
    staleTime: Infinity,
    retry: false,
  });
  const faceReferences =
    references.data?.mesh_glb_id === viewMeshGlbId
      ? (references.data.faces ?? null)
      : null;

  // The viewport paints what the part says; leaving the part clears it.
  useEffect(() => {
    useBodyTintStore.getState().setTints(bodyTints(appearances));
  }, [appearances]);
  const glb = body.data;
  useEffect(() => {
    useBodyTintStore
      .getState()
      .setFaces(
        answer === null || glb === undefined
          ? null
          : { glb, tints: placedTints(answer) },
      );
  }, [answer, glb]);
  useEffect(() => {
    usePartLookStore.setState({
      bodies: bodyLooks(evaluatedBodies ?? NO_BODIES, appearances),
    });
  }, [evaluatedBodies, appearances]);
  const placedData = answer === null ? undefined : placed.data;
  useEffect(() => {
    usePartLookStore.setState({
      placed:
        placedData === undefined ||
        glb === undefined ||
        (placedData.answer.bodies ?? []).length === 0
          ? null
          : {
              glb,
              looks: placedLooks(
                placedData.answer,
                placedData.appearances,
                placedData.faceAppearances,
              ),
            },
    });
  }, [placedData, glb]);
  useEffect(
    () => () => {
      usePartLookStore.setState(NO_PART_LOOKS);
      useBodyTintStore.getState().setTints(NO_TINTS);
      useBodyTintStore.getState().setFaces(null);
    },
    [],
  );

  const write = useCallback(
    (plan: AppearancePlan) => {
      setBusy(true);
      setError(null);
      setNotice(null);
      void (async () => {
        try {
          setNotice(await saveAppearances(partId, plan));
        } catch (failure) {
          setError(
            failure instanceof Error
              ? failure.message
              : "The appearance could not be applied.",
          );
        } finally {
          // Also when refused: the window then shows the part as it is now.
          await queryClient.invalidateQueries({ queryKey: ["part", partId] });
          await queryClient.invalidateQueries({
            queryKey: ["features", partId],
          });
          setBusy(false);
        }
      })();
    },
    [partId, queryClient],
  );

  const apply = useCallback(
    (bodyIds: readonly string[], choice: AppearanceChoice | null) =>
      write((now) => {
        const stored = now.appearances ?? [];
        const next = withAppearance(stored, bodyIds, choice);
        return sameAppearances(next, stored)
          ? null
          : { change: { appearances: next } };
      }),
    [write],
  );
  const entries = useMemo(() => answer?.entries ?? [], [answer]);
  // An edit starts from what each stored colour is on now, so it waits for it.
  const facesReady =
    faceReferences !== null && (settled || faceAppearances.length === 0);
  const treeVersion = part.data?.tree_version;
  const applyToFaces = useCallback(
    (choice: AppearanceChoice | null) => {
      if (faceReferences === null || !facesReady) return;
      write(
        faceColourPlan(
          {
            partId,
            meshGlbId: viewMeshGlbId,
            treeVersion,
            before,
            picked,
            references: faceReferences,
            stored: faceAppearances,
            entries,
          },
          choice,
        ),
      );
    },
    [
      partId,
      viewMeshGlbId,
      treeVersion,
      before,
      faceAppearances,
      entries,
      faceReferences,
      facesReady,
      picked,
      write,
    ],
  );
  const dropFaceColours = useCallback(
    (indices: readonly number[]) =>
      write(
        dropFaceColoursPlan(
          indices.flatMap((index) => faceAppearances[index] ?? []),
        ),
      ),
    [faceAppearances, write],
  );

  const openOn = useCallback(
    (faces: readonly number[] | null) => {
      const some = faces !== null && faces.length > 0;
      setScope(some ? "faces" : "bodies");
      setPicked(some ? faces : NO_FACES);
      setError(null);
      setNotice(null);
      setOpen(true);
    },
    [setPicked],
  );
  const toggle = useCallback(() => {
    if (open) setOpen(false);
    else openOn(preselected);
  }, [open, openOn, preselected]);

  const picking = open && scope === "faces" && idle;
  const toggleFace = useCallback(
    (face: number) => setPicked(togglePicked(picked, face)),
    [picked, setPicked],
  );
  const clearPicked = useCallback(() => setPicked(NO_FACES), [setPicked]);
  // Escape lets go of the picked faces, as it does of any selection.
  useGlobalKeys(
    "appearance-faces",
    picking && picked.length > 0
      ? (event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          clearPicked();
        }
      : null,
  );

  const hidden = useMemo(
    () => (settled ? hiddenFaceColours(entries) : []),
    [settled, entries],
  );
  return {
    open,
    toggle,
    /** Open on one face (its right-click menu). */
    openOnFace: useCallback((face: number) => openOn([face]), [openOn]),
    close: () => setOpen(false),
    appearances,
    busy,
    error,
    apply,
    /** Faces take the clicks in the viewport. */
    picking,
    faces: {
      scope,
      setScope,
      stored: faceAppearances,
      entries,
      picked,
      toggle: toggleFace,
      clearPicked,
      ready: facesReady,
      apply: applyToFaces,
      hidden,
      drop: dropFaceColours,
      notice,
      failure:
        faceAppearances.length > 0 && placed.isError
          ? "The face colours could not be placed on this part, so they are not shown."
          : references.isError && scope === "faces"
            ? references.error.message
            : null,
    },
  };
}

export type Appearances = ReturnType<typeof useAppearances>;
export type FaceAppearances = Appearances["faces"];
