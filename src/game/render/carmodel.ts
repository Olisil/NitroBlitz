import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clamp, lerp, smooth } from "../math";
import { LIVERIES, NASSAU_LOGO, type Livery } from "../liveries";
import { CAR } from "../physics";
import { canvas, finish } from "./textures";

/*
  Touring-car silhouettes in the DTM manner: wide arches, low splitter, big rear wing. The body is
  lofted from cross-sections; the numbers below shape each model. No real make is copied.
*/
interface Shape {
  nose: number; hood: number; deck: number; roof: number;
  cowl: number; roofF: number; roofR: number; tail: number;
  flare: number; wing: number; wingH: number; lamps: 0 | 1 | 2 | 3; grille: 0 | 1 | 2 | 3; crown: number;
}
const SHAPES: Shape[] = [
  { nose: 0.6, hood: 0.86, deck: 0.98, roof: 1.3, cowl: 0.86, roofF: 0.12, roofR: -0.72, tail: -1.72, flare: 0.07, wing: 1.86, wingH: 1.3, lamps: 0, grille: 0, crown: 0.05 },
  { nose: 0.66, hood: 0.89, deck: 0.97, roof: 1.33, cowl: 0.96, roofF: 0.2, roofR: -0.86, tail: -1.62, flare: 0.09, wing: 1.8, wingH: 1.26, lamps: 1, grille: 1, crown: 0.03 },
  { nose: 0.54, hood: 0.82, deck: 0.94, roof: 1.26, cowl: 0.72, roofF: 0.0, roofR: -0.62, tail: -1.92, flare: 0.1, wing: 1.92, wingH: 1.34, lamps: 2, grille: 2, crown: 0.07 },
  { nose: 0.62, hood: 0.88, deck: 1.0, roof: 1.36, cowl: 1.0, roofF: 0.28, roofR: -1.0, tail: -1.9, flare: 0.07, wing: 1.74, wingH: 1.4, lamps: 3, grille: 3, crown: 0.04 },
];

const L = CAR.len / 2, R_ARCH = 0.415, WY = CAR.wheelR;
const VPOS = [0, 0.09, 0.19, 0.28, 0.33, 0.41, 0.5, 0.59, 0.67, 0.72, 0.81, 0.91, 1];

function hump(z: number, c: number, w: number) {
  const d = Math.abs(z - c) / w;
  return d >= 1 ? 0 : (1 - d * d) ** 2;
}

