import * as THREE from "three";
import { fbm, noise2, rng } from "../math";

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return { c, g: c.getContext("2d")! };
}
function finish(c: HTMLCanvasElement, srgb = true, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Fine grain that repeats without a seam; `base` ± `amp` in 0..255 per channel. */
export function grain(size: number, base: [number, number, number], amp: number, seed: number, coarse = 0) {
  const { c, g } = canvas(size, size);
  const img = g.createImageData(size, size);
  const r = rng(seed);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const a = (x / size) * 8, b = (y / size) * 8;
    // Blend across the edge so the large-scale tone wraps.
    const w = x / size, n = noise2(a, b + seed) * (1 - w) + noise2(a - 8, b + seed) * w;
    const v = (r() - 0.5) * amp * 2 + (n - 0.5) * coarse;
    const i = (y * size + x) * 4;
    for (let k = 0; k < 3; k++) img.data[i + k] = base[k] + v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return finish(c);
}

/** Road: dark asphalt with rubbered-in lines along the middle. u across, v along. */
export function roadTexture(winter: boolean, seed: number) {
  const { c, g } = canvas(512, 512);
  g.fillStyle = winter ? "#d9e3ea" : "#3b3a3c";
  g.fillRect(0, 0, 512, 512);
  const r = rng(seed);
  for (let i = 0; i < 26000; i++) {
    const v = r();
    g.fillStyle = winter ? `rgba(${v > 0.5 ? "255,255,255" : "150,175,195"},${0.18 * r()})` : `rgba(${v > 0.55 ? "150,148,150" : "0,0,0"},${0.22 * r()})`;
    g.fillRect(r() * 512, r() * 512, 1 + r() * 1.6, 1 + r() * 1.6);
  }
  // Darker bands where everyone drives.
  for (const [x, w, a] of [[170, 60, 0.16], [342, 60, 0.16], [256, 150, 0.1]] as const) {
    const gr = g.createLinearGradient(x - w, 0, x + w, 0);
    const col = winter ? "90,110,130" : "0,0,0";
    gr.addColorStop(0, `rgba(${col},0)`); gr.addColorStop(0.5, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
    g.fillRect(x - w, 0, 2 * w, 512);
  }
  return finish(c);
}

export function waterNormal() {
  const N = 128, { c, g } = canvas(N, N);
  const h = (x: number, y: number) => {
    const u = (x / N) * Math.PI * 2, v = (y / N) * Math.PI * 2;
    return Math.sin(u * 2 + Math.sin(v * 3)) + Math.sin(v * 3 + Math.cos(u * 2) * 1.4) * 0.8 + Math.sin(u * 5 - v * 4) * 0.4 + Math.sin(u * 7 + v * 6) * 0.22;
  };
  const img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (h(x + 1, y) - h(x - 1, y)) * 2.6, dy = (h(x, y + 1) - h(x, y - 1)) * 2.6;
    const l = Math.hypot(dx, dy, 1), i = (y * N + x) * 4;
    img.data[i] = 127 - (dx / l) * 127; img.data[i + 1] = 127 - (dy / l) * 127; img.data[i + 2] = 127 + (1 / l) * 127; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return finish(c, false);
}

/** Soft puff for smoke, spray and dust. */
export function puff() {
  const { c, g } = canvas(128, 128);
  const img = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const d = Math.hypot(x - 64, y - 64) / 64;
    const n = fbm(x / 22, y / 22);
    const a = Math.max(0, 1 - d * (0.95 + (n - 0.5) * 0.9));
    const i = (y * 128 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
    img.data[i + 3] = Math.min(255, a * a * 330 * (0.6 + n * 0.6)) * (d < 1 ? 1 : 0);
  }
  g.putImageData(img, 0, 0);
  return finish(c, false, false);
}

export function banner(text: string, w = 1024, h = 128, bg = "#0e0e0e", fg = "#bad70a") {
  const { c, g } = canvas(w, h);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.font = `500 ${Math.round(h * 0.56)}px Neugrotypeface, "Arial Black", Arial, sans-serif`;
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, w / 2, h * 0.54);
  return finish(c, true, false);
}
export { canvas, finish };
