import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clamp, fbm, lerp, noise2, rng, smooth } from "../math";
import { KERB, driftHeight, meander, patchEdge, SHOULDER, shoulder, WALL_T, type Solid, type ThemeId, type Track } from "../track";
import type { Weather } from "../surface";
import { terrainOf } from "../terrain";
import { banner, grain, roadTexture, waterNormal } from "./textures";

export interface Theme {
  sky: [string, string, string]; // zenith, horizon, ground bounce
  sun: string; sunPower: number; sunDir: [number, number, number]; hemi: number;
  fog: string; water: string; deep: string;
  grass: string[]; tuft: string[]; rock: string[]; moss: string;
  needles: string[]; leafy: string[] | null; flower: string | null;
}

export const THEMES: Record<ThemeId, Theme> = {
  summer: {
    sky: ["#3f8fd2", "#cfe9ef", "#7c8a5a"], sun: "#fff1d6", sunPower: 3.4, sunDir: [-0.55, 0.95, 0.42], hemi: 1.15,
    fog: "#bfe0e4", water: "#6fcfd0", deep: "#2f9ba8",
    grass: ["#7f9427", "#93a531", "#667f22"], tuft: ["#8ea62f", "#a7ba42", "#6c8a26"], rock: ["#6d6259", "#857a6e", "#544b45"], moss: "#8c9426",
    needles: ["#1f6b2f", "#2f8a35", "#17513a"], leafy: null, flower: "#e0322b",
  },
  autumn: {
    sky: ["#5b93bd", "#f1dcc0", "#8a6b45"], sun: "#ffdcaa", sunPower: 3.3, sunDir: [0.62, 0.72, 0.4], hemi: 1.05,
    fog: "#e2d3bd", water: "#5fa9ae", deep: "#2a6f80",
    grass: ["#8c7f2c", "#a08e35", "#776a26"], tuft: ["#b39a3a", "#9c8a33", "#c4a648"], rock: ["#6e625b", "#8a7d72", "#524843"], moss: "#91802a",
    needles: ["#2b5f34", "#3c7a3a", "#1f4a36"], leafy: ["#d9772a", "#e3a02f", "#b8432a", "#cf8d2a"], flower: "#e9b32a",
  },
  dusk: {
    sky: ["#4a62a8", "#ffc79a", "#8d7a62"], sun: "#ffc48c", sunPower: 3.9, sunDir: [-0.8, 0.55, 0.3], hemi: 1.75,
    fog: "#e8c3a6", water: "#93a9bd", deep: "#4a5f8c",
    grass: ["#728a30", "#889c3a", "#5c742c"], tuft: ["#8f9a3a", "#a9aa48", "#6d7d2e"], rock: ["#75605a", "#927a70", "#574640"], moss: "#7e842a",
    needles: ["#1f5a38", "#2f7440", "#1a453a"], leafy: ["#7f9c33", "#97ab3a", "#6a8a2f"], flower: "#e85a4a",
  },
  winter: {
    sky: ["#6ea6d6", "#eaf3f8", "#a9bcc9"], sun: "#fff3e2", sunPower: 2.7, sunDir: [0.5, 0.62, -0.5], hemi: 1.2,
    fog: "#dfeaf1", water: "#8fbfd0", deep: "#4a86a4",
    grass: ["#eef4f8", "#e2ebf1", "#f6fafc"], tuft: ["#a59a6d", "#c9c4a4", "#8d8662"], rock: ["#6b7178", "#8b9299", "#50565d"], moss: "#dfe8ee",
    needles: ["#23503f", "#2f6249", "#d9e6ec"], leafy: null, flower: null,
  },
};

export type Quality = "low" | "high";

const col = (hex: string) => new THREE.Color(hex);

export class World {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  readonly bounds: { x0: number; x1: number; z0: number; z1: number; cx: number; cz: number };
  readonly theme: Theme;
  private readonly timeU = { value: 0 };
  private readonly waters: THREE.Texture[] = [];
  private readonly lamps: THREE.MeshStandardMaterial[] = [];

  private shade!: (x: number, z: number, y: number, up: number) => THREE.Color;
  private landMat: THREE.Material | null = null;
  private readonly solids: Solid[] = [];

