/**
 * The assembly viewport scene: every instance's SHARED mesh drawn at its
 * SOLVED transform, a floating drafting balloon per instance (the signature
 * device that ties the DOM tree to the WebGL viewport), and — while a mate tool
 * is armed — the per-instance mate-pick overlays. Camera fitting lives in the
 * shared Viewport rig: the page passes `assemblyBounds` + a LOADED-instance
 * fit key, so the fit fires when a mesh actually lands (no fetch race) and
 * never on a re-solve of the same set (the snap-together motion plays
 * without the camera jumping).
 */
import { PinIcon } from "@loft/design";
import { assembly as assemblyTokens, viewport } from "@loft/design/tokens";
import { Html } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { Box3, Matrix4, Quaternion, Vector3 } from "three";

import type { OverlayResult } from "../api/measure";
import type { PlanarFaceSignature } from "../api/parts";
import type { AxisCylinder } from "../assembly/cylinderFaces";
import type { SceneTransform } from "../assembly/placement";
import { poseKey } from "../assembly/posePublication";
import {
  activeEntry,
  useMateColumnStore,
  type MateColumnEntry,
} from "../assembly/mateColumn";
import { type MatePick, useMateAuthoringStore } from "../assembly/mateStore";
import { useFastenerPickStore } from "../assembly/fastenerStore";
import { usePatternPickStore } from "../assembly/patternStore";
import { faceLabel, isPickableFace } from "../features/face";
import { groundShadowTexture } from "./groundShadow";
import { InstanceMateOverlay } from "./InstanceMateOverlay";
import { JointOriginLayer } from "./JointOriginLayer";
import { type InstanceFaceTints, InstanceMesh } from "./InstanceMesh";
import type { VisibilityMode } from "./instanceVisibility";
import type { MeshLooks } from "./looks/faceLooks";
import { mateDepthStack, type DepthHit } from "./mateDepthStack";
import { useViewportPickStamp } from "./pickStamp";
import { PickSurface } from "./pickSurface";
import type { InstanceGeometry } from "./useInstanceGeometries";

/** One placed instance the scene draws. */
export interface SceneInstance {
  id: string;
  name: string;
  /** 1-based balloon / BOM item number. */
  balloon: number;
  grounded: boolean;
  transform: SceneTransform;
  /** The shared part geometry, or null while it loads / on a bodyless part. */
  geometry: InstanceGeometry | null;
  /**
   * The workspace's per-instance view stop (UI-W2). `hidden` draws NOTHING for
   * this instance — no body, no contact pool, no balloon, no mate overlay: a
   * balloon floating over an absent part would point at nothing, and geometry
   * you cannot see must not be pickable. `ghost` draws it translucent.
   */
  visibility: VisibilityMode;
  /**
   * For a part inside a rigid sub-assembly: the sub-assembly instance it
   * belongs to (ASM-A3). `id` is then the part's occurrence id, which is what
   * a joint picked on it stores; a click selects, and Lock picks, the
   * component, as Fusion does.
   */
  groupId?: string;
  /**
   * A copy placed by a component pattern (ASM-A3): its balloon is kept (it
   * carries the drawn-pose acknowledgement and the pose stamps) but not shown,
   * because the copies share their seed's item number and thirty-two of them
   * would bury the part they label.
   */
  patternCopy?: boolean;
  /** The pattern that placed this copy, if one did. */
  patternId?: string;
  /** The part's appearance tint (APPEARANCE), or null for the default grey. */
  tint?: string | null;
  /** A part of several colours: each coloured face's tint. */
  faceTints?: InstanceFaceTints | null;
  /** What the part is drawn as in the realistic display style. */
  looks?: MeshLooks | null;
}

/** The component a scene instance selects: its sub-assembly, else itself. */
function componentId(instance: SceneInstance): string {
  return instance.groupId ?? instance.id;
}

/** Is this instance drawn at all this frame? */
function isDrawn(instance: SceneInstance): boolean {
  return instance.visibility !== "hidden";
}

