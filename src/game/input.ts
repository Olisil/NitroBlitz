import type { Controls } from "./physics";

/*
  Keys go by their place on the keyboard (event.code), so they work on Swedish and English layouts
  alike. Two players: left half and right half. Shift is left out: Windows reacts to repeated Shift.
*/
type Act = "up" | "down" | "left" | "right" | "hand";
const LEFT: Record<string, Act> = { KeyW: "up", KeyS: "down", KeyA: "left", KeyD: "right", Space: "hand" };
const RIGHT: Record<string, Act> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Enter: "hand", NumpadEnter: "hand", Numpad0: "hand" };
export type Command = "camera0" | "camera1" | "reset0" | "reset1" | "pause" | "sound" | "ai" | "restart";
const COMMANDS: Record<string, Command> = { KeyC: "camera0", KeyR: "reset0", Period: "camera1", Minus: "reset1", Slash: "reset1", Escape: "pause", KeyP: "pause", KeyM: "sound", KeyI: "ai" };

export class Input {
  private readonly down = new Set<string>();
  readonly touch = { steer: 0, throttle: 0, brake: 0, hand: false, on: false };
  private pads: { prev: boolean[] }[] = [{ prev: [] }, { prev: [] }];
  constructor(private readonly command: (c: Command) => void, private readonly active: () => boolean) {
    addEventListener("keydown", this.onDown);
    addEventListener("keyup", this.onUp);
    addEventListener("blur", this.clear);
  }
  private onDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    if (!this.active()) {
      if (e.code === "Escape" || e.code === "KeyP") this.command("pause");
      return;
    }
    if (e.code in LEFT || e.code in RIGHT) {
      // Space and Enter must not press a focused button in the page header.
      e.preventDefault();
      this.down.add(e.code);
    }
    const c = COMMANDS[e.code];
    if (c && !e.repeat) { e.preventDefault(); this.command(c); }
  };
  private onUp = (e: KeyboardEvent) => { this.down.delete(e.code); };
  clear = () => { this.down.clear(); Object.assign(this.touch, { steer: 0, throttle: 0, brake: 0, hand: false }); };

  read(player: number, players: number): Controls {
    const maps = players > 1 ? [player ? RIGHT : LEFT] : [LEFT, RIGHT];
    const on = (a: Act) => maps.some((m) => Object.entries(m).some(([k, v]) => v === a && this.down.has(k)));
    const c: Controls = { steer: (on("left") ? 1 : 0) - (on("right") ? 1 : 0), throttle: on("up") ? 1 : 0, brake: on("down") ? 1 : 0, handbrake: on("hand") };
    const t = this.touch;
    if (player === 0 && t.on) {
      if (t.steer) c.steer = t.steer;
      c.throttle = Math.max(c.throttle, t.brake ? 0 : t.throttle);
      c.brake = Math.max(c.brake, t.brake);
      c.handbrake ||= t.hand;
    }
    // Gamepads, standard layout: stick or cross, triggers, A for handbrake, Y camera, X reset.
    const pad = navigator.getGamepads?.()[player];
    if (pad?.connected && pad.mapping === "standard") {
      const x = pad.axes[0] ?? 0, b = pad.buttons;
      if (Math.abs(x) > 0.12) c.steer = -Math.sign(x) * ((Math.abs(x) - 0.12) / 0.88) ** 1.4;
      if (b[14]?.pressed) c.steer = 1;
      if (b[15]?.pressed) c.steer = -1;
      c.throttle = Math.max(c.throttle, b[7]?.value ?? 0);
      c.brake = Math.max(c.brake, b[6]?.value ?? 0);
      c.handbrake ||= !!b[0]?.pressed;
      const edge = (i: number, cmd: Command) => { if (b[i]?.pressed && !this.pads[player].prev[i]) this.command(cmd); this.pads[player].prev[i] = !!b[i]?.pressed; };
      edge(3, player ? "camera1" : "camera0"); edge(2, player ? "reset1" : "reset0"); edge(9, "pause");
    }
    return c;
  }
  dispose() {
    removeEventListener("keydown", this.onDown); removeEventListener("keyup", this.onUp); removeEventListener("blur", this.clear);
  }
}

/**
 * Joystick position (−1…1, y down) to controls. Both reach full before the rim, so a thumb held
 * diagonally gives full throttle and nearly full lock at once.
 */
export function stick(x: number, y: number) {
  const past = (v: number, from: number, to: number) => Math.min(1, Math.max(0, (Math.abs(v) - from) / (to - from)));
  return { steer: -Math.sign(x) * past(x, 0.1, 0.78) ** 1.25 || 0, throttle: y < 0 ? past(y, 0.14, 0.58) : 0, brake: y > 0 ? past(y, 0.2, 0.62) : 0 };
}
