/**
 * The SECTION CAP (benchmark 2026-12, item 11): solid material where the
 * section plane cuts the body, so a cut part reads as a cut part and not as
 * hollow shells — Fusion's Section Analysis and SolidWorks' Section View both
 * draw it.
 *
 * The stencil cap, as three.js's own `webgl_clipping_stencil` draws it:
 *
 *   1. The body's triangles are drawn twice into the STENCIL only, clipped by
 *      the section plane, with no depth test: back faces add one, front faces
 *      take one away. Along any view ray, a closed solid's remainder counts
 *      non-zero exactly where the ray crosses the plane inside material.
 *   2. A quad on the plane is drawn where the stencil is non-zero (and resets
 *      it), with depth, so the body drawn after it hides it from behind.
 *
 * Both run BEFORE the body (negative `renderOrder`), which is what lets the
 * body's own depth test settle what is in front. A hidden or ghosted body's
 * faces take no part (their draw groups get an invisible material), so a body
 * you switched off leaves no cap floating where it was.
 *
 * The stencil passes and the cap have no raycast of their own. The BODY's
 * raycast answers for the cut face (`sectionCapHit.ts`): it is solid, so it
 * hides what is behind it from every pick, and it is no B-rep face, so it
 * cannot be picked itself.
 *
 * The body is clipped a hair inside the plane the cap is drawn on
 * (`ScenePlane.clearance`), so a body face lying exactly on the plane is gone
 * rather than fighting the cap for the same depth.
 */
import { section } from "@loft/design/tokens";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  BackSide,
  type BufferGeometry,
  CanvasTexture,
  DecrementWrapStencilOp,
  DoubleSide,
  FrontSide,
  IncrementWrapStencilOp,
  type Material,
  Matrix4,
  MeshBasicMaterial,
  NotEqualStencilFunc,
  AlwaysStencilFunc,
  type Plane,
  Quaternion,
  RepeatWrapping,
  ReplaceStencilOp,
  SRGBColorSpace,
  Vector3,
} from "three";

import {
  CAP_NAME,
  HATCH_LINE_PX,
  HATCH_TILE_MM,
  HATCH_TILE_PX,
} from "./capHatch";
import { clipRayToKept, type ScenePlane } from "./sectionView";

/** Draw-order slots: stencil passes, then the cap, then everything else (0). */
const STENCIL_ORDER = -3;
const CAP_ORDER = -2;

const NO_RAYCAST = () => null;

/** The cap's 45° hatch tile, painted once from the tokens. */
let hatchTexture: CanvasTexture | null = null;
function capHatch(): CanvasTexture | null {
  if (hatchTexture !== null) return hatchTexture;
  if (typeof document === "undefined") return null;
  const size = HATCH_TILE_PX;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx === null) return null;
  ctx.fillStyle = section.capFill;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = section.capHatch;
  ctx.lineWidth = HATCH_LINE_PX;
  const pitch = section.hatchPitchPx;
  ctx.beginPath();
  for (let k = -size; k <= size * 2; k += pitch) {
    ctx.moveTo(k, 0);
    ctx.lineTo(k - size, size);
  }
  ctx.stroke();
  hatchTexture = new CanvasTexture(canvas);
  hatchTexture.wrapS = RepeatWrapping;
  hatchTexture.wrapT = RepeatWrapping;
  hatchTexture.colorSpace = SRGBColorSpace;
  return hatchTexture;
}

function stencilMaterial(clip: Plane, back: boolean): MeshBasicMaterial {
  const op = back ? IncrementWrapStencilOp : DecrementWrapStencilOp;
  return new MeshBasicMaterial({
    side: back ? BackSide : FrontSide,
    clippingPlanes: [clip],
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
    stencilWrite: true,
    stencilFunc: AlwaysStencilFunc,
    stencilFail: op,
    stencilZFail: op,
    stencilZPass: op,
  });
}

export interface SectionCapProps {
  geometry: BufferGeometry;
  /** The three.js clip plane the body's materials carry. */
  clip: Plane;
  /** The same plane, as a point and the removed side's normal. */
  plane: ScenePlane;
  /**
   * Whether the body is split into draw groups whose slot 2 (ghost) and 3
   * (hidden) must take no part (`ModelMesh`'s fixed slot order).
   */
  grouped: boolean;
  /**
   * Narrow the pointer's rays to the cut model. One body in the scene does
   * (`ModelMesh`'s, not a preview's): two would each restore the other's.
   */
  picks: boolean;
}

