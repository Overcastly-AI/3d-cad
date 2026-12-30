/**
 * The path tracer's shader, with Loft's own surfaces in it.
 *
 * `three-gpu-pathtracer` (MIT) traces the light. It knows texture maps, not the
 * grain a look is made of, so its shader is changed in the places below. Its
 * version is pinned; each change names the text it replaces and refuses a
 * shader that no longer has it, which a unit test checks.
 *
 *   - a surface takes its color, roughness, metal and relief from the grain
 *     the viewport draws (`looks/lookGrain.ts`);
 *   - the section cuts the rays, and the cut face is solid: a ray that enters
 *     the kept half and leaves more surfaces than it enters started in a body;
 *     The eye sees it hatched, as the viewport draws it;
 *   - the model's shadow falls on a floor that is otherwise not there;
 *   - nothing behind the model is drawn: alpha says how much of it shows, and
 *     the background is laid in afterwards.
 */
import { HATCH_INK } from "../capHatch";
import { LOOK_GRAIN } from "../looks/lookGrain";
import { GHOST } from "./tracedScene";

const DECLARATIONS = /* glsl */ `
uniform vec4 uClip;
uniform bool uClipped;
// The cut face: where its hatch lines run, and its two colors as light.
uniform vec4 uHatch;
uniform bool uHatched;
uniform vec3 uCutFill;
uniform vec3 uCutInk;
// The floor: height, middle, radius of the shadow.
uniform vec4 uFloor;
// The light a level surface gets from the whole studio.
uniform float uFloorLight;
// How much of the model a pixel covers, in mm.
uniform float uPixel;
// Set by traceScene: where the ray met the cut face, and whether it did.
vec4 pictureCut;
${LOOK_GRAIN}
`;

/** `insideBody`: the stencil's count (`SectionCap.tsx`) for one ray. The first
 * hit alone does not tell: where two bodies touch, it may be either's. */
const INSIDE = /* glsl */ `
bool insideBody( vec3 from, vec3 toward ) {
  int pointer = 0;
  uint stack[ BVH_STACK_DEPTH ];
  stack[ 0 ] = 0u;
  float leaves = 0.0;
  while ( pointer > - 1 && pointer < BVH_STACK_DEPTH ) {
    uint node = stack[ pointer ];
    pointer --;
    float away;
    if ( ! intersectsBVHNodeBounds( from, toward, bvh.bvhBounds, node, away ) ) continue;
    uvec2 info = uTexelFetch1D( bvh.bvhContents, node ).xy;
    if ( bool( info.x & 0xffff0000u ) ) {
      for ( uint i = info.y, l = info.y + ( info.x & 0x0000ffffu ); i < l; i ++ ) {
        uvec3 corner = uTexelFetch1D( bvh.index, i ).xyz;
        vec3 at, facing;
        float dist, side;
        if (
          intersectsTriangle( from, toward, texelFetch1D( bvh.position, corner.x ).xyz, texelFetch1D( bvh.position, corner.y ).xyz, texelFetch1D( bvh.position, corner.z ).xyz, at, facing, dist, side ) &&
          uTexelFetch1D( materialIndexAttribute, corner.x ).r != ${GHOST}u
        ) leaves -= side;
      }
    } else {
      stack[ ++ pointer ] = node + 1u;
      stack[ ++ pointer ] = node + info.y;
    }
  }
  return leaves > 0.5;
}
`;

const TRACE = /* glsl */ `
int traceScene( Ray ray, Material fogMaterial, inout SurfaceHit surfaceHit ) {
  pictureCut = vec4( 0.0 );
  vec3 from = ray.origin;
  float start = 0.0;
  if ( uClipped ) {
    float away = dot( uClip.xyz, from ) + uClip.w;
    if ( away < 0.0 ) {
      float toward = dot( uClip.xyz, ray.direction );
      if ( toward <= 0.0 ) return NO_HIT;
      start = - away / toward;
      from += ray.direction * start;
    }
  }
  if ( ! bvhIntersectFirstHit( bvh, from, ray.direction, surfaceHit.faceIndices, surfaceHit.faceNormal, surfaceHit.barycoord, surfaceHit.side, surfaceHit.dist ) ) {
    return NO_HIT;
  }
  if ( uClipped ) {
    if ( start == 0.0 ) {
      vec3 at = from + ray.direction * surfaceHit.dist;
      if ( dot( uClip.xyz, at ) + uClip.w < 0.0 ) return NO_HIT;
    } else if ( insideBody( from, ray.direction ) ) {
      pictureCut = vec4( from, 1.0 );
      surfaceHit.faceNormal = - uClip.xyz;
      surfaceHit.side = 1.0;
      surfaceHit.dist = 0.0;
    }
    surfaceHit.dist += start;
  }
  return SURFACE_HIT;
}
`;