  constructor(readonly track: Track, readonly scene: THREE.Scene, weather: Weather, quality: Quality) {
    const th = (this.theme = THEMES[track.def.theme]);
    const xs = track.s.map((p) => p.x), zs = track.s.map((p) => p.z);
    const b = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), cx: 0, cz: 0 };
    b.cx = (b.x0 + b.x1) / 2; b.cz = (b.z0 + b.z1) / 2;
    this.bounds = b;

    const rain = weather === "rain";
    const fog = col(th.fog);
    if (rain) fog.lerp(col("#8a97a0"), 0.55);
    scene.background = null;
    scene.fog = new THREE.Fog(fog, rain ? 90 : 170, rain ? 420 : 720);
    this.sky(th, fog, rain);
    const hemi = new THREE.HemisphereLight(col(th.sky[1]), col(th.sky[2]), th.hemi * (rain ? 1.15 : 1));
    this.group.add(hemi);
    const sun = (this.sun = new THREE.DirectionalLight(col(th.sun), th.sunPower * (rain ? 0.35 : 1)));
    const dir = new THREE.Vector3(...th.sunDir).normalize();
    const R = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2 + 26;
    sun.target.position.set(b.cx, 6, b.cz);
    sun.position.copy(sun.target.position).addScaledVector(dir, 260);
    sun.castShadow = true;
    const S = sun.shadow;
    S.mapSize.setScalar(quality === "high" ? 4096 : 2048);
    S.camera.left = -R; S.camera.right = R; S.camera.top = R * 0.86; S.camera.bottom = -R * 0.86;
    S.camera.near = 40; S.camera.far = 480;
    S.bias = -0.0004; S.normalBias = 0.12; S.radius = 2;
    this.group.add(sun, sun.target);

    const terrain = this.terrain();
    this.road(weather);
    this.water(rain);
    this.plants(terrain, quality);
    this.startGate();
    track.addSolids(this.solids);
    scene.add(this.group);
  }

  update(time: number, go: number) {
    this.timeU.value = time;
    this.waters.forEach((w, i) => w.offset.set(time * (0.012 + i * 0.01), time * (i ? 0.35 : 0.017)));
    // Three red lamps light up during the countdown, then all turn green.
    this.lamps.forEach((m, i) => {
      const on = go < 0 ? go > -3 + i : go < 2.5;
      m.emissive.set(go < 0 ? "#ff2a1a" : "#8dff2a");
      m.emissiveIntensity = on ? 5 : 0;
    });
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const q of mats) {
        for (const v of Object.values(q)) if (v instanceof THREE.Texture) v.dispose();
        q.dispose();
      }
    });
    this.sun.shadow.map?.dispose();
  }

  /* ------------------------------------------------------------------ sky */

  private sky(th: Theme, fog: THREE.Color, rain: boolean) {
    const top = col(th.sky[0]);
    if (rain) top.lerp(col("#6c7982"), 0.7);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: top }, low: { value: fog }, sun: { value: new THREE.Vector3(...th.sunDir).normalize() }, glow: { value: col(th.sun) }, amt: { value: rain ? 0 : 1 } },
      vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
      fragmentShader: `uniform vec3 top, low, sun, glow; uniform float amt; varying vec3 d;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){ vec3 v = normalize(d); float y = max(v.y, 0.);
          vec3 c = mix(low, top, pow(smoothstep(0., .75, y), .7));
          vec2 q = v.xz / (y + .18) * 1.6; float cl = n(q)*.55 + n(q*2.3)*.3 + n(q*5.1)*.15;
          c = mix(c, vec3(1.), smoothstep(.52, .8, cl) * smoothstep(.03, .3, y) * .55 * amt);
          float s = max(dot(v, sun), 0.); c += glow * (pow(s, 380.) * 2.2 + pow(s, 9.) * .16) * amt;
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const m = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), mat);
    m.position.set(this.bounds.cx, 0, this.bounds.cz);
    m.renderOrder = -10;
    m.name = "sky";
    this.group.add(m);
  }

  /* -------------------------------------------------------------- terrain */

  private terrain() {
    const t = this.track, th = this.theme, seed = t.def.seed, L = terrainOf(t);
    const { nx, nz, cell, H } = L, X = (i: number) => L.x0 + i * cell, Z = (j: number) => L.z0 + j * cell;
    const pos = new Float32Array(H.length * 3), colr = new Float32Array(H.length * 3);
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const q = j * (nx + 1) + i;
      pos[q * 3] = X(i); pos[q * 3 + 1] = H[q]; pos[q * 3 + 2] = Z(j);
    }
    const idx = new Uint32Array(nx * nz * 6);
    let w = 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, c = a + nx + 1;
      // Split each cell along its flatter diagonal: cliffs get cleaner edges.
      if (Math.abs(H[a] - H[c + 1]) < Math.abs(H[a + 1] - H[c])) idx.set([a, c, c + 1, a, c + 1, a + 1], w);
      else idx.set([a, c, a + 1, a + 1, c, c + 1], w);
      w += 6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const nrm = geo.attributes.normal as THREE.BufferAttribute;
    const G = th.grass.map(col), K = th.rock.map(col), moss = col(th.moss), c = new THREE.Color();
    const shade = (x: number, z: number, y: number, up: number) => {
      const n = fbm(x / 9, z / 9 + seed), m = noise2(x / 2.3, z / 2.3);
      const steep = smooth(0.86, 0.66, up + (m - 0.5) * 0.12);
      c.copy(G[0]).lerp(G[1], smooth(0.4, 0.7, n)).lerp(G[2], smooth(0.55, 0.85, m) * 0.6);
      const rock = new THREE.Color().copy(K[0]).lerp(K[1], n).lerp(K[2], smooth(0.5, 0.9, noise2(x / 3 + y * 0.7, z / 3)) * 0.8);
      const lip = smooth(0.9, 0.8, up) * (1 - steep);
      c.lerp(moss, lip * 0.7).lerp(rock, steep);
      if (y < 0.8) c.lerp(K[2], 0.35);
      return c;
    };
    for (let q = 0; q < H.length; q++) shade(pos[q * 3], pos[q * 3 + 2], H[q], nrm.getY(q)).toArray(colr, q * 3);
    this.shade = shade; this.landMat = null;
    geo.setAttribute("color", new THREE.BufferAttribute(colr, 3));
    const detail = grain(256, [214, 214, 214], 34, 3, 70);
    detail.repeat.set(1, 1);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, map: detail, bumpMap: detail, bumpScale: 3.5 });
    // World-space detail from above, and from the side on cliffs.
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace("#include <uv_vertex>", `#include <uv_vertex>
        vec2 wuv = position.xz * .16; vec3 an = abs(normal);
        if (an.y < .6) wuv = an.x > an.z ? position.zy * vec2(.16,.1) : position.xy * vec2(.16,.1);
        vMapUv = wuv; vBumpMapUv = wuv;`);
    };
    this.landMat = mat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.group.add(mesh);

    const at = (x: number, z: number) => {
      const i = Math.round((x - L.x0) / cell), j = Math.round((z - L.z0) / cell);
      return { h: L.plant(x, z), d: L.dist(x, z), up: i < 0 || j < 0 || i > nx || j > nz ? 0 : nrm.getY(j * (nx + 1) + i) };
    };
    return at;
  }

  /* ----------------------------------------------------------------- road */

  private road(weather: Weather) {
    const t = this.track, winter = t.def.theme === "winter", rain = weather === "rain";
    const H = t.half, up = new THREE.Vector3(0, 1, 0);
    void up;
    /** Sweeps a cross-section (lateral, height above the road, colour) along the lap. */
    type P = [number, number, THREE.Color?];
    const sweep = (sec: (i: number) => P[] | null, uv: (i: number, p: number, d: number) => [number, number], closed = true, split = false) => {
      const pos: number[] = [], uvs: number[] = [], cl: number[] = [], id: number[] = [];
      let prev = -1, count = 0;
      for (let i = 0; i <= (closed ? t.n : t.n - 1); i++) {
        const s = t.s[i % t.n], q = sec(i % t.n);
        if (!q) { prev = -1; continue; }
        const base = pos.length / 3;
        const ring = split ? q.flatMap((v, k) => (k && k < q.length - 1 ? [v, v] : [v])) : q;
        ring.forEach(([d, h, c], k) => {
          pos.push(s.x + s.tz * d, s.y + s.bank * d + h, s.z - s.tx * d);
          uvs.push(...uv(i, k, d));
          const cc = c ?? WHITE;
          cl.push(cc.r, cc.g, cc.b);
        });
        if (prev >= 0 && ring.length === count) {
          for (let k = 0; k < ring.length - 1; k += split ? 2 : 1) {
            const a = prev + k, b = base + k;
            // Lateral order runs from left (+) to right (−): this winding faces up.
            id.push(a, a + 1, b, b, a + 1, b + 1);
          }
        }
        prev = base; count = ring.length;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      g.setAttribute("color", new THREE.Float32BufferAttribute(cl, 3));
      g.setIndex(id);
      g.computeVertexNormals();
      return g;
    };
    const add = (g: THREE.BufferGeometry, m: THREE.Material, cast = false) => {
      const q = new THREE.Mesh(g, m);
      q.receiveShadow = true; q.castShadow = cast;
      this.group.add(q);
      return q;
    };
    const solid = (i: number) => t.s[i].gap < 0;

    const paved = (i: number) => solid(i) && !(t.s[i].dirt && t.s[(i + 1) % t.n].dirt && t.s[(i - 1 + t.n) % t.n].dirt);
    const W = H + KERB;
    if (t.def.gravel) {
      // Gravel stretches: full width with worn wheel tracks and a loose, paler crown.
      const g = grain(256, [196, 180, 156], 46, 21, 60), m = new THREE.MeshStandardMaterial({ map: g, bumpMap: g, bumpScale: 5, vertexColors: true, roughness: rain ? 0.7 : 1 });
      const crown = col("#b79c74"), rut = col("#8a7150"), side = col("#a08a5e");
      add(sweep((i) => (solid(i) && t.s[i].dirt ? [[W + 0.3, -0.02, side], [H * 0.86, 0.012, crown], [H * 0.56, 0.008, rut], [H * 0.3, 0.012, rut], [0, 0.016, crown], [-H * 0.3, 0.012, rut], [-H * 0.56, 0.008, rut], [-H * 0.86, 0.012, crown], [-W - 0.3, -0.02, side]] : null), (i, _, d) => [d / 5, (i * t.ds) / 5]), m);
    }
    const tex = roadTexture(winter, t.def.seed);
    const asphalt = new THREE.MeshStandardMaterial({ map: tex, roughness: rain ? 0.32 : winter ? 0.8 : 0.9, metalness: 0, envMapIntensity: rain ? 1.1 : 0.45 });
    add(sweep((i) => (paved(i) ? [[H + 0.02, 0], [H / 2, 0], [0, 0], [-H / 2, 0], [-H - 0.02, 0]] : null), (i, _, d) => [d / (2 * H) + 0.5, (i * t.ds) / 13]), asphalt);

    // Kerbs: red and white blocks of about 2.6 m, an even number round the lap so they meet.
    const red = col("#d3202a"), white = col("#eceae4"), blocks = Math.round(t.length / 2.6 / 2) * 2;
    const kc = (i: number) => (Math.floor(((i + 0.01) / t.n) * blocks) % 2 ? red : white);
    const kerbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rain ? 0.35 : 0.62 });
    for (const sg of [1, -1]) {
      const sec = (i: number): P[] | null => {
        if (!paved(i) || t.s[i].dirt || (t.s[(i + t.n - 1) % t.n].stream >= 0 && t.s[(i + 1) % t.n].stream >= 0)) return null;
        const q: P[] = [[sg * H, 0.005, kc(i)], [sg * (H + KERB * 0.28), 0.05, kc(i)], [sg * (H + KERB * 0.72), 0.055, kc(i)], [sg * (H + KERB), 0.012, kc(i)]];
        return sg > 0 ? q.reverse() : q;
      };
      add(hardStripes(sweep(sec, () => [0, 0]), 4), kerbMat);
      // A thin pale line between asphalt and kerb.
      add(sweep((i) => (solid(i) && !t.s[i].dirt && t.s[i].stream < 0 ? (sg > 0 ? [[H, 0.012], [H - 0.16, 0.012]] : [[-H + 0.16, 0.012], [-H, 0.012]]) : null), () => [0, 0]),
        new THREE.MeshStandardMaterial({ color: "#d8d6d0", roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -1 }));
    }

    // Run-off areas.
    const grassy = grain(256, [150, 150, 150], 60, 5, 60), gravelly = grain(256, [178, 168, 150], 46, 6, 40);
    for (const kind of ["grass", "gravel"] as const) for (const sg of [1, -1]) {
      const g = sweep((i) => {
        const s = t.s[i], run = sg > 0 ? s.runL : s.runR, k = sg > 0 ? s.kindL : s.kindR;
        if (!solid(i) || (k === kind ? run : 0) < 0.31) return null;
        const a = sg * (H + KERB - 0.05), b = sg * (H + KERB + run + 0.1);
        return sg > 0 ? [[b, 0.004], [a, 0.004]] : [[a, 0.004], [b, 0.004]];
      }, (i, _, d) => [d / 3, (i * t.ds) / 3]);
      if (!g.index?.count) continue;
      add(g, new THREE.MeshStandardMaterial({ map: kind === "grass" ? grassy : gravelly, color: kind === "grass" ? (winter ? "#ffffff" : this.theme.grass[1]) : "#d8c6a2", roughness: 1 }));
    }

    // Open edges: a verge that runs out into the land, and the road's own footing under it.
    for (const sg of [1, -1]) {
      const lim = (i: number) => W + (sg > 0 ? t.s[i].runL : t.s[i].runR);
      const g = sweep((i) => {
        const s = t.s[i];
        if (!solid(i) || (sg > 0 ? s.edgeL : s.edgeR) === "wall" || t.streams.some((q) => Math.abs(t.delta(q.mid, i * t.ds)) < q.width / 2 + 0.5)) return null;
        const a = lim(i), q: P[] = [0, 1, 2, 3.2, SHOULDER].map((e) => {
          const d = sg * (a + e - (e ? 0 : 0.06)), y = s.y + s.bank * sg * a + shoulder(e);
          return [d, y - s.y - s.bank * d + (e ? 0 : -0.004), this.shade(s.x + s.tz * d, s.z - s.tx * d, y, 1).clone()] as P;
        });
        return sg > 0 ? q.reverse() : q;
      }, () => [0, 0]);
      if (g.index?.count) add(g, this.landMat!);
      const dark = col(winter ? "#8f9aa3" : "#4b4438");
      const f = sweep((i) => (solid(i) ? (sg > 0 ? [[lim(i) + 0.1, -1.7, dark], [lim(i), -0.01, dark]] : [[-lim(i), -0.01, dark], [-lim(i) - 0.1, -1.7, dark]]) : null), () => [0, 0]);
      add(f, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
    }

    // Concrete walls with a pale cap, deep footings near ravines, open rails over brooks.
    const cap = col(winter ? "#f3f7fa" : "#b9b8b3"), face = col("#5a5a60"), foot = col("#3e3e44");
    const near = (i: number) => Math.min(99, ...t.jumps.map((j) => Math.min(Math.abs(t.delta(j.a, i * t.ds)), Math.abs(t.delta(j.b, i * t.ds)))));
    const wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, map: grain(128, [226, 226, 226], 22, 8, 24) });
    const wallH = 0.92;
    for (const sg of [1, -1]) {
      const sec = (i: number): P[] | null => {
        const s = t.s[i];
        if (!solid(i) || (sg > 0 ? s.edgeL : s.edgeR) !== "wall") return null;
        const a = H + KERB + (sg > 0 ? s.runL : s.runR), b = a + WALL_T, deep = near(i) < 34 ? 13 : 3.4;
        const lo = s.stream >= 0 ? 0.42 : -0.2;
        const q: P[] = [[sg * a, lo, face], [sg * a, wallH, face], [sg * a, wallH, cap], [sg * b, wallH, cap], [sg * b, wallH, foot], [sg * b, s.stream >= 0 ? 0.42 : -deep, foot]];
        return sg > 0 ? q.reverse() : q;
      };
      add(sweep(sec, (i, k) => [k * 0.4, i / 4], true, false), wallMat, true).geometry = flatWalls(sweep(sec, (i, k) => [k * 0.4, i / 4]));
    }

    // Closed ends where a wall stops.
    const ends: THREE.BufferGeometry[] = [];
    for (const sg of [1, -1]) for (let i = 0; i < t.n; i++) {
      const on = (q: number) => (sg > 0 ? t.s[(q + t.n) % t.n].edgeL : t.s[(q + t.n) % t.n].edgeR) === "wall" && solid((q + t.n) % t.n);
      if (!on(i) || (on(i - 1) && on(i + 1))) continue;
      const s = t.s[i], g = new THREE.BoxGeometry(WALL_T, wallH + 1, 0.12), d = sg * (W + (sg > 0 ? s.runL : s.runR) + WALL_T / 2);
      g.rotateY(Math.atan2(s.tx, s.tz)); g.translate(s.x + s.tz * d, s.y + s.bank * d + (wallH - 1) / 2, s.z - s.tx * d);
      ends.push(g);
    }
    if (ends.length) add(mergeGeometries(ends), new THREE.MeshStandardMaterial({ color: "#6d6d72", roughness: 0.85 }), true);

    // Where the road breaks off: a concrete face down into the ravine, with hazard stripes.
    const edgeMat = new THREE.MeshStandardMaterial({ color: "#4a4a50", roughness: 0.9, map: grain(128, [220, 220, 220], 30, 9, 40), side: THREE.DoubleSide });
    const hazard = new THREE.MeshStandardMaterial({ color: "#f5f2ea", roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const j of t.jumps) {
      let a = t.index(j.a), b = t.index(j.b);
      while (t.s[a].gap >= 0) a = (a - 1 + t.n) % t.n;
      while (t.s[(a + 1) % t.n].gap < 0) a = (a + 1) % t.n;
      while (t.s[b].gap >= 0) b = (b + 1) % t.n;
      while (t.s[(b - 1 + t.n) % t.n].gap < 0) b = (b - 1 + t.n) % t.n;
      for (const i of [a, b]) {
        const s = t.s[i], W = H + KERB + WALL_T + 0.3;
        const g = new THREE.BufferGeometry();
        const v = (d: number, h: number) => [s.x + s.tz * d, s.y + s.bank * d + h, s.z - s.tx * d];
        g.setAttribute("position", new THREE.Float32BufferAttribute([...v(W, 0), ...v(-W, 0), ...v(W, -14), ...v(-W, -14)], 3));
        g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 4, 0, 0, 4, 4, 4], 2));
        g.setIndex([0, 1, 2, 2, 1, 3]); g.computeVertexNormals();
        add(g, edgeMat, true);
      }
      // Arrow chevrons on the ramp.
      for (let q = 0; q < 3; q++) {
        const pts: number[] = [];
        const at = (m: number, d: number) => { const p = t.point(m, d); pts.push(p.x, p.y + 0.03, p.z); };
        const m0 = j.a - 12.5 + q * 4;
        for (const sg of [1, -1]) {
          const tri = [[m0 + 2.2, 0], [m0 + 3, 0], [m0, sg * 3.6], [m0 + 0.8, sg * 3.6]] as const;
          const order = sg > 0 ? [0, 1, 2, 2, 1, 3] : [0, 2, 1, 2, 3, 1];
          for (const o of order) at(tri[o][0], tri[o][1]);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); g.computeVertexNormals();
        add(g, hazard);
      }
    }

    // Snowdrifts along the edges, placed where the cars feel them.
    if (t.drifts.length) {
      const all: THREE.BufferGeometry[] = [], NU = 16, NV = 10, tone = new THREE.Color();
      for (const q of t.drifts) {
        const pos: number[] = [], cl: number[] = [], id: number[] = [];
        for (let i = 0; i <= NU; i++) for (let k = 0; k <= NV; k++) {
          const u = (i / NU) * 2 - 1, v = (k / NV) * 2 - 1, d = q.d + v * q.wide, p = t.point(q.s + u * q.len, d);
          const up = driftHeight(q, u, v), e = Math.abs(d) - W;
          pos.push(p.x, p.y + (e > 0 ? shoulder(e) : 0) + up * 1.5 - (up < 0.02 ? 0.12 : 0), p.z);
          tone.set("#9dbdd6").lerp(WHITE, clamp((up / q.high) * 1.15, 0, 1)); cl.push(tone.r, tone.g, tone.b);
          if (i && k) { const a = (i - 1) * (NV + 1) + k - 1, b = a + NV + 1; id.push(a, a + 1, b, b, a + 1, b + 1); }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(cl, 3));
        g.setIndex(id); g.computeVertexNormals();
        if (g.attributes.normal.getY(Math.floor(((NU + 1) * (NV + 1)) / 2)) < 0) { g.setIndex(id.map((_, k) => id[k - (k % 3) + [0, 2, 1][k % 3]])); g.computeVertexNormals(); }
        all.push(g);
      }
      add(mergeGeometries(all), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), true);
    }

    // Puddles, oil and ice.
    for (const p of t.patches) {
      const N = 40, pos: number[] = [], id: number[] = [];
      const c0 = t.point(p.s, p.d);
      pos.push(c0.x, c0.y + 0.022, c0.z);
      for (let q = 0; q < N; q++) {
        const a = (q / N) * Math.PI * 2, r = patchEdge(a, p.seed);
        const w = t.point(p.s + Math.cos(a) * r * p.len, clamp(p.d + Math.sin(a) * r * p.wide, -H, H));
        pos.push(w.x, w.y + 0.022, w.z);
        id.push(0, q + 1, ((q + 1) % N) + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(id); g.computeVertexNormals();
      const nn = g.attributes.normal;
      if (nn.getY(0) < 0) { g.setIndex(id.map((_, k) => id[k - (k % 3) + [0, 2, 1][k % 3]])); g.computeVertexNormals(); }
      const look = { water: { color: "#6f8f9a", roughness: 0.04, metalness: 0.35, opacity: 0.78 }, oil: { color: "#0b0a10", roughness: 0.12, metalness: 0.75, opacity: 0.93 }, ice: { color: "#a9d3ea", roughness: 0.08, metalness: 0.15, opacity: 0.85 } }[p.kind];
      const mat = new THREE.MeshPhysicalMaterial({ ...look, transparent: true, envMapIntensity: 1.4, polygonOffset: true, polygonOffsetFactor: -3, iridescence: p.kind === "oil" ? 1 : 0, iridescenceIOR: 1.6 });
      const mesh = add(g, mat);
      mesh.renderOrder = 1;
    }
  }

  /* ---------------------------------------------------------------- water */

  private water(rain: boolean) {
    const t = this.track, th = this.theme, b = this.bounds;
    const n1 = waterNormal();
    n1.repeat.set(34, 34);
    this.waters.push(n1);
    const sea = new THREE.MeshStandardMaterial({ color: col(th.water).lerp(col(th.deep), 0.35), roughness: 0.14, metalness: 0.1, normalMap: n1, normalScale: new THREE.Vector2(0.16, 0.16), envMapIntensity: rain ? 0.7 : 1 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), sea);
    m.rotation.x = -Math.PI / 2;
    m.position.set(b.cx, 0, b.cz);
    m.receiveShadow = true;
    this.group.add(m);

    // Brooks: a ribbon that crosses the road and runs on through its bed on both sides.
    if (!t.streams.length) return;
    const n2 = waterNormal();
    this.waters.push(n2);
    const mat = new THREE.MeshPhysicalMaterial({ color: col(th.water).lerp(col("#ffffff"), 0.1), roughness: 0.07, metalness: 0.1, normalMap: n2, normalScale: new THREE.Vector2(0.28, 0.28), transparent: true, opacity: 0.8, envMapIntensity: 1.3 });
    for (const s of t.streams) {
      const p = t.point(s.mid), pos: number[] = [], uv: number[] = [], id: number[] = [];
      const W = s.width / 2 + 0.7, reach = t.half + KERB + 1;
      let q = 0;
      for (let v = -80; v <= 80; v += 1, q++) {
        for (const e of [-1, -0.5, 0, 0.5, 1]) {
          if (Math.abs(v) <= reach) {
            // On the road the water follows its curve and banking, with a slightly ragged edge.
            const w = t.point(s.mid + e * (s.width / 2 + (Math.abs(e) === 1 ? Math.sin(v * 1.7 + e) * 0.22 : 0)), v);
            pos.push(w.x, w.y + 0.035, w.z);
          } else {
            const u = meander(v) + e * W;
            pos.push(p.x + p.tz * v + p.tx * u, p.y - 0.37, p.z - p.tx * v + p.tz * u);
          }
          uv.push(((e + 1) / 2) * (s.width / 9), v / 9);
        }
        if (q) for (let k = 0; k < 4; k++) { const a = (q - 1) * 5 + k; id.push(a, a + 5, a + 1, a + 1, a + 5, a + 6); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(id); g.computeVertexNormals();
      if (g.attributes.normal.getY(0) < 0) { g.setIndex(id.map((_, k) => id[k - (k % 3) + [0, 2, 1][k % 3]])); g.computeVertexNormals(); }
      const r = new THREE.Mesh(g, mat);
      r.receiveShadow = true; r.renderOrder = 1;
      this.group.add(r);
    }
  }

  /* --------------------------------------------------------------- plants */

  private plants(at: (x: number, z: number) => { h: number; d: number; up: number }, quality: Quality) {
    const t = this.track, th = this.theme, b = this.bounds, r = rng(t.def.seed * 7 + 1);
    const hi = quality === "high";
    const wind = (m: THREE.Material, amp: number) => {
      m.onBeforeCompile = (s) => {
        s.uniforms.uT = this.timeU;
        s.vertexShader = "uniform float uT;\n" + s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
          #ifdef USE_INSTANCING
          vec3 ip = instanceMatrix[3].xyz; float sway = sin(uT*1.7 + ip.x*.35 + ip.z*.27) + .5*sin(uT*3.1 + ip.x*.9);
          transformed.x += sway * ${amp.toFixed(3)} * position.y * position.y; transformed.z += sway * ${(amp * 0.6).toFixed(3)} * position.y * position.y;
          #endif`);
      };
      // Without its own key, every plant would share the first one's shader and sway.
      m.customProgramCacheKey = () => `wind${amp}`;
      return m;
    };
    const scatter = (geo: THREE.BufferGeometry, mat: THREE.Material, want: number, tries: number, ok: (x: number, z: number, p: { h: number; d: number; up: number }) => number, tint: string[], cast: boolean, tilt = 0, body = 0) => {
      const M4: THREE.Matrix4[] = [], C: THREE.Color[] = [];
      const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
      const cs = tint.map(col);
      for (let i = 0; i < tries && M4.length < want; i++) {
        const x = lerp(b.x0 - 50, b.x1 + 50, r()), z = lerp(b.z0 - 50, b.z1 + 50, r());
        const p = at(x, z);
        const s = ok(x, z, p);
        if (s <= 0) continue;
        q.setFromEuler(e.set((r() - 0.5) * tilt, r() * 6.283, (r() - 0.5) * tilt));
        M4.push(new THREE.Matrix4().compose(v.set(x, p.h - 0.06 * s, z), q, sc.set(s, s * (0.85 + r() * 0.35), s)));
        if (body && body * s > 0.28) this.solids.push({ x, z, r: body * s });
        C.push(cs[Math.floor(r() * cs.length)].clone().multiplyScalar(0.82 + r() * 0.36));
      }
      const m = new THREE.InstancedMesh(geo, mat, Math.max(1, M4.length));
      m.count = M4.length;
      M4.forEach((w, i) => { m.setMatrixAt(i, w); m.setColorAt(i, C[i]); });
      m.castShadow = cast; m.receiveShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    const land = (p: { h: number; up: number }) => p.h > 1.6 && p.up > 0.84;
    const brookFree = (x: number, z: number) => t.streams.every((s) => {
      const p = t.point(s.mid);
      return Math.abs((x - p.x) * p.tx + (z - p.z) * p.tz) > s.width / 2 + 2 || Math.abs((x - p.x) * p.tz - (z - p.z) * p.tx) > 85;
    });

    const leaf = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
    const w = t.def.theme === "winter";
    scatter(tuftGeo(r), wind(leaf(), 0.07), hi ? (w ? 5000 : 36000) : w ? 1800 : 11000, 160000, (x, z, p) => (land(p) && p.d > 0.35 && p.d < 16 + r() * 22 && brookFree(x, z) && noise2(x / 6, z / 6) > (w ? 0.45 : 0.16) ? 0.6 + r() * 0.7 : 0), th.tuft, false, 0.25);
    if (!w) scatter(fernGeo(r), wind(leaf(), 0.05), hi ? 700 : 260, 26000, (x, z, p) => (land(p) && p.d > 1.4 && p.d < 45 && brookFree(x, z) && fbm(x / 14, z / 14 + 3) > 0.42 ? 0.8 + r() * 0.9 : 0), ["#55b52c", "#6cc63a", "#3f9a2e"], hi, 0.2);
    if (th.flower) scatter(flowerGeo(r), wind(leaf(), 0.05), hi ? 700 : 250, 16000, (x, z, p) => (land(p) && p.d > 0.7 && brookFree(x, z) && noise2(x / 9 + 40, z / 9) > 0.66 ? 0.7 + r() * 0.6 : 0), [th.flower], false);

    // Trees keep clear of the road's sight lines, thinner near it and in groves further out.
    const placed: [number, number][] = [];
    const spaced = (x: number, z: number, d: number) => {
      if (placed.some((p) => (p[0] - x) ** 2 + (p[1] - z) ** 2 < d * d)) return false;
      placed.push([x, z]);
      return true;
    };
    const wood = (x: number, z: number, p: { h: number; d: number; up: number }, lim: number) =>
      p.h > 2.5 && p.up > 0.8 && p.d > 5.5 && brookFree(x, z) && fbm(x / 22 + 11, z / 22) > lim && spaced(x, z, 2.9) ? 0.75 + r() * 0.75 : 0;
    const bark = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
    for (let k = 0; k < 2; k++) scatter(spruceGeo(rng(91 + k), w, hi), wind(bark(), 0.0011), hi ? 215 : 105, 16000, (x, z, p) => wood(x, z, p, 0.35), ["#ffffff", "#e2f0d8", "#cfe6d8"], true, 0.07, 0.42);
    if (th.leafy) scatter(leafyGeo(rng(17)), wind(bark(), 0.0016), hi ? 200 : 90, 16000, (x, z, p) => wood(x, z, p, 0.33) * 0.9, th.leafy, true, 0.08, 0.42);

    // Bushes fill in between the road and the trees. Cars brush straight through them.
    const bushy = w ? ["#e9f0f4", "#cfdcd6", "#b9cbc0"] : th.leafy ? [...th.leafy, "#5f8a34", "#739a3a"] : ["#4f8f34", "#66a53c", "#3d7a35", "#7fae45"];
    scatter(bushGeo(rng(29)), wind(bark(), 0.012), hi ? 620 : 210, 26000, (x, z, p) => (land(p) && p.d > 2.6 && p.d < 40 && brookFree(x, z) && fbm(x / 12 + 31, z / 12) > 0.43 ? 0.55 + r() * 0.85 : 0), bushy, hi, 0.15);

    // Boulders, plus dark blocks by each jump like marshals' markers.
    const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
    scatter(rockGeo(rng(5)), rockMat, hi ? 170 : 90, 9000, (x, z, p) => (p.h > -2 && p.d > 5 && brookFree(x, z) && noise2(x / 11, z / 11 + 60) > 0.55 ? 0.35 + r() ** 3 * 2.1 : 0), th.rock, true, 0.8, 0.8);
    const blocks: THREE.BufferGeometry[] = [], br = rng(8);
    for (const j of t.jumps) for (const m of [j.a - 1.4, j.b + 1.4]) for (const sg of [1, -1]) for (let k = 0; k < 3; k++) {
      const s = t.s[t.index(m)], p = t.point(m + (br() - 0.5) * 3.5, sg * (t.half + KERB + (sg > 0 ? s.runL : s.runR) + 1.6 + br() * 1.7));
      const g = rockGeo(br);
      const z = 0.8 + br() * 0.55;
      // Where the lap crosses itself, no block may hang over the road below.
      if (t.s.some((q, i) => Math.abs(t.delta(m, i * t.ds)) > 40 && Math.hypot(q.x - p.x, q.z - p.z) < t.half + KERB + 4)) continue;
      this.solids.push({ x: p.x, z: p.z, r: z * 0.85 });
      g.scale(z, z * 0.9, z); g.rotateY(br() * 6); g.translate(p.x, p.y + 0.1, p.z);
      blocks.push(g);
    }
    if (blocks.length) {
      const m = new THREE.Mesh(mergeGeometries(blocks), new THREE.MeshStandardMaterial({ color: "#3a3a40", roughness: 0.85, flatShading: true }));
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }
  }

  /* ----------------------------------------------------------- start gate */

  private startGate() {
    const t = this.track, H = t.half;
    // Chequered line and grid boxes.
    const c = document.createElement("canvas");
    c.width = 256; c.height = 32;
    const g = c.getContext("2d")!;
    for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? "#16161a" : "#f2f0ea"; g.fillRect(i * 16, j * 16, 16, 16); }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.NearestFilter;
    const quad = (s0: number, s1: number, d0: number, d1: number, m: THREE.Material) => {
      const P = [[s0, d0], [s0, d1], [s1, d0], [s1, d1]].map(([s, d]) => t.point(s, d));
      const q = new THREE.BufferGeometry();
      q.setAttribute("position", new THREE.Float32BufferAttribute(P.flatMap((p) => [p.x, p.y + 0.018, p.z]), 3));
      q.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
      q.setIndex([0, 1, 2, 2, 1, 3]); q.computeVertexNormals();
      const mesh = new THREE.Mesh(q, m);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };
    quad(t.startS - 0.8, t.startS + 0.8, H, -H, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
    const paint = new THREE.MeshStandardMaterial({ color: "#e9e7e0", roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 });
    for (let k = 0; k < 8; k++) {
      const s = t.startS - (5 + Math.floor(k / 2) * 8.2 + (k % 2) * 3.6) + 2.75, d = k % 2 ? -2.6 : 2.6;
      quad(s - 0.12, s, d + 1.25, d - 1.25, paint);
      quad(s - 1.3, s, d + 1.25, d + 1.13, paint); quad(s - 1.3, s, d - 1.13, d - 1.25, paint);
    }
    // Gantry.
    const p = t.point(t.startS + 1), W = Math.max(...[-2, 0, 2].map((q) => { const s = t.s[t.index(t.startS + q)]; return Math.max(s.runL, s.runR); })) + H + KERB + 0.9;
    const G = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: "#2b2b30", roughness: 0.5, metalness: 0.6 });
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material = steel) => {
      const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      q.position.set(x, y, z); q.castShadow = true;
      G.add(q);
      return q;
    };
    box(0.4, 9, 0.4, -W, 2, 0); box(0.4, 9, 0.4, W, 2, 0);
    box(W * 2 + 0.4, 1.25, 0.35, 0, 6.3, 0);
    const sign = new THREE.MeshStandardMaterial({ map: banner(`${t.def.name.toUpperCase()}`), roughness: 0.6, emissive: "#ffffff", emissiveIntensity: 0.25 });
    sign.emissiveMap = sign.map;
    for (const f of [1, -1]) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.7, 1.06), sign);
      s.position.set(0, 6.3, 0.19 * f); s.rotation.y = f > 0 ? 0 : Math.PI;
      G.add(s);
    }
    box(2.6, 0.8, 0.3, 0, 5.15, -0.05);
    for (let i = 0; i < 3; i++) {
      const m = new THREE.MeshStandardMaterial({ color: "#1a0a0a", roughness: 0.4 });
      this.lamps.push(m);
      const q = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.1, 20), m);
      q.rotation.x = Math.PI / 2; q.position.set((1 - i) * 0.8, 5.15, -0.24);
      G.add(q);
    }
    G.position.set(p.x, p.y, p.z); G.rotation.y = p.yaw;
    this.group.add(G);
  }
}

