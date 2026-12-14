export const VIEWS = ["per_te", "novita", "migliori", "prossimamente", "bambini"];
export const LISTE_TABS = ["watchlist", "preferiti", "richieste", "ignorati"];

export function localGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
export function localSet(k, v) { try { localStorage.setItem(k, v); } catch { /* ignora */ } }
export function localJson(k, fallback) {
  try {
    const v = JSON.parse(localGet(k) || "");
    return Array.isArray(fallback) ? (Array.isArray(v) ? v : fallback) : (v ?? fallback);
  } catch {
    return fallback;
  }
}

const rawSavedView = localGet("view");
const savedView = rawSavedView === "da_non_perdere" ? "migliori"
  : rawSavedView === "tendenze" ? "novita"
  : rawSavedView;
const savedSort = localGet("sort");

export const state = {
  view: VIEWS.includes(savedView) ? savedView : "per_te",
  tipo: "all",
  categoria: "",
  periodo: localGet("periodo") || "n5",
  bestKids: localGet("bestKids") === "1",
  hideSeen: localGet("hideSeen") === "1",
  sort: ["default", "rating", "date", "title"].includes(savedSort) ? savedSort : "default",
  q: "",
  platforms: new Set(localJson("platforms", [])),
  abbonamenti: new Set(),
  data: null,
  hero: { items: [], index: 0, timer: null, fadeTimer: null },
  servizi: { radarr: false, sonarr: false, plex: false, yamtrack: false, ai: false, visti: false },
  plex: { movie: new Set(), tv: new Set() },
  seasons: null,
  requests: [],
  requestsLoaded: false,
  gusti: new Map(),
  liste: { watchlist: new Map(), ignorati: new Map() },
  lista: LISTE_TABS.includes(localGet("lista")) ? localGet("lista") : "watchlist",
  visti: {},
  suggeriti: null,
  extra: new Map(),
  person: null,
  searchRes: null,
  memOpen: false,
  memEdit: false,
  lastRandomId: null,
};

export const $ = (s) => document.querySelector(s);

