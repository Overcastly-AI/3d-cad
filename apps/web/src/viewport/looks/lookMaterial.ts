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
import { surfaces } from "@loft/design/looks";
import {
  type Camera,
  Color,
  Euler,
  MeshStandardMaterial,
  type Texture,
  Vector3,
  Vector4,
  type WebGLRenderer,
} from "three";

import { EDGE_CLEARANCE } from "../edgeClearance";
import { studioMatcap } from "../studioMatcap";
import { SURFACE_KEYS } from "./lookSurface";
import { lookTextureUniform, useLookTextures } from "./lookTextures";
import { studioEnvironment } from "./studio";

const KIND = {
  smooth: 0,
  photo: 1,
  wood: 2,
  plies: 3,
  glued: 4,
  brushed: 5,
  pebbled: 6,
} as const;

const COUNT = SURFACE_KEYS.length;
/** Per surface: tile along, tile across, texture layer (-1: none), kind. */
const surfaceUniform = {
  value: SURFACE_KEYS.map((key) => {
    const { tile_mm, kind } = surfaces[key];
    return new Vector4(tile_mm?.[0] ?? 1, tile_mm?.[1] ?? 1, -1, KIND[kind]);
  }),
};
/** Per surface: strength, layer or pebble size in mm. */
const grainUniform = {
  value: SURFACE_KEYS.map((key) => {
    const { strength, layer_mm, size_mm } = surfaces[key];
    return new Vector4(strength ?? 0, layer_mm ?? size_mm ?? 0, 0, 0);
  }),
};
useLookTextures.subscribe(({ layers }) => {
  SURFACE_KEYS.forEach((key, i) => {
    const texture = surfaces[key].texture;
    const row = surfaceUniform.value[i];
    if (row !== undefined) {
      row.z = texture === undefined ? -1 : layers.indexOf(texture);
    }
  });
});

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
uniform mediump sampler2DArray uLookTextures;
uniform vec4 uLookSurface[${COUNT}];
uniform vec4 uLookGrain[${COUNT}];
uniform sampler2D uLookMatcap;
uniform vec4 uLookMark;
varying vec3 vLookPosition;
varying vec3 vLookNormal;
flat varying vec4 vLookColor;
flat varying vec4 vLookParams;

float lookHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float lookHash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float lookNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lookHash(i), lookHash(i + vec2(1, 0)), f.x),
    mix(lookHash(i + vec2(0, 1)), lookHash(i + vec2(1, 1)), f.x), f.y);
}
float lookNoise3(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(lookHash3(i), lookHash3(i + vec3(1, 0, 0)), f.x),
      mix(lookHash3(i + vec3(0, 1, 0)), lookHash3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(lookHash3(i + vec3(0, 0, 1)), lookHash3(i + vec3(1, 0, 1)), f.x),
      mix(lookHash3(i + vec3(0, 1, 1)), lookHash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// How much of a mark this size survives at this distance: 0 below a pixel.
float lookSeen(float size, float px) { return 1.0 - smoothstep(0.25, 0.75, px / size); }

// The photo at a place in mm; 1 is the look's own color.
vec3 lookPhoto(vec2 mm, vec2 dx, vec2 dy, vec4 s) {
  if (s.z < 0.0) return vec3(1.0);
  return textureGrad(uLookTextures, vec3(mm / s.xy, s.z), dx / s.xy, dy / s.xy).rgb * 2.0;
}
// Wood darkens toward red and lightens toward cream.
vec3 lookWood(float v) { return pow(vec3(max(v, 0.02)), vec3(0.82, 1.0, 1.22)); }

struct LookGrain { vec3 tint; float height; float rough; };

LookGrain lookGrain(int id) {
  LookGrain g = LookGrain(vec3(1.0), 0.0, 1.0);
  vec4 s = uLookSurface[id];
  int kind = int(s.w + 0.5);
  if (kind == 0) return g;
  vec4 d = uLookGrain[id];
  vec3 p = vLookPosition;
  vec3 dx = dFdx(p), dy = dFdy(p);
  float px = max(length(dx), length(dy));
  vec3 n = abs(normalize(vLookNormal));

  if (kind == 5) {
    // Brush marks along the body: long, thin, and of several widths.
    vec2 q = n.x > max(n.y, n.z) ? p.zy : vec2(p.x, n.y > n.z ? p.z : p.y);
    float marks = 0.0;
    marks += (lookNoise(vec2(q.x * 0.03, q.y * 4.0)) - 0.5) * lookSeen(0.25, px);
    marks += (lookNoise(vec2(q.x * 0.012, q.y * 1.1 + 40.0)) - 0.5) * 0.8 * lookSeen(0.9, px);
    marks += (lookNoise(vec2(q.x * 0.005, q.y * 0.28 + 90.0)) - 0.5) * 0.5 * lookSeen(3.5, px);
    g.tint = vec3(1.0 + marks * 0.22 * d.x);
    g.rough = 1.0 + marks * 0.7 * d.x;
    g.height = marks * 0.012 * d.x;
    return g;
  }
  if (kind == 6) {
    float a = lookNoise3(p / d.y) - 0.5;
    float b = lookNoise3(p / (d.y * 0.42) + 17.0) - 0.5;
    a *= lookSeen(d.y, px); b *= lookSeen(d.y * 0.42, px);
    float v = a + b * 0.6;
    g.tint = vec3(1.0 + v * 0.16 * d.x);
    g.height = v * d.y * 0.07 * d.x;
    g.rough = 1.0 - v * 0.2 * d.x;
    return g;
  }

  // A photo from the body's three sides, blended across a round.
  vec3 w = pow(n, vec3(12.0));
  w /= w.x + w.y + w.z;
  vec3 tint = vec3(0.0);
  if (w.z > 0.01) {
    vec2 m = p.xy;
    if (kind == 4) m += vec2(floor(p.y / d.y) * 311.0, 0.0);
    vec3 t = lookPhoto(m, dx.xy, dy.xy, s);
    if (kind != 1) t = lookWood(t.g);
    if (kind == 4) {
      float edge = abs(fract(p.y / d.y) - 0.5) * d.y;
      t *= 1.0 - 0.35 * smoothstep(d.y * 0.5 - max(0.6, px), d.y * 0.5, edge) * lookSeen(d.y, px);
      t *= 0.94 + 0.12 * lookHash(vec2(floor(p.y / d.y), 3.0));
    }
    tint += w.z * t;
  }
  if (w.y > 0.01) {
    vec3 t;
    if (kind == 3) {
      // The edge of a panel: its plies, every other one end on.
      float ply = p.z / d.y;
      float turn = mod(floor(ply), 2.0);
      float line = smoothstep(0.5 - max(0.08, px / d.y), 0.5, abs(fract(ply) - 0.5));
      t = vec3(mix(1.0, mix(1.06, 0.78, turn) * (1.0 - 0.3 * line), lookSeen(d.y, px)));
      t *= 0.94 + 0.12 * lookNoise(vec2(p.x * 0.05, floor(ply) * 7.0 + p.z * 1.5));
    } else {
      t = lookPhoto(p.xz + vec2(173.0, 97.0), dx.xz, dy.xz, s);
      if (kind != 1) t = lookWood(t.g);
    }
    tint += w.y * t;
  }
  if (w.x > 0.01) {
    vec3 t;
    if (kind == 1) t = lookPhoto(p.yz + vec2(59.0, 211.0), dx.yz, dy.yz, s);
    else if (kind == 3) {
      float ply = p.z / d.y;
      float turn = 1.0 - mod(floor(ply), 2.0);
      float line = smoothstep(0.5 - max(0.08, px / d.y), 0.5, abs(fract(ply) - 0.5));
      t = vec3(mix(1.0, mix(1.06, 0.78, turn) * (1.0 - 0.3 * line), lookSeen(d.y, px)));
      t *= 0.94 + 0.12 * lookNoise(vec2(p.y * 0.05, floor(ply) * 7.0 + p.z * 1.5));
    } else {
      // End grain: the growth rings of the log it was sawn from.
      vec2 log = p.yz;
      float ring = kind == 4 ? 4.0 : d.y;
      if (kind == 4) {
        float board = floor(p.y / d.y);
        log = vec2(lookHash(vec2(board, 9.0)) * 120.0 + p.z, mod(p.y, d.y));
      } else {
        log.x = mod(log.x, 640.0) - 260.0;
      }
      log += (vec2(lookNoise(p.yz * 0.03), lookNoise(p.zy * 0.03 + 9.0)) - 0.5) * 9.0;
      float r = length(log + vec2(0.0, 46.0)) / ring;
      float late = smoothstep(0.45, 0.95, fract(r)) * (1.0 - smoothstep(0.95, 1.0, fract(r)));
      late = mix(0.3, late, lookSeen(ring, px));
      t = lookWood(0.94 - 0.2 * late + 0.08 * (lookNoise(p.yz * 2.2) - 0.5) * lookSeen(0.45, px));
      if (kind == 4) {
        float edge = abs(fract(p.y / d.y) - 0.5) * d.y;
        t *= 1.0 - 0.35 * smoothstep(d.y * 0.5 - max(0.6, px), d.y * 0.5, edge) * lookSeen(d.y, px);
      }
    }
    tint += w.x * t;
  }
  g.tint = mix(vec3(1.0), tint, min(d.x, 1.25));
  if (kind == 1 && d.y > 0.0) {
    // Close up, a photo of a slab is a blur: the sand in it is worked out.
    float sand = (lookNoise3(p / d.y) - 0.5) * lookSeen(d.y, px)
      + (lookNoise3(p / (d.y * 0.35) + 11.0) - 0.5) * lookSeen(d.y * 0.35, px);
    g.tint *= 1.0 + sand * 0.12;
  }
  float v = clamp(g.tint.g, 0.0, 1.6) - 1.0;
  g.height = v * 0.22 * lookSeen(1.2, px);
  g.rough = clamp(1.0 - v * 0.25, 0.8, 1.2);
  return g;
}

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

// Khronos PBR Neutral.
vec3 lookTone(vec3 c) {
  float x = min(c.r, min(c.g, c.b));
  c -= x < 0.08 ? x - 6.25 * x * x : 0.04;
  float peak = max(c.r, max(c.g, c.b));
  const float start = 0.76;
  if (peak < start) return c;
  float d = 1.0 - start;
  float newPeak = 1.0 - d * d / (peak + d - start);
  c *= newPeak / peak;
  return mix(c, vec3(newPeak), 1.0 - 1.0 / (0.15 * (peak - newPeak) + 1.0));
}
`;

const FRAGMENT_COLOR = /* glsl */ `
LookGrain look = lookGrain(int(vLookParams.z + 0.5));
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
const facing = new Vector3();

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
    camera.getWorldDirection(facing);
    // Looking straight down, the way up is the way the viewer faces.
    if (Math.hypot(facing.x, facing.z) < 1e-3) {
      facing.setFromMatrixColumn(camera.matrixWorld, 1);
    }
    // The panorama's middle is +X; the quarter turn puts it behind the viewer.
    studioTurn.set(0, Math.atan2(-facing.x, -facing.z) - Math.PI / 2, 0);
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