/** Runs where the library has read a surface's plain color. */
const SURFACE = /* glsl */ `
vec4 inBody = textureSampleBarycoord( attributesArray, ATTR_UV, surfaceHit.barycoord, surfaceHit.faceIndices.xyz );
vec4 bodyNormal = textureSampleBarycoord( attributesArray, ATTR_TANGENT, surfaceHit.barycoord, surfaceHit.faceIndices.xyz );
int lookId = int( inBody.w + 0.5 );
// How the body lies in the world, read off the triangle.
vec3 wa = texelFetch1D( bvh.position, surfaceHit.faceIndices.x ).xyz;
vec3 wb = texelFetch1D( bvh.position, surfaceHit.faceIndices.y ).xyz - wa;
vec3 wc = texelFetch1D( bvh.position, surfaceHit.faceIndices.z ).xyz - wa;
vec3 la = texelFetch1D( attributesArray, ATTR_UV, surfaceHit.faceIndices.x ).xyz;
vec3 lb = texelFetch1D( attributesArray, ATTR_UV, surfaceHit.faceIndices.y ).xyz - la;
vec3 lc = texelFetch1D( attributesArray, ATTR_UV, surfaceHit.faceIndices.z ).xyz - la;
vec3 wn = cross( wb, wc );
vec3 ln = cross( lb, lc );
bool flatTriangle = dot( wn, wn ) > 1e-12 && dot( ln, ln ) > 1e-12;
mat3 toBody = mat3( 1.0 );
if ( flatTriangle ) {
  wn = normalize( wn );
  // The body's own frame may be a mirrored one (a turned grain).
  ln = normalize( ln ) * ( dot( ln, bodyNormal.xyz ) < 0.0 ? - 1.0 : 1.0 );
  toBody = mat3( lb, lc, ln ) * inverse( mat3( wb, wc, wn ) );
}
if ( pictureCut.w > 0.5 && flatTriangle ) {
  inBody.xyz = la + toBody * ( pictureCut.xyz - wa );
  bodyNormal.xyz = toBody * surfaceHit.faceNormal;
}
vec3 pixelX = vec3( uPixel * 0.5 );
vec3 pixelY = vec3( - uPixel * 0.5, uPixel * 0.5, - uPixel * 0.5 );
LookGrain look = lookGrain( lookId, inBody.xyz, bodyNormal.xyz, pixelX, pixelY );
albedo.rgb *= look.tint;
`;

const NORMAL = /* glsl */ `
if ( pictureCut.w > 0.5 ) normal = surfaceHit.faceNormal;
// Relief is for what the eye meets first; light bounced off it cannot tell.
if ( accumulatedRoughness == 0.0 && flatTriangle && uLookSurface[ lookId ].w > 0.5 ) {
  float reach = max( uPixel, 0.02 );
  mat3 frame = getBasisFromNormal( normal );
  float hx = lookGrain( lookId, inBody.xyz + toBody * frame[ 0 ] * reach, bodyNormal.xyz, pixelX, pixelY ).height;
  float hy = lookGrain( lookId, inBody.xyz + toBody * frame[ 1 ] * reach, bodyNormal.xyz, pixelX, pixelY ).height;
  vec2 slope = vec2( hx - look.height, hy - look.height ) / reach;
  slope *= min( 1.0, 0.5 / max( length( slope ), 1e-6 ) );
  normal = normalize( normal - frame[ 0 ] * slope.x - frame[ 1 ] * slope.y );
}
vec3 baseNormal = normal;`;