/**
 * Pick the CUT model: while the section is on, every pointer ray is narrowed
 * to the kept half-space before r3f raycasts the scene (`clipRayToKept`), so
 * a click through the removed half lands on the material the user can see,
 * never on a face the section cut away or one behind the cut face. The ray itself is
 * untouched, so every consumer's distances read as they do without a section.
 * Restored exactly when the section goes off.
 */
function useSectionPickClip(clip: Plane, picks: boolean): void {
  const get = useThree((state) => state.get);
  const setEvents = useThree((state) => state.setEvents);
  useEffect(() => {
    if (!picks) return;
    const raycaster = get().raycaster;
    const previous = get().events.compute;
    const near = raycaster.near;
    const far = raycaster.far;
    setEvents({
      compute: (event, state, previousRoot) => {
        state.raycaster.near = near;
        state.raycaster.far = far;
        if (previous !== undefined) previous(event, state, previousRoot);
        else {
          state.pointer.set(
            (event.offsetX / state.size.width) * 2 - 1,
            -(event.offsetY / state.size.height) * 2 + 1,
          );
          state.raycaster.setFromCamera(state.pointer, state.camera);
        }
        clipRayToKept(clip, state.raycaster.ray, state.raycaster);
      },
    });
    return () => {
      raycaster.near = near;
      raycaster.far = far;
      setEvents({ compute: previous });
    };
  }, [clip, picks, get, setEvents]);
}

export function SectionCap({
  geometry,
  clip,
  plane,
  grouped,
  picks,
}: SectionCapProps) {
  useSectionPickClip(clip, picks);
  const materials = useMemo(() => {
    const back = stencilMaterial(clip, true);
    const front = stencilMaterial(clip, false);
    const skip = new MeshBasicMaterial({ visible: false });
    const hatch = capHatch();
    const cap = new MeshBasicMaterial({
      color: hatch === null ? section.capFill : "#ffffff",
      map: hatch,
      side: DoubleSide,
      toneMapped: false,
      stencilWrite: true,
      stencilRef: 0,
      stencilFunc: NotEqualStencilFunc,
      stencilFail: ReplaceStencilOp,
      stencilZFail: ReplaceStencilOp,
      stencilZPass: ReplaceStencilOp,
    });
    return { back, front, skip, cap };
  }, [clip]);
  useEffect(
    () => () => {
      materials.back.dispose();
      materials.front.dispose();
      materials.skip.dispose();
      materials.cap.dispose();
    },
    [materials],
  );

  // A quad wide enough to cover every cut through the body, centred on the
  // body's projection onto the plane and oriented to it.
  const cap = useMemo(() => {
    if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
    const sphere = geometry.boundingSphere;
    const centre = sphere?.center.clone() ?? new Vector3();
    const radius = Math.max(sphere?.radius ?? 1, 1);
    const normal = new Vector3(...plane.normal).normalize();
    const point = new Vector3(...plane.point);
    // Project the body's centre onto the plane.
    centre.sub(
      normal.clone().multiplyScalar(centre.clone().sub(point).dot(normal)),
    );
    const helper =
      Math.abs(normal.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
    const u = new Vector3().crossVectors(helper, normal).normalize();
    const v = new Vector3().crossVectors(normal, u);
    const quaternion = new Quaternion().setFromRotationMatrix(
      new Matrix4().makeBasis(u, v, normal),
    );
    const size = radius * 2.2;
    return { position: centre, quaternion, size, repeat: size / HATCH_TILE_MM };
  }, [geometry, plane]);

  useEffect(() => {
    const map = materials.cap.map;
    if (map === null) return;
    map.repeat.set(cap.repeat, cap.repeat);
    map.needsUpdate = true;
  }, [materials, cap]);

  const stencilMaterials = (pass: Material): Material | Material[] =>
    grouped
      ? // The last three are the see-through faces of the realistic style.
        [pass, pass, materials.skip, materials.skip, pass, pass, pass, pass]
      : pass;

  return (
    <group name="section-cap-layer">
      <mesh
        geometry={geometry}
        material={stencilMaterials(materials.back)}
        renderOrder={STENCIL_ORDER}
        raycast={NO_RAYCAST}
      />
      <mesh
        geometry={geometry}
        material={stencilMaterials(materials.front)}
        renderOrder={STENCIL_ORDER}
        raycast={NO_RAYCAST}
      />
      <mesh
        name={CAP_NAME}
        position={cap.position}
        quaternion={cap.quaternion}
        material={materials.cap}
        renderOrder={CAP_ORDER}
        raycast={NO_RAYCAST}
        onAfterRender={(renderer) => renderer.clearStencil()}
      >
        <planeGeometry args={[cap.size, cap.size]} />
      </mesh>
    </group>
  );
}
