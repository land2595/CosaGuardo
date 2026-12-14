import { initAdmin } from "./admin.js";
import { initDetail, openDetail, openPerson, openTitle, requestOrWarn, setLista } from "./detail.js";
import {
  $,
  LISTE_TABS,
  REQ_BADGES,
  SEEN_LABELS,
  VIEWS,
  VISTI_NAMES,
  attachPersonal,
  daysAgo,
  esc,
  findItem,
  fmtLong,
  fmtSize,
  fmtVote,
  initials,
  isWatched,
  localSet,
  logoHtml,
  onPlex,
  personTileHtml,
  platform,
  plural,
  progressHtml,
  relDate,
  safeUrl,
  seasonsSummary,
  state,
  toDate,
  untilText,
} from "./state.js";

const content = $("#content");
const POLL_MS = 5 * 60 * 1000;
const HERO_MS = 8000;

const BUCKETS = [
  { max: 0, label: "Usciti oggi" },
  { max: 1, label: "Usciti ieri" },
  { max: 6, label: "Questa settimana" },
  { max: 13, label: "La settimana scorsa" },
  { max: 31, label: "Nell'ultimo mese" },
  { max: Infinity, label: "Nei mesi scorsi" },
];

// ------------------------------------------------------------ periodo ("I migliori")

const THIS_YEAR = new Date().getFullYear();

function periodOptions() {
  const max = state.data?.anni_migliori || 10;
  const years = Array.from({ length: Math.min(5, max) }, (_, k) => THIS_YEAR - k)
    .map((y) => ({ id: `y${y}`, label: String(y) }));
  const spans = [3, 5, 10].filter((n) => n <= max).map((n) => ({ id: `n${n}`, label: `Ultimi ${n} anni` }));
  return [...years, ...spans];
}

function inPeriod(i, periodo = state.periodo) {
  const y = Number(i.year);
  if (!y) return false;
  if (periodo.startsWith("y")) return y === Number(periodo.slice(1));
  return y > THIS_YEAR - Number(periodo.slice(1));
}

function periodTitle() {
  const p = state.periodo;
  return p.startsWith("y") ? `I migliori del ${p.slice(1)}` : `I migliori degli ultimi ${p.slice(1)} anni`;
}

// ------------------------------------------------------------ filtri e ordinamento

function dedupeById(items) {
  const seen = new Set();
  const out = [];
  for (const i of items) {
    if (!seen.has(i.id)) { seen.add(i.id); out.push(i); }
  }
  return out;
}

function sourceItems(view) {
  if (view === "watchlist") return [...state.liste.watchlist.values()];
  if (view === "preferiti_cuore") {
    return [...state.gusti.values()]
      .filter((g) => g.mi_piace)
      .sort((a, b) => (b.voto ?? -1) - (a.voto ?? -1) || String(b.aggiornato || "").localeCompare(String(a.aggiornato || "")));
  }
  if (view === "novita") return dedupeById([...(state.data?.novita || []), ...(state.data?.tendenze || [])]);
  return state.data?.[view] || [];
}

function filterList(items, view, skip = "") {
  const q = state.q.toLowerCase();
  const applySeen = state.hideSeen && skip !== "seen" && view !== "preferiti" && view !== "preferiti_cuore";
  return items.filter((i) =>
    (view === "watchlist" || view === "preferiti_cuore" || !state.liste.ignorati.has(i.id)) &&
    (state.tipo === "all" || i.type === state.tipo) &&
    (skip === "platforms" || !state.platforms.size || (i.platforms || []).some((p) => state.platforms.has(p))) &&
    (skip === "categoria" || !state.categoria || (i.categorie || []).includes(state.categoria)) &&
    (view !== "migliori" || inPeriod(i)) &&
    (view !== "migliori" || skip === "kids" || state.bestKids || !i.bambini) &&
    (!applySeen || !isWatched(i.id)) &&
    (!q || (i.title || "").toLowerCase().includes(q) || (i.original_title || "").toLowerCase().includes(q))
  );
}

function filtered(view = state.view, skip = "") {
  return filterList(sourceItems(view), view, skip);
}

function itemScore(i) {
  if (i.voti?.media != null) return Number(i.voti.media);
  if (i.rt?.voto != null) return Number(i.rt.voto) / 10;
  return Number(i.rating || 0);
}

function sortItems(items, sort = state.sort) {
  if (sort === "default") return items;
  const copy = [...items];
  if (sort === "rating") {
    copy.sort((a, b) => itemScore(b) - itemScore(a) || (b.votes || 0) - (a.votes || 0));
  } else if (sort === "date") {
    copy.sort((a, b) => String(b.date || b.year || "").localeCompare(String(a.date || a.year || "")));
  } else if (sort === "title") {
    copy.sort((a, b) => (a.title || "").localeCompare(b.title || "", "it", { sensitivity: "base" }));
  }
  return copy;
}

const SORT_LABELS = {
  rating: "Ordinati per voto",
  date: "Ordinati dal più recente",
  title: "Ordinati per titolo (A–Z)",
};

function currentFilterView() {
  if (state.view === "richieste") {
    if (state.lista === "watchlist") return "watchlist";
    if (state.lista === "preferiti") return "preferiti_cuore";
    return null;
  }
  return state.view;
}

// ---------------------------------------------------------------- schede

function calHtml(iso) {
  const d = toDate(iso);
  return `<span class="cal"><b>${d.getDate()}</b>${esc(d.toLocaleDateString("it-IT", { month: "short" }).replace(".", ""))}</span>`;
}

function cardHtml(i, n = 0, { showRank = true, mode = state.view } = {}) {
  const fresh = mode === "novita" && daysAgo(i.date) <= 2;
  const upcoming = mode === "prossimamente";
  const pill = fresh ? "Novità" : upcoming ? "In arrivo" : i.type === "movie" ? "Film" : "Serie TV";
  const poster = i.poster
    ? `<img class="p" src="${esc(i.poster)}" alt="" loading="lazy" onload="this.classList.add('ok')" onerror="this.classList.add('ok')">`
    : `<div class="noimg">${esc(i.title)}</div>`;
  const genre = i.genres?.[0] ? ` · ${esc(i.genres[0])}` : "";
  const forYou = mode === "per_te";
  const meta = mode === "novita" && i.date && daysAgo(i.date) <= 365 ? `<b>${esc(relDate(i.date))}</b>${genre}`
    : upcoming ? `<b>${esc(untilText(i.date))}</b>${genre}`
    : `${esc(i.year)}${genre}`;
  const best = mode === "migliori";
  const corner = [
    upcoming && i.date ? calHtml(i.date) : "",
    best ? scoreHtml(i) : "",
    onPlex(i) ? `<span class="on-plex">Su Plex</span>` : "",
    state.liste.watchlist.has(i.id) && state.view !== "richieste" ? `<span class="on-watch" title="Nella tua watchlist">Da vedere</span>` : "",
    seenHtml(i),
    tasteHtml(i),
  ].join("");
  const about = forYou && i.motivo ? i.motivo : i.overview;
  let posterBox = `
    <div class="poster">
      ${poster}
      <span class="pill ${fresh ? "new" : upcoming ? "soon" : ""}">${esc(pill)}</span>
      ${corner ? `<div class="corner">${corner}</div>` : ""}
      <div class="logos">${(i.platforms || []).map(logoHtml).join("")}</div>
      ${!best && !upcoming ? ratingHtml(i) : ""}
      ${about ? `<div class="hover-info">${forYou && i.motivo ? `<b class="why">Perché a te</b>` : ""}<p>${esc(about)}</p><span class="go">▶ Dettagli</span></div>` : ""}
      <span class="glare"></span>
    </div>`;
  const hasRank = showRank && i.rank;
  if (hasRank) {
    posterBox = `<div class="rank-row"><span class="rank" aria-label="Posizione ${i.rank}">${i.rank}</span>${posterBox}</div>`;
  }
  return `<button class="card ${hasRank && i.rank >= 10 ? "wide" : ""}" data-id="${esc(i.id)}" style="--i:${Math.min(n, 18)}">
    ${posterBox}
    <h3>${esc(i.title)}</h3>
    ${i.type === "tv" ? `<span class="sub">${esc(i.badge)}</span>` : ""}
    <span class="meta">${meta}</span>
  </button>`;
}