function bodyGeometry(sh: Shape) {
  const zs: number[] = [];
  for (let i = 0; i <= 120; i++) zs.push(lerp(-L, L, i / 120));
  const pos: number[] = [], uv: number[] = [], id: number[] = [];
  const section = (z: number): [number, number][] => {
    const front = smooth(L - 0.75, L, z), back = smooth(-L + 0.5, -L, z);
    let w = 0.915 - 0.16 * front * front - 0.05 * back;
    const fl = sh.flare * Math.max(hump(z, CAR.front, 0.72), hump(z, -CAR.rear, 0.78) * 1.15);
    let ys = z > sh.cowl ? lerp(sh.hood, sh.nose, smooth(sh.cowl, L + 0.1, z) ** 1.25) : lerp(sh.hood, sh.deck, smooth(sh.cowl, -1.3, z));
    ys -= 0.05 * back;
    const over = 0.045 * Math.max(hump(z, CAR.front, 0.75), hump(z, -CAR.rear, 0.85));
    let yb = 0.14 + 0.1 * back;
    for (const c of [CAR.front, -CAR.rear]) {
      const d = Math.abs(z - c);
      if (d < R_ARCH) yb = Math.max(yb, WY + Math.sqrt(R_ARCH * R_ARCH - d * d));
    }
    const tuck = 0.05 * (1 - hump(z, CAR.front, 0.6) - hump(z, -CAR.rear, 0.6));
    const a: [number, number][] = [
      [w + fl - Math.max(0, tuck) * 0.5, yb],
      [w + fl - Math.max(0, tuck), lerp(yb, ys, 0.3)],
      [w + fl * 0.9, lerp(yb, ys, 0.68)],
      [w - 0.03 + fl * 0.45, ys - 0.045 + over * 0.6],
      [w - 0.12 + fl * 0.1, ys + over],
      [w * 0.52, ys + sh.crown * 0.7],
      [0, ys + sh.crown],
    ];
    return [...a, ...a.slice(0, 6).reverse().map(([x, y]) => [-x, y] as [number, number])];
  };
  zs.forEach((z, i) => {
    section(z).forEach(([x, y], k) => {
      pos.push(x, y, z);
      uv.push((z + L) / (2 * L), VPOS[k]);
      if (i && k < 12) {
        const a = (i - 1) * 13 + k, b = i * 13 + k;
        id.push(a, a + 1, b, a + 1, b + 1, b);
      }
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(id);
  g.computeVertexNormals();
  // Nose and tail panels.
  const caps = [L, -L].map((z) => {
    const s = section(z), c = new THREE.BufferGeometry(), p: number[] = [0, 0.4, z], u: number[] = [0.5, 0.31], t: number[] = [];
    s.forEach(([x, y], k) => {
      p.push(x, y, z); u.push(z > 0 ? 0.995 : 0.005, 0.31);
      if (k < 12) z > 0 ? t.push(0, k + 2, k + 1) : t.push(0, k + 1, k + 2);
    });
    z > 0 ? t.push(0, 1, 13) : t.push(0, 13, 1);
    u[0] = z > 0 ? 0.995 : 0.005;
    c.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    c.setAttribute("uv", new THREE.Float32BufferAttribute(u, 2));
    c.setIndex(t); c.computeVertexNormals();
    return c;
  });
  return mergeGeometries([g, ...caps]);
}

/** Cabin: glass with painted roof and pillars. Returns [paint, glass]. */
function cabinGeometry(sh: Shape) {
  const N = 72, parts = [[], []] as number[][], uvs = [[], []] as number[][];
  const z0 = sh.tail, z1 = sh.cowl + 0.06;
  const sec = (z: number) => {
    const up = smooth(z1, sh.roofF, z) * 0.55 + clamp((z1 - z) / (z1 - sh.roofF), 0, 1) * 0.45;
    const dn = smooth(z0, sh.roofR, z) * 0.5 + clamp((z - z0) / (sh.roofR - z0), 0, 1) * 0.5;
    const k = Math.min(up, dn), low = z > 0 ? sh.hood : lerp(sh.hood, sh.deck, smooth(0, -1.3, z));
    const y = lerp(low - 0.06, sh.roof, k);
    const wb = 0.82 - 0.1 * smooth(-0.9, z0, z), wt = lerp(wb - 0.06, 0.58, k);
    return [[wb, low - 0.05], [wt + 0.035, y - 0.055 * k], [wt - 0.03, y - 0.012 * k], [wt * 0.5, y + 0.018 * k], [0, y + 0.025 * k]] as [number, number][];
  };
  const full = (z: number) => { const a = sec(z); return [...a, ...a.slice(0, 4).reverse().map(([x, y]) => [-x, y] as [number, number])]; };
  for (let i = 0; i < N; i++) {
    const za = lerp(z0, z1, i / N), zb = lerp(z0, z1, (i + 1) / N), A = full(za), B = full(zb), zm = (za + zb) / 2;
    for (let k = 0; k < 8; k++) {
      const top = k > 0 && k < 7;
      const roof = zm < sh.roofF - 0.02 && zm > sh.roofR + 0.02;
      const pillar = k === 0 || k === 7 ? Math.abs(zm - (sh.roofF + 0.02) + 0.55) < 0.045 || zm < sh.roofR - 0.18 || zm > sh.cowl - 0.02 : (k === 1 || k === 6);
      const paint = top ? roof || pillar : pillar;
      const q = parts[paint ? 0 : 1], u = uvs[paint ? 0 : 1];
      const P = [[A[k], za], [A[k + 1], za], [B[k], zb], [A[k + 1], za], [B[k + 1], zb], [B[k], zb]] as [[number, number], number][];
      for (const [[x, y], z] of P) { q.push(x, y, z); u.push((z + L) / (2 * L), 0.5 - x * 0.2); }
    }
  }
  return parts.map((p, i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs[i], 2));
    g.computeVertexNormals();
    return g;
  });
}

function liveryTexture(l: Livery, sh: Shape) {
  const S = 1024, { c, g } = canvas(S, S);
  const X = (z: number) => ((z + L) / (2 * L)) * S, Y = (v: number) => (1 - v) * S;
  g.fillStyle = l.base; g.fillRect(0, 0, S, S);
  /** Draws once per side in "seen from outside" space: x runs nose→tail or tail→nose, y up. */
  const sides = (f: (nose: 1 | -1) => void) => {
    g.save(); g.translate(0, 0); f(1); g.restore();
    g.save(); g.translate(0, S); g.scale(1, -1); f(-1); g.restore();
  };
  // In both calls y = S is the left/right sill and smaller y climbs towards the roof.
  sides(() => {
    const sill = S, sh1 = Y(0.33);
    g.fillStyle = l.second;
    if (l.style === 0) {
      g.beginPath(); g.moveTo(0, sh1 + 40); g.lineTo(X(-0.4), sill - 60); g.lineTo(X(1.3), sill); g.lineTo(0, sill); g.fill();
      g.fillStyle = l.accent; g.beginPath(); g.moveTo(0, sh1 + 10); g.lineTo(X(-0.3), sill - 85); g.lineTo(X(-0.2), sill - 85); g.lineTo(0, sh1 - 10); g.fill();
    } else if (l.style === 1) {
      for (let k = 0; k < 4; k++) { g.fillStyle = k % 2 ? l.accent : l.second; const x = X(-1.5 + k * 0.3); g.beginPath(); g.moveTo(x, sill); g.lineTo(x + 130, sh1 - 60); g.lineTo(x + 175, sh1 - 60); g.lineTo(x + 45, sill); g.fill(); }
      g.fillStyle = l.second; g.fillRect(0, sill - 62, S, 62);
    } else if (l.style === 2) {
      g.fillRect(0, sill - 165, S, 62); g.fillStyle = l.accent; g.fillRect(0, sill - 96, S, 14);
    } else if (l.style === 3) {
      g.beginPath(); g.moveTo(X(2.4), sill - 90); g.bezierCurveTo(X(1), sill - 190, X(0), sill - 20, X(-2.4), sill - 260); g.lineTo(X(-2.4), sill - 120); g.bezierCurveTo(X(0), sill + 40, X(1), sill - 90, X(2.4), sill - 40); g.fill();
      g.fillStyle = l.accent; g.fillRect(0, sill - 34, S, 34);
    } else {
      g.beginPath(); g.moveTo(X(0.9), sill); g.lineTo(X(1.7), sh1 - 80); g.lineTo(S, sh1 - 80); g.lineTo(S, sill); g.fill();
      g.fillStyle = l.accent; g.beginPath(); g.moveTo(X(0.75), sill); g.lineTo(X(1.55), sh1 - 80); g.lineTo(X(1.66), sh1 - 80); g.lineTo(X(0.86), sill); g.fill();
    }
  });
  // Hood, roof and deck stripes.
  const mid = Y(0.5);
  g.fillStyle = l.second;
  if (l.style === 0) { g.fillRect(0, mid - 70, S, 140); g.fillStyle = l.base; g.fillRect(0, mid - 48, S, 96); g.fillStyle = l.accent; g.fillRect(0, mid - 4, S, 8); }
  if (l.style === 1) { g.fillRect(0, mid - 86, S, 52); g.fillRect(0, mid + 34, S, 52); }
  if (l.style === 2) { g.fillRect(0, mid - 44, S, 88); g.fillStyle = l.accent; g.fillRect(0, mid - 58, S, 8); g.fillRect(0, mid + 50, S, 8); }
  if (l.style === 3) { g.beginPath(); g.moveTo(S, mid - 150); g.lineTo(X(0.4), mid); g.lineTo(S, mid + 150); g.fill(); }
  if (l.style === 4) { g.fillRect(X(1.2), mid - 170, S, 340); g.fillStyle = l.accent; g.fillRect(X(1.08), mid - 170, 20, 340); }
  const font = (px: number, w = 800) => `${w} ${px}px "Arial Black", Arial, Helvetica, sans-serif`;
  const plate = (px: number) => {
    g.fillStyle = "#f7f7f4"; g.beginPath(); g.roundRect(-px * 0.82, -px * 0.62, px * 1.64, px * 1.24, px * 0.18); g.fill();
    g.fillStyle = "#111"; g.font = font(px, 900); g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(l.no), 0, px * 0.06);
  };
  const light = lum(l.base) > 0.5;
  /** The Nassau logotype, `wide` pixels across, centred, with an outline so it reads on any paint. */
  const logo = (wide: number) => {
    const p = new Path2D(NASSAU_LOGO), k = wide / 151;
    g.save(); g.scale(k, k); g.translate(-75.5, -15.5); g.lineJoin = "round";
    g.lineWidth = 7; g.strokeStyle = light ? "#ffffff" : "#0c0c0e"; g.stroke(p);
    g.fillStyle = light ? "#101214" : "#ffffff"; g.fill(p); g.restore();
  };
  for (const left of [true, false]) {
    const put = (z: number, v: number, f: () => void) => {
      g.save(); g.translate(X(z), left ? Y(v) : Y(1 - v)); left ? g.scale(-1, 1) : g.scale(1, -1); f(); g.restore();
    };
    put(0.46, 0.165, () => plate(104));
    put(-0.42, 0.2, () => logo(212));
  }
  // Roof and hood numbers read upright from behind the car.
  const top = (z: number, f: () => void) => { g.save(); g.transform(0, -1, -1, 0, X(z), mid); g.scale(-1, 1); g.scale(-1, 1); f(); g.restore(); };
  top((sh.roofF + sh.roofR) / 2, () => { plate(118); });
  top(1.82, () => logo(236));
  // The product name goes under the wing.
  top(-2.02, () => { g.font = font(40); g.textAlign = "center"; g.textBaseline = "middle"; g.lineWidth = 8; g.strokeStyle = light ? "#fff" : "#0c0c0e"; g.fillStyle = light ? "#111" : "#fff"; g.lineJoin = "round"; if (l.word !== "NASSAU") { g.strokeText(l.word, 0, 0, 250); g.fillText(l.word, 0, 0, 250); } });
  // Panel lines: doors, bonnet, boot.
  g.strokeStyle = "rgba(0,0,0,.55)"; g.lineWidth = 3;
  sides(() => { g.beginPath(); g.moveTo(X(0.82), S - 40); g.lineTo(X(0.88), Y(0.32)); g.moveTo(X(-0.42), S - 40); g.lineTo(X(-0.36), Y(0.32)); g.stroke(); });
  g.strokeRect(X(sh.cowl + 0.12), Y(0.66), X(2.12) - X(sh.cowl + 0.12), Y(0.34) - Y(0.66));
  g.strokeRect(X(-2.2), Y(0.66), X(sh.tail) - X(-2.2) - 8, Y(0.34) - Y(0.66));
  return finish(c, true, false);
}
function lum(h: string) { const c = new THREE.Color(h); return Math.sqrt(0.3 * c.r + 0.59 * c.g + 0.11 * c.b); }

const carbon = new THREE.MeshStandardMaterial({ color: "#17181a", roughness: 0.45, metalness: 0.3 });
const black = new THREE.MeshStandardMaterial({ color: "#08090a", roughness: 0.9 });
const rubber = new THREE.MeshStandardMaterial({ color: "#141416", roughness: 0.92 });
const disc = new THREE.MeshStandardMaterial({ color: "#6f7378", roughness: 0.4, metalness: 0.8 });
const glass = new THREE.MeshPhysicalMaterial({ color: "#0d1418", roughness: 0.04, metalness: 0.2, clearcoat: 1, envMapIntensity: 1.3, side: THREE.DoubleSide });

function boxAt(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z);
  return g;
}

