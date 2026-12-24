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

import {
  type AppearanceChange,
  placeAppearances,
  updatePartAppearances,
} from "../../api/appearances";
import { fetchEvaluationRequest } from "../../api/measure";
import { fetchFeatureTree } from "../../api/parts";
import {
  type AppearanceChoice,
  bodyTints,
  sameAppearances,
  withAppearance,
} from "../../features/appearances";
import {
  hiddenFaceColours,
  placedTints,
  sameFaceAppearances,
  togglePicked,
  withFaceAppearance,
} from "../../features/faceAppearances";
import { useBodyTintStore } from "../../viewport/bodyTints";
import type { PartBody } from "./usePartBody";
import type { PartDocument } from "./usePartDocument";

type AppearanceParams = Pick<PartDocument, "partId" | "part" | "queryClient"> &
  Pick<PartBody, "viewMeshGlbId" | "meshGlbId" | "body" | "editor"> & {
    bodyCount: number;
    /** Faces picked before the panel was opened, by number in the mesh. */
    preselected: readonly number[] | null;
    /** Nothing else holds the viewport (no sketch, command or measurement). */
    idle: boolean;
  };

/** What the panel colours: whole bodies, or the picked faces. */
export type AppearanceScope = "bodies" | "faces";

const NO_TINTS: ReadonlyMap<string, string> = new Map();
const NO_FACES: readonly number[] = [];

export function useAppearances({
  partId,
  part,
  queryClient,
  viewMeshGlbId,
  meshGlbId,
  body,
  editor,
  bodyCount,
  preselected,
  idle,
}: AppearanceParams) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<AppearanceScope>("bodies");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
  const before =
    viewMeshGlbId !== meshGlbId && editor?.mode === "edit"
      ? editor.featureId
      : undefined;
  const coloured = appearances.length > 0 || faceAppearances.length > 0;
  const placed = useQuery({
    queryKey: [
      "appearance",
      partId,
      viewMeshGlbId,
      JSON.stringify([appearances, faceAppearances]),
    ],
    queryFn: async () => ({
      mesh: viewMeshGlbId,
      answer: await placeAppearances(
        await fetchEvaluationRequest(partId, before),
        appearances,
        faceAppearances,
      ),
    }),
    enabled:
      viewMeshGlbId !== null &&
      coloured &&
      (faceAppearances.length > 0 || bodyCount > 1),
    staleTime: Infinity,
    retry: false,
    // The colours before a change stay on screen until the new ones are here.
    placeholderData: (last) =>
      last?.mesh === viewMeshGlbId && coloured ? last : undefined,
  });
  // The tree can move between the two requests: an answer for another mesh
  // numbers other faces and is never drawn.
  const answer =
    placed.data?.answer.mesh_glb_id === viewMeshGlbId && coloured
      ? placed.data.answer
      : null;
  const settled = answer !== null && !placed.isPlaceholderData;

  // What to store for each face, while faces are being picked.
  const references = useQuery({
    queryKey: ["appearance-faces", partId, viewMeshGlbId],
    queryFn: async () =>
      placeAppearances(
        await fetchEvaluationRequest(partId, before),
        [],
        [],
        true,
      ),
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
  useEffect(
    () => () => {
      useBodyTintStore.getState().setTints(NO_TINTS);
      useBodyTintStore.getState().setFaces(null);
    },
    [],
  );

  const write = useCallback(
    (change: AppearanceChange) => {
      setBusy(true);
      setError(null);
      void (async () => {
        try {
          const version = (await fetchFeatureTree(partId)).tree_version;
          try {
            await updatePartAppearances(partId, change, version);
          } catch {
            await updatePartAppearances(
              partId,
              change,
              (await fetchFeatureTree(partId)).tree_version,
            );
          }
          await queryClient.invalidateQueries({ queryKey: ["part", partId] });
          await queryClient.invalidateQueries({
            queryKey: ["features", partId],
          });
        } catch (failure) {
          setError(
            failure instanceof Error
              ? failure.message
              : "The appearance could not be applied.",
          );
        } finally {
          setBusy(false);
        }
      })();
    },
    [partId, queryClient],
  );

  const apply = useCallback(
    (bodyIds: readonly string[], choice: AppearanceChoice | null) => {
      const next = withAppearance(appearances, bodyIds, choice);
      if (!sameAppearances(next, appearances)) write({ appearances: next });
    },
    [appearances, write],
  );
  const entries = useMemo(() => answer?.entries ?? [], [answer]);
  // An edit starts from what each stored colour is on now, so it waits for it.
  const facesReady =
    faceReferences !== null && (settled || faceAppearances.length === 0);
  const applyToFaces = useCallback(
    (choice: AppearanceChoice | null) => {
      if (faceReferences === null || !facesReady) return;
      const next = withFaceAppearance(
        faceAppearances,
        entries,
        faceReferences,
        picked,
        choice,
      );
      if (!sameFaceAppearances(next, faceAppearances)) {
        write({ face_appearances: next });
      }
    },
    [faceAppearances, entries, faceReferences, facesReady, picked, write],
  );
  const dropFaceColours = useCallback(
    (indices: readonly number[]) => {
      const gone = new Set(indices);
      write({
        face_appearances: faceAppearances.filter((_, at) => !gone.has(at)),
      });
    },
    [faceAppearances, write],
  );

  const openOn = useCallback(
    (faces: readonly number[] | null) => {
      const some = faces !== null && faces.length > 0;
      setScope(some ? "faces" : "bodies");
      setPicked(some ? faces : NO_FACES);
      setError(null);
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
  useEffect(() => {
    if (!picking || picked.length === 0) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      clearPicked();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [picking, picked, clearPicked]);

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