// Media di IMDb e Rotten Tomatoes (in decimi); senza, il voto TMDB
function ratingHtml(i) {
  const v = i.voti;
  if (v?.media != null) {
    const parts = [v.imdb ? `IMDb ${fmtVote(v.imdb.voto)}` : "", v.rt ? `Rotten Tomatoes ${v.rt.voto}%` : ""].filter(Boolean);
    return `<span class="rating avg" title="Media di ${esc(parts.join(" e "))}">★ ${fmtVote(v.media)}</span>`;
  }
  return i.rating ? `<span class="rating" title="Voto TMDB">★ ${fmtVote(i.rating)}</span>` : "";
}

// Cuore e stelle che hai dato, nell'angolo della locandina
function tasteHtml(i) {
  const g = state.gusti.get(i.id);
  if (!g) return "";
  return `<span class="my-taste">${g.mi_piace ? `<i class="h">♥</i>` : ""}${g.voto != null ? `<i>★ ${g.voto}</i>` : ""}${!g.mi_piace && g.voto == null ? `<i>✎</i>` : ""}</span>`;
}

function seenHtml(i) {
  const v = state.visti[i.id];
  if (!v) return "";
  const from = (v.fonti || []).map((f) => VISTI_NAMES[f]).join(" e ");
  return `<span class="seen ${v.stato === "Completed" ? "done" : ""}" title="${esc(from ? `Da ${from}` : "")}">${esc(SEEN_LABELS[v.stato] || "Visto")}</span>`;
}

// Voto mostrato in "I migliori di sempre": Tomatometer se c'e', altrimenti IMDb (o TMDB)
function scoreHtml(i) {
  if (i.rt) {
    const fresh = i.rt.voto >= 60;
    return `<span class="medal rt ${fresh ? "" : "rotten"}" title="Rotten Tomatoes: ${i.rt.voto}% delle recensioni della critica sono positive"><i>${fresh ? "🍅" : "🤢"}</i><b>${i.rt.voto}%</b></span>`;
  }
  if (!i.rating) return "";
  return `<span class="medal" title="Voto ${esc(i.score?.fonte || "TMDB")} su ${(i.votes || 0).toLocaleString("it-IT")} voti"><i>${esc(i.score?.fonte || "★")}</i><b>${i.rating.toFixed(1)}</b></span>`;
}

function blockHtml(title, items, ranked = false, mode = state.view) {
  const n = items.length;
  return `<section class="block">
    <div class="block-head"><h2>${esc(title)}</h2><span class="count">${n} ${n === 1 ? "titolo" : "titoli"}</span></div>
    <div class="grid ${ranked ? "ranked" : ""}">${items.map((it, idx) => cardHtml(it, idx, { showRank: ranked, mode })).join("")}</div>
  </section>`;
}

function railHtml(title, items) {
  const n = items.length;
  return `<section class="block">
    <div class="block-head"><h2>${esc(title)}</h2><span class="count">${n} ${n === 1 ? "titolo" : "titoli"}</span></div>
    <div class="rail-wrap">
      <button type="button" class="rail-btn prev" data-dir="-1" aria-label="Scorri indietro">‹</button>
      <div class="rail ranked">${items.map((it, idx) => cardHtml(it, idx, { showRank: true, mode: "tendenze" })).join("")}</div>
      <button type="button" class="rail-btn next" data-dir="1" aria-label="Scorri avanti">›</button>
    </div>
  </section>`;
}

function render() {
  renderFilterTools();
  renderView();
  renderSearchMore();
}

function renderView() {
  if (state.view === "richieste") {
    content.setAttribute("aria-busy", "false");
    renderRequests();
    return;
  }
  const raw = filtered();
  const items = sortItems(raw);
  content.setAttribute("aria-busy", "false");
  $("#empty").hidden = items.length > 0 || !state.data;

  if (state.view === "per_te") {
    renderForYou(items);
    return;
  }
  if (state.view === "migliori") {
    const note = state.data && !state.data.rotten_tomatoes
      ? `<p class="note">Per ordinare la classifica con i voti di <b>Rotten Tomatoes</b> serve una chiave OMDb gratuita: inseriscila nel menu impostazioni (l'ingranaggio in alto). Intanto la classifica usa i voti IMDb.</p>`
      : "";
    const title = state.sort === "default" ? periodTitle() : `${periodTitle()} · ${SORT_LABELS[state.sort]}`;
    content.innerHTML = items.length ? note + blockHtml(title, items.slice(0, 100)) : note;
    $("#empty").hidden = items.length > 0 || !state.data;
    return;
  }
  if (state.view === "bambini") {
    const movies = items.filter((i) => i.type === "movie");
    const shows = items.filter((i) => i.type === "tv");
    content.innerHTML = (movies.length ? blockHtml("Film per bambini", movies) : "") +
      (shows.length ? blockHtml("Serie per bambini", shows) : "");
    return;
  }
  if (state.sort !== "default") {
    const heading = state.view === "prossimamente" ? "Prossimamente" : "Ultime uscite e tendenze";
    content.innerHTML = items.length ? blockHtml(`${heading} · ${SORT_LABELS[state.sort]}`, items) : "";
    return;
  }
  if (state.view === "prossimamente") {
    const groups = new Map();
    for (const i of items) {
      const d = -daysAgo(i.date);
      const label = d <= 7 ? "Questa settimana" : d <= 14 ? "La prossima settimana"
        : `A ${toDate(i.date).toLocaleDateString("it-IT", { month: "long" })}`;
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(i);
    }
    content.innerHTML = [...groups].map(([label, list]) => blockHtml(label, list)).join("");
    return;
  }
  // Pagina unificata: Di tendenza in Italia (fascia scorrevole) + Ultime uscite per periodo
  const trending = filterList(state.data?.tendenze || [], "tendenze");
  const releases = filterList(state.data?.novita || [], "novita");
  const groups = BUCKETS.map((b) => ({ ...b, items: [] }));
  for (const i of releases) (groups.find((g) => daysAgo(i.date) <= g.max) || groups[groups.length - 1]).items.push(i);
  const parts = [];
  if (trending.length) parts.push(railHtml("Di tendenza in Italia", trending));
  for (const g of groups) if (g.items.length) parts.push(blockHtml(g.label, g.items, false, "novita"));
  content.innerHTML = parts.join("");
}

