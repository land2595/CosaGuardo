import {
  $,
  SEEN_LABELS,
  VISTI_NAMES,
  attachPersonal,
  badgeHtml,
  daysAgo,
  esc,
  findItem,
  fmtLong,
  fmtScore,
  fmtShort,
  fmtSize,
  fmtVote,
  initials,
  personTileHtml,
  platform,
  plural,
  progressHtml,
  safeUrl,
  scheda,
  scoresCache,
  seasonsSummary,
  state,
  toDate,
} from "./state.js";

let hooks = {
  rerender: () => {},
  render: () => {},
  onModalOpen: () => {},
  onModalClose: () => {},
};

const REQ_LABELS = {
  assente: "＋ Richiedi",
  richiesto: "⏳ Richiesto, in attesa",
  parziale: "⬇ In parte scaricato",
  disponibile: "✓ Già scaricato",
  sconosciuto: "Servizio non raggiungibile",
};

const trailerCache = new Map();
const schedaCache = new Map();
const personCache = new Map();
let reqStateSeq = 0;

// -------------------------------------------------------------- trailer

async function loadTrailer(i) {
  const key = `${i.type}/${i.tmdb_id}`;
  if (!trailerCache.has(key)) {
    trailerCache.set(key, fetch(`/api/trailer/${key}`)
      .then((r) => r.ok ? r.json().then((d) => ({ ok: true, trailer: d.trailer || null })) : { ok: false, trailer: null })
      .catch(() => ({ ok: false, trailer: null })));
  }
  const res = await trailerCache.get(key);
  if (!res.ok) trailerCache.delete(key);
  return res.trailer;
}