function wheelGeometry() {
  const r = WY, w = 0.31;
  // Tyre as a lathe with rounded shoulders, axle along x.
  const pts = [[r * 0.66, -w / 2 + 0.02], [r * 0.9, -w / 2], [r * 0.98, -w / 2 + 0.035], [r, -w / 2 + 0.07], [r, w / 2 - 0.07], [r * 0.98, w / 2 - 0.035], [r * 0.9, w / 2], [r * 0.66, w / 2 - 0.02]].map(([a, b]) => new THREE.Vector2(a, b));
  const tyre = new THREE.LatheGeometry(pts, 30); tyre.rotateZ(-Math.PI / 2);
  const rim: THREE.BufferGeometry[] = [];
  const ring = new THREE.LatheGeometry([[r * 0.6, w / 2 - 0.05], [r * 0.68, w / 2 - 0.015], [r * 0.68, -w / 2 + 0.03], [r * 0.6, -w / 2 + 0.03]].map(([a, b]) => new THREE.Vector2(a, b)), 30);
  ring.rotateZ(-Math.PI / 2); rim.push(ring);
  for (let i = 0; i < 10; i++) {
    const s = boxAt(0.035, r * 0.62, 0.035 + (i % 2) * 0.006, w / 2 - 0.055, r * 0.34, 0); s.rotateX((i / 10) * Math.PI * 2 + (i % 2 ? 0.12 : -0.12)); rim.push(s);
  }
  const hub = new THREE.CylinderGeometry(0.055, 0.065, 0.06, 14); hub.rotateZ(Math.PI / 2); hub.translate(w / 2 - 0.05, 0, 0); rim.push(hub);
  const d = new THREE.CylinderGeometry(r * 0.52, r * 0.52, 0.03, 24); d.rotateZ(Math.PI / 2); d.translate(0.02, 0, 0);
  const back = new THREE.CylinderGeometry(r * 0.66, r * 0.66, 0.02, 24); back.rotateZ(Math.PI / 2); back.translate(-0.06, 0, 0);
  return { tyre, rim: mergeGeometries(rim.map((q) => (q.index ? q.toNonIndexed() : q))), disc: d, back };
}
let glowTex: THREE.Texture | null = null;
function halo() {
  const { c, g } = canvas(64, 64), q = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  q.addColorStop(0, "rgba(255,255,255,.95)"); q.addColorStop(0.25, "rgba(255,255,255,.42)"); q.addColorStop(0.6, "rgba(255,255,255,.1)"); q.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = q; g.fillRect(0, 0, 64, 64);
  return finish(c, true, false);
}
let wheelParts: ReturnType<typeof wheelGeometry> | null = null;

