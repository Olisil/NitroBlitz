import { useCallback, useEffect, useRef, useState } from "react";
import { HeaderNav } from "./components/HeaderNav";
import { HudView } from "./components/HudView";
import { Logo } from "./components/Logo";
import { KeyHelp, Menu } from "./components/Menu";
import { Scores, SaveScore } from "./components/Scores";
import { Touch } from "./components/Touch";
import { Swatch } from "./components/ui";
import { adapt } from "./game/adapt";
import { Engine, type Hud } from "./game/engine";
import type { Command } from "./game/input";
import { TRACKS } from "./game/tracks";
import { clock, storedLang, tr, type Key, type Lang } from "./lib/i18n";
import { fetchBoards, type Boards } from "./lib/scores";
import { boardKey } from "./lib/boards";
import { loadBests, loadPrefs, saveBests, savePrefs, type Prefs } from "./lib/store";
import { ThemeToggle } from "./theme";

type Screen = "menu" | "loading" | "race" | "paused" | "results";
/** Focus without scrolling, so a long result list still opens at the top. */
const focusStill = (b: HTMLButtonElement | null) => b?.focus({ preventScroll: true });
const seed = () => Math.floor(Math.random() * 1e6);

export default function App() {
  const [lang, setLangState] = useState<Lang>(storedLang);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [bests, setBests] = useState(loadBests);
  const [screen, setScreen] = useState<Screen>("menu");
  const [hud, setHud] = useState<Hud | null>(null);
  const [result, setResult] = useState<{ hud: Hud; record: boolean; tuned: number; lap: { time: number; car: number } | null } | null>(null);
  const [aiView, setAiView] = useState(false);
  const [camNote, setCamNote] = useState<{ p: number; text: string } | null>(null);
  const [boards, setBoards] = useState<Boards | null>(null);
  const [listOpen, setListOpen] = useState(false);
  /** How much quicker or slower the rivals drive after the races so far. Starts over with a new level and a new visit. */
  const tune = useRef(0);
  const [failed, setFailed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null), stage = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const live = useRef({ prefs, screen, lang, bests });
  live.current = { prefs, screen, lang, bests };
  const t = (k: Key) => tr(lang, k);
  const track = TRACKS.find((q) => q.id === prefs.track) ?? TRACKS[0];

  const setLang = (l: Lang) => { setLangState(l); try { localStorage.setItem("nitroblitz:lang", l); } catch { /* private mode */ } };
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const update = useCallback((p: Partial<Prefs>) => setPrefs((q) => { const n = { ...q, ...p }; savePrefs(n); return n; }), []);

  useEffect(() => { void fetchBoards().then((b) => { if (b) setBoards(b); }); }, []);
  useEffect(() => { tune.current = 0; }, [prefs.level, prefs.adapt]);

  const attract = useCallback(() => {
    const { prefs: p } = live.current;
    engine.current?.load({ track: TRACKS.find((q) => q.id === p.track) ?? TRACKS[0], weather: p.weather, level: "medium", laps: 999, humans: [], opponents: 6, seed: seed() }, true);
  }, []);

  const start = useCallback(() => {
    const e = engine.current, { prefs: p } = live.current;
    if (!e) return;
    e.sound.start();
    setScreen("loading"); setHud(null); setResult(null);
    // Two frames, so the loading note is painted before the world is built.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      e.quality = p.quality; e.layout = p.layout; e.cameras = [...p.cameras];
      e.load({ track: TRACKS.find((q) => q.id === p.track) ?? TRACKS[0], weather: p.weather, level: p.level, laps: p.laps, humans: p.cars.slice(0, p.players), opponents: p.opponents, tune: p.adapt ? tune.current : 0, seed: seed() }, false);
      setHud(e.hud());
      setScreen("race");
      canvas.current?.focus();
    }));
  }, []);

  const pause = useCallback((on: boolean) => {
    engine.current?.setPaused(on);
    setScreen(on ? "paused" : "race");
    if (!on) canvas.current?.focus();
  }, []);
  const toMenu = useCallback(() => { setScreen("menu"); setHud(null); setResult(null); attract(); }, [attract]);

  const noteTimer = useRef(0);
  const command = useCallback((c: Command) => {
    const e = engine.current!, { screen: s, prefs: p, lang: l } = live.current;
    if (c === "pause") { if (s === "race") pause(true); else if (s === "paused") pause(false); }
    if (c === "sound") update({ muted: !p.muted });
    if (c === "ai") setAiView((v) => !v);
    if (c === "camera0" || c === "camera1") {
      const shared = p.layout === "shared" && p.players === 2, i = c === "camera1" && !shared ? 1 : 0;
      update({ cameras: [e.cameras[0], e.cameras[1]] });
      setCamNote({ p: i, text: tr(l, e.cameras[i]) });
      window.clearTimeout(noteTimer.current);
      noteTimer.current = window.setTimeout(() => setCamNote(null), 1500);
    }
  }, [pause, update]);

  useEffect(() => {
    let e: Engine;
    try { e = new Engine(canvas.current!, live.current.prefs.quality); } catch { setFailed(true); return; }
    engine.current = e;
    e.onHud = setHud;
    e.onOver = (h) => {
      const { prefs: p, bests: b } = live.current, key = `${p.track}:${p.weather}`;
      const best = Math.min(...h.players.map((q) => q.best || Infinity)), record = best < (b[key] ?? Infinity);
      if (record) { const n = { ...b, [key]: best }; setBests(n); saveBests(n); }
      const fast = [...h.players.keys()].sort((x, y) => (h.players[x].best || Infinity) - (h.players[y].best || Infinity))[0];
      const lap = Number.isFinite(best) ? { time: best, car: p.cars[fast].car } : null;
      window.setTimeout(() => {
        const race = engine.current?.race;
        if (!race || live.current.screen !== "race") return;
        const before = tune.current;
        if (p.adapt) tune.current = adapt(before, race.margin());
        setResult({ hud: engine.current!.hud(), record, tuned: tune.current - before, lap });
        setScreen("results");
        void fetchBoards().then((n) => { if (n) setBoards(n); });
      }, 2600);
    };
    e.onCommand = command;
    if (new URLSearchParams(location.search).has("debug")) (window as unknown as { game: Engine }).game = e;
    attract();
    return () => { e.dispose(); engine.current = null; };
  }, [attract, command]);

  // The menu's backdrop follows the chosen circuit, weather and graphics setting.
  const firstPick = useRef(true);
  useEffect(() => {
    if (firstPick.current) { firstPick.current = false; return; }
    if (live.current.screen !== "menu" || !engine.current) return;
    const id = window.setTimeout(() => { if (live.current.screen === "menu" && engine.current) { engine.current.quality = prefs.quality; attract(); } }, 220);
    return () => window.clearTimeout(id);
  }, [prefs.track, prefs.weather, prefs.quality, attract]);
  useEffect(() => { engine.current?.sound.mute(prefs.muted); }, [prefs.muted]);
  useEffect(() => { if (engine.current) engine.current.aiView = aiView; }, [aiView]);

  const cam = (i: 0 | 1) => engine.current?.command(i ? "camera1" : "camera0");
  const next = () => { const n = TRACKS[(TRACKS.indexOf(track) + 1) % TRACKS.length]; update({ track: n.id, laps: n.laps }); live.current.prefs = { ...live.current.prefs, track: n.id, laps: n.laps }; start(); };
  const full = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void stage.current?.requestFullscreen?.().catch(() => {}); };
  const playing = screen === "race" || screen === "paused" || screen === "results";
  const name = (e: Hud["board"][number]) => (e.human < 0 ? e.name : prefs.players === 1 ? t("you") : `${t("player")} ${e.human + 1}`);

  return (
    <div className={`app${playing || screen === "loading" ? " racing" : ""}`}>
      <header className="topbar app-header home-header">
        <div className="app-header-start">
          <a className="app-logo" href="#" aria-label="NitroBlitz" onClick={(e) => { e.preventDefault(); if (screen !== "menu" && screen !== "loading") toMenu(); }}><Logo /></a>
        </div>
        <div className="topbar-end">
          <HeaderNav />
          <div className="segmented lang" role="group" aria-label={t("language")}>
            {(["sv", "en"] as Lang[]).map((l) => <button key={l} type="button" className={lang === l ? "on" : ""} aria-pressed={lang === l} onClick={() => setLang(l)}>{l.toUpperCase()}</button>)}
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="stage" ref={stage}>
        <canvas ref={canvas} className="view" tabIndex={-1} aria-label="NitroBlitz" />
        {failed ? <div className="cover"><p>{t("nogl")}</p></div> : null}
        {playing && hud ? <HudView hud={hud} lang={lang} layout={prefs.layout} track={track} camNote={camNote} /> : null}
        {screen === "race" ? (
          <div className="tools">
            <button type="button" onClick={() => cam(0)} title={`${t("camera")} (C)`}>{t("camera")}</button>
            <button type="button" className={aiView ? "on" : ""} aria-pressed={aiView} onClick={() => setAiView((v) => !v)} title={`${t("aiview")} (I)`}>AI</button>
            <button type="button" aria-pressed={!prefs.muted} className={prefs.muted ? "" : "on"} onClick={() => update({ muted: !prefs.muted })} title={`${t("sound")} (M)`}>{t("sound")}</button>
            <button type="button" onClick={full}>{t("fullscreen")}</button>
            <button type="button" onClick={() => pause(true)} title={`${t("pause")} (P)`}>{t("pause")}</button>
          </div>
        ) : null}
        {screen === "race" ? <Touch engine={engine} lang={lang} /> : null}
        {screen === "menu" && !failed ? <Menu lang={lang} prefs={prefs} bests={bests} boards={boards} set={update} onStart={start} onScores={() => setListOpen(true)} /> : null}
        {screen === "menu" && listOpen && boards ? (
          <div className="cover" onClick={(e) => { if (e.target === e.currentTarget) setListOpen(false); }}>
            <div className="panel dialog" role="dialog" aria-label={t("toplist")} onKeyDown={(e) => { if (e.key === "Escape") setListOpen(false); }}>
              <h2>{t("toplist")}</h2>
              <Scores lang={lang} boards={boards} track={prefs.track} weather={prefs.weather} pick />
              <div className="button-row"><button type="button" className="btn btn-primary" autoFocus onClick={() => setListOpen(false)}>{t("close")}</button></div>
            </div>
          </div>
        ) : null}
        {screen === "loading" ? <div className="cover"><p className="loading">{t("loading")}</p></div> : null}
        {screen === "paused" ? (
          <div className="cover">
            <div className="panel dialog" role="dialog" aria-label={t("pause")}>
              <h2>{t("pause")}</h2>
              <KeyHelp lang={lang} two={prefs.players === 2} />
              <div className="button-row">
                <button type="button" className="btn btn-primary" autoFocus onClick={() => pause(false)}>{t("resume")}</button>
                <button type="button" className="btn btn-secondary" onClick={start}>{t("restart")}</button>
                <button type="button" className="btn" onClick={toMenu}>{t("menu")}</button>
              </div>
            </div>
          </div>
        ) : null}
        {screen === "results" && result ? (
          <div className="cover">
            <div className="panel dialog results" role="dialog" aria-label={t("results")}>
              <h2>{track.name}</h2>
              {result.record ? <p className="record">{t("newbest")}</p> : null}
              <table>
                <thead><tr><th>{t("place")}</th><th>{t("driver")}</th><th className="num">{t("best")}</th><th className="num">{t("time")}</th></tr></thead>
                <tbody>
                  {(hud ?? result.hud).board.map((e) => (
                    <tr key={`${e.livery}`} className={e.human >= 0 ? "me" : ""}>
                      <td>{e.place}</td><td><Swatch i={e.livery} />{name(e)}</td><td className="num">{clock(e.best)}</td><td className="num">{e.finish ? clock(e.finish) : t("racing")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {Math.abs(result.tuned) >= 0.005 ? <p className="tuned">{t(result.tuned > 0 ? "faster" : "slower").replace("%", `${Math.max(1, Math.round(Math.abs(result.tuned) * 100))} %`)}</p> : null}
              {boards ? (
                <>
                  <h3>{t("toplist")}</h3>
                  {result.lap ? <SaveScore key={result.lap.time} lang={lang} board={boards[boardKey(prefs.track, prefs.weather)] ?? []} track={prefs.track} weather={prefs.weather} lap={result.lap} onSaved={setBoards} /> : null}
                  <Scores lang={lang} boards={boards} track={prefs.track} weather={prefs.weather} />
                </>
              ) : null}
              <div className="button-row">
                <button type="button" className="btn btn-primary" ref={focusStill} onClick={start}>{t("again")}</button>
                <button type="button" className="btn btn-secondary" onClick={next}>{t("next")}</button>
                <button type="button" className="btn" onClick={toMenu}>{t("menu")}</button>
              </div>
            </div>
          </div>
        ) : null}
      </main>
      <footer className="footer"><span>Version {__APP_VERSION__}</span><span className="muted">© Nassau AB</span></footer>
    </div>
  );
}