function playTrailer(t) {
  const hero = $("#d-hero");
  hero.classList.add("playing");
  $("#d-play").hidden = true;
  const f = document.createElement("iframe");
  f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(t.key)}?autoplay=1&rel=0&modestbranding=1&hl=it&cc_lang_pref=it`;
  f.title = t.name || "Trailer";
  f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  f.allowFullscreen = true;
  hero.appendChild(f);
  hero.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function stopTrailer() {
  $("#d-hero").classList.remove("playing");
  $("#d-hero iframe")?.remove();
}

// ------------------------------------------------------------ richieste / stato

function seasonBarsHtml(list, cls = "") {
  return `<div class="season-bars ${cls}">${list.map((s) => {
    const pct = s.tot ? Math.min(100, Math.round(s.have / s.tot * 100)) : s.have ? 100 : 0;
    const full = s.tot && s.have >= s.tot;
    return `<div class="sb ${s.off ? "off" : ""} ${full ? "full" : ""}" title="Stagione ${s.n}: ${s.have}${s.tot ? `/${s.tot}` : ""} episodi">
      <span class="sb-n">S${s.n}</span><span class="sb-bar"><i style="width:${pct}%"></i></span><span class="sb-c">${full ? "✓ " : ""}${s.have}${s.tot ? `/${s.tot}` : ""}</span></div>`;
  }).join("")}</div>`;
}

// Stato della serie: prossima stagione o episodio in arrivo, oppure serie terminata
function seriesRowHtml(serie) {
  const p = serie.prossimo;
  const when = (iso) => {
    const d = -daysAgo(iso);
    const rel = d <= 0 ? "oggi" : d === 1 ? "domani" : `fra ${d} giorni`;
    return `${fmtLong.format(toDate(iso))} · ${rel}`;
  };
  let icon = "📅", cls = "next", title, text;
  if (p?.nuova_stagione) {
    title = p.stagione === 1 ? "La serie debutta" : `Stagione ${p.stagione} in arrivo`;
    text = p.data ? when(p.data) : "Confermata, data non ancora annunciata";
  } else if (p) {
    title = `Stagione ${p.stagione} in corso`;
    text = `Episodio ${p.episodio}: ${when(p.data)}`;
  } else if (serie.stato === "terminata" || serie.stato === "cancellata") {
    icon = "■"; cls = "ended";
    title = serie.stato === "terminata" ? "Serie terminata" : "Serie cancellata";
    const n = serie.stagioni?.length || 0;
    text = [n ? plural(n, "stagione", "stagioni") : "", serie.ultimo?.data ? `ultimo episodio il ${fmtLong.format(toDate(serie.ultimo.data))}` : ""]
      .filter(Boolean).join(", ") || "Non sono previste nuove stagioni";
  } else if (serie.stato === "in_produzione") {
    title = "In produzione";
    text = "Data di uscita non ancora annunciata";
  } else {
    icon = "…"; cls = "wait";
    title = "Serie in corso";
    text = "Nessuna nuova stagione annunciata per ora";
  }
  return `<div class="st-row serie ${cls}"><span class="st-icon">${icon}</span><div><b>${esc(title)}</b><span>${esc(text)}</span></div></div>`;
}

function statusPanelHtml(i, r) {
  const rows = [];
  if (r.serie) rows.push(seriesRowHtml(r.serie));
  if (r.plex) {
    const what = i.type === "tv"
      ? `${plural(r.plex.stagioni, "stagione", "stagioni")} · ${r.plex.episodi} episodi`
      : "Pronto da guardare";
    const plexUrl = safeUrl(r.plex.url);
    rows.push(`<div class="st-row plex"><span class="st-icon">▶</span><div><b>Già su Plex</b><span>${esc(what)}</span></div>
      ${plexUrl ? `<a class="st-link" href="${esc(plexUrl)}" target="_blank" rel="noopener">Apri in Plex</a>` : ""}</div>`);
    if (r.plex.per_stagione?.length) {
      rows.push(seasonBarsHtml(r.plex.per_stagione.map((s) => ({ n: s.numero, have: s.episodi, tot: s.totali, off: !s.episodi })), "plex"));
    }
  }
  const det = r.dettagli;
  if (det) {
    let text;
    if (i.type === "tv") {
      text = seasonsSummary(det) || "Nessuna stagione monitorata";
    } else {
      text = det.stato === "disponibile" ? ["Scaricato", det.qualita, fmtSize(det.dimensione)].filter(Boolean).join(" · ") : "In attesa del download";
    }
    rows.push(`<div class="st-row arr ${esc(det.stato)}"><span class="st-icon">${det.stato === "disponibile" ? "✓" : "⏳"}</span>
      <div><b>In ${esc(r.servizio)}</b><span>${esc(text)}</span></div></div>`);
    if (i.type === "tv" && det.stagioni?.length) {
      rows.push(seasonBarsHtml(det.stagioni.map((s) => ({ n: s.numero, have: s.scaricati, tot: s.totali, off: !s.monitorata }))));
    }
  }
  if (r.download) rows.push(progressHtml(r.download));
  return rows.join("");
}

function setRequestButton(stato, servizio, det) {
  const b = $("#d-request");
  b.className = `btn-request ${stato || ""}`;
  b.disabled = stato !== "assente";
  b.textContent = stato === "assente" ? `${REQ_LABELS.assente} a ${servizio}` : REQ_LABELS[stato] || "";
  b.title = stato === "assente" ? `Aggiunge il titolo a ${servizio} e avvia la ricerca` : "";
  // Serie gia' in Sonarr con stagioni non ancora richieste
  $("#d-more").hidden = !(det?.stagioni?.some((s) => !s.monitorata));
}

function requestMsg(text, isError) {
  const m = $("#d-request-msg");
  m.textContent = text || "";
  m.className = `d-request-msg ${isError ? "err" : "ok"}`;
}

async function loadRequestState(i) {
  const seq = ++reqStateSeq;
  const svc = i.type === "movie" ? state.servizi.radarr : state.servizi.sonarr;
  const b = $("#d-request");
  const panel = $("#d-status");
  b.hidden = !svc;
  $("#d-more").hidden = true;
  panel.hidden = true;
  if (!svc && !state.servizi.plex && i.type !== "tv") return;
  if (svc) {
    b.className = "btn-request loading";
    b.disabled = true;
    b.textContent = "Controllo…";
  }
  try {
    const resp = await fetch(`/api/richieste/${encodeURIComponent(i.id)}`);
    if (!resp.ok) throw new Error();
    const r = await resp.json();
    if ($("#detail").dataset.id !== i.id || seq !== reqStateSeq) return;
    if (svc) setRequestButton(r.stato, r.servizio, r.dettagli);
    if (r.errore) requestMsg(r.errore, true);
    panel.innerHTML = statusPanelHtml(i, r);
    panel.hidden = !panel.innerHTML.trim();
  } catch {
    if ($("#detail").dataset.id !== i.id || seq !== reqStateSeq) return;
    if (svc) setRequestButton("sconosciuto");
  }
}

export async function openSeasons() {
  const id = $("#detail").dataset.id;
  const i = findItem(id);
  if (!i) return;
  const box = $("#d-seasons");
  box.hidden = false;
  $("#d-seasons-grid").innerHTML = `<p class="seasons-loading">Carico le stagioni…</p>`;
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  try {
    const r = await fetch(`/api/serie/${i.tmdb_id}/stagioni`);
    if (!r.ok) throw new Error();
    const list = (await r.json()).stagioni;
    if ($("#detail").dataset.id !== id) return;
    state.seasons = list.map((s) => {
      const requested = !!s.sonarr?.monitorata;
      const plexFull = s.plex != null && s.episodi && s.plex >= s.episodi;
      return { ...s, requested, selected: !requested && !plexFull };
    });
    renderSeasons();
  } catch {
    $("#d-seasons-grid").innerHTML = `<p class="seasons-loading err">Impossibile caricare le stagioni.</p>`;
  }
}

function renderSeasons() {
  const list = state.seasons || [];
  $("#d-seasons-grid").innerHTML = list.map((s, k) => {
    const notes = [];
    if (s.requested) notes.push(`<em class="n-req">Già richiesta${s.sonarr.totali ? ` · ${s.sonarr.scaricati}/${s.sonarr.totali}` : ""}</em>`);
    if (s.plex != null) notes.push(`<em class="n-plex">Su Plex ${s.plex}/${s.episodi}</em>`);
    if (s.data && s.data > new Date().toISOString().slice(0, 10)) notes.push(`<em>Dal ${esc(fmtShort.format(toDate(s.data)))}</em>`);
    return `<button type="button" class="season ${s.selected || s.requested ? "on" : ""} ${s.requested ? "locked" : ""}" data-k="${k}" ${s.requested ? "disabled" : ""}>
      <span class="season-check">✓</span>
      <span class="season-name">Stagione ${s.numero}</span>
      <span class="season-eps">${s.episodi} episodi</span>
      ${notes.join("")}
    </button>`;
  }).join("") || `<p class="seasons-loading">Nessuna stagione trovata.</p>`;
  const n = list.filter((s) => s.selected).length;
  const ok = $("#d-seasons-ok");
  ok.disabled = !n;
  ok.textContent = n ? `Richiedi ${n} stagion${n === 1 ? "e" : "i"} a Sonarr` : "Scegli almeno una stagione";
  const free = list.filter((s) => !s.requested);
  $("#d-seasons-all").textContent = free.length && free.every((s) => s.selected) ? "Deseleziona tutte" : "Seleziona tutte";
}

export async function sendRequest(stagioni) {
  reqStateSeq++;
  const id = $("#detail").dataset.id;
  const item = findItem(id);
  const b = $("#d-request");
  b.hidden = false;
  b.className = "btn-request loading";
  b.disabled = true;
  b.textContent = "Invio richiesta…";
  $("#d-more").hidden = true;
  $("#d-seasons").hidden = true;
  requestMsg("");
  try {
    const r = await fetch("/api/richieste", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(stagioni === undefined ? { id } : { id, stagioni }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Richiesta non riuscita.");
    requestMsg(`Fatto! ${body.servizio} sta cercando ${stagioni?.length ? `le stagioni ${stagioni.join(", ")}` : "il titolo"}.`);
    state.requestsLoaded = false;
    if (state.liste.watchlist.delete(id) && item) renderListButtons(item);
    if (item) loadRequestState(item);
  } catch (err) {
    requestMsg(err.message, true);
    if (item) loadRequestState(item);
    else setRequestButton("assente", "Radarr");
  }
}

let pendingRequestAction = null;

function hideWarn() {
  pendingRequestAction = null;
  $("#d-warn").hidden = true;
}

function ownedPlatformNames(i) {
  return (i?.platforms || [])
    .filter((p) => state.abbonamenti.has(p))
    .map((p) => platform(p)?.name || p);
}

export function requestOrWarn(i) {
  if (!i) return;
  const proceed = () => {
    if (i.type === "tv") openSeasons();
    else sendRequest();
  };
  const owned = ownedPlatformNames(i);
  if (!owned.length) {
    hideWarn();
    proceed();
    return;
  }
  const where = owned.length > 1
    ? `${owned.slice(0, -1).join(", ")} e ${owned[owned.length - 1]}`
    : owned[0];
  const what = i.type === "movie" ? "Questo film è" : "Questa serie è";
  const pronoun = i.type === "movie" ? "scaricarlo" : "scaricarla";
  const want = i.type === "movie" ? "lo vuoi" : "la vuoi";
  const svc = i.type === "movie" ? "Radarr" : "Sonarr";
  $("#d-warn-text").innerHTML =
    `${what} già disponibile su <b>${esc(where)}</b>, che risulta incluso nel tuo pacchetto streaming. ` +
    `Sei sicuro di voler ${pronoun} su ${svc}? Conferma solo se ${want} comunque in 4K o in libreria locale.`;
  $("#d-warn-ok").textContent = i.type === "tv" ? "Conferma e scegli stagioni" : "Conferma e scarica comunque";
  $("#d-seasons").hidden = true;
  pendingRequestAction = proceed;
  const box = $("#d-warn");
  box.hidden = false;
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// --------------------------------------------------- watchlist e ignorati

export async function setLista(lista, i, on) {
  const url = `/api/liste/${lista}/${encodeURIComponent(i.id)}`;
  const r = await fetch(url, on
    ? { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scheda: scheda(i) }) }
    : { method: "DELETE" });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Non sono riuscito a salvare.");
  for (const k of ["watchlist", "ignorati"]) state.liste[k].delete(i.id);
  if (on) state.liste[lista].set(i.id, body.voce);
  hooks.rerender();
}

export function renderListButtons(i) {
  const w = $("#d-watch");
  const inW = state.liste.watchlist.has(i.id);
  w.classList.toggle("on", inW);
  w.textContent = inW ? "✓ In watchlist" : "＋ Watchlist";
  w.title = inW ? "Togli dalla watchlist" : "Mettilo tra le cose da vedere, senza richiederlo subito";
  const x = $("#d-ignore");
  const ign = state.liste.ignorati.has(i.id);
  x.classList.toggle("on", ign);
  x.textContent = ign ? "↺ Ignorato · ripristina" : "⊘ Non mi interessa";
  x.title = ign ? "Torna a vederlo nelle sezioni e nei suggerimenti" : "Non lo vedrai più nelle sezioni e nei suggerimenti";
}

async function toggleLista(lista) {
  const id = $("#detail").dataset.id;
  const i = findItem(id);
  if (!i) return;
  const on = !state.liste[lista].has(id);
  try {
    await setLista(lista, i, on);
    if ($("#detail").dataset.id !== id) return;
    renderListButtons(i);
    requestMsg(lista === "watchlist"
      ? (on ? "Aggiunto alla watchlist: lo trovi in “La mia lista”." : "Tolto dalla watchlist.")
      : (on ? "Non lo vedrai più nelle sezioni e nei suggerimenti. Lo ritrovi in “La mia lista” → Ignorati." : "Ripristinato."));
  } catch (err) {
    requestMsg(err.message, true);
  }
}

// ------------------------------------------- generi, regia e cast

function renderGenresDetail(genres) {
  $("#d-genres").innerHTML = (genres || []).map((g) => `<span class="d-genre">${esc(g)}</span>`).join("");
}

function actorHtml(c) {
  const face = c.foto
    ? `<img class="face" src="${esc(c.foto)}" alt="" loading="lazy">`
    : `<span class="face none" aria-hidden="true">${esc(initials(c.nome))}</span>`;
  const role = [c.personaggio, c.episodi ? `${c.episodi} ep.` : ""].filter(Boolean).join(" · ");
  return `<button type="button" class="actor" data-person="${c.id}" title="Film e serie con ${esc(c.nome)}">
    ${face}<b>${esc(c.nome)}</b>${role ? `<small>${esc(role)}</small>` : ""}</button>`;
}

function renderCrewDetail(regia) {
  const box = $("#d-crew");
  if (!regia?.length) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  const label = regia[0].ruolo === "Creazione" ? "Creato da" : "Regia";
  box.innerHTML = `<span class="d-crew-label">${esc(label)}</span>` + regia.map((r) => {
    const img = r.foto
      ? `<img src="${esc(r.foto)}" alt="" loading="lazy">`
      : `<span class="crew-ini" aria-hidden="true">${esc(initials(r.nome))}</span>`;
    return `<button type="button" class="crew-chip" data-person="${r.id}" title="Film e serie di ${esc(r.nome)}">${img}${esc(r.nome)}</button>`;
  }).join("");
  box.hidden = false;
}

async function loadCast(i) {
  const box = $("#d-cast");
  const row = $("#d-cast-row");
  renderCrewDetail(null);
  box.hidden = false;
  row.innerHTML = `<span class="cast-load">Carico gli attori…</span>`;
  const key = `${i.type}/${i.tmdb_id}`;
  if (!schedaCache.has(key)) {
    schedaCache.set(key, fetch(`/api/scheda/${key}`).then((r) => r.ok ? r.json() : null).catch(() => null));
  }
  const sc = await schedaCache.get(key);
  if (!sc) schedaCache.delete(key);
  if ($("#detail").dataset.id !== i.id) return;
  if (sc && !(i.genres || []).length && sc.generi?.length) renderGenresDetail(sc.generi);
  renderCrewDetail(sc?.regia);
  box.hidden = !sc?.cast?.length;
  row.innerHTML = (sc?.cast || []).map(actorHtml).join("");
}

// --------------------------------------------------- voti nella scheda

function renderScores(v) {
  const el = $("#d-scores");
  el.hidden = !v;
  if (!v) { el.innerHTML = ""; return; }
  const chips = [];
  if (v.imdb) {
    const imdbUrl = safeUrl(v.imdb.url);
    const tag = imdbUrl ? `a class="score imdb" href="${esc(imdbUrl)}" target="_blank" rel="noopener"` : `span class="score imdb"`;
    const close = imdbUrl ? "a" : "span";
    chips.push(`<${tag} title="${v.imdb.voti.toLocaleString("it-IT")} voti su IMDb">
      <i>IMDb</i><b>${fmtVote(v.imdb.voto)}</b><small>/10</small></${close}>`);
  }
  if (v.rt) {
    const fresh = v.rt.voto >= 60;
    const rtUrl = safeUrl(v.rt.url);
    const tag = rtUrl ? `a class="score rt ${fresh ? "" : "rotten"}" href="${esc(rtUrl)}" target="_blank" rel="noopener"` : `span class="score rt ${fresh ? "" : "rotten"}"`;
    const close = rtUrl ? "a" : "span";
    chips.push(`<${tag} title="Tomatometer: recensioni positive della critica">
      <i>${fresh ? "🍅" : "🤢"} Rotten Tomatoes</i><b>${v.rt.voto}%</b></${close}>`);
  }
  if (v.imdb && v.rt) {
    chips.push(`<span class="score avg" title="Media tra IMDb e Rotten Tomatoes (in decimi)"><i>Media</i><b>${fmtVote(v.media)}</b><small>/10</small></span>`);
  }
  el.innerHTML = chips.join("");
}

async function loadScores(i) {
  if (i.date && i.date > new Date().toISOString().slice(0, 10)) return;  // non ancora uscito
  const key = `${i.type}/${i.tmdb_id}`;
  if (!scoresCache.has(key)) {
    scoresCache.set(key, fetch(`/api/voti/${key}`)
      .then((r) => r.ok ? r.json().then((d) => ({ ok: true, voti: d.voti || null })) : { ok: false, voti: null })
      .catch(() => ({ ok: false, voti: null })));
  }
  const res = await scoresCache.get(key);
  if (!res.ok) scoresCache.delete(key);
  if ($("#detail").dataset.id === i.id && res.voti) renderScores(res.voti);
}

// ------------------------------------------- mi piace, stelle e note

function renderTaste(i) {
  const g = state.gusti.get(i.id) || {};
  const like = $("#d-like");
  like.classList.toggle("on", !!g.mi_piace);
  like.setAttribute("aria-pressed", !!g.mi_piace);
  like.querySelector("span").textContent = g.mi_piace ? "Tra i preferiti" : "Preferito";
  const v = g.voto ?? null;
  $("#d-stars").innerHTML =
    `<button type="button" class="zero ${v === 0 ? "on" : ""}" data-v="0" role="radio" aria-checked="${v === 0}" title="0 stelle: non mi è piaciuto">0</button>` +
    [1, 2, 3, 4, 5].map((n) => `<button type="button" class="star ${v != null && n <= v ? "on" : ""}" data-v="${n}" role="radio" aria-checked="${v === n}" title="${n} stell${n === 1 ? "a" : "e"}">★</button>`).join("") +
    `<span class="stars-label">${v == null ? "Il tuo voto" : `${v} su 5`}</span>`;
  const note = $("#d-note");
  note.value = g.note || "";
  note.dataset.saved = g.note || "";
  $("#d-note-save").hidden = true;
  tasteMsg("");
  const seen = state.visti[i.id];
  $("#d-seen").hidden = !seen;
  if (seen) {
    const from = (seen.fonti || []).map((f) => VISTI_NAMES[f]).join(" e ");
    $("#d-seen").textContent = `${from ? `${from}: ` : ""}${SEEN_LABELS[seen.stato] || seen.stato}${seen.voto != null ? ` · voto ${fmtScore(seen.voto)}/10` : ""}`;
  }
}

function tasteMsg(text, isError) {
  const m = $("#d-taste-msg");
  m.textContent = text || "";
  m.className = `taste-msg ${isError ? "err" : "ok"}`;
}

async function saveTaste(values) {
  const id = $("#detail").dataset.id;
  const i = findItem(id);
  if (!i) return;
  try {
    const r = await fetch(`/api/gusti/${encodeURIComponent(id)}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...values, scheda: scheda(i) }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Non sono riuscito a salvare.");
    if (body.gusto) state.gusti.set(id, body.gusto);
    else state.gusti.delete(id);
    attachPersonal();
    if ($("#detail").dataset.id === id) {
      renderTaste(i);
      tasteMsg(values.note !== undefined ? "Note salvate." : "Salvato: terrò conto di questo nei suggerimenti.");
    }
    if (state.suggeriti?.generato) state.suggeriti.da_aggiornare = true;
    hooks.rerender();
  } catch (err) {
    tasteMsg(err.message, true);
  }
}