function platformCounts(view) {
  const items = filtered(view, "platforms");
  const counts = { all: items.length };
  for (const i of items) for (const p of i.platforms || []) counts[p] = (counts[p] || 0) + 1;
  return counts;
}

function chipHtml(key, name, logo, color, count, on) {
  return `<button class="chip ${on ? "on" : ""} ${key === "all" ? "all" : ""}" data-p="${esc(key)}" style="--c:${esc(color)}" aria-pressed="${on}">
    <span class="chip-logo">${logo}</span>
    <span class="chip-text"><span class="chip-name">${esc(name)}</span><span class="chip-count">${count} ${count === 1 ? "titolo" : "titoli"}</span></span>
    <span class="chip-check" aria-hidden="true">✓</span>
  </button>`;
}

function renderChips() {
  const view = currentFilterView();
  if (!view) return;
  const ps = state.data?.piattaforme || {};
  const counts = platformCounts(view);
  const allIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z"/></svg>`;
  $("#platforms").innerHTML =
    chipHtml("all", "Tutte", allIcon, "#f3c463", counts.all, !state.platforms.size) +
    Object.entries(ps).map(([k, p]) => chipHtml(
      k, p.name, p.logo ? `<img src="${esc(p.logo)}" alt="">` : "", p.color, counts[k] || 0, state.platforms.has(k),
    )).join("");
}

function renderGenres() {
  const view = currentFilterView();
  if (!view) return;
  const items = filtered(view, "categoria");
  const counts = {};
  for (const i of items) for (const c of i.categorie || []) counts[c] = (counts[c] || 0) + 1;
  const cats = (state.data?.categorie || []).filter((c) => counts[c.id] || c.id === state.categoria);
  $("#genres").hidden = !cats.length;
  $("#genres").innerHTML =
    `<button class="genre ${state.categoria ? "" : "on"}" data-c="" aria-pressed="${!state.categoria}">Tutti i generi</button>` +
    cats.map((c) => `<button class="genre ${c.id === state.categoria ? "on" : ""}" data-c="${esc(c.id)}" aria-pressed="${c.id === state.categoria}">${esc(c.nome)}<small>${counts[c.id] || 0}</small></button>`).join("");
}

function renderPeriods() {
  const el = $("#periods");
  el.hidden = state.view !== "migliori";
  if (el.hidden) return;
  const opts = periodOptions();
  if (!opts.some((o) => o.id === state.periodo)) state.periodo = "n5";
  const kids = filtered("migliori", "kids").filter((i) => i.bambini).length;
  el.innerHTML = `<span class="periods-label">Periodo</span>` + opts.map((o) =>
    `<button class="period ${o.id === state.periodo ? "on" : ""} ${o.id.startsWith("n") ? "span" : ""}" data-p="${o.id}" aria-pressed="${o.id === state.periodo}">${esc(o.label)}</button>`).join("") +
    `<button class="period kids ${state.bestKids ? "on" : ""}" data-kids aria-pressed="${state.bestKids}" title="Film d'animazione e per famiglie, serie per bambini">` +
    `${state.bestKids ? "✓ Con" : "＋ Includi"} contenuti per bambini${kids ? ` <small>${kids}</small>` : ""}</button>`;
}

function renderFilterTools() {
  const view = currentFilterView();
  const hasSeenData = Object.keys(state.visti).length > 0 || state.gusti.size > 0;
  const hideBtn = $("#hide-seen");
  hideBtn.hidden = !view || !hasSeenData;
  hideBtn.classList.toggle("on", state.hideSeen);
  hideBtn.setAttribute("aria-pressed", state.hideSeen);
  hideBtn.textContent = state.hideSeen ? "✓ Già visti nascosti" : "Nascondi già visti";

  const sortSel = $("#sort");
  sortSel.hidden = !view;
  if (sortSel.value !== state.sort) sortSel.value = state.sort;

  const pool = view ? filtered(view) : [];
  $("#random-btn").hidden = pool.length < 2;
}

function renderFilters() {
  document.body.classList.toggle("lista-no-filters",
    state.view === "richieste" && state.lista !== "watchlist" && state.lista !== "preferiti");
  renderPeriods();
  renderGenres();
  renderChips();
  renderFilterTools();
}

function renderStatus(s) {
  if (s.versione) $("#version").textContent = `CosaGuardo · versione ${s.versione}`;
  const el = $("#status");
  if (s.aggiornamento_in_corso) {
    el.innerHTML = `<span class="dot busy"></span> Aggiornamento in corso…`;
  } else {
    const when = s.aggiornato
      ? new Date(s.aggiornato).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
      : "mai";
    el.innerHTML = `<span class="dot"></span> Aggiornato ${esc(when)} <button id="refresh" title="Aggiorna ora">↻ Aggiorna</button>`;
  }
  $("#error").hidden = !s.errore;
  $("#error").textContent = s.errore || "";
}

function skeleton() {
  const card = `<div class="card skeleton"><div class="poster"></div><h3></h3><span class="meta"></span></div>`;
  content.innerHTML = `<section class="block"><div class="grid">${card.repeat(12)}</div></section>`;
}

// ------------------------------------------------------------------ hero

function pickHero() {
  if (state.view === "richieste") return [];
  let pool;
  if (state.view === "novita") {
    const fresh = filterList(state.data?.novita || [], "novita")
      .filter((i) => daysAgo(i.date) <= 14)
      .sort((a, b) => b.popularity - a.popularity);
    const trending = filterList(state.data?.tendenze || [], "tendenze");
    pool = dedupeById([...fresh.slice(0, 3), ...trending, ...fresh]);
  } else if (state.view === "prossimamente") {
    pool = [...filtered("prossimamente")].filter((i) => -daysAgo(i.date) <= 21).sort((a, b) => b.popularity - a.popularity);
  } else {
    pool = filtered(state.view);
  }
  return pool.filter((i) => i.backdrop && i.overview).slice(0, 5);
}

function renderHero() {
  const items = pickHero();
  const h = state.hero;
  const same = items.map((i) => i.id).join() === h.items.map((i) => i.id).join();
  h.items = items;
  $("#hero").hidden = !items.length;
  if (!items.length) {
    clearInterval(h.timer);
    clearTimeout(h.fadeTimer);
    return;
  }
  if (!same) h.index = 0;
  $("#hero-dots").innerHTML = items.map((_, n) => `<button data-n="${n}" aria-label="Titolo ${n + 1}"></button>`).join("");
  showHero(h.index, !same);
  startHeroTimer();
}

function startHeroTimer() {
  const h = state.hero;
  clearInterval(h.timer);
  if (h.items.length > 1) h.timer = setInterval(() => showHero((h.index + 1) % h.items.length), HERO_MS);
}

