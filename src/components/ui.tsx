import { useMemo, type ReactNode } from "react";
import { LIVERIES } from "../game/liveries";
import { Track, type TrackDef } from "../game/track";

export function Segmented<T extends string | number>({ label, value, options, onChange, wide }: { label: string; value: T; options: { id: T; text: string }[]; onChange: (v: T) => void; wide?: boolean }) {
  return (
    <div className={wide ? "field wide" : "field"}>
      <span className="field-label">{label}</span>
      <div className="segmented" role="group" aria-label={label}>
        {options.map((o) => (
          <button key={o.id} type="button" className={value === o.id ? "on" : ""} aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.text}</button>
        ))}
      </div>
    </div>
  );
}

export function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="stepper" role="group" aria-label={label}>
        <button type="button" aria-label={`${label} −1`} disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
        <output>{value}</output>
        <button type="button" aria-label={`${label} +1`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
      </div>
    </div>
  );
}

const cache = new Map<string, ReturnType<typeof outline>>();
function outline(def: TrackDef) {
  const t = new Track(def);
  const xs = t.s.map((p) => p.x), zs = t.s.map((p) => p.z), m = 14;
  const box = [Math.min(...xs) - m, Math.min(...zs) - m, Math.max(...xs) - Math.min(...xs) + 2 * m, Math.max(...zs) - Math.min(...zs) + 2 * m];
  let d = "", pen = false;
  const every = 3;
  for (let i = 0; i <= t.n; i += every) {
    const p = t.s[i % t.n];
    if (p.gap >= 0) { pen = false; continue; }
    d += `${pen ? "L" : "M"}${p.x.toFixed(1)} ${p.z.toFixed(1)}`;
    pen = true;
  }
  const first = t.s[0];
  if (pen) d += `L${first.x.toFixed(1)} ${first.z.toFixed(1)}`;
  const a = t.point(t.startS, t.half + 3), b = t.point(t.startS, -t.half - 3);
  return { box: box.join(" "), d, water: t.streams.map((s) => t.point(s.mid)), start: `M${a.x} ${a.z}L${b.x} ${b.z}`, width: t.half * 2, km: t.length };
}
export function trackOutline(def: TrackDef) {
  let o = cache.get(def.id);
  if (!o) cache.set(def.id, (o = outline(def)));
  return o;
}

export function TrackMap({ def, children, className }: { def: TrackDef; children?: ReactNode; className?: string }) {
  const o = useMemo(() => trackOutline(def), [def]);
  return (
    <svg className={className ?? "track-map"} viewBox={o.box} aria-hidden focusable="false">
      <path d={o.d} className="tm-road" strokeWidth={o.width} />
      {o.water.map((w, i) => <circle key={i} cx={w.x} cy={w.z} r={6.5} className="tm-water" />)}
      <path d={o.start} className="tm-start" />
      {children}
    </svg>
  );
}

export function Swatch({ i }: { i: number }) {
  const l = LIVERIES[i];
  return <span className="swatch" style={{ background: `linear-gradient(115deg, ${l.base} 0 48%, ${l.second} 48% 80%, ${l.accent} 80%)` }} />;
}