export interface AssemblySceneProps {
  instances: readonly SceneInstance[];
  reducedMotion: boolean;
  selectedInstanceId: string | null;
  onSelectInstance: (instanceId: string) => void;
  /** Part overlays by instance id — present only while a face/axis tool is armed. */
  overlaysByInstance: ReadonlyMap<string, OverlayResult>;
  /** MEASURED interference — edge-lit + balloon red, and said as "interfering". */
  clashingInstanceIds: ReadonlySet<string>;
  /**
   * Pairs the kernel could NOT measure. Same three states as the schedule and
   * the tree: a dashed gauge balloon and an edge-light, never the alarm.
   */
  unverifiedInstanceIds: ReadonlySet<string>;
  /**
   * Each balloon's acknowledgement of the pose it has DRAWN — its `poseKey`
   * after its own root commits, `null` when it unmounts (MATE-OBS-3,
   * `assembly/posePublication`). The page holds its verdict until these agree
   * with the pose it is rendering.
   */
  onPoseDrawn?: (instanceId: string, key: string | null) => void;
  /**
   * False while the Move triad is up: the bodies stop taking pointer-downs.
   * A body's select handler stops propagation, and the triad hangs at the
   * part's ORIGIN — usually inside or behind the body — so a body that kept
   * its handler would swallow every press aimed at a handle (Fusion keeps the
   * manipulator on top of the model for the same reason).
   */
  bodiesPickable?: boolean;
  /**
   * Components a pattern's hole pick looks through: drawn see-through and
   * offering no rims, so the hole under a seated bolt's head can be clicked.
   */
  seeThrough?: ReadonlySet<string>;
  /**
   * A press on a body, offered first to the workspace: a jointed part's press
   * starts a drag along its joint (`JointDragLayer`). True consumes it, so the
   * press does not also toggle the selection.
   */
  onBodyPress?: (
    instanceId: string,
    event: ThreeEvent<PointerEvent>,
  ) => boolean;
}

/** How much the last interference check actually knows about an instance. */
type ClashState = "clash" | "unverified" | "none";

const CORNER = new Vector3();
const POS = new Vector3();
const QUAT = new Quaternion();
const SCALE = new Vector3(1, 1, 1);
const MAT = new Matrix4();

/**
 * Union Box3 of every DRAWN instance's LOADED geometry, or null. Consumed by
 * the page to drive the shared Viewport camera rig (fit + contact shadow).
 *
 * Hidden instances are excluded, so "Fit to view" after an isolate frames the
 * part you isolated — Fusion's behaviour. Merely hiding something does NOT move
 * the camera on its own: the page's fit KEY is the loaded-geometry set, which a
 * visibility change never touches, so the refit only happens when the user asks
 * for one.
 */
export function assemblyBounds(
  instances: readonly SceneInstance[],
): Box3 | null {
  const box = new Box3();
  let any = false;
  for (const inst of instances) {
    if (!isDrawn(inst)) continue;
    const geom = inst.geometry?.surface;
    if (!geom) continue;
    geom.computeBoundingBox();
    const local = geom.boundingBox;
    if (!local) continue;
    POS.set(...inst.transform.position);
    QUAT.set(...inst.transform.quaternion);
    MAT.compose(POS, QUAT, SCALE);
    // Expand by all 8 transformed corners (a rotated box is not axis-aligned).
    for (let i = 0; i < 8; i += 1) {
      CORNER.set(
        i & 1 ? local.max.x : local.min.x,
        i & 2 ? local.max.y : local.min.y,
        i & 4 ? local.max.z : local.min.z,
      ).applyMatrix4(MAT);
      box.expandByPoint(CORNER);
      any = true;
    }
  }
  return any ? box : null;
}

/** A pool oversize factor — the pool reads ~2× the part footprint (== part). */
const SHADOW_FACTOR = 2;

/**
 * Per-instance contact pools + the scene floor (UI audit #19d). Each placed
 * instance's transformed footprint (XZ extent) gets its own soft pool at the
 * common floor plane, so every part in the assembly reads SEATED — the same
 * grounded depth a lone part has, instead of one flat blob under the union.
 */
