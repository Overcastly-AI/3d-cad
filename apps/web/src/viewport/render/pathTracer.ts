/**
 * A picture being made: the traced scene on the graphics card, one more look at
 * every pixel at a time. It has a canvas and a graphics context of its own, so
 * whatever happens to it, the viewport and the model are untouched.
 *
 * THE PAGE STAYS LIVE. The card is handed a few small tiles, and more only once
 * it has done them; how many follows from how long they took. Stopping is not
 * handing it any more.
 */
import { picture as tokens, section } from "@loft/design/tokens";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConstantAlphaFactor,
  CustomBlending,
  DoubleSide,
  Euler,
  FloatType,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  NearestFilter,
  NoBlending,
  OneMinusConstantAlphaFactor,
  OrthographicCamera,
  type PerspectiveCamera,
  PlaneGeometry,
  RGBAFormat,
  ShaderMaterial,
  Texture,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { PhysicalPathTracingMaterial } from "three-gpu-pathtracer";
import { GenerateMeshBVHWorker } from "three-mesh-bvh/worker";

import { grainUniform, LOOK_TONE, surfaceUniform } from "../looks/lookGrain";
import { lookTextureUniform } from "../looks/lookTextures";
import { panorama, studioLight, turnStudio } from "../looks/studio";
import { type PictureBackground, type Pixels, pixelSize } from "./picture";
import { PictureError, type TracedScene } from "./tracedScene";
import { pictureShader } from "./tracerShader";

/** How often light may be thrown on, and pass through glass. */
const BOUNCES = 6;
const THROUGH_GLASS = 8;
/** The card's turn: about half a frame, so scrolling and typing get theirs. */
const TURN_MS = 12;
/** A single tile that takes longer than this is felt, so it gets smaller. The
 * wait for the card's answer alone is some milliseconds, which many small tiles
 * would mostly be. */
const FELT_MS = 50;
const SMALLEST_TILE = 16;
const LARGEST_TILE = 512;

export const CANNOT =
  "This computer's graphics card can't make pictures. Realistic view still works; a screenshot of it is the next best thing.";
export const LOST =
  "The graphics card stopped making the picture. Your model is not affected. Try a smaller size, or close other programs that use the graphics card.";

/** The light that *color*, a dark one, comes from once the tone curve has been
 * over it (`LOOK_TONE` below its shoulder, turned round). */
export function beforeTone(color: string): Vector3 {
  const { r, g, b } = new Color(color);
  const least = Math.min(r, g, b);
  const lift = least < 0.04 ? Math.sqrt(least / 6.25) - least : 0.04;
  return new Vector3(r + lift, g + lift, b + lift);
}

/** The light a level surface gets from the whole studio. */
export function floorLight(): number {
  let sum = 0;
  const [across, up] = [72, 18];
  for (let i = 0; i < across; i += 1) {
    for (let j = 0; j < up; j += 1) {
      const elevation = ((j + 0.5) / up) * (Math.PI / 2);
      sum +=
        studioLight(
          ((i + 0.5) / across) * 360 - 180,
          (elevation * 180) / Math.PI,
        ) *
        Math.sin(elevation) *
        Math.cos(elevation);
    }
  }
  return (sum * 2 * Math.PI * (Math.PI / 2)) / (across * up);
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/** From light to a picture: the viewport's tone curve, over the background. */
const DEVELOP = /* glsl */ `
uniform sampler2D uLight;
uniform vec3 uMiddle;
uniform vec3 uEdge;
uniform float uBehind;
varying vec2 vUv;
${LOOK_TONE}
float lookHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 toScreen(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, vec3(lessThan(c, vec3(0.0031308))));
}
void main() {
  vec4 light = texture2D(uLight, vUv);
  // Not worked out yet: the viewport shows through.
  if (light.a < -0.5) { gl_FragColor = vec4(0.0); return; }
  float there = clamp(max(light.a, max(light.r, max(light.g, light.b))), 0.0, 1.0);
  vec3 color = toScreen(lookTone(light.rgb / max(there, 1e-4)));
  vec3 behind = mix(uMiddle, uEdge, smoothstep(0.0, 0.8, distance(vUv, vec2(0.5, 0.56))));
  // Too little to see; it keeps an even background from showing in bands.
  behind += (lookHash(gl_FragCoord.xy) - 0.5) / 255.0 * uBehind;
  vec3 over = color * there + behind * (1.0 - there) * uBehind;
  gl_FragColor = vec4(over, mix(there, 1.0, uBehind));
}
`;

/** The model as the tracer's textures hold it. Takes the worker's time, not the
 * page's; *signal* ends the worker. */
export async function buildTree(scene: TracedScene, signal: AbortSignal) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(scene.position, 3));
  geometry.setIndex(new BufferAttribute(scene.index, 1));
  const worker = new GenerateMeshBVHWorker();
  const stop = new Promise<null>((resolve) => {
    signal.addEventListener("abort", () => resolve(null), { once: true });
  });
  try {
    const tree = await Promise.race([
      worker.generate(geometry, { targetLeafSize: 4 }),
      stop,
    ]);
    return tree;
  } finally {
    worker.dispose();
  }
}

