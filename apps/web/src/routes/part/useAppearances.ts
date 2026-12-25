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
import { useCallback, useMemo, useState } from "react";

import { placeAppearances } from "../../api/appearances";
import type { BodyLumpInfo } from "../../api/materials";
import { fetchEvaluationRequest } from "../../api/measure";
import type { FeatureTreeResponse } from "../../api/parts";
import {
  type AppearanceChoice,
  type GrainTurn,
  sameAppearances,
  withAppearance,
} from "../../features/appearances";
import {
  hiddenFaceColours,
  togglePicked,
} from "../../features/faceAppearances";
import { type LookPreview, useLookPreview } from "../../features/lookPreview";
import type { PickKind, PickTargets } from "../../features/materialPick";
import { useDisplayStyle } from "../../viewport/looks/displayStyle";
import { notSaved } from "../../lib/notSaved";
import {
  type AppearancePlan,
  AppearanceRefusedError,
  dropFaceColoursPlan,
  faceColourPlan,
  saveAppearances,
} from "./saveAppearances";
import type { PartBody } from "./usePartBody";
import type { PartDocument } from "./usePartDocument";
import { usePublishedLooks } from "./usePublishedLooks";

type AppearanceParams = Pick<PartDocument, "partId" | "part" | "queryClient"> &
  Pick<PartBody, "viewMeshGlbId" | "drawnBeforeId" | "body"> & {
    /** The tree's rows: faces are named from them, not from the mesh alone. */
    features: FeatureTreeResponse["features"] | undefined;
    bodyCount: number;
    /** The evaluated bodies, with what each is made of. */
    evaluatedBodies: readonly BodyLumpInfo[] | undefined;
    /** The last evaluation failed, so there is no newer one to wait for. */
    evaluationFailed: boolean;
    /** The version of the tree on screen; every stored change moves it. */
    treeVersion: number | undefined;
    /** Faces picked before the panel was opened, by number in the mesh. */
    preselected: readonly number[] | null;
    /** Nothing else holds the viewport (no sketch, command or measurement). */
    idle: boolean;
  };

/** What the panel colours: whole bodies, or the picked faces. */
export type AppearanceScope = "bodies" | "faces";

