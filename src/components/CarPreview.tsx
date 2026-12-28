import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CarModel } from "../game/render/carmodel";
import { CAR } from "../game/physics";

/** The chosen car on a slow turntable. */
export function CarPreview({ car, livery }: { car: number; livery: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const kit = useRef<{ r: THREE.WebGLRenderer; s: THREE.Scene; c: THREE.PerspectiveCamera; m: CarModel | null; turn: number } | null>(null);
  useEffect(() => {
    const canvas = ref.current!;
    let r: THREE.WebGLRenderer;
    try { r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch { return; }
    r.toneMapping = THREE.ACESFilmicToneMapping;
    const s = new THREE.Scene(), pm = new THREE.PMREMGenerator(r);
    const env = pm.fromScene(new RoomEnvironment(), 0.03).texture;
    s.environment = env; s.environmentIntensity = 0.75;
    const key = new THREE.DirectionalLight("#fff4e0", 2.4); key.position.set(3, 5, 4); s.add(key);
    const c = new THREE.PerspectiveCamera(17, 2.4, 0.1, 40);
    c.position.set(0, 1.9, 8.1); c.lookAt(0, 0.62, 0);
    kit.current = { r, s, c, m: null, turn: 0.75 };
    let raf = 0, last = performance.now();
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const k = kit.current!, w = canvas.clientWidth, h = canvas.clientHeight;
      if (!still) k.turn += Math.min(0.1, (t - last) / 1000) * 0.45;
      last = t;
      if (!k.m || !w) return;
      const pr = Math.min(devicePixelRatio, 2);
      if (canvas.width !== Math.floor(w * pr)) { r.setPixelRatio(pr); r.setSize(w, h, false); c.aspect = w / h; c.updateProjectionMatrix(); }
      k.m.root.rotation.y = k.turn;
      r.render(s, c);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); kit.current?.m?.dispose(); env.dispose(); pm.dispose(); r.dispose(); kit.current = null; };
  }, []);
  useEffect(() => {
    const k = kit.current;
    if (!k) return;
    k.m?.dispose();
    const m = (k.m = new CarModel(car, livery));
    m.wheels.forEach((w, i) => w.hub.position.set(i % 2 ? -CAR.track : CAR.track, CAR.wheelR, i < 2 ? CAR.front : -CAR.rear));
    k.s.add(m.root);
  }, [car, livery]);
  return <canvas ref={ref} className="car-preview" aria-hidden />;
}
