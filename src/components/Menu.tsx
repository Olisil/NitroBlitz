import { useState } from "react";
import type { Level } from "../game/ai";
import type { Layout } from "../game/engine";
import { LIVERIES } from "../game/liveries";
import { SPECS } from "../game/physics";
import { CAMERAS, type CameraId } from "../game/render/cameras";
import type { Quality } from "../game/render/world";
import type { Weather } from "../game/surface";
import type { TrackDef } from "../game/track";
import { TRACKS } from "../game/tracks";
import { clock, tr, type Key, type Lang } from "../lib/i18n";
import { boardKey } from "../lib/boards";
import type { Boards } from "../lib/scores";
import type { Bests, Prefs } from "../lib/store";
import { CarPreview } from "./CarPreview";
import { Wordmark } from "./Logo";
import { Segmented, Stepper, Swatch, TrackMap } from "./ui";

export function traits(d: TrackDef, lang: Lang) {
  const out: string[] = [], j = d.jumps?.length ?? 0, s = d.streams?.length ?? 0;
  const kinds = new Set(d.patches?.map((p) => p.kind));
  if (j) out.push(`${j} ${tr(lang, j > 1 ? "jumps" : "jump")}`);
  if (s) out.push(`${s} ${tr(lang, s > 1 ? "streams" : "stream")}`);
  if (d.gravel) out.push(tr(lang, "gravel"));
  if (d.theme === "winter") out.push(tr(lang, "snow"));
  if (kinds.has("ice")) out.push(tr(lang, "ice"));
  if (kinds.has("water")) out.push(tr(lang, "puddles"));
  if (kinds.has("oil")) out.push(tr(lang, "oil"));
  return out.join(" · ");
}

export function KeyHelp({ lang, two }: { lang: Lang; two: boolean }) {
  const t = (k: Key) => tr(lang, k);
  const rows: [Key, string, string][] = [
    ["gas", "W", "↑"], ["brake", "S", "↓"], ["steer", "A D", "← →"], ["hand", t("space"), "Enter"], ["camera", "C", "."], ["reset", "R", "-"],
  ];
  return (
    <table className="keys">
      {two ? <thead><tr><th /><th>{t("player")} 1</th><th>{t("player")} 2</th></tr></thead> : null}
      <tbody>
        {rows.map(([k, a, b]) => <tr key={k}><th scope="row">{t(k)}</th><td><kbd>{a}</kbd></td><td><kbd>{b}</kbd></td></tr>)}
        <tr><th scope="row">{t("pause")} / {t("sound")} / {t("aiview")}</th><td colSpan={2}><kbd>P</kbd> <kbd>M</kbd> <kbd>I</kbd></td></tr>
      </tbody>
    </table>
  );
}

