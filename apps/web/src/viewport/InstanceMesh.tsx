/**
 * One assembly instance: the SHARED part geometry drawn at this instance's
 * SOLVED transform. The transform is applied at render time over the shared
 * mesh (design §4 — never baked in), so N instances of a part are N of these
 * over one geometry.
 *
 * The signature moment — snap-on-solve: when a new mate re-solves the pose, the
 * instance TRANSITIONS from its previous place to the bolted one (a short
 * position lerp + orientation slerp) so "the parts snap together" is legible,
 * not a teleport. One deliberate motion; `prefers-reduced-motion` snaps
 * instantly. The loop stays allocation-free (reused target vectors) and drives
 * `frameloop="demand"` with `invalidate` only while moving.
 */
import { assembly as assemblyTokens, viewport } from "@loft/design/tokens";
import { type ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { type Group, MeshMatcapMaterial, Quaternion, Vector3 } from "three";

import type { SceneTransform } from "../assembly/placement";
import type { BodyMark } from "./AssemblyMenuProbe";
import { EDGE_CLEARANCE } from "./edgeClearance";
import { colouredSurface } from "./faceColours";
import { faceCount } from "./glbGeometry";
import { InstanceInk } from "./InstanceInk";
import type { MeshLooks } from "./looks/faceLooks";
import { useInstanceLooks } from "./looks/instanceLooks";
import { studioMatcap } from "./studioMatcap";
import type { InstanceGeometry } from "./useInstanceGeometries";

/** The tints of a part's coloured faces, and how many faces it has. */
export interface InstanceFaceTints {
  count: number;
  tints: ReadonlyMap<number, string>;
}

export interface InstanceMeshProps {
  geometry: InstanceGeometry;
  /** The SOLVED scene-space transform (target of the snap transition). */
  transform: SceneTransform;
  selected: boolean;
  /** MEASURED interference — edge + surface flush red. */
  clashing?: boolean;
  /**
   * Flagged by the last check as an UNMEASURABLE pair (the exact boolean
   * failed): cooled surface + lifted edges, never the alarm flush. The viewport
   * draws attention without asserting a measurement the kernel declined to
   * make — the DOM schedule and tree already say "Unverified" in these words.
   */
  unverified?: boolean;
  /**
   * GHOSTED (UI-W2): the middle stop of the per-instance opacity control. The
   * surface AND its B-rep edges go translucent at the product's established
   * ghost strengths (`assembly.ghost`), and the surface stops writing depth so
   * the instances BEHIND it actually show through — which is the whole point of
   * the stop ("see inside the assembly"). Still selectable and still solved:
   * ghosting is a view state, not a suppression.
   */
  ghost?: boolean;
  /** The part's appearance tint (APPEARANCE); null draws the default grey. */
  tint?: string | null;
  /** The part's coloured faces; over `tint`, which such a part has none of. */
  faceTints?: InstanceFaceTints | null;
  /** What the part is drawn as in the realistic display style. */
  looks?: MeshLooks | null;
  reducedMotion: boolean;
  /**
   * The component it belongs to, for the right-click menu's hit test. Absent
   * on a preview, which is not in the assembly yet.
   */
  componentId?: string;
  /** The placed part, for its name on hover. */
  instanceId?: string;
  /** A press on the body; the event carries the ray (a joint drag reads it). */
  onSelect?: (event: ThreeEvent<PointerEvent>) => void;
}

/** Below this squared scene-mm distance the snap is considered complete. */
const SNAP_EPSILON_SQ = 1e-4;

export function InstanceMesh({
  geometry,
  transform,
  selected,
  clashing = false,
  unverified = false,
  ghost = false,
  tint: appearanceTint = null,
  faceTints = null,
  looks = null,
  reducedMotion,
  componentId,
  instanceId,
  onSelect,
}: InstanceMeshProps) {
  const groupRef = useRef<Group>(null);
  const invalidate = useThree((s) => s.invalidate);

  // Reused animation targets — no per-frame allocation.
  const targetPos = useRef(new Vector3());
  const targetQuat = useRef(new Quaternion());
  const animating = useRef(false);
  const mounted = useRef(false);

  // The shared studio matcap — same "machined aluminum" as a lone part.
  const surfaceMaterial = useMemo(
    () => new MeshMatcapMaterial({ matcap: studioMatcap(), ...EDGE_CLEARANCE }),
    [],
  );
  useEffect(() => () => surfaceMaterial.dispose(), [surfaceMaterial]);

  // Tints numbered for another mesh of the part colour nothing.
  const surface = useMemo(
    () =>
      faceTints !== null && faceCount(geometry.surface) === faceTints.count
        ? colouredSurface(geometry.surface, faceTints.tints)
        : geometry.surface,
    [geometry, faceTints],
  );

  const realistic = useInstanceLooks(
    geometry.surface,
    looks,
    selected
      ? "selected"
      : clashing
        ? "clashing"
        : unverified
          ? "unverified"
          : "rest",
    ghost,
  );
  useEffect(() => invalidate(), [realistic, invalidate]);

  // The part workspace's edge ink (`EdgeInk`): dark at rest and when selected,
  // so the gold body still reads by its edges.
  const edgeInk = selected
    ? assemblyTokens.instanceEdge
    : clashing
      ? assemblyTokens.clash
      : unverified
        ? assemblyTokens.unverified
        : assemblyTokens.instanceEdge;

  // Selection cue: a warm surface tint (matcaps have no
  // emissive channel; the tint multiplies the studio sphere toward brass,
  // so the machined read is preserved — boldness stays on the snap).
  // A MEASURED interference flushes the body red instead — the alarm reads over
  // the rest state but yields to an explicit selection (the user's pick wins).
  // An UNMEASURABLE pair is COOLED and its edges lifted a step: attention, no
  // assertion (three states, one clash language, three surfaces).
  useEffect(() => {
    const tint = selected
      ? assemblyTokens.selectedTint
      : clashing
        ? assemblyTokens.clashTint
        : unverified
          ? assemblyTokens.unverifiedTint
          : (appearanceTint ?? assemblyTokens.restTint);
    surfaceMaterial.color.set(tint);
    // A cue colours the whole part, as it does over a single tint.
    surfaceMaterial.vertexColors =
      surface !== geometry.surface && !selected && !clashing && !unverified;
    // The opacity stop. `transparent` is part of the material's program key in
    // three, so flipping it needs an explicit recompile — without the
    // `needsUpdate` the first ghost renders opaque and the toggle looks broken.
    // Depth writing goes off with it so the bodies BEHIND a ghost draw through
    // it (a translucent surface that still writes depth occludes exactly what
    // you ghosted it to see).
    surfaceMaterial.transparent = ghost;
    surfaceMaterial.opacity = ghost ? assemblyTokens.ghost.surfaceOpacity : 1;
    surfaceMaterial.depthWrite = !ghost;
    surfaceMaterial.needsUpdate = true;
    invalidate();
  }, [
    selected,
    clashing,
    unverified,
    ghost,
    appearanceTint,
    surface,
    geometry,
    surfaceMaterial,
    invalidate,
  ]);

  // Adopt a new solved transform. First mount snaps to place (no fly-in from
  // the origin); later changes animate (unless reduced motion is requested).
  useEffect(() => {
    targetPos.current.set(...transform.position);
    targetQuat.current.set(...transform.quaternion);
    const group = groupRef.current;
    if (group === null) return;
    if (!mounted.current || reducedMotion) {
      group.position.copy(targetPos.current);
      group.quaternion.copy(targetQuat.current);
      mounted.current = true;
      animating.current = false;
    } else {
      animating.current = true;
    }
    invalidate();
  }, [transform, reducedMotion, invalidate]);

  useFrame(() => {
    if (!animating.current) return;
    const group = groupRef.current;
    if (group === null) return;
    group.position.lerp(targetPos.current, 0.22);
    group.quaternion.slerp(targetQuat.current, 0.22);
    if (group.position.distanceToSquared(targetPos.current) < SNAP_EPSILON_SQ) {
      group.position.copy(targetPos.current);
      group.quaternion.copy(targetQuat.current);
      animating.current = false;
    } else {
      invalidate();
    }
  });

  return (
    <group
      ref={groupRef}
      onPointerDown={
        onSelect
          ? (event) => {
              // The right button pans or opens the menu; it never selects.
              if (event.button !== 0) return;
              event.stopPropagation();
              onSelect(event);
            }
          : undefined
      }
    >
      <mesh
        geometry={realistic?.geometry ?? surface}
        material={realistic?.material ?? surfaceMaterial}
        userData={{ componentId, instanceId } satisfies BodyMark}
      />
      <InstanceInk
        geometry={geometry}
        color={edgeInk}
        widthPx={viewport.modelEdgeWidthPx}
        opacity={ghost ? assemblyTokens.ghost.edgeOpacity : 1}
      />
    </group>
  );
}