const NO_FACES: readonly number[] = [];
const NO_TARGETS: PickTargets = [];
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
  evaluatedBodies: evaluated,
  evaluationFailed,
  treeVersion: shownVersion,
  preselected,
  idle,
}: AppearanceParams) {
  // A stored change asks for a new evaluation; until it is here the bodies are
  // made of what they were, not of nothing.
  const [evaluatedBodies, setEvaluatedBodies] = useState(evaluated);
  if (evaluated !== undefined && evaluated !== evaluatedBodies) {
    setEvaluatedBodies(evaluated);
  }
  const [open, setOpen] = useState(false);
  /** What the picker is changing: what bodies are made of, or only their look. */
  const [kind, setKind] = useState<PickKind>("appearance");
  const [targets, setTargets] = useState<PickTargets>(null);
  /** The face the picker was opened on, until it is known whose it is. */
  const [under, setUnder] = useState<{
    mesh: string | null;
    face: number;
  } | null>(null);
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
  const placing =
    viewMeshGlbId !== null &&
    (mixed || (coloured && (faceAppearances.length > 0 || bodyCount > 1)));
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
    enabled: placing,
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

  // What to store for each face, and whose it is: a look tried on some of the
  // part has to know which faces to go on.
  const references = useQuery({
    queryKey: ["appearance-faces", partId, viewMeshGlbId, revision],
    queryFn: async () =>
      placeAppearances(await fetchEvaluationRequest(partId, before), [], [], {
        references: true,
        bodies: true,
      }),
    enabled: open && viewMeshGlbId !== null,
    staleTime: Infinity,
    retry: false,
  });
  const faceReferences =
    references.data?.mesh_glb_id === viewMeshGlbId
      ? (references.data.faces ?? null)
      : null;

  const whose =
    references.data?.mesh_glb_id === viewMeshGlbId ? references.data : null;
  if (under !== null && under.mesh === viewMeshGlbId) {
    // The first answer that says whose each face is; both number this mesh.
    const known = [answer, whose].find((one) => one?.face_bodies?.length);
    const at = known?.face_bodies?.[under.face];
    const id = at == null ? undefined : known?.bodies?.[at]?.base_feature_id;
    if (id !== undefined) {
      setTargets([id]);
      setUnder(null);
    }
  }

  usePublishedLooks({
    glb: body.data,
    appearances,
    evaluatedBodies: evaluatedBodies ?? NO_BODIES,
    placed: answer === null ? null : (placed.data ?? null),
    whose,
    treeVersion: shownVersion,
    caughtUp:
      (evaluated !== undefined || evaluationFailed) &&
      (!placing || settled || placed.isError),
  });

  /** Resolves to whether anything was stored. */
  const write = useCallback(
    async (plan: AppearancePlan): Promise<boolean> => {
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        const saved = await saveAppearances(partId, plan);
        setNotice(saved?.notice ?? null);
        return saved !== null;
      } catch (failure) {
        setError(
          failure instanceof AppearanceRefusedError
            ? failure.message
            : notSaved("The appearance", failure),
        );
        return false;
      } finally {
        // Also when refused: the window then shows the part as it is now.
        await queryClient.invalidateQueries({ queryKey: ["part", partId] });
        await queryClient.invalidateQueries({
          queryKey: ["features", partId],
        });
        setBusy(false);
      }
    },
    [partId, queryClient],
  );

  const apply = useCallback(
    (bodyIds: readonly string[], choice: AppearanceChoice | GrainTurn | null) =>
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
    async (choice: AppearanceChoice | null) => {
      if (faceReferences === null || !facesReady) return false;
      return write(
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
    (
      next: PickKind,
      on: {
        bodies?: PickTargets;
        faces?: readonly number[] | null;
        /** The body this face is on. */
        under?: number | null;
      } = {},
    ) => {
      const faces = on.faces ?? NO_FACES;
      setKind(next);
      // Never the whole part in place of a body that is not known yet.
      setTargets(on.under == null ? (on.bodies ?? null) : NO_TARGETS);
      setUnder(
        on.under == null ? null : { mesh: viewMeshGlbId, face: on.under },
      );
      setScope(faces.length > 0 ? "faces" : "bodies");
      setPicked(faces);
      setError(null);
      setNotice(null);
      setOpen(true);
    },
    [setPicked, viewMeshGlbId],
  );
  const close = useCallback(() => {
    useLookPreview.getState().putBack();
    setOpen(false);
  }, []);
  const toggle = useCallback(() => {
    if (open) close();
    else openOn("appearance", { faces: preselected });
  }, [open, close, openOn, preselected]);

  const picking = open && scope === "faces" && idle;
  const toggleFace = useCallback(
    (face: number) => setPicked(togglePicked(picked, face)),
    [picked, setPicked],
  );
  const clearPicked = useCallback(() => setPicked(NO_FACES), [setPicked]);
  const tryOn = useCallback(
    (preview: LookPreview) =>
      useLookPreview.getState().tryOn(preview, shownVersion),
    [shownVersion],
  );
  const hold = useCallback(
    (preview: LookPreview, save: Promise<boolean>) =>
      useLookPreview.getState().apply(preview, shownVersion, save),
    [shownVersion],
  );

  const hidden = useMemo(
    () => (settled ? hiddenFaceColours(entries) : []),
    [settled, entries],
  );
  return {
    open,
    toggle,
    /** Open on some bodies (null: the whole part) or faces. */
    openOn,
    close,
    kind,
    setKind,
    targets,
    setTargets: useCallback((next: PickTargets) => {
      setUnder(null);
      setTargets(next);
    }, []),
    /** Whose face the picker was opened on is still being asked. */
    finding:
      under !== null && under.mesh === viewMeshGlbId && references.isFetching,
    /** Show a look on the model without storing it. */
    tryOn,
    /** Keep an applied look on screen until the saved part is drawn. */
    hold,
    mesh: viewMeshGlbId,
    appearances,
    busy,
    error,
    clearError: useCallback(() => setError(null), []),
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
          ? "The face colors could not be placed on this part, so they are not shown."
          : references.isError && scope === "faces"
            ? references.error.message
            : null,
    },
  };
}

export type Appearances = ReturnType<typeof useAppearances>;
export type FaceAppearances = Appearances["faces"];
