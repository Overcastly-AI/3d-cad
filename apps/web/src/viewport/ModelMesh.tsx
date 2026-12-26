import { viewport } from "@loft/design/tokens";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import {
  Box3,
  BufferGeometry,
  LineBasicMaterial,
  MeshMatcapMaterial,
  Vector3,
} from "three";

import { meshIdOf } from "../api/mesh";
import { useThree, type ThreeEvent } from "@react-three/fiber";

import { bodyFaceSets, faceLumps } from "./bodyPartition";
import {
  faceBoundaryEdges,
  faceCount,
  faceOrdinalOfTriangle,
  faceStarts,
  loadGlbGeometry,
  setFaceMaterials,
} from "./glbGeometry";
import { EDGE_CLEARANCE } from "./edgeClearance";
import { EdgeInk } from "./EdgeInk";
import { FaceTrace } from "./faceTrace";
import {
  bodiesOfMesh,
  bodyView,
  litFeatureFaces,
  usePartViewStore,
} from "./partView";
import { drawnSurfaceRaycast, hiddenTriangleTest } from "./pickRaycast";
import { studioMatcap } from "./studioMatcap";
import { useBodyTintStore } from "./bodyTints";
import { faceColourAttribute } from "./faceColours";
import { useBodyLooks } from "./looks/useBodyLooks";
import { SectionCap } from "./SectionCap";
import { useSectionClip, useSectionStore } from "./sectionView";

/** Marks a `color` attribute this component wrote (APPEARANCE), so it only
 * ever removes its own. */
const TINTED = "loftAppearanceTints";
/** Where a parsed mesh keeps the `faceTints` that came with it. */
const OWN_TINTS = "loftFaceTints";
/** Where a parsed mesh keeps the bytes it was parsed from. */
const SOURCE = "loftSourceGlb";

/**
 * How the body reads: neutral, pointer-hovered, whole-body selected, or
 * feature-localized (only the selected feature's faces lit; matcap preserved
 * on the rest — FINDINGS #9).
 */
export type BodyHighlight = "none" | "hover" | "selected" | "feature";

export interface ModelMeshProps {
  glb: ArrayBuffer;
  /** Called with the mm-scaled geometry whenever a new mesh is ready. */
  onGeometry?: (geometry: BufferGeometry) => void;
  /**
   * Called when the GLB cannot be parsed. The stale mesh is cleared first —
   * a wrong model on screen next to fresh inspector numbers is worse than an
   * empty viewport.
   */
  onError?: (error: Error) => void;
  /**
   * The body responds to the pointer (hover glow) when true — off while a pick
   * tool owns the viewport (measure / edge / face pick), so the two highlight
   * languages never fight (Makeover Batch 3, item 11).
   */
  interactive?: boolean;
  /**
   * The body's feature is selected in the tree — the body warms even when not
   * interactive (the tree→geometry link). Wins over hover.
   */
  selected?: boolean;
  /**
   * `body.faces()` ordinals owned by the selected feature (== `OverlayFace.index`
   * == the merged geometry's face partition). When these are a PROPER subset of the
   * body's faces, the selection localizes to just them — brass face tint + brass
   * boundary edges — and the studio matcap is preserved on every other face
   * (FINDINGS #9). Covering every face (or `null`, e.g. an overlay not yet
   * loaded / a body-less feature) falls back to the whole-body select state.
   */
  selectedFaceIndices?: readonly number[] | null;
  /**
   * The body selected in the browser, by key: every face of it lights, when
   * the mesh can be split into bodies, and `selectedFaceIndices` otherwise.
   */
  selectedBody?: string | null;
  /** Report the current highlight so the viewport can stamp a QA hook. */
  onHighlightChange?: (highlight: BodyHighlight) => void;
  /**
   * Report the face ordinal under the cursor and the body's total face count
   * (SEL-1 / spec A1). Null when nothing is addressed, or when the mesh could
   * not be face-partitioned and hover fell back to the whole-body glow — so a
   * QA gate can prove "exactly ONE face lights" as a number, not as pixels,
   * the same posture `onFaceSelectionChange` already takes for selection.
   */
  onFaceHoverChange?: (ordinal: number | null, total: number) => void;
  /**
   * Report the highlighted face count and the body's total face count, so QA
   * can prove the highlight is a PROPER subset (matcap preserved on the rest)
   * without reading pixels. `selected` is 0 when nothing is lit.
   */
  onFaceSelectionChange?: (selected: number, total: number) => void;
  /**
   * Bounds of what is actually DRAWN (UI-W2 part half). A hidden body must be
   * out of the camera-fit bounds — a fit that frames a solid nobody can see is
   * the same broken promise as a fit that frames it under a panel. Null when
   * nothing is drawn at all.
   */
  onVisibleBounds?: (bounds: Box3 | null) => void;
  /**
   * Report the drawn / ghosted / hidden face counts so QA can prove a body eye
   * changed the SCENE, not just an aria attribute, without reading pixels. The
   * pixel census in the spec is still the load-bearing assertion (mandate 3c);
   * this is the cheap, raster-independent companion.
   */
  onBodyViewChange?: (counts: {
    drawn: number;
    ghosted: number;
    hidden: number;
  }) => void;
  /**
   * Mounted but not drawn: a preview stands in its place (`PreviewableBody`).
   * It still publishes the pick surface and the bounds.
   */
  veiled?: boolean;
  /**
   * This mesh is a PREVIEW of the part, not the part: it draws under the same
   * body views, section and appearance, and publishes nothing picks read.
   */
  preview?: boolean;
  /** Tint per face ordinal of `glb`, over the bodies' appearance. */
  faceTints?: ReadonlyMap<number, string> | null;
}