const WHITE = new THREE.Color(1, 1, 1);

/** Kerb blocks need crisp colour changes: give every segment its own vertices and one colour. */
function hardStripes(g: THREE.BufferGeometry, ring: number) {
  const f = g.toNonIndexed(), c = f.attributes.color, per = (ring - 1) * 6;
  for (let i = 0; i < c.count; i += per) {
    const r = c.getX(i), gg = c.getY(i), b = c.getZ(i);
    for (let k = 0; k < per && i + k < c.count; k++) c.setXYZ(i + k, r, gg, b);
  }
  g.dispose();
  return f;
}
/** Walls: flat faces across the profile, no colour bleeding between cap and side. */
function flatWalls(g: THREE.BufferGeometry) {
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  g.dispose();
  return f;
}

/* ------------------------------------------------------- plant geometry */

type Tri = [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Color, THREE.Color, THREE.Color];
function build(tris: Tri[]) {
  const pos: number[] = [], c: number[] = [];
  for (const t of tris) for (let k = 0; k < 3; k++) {
    pos.push(...(t[k] as THREE.Vector3).toArray());
    c.push(...(t[k + 3] as THREE.Color).toArray());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
}
/** Plants are lit from above like the ground they stand on, not by each thin blade. */
function softNormals(g: THREE.BufferGeometry, up = 0.9) {
  const n = g.attributes.normal, p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.set(p.getX(i), 0, p.getZ(i)).normalize().multiplyScalar(1 - up).setY(up).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function tuftGeo(r: () => number) {
  const T: Tri[] = [], lo = new THREE.Color(0.55, 0.55, 0.5), hi = new THREE.Color(1.15, 1.15, 1.05);
  for (let i = 0; i < 13; i++) {
    const a = r() * 6.28, d = Math.sqrt(r()) * 0.55, x = Math.cos(a) * d, z = Math.sin(a) * d, b = r() * 6.28, w = 0.045 + r() * 0.03;
    const h = 0.32 + r() * 0.42, lx = x + Math.cos(b) * h * 0.45, lz = z + Math.sin(b) * h * 0.45;
    const px = -Math.sin(b) * w, pz = Math.cos(b) * w;
    T.push([V(x - px, 0, z - pz), V(x + px, 0, z + pz), V(lx, h, lz), lo, lo, hi]);
  }
  return softNormals(build(T), 0.95);
}
function fernGeo(r: () => number) {
  const T: Tri[] = [], lo = new THREE.Color(0.45, 0.5, 0.4), hi = new THREE.Color(1.1, 1.15, 1);
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * 6.28 + r() * 0.4, L = 0.9 + r() * 0.7, dx = Math.cos(a), dz = Math.sin(a), rise = 0.9 + r() * 0.8;
    let p0: THREE.Vector3 | null = null, w0 = 0;
    for (let k = 0; k <= 5; k++) {
      const u = k / 5, p = V(dx * L * u, rise * u * (1.55 - 1.05 * u), dz * L * u), w = 0.13 * Math.sin(Math.PI * Math.min(1, u * 0.86 + 0.14));
      if (p0) {
        const s0 = V(-dz * w0, 0.02, dx * w0), s1 = V(-dz * w, 0.02, dx * w), c0 = lo.clone().lerp(hi, (k - 1) / 5), c1 = lo.clone().lerp(hi, u);
        T.push([p0.clone().sub(s0), p0.clone().add(s0), p.clone().add(s1), c0, c0, c1], [p0.clone().sub(s0), p.clone().add(s1), p.clone().sub(s1), c0, c1, c1]);
      }
      p0 = p; w0 = w;
    }
  }
  return softNormals(build(T), 0.8);
}
function flowerGeo(r: () => number) {
  const T: Tri[] = [], c = new THREE.Color(1, 1, 1), d = new THREE.Color(0.7, 0.7, 0.7);
  for (let i = 0; i < 5; i++) {
    const x = (r() - 0.5) * 0.7, z = (r() - 0.5) * 0.7, y = 0.3 + r() * 0.3;
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * 6.28 + r(), b = a + 1.1;
      T.push([V(x, y, z), V(x + Math.cos(a) * 0.13, y + 0.05, z + Math.sin(a) * 0.13), V(x + Math.cos(b) * 0.13, y + 0.05, z + Math.sin(b) * 0.13), d, c, c]);
    }
  }
  return softNormals(build(T), 1);
}
function trunk(T: Tri[], h: number, r0: number, c: THREE.Color) {
  const N = 6;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * 6.283, b = ((i + 1) / N) * 6.283, r1 = r0 * 0.3;
    const p = [V(Math.cos(a) * r0, -0.6, Math.sin(a) * r0), V(Math.cos(b) * r0, -0.6, Math.sin(b) * r0), V(Math.cos(a) * r1, h, Math.sin(a) * r1), V(Math.cos(b) * r1, h, Math.sin(b) * r1)];
    T.push([p[0], p[2], p[1], c, c, c], [p[1], p[2], p[3], c, c, c]);
  }
}
/** Spruce: whorls of drooping boughs, each a bent, ragged-edged strip that is light at its tip. */
function spruceGeo(r: () => number, snowy: boolean, fine: boolean) {
  const T: Tri[] = [], H = 9 + r() * 2;
  trunk(T, H * 0.96, 0.2, new THREE.Color("#5a4030"));
  const dark = new THREE.Color("#164a26"), mid = new THREE.Color("#2b7a31"), tip = new THREE.Color(snowy ? "#f3f8fb" : "#67b03c");
  const tiers = fine ? 15 : 10;
  for (let t = 0; t < tiers; t++) {
    const u = t / (tiers - 1), y = lerp(1.1, H * 0.95, u ** 0.92), R = lerp(2.5, 0.3, u ** 0.85) * (0.88 + r() * 0.25);
    const n = Math.round(lerp(12, 5, u)), turn = r() * 6.28;
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * 6.283 + (r() - 0.5) * 0.35, L = R * (0.8 + r() * 0.35), dx = Math.cos(a), dz = Math.sin(a);
      const w = L * 0.24 + 0.1, droop = L * (0.34 + r() * 0.22);
      const at = (k: number, s: number, dy = 0) => V(dx * L * k - dz * w * s, y + 0.1 * L * k - droop * k * k * 1.15 + dy, dz * L * k + dx * w * s);
      const root = at(0.02, 0), end = at(1, 0, -0.05), tone = 0.8 + r() * 0.4;
      const cd = dark.clone().multiplyScalar(tone), cm = mid.clone().multiplyScalar(tone), ct = tip.clone().multiplyScalar(snowy ? 1 : tone);
      for (const s of [1, -1]) {
        const a1 = at(0.38, s * 0.85, -0.14 * L), a2 = at(0.52, s * 0.4), a3 = at(0.8, s * 0.72, -0.12 * L), m1 = at(0.45, 0, 0.05), m2 = at(0.78, 0, 0.03);
        // Phones: the same outline in three triangles a side.
        if (!fine) { T.push([root, a1, m1, cd, cm, cm], [m1, a1, a3, cm, ct, ct], [m1, a3, end, cm, ct, ct]); continue; }
        T.push([root, a1, m1, cd, cm, cm], [m1, a1, a2, cm, ct, cm], [m1, a2, m2, cm, cm, cm], [a2, a3, m2, cm, ct, cm], [m2, a3, end, cm, ct, ct]);
      }
    }
  }
  return softNormals(build(T), 0.62);
}
/** Broadleaf: a crown of loose leaf cards round a few lobes. White, tinted per tree. */
function leafyGeo(r: () => number) {
  const T: Tri[] = [];
  trunk(T, 4.4, 0.2, new THREE.Color("#4d3b30"));
  const lobes = Array.from({ length: 7 }, (_, i) => ({ c: V((r() - 0.5) * 2.4, 3.6 + (i / 6) * 2.6, (r() - 0.5) * 2.4), R: 1.35 + r() * 0.6 }));
  for (const l of lobes) for (let i = 0; i < 62; i++) {
    const z = r() * 2 - 1, a = r() * 6.283, q = Math.sqrt(1 - z * z), n = V(q * Math.cos(a), z, q * Math.sin(a));
    const p = l.c.clone().addScaledVector(n, l.R * (0.78 + r() * 0.28)), s = 0.24 + r() * 0.2;
    const u = V(r() - 0.5, r() - 0.5, r() - 0.5).cross(n).normalize().multiplyScalar(s), w = n.clone().cross(u).normalize().multiplyScalar(s * 0.8).addScaledVector(n, 0.1);
    const g = 0.62 + 0.42 * (n.y * 0.5 + 0.5) + r() * 0.16, c = new THREE.Color(g, g, g), c2 = new THREE.Color(g * 0.8, g * 0.78, g * 0.8);
    T.push([p.clone().sub(u), p.clone().sub(w), p.clone().add(u), c2, c, c2], [p.clone().sub(u), p.clone().add(u), p.clone().add(w), c2, c2, c]);
  }
  const g = build(T), n = g.attributes.normal, p = g.attributes.position, mid = V(0, 4.6, 0), v = V(0, 0, 0);
  for (let i = 0; i < n.count; i++) { v.set(p.getX(i), p.getY(i), p.getZ(i)).sub(mid).normalize(); v.y += 0.5; v.normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  return g;
}
/** A low, round shrub of leaf cards. White, tinted per plant. */
function bushGeo(r: () => number) {
  const T: Tri[] = [];
  for (let i = 0; i < 58; i++) {
    const y = r(), a = r() * 6.283, q = Math.sqrt(1 - y * y * 0.9), n = V(q * Math.cos(a), y, q * Math.sin(a));
    const p = V(n.x * 0.85, 0.12 + n.y * 0.85, n.z * 0.85).multiplyScalar(0.72 + r() * 0.34), s = 0.17 + r() * 0.15;
    const u = V(r() - 0.5, r() - 0.5, r() - 0.5).cross(n).normalize().multiplyScalar(s), w = n.clone().cross(u).normalize().multiplyScalar(s).addScaledVector(n, 0.07);
    const g = 0.5 + 0.5 * y + r() * 0.16, c = new THREE.Color(g, g, g), d = new THREE.Color(g * 0.76, g * 0.78, g * 0.74);
    T.push([p.clone().sub(u), p.clone().sub(w), p.clone().add(u), d, c, d], [p.clone().sub(u), p.clone().add(u), p.clone().add(w), d, d, c]);
  }
  return softNormals(build(T), 0.7);
}
function rockGeo(r: () => number) {
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, seed = r() * 90, v = V(0, 0, 0);
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), p.getY(i), p.getZ(i));
    const k = 0.72 + noise2(v.x * 1.3 + seed, v.y * 1.3 + v.z * 1.7 + seed) * 0.62;
    p.setXYZ(i, v.x * k, Math.max(-0.5, v.y * k * 0.85), v.z * k);
  }
  g.computeVertexNormals();
  return g;
}