interface InstancePool {
  id: string;
  /** World XZ centre of the transformed footprint. */
  center: readonly [number, number];
  /** World XZ extent (pool scale before the oversize factor). */
  size: readonly [number, number];
  /**
   * A ghosted body casts a ghosted pool. Without this a see-through part sits
   * on a full-strength shadow, which reads as a solid part you have merely
   * tinted — the seat has to go translucent with the thing that seats.
   */
  ghost: boolean;
}

function useInstancePools(instances: readonly SceneInstance[]): {
  pools: InstancePool[];
  floor: number;
} {
  return useMemo(() => {
    const pools: InstancePool[] = [];
    let floor = 0;
    for (const inst of instances) {
      if (!isDrawn(inst)) continue;
      const geom = inst.geometry?.surface;
      if (!geom) continue;
      geom.computeBoundingBox();
      const local = geom.boundingBox;
      if (!local) continue;
      const pos = new Vector3(...inst.transform.position);
      const quat = new Quaternion(...inst.transform.quaternion);
      const mat = new Matrix4().compose(pos, quat, new Vector3(1, 1, 1));
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < 8; i += 1) {
        const c = new Vector3(
          i & 1 ? local.max.x : local.min.x,
          i & 2 ? local.max.y : local.min.y,
          i & 4 ? local.max.z : local.min.z,
        ).applyMatrix4(mat);
        minX = Math.min(minX, c.x);
        maxX = Math.max(maxX, c.x);
        minZ = Math.min(minZ, c.z);
        maxZ = Math.max(maxZ, c.z);
        floor = Math.min(floor, c.y);
      }
      pools.push({
        id: inst.id,
        center: [(minX + maxX) / 2, (minZ + maxZ) / 2],
        size: [Math.max(maxX - minX, 1), Math.max(maxZ - minZ, 1)],
        ghost: inst.visibility === "ghost",
      });
    }
    return { pools, floor };
  }, [instances]);
}

/**
 * The balloon's receipt for the pose it just drew (MATE-OBS-3).
 *
 * Rendered INSIDE the `<Html>` portal, so its layout effect runs in the
 * balloon's own react-dom root, after that root has written the
 * `data-solved-*` attributes — and that root is only scheduled once the R3F
 * commit that moved the mesh has run. The acknowledgement is therefore proof
 * that every surface showing this instance's pose has been written.
 */
function PoseDrawnAck({
  instanceId,
  poseKey: key,
  onPoseDrawn,
}: {
  instanceId: string;
  poseKey: string;
  onPoseDrawn: NonNullable<AssemblySceneProps["onPoseDrawn"]>;
}) {
  useLayoutEffect(() => {
    onPoseDrawn(instanceId, key);
  }, [instanceId, key, onPoseDrawn]);
  // Unmount withdraws the receipt: a balloon that is gone shows no pose, so it
  // may not hold the verdict back (a hidden instance, a deleted one).
  useLayoutEffect(
    () => () => onPoseDrawn(instanceId, null),
    [instanceId, onPoseDrawn],
  );
  return null;
}