function showHero(n, instant = false) {
  const h = state.hero;
  const i = h.items[n];
  if (!i) return;
  h.index = n;
  clearTimeout(h.fadeTimer);
  const bg = $("#hero-bg");
  const apply = () => {
    const bd = safeUrl(i.backdrop.replace("/w780/", "/w1280/"));
    bg.style.backgroundImage = bd ? `url("${bd}")` : "";
    const where = (i.platforms || []).map((p) => platform(p)?.name).filter(Boolean).join(", ");
    $("#hero-eyebrow").textContent = {
      prossimamente: `${i.type === "movie" ? "Film" : i.badge} · dal ${fmtLong.format(toDate(i.date))}${where ? ` su ${where}` : ""}`,
      migliori: `${i.rt ? `🍅 ${i.rt.voto}% Rotten Tomatoes` : `${i.score?.fonte || "★"} ${i.rating?.toFixed(1)}`} · ${periodTitle()}`,
      bambini: `${i.type === "movie" ? "Film" : "Serie"} per bambini`,
      per_te: `Suggerito per te · ${i.type === "movie" ? "Film" : "Serie TV"} del ${i.year}`,
    }[state.view] || (i.rank ? `N° ${i.rank} di tendenza in Italia` : `${i.type === "movie" ? "Film" : i.badge} · ${relDate(i.date)}`);
    $("#hero-title").textContent = i.title;
    const score = i.voti?.media != null ? `★ ${fmtVote(i.voti.media)}` : i.rating ? `★ ${i.rating}` : "";
    $("#hero-meta").textContent = [i.year, (i.genres || []).slice(0, 3).join(", "), score].filter(Boolean).join("  ·  ");
    $("#hero-overview").textContent = state.view === "per_te" && i.motivo ? i.motivo : i.overview;
    $("#hero-platforms").innerHTML = (i.platforms || []).map(logoHtml).join("");
    $("#hero-open").dataset.id = i.id;
    document.querySelectorAll("#hero-dots button").forEach((b, k) => b.classList.toggle("on", k === n));
    bg.classList.remove("fade");
  };
  if (instant) return apply();
  bg.classList.add("fade");
  h.fadeTimer = setTimeout(apply, 450);
}

// -------------------------------------------------------------- dati

let loadTimer = null;
let initialHashApplied = false;

function scheduleLoad(ms) {
  clearTimeout(loadTimer);
  loadTimer = setTimeout(() => {
    load().catch(() => {
      $("#error").hidden = false;
      $("#error").textContent = "Impossibile contattare il server.";
    });
  }, ms);
}

async function load() {
  clearTimeout(loadTimer);
  const r = await fetch("/api/catalogo");
  if (!r.ok) throw new Error();
  state.data = await r.json();
  state.abbonamenti = new Set(state.data.abbonamenti || []);
  attachPersonal();
  document.body.classList.toggle("needs-key", !!state.data.serve_chiave);
  $("#setup").hidden = !state.data.serve_chiave;
  if (state.data.serve_chiave) {
    renderStatus({ ...state.data, errore: null });
    if (state.data.errore && state.data.aggiornato === null && $("#setup-key").value) showSetupMsg(state.data.errore, true);
    return;
  }
  renderStatus(state.data);
  renderFilters();
  renderHero();
  render();
  if (!initialHashApplied) {
    initialHashApplied = true;
    applyHash();
  }
  if (state.data.aggiornamento_in_corso || (!state.data.aggiornato && !state.data.errore)) {
    if (!state.data.novita.length) skeleton();
    scheduleLoad(4000);
  }
}

async function poll() {
  try {
    const s = await (await fetch("/api/stato")).json();
    if (s.aggiornato !== state.data?.aggiornato) await load();
    else renderStatus(s);
  } catch { /* offline: riprova al prossimo giro */ }
}

async function loadServizi() {
  try {
    state.servizi = await (await fetch("/api/servizi")).json();
  } catch { /* ignora */ }
  if (state.servizi.plex) loadPlex();
  if ($("#detail").open) $("#d-note-ai").hidden = !state.servizi.ai;
  if (state.servizi.visti) loadVisti();
}

async function loadPlex() {
  try {
    const d = await (await fetch("/api/plex")).json();
    state.plex = { movie: new Set(d.movie), tv: new Set(d.tv) };
    if (state.view !== "richieste") render();
  } catch { /* ignora */ }
}

async function loadGusti() {
  try {
    const d = await (await fetch("/api/gusti")).json();
    state.gusti = new Map(d.titoli.map((g) => [g.id, g]));
    attachPersonal();
    if (state.data) rerender();
  } catch { /* ignora */ }
}

async function loadVisti() {
  try {
    const d = await (await fetch("/api/visti")).json();
    state.visti = d.titoli || {};
    if (state.data) rerender();
  } catch { /* ignora */ }
}

async function loadListe() {
  try {
    const d = await (await fetch("/api/liste")).json();
    state.liste = { watchlist: new Map(d.watchlist.map((v) => [v.id, v])), ignorati: new Map(d.ignorati.map((v) => [v.id, v])) };
    rerender();
  } catch { /* ignora */ }
}

function rerender() {
  if (!state.data) return;
  renderFilters();
  if (state.view === "richieste") { renderRequests(true); return; }
  renderHero();
  render();
}

// --------------------------------------------------- le mie liste / richieste

function requestCardHtml(r, n) {
  const poster = r.poster
    ? `<img class="p" src="${esc(r.poster)}" alt="" loading="lazy" onload="this.classList.add('ok')" onerror="this.classList.add('ok')">`
    : `<div class="noimg">${esc(r.title)}</div>`;
  const when = new Date(r.richiesto_il).toLocaleDateString("it-IT", { day: "numeric", month: "short" });
  const det = r.dettagli;
  const info = r.type === "tv"
    ? seasonsSummary(det) || (r.stagioni ? `Stagioni ${r.stagioni.join(", ")}` : "Tutte le stagioni")
    : det?.stato === "disponibile" ? ["Scaricato", det.qualita, fmtSize(det.dimensione)].filter(Boolean).join(" · ") : "";
  return `<div class="tile" style="--i:${Math.min(n, 18)}"><button class="card req-card" data-id="${esc(r.id)}">
    <div class="poster">
      ${poster}
      <span class="pill">${r.type === "movie" ? "Film" : "Serie TV"}</span>
      <div class="corner"><span class="req-status ${esc(r.stato)}">${esc(REQ_BADGES[r.stato] || r.stato)}</span>
        ${r.plex ? `<span class="on-plex">Su Plex${r.type === "tv" && r.plex.stagioni ? ` · ${r.plex.stagioni} st.` : ""}</span>` : ""}</div>
      ${r.download ? progressHtml(r.download) : `<div class="logos">${(r.platforms || []).map(logoHtml).join("")}</div>`}
      <span class="glare"></span>
    </div>
    <h3>${esc(r.title)}</h3>
    ${info ? `<span class="sub">${esc(info)}</span>` : ""}
    <span class="meta"><b>Richiesto ${esc(when)}</b> · ${r.type === "movie" ? "Radarr" : "Sonarr"}</span>
  </button>
  <div class="tile-actions">
    <button type="button" class="tile-btn danger" data-act="cancella" data-id="${esc(r.id)}"
      title="Lo toglie solo da questa schermata: su Plex, Radarr e Sonarr resta tutto com'è">🗑 Cancella</button>
  </div></div>`;
}

