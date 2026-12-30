/**
 * The realistic style's material: three's metallic-roughness PBR, lit by the
 * studio, reading each face's look from the mesh (`lookSurface.ts`).
 *
 * GRAIN. The mesh has no texture coordinates. Each point knows where it is in
 * its own body in millimeters, so a photo is laid on from the three sides of the
 * body at its real size (box mapping, blended across a round), and end grain,
 * plies, brush marks and cast skin are worked out from the same place. Marks
 * finer than a pixel fade out instead of shimmering.
 *
 * READING THE SHAPE COMES FIRST. A highlighted face keeps the shaded style's
 * matcap and tint, laid over the look at `mark`: a pick on black rubber or on
 * brass is as plain as on gray.
 *
 * COLOR. The tone curve is Khronos' PBR Neutral, which leaves a base color as it
 * was chosen up to the highlights, so the color on screen is the color a STEP
 * export carries.
 */
import {
  type Camera,
  Color,
  Euler,
  MeshStandardMaterial,
  type Texture,
  Vector4,
  type WebGLRenderer,
} from "three";

import { EDGE_CLEARANCE } from "../edgeClearance";
import { studioMatcap } from "../studioMatcap";
import {
  grainUniform,
  LOOK_GRAIN,
  LOOK_TONE,
  surfaceUniform,
} from "./lookGrain";
import { lookTextureUniform } from "./lookTextures";
import { studioEnvironment, turnStudio } from "./studio";

const VERTEX_DECLARATIONS = /* glsl */ `
attribute vec3 lookPosition;
attribute vec4 lookNormal;
attribute vec4 lookColor;
attribute vec4 lookParams;
varying vec3 vLookPosition;
varying vec3 vLookNormal;
flat varying vec4 vLookColor;
flat varying vec4 vLookParams;
`;

const VERTEX_BODY = /* glsl */ `
vLookPosition = lookPosition;
vLookNormal = lookNormal.xyz;
vLookColor = vec4(mix(pow(lookColor.rgb * 0.9478672986 + 0.0521327014, vec3(2.4)),
  lookColor.rgb * 0.0773993808, vec3(lessThanEqual(lookColor.rgb, vec3(0.04045)))), lookColor.a);
vLookParams = lookParams;
`;

const FRAGMENT_DECLARATIONS = /* glsl */ `
${LOOK_GRAIN}
${LOOK_TONE}
uniform sampler2D uLookMatcap;
uniform vec4 uLookMark;
varying vec3 vLookPosition;
varying vec3 vLookNormal;
flat varying vec4 vLookColor;
flat varying vec4 vLookParams;

// The surface's own relief, from how its height changes across the screen.
vec3 lookRelief(vec3 surf, vec3 n, float height, float face) {
  vec3 sx = dFdx(surf), sy = dFdy(surf);
  float hx = dFdx(height), hy = dFdy(height);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  vec3 grad = sign(det) * (hx * r1 + hy * r2);
  // At a grazing angle the slope runs away; hold it.
  float slope = length(grad), limit = abs(det) * 0.5;
  if (slope > limit) grad *= limit / slope;
  return normalize(abs(det) * n - grad);
}
`;

const FRAGMENT_COLOR = /* glsl */ `
LookGrain look = lookGrain(int(vLookParams.z + 0.5), vLookPosition, vLookNormal,
  dFdx(vLookPosition), dFdy(vLookPosition));
diffuseColor.rgb = vLookColor.rgb * look.tint;
`;

const FRAGMENT_NORMAL = /* glsl */ `
if (look.height != 0.0 || uLookSurface[int(vLookParams.z + 0.5)].w > 0.5) {
  normal = lookRelief(- vViewPosition, normal, look.height, faceDirection);
}
`;

const FRAGMENT_OUTPUT = /* glsl */ `
#ifdef LOOK_CLEAR
  // Glass: its body tints what is behind it, its reflections do not fade.
  float edgeOn = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
  float shine = clamp(max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b)) - 0.03, 0.0, 1.0);
  diffuseColor.a = clamp(vLookColor.a + edgeOn * 0.4 + shine * 0.55, 0.0, 0.94);
  // A ghosted body is even all over, as it is shaded.
  if (opacity < 1.0) diffuseColor.a = opacity * min(1.0, vLookColor.a + 0.3);
#endif
#include <opaque_fragment>
gl_FragColor.rgb = lookTone(gl_FragColor.rgb);
if (uLookMark.a > 0.0) {
  vec3 viewDir = normalize(vViewPosition);
  vec3 mx = normalize(vec3(viewDir.z, 0.0, - viewDir.x));
  vec3 my = cross(viewDir, mx);
  vec3 flatNormal = normalize(vNormal) * faceDirection;
  vec2 muv = vec2(dot(mx, flatNormal), dot(my, flatNormal)) * 0.495 + 0.5;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, texture2D(uLookMatcap, muv).rgb * uLookMark.rgb, uLookMark.a);
  gl_FragColor.a = max(gl_FragColor.a, uLookMark.a * 0.8);
}
`;

/** The studio turns with the viewer, so the key light stays over the left
 * shoulder and no side of a part is ever the dark one. One for every material. */
const studioTurn = new Euler();

export class LookMaterial extends MeshStandardMaterial {
  /** The highlight laid over the look: its tint, and how much of it. */
  private readonly mark = { value: new Vector4(1, 1, 1, 0) };

  constructor(readonly clear: boolean) {
    super({
      ...EDGE_CLEARANCE,
      toneMapped: false,
      transparent: clear,
      depthWrite: !clear,
    });
    if (clear) this.defines = { ...this.defines, LOOK_CLEAR: "" };
    this.envMapRotation = studioTurn;
    this.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        uLookTextures: lookTextureUniform,
        uLookSurface: surfaceUniform,
        uLookGrain: grainUniform,
        uLookMatcap: { value: studioMatcap() },
        uLookMark: this.mark,
      });
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>\n${VERTEX_DECLARATIONS}`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>\n${VERTEX_BODY}`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>\n${FRAGMENT_DECLARATIONS}`,
        )
        .replace("#include <color_fragment>", FRAGMENT_COLOR)
        .replace(
          "#include <roughnessmap_fragment>",
          "float roughnessFactor = clamp(vLookParams.y / 255.0 * look.rough, 0.03, 1.0);",
        )
        .replace(
          "#include <metalnessmap_fragment>",
          "float metalnessFactor = vLookParams.x / 255.0;",
        )
        .replace("#include <normal_fragment_maps>", FRAGMENT_NORMAL)
        .replace("#include <opaque_fragment>", FRAGMENT_OUTPUT);
    };
  }

  override customProgramCacheKey(): string {
    return this.clear ? "loft-look-clear" : "loft-look";
  }

  override onBeforeRender(
    renderer: WebGLRenderer,
    _scene: unknown,
    camera: Camera,
  ): void {
    const room: Texture = studioEnvironment(renderer);
    if (this.envMap !== room) {
      this.envMap = room;
      this.needsUpdate = true;
    }
    turnStudio(studioTurn, camera);
  }

  /** Lay a highlight over the look; none draws the look as it is. */
  setMark(tint: string | null, amount = 0): void {
    if (tint === null) this.mark.value.w = 0;
    else {
      const color = new Color(tint);
      this.mark.value.set(color.r, color.g, color.b, amount);
    }
  }
}