type Tree = NonNullable<Awaited<ReturnType<typeof buildTree>>>;

function materials(ghost: number) {
  const plain = { side: DoubleSide, vertexColors: true };
  // In the order of SOLID, GLASS, GHOST.
  return [
    new MeshPhysicalMaterial(plain),
    new MeshPhysicalMaterial({
      ...plain,
      transmission: 1,
      thickness: 1,
      ior: 1.5,
    }),
    Object.assign(
      new MeshPhysicalMaterial({
        ...plain,
        transparent: true,
        opacity: ghost,
      }),
      { castShadow: false },
    ),
  ];
}

export class PathTracer {
  readonly canvas: HTMLCanvasElement;
  /** Whole looks at every pixel so far. */
  samples = 0;
  private readonly renderer: WebGLRenderer;
  private readonly target: WebGLRenderTarget;
  private readonly trace: PhysicalPathTracingMaterial;
  /** A renderer listens on every texture it draws until that is disposed of, so
   * the viewport's own would keep this one, and the model in it, for good. The
   * pixels are shared. */
  private readonly lookTextures = lookTextureUniform.value.clone();
  private readonly develop: ShaderMaterial;
  private readonly quad = new Mesh(new PlaneGeometry(2, 2));
  /** Sees the quad edge to edge. The view itself is in the shader. */
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, -1, 1);
  private tile = SMALLEST_TILE * 4;
  private atOnce = 1;
  private next = 0;
  private gone = false;
  private broken = false;
  private lost = false;

  constructor(
    private readonly pixels: Pixels,
    private readonly camera: PerspectiveCamera | OrthographicCamera,
    scene: TracedScene,
    tree: Tree,
    onLost: () => void,
  ) {
    try {
      this.renderer = new WebGLRenderer({
        alpha: true,
        antialias: false,
        depth: false,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      });
    } catch {
      throw new PictureError(CANNOT);
    }
    const { renderer } = this;
    this.canvas = renderer.domElement;
    this.canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      if (this.gone) return;
      this.broken = true;
      this.lost = true;
      onLost();
    });
    renderer.debug.onShaderError = () => {
      this.broken = true;
    };
    const largest = Math.min(
      renderer.capabilities.maxTextureSize,
      ...(renderer
        .getContext()
        .getParameter(WebGL2RenderingContext.MAX_VIEWPORT_DIMS) as number[]),
    );
    if (
      !renderer.extensions.has("EXT_color_buffer_float") ||
      !renderer.extensions.has("EXT_float_blend")
    ) {
      this.dispose();
      throw new PictureError(CANNOT);
    }
    if (Math.max(pixels.width, pixels.height) > largest) {
      this.dispose();
      throw new PictureError(
        "The graphics card can't make a picture this large. Choose a smaller size.",
      );
    }
    renderer.setPixelRatio(1);
    renderer.setSize(pixels.width, pixels.height, false);
    renderer.autoClear = false;
    this.quad.frustumCulled = false;

    this.target = new WebGLRenderTarget(pixels.width, pixels.height, {
      format: RGBAFormat,
      type: FloatType,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: false,
    });
    this.trace = this.tracer(scene, tree);
    this.develop = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: DEVELOP,
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uLight: { value: this.target.texture },
        uMiddle: { value: new Vector3() },
        uEdge: { value: new Vector3() },
        uBehind: { value: 1 },
      },
    });
    renderer.setRenderTarget(this.target);
    renderer.getContext().clearColor(0, 0, 0, -1);
    renderer.getContext().clear(WebGL2RenderingContext.COLOR_BUFFER_BIT);
    renderer.setRenderTarget(null);
  }

  private tracer(scene: TracedScene, tree: Tree): PhysicalPathTracingMaterial {
    const { camera, pixels } = this;
    const material = new PhysicalPathTracingMaterial();
    material.fragmentShader = pictureShader(material.fragmentShader);
    const middle = scene.box.getCenter(new Vector3());
    const size = scene.box.getSize(new Vector3());
    const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld);
    const across = Math.max(size.length() / 2, 1e-3);
    const { clip } = scene;
    Object.assign(material.uniforms, {
      uLookTextures: { value: this.lookTextures },
      uLookSurface: surfaceUniform,
      uLookGrain: grainUniform,
      uClipped: { value: clip !== null },
      uClip: {
        value:
          clip === null
            ? new Vector4()
            : new Vector4(...clip.normal.toArray(), clip.constant),
      },
      uHatched: { value: scene.hatch !== null },
      uHatch: { value: scene.hatch ?? new Vector4() },
      uCutFill: { value: beforeTone(section.capFill) },
      uCutInk: { value: beforeTone(section.capHatch) },
      uFloor: {
        value: new Vector4(
          scene.box.min.y - across * 1e-3,
          middle.x,
          middle.z,
          Math.max(Math.hypot(size.x, size.z) / 2, across * 0.5),
        ),
      },
      uFloorLight: { value: floorLight() },
      uPixel: {
        value: pixelSize(camera, eye.distanceTo(middle), pixels.height),
      },
    });

    const attribute = (data: Float32Array) => new BufferAttribute(data, 4);
    material.bvh.updateFrom(tree);
    material.attributesArray.updateFrom(
      attribute(scene.normal),
      attribute(scene.bodyNormal),
      attribute(scene.bodyPlace),
      attribute(scene.color),
    );
    material.materialIndexAttribute.updateFrom(
      new BufferAttribute(scene.kind, 1),
    );
    const kinds = materials(scene.ghost);
    material.materials.updateFrom(kinds, []);
    for (const kind of kinds) kind.dispose();

    const room = panorama();
    material.envMapInfo.updateFrom(room);
    room.dispose();
    const turn = new Euler();
    turnStudio(turn, camera);
    material.environmentRotation.copy(
      new Matrix4().makeRotationFromEuler(turn).invert(),
    );

    material.cameraWorldMatrix.copy(camera.matrixWorld);
    material.invProjectionMatrix.copy(camera.projectionMatrixInverse);
    material.setDefine("CAMERA_TYPE", "isOrthographicCamera" in camera ? 1 : 0);
    material.setDefine("FEATURE_DOF", 0);
    material.setDefine("FEATURE_FOG", 0);
    material.setDefine("FEATURE_BACKGROUND_MAP", 0);
    material.bounces = BOUNCES;
    material.transmissiveBounces = THROUGH_GLASS;
    material.filterGlossyFactor = 0.5;
    material.resolution.set(pixels.width, pixels.height);
    material.stratifiedTexture.init(20, BOUNCES + THROUGH_GLASS + 5);
    material.depthTest = false;
    // Each look at a pixel is averaged into the ones before it.
    material.blending = CustomBlending;
    material.blendSrc = ConstantAlphaFactor;
    material.blendDst = OneMinusConstantAlphaFactor;
    material.blendAlpha = 1;
    return material;
  }

  /**
   * Make the shader, and draw one pixel with it: some cards only do the work
   * at the first use. The card is waited for, never asked outright, which
   * would hold up the page.
   */
  async ready(signal: AbortSignal): Promise<void> {
    const { renderer, target, trace, quad } = this;
    quad.material = trace;
    renderer.compile(quad, this.flat);
    await this.done(signal);
    if (signal.aborted) return;
    await renderer.compileAsync(quad, this.flat);
    if (signal.aborted) return;
    target.scissorTest = true;
    target.scissor.set(0, 0, 1, 1);
    renderer.setRenderTarget(target);
    renderer.render(quad, this.flat);
    renderer.setRenderTarget(null);
    await this.done(signal);
    this.check();
  }

  /** A card that went away is not one that can't. */
  private check(): void {
    if (!this.broken) return;
    const lost = this.lost || this.renderer.getContext().isContextLost();
    throw new PictureError(lost ? LOST : CANNOT);
  }

  /** Hand the card its next tiles, and wait until it has done them. */
  async step(signal: AbortSignal): Promise<void> {
    const { renderer, target, trace, quad, pixels } = this;
    if (this.next === 0) {
      trace.seed += 1;
      trace.stratifiedTexture.next();
      trace.blendAlpha = 1 / (this.samples + 1);
    }
    const [columns, rows] = [
      Math.ceil(pixels.width / this.tile),
      Math.ceil(pixels.height / this.tile),
    ];
    const tiles = columns * rows;
    const start = performance.now();
    quad.material = trace;
    target.scissorTest = true;
    for (let i = 0; i < this.atOnce && this.next < tiles; i += 1) {
      const [column, row] = [
        this.next % columns,
        rows - 1 - Math.floor(this.next / columns),
      ];
      target.scissor.set(
        column * this.tile,
        row * this.tile,
        this.tile,
        this.tile,
      );
      renderer.setRenderTarget(target);
      renderer.render(quad, this.flat);
      this.next += 1;
    }
    renderer.setRenderTarget(null);
    this.check();
    await this.done(signal);
    if (this.gone || this.broken) return;

    const took = Math.max(performance.now() - start, 1);
    const faster = Math.min(2, TURN_MS / took);
    if (took > FELT_MS && this.atOnce === 1) this.slow += 1;
    this.atOnce = Math.max(1, Math.min(256, Math.round(this.atOnce * faster)));
    if (this.next >= tiles) {
      this.next = 0;
      this.samples += 1;
      this.resize();
    }
  }

  /** How many tiles took too long on their own. */
  private slow = 0;

  /** Between two looks, fewer and larger tiles for a fast card, and smaller
   * ones for a slow one. */
  private resize(): void {
    const tiles =
      Math.ceil(this.pixels.width / this.tile) *
      Math.ceil(this.pixels.height / this.tile);
    // One slow answer is the machine being busy with something else.
    if (this.slow > tiles / 4) {
      this.tile = Math.max(SMALLEST_TILE, this.tile / 2);
    } else if (this.atOnce >= 8) {
      this.tile = Math.min(LARGEST_TILE, this.tile * 2);
      this.atOnce = Math.ceil(this.atOnce / 4);
    }
    this.slow = 0;
  }

  /** Settles when the card has done what it was handed, or on *signal*. */
  private async done(signal: AbortSignal): Promise<void> {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (fence === null) return;
    for (;;) {
      await new Promise((next) => setTimeout(next, 1));
      if (signal.aborted || this.gone || this.broken) return;
      if (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED) break;
    }
    gl.deleteSync(fence);
  }

  /** How much of the picture is worked out, in looks: 3.5 is halfway
   * through the fourth. */
  get progress(): number {
    const { width, height } = this.pixels;
    const tiles = Math.ceil(width / this.tile) * Math.ceil(height / this.tile);
    return this.samples + this.next / tiles;
  }

  /** Put what there is so far on the canvas. */
  show(background: PictureBackground): void {
    if (this.gone || this.broken) return;
    const { uniforms } = this.develop;
    const [middle, edge] =
      background === "studio"
        ? [tokens.studioMiddle, tokens.studioEdge]
        : [tokens.white, tokens.white];
    // The numbers as they are on screen, not as light.
    const plain = (hex: string) => {
      const { r, g, b } = new Color().setStyle(hex, "srgb-linear");
      return new Vector3(r, g, b);
    };
    uniforms["uMiddle"]!.value = plain(middle);
    uniforms["uEdge"]!.value = plain(edge);
    uniforms["uBehind"]!.value = background === "transparent" ? 0 : 1;
    this.quad.material = this.develop;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quad, this.flat);
  }

  /** The picture as a PNG file. */
  async png(background: PictureBackground): Promise<Blob> {
    this.show(background);
    const blob = await new Promise<Blob | null>((resolve) =>
      this.canvas.toBlob(resolve, "image/png"),
    );
    if (blob === null) {
      throw new PictureError(
        "The picture could not be saved. Try a smaller size.",
      );
    }
    return blob;
  }

  /** Give back all it holds. */
  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.quad.geometry.dispose();
    this.lookTextures.dispose();
    const trace = this.trace as PhysicalPathTracingMaterial | undefined;
    if (trace !== undefined) {
      trace.bvh.dispose();
      trace.attributesArray.dispose();
      trace.materialIndexAttribute.dispose();
      trace.materials.dispose();
      trace.envMapInfo.dispose();
      trace.stratifiedTexture.dispose();
      for (const { value } of Object.values(trace.uniforms)) {
        if (value instanceof Texture) value.dispose();
      }
      trace.dispose();
    }
    (this.target as WebGLRenderTarget | undefined)?.dispose();
    (this.develop as ShaderMaterial | undefined)?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