// Locandina della watchlist, dei preferiti o degli ignorati, con i pulsanti sotto
function listTileHtml(i, n, lista) {
  const svc = i.type === "movie" ? state.servizi.radarr : state.servizi.sonarr;
  const acts = lista === "watchlist"
    ? (svc ? `<button type="button" class="tile-btn gold" data-act="richiedi" data-id="${esc(i.id)}">Richiedi</button>` : "") +
      `<button type="button" class="tile-btn" data-act="togli" data-id="${esc(i.id)}" title="Togli dalla watchlist">✕ Togli</button>`
    : lista === "preferiti"
      ? (svc ? `<button type="button" class="tile-btn gold" data-act="richiedi" data-id="${esc(i.id)}">Richiedi</button>` : "") +
        `<button type="button" class="tile-btn" data-act="unfav" data-id="${esc(i.id)}" title="Togli dai preferiti">♡ Togli</button>`
      : `<button type="button" class="tile-btn" data-act="ripristina" data-id="${esc(i.id)}" title="Torna a vederlo nelle sezioni">↺ Ripristina</button>`;
  const html = cardHtml(i, n, { showRank: false }).replace(/ style="--i:\d+"/, "");
  return `<div class="tile ${lista === "ignorati" ? "dim" : ""}" style="--i:${Math.min(n, 18)}">${html}<div class="tile-actions">${acts}</div></div>`;
}

let requestsTimer = null;

function listaFilter(list) {
  const q = state.q.toLowerCase();
  return list.filter((r) => (state.tipo === "all" || r.type === state.tipo) &&
    (!q || (r.title || "").toLowerCase().includes(q) || (r.original_title || "").toLowerCase().includes(q)));
}

const LISTA_EMPTY = {
  watchlist: ["La watchlist è vuota", "Apri un film o una serie e premi <b>＋ Watchlist</b> per metterlo da parte senza richiederlo subito."],
  preferiti: ["Nessun preferito, per ora", "Apri un titolo che ami e premi <b>♥ Preferito</b>: avrà priorità nei suggerimenti AI e lo ritroverai sempre qui."],
  richieste: ["Nessuna richiesta, per ora", "Apri un titolo e premi “Richiedi”: i film vanno a Radarr, le serie a Sonarr."],
  ignorati: ["Nessun titolo ignorato", "Premi <b>⊘ Non mi interessa</b> nella scheda di un titolo per non vederlo più nelle sezioni e nei suggerimenti."],
};

async function renderRequests(silent = false) {
  const arr = state.servizi.radarr || state.servizi.sonarr;
  if (!state.requestsLoaded && (arr || state.requests.length || !silent)) {
    if (!silent && state.lista === "richieste") content.innerHTML = `<section class="block"><div class="grid">${'<div class="card skeleton"><div class="poster"></div><h3></h3><span class="meta"></span></div>'.repeat(6)}</div></section>`;
    try {
      const d = await (await fetch("/api/richieste")).json();
      state.requests = d.richieste || [];
      state.requestsLoaded = true;
    } catch {
      if (state.lista === "richieste") {
        content.innerHTML = `<div class="req-empty"><h3>Richieste non disponibili</h3><p>Impossibile contattare il server.</p></div>`;
        return;
      }
    }
  }
  if (state.view !== "richieste") return;
  $("#empty").hidden = true;
  const showReq = arr || state.requests.length;
  if (!showReq && state.lista === "richieste") {
    state.lista = "watchlist";
    renderFilters();
  }
  const favCount = [...state.gusti.values()].filter((g) => g.mi_piace).length;
  const tabs = [
    ["watchlist", "Da vedere", state.liste.watchlist.size],
    ["preferiti", "Preferiti", favCount],
    showReq ? ["richieste", "Richieste", state.requests.length] : null,
    ["ignorati", "Ignorati", state.liste.ignorati.size],
  ].filter(Boolean);
  const seg = `<div class="list-bar"><div class="seg list-seg" role="tablist">${tabs.map(([k, label, n]) =>
    `<button type="button" data-lista="${k}" class="${state.lista === k ? "active" : ""}" role="tab" aria-selected="${state.lista === k}">${label} <span class="n">${n}</span></button>`).join("")}</div></div>`;

  let body = "";
  const lista = state.lista;
  const all = lista === "richieste" ? state.requests
    : lista === "preferiti" ? sourceItems("preferiti_cuore")
    : [...state.liste[lista].values()];
  const list = lista === "watchlist" ? sortItems(filtered("watchlist"))
    : lista === "preferiti" ? sortItems(filtered("preferiti_cuore"))
    : listaFilter(all);
  let active = 0;
  if (lista === "richieste") {
    active = list.filter((r) => r.download).length;
    body = list.length ? `<section class="block">
        <div class="block-head"><h2>Le mie richieste</h2><span class="count">${plural(list.length, "titolo", "titoli")}${active ? ` · ${active} in download` : ""}</span></div>
        <p class="note">“Cancella” toglie il titolo solo da questa schermata: su Plex, Radarr e Sonarr resta tutto com'è.</p>
        <div class="grid">${list.map(requestCardHtml).join("")}</div>
      </section>` : "";
  } else if (list.length) {
    const baseTitle = lista === "watchlist" ? "Da vedere" : lista === "preferiti" ? "I miei preferiti" : "Non mi interessano";
    const title = (lista === "watchlist" || lista === "preferiti") && state.sort !== "default"
      ? `${baseTitle} · ${SORT_LABELS[state.sort]}` : baseTitle;
    const extra = lista === "ignorati" ? `<p class="note">Questi titoli non compaiono nelle sezioni e non ti vengono suggeriti.</p>` : "";
    body = `<section class="block">
        <div class="block-head"><h2>${title}</h2><span class="count">${plural(list.length, "titolo", "titoli")}</span></div>${extra}
        <div class="grid">${list.map((i, n) => listTileHtml(i, n, lista)).join("")}</div>
      </section>`;
  }
  if (!body) {
    const [h, p] = all.length
      ? ["Nessun titolo con questi filtri", "Prova a scegliere “Tutti”, un'altra piattaforma o a cambiare la ricerca."]
      : LISTA_EMPTY[lista];
    body = `<div class="req-empty"><h3>${h}</h3><p>${p}</p></div>`;
  }
  content.innerHTML = seg + body;
  if (silent) content.querySelectorAll(".card, .tile").forEach((c) => { c.style.animation = "none"; });
  // Con download in corso aggiorna i progressi ogni 15 secondi
  clearTimeout(requestsTimer);
  if (active) {
    requestsTimer = setTimeout(() => {
      if (state.view !== "richieste") return;
      state.requestsLoaded = false;
      renderRequests(true);
    }, 15000);
  }
}