function saveNote() {
  const note = $("#d-note");
  if (note.value.trim() === (note.dataset.saved || "").trim()) return;
  note.dataset.saved = note.value.trim();
  saveTaste({ note: note.value });
}

// ------------------------------------------------- dettaglio e persona

export function openDetail(id, { skipRequestState = false, fromHash = false } = {}) {
  const i = findItem(id);
  if (!i) return;
  const dlg = $("#detail");
  dlg.dataset.id = id;
  stopTrailer();
  requestMsg("");
  $("#d-play").hidden = true;
  $("#d-trailer").hidden = true;
  $("#d-seasons").hidden = true;
  hideWarn();
  state.seasons = null;
  loadTrailer(i).then((t) => {
    if (!t || dlg.dataset.id !== id) return;
    $("#d-play").hidden = false;
    $("#d-trailer").hidden = false;
    $("#d-play").onclick = $("#d-trailer").onclick = () => playTrailer(t);
  });
  if (!skipRequestState) loadRequestState(i);
  renderListButtons(i);
  $("#d-note-ai").hidden = !state.servizi.ai;
  $("#d-note-ai").disabled = false;
  $("#d-note-ai").textContent = "✦ Suggerisci con l'AI";
  $("#d-note-sugg").hidden = true;
  $("#d-note-sugg").innerHTML = "";
  const backdrop = i.backdrop ? safeUrl(i.backdrop.replace("/w780/", "/w1280/")) : "";
  $("#d-hero").style.backgroundImage = backdrop ? `url("${backdrop}")` : "";
  const poster = $("#d-poster");
  const posterUrl = safeUrl(i.poster);
  poster.hidden = !posterUrl;
  if (posterUrl) poster.src = posterUrl;
  $("#d-badge").textContent = i.type === "movie" ? "Film" : i.badge || "Serie TV";
  $("#d-title").textContent = i.title;
  renderGenresDetail(i.genres);
  loadCast(i);
  const back = $("#d-back");
  back.hidden = !state.person?.back;
  if (state.person?.back) back.textContent = `← Torna a ${state.person.nome}`;
  if (state.person) state.person.back = false;
  const orig = i.original_title || "";
  $("#d-orig").textContent = orig.toLowerCase() !== (i.title || "").toLowerCase() ? orig : "";
  $("#d-meta").textContent = [
    i.date ? `Uscita ${fmtLong.format(toDate(i.date))}` : null,
    i.runtime ? `${i.runtime} min` : null,
    i.seasons ? `${i.seasons} stagion${i.seasons === 1 ? "e" : "i"}` : null,
    i.rating && !i.voti ? `${i.score ? `${i.score.fonte} ` : ""}★ ${i.rating} (${(i.votes || 0).toLocaleString("it-IT")} voti)` : null,
  ].filter(Boolean).join("  ·  ");
  $("#d-overview").textContent = i.overview || "Trama non ancora disponibile.";
  $("#d-why").hidden = !i.motivo;
  $("#d-why").innerHTML = i.motivo ? `<b>Perché te lo suggeriamo</b><span>${esc(i.motivo)}</span>` : "";
  renderScores(i.voti);
  loadScores(i);
  renderTaste(i);
  $("#d-platforms").innerHTML = (i.platforms || []).map(badgeHtml).join("");
  const watchLink = safeUrl(i.watch_link);
  const tmdbLink = safeUrl(i.tmdb_url) || `https://www.themoviedb.org/${encodeURIComponent(i.type)}/${encodeURIComponent(i.tmdb_id)}`;
  $("#d-links").innerHTML =
    (watchLink ? `<a href="${esc(watchLink)}" target="_blank" rel="noopener">▶ Dove guardarlo</a>` : "") +
    (i.imdb_id ? `<a href="https://www.imdb.com/title/${esc(i.imdb_id)}/" target="_blank" rel="noopener">Scheda su IMDb</a>` : "") +
    `<a href="${esc(tmdbLink)}" target="_blank" rel="noopener">Scheda completa su TMDB</a>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  if (!fromHash) hooks.onModalOpen("titolo", id);
}

function renderPersonGrid() {
  const p = state.person;
  if (!p?.titoli) return;
  const counts = { all: p.titoli.length, movie: 0, tv: 0 };
  for (const t of p.titoli) counts[t.type]++;
  const tabs = [["all", "Tutto"], ["movie", "Film"], ["tv", "Serie TV"]].filter(([k]) => k === "all" || counts[k]);
  $("#p-filter").innerHTML = tabs.map(([k, label]) =>
    `<button class="genre ${p.filtro === k ? "on" : ""}" data-f="${k}" aria-pressed="${p.filtro === k}">${label}<small>${counts[k]}</small></button>`).join("");
  const list = p.titoli.filter((t) => p.filtro === "all" || t.type === p.filtro);
  $("#p-grid").innerHTML = list.length ? list.map(personTileHtml).join("")
    : `<p class="cast-load">Nessun titolo trovato.</p>`;
}

export async function openPerson(id, { fromHash = false } = {}) {
  const dlg = $("#person");
  dlg.dataset.id = id;
  $("#p-name").textContent = "";
  $("#p-meta").textContent = "";
  $("#p-bio").textContent = "";
  $("#p-bio-more").hidden = true;
  $("#p-links").innerHTML = "";
  $("#p-photo").hidden = true;
  $("#p-filter").innerHTML = "";
  $("#p-grid").innerHTML = `<p class="cast-load">Carico i film e le serie…</p>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  if (!fromHash) hooks.onModalOpen("persona", String(id));
  if (!personCache.has(id)) {
    personCache.set(id, fetch(`/api/persona/${id}`).then((r) => r.ok ? r.json() : null).catch(() => null));
  }
  const p = await personCache.get(id);
  if (dlg.dataset.id !== String(id)) return;
  if (!p) {
    personCache.delete(id);
    $("#p-grid").innerHTML = `<p class="cast-load">Non riesco a caricare questa persona. Riprova tra poco.</p>`;
    return;
  }
  state.person = { ...p, filtro: "all", back: false };
  $("#p-role").textContent = p.mestiere === "regia" ? "Regia e sceneggiatura"
    : p.sesso === 1 ? "Attrice" : p.sesso === 2 ? "Attore" : "Interprete";
  $("#p-name").textContent = p.nome;
  const age = (from, to) => {
    const a = toDate(from), b = to ? toDate(to) : new Date();
    return b.getFullYear() - a.getFullYear() - (b < new Date(b.getFullYear(), a.getMonth(), a.getDate()) ? 1 : 0);
  };
  $("#p-meta").textContent = [
    p.nascita ? `Nascita: ${fmtLong.format(toDate(p.nascita))}${p.morte ? "" : ` (${age(p.nascita)} anni)`}` : null,
    p.luogo || null,
    p.morte ? `Morte: ${fmtLong.format(toDate(p.morte))}${p.nascita ? ` (${age(p.nascita, p.morte)} anni)` : ""}` : null,
  ].filter(Boolean).join("  ·  ");
  const bio = $("#p-bio");
  bio.textContent = p.biografia || "";
  bio.classList.add("short");
  $("#p-bio-more").hidden = (p.biografia || "").length < 320;
  const photoUrl = safeUrl(p.foto);
  $("#p-photo").hidden = !photoUrl;
  if (photoUrl) $("#p-photo").src = photoUrl;
  const pTmdb = safeUrl(p.tmdb_url);
  $("#p-links").innerHTML =
    (p.imdb_id ? `<a href="https://www.imdb.com/name/${esc(p.imdb_id)}/" target="_blank" rel="noopener">Scheda su IMDb</a>` : "") +
    (pTmdb ? `<a href="${esc(pTmdb)}" target="_blank" rel="noopener">Scheda su TMDB</a>` : "");
  renderPersonGrid();
}

