import { sketch } from "@loft/design/tokens";
import { Html } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";

import { Mesh } from "three";

import { isClick } from "../sketch/clickIntent";
import {
  planeToWorld,
  resolveSpecBasis,
  type DatumPlaneOption,
} from "../sketch/plane";
import { useSketchStore } from "../sketch/store";
import { bodyTakesRay } from "./sheetYield";
import { usePositionsGeometry } from "./sketchInk";
import {
  COPLANAR_DECAL,
  gestureOf,
  notePressStart,
  planeQuaternion,
  sheetEdgePositions,
} from "./sheetAnatomy";
import { NO_RAYCAST } from "./pickRaycast";

/**
 * AN AUTHORED DATUM PLANE, DRAWN (DATUM-PLANE-VISIBLE). An offset, angled or
 * midplane datum used to exist only as a tree row and a chip in the plane
 * picker; nothing in the viewport said where it was. Fusion 360 draws every
 * construction plane as a sized translucent sheet with its name, and so does
 * this: the same sheet anatomy and tokens as the origin sheets, centred on the
 * datum's own origin, at the same size.
 *
 * In the plane-pick step it is SELECTABLE exactly as an origin sheet is: hover
 * lights it, a click starts the sketch on it (a body seen through it takes the
 * click instead, `sheetYield.ts`). Elsewhere it is drawn but never takes the
 * pointer, so it cannot steal a pick aimed at the body behind it.
 */
export function DatumFeatureSheet({
  option,
  sizeMm,
  pickable,
}: {
  option: DatumPlaneOption;
  sizeMm: number;
  pickable: boolean;
}) {
  const choosePlaneSpec = useSketchStore((state) => state.choosePlaneSpec);
  const invalidate = useThree((state) => state.invalidate);
  const [hovered, setHovered] = useState(false);
  const lit = pickable && hovered;
  const basis = useMemo(() => resolveSpecBasis(option.spec), [option.spec]);
  const quaternion = useMemo(() => planeQuaternion(basis), [basis]);
  const edgePositions = useMemo(
    () => sheetEdgePositions(basis, sizeMm),
    [basis, sizeMm],
  );
  const edgeGeometry = usePositionsGeometry(edgePositions);
  const position: [number, number, number] = [
    basis.origin[0],
    basis.origin[1],
    basis.origin[2],
  ];
  // The name sits inside the sheet's near corner, as Fusion labels a plane.
  const labelAt = useMemo(
    () => planeToWorld(basis, { x: -sizeMm * 0.45, y: -sizeMm * 0.45 }),
    [basis, sizeMm],
  );

  useEffect(() => {
    if (!pickable) setHovered(false);
  }, [pickable]);
  useEffect(() => {
    invalidate();
  }, [lit, invalidate]);

  return (
    <group name={`datum-feature-sheet-${option.id}`}>
      <mesh
        position={position}
        quaternion={quaternion}
        // Always a function: r3f does not restore a prop that goes undefined.
        raycast={pickable ? Mesh.prototype.raycast : () => null}
        onPointerMove={
          pickable
            ? (e) => {
                // As an origin sheet does: the nearest sheet claims the hover,
                // and a body seen through it takes it instead.
                const mine = !bodyTakesRay(e);
                if (mine) e.stopPropagation();
                setHovered(mine);
              }
            : undefined
        }
        onPointerOut={pickable ? () => setHovered(false) : undefined}
        onPointerDown={pickable ? notePressStart : undefined}
        onClick={
          pickable
            ? (e) => {
                if (bodyTakesRay(e)) return;
                e.stopPropagation();
                if (isClick(gestureOf(e))) choosePlaneSpec(option.spec);
              }
            : undefined
        }
      >
        <planeGeometry args={[sizeMm, sizeMm]} />
        <meshBasicMaterial
          color={sketch.planeFill}
          transparent
          opacity={lit ? sketch.planeHoverFillOpacity : sketch.planeFillOpacity}
          depthWrite={false}
          side={2 /* DoubleSide */}
          {...COPLANAR_DECAL}
        />
      </mesh>
      <lineSegments
        geometry={edgeGeometry}
        frustumCulled={false}
        raycast={NO_RAYCAST}
      >
        <lineBasicMaterial
          color={lit ? sketch.planeHoverEdge : sketch.planeEdge}
          toneMapped={false}
        />
      </lineSegments>
      <Html
        position={labelAt}
        zIndexRange={[5, 0]}
        style={{ pointerEvents: "none" }}
      >
        <span
          data-testid={`datum-feature-label-${option.id}`}
          data-hovered={lit ? "true" : "false"}
          className="whitespace-nowrap font-data text-2xs tracking-[0.18em] text-gauge"
        >
          {option.name}
        </span>
      </Html>
    </group>
  );
}