async function deleteRequest(id) {
  const r = await fetch(`/api/richieste/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!r.ok && r.status !== 404) throw new Error("Non sono riuscito a cancellarla.");
  state.requests = state.requests.filter((x) => x.id !== id);
  renderRequests(true);
}

// ----------------------------------------------------- suggeriti per te

let suggTimer = null;

async function loadSuggeriti(force = false) {
  clearTimeout(suggTimer);
  try {
    const r = await fetch(force ? "/api/suggeriti/aggiorna" : "/api/suggeriti", { method: force ? "POST" : "GET" });
    const body = await r.json();
    if (!r.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Suggerimenti non disponibili.");
    state.suggeriti = body;
  } catch (err) {
    state.suggeriti = { ...(state.suggeriti || { titoli: [] }), errore: err.message, in_corso: false };
  }
  attachPersonal();
  if (state.view === "per_te") {
    renderFilters();
    renderHero();
    render();
  }
  if (state.suggeriti.in_corso) suggTimer = setTimeout(() => loadSuggeriti(), 2500);
}

function forYouBarHtml(sg) {
  const when = sg.generato
    ? new Date(sg.generato).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";
  const by = sg.fonte === "ai" ? `Scelti da ${sg.modello || "Claude"}` : "Consigliati da TMDB";
  const canAsk = sg.gusti || (sg.ai && sg.visti?.length);
  // Con l'AI i suggerimenti partono solo dal pulsante: una richiesta per pressione
  const firstAi = sg.ai && sg.fonte !== "ai";
  const status = sg.in_corso
    ? `<span class="dot busy"></span> ${esc(sg.fase || "Selezione in corso…")}`
    : sg.generato ? `${esc(by)} · ${esc(when)}` : "";
  const label = firstAi ? "✦ Genera suggerimenti" : sg.da_aggiornare ? "↻ Aggiorna suggerimenti" : "↻ Nuovi suggerimenti";
  const btn = !sg.in_corso && canAsk
    ? `<button class="btn-request ${sg.da_aggiornare || firstAi ? "hot" : ""}" id="sugg-refresh" type="button">${label}</button>` : "";
  const hint = !sg.ai
    ? `<p class="note">Suggerimenti basati sui consigliati di TMDB. Per una selezione personalizzata configura un servizio AI nelle impostazioni.</p>` : "";
  return `${hint}<div class="for-you-bar"><span class="for-you-status">${status}</span>${btn}</div>
    ${sg.errore ? `<p class="note err">${esc(sg.errore)}</p>` : ""}${memoryHtml(sg)}`;
}

// La memoria dei gusti che l'AI riscrive a ogni aggiornamento (e che si puo' correggere)
function memoryHtml(sg) {
  const m = sg.profilo;
  if (!sg.ai || !m) return "";
  const when = m.aggiornato
    ? new Date(m.aggiornato).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";
  const meta = m.testo ? `${m.autore === "utente" ? "Modificato da te" : "Aggiornato dall'AI"} · ${when}` : "Da creare";
  let body;
  if (state.memEdit) {
    body = `<textarea id="mem-text" rows="9" maxlength="3000" spellcheck="true" aria-label="Profilo dei gusti"
        placeholder="Ama: …&#10;Non ama: …&#10;Autori e interpreti: …&#10;Toni e temi: …&#10;Da esplorare: …">${esc(m.testo)}</textarea>
      <div class="mem-actions"><button type="button" class="btn-request" id="mem-save">Salva</button>
        <button type="button" class="a-link" id="mem-cancel">Annulla</button><span class="taste-msg" id="mem-msg"></span></div>`;
  } else {
    // Una riga per voce: le voci ripetute vengono unite
    const groups = new Map();
    for (const l of m.testo.split("\n").map((x) => x.trim()).filter(Boolean)) {
      const k = l.match(/^([^:]{2,32}):\s*(.*)$/);
      const [key, val] = k ? [k[1].trim(), k[2]] : ["", l];
      groups.set(key, [...(groups.get(key) || []), val]);
    }
    const rows = [...groups].map(([k, v]) => k
      ? `<div class="mem-row"><dt>${esc(k)}</dt><dd>${esc(v.join("; "))}</dd></div>`
      : v.map((x) => `<div class="mem-row"><dd>${esc(x)}</dd></div>`).join("")).join("");
    body = `${rows ? `<dl class="mem-list">${rows}</dl>` : `<p class="mem-empty">Il profilo viene creato alla prima generazione dei suggerimenti.</p>`}
      <div class="mem-actions">
        <button type="button" class="a-link" id="mem-edit" ${sg.in_corso ? "disabled" : ""}>${m.testo ? "Modifica" : "Scrivi"}</button>
        ${m.suggeriti ? `<span class="mem-count">${plural(m.suggeriti, "titolo già suggerito", "titoli già suggeriti")}</span>
          <button type="button" class="a-link" id="mem-reset">Azzera</button>` : ""}
      </div>`;
  }
  return `<details class="memory" id="memory" ${state.memOpen || state.memEdit ? "open" : ""}>
    <summary><span class="mem-title">Profilo dei gusti</span><span class="mem-meta">${esc(meta)}</span></summary>
    <div class="mem-body">${body}</div></details>`;
}

async function saveMemory(testo) {
  const r = await fetch("/api/profilo", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ testo }) });
  if (!r.ok) throw new Error("Salvataggio non riuscito.");
  return r.json();
}

function renderForYou(items) {
  const sg = state.suggeriti;
  $("#empty").hidden = true;
  if (!sg) {
    skeleton();
    return;
  }
  const mine = filtered("preferiti").sort((a, b) => (b.voto ?? -1) - (a.voto ?? -1) || (b.mi_piace ? 1 : 0) - (a.mi_piace ? 1 : 0));
  if (!sg.gusti && !(sg.ai && sg.visti?.length) && !items.length) {
    content.innerHTML = `<div class="req-empty"><h3>Nessun giudizio</h3>
      <p>Valuta film e serie con <b>♥ Preferito</b>, le stelle e le note. Con la ricerca trovi qualsiasi titolo, anche dei decenni passati.</p></div>`;
    return;
  }
  const films = items.filter((it) => it.type === "movie"), series = items.filter((it) => it.type !== "movie");
  const sugg = items.length
    ? (films.length ? blockHtml("Film per te", films) : "") + (series.length ? blockHtml("Serie per te", series) : "")
    : sg.in_corso ? `<section class="block"><div class="grid">${'<div class="card skeleton"><div class="poster"></div><h3></h3><span class="meta"></span></div>'.repeat(6)}</div></section>`
      : sg.titoli?.length ? `<div class="req-empty"><h3>Nessun suggerimento con questi filtri</h3><p>Prova a scegliere “Tutti” o un'altra piattaforma.</p></div>` : "";
  content.innerHTML = forYouBarHtml(sg) + sugg + (mine.length ? blockHtml("I tuoi giudizi", mine) : "");
}

// ------------------------------------------- ricerca di qualsiasi titolo

let searchTimer = null;

function scheduleSearch() {
  clearTimeout(searchTimer);
  const q = state.q;
  if (q.length < 2 || state.view === "richieste") { state.searchRes = null; return; }
  if (state.searchRes?.q === q) return;
  state.searchRes = { q, loading: true, titoli: [], persone: [] };
  searchTimer = setTimeout(async () => {
    let d = { titoli: [], persone: [], errore: true };
    try {
      const r = await fetch(`/api/cerca?q=${encodeURIComponent(q)}`);
      if (r.ok) d = await r.json();
    } catch { /* resta l'errore */ }
    if (state.q !== q) return;
    state.searchRes = { q, ...d, loading: false };
    renderSearchMore();
  }, 350);
}

function searchTileHtml(t) {
  const g = state.gusti.get(t.id);
  const mine = g ? `<span class="my-taste">${g.mi_piace ? "♥" : ""}${g.voto != null ? ` ★ ${g.voto}` : ""}</span>` : "";
  return personTileHtml({ ...t, ruolo: "" }).replace('<div class="cp">', `<div class="cp">${mine}`);
}

function personChipHtml(p) {
  const img = p.foto ? `<img src="${esc(p.foto)}" alt="" loading="lazy">` : `<span class="pc-ini">${esc(initials(p.nome))}</span>`;
  return `<button type="button" class="person-chip" data-person="${p.id}">${img}
    <span><b>${esc(p.nome)}</b><small>${esc(p.noto_per.join(", ") || (p.mestiere === "Acting" ? "Attore" : "Regia"))}</small></span></button>`;
}

function renderSearchMore() {
  content.querySelector("#search-more")?.remove();
  const r = state.searchRes;
  if (!r || r.q !== state.q || state.view === "richieste" || !state.data) return;
  const shown = new Set([...content.querySelectorAll(".card[data-id]")].map((c) => c.dataset.id));
  const titoli = (r.titoli || []).filter((t) => (state.tipo === "all" || t.type === state.tipo) &&
    !shown.has(t.id) && !state.liste.ignorati.has(t.id));
  const persone = state.tipo === "all" ? r.persone || [] : [];
  let body = "";
  if (r.loading) body = `<p class="cast-load">Ricerca in corso…</p>`;
  else if (titoli.length || persone.length) {
    body = (persone.length ? `<div class="person-chips">${persone.map(personChipHtml).join("")}</div>` : "") +
      (titoli.length ? `<div class="p-grid">${titoli.map(searchTileHtml).join("")}</div>` : "");
  } else if (r.errore) body = `<p class="cast-load">Ricerca non disponibile. Riprova tra poco.</p>`;
  else return;
  content.insertAdjacentHTML("beforeend", `<section class="block search-more" id="search-more">
    <div class="block-head"><h2>Altri titoli</h2>${titoli.length ? `<span class="count">${plural(titoli.length, "risultato", "risultati")}</span>` : ""}</div>
    ${body}</section>`);
  $("#empty").hidden = true;
}

// ------------------------------------------------------------ primo avvio

function showSetupMsg(text, isError) {
  const m = $("#setup-msg");
  m.textContent = text;
  m.className = `setup-msg ${isError ? "err" : "ok"}`;
}

$("#setup-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.currentTarget.querySelector("button");
  btn.disabled = true;
  showSetupMsg("Verifico la chiave…", false);
  try {
    const r = await fetch("/api/chiave", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chiave: $("#setup-key").value }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Chiave non accettata.");
    showSetupMsg("Chiave valida! Sto preparando il catalogo, ci vuole circa mezzo minuto…", false);
    setTimeout(load, 1500);
  } catch (err) {
    showSetupMsg(err.message, true);
  } finally {
    btn.disabled = false;
  }
});