export function Menu({ lang, prefs, bests, boards, set, onStart, onScores }: { lang: Lang; prefs: Prefs; bests: Bests; boards: Boards | null; onScores: () => void; set: (p: Partial<Prefs>) => void; onStart: () => void }) {
  const t = (k: Key) => tr(lang, k);
  const [who, setWho] = useState(0);
  const p = Math.min(who, prefs.players - 1);
  const mine = prefs.cars[p], spec = SPECS[mine.car], taken = prefs.players === 2 ? prefs.cars[1 - p].livery : -1;
  const setCar = (c: Partial<typeof mine>) => {
    const cars: Prefs["cars"] = [{ ...prefs.cars[0] }, { ...prefs.cars[1] }];
    cars[p] = { ...cars[p], ...c };
    set({ cars });
  };
  const setPlayers = (players: 1 | 2) => {
    const cars: Prefs["cars"] = [{ ...prefs.cars[0] }, { ...prefs.cars[1] }];
    if (players === 2 && cars[0].livery === cars[1].livery) cars[1].livery = (cars[0].livery + 1) % LIVERIES.length;
    set({ players, cars, opponents: Math.min(prefs.opponents, 8 - players) });
    if (players === 1) setWho(0);
  };
  const cur = TRACKS.find((q) => q.id === prefs.track) ?? TRACKS[0], winter = cur.theme === "winter";
  const camera = prefs.cameras[prefs.layout === "shared" && prefs.players === 2 ? 0 : p];
  const cams = prefs.players === 2 && prefs.layout === "shared" ? CAMERAS.filter((c) => !["chase", "far", "hood", "tv"].includes(c)) : CAMERAS;
  const foot = (
    <div className="menu-foot">
      <details className="help">
        <summary>{t("keys")}</summary>
        <div className="help-pop"><KeyHelp lang={lang} two={prefs.players === 2} /><p className="muted small">{t("pad")} {t("drag")}</p></div>
      </details>
      {boards ? <button type="button" className="btn btn-secondary btn-list" onClick={onScores}>{t("toplist")}</button> : null}
      <button type="button" className="btn btn-primary btn-start" onClick={onStart}>{t("start")}</button>
    </div>
  );
  return (
    <>
    <div className="menu">
      <section className="panel garage" aria-label={t("car")}>
        <h1><Wordmark /></h1>
        <p className="muted">{t("intro")}</p>
        <Segmented label={t("players")} value={prefs.players} options={[{ id: 1 as const, text: t("one") }, { id: 2 as const, text: t("two") }]} onChange={(v) => setPlayers(v as 1 | 2)} wide />
        {prefs.players === 2 ? (
          <div className="tabs" role="tablist">
            {[0, 1].map((i) => <button key={i} type="button" role="tab" aria-selected={p === i} className={p === i ? "on" : ""} onClick={() => setWho(i)}><Swatch i={prefs.cars[i].livery} />{t("player")} {i + 1}</button>)}
          </div>
        ) : null}
        <CarPreview car={mine.car} livery={mine.livery} />
        <div className="segmented models" role="group" aria-label={t("car")}>
          {SPECS.map((s, i) => <button key={s.id} type="button" className={mine.car === i ? "on" : ""} aria-pressed={mine.car === i} onClick={() => setCar({ car: i })}>{s.name}</button>)}
        </div>
        <p className="car-note"><strong>{t(spec.drive)}.</strong> {t(spec.id as Key)}</p>
        <div className="swatches" role="group" aria-label={t("paint")}>
          {LIVERIES.map((l, i) => <button key={l.name} type="button" title={l.name} aria-label={`${t("paint")} ${l.name}`} aria-pressed={mine.livery === i} disabled={i === taken} className={mine.livery === i ? "on" : ""} onClick={() => setCar({ livery: i })}><Swatch i={i} /></button>)}
        </div>
      </section>

      <section className="panel setup" aria-label={t("track")}>
        <Segmented<Level> wide label={t("level")} value={prefs.level} options={(["easy", "medium", "hard", "expert"] as const).map((id) => ({ id, text: t(id) }))} onChange={(level) => set({ level })} />
        <div className="tracks" role="group" aria-label={t("track")}>
          {TRACKS.map((d) => {
            const best = bests[`${d.id}:${prefs.weather}`], top = boards?.[boardKey(d.id, prefs.weather)]?.[0];
            return (
              <button key={d.id} type="button" className={`track-card ${d.theme}${prefs.track === d.id ? " on" : ""}`} aria-pressed={prefs.track === d.id} onClick={() => set({ track: d.id, laps: d.laps })}>
                <TrackMap def={d} />
                <span className="track-name">{d.name}</span>
                <span className="track-traits">{traits(d, lang)}</span>
                {best ? <span className="track-best">{t("record")} {clock(best)}</span> : null}
                {top ? <span className="track-traits track-top">1. {top.name} {clock(top.time)}</span> : null}
              </button>
            );
          })}
        </div>
        <div className="options">
          <Segmented<Weather> label={t("weather")} value={prefs.weather} options={[{ id: "dry", text: t(winter ? "clear" : "dry") }, { id: "rain", text: t(winter ? "snowfall" : "rain") }]} onChange={(weather) => set({ weather })} />
          <Stepper label={t("opponents")} value={prefs.opponents} min={prefs.players === 1 ? 0 : 0} max={8 - prefs.players} onChange={(opponents) => set({ opponents })} />
          <Segmented label={t("adapt")} value={prefs.adapt ? 1 : 0} options={[{ id: 1, text: t("on") }, { id: 0, text: t("off") }]} onChange={(v) => set({ adapt: v === 1 })} />
          <Stepper label={t("laps")} value={prefs.laps} min={1} max={15} onChange={(laps) => set({ laps })} />
          {prefs.players === 2 ? (
            <Segmented<Layout> wide label={t("screen")} value={prefs.layout} options={[{ id: "side", text: t("side") }, { id: "stack", text: t("stack") }, { id: "shared", text: t("shared") }]}
              onChange={(layout) => set({ layout, cameras: layout === "shared" ? ["map", prefs.cameras[1]] : prefs.layout === "shared" ? ["chase", "chase"] : prefs.cameras })} />
          ) : null}
          <label className="field">
            <span className="field-label">{t("camera")}{prefs.players === 2 && prefs.layout !== "shared" ? `, ${t("player").toLowerCase()} ${p + 1}` : ""}</span>
            <select value={camera} onChange={(e) => {
              const c = [...prefs.cameras] as Prefs["cameras"];
              c[prefs.layout === "shared" && prefs.players === 2 ? 0 : p] = e.target.value as CameraId;
              set({ cameras: c });
            }}>
              {cams.map((c) => <option key={c} value={c}>{t(c)}</option>)}
            </select>
          </label>
          <Segmented<Quality> label={t("quality")} value={prefs.quality} options={[{ id: "high", text: t("high") }, { id: "low", text: t("low") }]} onChange={(quality) => set({ quality })} />
        </div>
        {foot}
      </section>
    </div>
    {/* Phones: the start button stays in reach while the menu scrolls. */}
    <div className="menu-bar">{foot}</div>
    </>
  );
}
