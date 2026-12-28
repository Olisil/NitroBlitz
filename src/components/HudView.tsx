import type { Hud, HudPlayer, Layout } from "../game/engine";
import { LIVERIES } from "../game/liveries";
import { OFF_LIMIT } from "../game/physics";
import type { TrackDef } from "../game/track";
import { clock, tr, type Key, type Lang } from "../lib/i18n";
import { TrackMap } from "./ui";

const ord = (n: number, lang: Lang) => (lang === "sv" ? (n < 3 ? ":a" : ":e") : ["th", "st", "nd", "rd"][n > 3 ? 0 : n]);

function Dash({ p, lang, small }: { p: HudPlayer; lang: Lang; small: boolean }) {
  const t = (k: Key) => tr(lang, k);
  return (
    <>
      <div className="hud-tl">
        <div className="hud-place"><b>{p.place}</b><i>{ord(p.place, lang)}</i><span>/ {p.of}</span></div>
        <div className="hud-lap">{t("lap")} {p.lap}/{p.laps}</div>
      </div>
      <div className="hud-tr">
        <div className="hud-time">{clock(p.time)}</div>
        {!small || p.best ? <div className="hud-sub">{t("best")} {clock(p.best)}</div> : null}
        {p.last && !small ? <div className="hud-sub">{t("last")} {clock(p.last)}</div> : null}
      </div>
      <div className="hud-br">
        {p.wet > 0.25 ? <div className="hud-wet">{t("wet")}<span style={{ width: `${Math.round(p.wet * 100)}%` }} /></div> : null}
        <div className="hud-speed"><b>{Math.round(p.kmh)}</b><span>km/h</span><em>{p.gear < 0 ? "R" : p.gear}</em></div>
        <div className="hud-rpm"><span style={{ width: `${Math.min(100, p.rpm * 96)}%` }} className={p.rpm > 0.92 ? "hot" : ""} /></div>
      </div>
      {p.finish ? <div className="hud-note done">{t("finished")} · {p.place}{ord(p.place, lang)}</div> : p.fallen ? <div className="hud-note">{t("fallen")}</div> : p.cut ? <div className="hud-note bad">{t("cut")}</div> : p.off > 1.5 ? <div className="hud-note bad">{t("offroad")} {Math.max(1, Math.ceil(OFF_LIMIT - p.off))}</div> : p.wrong ? <div className="hud-note bad">{t("wrong")}</div> : null}
    </>
  );
}

export function HudView({ hud, lang, layout, track, camNote }: { hud: Hud; lang: Lang; layout: Layout; track: TrackDef; camNote: { p: number; text: string } | null }) {
  const two = hud.players.length > 1, split = two && layout !== "shared";
  const count = hud.go < 0 ? (hud.go > -3 ? Math.ceil(-hud.go) : null) : hud.go < 1 ? tr(lang, "go") : null;
  return (
    <div className={`hud ${two ? layout : "solo"}`}>
      {hud.players.map((p, i) => (
        <div key={i} className={`hud-pane p${i}`}>
          <Dash p={p} lang={lang} small={two} />
          {camNote && (camNote.p === i || !split) && (i === 0 || split) ? <div className="hud-cam">{camNote.text}</div> : null}
        </div>
      ))}
      <div className="hud-map">
        <TrackMap def={track}>
          {[...hud.dots].sort((a, b) => a.human - b.human).map((d, i) => {
            const l = LIVERIES[d.livery];
            return <circle key={i} cx={d.x} cy={d.z} r={d.human >= 0 ? 7.5 : 5} fill={l.base} stroke={d.human >= 0 ? "#fff" : l.second} strokeWidth={d.human >= 0 ? 3 : 2} />;
          })}
        </TrackMap>
      </div>
      {count !== null ? <div key={String(count)} className={`hud-count${hud.go >= 0 ? " go" : ""}`} role="status">{count}</div> : null}
    </div>
  );
}