// ------------------------------------------------------ routing URL hash

function viewHash() {
  return state.view === "richieste" ? `#richieste/${state.lista}` : `#${state.view}`;
}

function setHash(hash, { replace = false } = {}) {
  if (location.hash === hash) return;
  try {
    if (replace) history.replaceState(null, "", hash);
    else history.pushState(null, "", hash);
  } catch { /* ignora ambienti restrittivi */ }
}

function normalizeView(v) {
  if (v === "tendenze") return "novita";
  if (v === "da_non_perdere") return "migliori";
  return v;
}

function parseInitialHash() {
  const raw = location.hash.replace(/^#/, "");
  if (!raw) return;
  const [rawHead, arg] = raw.split("/");
  const head = normalizeView(rawHead);
  if (VIEWS.includes(head)) {
    state.view = head;
  } else if (head === "richieste") {
    state.view = "richieste";
    if (LISTE_TABS.includes(arg)) state.lista = arg;
  }
}

function applyHash() {
  const raw = location.hash.replace(/^#/, "");
  const [rawHead, arg] = raw.split("/");
  const head = normalizeView(rawHead);

  if (head === "titolo" && arg) {
    const m = /^(movie|tv)-(\d+)$/.exec(arg);
    if (m) {
      if (findItem(arg)) {
        if ($("#person").open) $("#person").close();
        openDetail(arg, { fromHash: true });
      } else {
        openTitle(m[1], Number(m[2]), { fromHash: true });
      }
      return;
    }
  }
  if (head === "persona" && arg && /^\d+$/.test(arg)) {
    if ($("#detail").open) $("#detail").close();
    openPerson(Number(arg), { fromHash: true });
    return;
  }

  // Chiude eventuali modali se si torna a una vista con il tasto Indietro
  if ($("#detail").open) $("#detail").close();
  if ($("#person").open) $("#person").close();

  if (VIEWS.includes(head) && head !== state.view) {
    setView(head, { updateHash: false });
    if (head === "per_te") loadSuggeriti();
    renderFilters();
    renderHero();
    render();
  } else if (head === "richieste") {
    const nextLista = LISTE_TABS.includes(arg) ? arg : state.lista;
    if (state.view !== "richieste" || state.lista !== nextLista) {
      state.lista = nextLista;
      localSet("lista", state.lista);
      state.requestsLoaded = false;
      setView("richieste", { updateHash: false });
      renderFilters();
      renderHero();
      render();
    }
  }
}

window.addEventListener("hashchange", applyHash);
window.addEventListener("popstate", applyHash);

// ---------------------------------------------------------------- eventi

function setView(view, { updateHash = true } = {}) {
  state.view = view;
  if (view !== "richieste") localSet("view", view);
  document.body.classList.toggle("view-richieste", view === "richieste");
  document.body.classList.toggle("lista-no-filters",
    view === "richieste" && state.lista !== "watchlist" && state.lista !== "preferiti");
  document.querySelectorAll(".tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.view === view);
    t.setAttribute("aria-selected", t.dataset.view === view);
  });
  if (updateHash) setHash(viewHash());
}

document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
  if (t.dataset.view === "richieste") state.requestsLoaded = false;
  setView(t.dataset.view);
  if (t.dataset.view === "per_te") loadSuggeriti();
  renderFilters();
  renderHero();
  render();
}));

$("#tipo").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  state.tipo = b.dataset.tipo;
  $("#tipo").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
  renderFilters();
  renderHero();
  render();
});

$("#search").addEventListener("input", (e) => {
  state.q = e.target.value.trim();
  scheduleSearch();
  renderGenres();
  renderChips();
  renderHero();
  render();
});

$("#hide-seen").addEventListener("click", () => {
  state.hideSeen = !state.hideSeen;
  localSet("hideSeen", state.hideSeen ? "1" : "0");
  renderFilters();
  renderHero();
  render();
});

$("#sort").addEventListener("change", (e) => {
  state.sort = e.target.value;
  localSet("sort", state.sort);
  render();
});

$("#random-btn").addEventListener("click", () => {
  const view = currentFilterView();
  if (!view) return;
  const pool = filtered(view);
  if (!pool.length) return;
  const candidates = pool.length > 1 ? pool.filter((i) => i.id !== state.lastRandomId) : pool;
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  state.lastRandomId = pick.id;
  openDetail(pick.id);
});

$("#genres").addEventListener("click", (e) => {
  const b = e.target.closest(".genre");
  if (!b) return;
  state.categoria = b.dataset.c === state.categoria ? "" : b.dataset.c;
  renderGenres();
  renderChips();
  renderHero();
  render();
});

$("#periods").addEventListener("click", (e) => {
  const b = e.target.closest(".period");
  if (!b) return;
  if (b.matches("[data-kids]")) {
    state.bestKids = !state.bestKids;
    localSet("bestKids", state.bestKids ? "1" : "0");
    renderFilters();
    renderHero();
    render();
    return;
  }
  state.periodo = b.dataset.p;
  localSet("periodo", state.periodo);
  renderFilters();
  renderHero();
  render();
});