const FLOOR = /* glsl */ `
if ( state.firstRay && uFloor.w > 0.0 && ray.direction.y < - 1e-4 ) {
  float down = ( uFloor.x - ray.origin.y ) / ray.direction.y;
  if ( down > 0.0 && ( hitType == NO_HIT || down < surfaceHit.dist ) ) {
    gl_FragColor = vec4( 0.0 );
    vec3 at = ray.origin + ray.direction * down;
    float near = 1.0 - smoothstep( 1.0, 3.0, distance( at.xz, uFloor.yz ) / uFloor.w );
    vec3 light, toLight;
    float chance = sampleEquirectProbability( rand2( 7 ), light, toLight );
    toLight = invEnvRotation3x3 * toLight;
    if ( near > 0.0 && chance > 0.0 && toLight.y > 0.0 ) {
      Ray up;
      up.origin = at;
      up.direction = toLight;
      if ( traceScene( up, state.fogMaterial, surfaceHit ) != NO_HIT ) {
        float share = luminance( light ) * toLight.y / chance / uFloorLight;
        gl_FragColor.a = min( share, 4.0 ) * near * 0.75;
      }
    }
    break;
  }
}
`;

/** The cut face is a drawing on the model, not a surface in the studio's light. */
const CUT_FACE = /* glsl */ `
if ( uHatched && pictureCut.w > 0.5 && ( state.firstRay || state.transmissiveRay ) ) {
  float along = dot( uHatch.xyz, pictureCut.xyz ) + uHatch.w;
  bool ink = abs( fract( along + 0.5 ) - 0.5 ) < ${HATCH_INK.toFixed(4)};
  gl_FragColor.rgb += ( ink ? uCutInk : uCutFill ) * state.throughputColor;
  break;
}
`;

const MISS = /* glsl */ `
gl_FragColor.a = 1.0 - clamp( luminance( state.throughputColor ), 0.0, 1.0 );
`;

const END = /* glsl */ `
if ( any( isnan( gl_FragColor ) ) || any( isinf( gl_FragColor ) ) ) gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );
// One path that finds a lamp by luck should not leave a white dot.
gl_FragColor.rgb = min( gl_FragColor.rgb, vec3( 12.0 ) );
`;

/** Replace the one place *text* has *what*; null when there is not just one. */
function once(text: string, what: RegExp, by: string): string | null {
  const all = text.match(new RegExp(what.source, "g"));
  return all?.length === 1 ? text.replace(what, () => by) : null;
}

const CHANGES: readonly (readonly [string, RegExp, string])[] = [
  [
    "the declarations and the ray",
    /int traceScene\([\s\S]*?return result;\s*\}/,
    `${DECLARATIONS}\n${INSIDE}\n${TRACE}`,
  ],
  [
    "the surface",
    /\/\/ alphaMap\s+if \( material\.alphaMap != - 1 \) \{(?=[\s\S]{0,400}?possibly skip this sample)/,
    `${SURFACE}\nif ( material.alphaMap != - 1 ) {`,
  ],
  [
    "roughness",
    /float roughness = material\.roughness;/,
    "float roughness = clamp( bodyNormal.w * look.rough, 0.03, 1.0 );",
  ],
  [
    "metal",
    /float metalness = material\.metalness;(?=\s+if \( material\.metalnessMap != - 1 \) \{[\s\S]{0,300}?\/\/ emission)/,
    "float metalness = textureSampleBarycoord( attributesArray, ATTR_NORMAL, surfaceHit.barycoord, surfaceHit.faceIndices.xyz ).w;",
  ],
  ["the normal", /vec3 baseNormal = normal;/, NORMAL],
  [
    "the floor",
    /int hitType = traceScene\( ray, state\.fogMaterial, surfaceHit \);/,
    `int hitType = traceScene( ray, state.fogMaterial, surfaceHit );\n${FLOOR}\n${CUT_FACE}`,
  ],
  [
    "the background",
    /gl_FragColor\.rgb \+= sampleBackground\([^;]*;\s*gl_FragColor\.a = backgroundAlpha;/,
    MISS,
  ],
  ["the end", /gl_FragColor\.a \*= opacity;/, END],
];

/** The library's fragment shader *source* with every change made. */
export function pictureShader(source: string): string {
  let text = source;
  for (const [name, what, by] of CHANGES) {
    const next = once(text, what, by);
    if (next === null) {
      throw new Error(`three-gpu-pathtracer changed: ${name} was not found`);
    }
    text = next;
  }
  return text;
}