export class CarModel {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly wheels: { hub: THREE.Group; spin: THREE.Group }[] = [];
  private readonly glows: THREE.Mesh[] = [];
  private readonly brake: THREE.MeshStandardMaterial;
  private readonly own: { dispose(): void }[] = [];

  constructor(model: number, livery: number) {
    const sh = SHAPES[model % SHAPES.length], l = LIVERIES[livery % LIVERIES.length];
    const map = liveryTexture(l, sh);
    const paint = new THREE.MeshPhysicalMaterial({ map, roughness: 0.34, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.95 });
    const flat = new THREE.MeshPhysicalMaterial({ color: l.second, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 });
    const rimMat = new THREE.MeshStandardMaterial({ color: ["#c9cdd2", "#26282c", "#d9b45a", "#f0f0ee"][(livery + model) % 4], roughness: 0.3, metalness: 0.75 });
    const lamp = new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: "#fff2d2", emissiveIntensity: 2.6, roughness: 0.2 });
    this.brake = new THREE.MeshStandardMaterial({ color: "#3a0505", emissive: "#ff0a04", emissiveIntensity: 0.12, roughness: 0.3 });
    this.own.push(map, paint, flat, rimMat, lamp, this.brake);
    const add = (g: THREE.BufferGeometry | THREE.BufferGeometry[], m: THREE.Material, cast = true) => {
      const geo = Array.isArray(g) ? mergeGeometries(g.map((q) => (q.index ? q.toNonIndexed() : q))) : g;
      const mesh = new THREE.Mesh(geo, m);
      mesh.castShadow = cast; mesh.receiveShadow = true;
      this.body.add(mesh); this.own.push(geo);
      return mesh;
    };
    add(bodyGeometry(sh), paint);
    const [roof, win] = cabinGeometry(sh);
    add(roof, paint); add(win, glass);
    // Dark insides behind the arches and under the floor.
    add([boxAt(1.36, 0.46, 4.4, 0, 0.42, 0), boxAt(1.72, 0.1, 1.75, 0, 0.17, 0.02)], black);

    // Splitter, skirts, diffuser and arch blades.
    const noseW = 1.5, c: THREE.BufferGeometry[] = [
      boxAt(1.86, 0.035, 0.6, 0, 0.12, L - 0.18), boxAt(noseW * 0.92, 0.14, 0.12, 0, 0.2, L - 0.02),
      boxAt(0.03, 0.13, 0.42, 0.92, 0.18, L - 0.22), boxAt(0.03, 0.13, 0.42, -0.92, 0.18, L - 0.22),
      boxAt(0.16, 0.06, 1.72, 0.9, 0.14, 0.02), boxAt(0.16, 0.06, 1.72, -0.9, 0.14, 0.02),
      boxAt(1.7, 0.03, 0.6, 0, 0.2, -L + 0.12, 0.24),
    ];
    for (let i = -3; i <= 3; i++) c.push(boxAt(0.02, 0.15, 0.55, i * 0.24, 0.2, -L + 0.06, 0.12));
    for (const s of [1, -1]) { c.push(boxAt(0.2, 0.015, 0.2, s * 0.8, 0.42, L - 0.2, 0.3, 0, s * 0.12), boxAt(0.17, 0.015, 0.18, s * 0.83, 0.52, L - 0.3, 0.3, 0, s * 0.12)); }
    // Mirrors
    for (const s of [1, -1]) c.push(boxAt(0.2, 0.02, 0.03, s * 0.86, sh.hood + 0.1, sh.cowl - 0.3));
    // Wing: swan necks, plane, flap and end plates.
    const wz = -L + 0.1, wh = sh.wingH;
    for (const s of [1, -1]) c.push(boxAt(0.03, wh - sh.deck + 0.12, 0.1, s * 0.42, (wh + sh.deck) / 2 - 0.02, wz + 0.16, -0.32), boxAt(0.025, 0.3, 0.46, (s * sh.wing) / 2, wh - 0.04, wz));
    c.push(boxAt(sh.wing, 0.035, 0.32, 0, wh, wz + 0.05, 0.1));
    // Bonnet vents, tow of the exhaust.
    for (const s of [1, -1]) c.push(boxAt(0.3, 0.012, 0.16, s * 0.42, sh.hood + 0.035 - (1.32 - sh.cowl) * 0.07, 1.34, 0.12));
    add(c, carbon);
    add([boxAt(sh.wing, 0.025, 0.13, 0, wh + 0.07, wz - 0.13, 0.42), boxAt(0.17, 0.11, 0.09, 0.98, sh.hood + 0.13, sh.cowl - 0.3), boxAt(0.17, 0.11, 0.09, -0.98, sh.hood + 0.13, sh.cowl - 0.3)], flat);

    // Faces: grille, lamps.
    const z = L + 0.012, dark: THREE.BufferGeometry[] = [boxAt(1.3, 0.17, 0.03, 0, 0.3, z)], lights: THREE.BufferGeometry[] = [], tails: THREE.BufferGeometry[] = [];
    const y = sh.nose - 0.075;
    if (sh.grille === 0) dark.push(boxAt(0.27, 0.13, 0.03, 0.17, y, z), boxAt(0.27, 0.13, 0.03, -0.17, y, z));
    if (sh.grille === 1) dark.push(boxAt(0.62, 0.24, 0.03, 0, y - 0.04, z));
    if (sh.grille === 2) dark.push(boxAt(0.95, 0.055, 0.03, 0, y, z));
    if (sh.grille === 3) for (let i = 0; i < 3; i++) dark.push(boxAt(0.7, 0.035, 0.03, 0, y - 0.06 + i * 0.055, z));
    for (const s of [1, -1]) {
      dark.push(boxAt(0.32, 0.12, 0.03, s * 0.56, y, z - 0.004));
      if (sh.lamps === 0) lights.push(boxAt(0.1, 0.075, 0.03, s * 0.49, y, z + 0.008), boxAt(0.1, 0.075, 0.03, s * 0.63, y, z + 0.008));
      if (sh.lamps === 1) lights.push(boxAt(0.27, 0.035, 0.03, s * 0.56, y + 0.03, z + 0.008), boxAt(0.07, 0.05, 0.03, s * 0.48, y - 0.025, z + 0.008));
      if (sh.lamps === 2) lights.push(boxAt(0.28, 0.05, 0.03, s * 0.56, y, z + 0.008, 0, 0, s * 0.18));
      if (sh.lamps === 3) { const g = new THREE.CylinderGeometry(0.055, 0.055, 0.03, 18); g.rotateX(Math.PI / 2); g.translate(s * 0.56, y, z + 0.01); lights.push(g); }
      const ty = sh.deck - 0.14;
      dark.push(boxAt(0.46, 0.14, 0.03, s * 0.55, ty, -z));
      if (sh.lamps % 2) tails.push(boxAt(0.4, 0.035, 0.03, s * 0.55, ty + 0.025, -z - 0.008), boxAt(0.4, 0.02, 0.03, s * 0.55, ty - 0.03, -z - 0.008));
      else tails.push(boxAt(0.17, 0.08, 0.03, s * 0.64, ty, -z - 0.008), boxAt(0.13, 0.05, 0.03, s * 0.44, ty, -z - 0.008));
    }
    dark.push(boxAt(0.95, 0.15, 0.03, 0, 0.36, -z));
    tails.push(boxAt(0.12, 0.05, 0.03, 0, 0.27, -z - 0.012));
    // Third brake light under the wing.
    tails.push(boxAt(0.62, 0.035, 0.03, 0, wh - 0.035, wz - 0.12));
    add(dark, black, false); add(lights, lamp, false); add(tails, this.brake, false);

    glowTex ??= halo();
    const gm = new THREE.MeshBasicMaterial({ map: glowTex, color: "#ff1a0a", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
    this.own.push(gm);
    for (const [x, gy, w, h, gz] of [[0.55, sh.deck - 0.14, 1.25, 0.85, -z - 0.09], [-0.55, sh.deck - 0.14, 1.25, 0.85, -z - 0.09], [0, wh - 0.035, 1.5, 0.5, wz - 0.18]]) {
      const pg = new THREE.PlaneGeometry(w, h), q = new THREE.Mesh(pg, gm);
      q.position.set(x, gy, gz); q.rotation.y = Math.PI; q.visible = false; q.renderOrder = 4;
      this.own.push(pg); this.glows.push(q); this.body.add(q);
    }

    wheelParts ??= wheelGeometry();
    for (let i = 0; i < 4; i++) {
      const hub = new THREE.Group(), spin = new THREE.Group(), left = i % 2 === 0;
      for (const [g, m] of [[wheelParts.tyre, rubber], [wheelParts.rim, rimMat], [wheelParts.disc, disc], [wheelParts.back, black]] as const) {
        const q = new THREE.Mesh(g, m); q.castShadow = m === rubber; q.receiveShadow = true; spin.add(q);
      }
      if (!left) hub.scale.x = -1;
      hub.add(spin);
      this.wheels.push({ hub, spin });
      this.root.add(hub);
    }
    this.root.add(this.body);
  }
  /** Dim tail lamps while driving; full red with a glow while braking. */
  setBrake(on: boolean) {
    this.brake.emissiveIntensity = on ? 2.6 : 0.12;
    for (const g of this.glows) g.visible = on;
  }
  dispose() { this.own.forEach((o) => o.dispose()); this.root.removeFromParent(); }
}
