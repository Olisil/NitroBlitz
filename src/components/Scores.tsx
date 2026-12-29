import { useState } from "react";
import { SPECS } from "../game/physics";
import type { Weather } from "../game/surface";
import { TRACKS } from "../game/tracks";
import { boardKey, cleanName, TOP, type Score } from "../lib/boards";
import { clock, tr, type Key, type Lang } from "../lib/i18n";
import { saveScore, storedName, type Boards } from "../lib/scores";

export function Scores({ lang, boards, track, weather, pick }: { lang: Lang; boards: Boards; track: string; weather: Weather; pick?: boolean }) {
  const t = (k: Key) => tr(lang, k);
  const [at, setAt] = useState({ track, weather });
  const own = pick ? at : { track, weather }, winter = TRACKS.find((q) => q.id === own.track)?.theme === "winter";
  const list = boards[boardKey(own.track, own.weather)] ?? [], me = storedName();
  return (
    <div className="scores">
      <p className="muted small">{t("bestlaps")}</p>
      {pick ? (
        <div className="pickers">
          <select aria-label={t("track")} value={at.track} onChange={(e) => setAt({ ...at, track: e.target.value })}>{TRACKS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <select aria-label={t("weather")} value={at.weather} onChange={(e) => setAt({ ...at, weather: e.target.value as Weather })}>
            <option value="dry">{t(winter ? "clear" : "dry")}</option><option value="rain">{t(winter ? "snowfall" : "rain")}</option>
          </select>
        </div>
      ) : null}
      {list.length ? (
        <table><tbody>
          {list.map((s, i) => <tr key={i} className={me && s.name === me ? "me" : ""}><td>{i + 1}</td><td>{s.name}</td><td>{SPECS[s.car]?.name}</td><td className="num">{clock(s.time)}</td></tr>)}
        </tbody></table>
      ) : <p>{t("empty")}</p>}
    </div>
  );
}

/** Offers to put the race's best lap on the shared list, when it is quick enough. */
export function SaveScore({ lang, board, track, weather, lap, onSaved }: { lang: Lang; board: Score[]; track: string; weather: Weather; lap: { time: number; car: number }; onSaved: (b: Boards) => void }) {
  const t = (k: Key) => tr(lang, k);
  const [name, setName] = useState(storedName), [busy, setBusy] = useState(false), [note, setNote] = useState<Key | null>(null), [place, setPlace] = useState(0);
  if (place) return <p className="record" role="status">{t("saved")} {place}</p>;
  const would = board.filter((s) => s.time <= lap.time).length + 1;
  if (would > TOP) return null;
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = cleanName(name);
    if (!n) { setNote("badname"); return; }
    setBusy(true); setNote(null);
    const r = await saveScore({ name: n, car: lap.car, time: lap.time, track, weather });
    setBusy(false);
    if (r === "name") setNote("badname"); else if (!r) setNote("notsaved"); else { setPlace(r.place); onSaved(r.boards); }
  };
  return (
    <form className="save-score" onSubmit={(e) => void send(e)}>
      <p><strong>{clock(lap.time)}</strong> {t("qualifies")} {would}.</p>
      <label className="field"><span className="field-label">{t("yourname")}</span><input type="text" value={name} maxLength={14} autoComplete="nickname" onChange={(e) => setName(e.target.value)} /></label>
      <button type="submit" className="btn btn-secondary" disabled={busy}>{t(busy ? "saving" : "save")}</button>
      <p className="muted small" role={note ? "alert" : undefined}>{t(note ?? "public")}</p>
    </form>
  );
}