export async function openTitle(kind, tmdbId, { fromHash = false } = {}) {
  const id = `${kind}-${tmdbId}`;
  let i = findItem(id);
  if (!i) {
    i = await fetch(`/api/titolo/${kind}/${tmdbId}`).then((r) => r.ok ? r.json() : null).catch(() => null);
    if (!i) return;
    state.extra.set(i.id, i);
  }
  if (state.person && $("#person").open) state.person.back = true;
  if ($("#person").open) $("#person").close();
  openDetail(i.id, { fromHash });
}

// ------------------------------------------------- wiring eventi schede

export function initDetail(cb) {
  hooks = { ...hooks, ...cb };

  $("#d-seasons-grid").addEventListener("click", (e) => {
    const b = e.target.closest(".season[data-k]");
    if (!b || b.disabled) return;
    const s = state.seasons[Number(b.dataset.k)];
    s.selected = !s.selected;
    renderSeasons();
  });
  $("#d-seasons-all").addEventListener("click", () => {
    const free = state.seasons.filter((s) => !s.requested);
    const all = free.every((s) => s.selected);
    free.forEach((s) => { s.selected = !all; });
    renderSeasons();
  });
  $("#d-seasons-cancel").addEventListener("click", () => { $("#d-seasons").hidden = true; });
  $("#d-seasons-ok").addEventListener("click", () => {
    const free = state.seasons.filter((s) => !s.requested);
    const chosen = state.seasons.filter((s) => s.selected).map((s) => s.numero);
    // Tutte le stagioni di una serie nuova: le future verranno monitorate da Sonarr
    const all = free.length === state.seasons.length && chosen.length === state.seasons.length;
    sendRequest(all ? null : chosen);
  });

  $("#d-watch").addEventListener("click", () => toggleLista("watchlist"));
  $("#d-ignore").addEventListener("click", () => toggleLista("ignorati"));

  $("#d-like").addEventListener("click", () => {
    const g = state.gusti.get($("#detail").dataset.id);
    saveTaste({ mi_piace: !g?.mi_piace });
  });
  $("#d-stars").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-v]");
    if (!b) return;
    const v = Number(b.dataset.v);
    const g = state.gusti.get($("#detail").dataset.id);
    saveTaste({ voto: g?.voto === v ? null : v });
  });
  $("#d-note").addEventListener("input", (e) => {
    $("#d-note-save").hidden = e.target.value.trim() === (e.target.dataset.saved || "").trim();
    tasteMsg("");
  });
  $("#d-note-save").addEventListener("click", saveNote);
  $("#d-note").addEventListener("blur", saveNote);

  // Note proposte dall'AI: una richiesta solo quando premi il pulsante
  $("#d-note-ai").addEventListener("click", async () => {
    const id = $("#detail").dataset.id;
    const i = findItem(id);
    const b = $("#d-note-ai");
    if (!i) return;
    b.disabled = true;
    b.textContent = "L'AI sta pensando…";
    tasteMsg("");
    try {
      const r = await fetch(`/api/gusti/${encodeURIComponent(id)}/note-ai`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scheda: scheda(i) }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Suggerimenti non riusciti.");
      if ($("#detail").dataset.id !== id) return;
      const box = $("#d-note-sugg");
      box.innerHTML = `<span class="note-sugg-label">Tocca per aggiungerla alle note</span>` +
        body.note.map((n) => `<button type="button" class="note-chip">${esc(n)}</button>`).join("");
      box.hidden = false;
    } catch (err) {
      if ($("#detail").dataset.id === id) tasteMsg(err.message, true);
    } finally {
      if ($("#detail").dataset.id === id) {
        b.disabled = false;
        b.textContent = "✦ Altri suggerimenti";
      }
    }
  });
  $("#d-note-sugg").addEventListener("click", (e) => {
    const chip = e.target.closest(".note-chip");
    if (!chip) return;
    const note = $("#d-note");
    const cur = note.value.trim();
    note.value = cur ? `${cur}${/[.!?…]$/.test(cur) ? "" : "."} ${chip.textContent}` : chip.textContent;
    chip.remove();
    if (!$("#d-note-sugg").querySelector(".note-chip")) $("#d-note-sugg").hidden = true;
    saveNote();
  });

  $("#detail").addEventListener("click", (e) => {
    if (e.target.matches("[data-close]") || e.target === e.currentTarget) e.currentTarget.close();
  });
  $("#detail").addEventListener("close", () => {
    stopTrailer();
    hooks.onModalClose();
  });
  $("#d-request").addEventListener("click", () => {
    requestOrWarn(findItem($("#detail").dataset.id));
  });
  $("#d-more").addEventListener("click", () => {
    requestOrWarn(findItem($("#detail").dataset.id));
  });
  $("#d-warn-ok").addEventListener("click", () => {
    const fn = pendingRequestAction;
    hideWarn();
    if (fn) fn();
  });
  $("#d-warn-cancel").addEventListener("click", hideWarn);
  $("#d-cast-row").addEventListener("click", (e) => {
    const a = e.target.closest(".actor[data-person]");
    if (a) openPerson(Number(a.dataset.person));
  });
  $("#d-crew").addEventListener("click", (e) => {
    const c = e.target.closest(".crew-chip[data-person]");
    if (c) openPerson(Number(c.dataset.person));
  });
  $("#d-back").addEventListener("click", () => { if (state.person) openPerson(state.person.id); });
  $("#person").addEventListener("click", (e) => {
    if (e.target.matches("[data-close]") || e.target === e.currentTarget) { e.currentTarget.close(); return; }
    const c = e.target.closest(".credit[data-kind]");
    if (c) { openTitle(c.dataset.kind, Number(c.dataset.tmdb)); return; }
    const f = e.target.closest("#p-filter [data-f]");
    if (f && state.person) { state.person.filtro = f.dataset.f; renderPersonGrid(); }
  });
  $("#person").addEventListener("close", () => hooks.onModalClose());
  $("#p-bio-more").addEventListener("click", (e) => {
    $("#p-bio").classList.remove("short");
    e.currentTarget.hidden = true;
  });
}
