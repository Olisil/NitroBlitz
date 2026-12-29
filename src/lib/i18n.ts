export type Lang = "sv" | "en";
const T = {
  offroad: ["Tillbaka till banan om", "Back on track in"], cut: ["Genväg! Tillbaka till banan", "Short cut! Back on track"], gravel: ["grus", "gravel"],
  intro: ["Hoppa ravinen, sladda genom bäcken och håll AI-förarna bakom dig.", "Jump the ravine, slide through the brook and keep the AI drivers behind you."],
  players: ["Spelare", "Players"], one: ["1 spelare", "1 player"], two: ["2 spelare", "2 players"],
  player: ["Spelare", "Player"], car: ["Bil", "Car"], paint: ["Lack", "Paint"], you: ["Du", "You"],
  track: ["Bana", "Track"], level: ["Motståndarnas nivå", "Opponents' level"], easy: ["Lätt", "Easy"], medium: ["Lagom", "Medium"], hard: ["Svår", "Hard"], expert: ["Expert", "Expert"],
  adapt: ["Anpassa motståndarna", "Adapt opponents"], on: ["På", "On"], off: ["Av", "Off"],
  faster: ["Motståndarna kör % snabbare i nästa lopp.", "Opponents will be % quicker in the next race."], slower: ["Motståndarna kör % långsammare i nästa lopp.", "Opponents will be % slower in the next race."],
  toplist: ["Topplista", "Leaderboard"], bestlaps: ["Snabbaste varv, alla spelare", "Fastest laps, all players"], empty: ["Ingen tid än. Bli först!", "No times yet. Be the first!"],
  qualifies: ["räcker till plats", "is good for place"], yourname: ["Namn på listan", "Name on the list"], save: ["Spara tiden", "Save time"], saving: ["Sparar …", "Saving …"], saved: ["Tiden är sparad. Din plats:", "Time saved. Your place:"],
  public: ["Namnet syns för alla som spelar.", "The name is visible to everyone who plays."], notsaved: ["Tiden kunde inte sparas. Försök igen.", "The time could not be saved. Try again."], badname: ["Välj ett annat namn, 2–14 tecken.", "Choose another name, 2–14 characters."],
  stick: ["Styrspak: upp gasar, ner bromsar", "Joystick: up for throttle, down for brake"],
  opponents: ["AI-motståndare", "AI opponents"], laps: ["Varv", "Laps"], weather: ["Väder", "Weather"], dry: ["Torrt", "Dry"], rain: ["Regn", "Rain"], snowfall: ["Snöfall", "Snowfall"], clear: ["Klart", "Clear"],
  camera: ["Kamera", "Camera"], screen: ["Skärm", "Screen"], side: ["Bredvid", "Side by side"], stack: ["Över/under", "Stacked"], shared: ["Gemensam", "Shared"],
  quality: ["Grafik", "Graphics"], high: ["Hög", "High"], low: ["Låg", "Low"],
  start: ["Starta loppet", "Start race"], keys: ["Kontroller", "Controls"],
  chase: ["Följ bilen", "Follow"], far: ["Följ på håll", "Follow, further back"], hood: ["Motorhuv", "Bonnet"], south: ["Fast vinkel 1", "Fixed angle 1"], west: ["Fast vinkel 2", "Fixed angle 2"], north: ["Fast vinkel 3", "Fixed angle 3"], east: ["Fast vinkel 4", "Fixed angle 4"], top: ["Rakt ovanifrån", "Straight down"], map: ["Hela banan", "Whole track"], tv: ["TV-kameror", "TV cameras"],
  RWD: ["Bakhjulsdrift", "Rear-wheel drive"], AWD: ["Fyrhjulsdrift", "Four-wheel drive"], FWD: ["Framhjulsdrift", "Front-wheel drive"],
  vento: ["Balanserad, sladdar villigt på gasen.", "Balanced, slides willingly on the throttle."], donner: ["Bäst fäste ut ur kurvor och på blött.", "Best grip out of corners and in the wet."],
  notturno: ["Starkast motor, lättast att få ställ på.", "Strongest engine, easiest to get sideways."], piccolo: ["Lätt och snäll. Använd handbromsen för att sladda.", "Light and friendly. Use the handbrake to slide."],
  jumps: ["hopp", "jumps"], jump: ["hopp", "jump"], streams: ["bäckar", "brooks"], stream: ["bäck", "brook"], ice: ["is", "ice"], snow: ["snö", "snow"], oil: ["olja", "oil"], puddles: ["pölar", "puddles"], record: ["Bästa varv", "Best lap"],
  steer: ["Styr", "Steer"], gas: ["Gas", "Throttle"], brake: ["Broms och back", "Brake and reverse"], hand: ["Handbroms", "Handbrake"], reset: ["Tillbaka till banan", "Back to the track"], aiview: ["Visa hur AI:n ser", "Show what the AI sees"], sound: ["Ljud", "Sound"], pause: ["Paus", "Pause"],
  or: ["eller", "or"], space: ["Mellanslag", "Space"], enter: ["Enter", "Enter"],
  resume: ["Fortsätt", "Resume"], restart: ["Börja om", "Restart"], menu: ["Till menyn", "To the menu"], again: ["Kör igen", "Race again"], next: ["Nästa bana", "Next track"],
  lap: ["Varv", "Lap"], time: ["Tid", "Time"], best: ["Bäst", "Best"], last: ["Senaste", "Last"], wrong: ["Fel håll", "Wrong way"], fallen: ["Bärgas …", "Recovering …"], wet: ["Blöta däck", "Wet tyres"], go: ["Kör!", "Go!"], finished: ["I mål", "Finished"],
  results: ["Resultat", "Results"], place: ["Plats", "Place"], driver: ["Förare", "Driver"], gap: ["Avstånd", "Gap"], racing: ["kör ännu", "still racing"], newbest: ["Nytt banrekord för dig", "Your new best lap here"],
  fullscreen: ["Helskärm", "Full screen"], loading: ["Bygger banan …", "Building the track …"], pad: ["Handkontroll fungerar också.", "Gamepads work too."], drag: ["Dra med musen för att titta runt.", "Drag with the mouse to look around."],
  nogl: ["Spelet behöver WebGL 2, som den här webbläsaren inte har på.", "The game needs WebGL 2, which is off in this browser."],
  close: ["Stäng", "Close"], language: ["Språk", "Language"], small: ["Spelet går bäst på en större skärm. Vrid mobilen till liggande läge.", "The game plays best on a larger screen. Turn your phone sideways."],
} as const;
export type Key = keyof typeof T;
export const tr = (l: Lang, k: Key): string => T[k][l === "sv" ? 0 : 1];
export function storedLang(): Lang {
  try { const v = localStorage.getItem("nitroblitz:lang"); if (v === "sv" || v === "en") return v; } catch { /* private mode */ }
  return /^(sv|nb|nn|no|da)/i.test(navigator.language) ? "sv" : "en";
}
export const clock = (s: number) => {
  if (!s) return "–";
  const m = Math.floor(s / 60), r = s - m * 60;
  return `${m}:${r.toFixed(2).padStart(5, "0")}`;
};
