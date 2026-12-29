import { useEffect, useRef, useState } from "react";
import type { Engine } from "../game/engine";
import { stick } from "../game/input";
import { tr, type Lang } from "../lib/i18n";

const REACH = 52;

/**
 * Phones and tablets: one joystick on the left for steering, throttle and brake, and the handbrake on
 * the right. The stick settles wherever the thumb lands, so nobody has to look for it.
 */
export function Touch({ engine, lang }: { engine: React.RefObject<Engine | null>; lang: Lang }) {
  const [on] = useState(() => matchMedia("(pointer: coarse)").matches);
  const [base, setBase] = useState<{ x: number; y: number } | null>(null);
  const [hand, setHand] = useState(false);
  const knob = useRef<HTMLDivElement>(null), held = useRef<{ id: number; x: number; y: number } | null>(null);
  const touch = () => engine.current?.input.touch;
  useEffect(() => {
    const q = engine.current?.input.touch;
    if (!on || !q) return;
    q.on = true;
    return () => { Object.assign(q, { on: false, throttle: 0, steer: 0, brake: 0, hand: false }); };
  }, [on, engine]);
  if (!on) return null;

  const move = (px: number, py: number) => {
    const h = held.current, q = touch();
    if (!h || !q) return;
    let x = (px - h.x) / REACH, y = (py - h.y) / REACH;
    const r = Math.hypot(x, y);
    if (r > 1) { x /= r; y /= r; }
    Object.assign(q, stick(x, y));
    if (knob.current) knob.current.style.transform = `translate(${x * REACH}px, ${y * REACH}px)`;
  };
  const release = (ev: React.PointerEvent) => {
    if (held.current?.id !== ev.pointerId) return;
    held.current = null;
    const q = touch();
    if (q) Object.assign(q, { steer: 0, throttle: 0, brake: 0 });
    if (knob.current) knob.current.style.transform = "";
    setBase(null);
  };
  const press = (down: boolean) => { const q = touch(); if (q) q.hand = down; setHand(down); };
  return (
    <div className="touch">
      <div
        className="stick" role="application" aria-label={tr(lang, "stick")} onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (held.current) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          // Kept far enough from the edges for the stick to reach all the way in every direction.
          const b = e.currentTarget.getBoundingClientRect(), x = Math.max(70, Math.min(b.width - 60, e.clientX - b.left)), y = Math.max(66, Math.min(b.height - 66, e.clientY - b.top));
          held.current = { id: e.pointerId, x: b.left + x, y: b.top + y };
          setBase({ x, y });
          move(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => { if (held.current?.id === e.pointerId) move(e.clientX, e.clientY); }}
        onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
      >
        <div className="stick-base" style={base ? { left: base.x, top: base.y } : { left: 96, top: "calc(100% - 88px)" }}><div className="stick-knob" ref={knob} /></div>
      </div>
      <button
        type="button" className={`touch-hand${hand ? " on" : ""}`} onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); press(true); }} onPointerUp={() => press(false)} onPointerCancel={() => press(false)}
      >{tr(lang, "hand")}</button>
    </div>
  );
}