/** A drafting balloon — circled BOM item number, anchor mark when grounded. */
function Balloon({
  instance,
  selected,
  clashState,
  onSelect,
  onPoseDrawn,
}: {
  instance: SceneInstance;
  selected: boolean;
  clashState: ClashState;
  onSelect: () => void;
  onPoseDrawn: AssemblySceneProps["onPoseDrawn"];
}) {
  // Anchor at the top-centre of the instance's transformed bounds.
  const anchor = useMemo(() => {
    const geom = instance.geometry?.surface;
    const p = new Vector3(...instance.transform.position);
    if (geom) {
      geom.computeBoundingBox();
      const local = geom.boundingBox;
      if (local) {
        const c = local.getCenter(new Vector3());
        const top = new Vector3(c.x, local.max.y, c.z).applyQuaternion(
          new Quaternion(...instance.transform.quaternion),
        );
        return p.add(top).add(new Vector3(0, 6, 0));
      }
    }
    return p.add(new Vector3(0, 6, 0));
  }, [instance]);

  return (
    <Html position={anchor} center zIndexRange={[25, 5]}>
      <button
        type="button"
        onClick={onSelect}
        data-testid={`assembly-balloon-${instance.id}`}
        data-group-id={instance.groupId}
        data-component-id={componentId(instance)}
        // A press that closes the menu does not also select this.
        data-menu-surface
        data-pattern-copy={instance.patternCopy ? "true" : undefined}
        tabIndex={instance.patternCopy ? -1 : undefined}
        style={
          instance.patternCopy
            ? { opacity: 0, pointerEvents: "none" }
            : undefined
        }
        data-solved-x={instance.transform.position[0].toFixed(4)}
        data-solved-y={instance.transform.position[1].toFixed(4)}
        data-solved-z={instance.transform.position[2].toFixed(4)}
        // Scene-frame `x,y,z,w` — the orientation half of the same pose.
        data-solved-quat={instance.transform.quaternion
          .map((n) => n.toFixed(5))
          .join(",")}
        data-grounded={instance.grounded ? "true" : "false"}
        // `data-clashing` stays MEASURED-only; the third state is named
        // separately so no consumer can read "flagged" as "interferes".
        data-clashing={clashState === "clash" ? "true" : "false"}
        data-clash-state={clashState}
        aria-label={`${instance.name}${instance.grounded ? ", grounded" : ""}${
          clashState === "clash"
            ? ", interfering"
            : clashState === "unverified"
              ? // The schedule's own words, so the screen reader and the panel
                // agree: the kernel could not measure this pair.
                ", overlap unverified"
              : ""
        }`}
        className={[
          "flex h-6 w-6 items-center justify-center rounded-full border font-display text-2xs tabular-nums",
          "transition-colors duration-fast outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brass",
          selected
            ? "border-brass bg-brass text-carbide"
            : clashState === "clash"
              ? "border-flag bg-anvil text-flag hover:border-flag"
              : clashState === "unverified"
                ? // Dashed gauge ring — the schedule's UNVERIFIED stamp, drawn
                  // round. A broken line is the drafting idiom for "not
                  // established", and it reads as attention without alarm.
                  "border-dashed border-gauge bg-anvil text-gauge hover:border-mist hover:text-mist"
                : instance.grounded
                  ? "border-brass bg-anvil text-brass"
                  : "border-etch bg-anvil text-mist hover:border-brass hover:text-brass",
        ].join(" ")}
      >
        {/* Grounded wears the push-pin (Fusion's fixed-component glyph): the
            part is pinned to the bench, so Move is not offered for it. */}
        {instance.grounded ? <PinIcon size={12} /> : instance.balloon}
      </button>
      {onPoseDrawn ? (
        <PoseDrawnAck
          instanceId={instance.id}
          poseKey={poseKey(instance.transform)}
          onPoseDrawn={onPoseDrawn}
        />
      ) : null}
    </Html>
  );
}

const NONE_SELECTED: ReadonlySet<number> = new Set();
const NO_COMPONENTS: ReadonlySet<string> = new Set();
/** A Concentric side picked by its round face, not by a rim. */
const isCylinderPick = (pick: Extract<MatePick, { kind: "axis" }>) =>
  pick.signature.subshape_type === "face";