/** The tessellated model: token-driven surface + B-rep edge overlay. */
export function ModelMesh({
  glb,
  onGeometry,
  onError,
  interactive = false,
  selected = false,
  selectedFaceIndices = null,
  selectedBody = null,
  onHighlightChange,
  onFaceSelectionChange,
  onFaceHoverChange,
  onVisibleBounds,
  onBodyViewChange,
  veiled = false,
  preview = false,
  faceTints: ownTints = null,
}: ModelMeshProps) {
  const invalidate = useThree((state) => state.invalidate);
  const [geometry, setGeometry] = useState<BufferGeometry | null>(null);
  const [hovered, setHovered] = useState(false);
  /** The B-rep face ordinal under the cursor, or null when none is addressed. */
  const [hoveredFace, setHoveredFace] = useState<number | null>(null);
  // The bodies of the mesh ON SCREEN, which while a feature is edited, or until
  // a new mesh has parsed, need not be the browser's list.
  const meshId = useMemo(() => {
    const source = geometry?.userData[SOURCE] as ArrayBuffer | undefined;
    return source === undefined ? null : meshIdOf(source);
  }, [geometry]);
  const partBodies = usePartViewStore((state) => bodiesOfMesh(state, meshId));
  const partView = usePartViewStore((state) => state.view);
  // GHOST-1: a body with no stop of its own ghosts while a sketch is open, so
  // the solid stops standing in front of the work. Read through `bodyView`, the
  // same derivation the Bodies row reads, so the eye and the pixels agree.
  const sketchOpen = usePartViewStore((state) => state.sketchOpen);
  // SECTION VIEW (benchmark 2026-12, item 11): a view state, read here and
  // nowhere near the tree. Null while it is off or its plane does not resolve.
  const sectionPlane = useSectionStore((state) =>
    state.active ? state.resolved : null,
  );
  const clip = useSectionClip();
  // APPEARANCE: each coloured body's matcap multiply, by body key.
  const tints = useBodyTintStore((state) => state.tints);
  const placedTints = useBodyTintStore((state) => state.faces);
  const gl = useThree((state) => state.gl);

  const totalFaces = geometry === null ? 0 : faceCount(geometry);

  // -------------------------------------------------------------------
  // Per-body view state (UI-W2, part half). The evaluate ships ONE fused GLB,
  // so the split back into bodies is derived from the mesh's own connected
  // components (see `bodyPartition.ts`). When it cannot be derived honestly the
  // sets come back null and the whole mesh keeps its single state — the Bodies
  // panel withholds the per-body control in exactly that case, so the two ends
  // agree about when the control is offered.
  // -------------------------------------------------------------------
  const lumps = useMemo(
    () => (geometry === null ? null : faceLumps(geometry)),
    [geometry],
  );
  const perBodyFaces = useMemo(
    () => (lumps === null ? null : bodyFaceSets(lumps, partBodies)),
    [lumps, partBodies],
  );
  // The selected feature's face set — null unless a non-empty ordinal list
  // arrived (an unloaded overlay / a body-less feature leaves it null).
  const faceSet = useMemo<ReadonlySet<number> | null>(() => {
    const body = partBodies.findIndex((one) => one.key === selectedBody);
    // The one body of a part is the whole mesh, split or not.
    if (body !== -1 && partBodies.length === 1) return null;
    const lit = perBodyFaces?.[body] ?? selectedFaceIndices;
    return lit && lit.length > 0 ? new Set(lit) : null;
  }, [selectedFaceIndices, selectedBody, partBodies, perBodyFaces]);
  // Localize only when the selected feature owns a PROPER subset of the faces
  // (a feature that owns every face — the base extrude of a plain box — reads
  // as the whole-body select state instead, so the two stay distinct).
  const localized =
    selected && faceSet !== null && totalFaces > 0 && faceSet.size < totalFaces;

  const bodyFaceState = useMemo(() => {
    const ghosted = new Set<number>();
    const hiddenFaces = new Set<number>();
    if (perBodyFaces === null) {
      // NO PER-BODY SPLIT (two bodies welded at a shared corner, a solid with
      // an inner void — see `bodyPartition.ts`). The per-body stops cannot be
      // honoured, and that is right: an eye that hides the wrong solid is worse
      // than none. But GHOST-1's open-sketch default is not per-body in the
      // first place — it ghosts EVERY untouched body — so it survives the
      // missing split intact: ghost the whole mesh. Returning before this is
      // what left such a part drawn OPAQUE over the sketch being edited, while
      // the Bodies rows (which read `bodyView`) said GHOST.
      //
      // Only when NO body carries a stop of its own. A stored stop is the
      // modeler's word for one body; without a split we cannot apply it to that
      // body alone, and applying the default to the rest would ghost the solid
      // they asked to keep. So a stored stop leaves the mesh exactly as it was.
      const untouched = partBodies.every(
        (body) => partView[body.key] === undefined,
      );
      if (sketchOpen && untouched) {
        for (let ordinal = 0; ordinal < totalFaces; ordinal += 1) {
          ghosted.add(ordinal);
        }
      }
      return { ghosted, hidden: hiddenFaces };
    }
    partBodies.forEach((body, index) => {
      const faces = perBodyFaces[index];
      if (faces === undefined) return;
      const stop = bodyView(partView, body.key, sketchOpen);
      if (stop.hidden) for (const face of faces) hiddenFaces.add(face);
      else if (stop.ghost) for (const face of faces) ghosted.add(face);
    });
    return { ghosted, hidden: hiddenFaces };
  }, [perBodyFaces, partBodies, partView, sketchOpen, totalFaces]);
  /** Any face not drawn at full opacity — the mesh needs the four-way split. */
  const bodyStatesActive =
    bodyFaceState.ghosted.size > 0 || bodyFaceState.hidden.size > 0;
  /** Faces drawn at all (solid or ghost) — what the edges and bounds follow. */
  const drawnFaces = useMemo(() => {
    const drawn = new Set<number>();
    for (let ordinal = 0; ordinal < totalFaces; ordinal += 1) {
      if (!bodyFaceState.hidden.has(ordinal)) drawn.add(ordinal);
    }
    return drawn;
  }, [totalFaces, bodyFaceState]);

  /**
   * APPEARANCE: each B-rep face's tint, from its body's appearance. Null when
   * no drawn body is coloured, so an uncoloured part draws exactly as before.
   * Without a per-body split only a ONE-body part can be coloured honestly
   * (the whole mesh is that body); a split that cannot be derived leaves a
   * multi-body part grey rather than painting the wrong solid.
   */
  const bodyTints = useMemo<ReadonlyMap<number, string> | null>(() => {
    if (tints.size === 0 || totalFaces === 0) return null;
    const out = new Map<number, string>();
    if (perBodyFaces === null) {
      const only = partBodies.length === 1 ? partBodies[0] : undefined;
      const tint = only === undefined ? undefined : tints.get(only.key);
      if (tint === undefined) return null;
      for (let ordinal = 0; ordinal < totalFaces; ordinal += 1) {
        out.set(ordinal, tint);
      }
      return out;
    }
    partBodies.forEach((body, index) => {
      const tint = tints.get(body.key);
      const faces = perBodyFaces[index];
      if (tint === undefined || faces === undefined) return;
      for (const face of faces) out.set(face, tint);
    });
    return out.size === 0 ? null : out;
  }, [tints, totalFaces, perBodyFaces, partBodies]);
  // `faceTints` numbers the faces of ITS mesh, so it is read off the geometry
  // it was loaded with: until a new preview has parsed, the old one keeps its
  // own colours.
  const faceTints = useMemo<ReadonlyMap<number, string> | null>(() => {
    const own = geometry?.userData[OWN_TINTS] as typeof ownTints | undefined;
    // Colours geometry placed on THIS mesh's faces say the bodies' too.
    const placed =
      placedTints !== null && geometry?.userData[SOURCE] === placedTints.glb
        ? placedTints.tints
        : bodyTints;
    if (own == null || own.size === 0) {
      return placed === null || placed.size === 0 ? null : placed;
    }
    return new Map([...(placed ?? []), ...own]);
  }, [geometry, bodyTints, placedTints]);

  /**
   * WHERE THE FEATURE EMPHASIS ACTUALLY LANDS — the selected feature's faces
   * minus every face a stronger body-view stop has already claimed.
   *
   * Derived ONCE, in `partView.ts`, because two call sites here have to agree
   * about it and did not: the material assignment below walked the precedence
   * face by face, while `featureEdges` handed `faceSet` straight to
   * `faceBoundaryEdges`. So hiding the body that carries a selected feature
   * withheld its brass TINT and kept its brass OUTLINE — measured 617 px of
   * face-boundary ink hanging in the void where the body used to be (QA,
   * 2026-09-13, P1). It was latent until CRAFT-1 swapped this path from
   * `subsetEdges` (a 25° crease detector, which finds almost nothing on a flat
   * face: 31 px) to the real face partition, which gave the hole ink to show.
   *
   * That is the same rule the `edges` memo below carries a comment about — "a
   * wireframe silhouette of a body you switched off is exactly the 'hidden
   * means nothing drawn' rule being broken" — written down once and applied to
   * one of the two places that needed it.
   */
  const featureLitFaces = useMemo<ReadonlySet<number> | null>(
    () => (localized ? litFeatureFaces(faceSet, bodyFaceState) : null),
    [localized, faceSet, bodyFaceState],
  );

  // Selection wins over hover; hover only reads while the body is interactive.
  const highlight: BodyHighlight = localized
    ? "feature"
    : selected
      ? "selected"
      : interactive && hovered
        ? "hover"
        : "none";

  /**
   * SEL-1 / spec A1 — the face under the cursor, not the whole solid. Hover
   * granularity matches the finest thing the raycast can resolve, so a mis-aim
   * becomes visible and free instead of invisible and expensive (FB-8: "too
   * many to see what you are clicking"; FB-3: "picking a face is very
   * difficult"). Null means fall back to today's whole-body glow, which is the
   * honest answer in exactly three cases:
   *
   *   - the pointer is not on the body at all;
   *   - the mesh carries a single B-rep face (a sphere), so "one face" and
   *     "the whole body" are the same set and the localized path would only
   *     cost draw groups;
   *   - the hovered face is HIDDEN, which the pointer handler already declines
   *     to address so the click falls through to what is genuinely behind it.
   *
   * A face-grain hover deliberately does NOT suppress the `"hover"` highlight
   * it reports upward: the body IS hovered, and that hook is the body-grain
   * statement. What changes is where the tint LANDS — see the base-material
   * effect, which stays at rest so the body does not glow as a whole.
   */
  const faceHover: number | null =
    interactive &&
    hovered &&
    hoveredFace !== null &&
    totalFaces > 1 &&
    !bodyFaceState.hidden.has(hoveredFace)
      ? hoveredFace
      : null;

  // Materials are created once and shared across re-tessellations. The studio
  // matcap ("machined aluminum under shop lights") carries the whole lighting
  // rig — the scene needs no lights, and the body reads its curvature at every
  // camera angle (Batch 1 makeover, P0-3). `feature*` are the localized-select
  // pair: the selected feature's faces multiply the matcap toward brass while
  // the base material keeps it (FINDINGS #9).
  const baseMaterial = useMemo(
    () => new MeshMatcapMaterial({ matcap: studioMatcap(), ...EDGE_CLEARANCE }),
    [],
  );
  const featureMaterial = useMemo(
    () => new MeshMatcapMaterial({ matcap: studioMatcap(), ...EDGE_CLEARANCE }),
    [],
  );
  // `toneMapped: false` on every line ink here, as the sketch, datum and
  // measure materials already do. The tone mapper is for SHADED surfaces; run
  // over a flat line colour it silently re-grades the token — `modelEdge`
  // #333B46 reached the canvas at ~(42,48,56) — so "one palette, two
  // renderers" (tokens.ts) was true of the source and false of the pixels.
  const featureEdgeMaterial = useMemo(
    () =>
      new LineBasicMaterial({
        color: viewport.featureSelect.edge,
        toneMapped: false,
      }),
    [],
  );
  /**
   * The addressed face's pair (SEL-1): `facePick.hoverTint` on the surface,
   * `viewport.hover` brass on its boundary. Both stay a step below the
   * full-strength brass of `featureSelect`, which is the hover-vs-selected
   * contrast §1 requires, and the studio matcap survives underneath because
   * the tint multiplies it exactly as every other state does.
   *
   * The BOUNDARY half of that pair — and the two-pass depth argument it needs
   * — moved to `FaceTrace` when MATE-1 gave the assembly mate pick the same
   * treatment; only the surface tint is this component's own.
   */
  const faceHoverMaterial = useMemo(
    () => new MeshMatcapMaterial({ matcap: studioMatcap(), ...EDGE_CLEARANCE }),
    [],
  );
  // GHOST and HIDE (UI-W2, part half). The ghost strengths are the product's
  // EXISTING translucency (`viewport.preview`) — the same source
  // `assembly.ghost` references — so a ghosted body, a ghosted component and a
  // feature preview are one see-through language. What a ghost deliberately
  // does NOT take is the preview's brass tint: brass means "about to be", and a
  // ghosted body is committed and merely de-emphasised. HIDE is a material with
  // `visible: false`, which the renderer skips per draw GROUP — so a hidden
  // body costs no fragments and leaves no pick target, while its neighbours in
  // the same fused mesh draw normally.
  const ghostMaterial = useMemo(
    () =>
      new MeshMatcapMaterial({
        matcap: studioMatcap(),
        transparent: true,
        opacity: viewport.preview.surfaceOpacity,
        depthWrite: false,
        ...EDGE_CLEARANCE,
      }),
    [],
  );
  const hiddenMaterial = useMemo(
    () => new MeshMatcapMaterial({ matcap: studioMatcap(), visible: false }),
    [],
  );
  const ghostEdgeMaterial = useMemo(
    () =>
      new LineBasicMaterial({
        color: viewport.modelEdge,
        transparent: true,
        opacity: viewport.preview.edgeOpacity,
        toneMapped: false,
      }),
    [],
  );
  useEffect(
    () => () => {
      baseMaterial.dispose();
      featureMaterial.dispose();
      featureEdgeMaterial.dispose();
      ghostMaterial.dispose();
      hiddenMaterial.dispose();
      ghostEdgeMaterial.dispose();
      faceHoverMaterial.dispose();
    },
    [
      baseMaterial,
      featureMaterial,
      featureEdgeMaterial,
      ghostMaterial,
      hiddenMaterial,
      ghostEdgeMaterial,
      faceHoverMaterial,
    ],
  );

  // Highlight cue (Batch 3, item 11; UI audit #19b; FINDINGS #9). Whole-body
  // selection warms the surface + brasses the edges (the assembly selection
  // language); FEATURE selection keeps the matcap on the base material and lets
  // only the selected group carry the deeper brass tint; hover gives a QUIET
  // warm-up. Matcap tint multiplies the studio sphere — the machined read is
  // preserved in every state.
  // SEL-1: when the hover has landed on ONE face, the body-wide warm-up is
  // exactly the defect ("hovering glows the whole solid"), so the base drops
  // back to rest and the tint rides the hovered face's own draw group instead.
  useEffect(() => {
    const bodyWideHover = highlight === "hover" && faceHover === null;
    baseMaterial.color.set(
      highlight === "selected"
        ? viewport.selectedSurfaceTint
        : bodyWideHover
          ? viewport.hoverSurfaceTint
          : // "feature", "none", and a face-grain hover all keep the matcap
            // identity on the base faces.
            viewport.restSurfaceTint,
    );
    featureMaterial.color.set(viewport.featureSelect.faceTint);
    faceHoverMaterial.color.set(viewport.facePick.hoverTint);
    invalidate();
  }, [
    highlight,
    faceHover,
    baseMaterial,
    featureMaterial,
    faceHoverMaterial,
    invalidate,
  ]);

  // REALISTIC display style: the same slots, drawn as what the bodies are made
  // of. Null while shaded.
  const looks = useBodyLooks({
    geometry,
    source: geometry?.userData[SOURCE],
    bodies: partBodies,
    bodyFaces: perBodyFaces,
    tints: (geometry?.userData[OWN_TINTS] ?? null) as typeof ownTints,
    highlight,
    faceHovered: faceHover !== null,
    clip,
  });

  // Route each B-rep face to the base (0), selected (1), ghost (2), hidden
  // (3) or hovered (4) material. `setFaceMaterials` lays down the MINIMUM
  // number of draw groups that expresses the assignment (one per run of
  // consecutive faces sharing a material) — three.js emits one render item per
  // group whenever the mesh has a material array, so per-face groups cost one
  // draw call per B-rep face the moment a body is ghosted, hidden,
  // feature-selected or hovered. Layout effect so the assignment lands before
  // the demanded frame paints (a multi-material mesh with stale groups would
  // drop faces).
  //
  // Precedence, strongest first: hidden > ghosted > feature-selected > hovered
  // > base. Selection beating hover is the rule §1 states — a face you have
  // COMMITTED to outranks the one you are merely addressing — and it is what
  // keeps a hover from quietly dimming a selected face as the pointer crosses.
  useLayoutEffect(() => {
    if (geometry === null) return;
    const stateOf = (ordinal: number) =>
      bodyFaceState.hidden.has(ordinal)
        ? 3
        : bodyFaceState.ghosted.has(ordinal)
          ? 2
          : featureLitFaces !== null && featureLitFaces.has(ordinal)
            ? 1
            : faceHover === ordinal
              ? 4
              : 0;
    setFaceMaterials(geometry, (ordinal) =>
      looks === null ? stateOf(ordinal) : looks.slot(ordinal, stateOf(ordinal)),
    );
    invalidate();
  }, [geometry, featureLitFaces, bodyFaceState, faceHover, looks, invalidate]);

  // APPEARANCE: paint each coloured face's tint into a vertex colour, which
  // the matcap materials multiply under every highlight tint, so a coloured
  // body still warms on hover and brasses on select. One attribute, no extra
  // draw groups. Layout effect for the same reason as the material routing.
  useLayoutEffect(() => {
    if (geometry === null) return;
    const colored = faceTints !== null;
    if (faceTints !== null) {
      geometry.setAttribute("color", faceColourAttribute(geometry, faceTints));
      geometry.userData[TINTED] = true;
    } else if (geometry.userData[TINTED] === true) {
      geometry.deleteAttribute("color");
      delete geometry.userData[TINTED];
    }
    for (const material of [
      baseMaterial,
      featureMaterial,
      ghostMaterial,
      faceHoverMaterial,
    ]) {
      if (material.vertexColors !== colored) {
        material.vertexColors = colored;
        material.needsUpdate = true;
      }
    }
    invalidate();
  }, [
    geometry,
    faceTints,
    baseMaterial,
    featureMaterial,
    ghostMaterial,
    faceHoverMaterial,
    invalidate,
  ]);

  // SECTION VIEW: every surface and line of the body takes the clip plane.
  // Local clipping is a renderer switch, on only while a section is.
  useEffect(() => {
    const planes = clip === null ? [] : [clip];
    for (const material of [
      baseMaterial,
      featureMaterial,
      ghostMaterial,
      hiddenMaterial,
      faceHoverMaterial,
      featureEdgeMaterial,
      ghostEdgeMaterial,
    ]) {
      material.clippingPlanes = planes;
      material.needsUpdate = true;
    }
    gl.localClippingEnabled = clip !== null;
    invalidate();
  }, [
    clip,
    gl,
    baseMaterial,
    featureMaterial,
    ghostMaterial,
    hiddenMaterial,
    faceHoverMaterial,
    featureEdgeMaterial,
    ghostEdgeMaterial,
    invalidate,
  ]);

  // Report the highlight + face selection up so the viewport can stamp QA hooks.
  useEffect(() => {
    onHighlightChange?.(highlight);
  }, [highlight, onHighlightChange]);
  useEffect(() => {
    const lit =
      highlight === "feature"
        ? (faceSet?.size ?? 0)
        : highlight === "selected"
          ? totalFaces
          : 0;
    onFaceSelectionChange?.(lit, totalFaces);
  }, [highlight, faceSet, totalFaces, onFaceSelectionChange]);

  // SEL-1 / A1: the addressed face, as a number, so a gate can prove exactly
  // ONE face lights without reading WebGL pixels. Null while the fallback
  // whole-body glow is what is on screen, so the hook distinguishes "one face"
  // from "the whole body" rather than conflating them.
  useEffect(() => {
    onFaceHoverChange?.(faceHover, totalFaces);
  }, [faceHover, totalFaces, onFaceHoverChange]);

  // Leaving interactive mode drops a stale hover (e.g. arming Measure while the
  // pointer rests on the body) so the body never sticks lit.
  useEffect(() => {
    if (!interactive && hovered) setHovered(false);
    if (!interactive && hoveredFace !== null) setHoveredFace(null);
  }, [interactive, hovered, hoveredFace]);

  // A re-tessellation renumbers the faces, so an ordinal captured against the
  // OLD mesh addresses an unrelated face on the new one — drop it and let the
  // next pointer move re-resolve against the geometry actually on screen.
  //
  // The BODY hover is dropped with it. Clearing only the ordinal leaves
  // `hovered` true with `hoveredFace` null, which is precisely the input that
  // makes `highlight` read "hover" with `faceHover` null — the whole-body glow
  // A1 exists to remove, transiently restored by a re-solve under a resting
  // pointer. The next `onPointerMove` re-arms both within a frame, so nothing
  // is lost by dropping them together.
  useEffect(() => {
    setHovered(false);
    setHoveredFace(null);
  }, [geometry]);

  /**
   * Hidden means NOTHING drawn — including no pick target.
   *
   * `Mesh.raycast` walks every draw group regardless of its material's
   * `visible` (three 0.185's `checkIntersection()` reads only `material.side`),
   * so a hidden body would otherwise light the hover from under the parts you
   * can see. Refusing that hit in THIS handler was not enough and could not be:
   * r3f dedupes to one hit per object, so the drawn face behind the hidden one
   * was never offered and the pointer went dead over that whole region rather
   * than falling through it. The filter now runs inside `raycast` — see
   * {@link drawnSurfaceRaycast} — so what arrives here is the nearest DRAWN
   * triangle and there is nothing left for the handler to refuse (SEL-6).
   */
  const faceOrdinalOf = useCallback(
    (event: ThreeEvent<PointerEvent>): number | null => {
      const faceIndex = event.faceIndex;
      if (geometry === null || faceIndex === undefined || faceIndex === null) {
        return null;
      }
      return faceOrdinalOfTriangle(geometry, faceIndex);
    },
    [geometry],
  );

  const onPointerOver = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (!interactive) return;
      const ordinal = faceOrdinalOf(event);
      event.stopPropagation();
      setHovered(true);
      setHoveredFace(ordinal);
    },
    [interactive, faceOrdinalOf],
  );
  /**
   * SEL-1: r3f re-fires `onPointerOver` only when the pointer ENTERS the mesh,
   * never when it crosses from one face to another of the SAME mesh — and our
   * whole part is one fused mesh, so `onPointerOver` alone can only ever
   * address the face you happened to arrive on. Tracking `onPointerMove` is
   * what makes the addressed face follow the cursor.
   */
  const onPointerMove = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      if (!interactive) return;
      const ordinal = faceOrdinalOf(event);
      event.stopPropagation();
      setHovered(true);
      // Re-render only when the addressed face actually changes; a pointer move
      // across one face fires this handler every frame.
      setHoveredFace((current) => (current === ordinal ? current : ordinal));
    },
    [interactive, faceOrdinalOf],
  );
  const onPointerOut = useCallback(() => {
    setHovered(false);
    setHoveredFace(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    // loadGlbGeometry never rejects — every failure lands in onError.
    void loadGlbGeometry(glb, {
      isCancelled: () => cancelled,
      onGeometry: (next) => {
        next.userData[OWN_TINTS] = ownTints;
        next.userData[SOURCE] = glb;
        setGeometry(next);
        onGeometry?.(next);
      },
      onError: (error) => {
        setGeometry(null);
        onError?.(error);
      },
    });
    return () => {
      cancelled = true;
    };
    // `ownTints` arrives with its `glb` (one preview, one commit).
  }, [glb, onGeometry, onError]);

  // Post-commit frame. With frameloop="demand" + preserveDrawingBuffer, an
  // invalidate() issued inside the load callback draws BEFORE React commits
  // the mesh change — clearing a stale mesh would leave its last frame in
  // the framebuffer. This effect runs after the commit, so the drawn frame
  // always matches the React scene graph.
  useEffect(() => {
    invalidate();
  }, [geometry, invalidate]);

  // THE BODY'S LINE WORK — every B-rep face boundary, tangent ones included
  // (CRAFT-1). This was `new EdgesGeometry(geometry, 25)`, a mesh CREASE
  // detector, and a fillet is tangent by construction: the day a part got an
  // edge break every boundary vanished and the body rendered as clay. The
  // derivation now runs off the FACE PARTITION — see `faceBoundaryEdges`.
  //
  // When a body is hidden the edge overlay has to follow it — a wireframe
  // silhouette of a body you switched off is exactly the "hidden means nothing
  // drawn" rule being broken — so the edges are rebuilt over the DRAWN faces.
  const edges = useMemo(() => {
    if (geometry === null) return null;
    if (bodyFaceState.hidden.size === 0) return faceBoundaryEdges(geometry);
    const solid = new Set(
      [...drawnFaces].filter((face) => !bodyFaceState.ghosted.has(face)),
    );
    return faceBoundaryEdges(geometry, solid);
  }, [geometry, bodyFaceState, drawnFaces]);
  const ghostEdges = useMemo(
    () =>
      geometry !== null && bodyFaceState.ghosted.size > 0
        ? faceBoundaryEdges(geometry, bodyFaceState.ghosted)
        : null,
    [geometry, bodyFaceState],
  );
  useEffect(() => () => ghostEdges?.dispose(), [ghostEdges]);
  // Each GPU resource is freed on ITS OWN lifetime. They used to share one
  // effect keyed `[geometry, edges]`, and `edges` is rebuilt on every ghost or
  // hide toggle — so toggling a body's eye ran the cleanup and disposed the
  // STILL-CURRENT geometry, while `setPickGeometry` (keyed on `geometry`
  // alone) did not re-run and left the store and the pick overlay holding the
  // disposed object. It self-healed, because three.js re-uploads from the
  // retained CPU-side attributes, which is exactly why nothing ever looked
  // wrong: the cost was three silent re-uploads per toggle, not a black frame.
  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => () => edges?.dispose(), [edges]);

  // Bounds of what is DRAWN — the camera fit's subject (a hidden body is out).
  useEffect(() => {
    if (onVisibleBounds === undefined) return;
    if (geometry === null) {
      onVisibleBounds(null);
      return;
    }
    if (bodyFaceState.hidden.size === 0) {
      onVisibleBounds(geometry.boundingBox?.clone() ?? null);
      return;
    }
    const index = geometry.getIndex();
    const position = geometry.getAttribute("position");
    if (index === null || position === undefined) {
      onVisibleBounds(geometry.boundingBox?.clone() ?? null);
      return;
    }
    const box = new Box3();
    const point = new Vector3();
    const starts = faceStarts(geometry);
    for (let ordinal = 0; ordinal + 1 < starts.length; ordinal += 1) {
      if (!drawnFaces.has(ordinal)) continue;
      const end = starts[ordinal + 1] as number;
      for (let i = starts[ordinal] as number; i < end; i += 1) {
        const vertex = index.array[i] as number;
        box.expandByPoint(
          point.set(
            position.getX(vertex),
            position.getY(vertex),
            position.getZ(vertex),
          ),
        );
      }
    }
    onVisibleBounds(box.isEmpty() ? null : box);
  }, [geometry, bodyFaceState, drawnFaces, onVisibleBounds]);

  // Publish the two facts only the mesh knows: a solid IS on screen (the sketch
  // layer's derived default and the browser's sketch rows read it), and whether
  // the fused mesh could be split per body (the Bodies panel offers or withholds
  // its eye on exactly this).
  const setBodyPresent = usePartViewStore((state) => state.setBodyPresent);
  const setPartitioned = usePartViewStore((state) => state.setPartitioned);
  const setPickGeometry = usePartViewStore((state) => state.setPickGeometry);
  const setPickHiddenFaces = usePartViewStore(
    (state) => state.setPickHiddenFaces,
  );
  const releasePickSubject = usePartViewStore(
    (state) => state.releasePickSubject,
  );
  useEffect(() => {
    if (!preview) setBodyPresent(geometry !== null);
  }, [geometry, preview, setBodyPresent]);
  /**
   * SEL-1 / A2: publish the drawn mesh so an armed pick overlay can raycast the
   * real surface instead of its 24 px centroid buttons.
   *
   * The safety property is that this effect and the `geometry?.dispose()`
   * cleanup are keyed on the SAME dependency, so React runs them in one
   * synchronous commit: within that commit the store is repointed and the old
   * object is freed, and no frame can be drawn between the two. It is NOT an
   * ordering guarantee — effects destroy in declaration order, so the dispose
   * cleanup above actually runs FIRST — and an earlier note here claimed the
   * opposite, which would have been a real bug had anything read the store
   * between the two cleanups. Nothing can; same flush.
   */
  useEffect(() => {
    if (preview) return;
    setPickGeometry(geometry, meshId);
    return () => setPickGeometry(null);
  }, [geometry, meshId, preview, setPickGeometry]);
  /**
   * …and, with it, which of that mesh's face ordinals are switched off — the
   * FOURTH copy of the reason SEL-6 corrected, missed when the other three were
   * fixed. `Mesh.raycast` ignores `material.visible` FULL STOP (it consults only
   * `material.side`, array branch included), so a hidden body is raycast exactly
   * like a drawn one and nothing downstream can work its state out from the
   * geometry alone. Both halves of the fix read this set: `pickRaycast.ts` so a
   * hidden body in front cannot absorb the ray, and `hiddenPicks.ts` so a hidden
   * body's own faces and edges leave the offer.
   */
  useEffect(() => {
    if (!preview) setPickHiddenFaces(bodyFaceState.hidden);
  }, [bodyFaceState, preview, setPickHiddenFaces]);
  // What a section leaves uncapped (hidden and ghosted bodies).
  const uncappedFaces = useMemo(
    () => new Set([...bodyFaceState.hidden, ...bodyFaceState.ghosted]),
    [bodyFaceState],
  );
  useEffect(() => {
    if (!preview)
      usePartViewStore.getState().setPickUncappedFaces(uncappedFaces);
  }, [preview, uncappedFaces]);
  useEffect(() => {
    if (!preview) setPartitioned(perBodyFaces !== null);
  }, [perBodyFaces, preview, setPartitioned]);
  // Unmounting means the part has no mesh at all (a sketch-only tree, a
  // rollback below the first solid) — the sketch layer's default flips back to
  // "show the ink", which is the only thing left to look at.
  //
  // The pick subject goes with them, and the hidden-ordinal half of it was
  // MISSED (code review, 2026-08-11). `Viewport` mounts this component
  // conditionally on the GLB, so unmounting with a body switched off used to
  // leave `pickHiddenFaces` populated and `pickGeometry` null — a state
  // describing a mesh that no longer exists, in which `useIsHiddenFaceOrdinal`
  // could answer "hidden" for it. Every other reader of the set already
  // survives that (`hiddenPickFilter` and `usePickSurfaceTarget` both fall back
  // to offering everything on a null geometry); the fix is to stop publishing
  // the contradiction at its source.
  //
  // `releasePickSubject` releases BOTH in one write, so the half that was
  // forgotten here is no longer a separate call anyone can forget again — and
  // the clearing is store code the unit tier can invoke rather than imitate
  // (the second SEL-7 review round: the imitation could not redden).
  useEffect(
    () => () => {
      if (preview) return;
      setBodyPresent(false);
      setPartitioned(false);
      releasePickSubject();
    },
    [preview, setBodyPresent, setPartitioned, releasePickSubject],
  );

  // QA hook: the drawn / ghosted / hidden face census.
  useEffect(() => {
    onBodyViewChange?.({
      drawn: drawnFaces.size - bodyFaceState.ghosted.size,
      ghosted: bodyFaceState.ghosted.size,
      hidden: bodyFaceState.hidden.size,
    });
  }, [drawnFaces, bodyFaceState, onBodyViewChange]);

  // Brass boundary edges of ONLY the selected feature's faces (FINDINGS #9) —
  // the localized emphasis that traces the feature over the preserved matcap.
  // Over `featureLitFaces`, not over `faceSet`: the outline follows the tint,
  // so a hidden or ghosted body takes its feature trace with it.
  const featureEdges = useMemo<BufferGeometry | null>(
    () =>
      geometry !== null && featureLitFaces !== null
        ? faceBoundaryEdges(geometry, featureLitFaces)
        : null,
    [geometry, featureLitFaces],
  );
  useEffect(() => () => featureEdges?.dispose(), [featureEdges]);

  // SEL-1: the addressed face TRACED — its own boundary, the real topology,
  // not a bounding box. This is what makes a face read as a face rather than
  // as a patch of tint. `FaceTrace` keeps `subsetEdges` deliberately: ONE
  // ordinal has no interior face boundaries to miss, and the trace needs the
  // whole topological loop including the half facing away, which is exactly
  // what `EdgesGeometry` over a one-face subset gives it.
  //
  // It obeys the SAME precedence the material assignment does (hidden >
  // ghosted > feature-selected > hovered): a face already lit as part of the
  // selected feature keeps its `featureEdges` trace and takes no hover trace
  // on top. Otherwise the surface would say "committed" while the outline said
  // "merely addressed" — reachable any time a feature is selected in the tree
  // with no editor open, and the two statements are not allowed to disagree.
  //
  // The DRAWING of the loop (two passes, x-ray + depth-tested front) now lives
  // in `FaceTrace`, shared with the assembly mate pick — MATE-1 needed exactly
  // this on an instance, and a second copy of a two-pass depth argument is the
  // kind of duplication that drifts. What stays here is the PRECEDENCE, which
  // is this surface's own rule and not the trace's.
  const faceHoverOrdinals = useMemo<ReadonlySet<number> | null>(
    () =>
      faceHover !== null &&
      !(localized && faceSet !== null && faceSet.has(faceHover))
        ? new Set([faceHover])
        : null,
    [faceHover, localized, faceSet],
  );

  /**
   * The SEL-6 filter for the DRAWN mesh's own hover (SEL-1 A1). Same defect,
   * one more surface: without it the nearest triangle wins even when its body
   * is switched off, so the drawn face behind a hidden one is never offered and
   * the default face-grain hover dies over that whole region instead of naming
   * the face you can actually see there.
   */
  const raycast = useMemo(
    () =>
      drawnSurfaceRaycast(
        hiddenTriangleTest(geometry, bodyFaceState.hidden),
        hiddenTriangleTest(geometry, uncappedFaces),
      ),
    [geometry, bodyFaceState, uncappedFaces],
  );

  if (geometry === null) {
    return null;
  }
  return (
    <group visible={!veiled}>
      <mesh
        // QA hook, scene-graph side: the committed body's own node, so a spec
        // can measure WHERE it is drawn rather than what it looks like (FB-9 —
        // "the extruded is not on the same plane" is a claim about placement,
        // and a pixel test cannot distinguish it from a camera move).
        name={preview ? "blend-preview-body" : "model-body"}
        geometry={geometry}
        material={
          // Index order is FIXED (base 0, feature 1, ghost 2, hidden 3, hover
          // 4) so `setFaceMaterials` can name a slot without knowing which
          // states happen to be live. The shortest array that still contains
          // every index in play is chosen — a plain resting body stays a
          // single-material mesh and pays no draw-group cost at all.
          looks !== null
            ? bodyStatesActive ||
              faceHover !== null ||
              localized ||
              looks.layered
              ? looks.materials
              : (looks.materials[0] ?? baseMaterial)
            : bodyStatesActive || faceHover !== null
              ? [
                  baseMaterial,
                  featureMaterial,
                  ghostMaterial,
                  hiddenMaterial,
                  faceHoverMaterial,
                ]
              : localized
                ? [baseMaterial, featureMaterial]
                : baseMaterial
        }
        raycast={raycast}
        onPointerOver={interactive ? onPointerOver : undefined}
        onPointerMove={interactive ? onPointerMove : undefined}
        onPointerOut={interactive ? onPointerOut : undefined}
      />
      {edges !== null ? (
        <EdgeInk
          geometry={edges}
          // Hover warms the edges; at rest AND selected they stay dark ink, so
          // a selected (gold) body still reads by its edges (benchmark
          // 2026-12, bracket note 13). The selection says itself in the tint.
          color={
            highlight === "hover" && faceHover === null
              ? viewport.hover
              : viewport.modelEdge
          }
          widthPx={viewport.modelEdgeWidthPx}
          clip={clip}
        />
      ) : null}
      {ghostEdges !== null ? (
        <lineSegments geometry={ghostEdges} material={ghostEdgeMaterial} />
      ) : null}
      {featureEdges !== null ? (
        <lineSegments geometry={featureEdges} material={featureEdgeMaterial} />
      ) : null}
      {/* The addressed face, traced on its own boundary (SEL-1). */}
      <FaceTrace geometry={geometry} faceOrdinals={faceHoverOrdinals} />
      {clip !== null && sectionPlane !== null ? (
        <SectionCap
          geometry={geometry}
          clip={clip}
          plane={sectionPlane}
          grouped={bodyStatesActive || looks?.layered === true}
          picks={!preview}
        />
      ) : null}
    </group>
  );
}