export const scoresCache = new Map();

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function safeUrl(u) {
  if (typeof u !== "string") return "";
  const s = u.trim();
  return /^(https?:\/\/|\/)/.test(s) && !/["'\\\n\r]/.test(s) ? s : "";
}

export const fmtShort = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short" });
export const fmtLong = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", year: "numeric" });
export const toDate = (iso) => new Date(iso + "T00:00:00");

export function daysAgo(iso) {
  if (!iso) return Infinity;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((today - toDate(iso)) / 86400000);
}

export function relDate(iso) {
  const d = daysAgo(iso);
  if (d === 0) return "Oggi";
  if (d === 1) return "Ieri";
  if (d < 7) return `${d} giorni fa`;
  return fmtShort.format(toDate(iso));
}

export function untilText(iso) {
  const d = -daysAgo(iso);
  if (d <= 0) return "Oggi";
  if (d === 1) return "Domani";
  if (d < 7) return `Fra ${d} giorni`;
  return fmtShort.format(toDate(iso));
}

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function fmtScore(n) { return Number(n).toLocaleString("it-IT", { maximumFractionDigits: 1 }); }
export function fmtVote(n) { return Number(n).toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }

export function fmtSize(bytes) {
  if (!bytes) return "";
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toLocaleString("it-IT", { maximumFractionDigits: 1 })} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

export function fmtTimeLeft(t) {
  // "01:02:03" o "1.02:03:04" (giorni.ore:min:sec)
  if (!t) return "";
  const m = /^(?:(\d+)\.)?(\d+):(\d+):\d+$/.exec(t);
  if (!m) return "";
  const [d, h, min] = [Number(m[1] || 0), Number(m[2]), Number(m[3])];
  if (d) return `circa ${d} g ${h} h`;
  if (h) return `circa ${h} h ${min} min`;
  return min ? `circa ${min} min` : "quasi finito";
}

export function initials(name) {
  return (name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

export const SEEN_LABELS = {
  Completed: "Visto",
  "In progress": "Lo stai guardando",
  Planning: "Da vedere",
  Paused: "In pausa",
  Dropped: "Abbandonato",
};

export const VISTI_NAMES = { yamtrack: "Yamtrack", plex: "Plex" };

export const REQ_BADGES = {
  assente: "Non in libreria",
  richiesto: "Richiesto",
  parziale: "In parte",
  disponibile: "Scaricato",
  sconosciuto: "Stato sconosciuto",
};

export function isWatched(id) {
  const v = state.visti[id];
  if (v && v.stato !== "Planning") return true;
  return state.gusti.has(id);
}

export function platform(key) { return state.data?.piattaforme?.[key]; }

export function logoHtml(key) {
  const p = platform(key);
  if (!p) return "";
  return p.logo
    ? `<img src="${esc(p.logo)}" alt="${esc(p.name)}" title="${esc(p.name)}" loading="lazy">`
    : `<span class="txt" style="--c:${esc(p.color)}">${esc(p.name)}</span>`;
}

export function badgeHtml(key) {
  const p = platform(key);
  if (!p) return "";
  const logo = p.logo ? `<img src="${esc(p.logo)}" alt="" loading="lazy">` : "";
  return `<span class="badge" style="--c:${esc(p.color)}">${logo}${esc(p.name)}</span>`;
}

export function onPlex(i) {
  return state.plex[i.type]?.has(i.tmdb_id);
}

export function progressHtml(dl) {
  if (!dl) return "";
  const label = dl.in_pausa ? "In pausa" : dl.in_attesa ? "In coda" : `${String(dl.percentuale).replace(".", ",")}%`;
  const extra = [dl.download > 1 ? `${dl.download} file` : "", fmtTimeLeft(dl.tempo_rimanente)].filter(Boolean).join(" · ");
  return `<div class="dl"><div class="dl-bar"><span style="width:${Math.max(2, dl.percentuale)}%"></span></div>
    <div class="dl-text"><b>⬇ ${esc(label)}</b>${extra ? `<span>${esc(extra)}</span>` : ""}</div></div>`;
}

export function seasonsSummary(det) {
  const wanted = (det?.stagioni || []).filter((s) => s.monitorata);
  if (!wanted.length) return "";
  const names = wanted.length === det.stagioni.length ? "Tutte le stagioni" : `Stagion${wanted.length === 1 ? "e" : "i"} ${wanted.map((s) => s.numero).join(", ")}`;
  return `${names} · ${det.episodi_scaricati}/${det.episodi_previsti} episodi`;
}

export function personTileHtml(t) {
  const poster = t.poster
    ? `<img src="${esc(t.poster)}" alt="" loading="lazy">`
    : `<div class="noimg">${esc(t.title)}</div>`;
  const role = [t.ruolo, t.episodi ? `${t.episodi} episod${t.episodi === 1 ? "io" : "i"}` : ""].filter(Boolean).join(" · ");
  return `<button type="button" class="credit" data-kind="${t.type}" data-tmdb="${t.tmdb_id}">
    <div class="cp">${poster}
      <span class="kind ${t.type}">${t.type === "movie" ? "Film" : "Serie"}</span>
      ${state.plex[t.type]?.has(t.tmdb_id) ? `<span class="on-plex">Su Plex</span>` : ""}
    </div>
    <b>${esc(t.title)}</b>
    <small>${esc(t.year || "In arrivo")}${role ? ` · ${esc(role)}` : ""}</small>
  </button>`;
}

export function findItem(id) {
  // Prima la sezione aperta (es. in "I migliori" l'elemento ha il voto IMDb), poi le altre
  const d = state.data || {};
  const lists = [d[state.view], d.novita, d.tendenze, d.prossimamente, d.migliori, d.per_te, d.bambini,
    [...state.gusti.values()], [...state.liste.watchlist.values()], [...state.liste.ignorati.values()], state.requests,
    [...state.extra.values()]];
  for (const list of lists) {
    const found = (list || []).find((x) => x.id === id);
    if (found) return found;
  }
  return undefined;
}

export function scheda(i) {
  const keys = ["id", "tmdb_id", "type", "title", "original_title", "year", "date", "badge", "poster", "backdrop", "overview",
    "genres", "categorie", "platforms", "watch_link", "tmdb_url", "imdb_id", "runtime", "seasons", "voti"];
  return Object.fromEntries(keys.filter((k) => i[k] != null).map((k) => [k, i[k]]));
}

export function attachPersonal() {
  if (!state.data) return;
  state.data.per_te = state.suggeriti?.titoli || [];
  state.data.preferiti = [...state.gusti.values()];
}