export function AssemblyScene({
  instances,
  reducedMotion,
  selectedInstanceId,
  onSelectInstance,
  overlaysByInstance,
  clashingInstanceIds,
  unverifiedInstanceIds,
  onPoseDrawn,
  bodiesPickable = true,
  seeThrough = NO_COMPONENTS,
  onBodyPress,
}: AssemblySceneProps) {
  const { pools, floor } = useInstancePools(instances);
  const tool = useMateAuthoringStore((s) => s.tool);
  const picks = useMateAuthoringStore((s) => s.picks);
  const pickMateFace = useMateAuthoringStore((s) => s.pickFace);
  const pickAxis = useMateAuthoringStore((s) => s.pickAxis);
  const pickInstance = useMateAuthoringStore((s) => s.pickInstance);
  const pickOrigin = useMateAuthoringStore((s) => s.pickOrigin);
  // The pattern dialog's edge pick (ASM-A3) takes over the axis overlay; the
  // mirror dialog's plane pick (ASM-MIRROR-COMPONENT) the face overlay.
  const patternPick = usePatternPickStore((s) => s.picking);
  const pickPatternEdge = usePatternPickStore((s) => s.pickEdge);
  const pickMirrorFace = usePatternPickStore((s) => s.pickFace);
  // Insert fastener picks round rims, any number of them.
  const fastening = useFastenerPickStore((s) => s.active);
  const fastenerHoles = useFastenerPickStore((s) => s.holes);
  const toggleHole = useFastenerPickStore((s) => s.toggleHole);
  const pickFace = useCallback(
    (instanceId: string, index: number, signature: PlanarFaceSignature) =>
      patternPick === "plane"
        ? pickMirrorFace(instanceId, signature)
        : pickMateFace(instanceId, index, signature),
    [patternPick, pickMirrorFace, pickMateFace],
  );

  // Distance / angle pick two planar faces like coincident, so they reuse the
  // face overlay; concentric picks circular-edge axes; lock picks the body.
  const overlayTool: "coincident" | "concentric" | null =
    patternPick === "plane"
      ? "coincident"
      : patternPick !== null || fastening || tool === "concentric"
        ? "concentric"
        : tool !== null && tool !== "lock" && tool !== "joint"
          ? "coincident"
          : null;

  /**
   * The mate entity under the pointer, ACROSS instances — one pointer, one
   * answer. Held here rather than per overlay because the overlays are
   * siblings: two of them holding independent hover state can both believe
   * they are hovered while React tears the shared QA stamp between them (see
   * `InstanceMateOverlayProps.hovered`).
   */
  const [mateHover, setMateHover] = useState<{
    instanceId: string;
    index: number;
    /** `index` is a cylindrical face, not an edge (Concentric). */
    cylinder?: boolean;
  } | null>(null);
  /**
   * An entity of one instance was addressed, or left (null). Leaving is scoped
   * to that instance and kind: crossing from one to the next fires the old
   * one's "left" after the new one's "entered", and an unguarded clear would
   * drop the live hover the pointer just reached.
   */
  const hoverMate = (
    instanceId: string,
    index: number | null,
    cylinder = false,
  ) =>
    setMateHover((current) =>
      index !== null
        ? { instanceId, index, cylinder }
        : current?.instanceId === instanceId &&
            (current.cylinder ?? false) === cylinder
          ? null
          : current,
    );
  const hoveredIndex = (instanceId: string, cylinder: boolean) =>
    mateHover?.instanceId === instanceId &&
    (mateHover.cylinder ?? false) === cylinder
      ? mateHover.index
      : null;

  // Drop a stale hover when the offered set changes out from under it.
  useEffect(() => {
    setMateHover(null);
  }, [overlayTool, overlaysByInstance]);

  /** QA hook: which instance + entity the armed mate pick is addressing. */
  useViewportPickStamp(
    "matePickHover",
    overlayTool === null || mateHover === null
      ? null
      : `${mateHover.instanceId}:${mateHover.cylinder ? "face-" : ""}${mateHover.index}`,
  );

  // ——— MATE-1: THE COLUMN UNDER THE CURSOR ————————————————————————————————
  //
  // The face hit-test lives HERE, not in each `InstanceMateOverlay`, because
  // the thing being resolved is not per-instance: a buried face is an entry in
  // the list of faces the ray crosses, and only the scene sees that list. See
  // `mateDepthStack.ts` for the measurements that forced the move.
  const setColumnEntries = useMateColumnStore((s) => s.setEntries);
  const setColumnCommit = useMateColumnStore((s) => s.setCommit);
  const setAddressing = useMateColumnStore((s) => s.setAddressing);
  const clearColumn = useMateColumnStore((s) => s.clear);

  /** Instances offering pickable faces right now, by id. */
  const offeredFaces = useMemo(() => {
    const byInstance = new Map<
      string,
      Map<number, PlanarFaceSignature & { label: string }>
    >();
    if (overlayTool !== "coincident") return byInstance;
    for (const inst of instances) {
      if (!isDrawn(inst)) continue;
      const overlay = overlaysByInstance.get(inst.id);
      if (overlay === undefined) continue;
      const faces = new Map<number, PlanarFaceSignature & { label: string }>();
      for (const face of overlay.faces) {
        if (!isPickableFace(face)) continue;
        faces.set(face.index, {
          ...face.signature,
          label: faceLabel(face.index, face.signature),
        });
      }
      byInstance.set(inst.id, faces);
    }
    return byInstance;
  }, [instances, overlaysByInstance, overlayTool]);

  /** Instance display names, for the column strip's rows. */
  const instanceNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const inst of instances) names.set(inst.id, inst.name);
    return names;
  }, [instances]);

  /** Resolve one pointer event's intersections into the ordered column. */
  const columnOf = useCallback(
    (hits: readonly DepthHit[]): MateColumnEntry[] =>
      mateDepthStack(
        hits,
        (instanceId, faceIndex) =>
          offeredFaces.get(instanceId)?.has(faceIndex) === true,
      ).map((candidate) => {
        const signature = offeredFaces
          .get(candidate.instanceId)
          ?.get(candidate.faceIndex);
        const c = signature?.centroid;
        const round = (n: number) => Math.round(n * 10) / 10;
        return {
          ...candidate,
          instanceName:
            instanceNames.get(candidate.instanceId) ?? "Unnamed instance",
          faceLabel: signature?.label ?? "",
          centroidLabel:
            c === undefined
              ? ""
              : `${round(c.x)}, ${round(c.y)}, ${round(c.z)}`,
        };
      }),
    [offeredFaces, instanceNames],
  );

  /** Commit one column entry as this mate's pick. */
  const commitEntry = useCallback(
    (entry: MateColumnEntry) => {
      const signature = offeredFaces
        .get(entry.instanceId)
        ?.get(entry.faceIndex);
      if (signature === undefined) return;
      pickFace(entry.instanceId, entry.faceIndex, signature);
    },
    [offeredFaces, pickFace],
  );

  // Publish the commit path only while a face tool is armed — the strip draws
  // nothing without it, so a stale column can never be actionable.
  useEffect(() => {
    if (overlayTool !== "coincident") {
      setColumnCommit(null);
      clearColumn();
      return;
    }
    setColumnCommit(commitEntry);
    return () => setColumnCommit(null);
  }, [overlayTool, commitEntry, setColumnCommit, clearColumn]);

  // A new pick, or a changed offer, makes any held column stale.
  useEffect(() => {
    clearColumn();
    setMateHover(null);
  }, [picks, offeredFaces, clearColumn]);

  /**
   * WHAT THE PICK IS AIMED AT, from the store — not from a second copy here.
   *
   * The highlight and the `data-mate-pick-hover` stamp both read this, and so
   * does the commit, which is the property that closes the measured
   * hover-says-one-thing-click-does-another defect: there is one answer and
   * three readers, rather than three derivations that can disagree. Reading it
   * from the store rather than mirroring it is also what makes the strip's own
   * hover work — a row sets the depth, and the face lights in the scene.
   */
  const aimedAt = useMateColumnStore(activeEntry);
  useEffect(() => {
    if (overlayTool !== "coincident") return;
    setMateHover(
      aimedAt === null
        ? null
        : { instanceId: aimedAt.instanceId, index: aimedAt.faceIndex },
    );
  }, [overlayTool, aimedAt]);

  const onSurfaceMove = useCallback(
    (_ordinal: number | null, event: { intersections: DepthHit[] }) => {
      setColumnEntries(columnOf(event.intersections));
      setAddressing(true);
    },
    [columnOf, setColumnEntries, setAddressing],
  );

  /**
   * The pointer left the geometry. AIM clears — so the highlight and the stamp
   * both go quiet, which is what `pick-affordance.spec.ts` pins — but the
   * COLUMN does not: the strip is the affordance, and one that vanishes as you
   * reach for it cannot be used.
   */
  const onSurfaceOut = useCallback(() => setAddressing(false), [setAddressing]);

  const onSurfaceClick = useCallback(
    (
      _ordinal: number | null,
      event: { intersections: DepthHit[]; stopPropagation: () => void },
    ) => {
      // ALWAYS stop, even when nothing resolves: r3f dispatches the click to
      // every struck object near → far, and this scene now offers one hit per
      // FACE, so without it a single click would run this handler once per face
      // the ray crosses and collect a whole mate pair from one press.
      event.stopPropagation();
      const column = columnOf(event.intersections);
      if (column.length === 0) return;
      setColumnEntries(column);
      setAddressing(true);
      const active = activeEntry(useMateColumnStore.getState());
      if (active !== null) commitEntry(active);
    },
    [columnOf, setColumnEntries, setAddressing, commitEntry],
  );

  /** Measured clash wins over unverified; both are separate from rest. */
  const clashStateOf = (instanceId: string): ClashState =>
    clashingInstanceIds.has(instanceId)
      ? "clash"
      : unverifiedInstanceIds.has(instanceId)
        ? "unverified"
        : "none";

  /** The face/edge indices picked, by instance (overlay highlight). */
  const selectedPicks = useMemo(() => {
    const byInstance = new Map<string, Set<number>>();
    const add = (instanceId: string, index: number) => {
      const set = byInstance.get(instanceId) ?? new Set<number>();
      byInstance.set(instanceId, set.add(index));
    };
    for (const pick of picks) {
      if (pick.kind === "face") add(pick.instanceId, pick.faceIndex);
      else if (pick.kind === "axis" && !isCylinderPick(pick))
        add(pick.instanceId, pick.index);
    }
    for (const hole of fastenerHoles) add(hole.instanceId, hole.index);
    return byInstance;
  }, [picks, fastenerHoles]);
  /** The cylindrical face picked on an instance: a face index, kept apart from
   * the edges'. */
  const selectedCylinder = (instanceId: string): number | null => {
    const pick = picks.find((p) => p.instanceId === instanceId);
    return pick?.kind === "axis" && isCylinderPick(pick) ? pick.index : null;
  };

  return (
    <group>
      {/* Per-instance contact pools — each part seated on the bench floor. */}
      {pools.map((pool) => (
        <mesh
          key={`sh-${pool.id}`}
          position={[pool.center[0], floor - 0.02, pool.center[1]]}
          scale={[
            pool.size[0] * SHADOW_FACTOR,
            pool.size[1] * SHADOW_FACTOR,
            1,
          ]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial
            color={viewport.groundShadow}
            map={groundShadowTexture()}
            transparent
            opacity={
              pool.ghost
                ? viewport.groundShadowOpacity *
                  assemblyTokens.ghost.surfaceOpacity
                : viewport.groundShadowOpacity
            }
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      ))}

      {instances.map((inst) =>
        inst.geometry && isDrawn(inst) ? (
          <InstanceMesh
            key={inst.id}
            geometry={inst.geometry}
            transform={inst.transform}
            selected={selectedInstanceId === componentId(inst)}
            clashing={clashingInstanceIds.has(inst.id)}
            unverified={unverifiedInstanceIds.has(inst.id)}
            ghost={
              inst.visibility === "ghost" || seeThrough.has(componentId(inst))
            }
            tint={inst.tint ?? null}
            faceTints={inst.faceTints ?? null}
            looks={inst.looks ?? null}
            reducedMotion={reducedMotion}
            componentId={componentId(inst)}
            onSelect={
              bodiesPickable
                ? (event) => {
                    if (tool === "lock") pickInstance(componentId(inst));
                    else if (onBodyPress?.(inst.id, event) !== true) {
                      onSelectInstance(componentId(inst));
                    }
                  }
                : undefined
            }
          />
        ) : null,
      )}

      {/*
        THE MATE FACE HIT-TEST (MATE-1). One surface per instance, all reporting
        into ONE column resolver — `column` makes each mesh report every face the
        ray pierces rather than only the nearest, and `pickId` is what lets the
        resolver say which instance each hit belongs to.
      */}
      {overlayTool === "coincident"
        ? instances.map((inst) =>
            inst.geometry && isDrawn(inst) ? (
              <group
                key={`pick-${inst.id}`}
                position={inst.transform.position}
                quaternion={inst.transform.quaternion}
              >
                <PickSurface
                  geometry={inst.geometry.surface}
                  column
                  pickId={inst.id}
                  accepts={(ordinal) =>
                    ordinal !== null &&
                    offeredFaces.get(inst.id)?.has(ordinal) === true
                  }
                  onMove={onSurfaceMove}
                  onOut={onSurfaceOut}
                  onClick={onSurfaceClick}
                />
              </group>
            ) : null,
          )
        : null}

      {/* Joint origins: the hovered face's snap points (Fusion's Joint). */}
      {tool === "joint" && picks.length < 2 ? (
        <JointOriginLayer
          instances={instances.filter(isDrawn)}
          overlaysByInstance={overlaysByInstance}
          picked={picks.flatMap((p) => (p.kind === "origin" ? [p.origin] : []))}
          onPick={pickOrigin}
        />
      ) : null}

      {overlayTool
        ? instances.map((inst) => {
            const overlay = overlaysByInstance.get(inst.id) ?? null;
            if (!inst.geometry || !isDrawn(inst)) return null;
            if (seeThrough.has(componentId(inst))) return null;
            return (
              <InstanceMateOverlay
                key={`ov-${inst.id}`}
                instanceId={inst.id}
                transform={inst.transform}
                // The instance's own drawn mesh IS the mate face hit-test
                // (SEL-4). Same `loadGlbGeometry` parser as the part scene, so
                // it carries the same B-rep face partition.
                geometry={inst.geometry.surface}
                tool={overlayTool}
                overlay={overlay}
                selected={selectedPicks.get(inst.id) ?? NONE_SELECTED}
                hovered={hoveredIndex(inst.id, false)}
                onHover={(index) => hoverMate(inst.id, index)}
                onPickFace={(index, signature) =>
                  pickFace(inst.id, index, signature)
                }
                onPickAxis={(index, signature) =>
                  patternPick !== null
                    ? pickPatternEdge(inst.id, signature)
                    : fastening
                      ? toggleHole(inst.id, index, signature)
                      : pickAxis(inst.id, index, signature)
                }
                straightEdges={patternPick === "axis"}
                // Only Concentric takes a round face; picking holes for fasteners
                // and pattern edges is about the rims.
                {...(patternPick === null && !fastening && tool === "concentric"
                  ? {
                      cylinders: {
                        hovered: hoveredIndex(inst.id, true),
                        selected: selectedCylinder(inst.id),
                        onHover: (index: number | null) =>
                          hoverMate(inst.id, index, true),
                        onPick: (index: number, signature: AxisCylinder) =>
                          pickAxis(inst.id, index, signature),
                      },
                    }
                  : {})}
              />
            );
          })
        : null}

      {instances.filter(isDrawn).map((inst) => (
        <Balloon
          key={`b-${inst.id}`}
          instance={inst}
          selected={selectedInstanceId === componentId(inst)}
          clashState={clashStateOf(inst.id)}
          onPoseDrawn={onPoseDrawn}
          onSelect={() =>
            tool === "lock"
              ? pickInstance(componentId(inst))
              : onSelectInstance(componentId(inst))
          }
        />
      ))}
    </group>
  );
}