$("#platforms").addEventListener("click", (e) => {
  const b = e.target.closest(".chip");
  if (!b) return;
  const k = b.dataset.p;
  if (k === "all") state.platforms.clear();
  else state.platforms.has(k) ? state.platforms.delete(k) : state.platforms.add(k);
  localSet("platforms", JSON.stringify([...state.platforms]));
  renderGenres();
  renderChips();
  renderHero();
  render();
});

content.addEventListener("toggle", (e) => {
  if (e.target.id === "memory") state.memOpen = e.target.open;
}, true);

content.addEventListener("click", async (e) => {
  // Frecce scorrimento fascia "Di tendenza in Italia"
  const railBtn = e.target.closest(".rail-btn[data-dir]");
  if (railBtn) {
    const rail = railBtn.closest(".rail-wrap")?.querySelector(".rail");
    if (rail) rail.scrollBy({ left: Number(railBtn.dataset.dir) * Math.max(rail.clientWidth * 0.8, 300), behavior: "smooth" });
    return;
  }

  // Ricerca estesa ("Altri titoli")
  const sm = e.target.closest("#search-more");
  if (sm) {
    const c = e.target.closest(".credit[data-kind]");
    if (c) { state.person = null; openTitle(c.dataset.kind, Number(c.dataset.tmdb)); return; }
    const p = e.target.closest(".person-chip[data-person]");
    if (p) { openPerson(Number(p.dataset.person)); return; }
  }

  // Suggeriti per te: rigenera e memoria dei gusti
  if (e.target.closest("#sugg-refresh")) { loadSuggeriti(true); return; }
  const btnId = e.target.closest("button")?.id;
  if (state.suggeriti && ["mem-edit", "mem-cancel", "mem-save", "mem-reset"].includes(btnId)) {
    const sg = state.suggeriti;
    if (btnId === "mem-edit") { state.memEdit = true; render(); $("#mem-text")?.focus(); return; }
    if (btnId === "mem-cancel") { state.memEdit = false; render(); return; }
    if (btnId === "mem-save") {
      try {
        sg.profilo = await saveMemory($("#mem-text").value);
        if (sg.generato) sg.da_aggiornare = true;
        state.memEdit = false;
        render();
      } catch (err) {
        $("#mem-msg").textContent = err.message;
        $("#mem-msg").classList.add("err");
      }
      return;
    }
    if (btnId === "mem-reset") {
      const b = e.target.closest("button");
      if (!b.dataset.armed) {
        b.dataset.armed = "1";
        b.textContent = "Conferma";
        setTimeout(() => { if (b.isConnected && b.dataset.armed) { delete b.dataset.armed; b.textContent = "Azzera"; } }, 3500);
        return;
      }
      const r = await fetch("/api/profilo/storico", { method: "DELETE" });
      if (r.ok) { sg.profilo = await r.json(); render(); }
      return;
    }
  }

  // Sotto-schede di "Le mie liste"
  const seg = e.target.closest(".list-seg button[data-lista]");
  if (seg) {
    state.lista = seg.dataset.lista;
    localSet("lista", state.lista);
    setHash(viewHash());
    renderFilters();
    renderRequests();
    return;
  }

  // Azioni rapide sulle locandine di "Le mie liste"
  const actBtn = e.target.closest(".tile-btn[data-act]");
  if (actBtn) {
    const id = actBtn.dataset.id;
    const act = actBtn.dataset.act;
    try {
      if (act === "cancella") {
        // Due tocchi: il primo chiede conferma
        if (!actBtn.classList.contains("confirm")) {
          actBtn.classList.add("confirm");
          actBtn.textContent = "Sicuro? Tocca ancora";
          setTimeout(() => { if (actBtn.isConnected) { actBtn.classList.remove("confirm"); actBtn.textContent = "🗑 Cancella"; } }, 3500);
          return;
        }
        actBtn.disabled = true;
        await deleteRequest(id);
      } else if (act === "togli" || act === "ripristina") {
        actBtn.disabled = true;
        await setLista(act === "togli" ? "watchlist" : "ignorati", findItem(id), false);
      } else if (act === "unfav") {
        actBtn.disabled = true;
        const r = await fetch(`/api/gusti/${encodeURIComponent(id)}`, {
          method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mi_piace: false }),
        });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Non sono riuscito a salvare.");
        if (body.gusto) state.gusti.set(id, body.gusto);
        else state.gusti.delete(id);
        attachPersonal();
        rerender();
      } else if (act === "richiedi") {
        const i = findItem(id);
        if (!i) return;
        const subscribed = (i.platforms || []).some((p) => state.abbonamenti.has(p));
        openDetail(id, { skipRequestState: i.type !== "tv" && !subscribed });
        requestOrWarn(i);
      }
    } catch (err) {
      actBtn.disabled = false;
      actBtn.textContent = err.message;
    }
    return;
  }

  // Apertura scheda titolo
  const card = e.target.closest(".card[data-id]");
  if (card) openDetail(card.dataset.id);
});

// Inclinazione 3D della locandina sotto il mouse
if (matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches) {
  content.addEventListener("pointermove", (e) => {
    const poster = e.target.closest(".poster");
    if (!poster) return;
    const card = poster.closest(".card");
    const r = poster.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    card.classList.add("tilting");
    card.style.setProperty("--ry", `${(x - 0.5) * 14}deg`);
    card.style.setProperty("--rx", `${(0.5 - y) * 12}deg`);
    card.style.setProperty("--mx", `${x * 100}%`);
    card.style.setProperty("--my", `${y * 100}%`);
  });
  content.addEventListener("pointerout", (e) => {
    const card = e.target.closest(".card");
    if (!card || card.contains(e.relatedTarget)) return;
    card.classList.remove("tilting");
    card.style.setProperty("--rx", "0deg");
    card.style.setProperty("--ry", "0deg");
  });
}

$("#hero-open").addEventListener("click", (e) => openDetail(e.currentTarget.dataset.id));
$("#hero-dots").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-n]");
  if (!b) return;
  showHero(Number(b.dataset.n));
  startHeroTimer();
});

$("#status").addEventListener("click", async (e) => {
  if (e.target.id !== "refresh") return;
  await fetch("/api/aggiorna", { method: "POST" }).catch(() => {});
  renderStatus({ aggiornamento_in_corso: true });
  scheduleLoad(3000);
});

// ------------------------------------------------------------ avvio moduli

initDetail({
  rerender,
  render,
  onModalOpen: (kind, id) => setHash(`#${kind}/${id}`),
  onModalClose: () => {
    if (!$("#detail").open && !$("#person").open && /^#(titolo|persona)\//.test(location.hash)) {
      setHash(viewHash(), { replace: true });
    }
  },
});

initAdmin({
  loadSuggeriti,
  loadVisti,
  loadGusti,
  loadListe,
  rerender,
  render,
});

parseInitialHash();
setView(state.view, { updateHash: !location.hash });
loadServizi();
loadListe();
loadGusti().then(() => { if (state.view === "per_te") loadSuggeriti(); });
skeleton();
load().catch(() => { $("#error").hidden = false; $("#error").textContent = "Impossibile contattare il server."; });
setInterval(poll, POLL_MS);
