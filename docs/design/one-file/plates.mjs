/**
 * Draws the 3D pictures behind these mock-ups: the design package's metal, grid
 * and edge colors on shapes built here to the sizes the mock-ups print.
 *
 *   node docs/design/one-file/plates.mjs
 */
/* global console, window, document, requestAnimationFrame */
import { writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const web = createRequire(join(here, "../../../apps/web/package.json"));
const { build } = createRequire(web.resolve("vite"))("esbuild");
const { chromium } = web("@playwright/test");

const bundled = await build({
  stdin: {
    contents: `
      export * as THREE from "three";
      export { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
      export { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
      export { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
      export { studioMatcap } from "./src/viewport/studioMatcap";
      export { color, viewport, sketch } from "../../packages/design/src/tokens";`,
    resolveDir: join(here, "../../../apps/web"),
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "iife",
  globalName: "kit",
  alias: {
    "@loft/design/tokens": join(here, "../../../packages/design/src/tokens.ts"),
  },
});

/** Sizes in mm, Y up. The bracket's front face is at Z 8. */
function draw(which) {
  const { THREE: T, LineSegments2, LineSegmentsGeometry, LineMaterial } = window.kit;
  const { studioMatcap, color, viewport, sketch } = window.kit;
  document.body.style.margin = "0";
  const gl = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  gl.setPixelRatio(2);
  gl.setSize(1440, 900);
  document.body.replaceChildren(gl.domElement);
  const scene = new T.Scene();
  scene.background = new T.Color(color.carbide);
  scene.fog = new T.Fog(color.carbide, 420, 1100);
  const eye = new T.PerspectiveCamera(32, 1440 / 900, 1, 4000);
  eye.position.set(150, 150, 305);
  eye.lookAt(2, 33, 14);
  eye.updateMatrixWorld();

  const line = (points, ink, width, opacity = 1, over = false) => {
    const g = new LineSegmentsGeometry();
    g.setPositions(points);
    const m = new LineMaterial({
      color: ink,
      linewidth: width,
      transparent: opacity < 1 || over,
      opacity,
      depthTest: !over,
      depthWrite: opacity === 1 && !over,
      fog: true,
    });
    m.resolution.set(1440, 900);
    const o = new LineSegments2(g, m);
    if (over) o.renderOrder = 9;
    scene.add(o);
  };
  for (const [step, reach, ink] of [[10, 400, viewport.gridMinor], [50, 900, viewport.gridMajor]]) {
    const points = [];
    // Short pieces, none behind the eye: a long wide line is clipped wrongly.
    for (let at = -reach; at <= reach; at += step)
      for (let from = -reach; from < reach; from += 50) {
        if (from <= 150) points.push(at, -0.2, from, at, -0.2, from + 50);
        if (at <= 200) points.push(from, -0.2, at, from + 50, -0.2, at);
      }
    line(points, ink, 0.9, 0.55);
  }

  const look = { solid: "#FFFFFF", picked: viewport.selectedSurfaceTint, dark: "#8b939c", steel: "#A9B1BA" };
  const body = (geometry, how = "solid") => {
    const ghost = how === "ghost";
    const m = new T.MeshMatcapMaterial({
      matcap: studioMatcap(),
      color: look[how] ?? "#FFFFFF",
      transparent: ghost,
      opacity: ghost ? 0.2 : 1,
      depthWrite: !ghost,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      fog: false,
    });
    scene.add(new T.Mesh(geometry, m));
    const edges = new T.EdgesGeometry(geometry, 24).attributes.position.array;
    if (ghost) line(edges, color.etch, 1.2, 0.75);
    else line(edges, how === "picked" ? color.brass : viewport.modelEdge, 1.5);
  };
  const loop = (x, y, r) => {
    const p = new T.Path();
    p.absarc(x, y, r, 0, Math.PI * 2, true);
    return p;
  };
  /** A plate in X and Y from z0, `t` thick, corners rounded by r. */
  const plate = ([x0, y0, x1, y1], r, holes, t, z0) => {
    const s = new T.Shape();
    s.moveTo(x0 + r, y0).lineTo(x1 - r, y0);
    s.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0).lineTo(x1, y1 - r);
    s.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2).lineTo(x0 + r, y1);
    s.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI).lineTo(x0, y0 + r);
    s.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5);
    for (const h of holes) s.holes.push(loop(...h));
    const g = new T.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 40 });
    return g.translate(0, 0, z0);
  };
  const bolts = [[-40, 28], [40, 28], [-40, 68], [40, 68]];
  const bracket = (how) => {
    const foot = plate([-60, -70, 60, 0], 3, [[-44, -50, 4.5], [44, -50, 4.5]], 8, 0);
    foot.rotateX(-Math.PI / 2);
    body(foot, how);
    body(plate([-60, 8, 60, 88], 3, [...bolts.map(([x, y]) => [x, y, 2.75]), [0, 48, 12]], 8, 0), how);
  };
  const motorPlate = (how) =>
    body(plate([-50, 18, 50, 78], 3, [...bolts.map(([x, y]) => [x, y, 2.75]), [0, 48, 11.25]], 6, 8), how);
  const turned = (r, h, x, y, z, n = 48) =>
    new T.CylinderGeometry(r, r, h, n).rotateX(Math.PI / 2).translate(x, y, z + h / 2);
  const screws = () => {
    for (const [x, y] of bolts) {
      const s = new T.Shape();
      s.absarc(0, 0, 4.25, 0, Math.PI * 2);
      const hex = new T.Path();
      for (let i = 0; i <= 6; i += 1)
        hex[i ? "lineTo" : "moveTo"](2.3 * Math.cos((i * Math.PI) / 3), 2.3 * Math.sin((i * Math.PI) / 3));
      s.holes.push(hex);
      body(new T.ExtrudeGeometry(s, { depth: 5, bevelEnabled: false, curveSegments: 32 }).translate(x, y, 14), "steel");
      body(turned(2.2, 0.5, x, y, 16), "dark");
    }
  };
  const motor = (how) => {
    const oct = (h, c) => {
      const s = new T.Shape();
      [[-h, -h + c], [-h + c, -h], [h - c, -h], [h, -h + c], [h, h - c], [h - c, h], [-h + c, h], [-h, h - c]]
        .forEach(([x, y], i) => s[i ? "lineTo" : "moveTo"](x, y + 48));
      s.closePath();
      return s;
    };
    const slab = (h, c, z, t) => new T.ExtrudeGeometry(oct(h, c), { depth: t, bevelEnabled: false }).translate(0, 0, z);
    body(slab(21.15, 4, 14, 9), how);
    body(slab(20.6, 6, 23, 22), how);
    body(slab(21.15, 4, 45, 9), how);
    body(turned(5, 1.2, 0, 48, 54), how);
  };

  if (which === "sketch") {
    bracket("ghost");
    const z = 8.05;
    const seg = (pts) => pts.slice(1).flatMap((p, i) => [...pts[i], z, ...p, z]);
    const ring = (x, y, r) =>
      Array.from({ length: 73 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 36), y + r * Math.sin((i * Math.PI) / 36)]);
    const fill = new T.Mesh(
      new T.PlaneGeometry(100, 60).translate(0, 48, z),
      new T.MeshBasicMaterial({ color: color.brass, transparent: true, opacity: 0.12, depthTest: false }),
    );
    fill.renderOrder = 8;
    scene.add(fill);
    line(seg([[-50, 18], [50, 18], [50, 78], [-50, 78], [-50, 18]]), color.brass, 2.4, 1, true);
    line(seg(ring(0, 48, 11.25)), color.brass, 2.4, 1, true);
    for (const [x, y] of bolts) line(seg(ring(x, y, 2.75)), sketch.projectedInk, 2.4, 1, true);
    const dim = (a, b, da, db) =>
      line([...a, z, ...da, z, ...b, z, ...db, z, ...da, z, ...db, z], color.gauge, 1.1, 1, true);
    dim([-50, 78], [50, 78], [-50, 98], [50, 98]);
    dim([50, 18], [50, 78], [72, 18], [72, 78]);
  } else if (which === "bodies") {
    bracket();
    motorPlate("picked");
  } else {
    bracket();
    motorPlate();
    screws();
    motor(which === "design" ? "picked" : "solid");
  }
  gl.render(scene, eye);
  const at = (x, y, z) => {
    const p = new T.Vector3(x, y, z).project(eye);
    return [Math.round((p.x + 1) * 720), Math.round((1 - p.y) * 450)];
  };
  return {
    width: at(0, 98, 8),
    height: at(72, 48, 8),
    bore: at(0, 48, 8),
    hole: at(40, 68, 8),
    plate: at(20, 30, 14),
    motor: at(10, 48, 54),
  };
}

const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
mkdirSync(join(here, "assets"), { recursive: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await page.setContent("<!doctype html><body></body>");
await page.addScriptTag({ content: bundled.outputFiles[0].text });
for (const which of ["sketch", "bodies", "design", "plain"]) {
  const spots = await page.evaluate(draw, which);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  writeFileSync(join(here, "assets", `${which}-1440.jpg`), await page.screenshot({ type: "jpeg", quality: 88 }));
  console.log(which, JSON.stringify(spots));
}
await browser.close();
