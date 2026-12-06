import { $, VISTI_NAMES, esc, plural, scoresCache, state } from "./state.js";

let hooks = {
  loadSuggeriti: () => {},
  loadVisti: () => {},
  loadGusti: () => {},
  loadListe: () => {},
  rerender: () => {},
  render: () => {},
};

const admin = { token: null, conf: null, values: {} };
try { admin.token = sessionStorage.getItem("adminToken"); } catch { /* ignora */ }

function setAdminToken(t) {
  admin.token = t;
  try { t ? sessionStorage.setItem("adminToken", t) : sessionStorage.removeItem("adminToken"); } catch { /* ignora */ }
}

async function adminFetch(url, opts = {}) {
  const r = await fetch(url, {
    ...opts,
    headers: { "Content-Type": "application/json", ...(admin.token ? { "X-Admin-Token": admin.token } : {}) },
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(typeof body.detail === "string" ? body.detail : "Qualcosa è andato storto.");
    err.status = r.status;
    throw err;
  }
  return body;
}

function adminMsg(sel, text, isError) {
  const m = $(sel);
  if (!m) return;
  m.textContent = text || "";
  m.className = `a-msg ${isError ? "err" : "ok"}`;
}

export async function openAdmin() {
  const dlg = $("#admin");
  $("#a-lock").hidden = true;
  $("#a-panel").hidden = true;
  if (!dlg.open) dlg.showModal();
  let st;
  try {
    st = await adminFetch("/api/admin");
  } catch (err) {
    showLock(true);
    adminMsg("#a-lock-msg", err.message, true);
    return;
  }
  if (st.sbloccato) return showPanel();
  setAdminToken(null);
  showLock(st.pin_impostato);
}

function showLock(pinSet) {
  const form = $("#a-lock");
  form.dataset.mode = pinSet ? "login" : "create";
  $("#a-lock-lead").textContent = pinSet
    ? "Inserisci il PIN per cambiare le impostazioni."
    : "Primo accesso: scegli un PIN da 4 a 8 cifre. Servirà per entrare in questo menu.";
  $("#a-pin2-wrap").hidden = pinSet;
  $("#a-pin2").required = !pinSet;
  $("#a-lock-btn").textContent = pinSet ? "Entra" : "Imposta il PIN";
  $("#a-pin").value = "";
  $("#a-pin2").value = "";
  adminMsg("#a-lock-msg", "");
  $("#a-panel").hidden = true;
  form.hidden = false;
  $("#a-pin").focus();
}

function optionList(list, current, fallback) {
  const def = `<option value="">Predefinito${fallback ? ` (${esc(fallback)})` : " (il primo)"}</option>`;
  return def + list.map((o) => {
    const v = typeof o === "string" ? o : String(o.id);
    const label = typeof o === "string" ? o : o.nome;
    const sel = current && (current === v || (typeof o !== "string" && current.toLowerCase() === o.nome.toLowerCase()));
    return `<option value="${esc(v)}"${sel ? " selected" : ""}>${esc(label)}</option>`;
  }).join("");
}

function serviceHtml(key, s) {
  const intro = key === "sonarr"
    ? "Tag, profilo e cartella applicati alle serie che aggiungi da CosaGuardo."
    : "Tag, profilo e cartella applicati ai film che aggiungi da CosaGuardo.";
  const head = `<div class="a-sec-head"><h3>${esc(s.nome)}</h3><span class="a-pill ${s.configurato && !s.errore ? "on" : ""}">${
    !s.configurato ? "Non collegato" : s.errore ? "Non raggiungibile" : "Collegato"}</span></div>`;
  if (!s.configurato) {
    return `<section class="a-section off">${head}<p class="a-note">Aggiungi <code>${key.toUpperCase()}_URL</code> e <code>${key.toUpperCase()}_API_KEY</code> al container per collegarlo.</p></section>`;
  }
  if (s.errore || !s.opzioni) {
    return `<section class="a-section off">${head}<p class="a-note err">${esc(s.errore || "Opzioni non disponibili.")}</p></section>`;
  }
  const v = admin.values[key];
  const tags = s.opzioni.tag.length
    ? s.opzioni.tag.map((t) => `<button type="button" class="a-tag${v.tag.includes(t.id) ? " on" : ""}" data-svc="${key}" data-tag="${t.id}" aria-pressed="${v.tag.includes(t.id)}"><i aria-hidden="true">✓</i>${esc(t.nome)}</button>`).join("")
    : `<span class="a-note">Nessun tag in ${esc(s.nome)}: creane uno qui accanto.</span>`;
  return `<section class="a-section" data-svc="${key}">
    ${head}
    <p class="a-note">${intro}</p>
    <div class="a-field">
      <span class="ticket-label">Tag</span>
      <div class="a-tags">${tags}</div>
      <form class="a-newtag" data-svc="${key}">
        <input type="text" placeholder="Nuovo tag" aria-label="Nuovo tag per ${esc(s.nome)}" maxlength="40" autocomplete="off" spellcheck="false">
        <button type="submit" class="a-link">＋ Crea</button>
      </form>
    </div>
    <div class="a-grid">
      <label class="a-field"><span class="ticket-label">Profilo di qualità</span>
        <select data-svc="${key}" data-k="profilo_qualita">${optionList(s.opzioni.profili_qualita, v.profilo_qualita, s.predefiniti.profilo_qualita)}</select></label>
      <label class="a-field"><span class="ticket-label">Cartella</span>
        <select data-svc="${key}" data-k="cartella">${optionList(s.opzioni.cartelle, v.cartella, s.predefiniti.cartella)}</select></label>
    </div>
  </section>`;
}

function renderAdmin() {
  const c = admin.conf;
  $("#a-services").innerHTML = ["sonarr", "radarr"].map((k) => serviceHtml(k, c[k])).join("");
  const anyEditable = ["sonarr", "radarr"].some((k) => c[k].configurato && c[k].opzioni);
  $("#a-save").closest(".a-save").hidden = !anyEditable;
  $("#a-pinchange").hidden = c.pin_da_env;
}

// --------------------------------------------------------------- OMDb

function omdbHtml(o) {
  const pill = !o.configurata ? "Non collegato" : o.errore ? "Errore" : "Collegato";
  const where = o.da_env ? `La chiave arriva da <code>OMDB_API_KEY</code>; se ne inserisci una qui, vale questa.` : "";
  return `<div class="a-sec-head"><h3>Rotten Tomatoes</h3><span class="a-pill ${o.configurata && !o.errore ? "on" : ""}">${pill}</span></div>
    <p class="a-note">Serve per ordinare “I migliori di sempre” con il voto della critica di Rotten Tomatoes. I voti arrivano da OMDb:
      chiedi una chiave gratuita su <a href="https://www.omdbapi.com/apikey.aspx" target="_blank" rel="noopener">omdbapi.com</a>
      (piano FREE, 1.000 richieste al giorno) e attivala dal link nella mail. ${where}</p>
    ${o.errore ? `<p class="a-note err">OMDb: ${esc(o.errore)}</p>` : ""}
    ${o.configurata ? `<p class="a-note">Chiave attuale: <code>${esc(o.chiave)}</code> · richieste usate oggi: ${o.usate_oggi} su ${o.limite}</p>` : ""}
    <form class="a-newtag" id="a-omdb-form">
      <input type="text" id="a-omdb-key" placeholder="${o.configurata ? "Nuova chiave OMDb" : "Chiave OMDb"}" aria-label="Chiave OMDb" maxlength="40" autocomplete="off" spellcheck="false">
      <button type="submit" class="a-link">Salva chiave</button>
      ${o.configurata && !o.da_env ? `<button type="button" class="a-link" id="a-omdb-remove">Rimuovi</button>` : ""}
    </form>
    <p class="a-msg" id="a-omdb-msg" role="status"></p>`;
}

async function loadOmdb() {
  try {
    $("#a-omdb").innerHTML = omdbHtml(await adminFetch("/api/admin/omdb"));
  } catch (err) {
    if (err.status === 401) { setAdminToken(null); return showLock(true); }
    $("#a-omdb").innerHTML = `<p class="a-note err">${esc(err.message)}</p>`;
  }
}

async function saveOmdb(chiave) {
  adminMsg("#a-omdb-msg", chiave ? "Verifico la chiave…" : "");
  try {
    const o = await adminFetch("/api/admin/omdb", { method: "PUT", body: JSON.stringify({ chiave }) });
    $("#a-omdb").innerHTML = omdbHtml(o);
    adminMsg("#a-omdb-msg", chiave
      ? "Chiave salvata. Sto ricalcolando “I migliori di sempre” con i voti di Rotten Tomatoes: ci vuole qualche minuto."
      : "Chiave rimossa.", false);
    if (state.data) state.data.rotten_tomatoes = o.configurata;
    scoresCache.clear();
  } catch (err) {
    if (err.status === 401) { setAdminToken(null); return showLock(true); }
    adminMsg("#a-omdb-msg", err.message, true);
  }
}

// ------------------------------------------------------------------ AI

const AI_NAMES = { anthropic: "Claude", openai: "OpenRouter / OpenAI" };

function aiHtml(o) {
  const sel = admin.aiTab || o.servizio;
  const c = o[sel];
  const active = sel === o.servizio;
  const pill = !o.attivo ? "Non collegato" : o.errore ? "Errore" : `Attivo: ${AI_NAMES[o.servizio]}`;
  const envName = sel === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY";
  const intro = `<p class="a-note">I suggerimenti li sceglie un modello AI leggendo i tuoi mi piace, i voti e le note (e i titoli già visti),
      tra film e serie degli ultimi 50 anni. Ogni aggiornamento è una sola richiesta e costa pochi centesimi. Senza chiave si usano i titoli consigliati da TMDB.</p>`;
  const tabs = `<div class="seg a-seg" id="a-ai-tabs">${Object.entries(AI_NAMES).map(([k, n]) =>
    `<button type="button" data-p="${k}" class="${k === sel ? "active" : ""}">${esc(n)}${k === o.servizio && o.attivo ? " ✓" : ""}</button>`).join("")}</div>`;
  let fields;
  if (sel === "anthropic") {
    const models = o.modelli.some((m) => m.id === c.modello) ? o.modelli : [...o.modelli, { id: c.modello, nome: c.modello }];
    fields = `<p class="a-note">Crea la chiave su <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">platform.claude.com</a> (servono crediti prepagati).</p>
      <div class="a-grid">
        <label class="a-field"><span class="ticket-label">Modello</span>
          <select id="a-ai-model">${models.map((m) => `<option value="${esc(m.id)}"${m.id === c.modello ? " selected" : ""}>${esc(m.nome)}</option>`).join("")}</select></label>
      </div>`;
  } else {
    fields = `<p class="a-note">Funziona con qualsiasi servizio che offre l'API <code>/chat/completions</code> di OpenAI: per esempio
        <a href="https://openrouter.ai/keys" target="_blank" rel="noopener">OpenRouter</a> (un'unica chiave per i modelli di OpenAI, Google, Anthropic, Meta…),
        OpenAI (<code>https://api.openai.com/v1</code>) o un server locale come Ollama (<code>http://IP:11434/v1</code>).</p>
      <div class="a-grid">
        <label class="a-field"><span class="ticket-label">Indirizzo dell'API</span>
          <input type="url" id="a-ai-url" value="${esc(c.url || o.url_predefinito)}" autocomplete="off" spellcheck="false"></label>
        <label class="a-field"><span class="ticket-label">Modello</span>
          <input type="text" id="a-ai-model" list="a-ai-models" value="${esc(c.modello || "")}" placeholder="Scrivi o scegli dall'elenco" autocomplete="off" spellcheck="false">
          <datalist id="a-ai-models"></datalist></label>
      </div>
      <button type="button" class="a-link" id="a-ai-list">Carica l'elenco dei modelli</button>`;
  }
  return `<div class="a-sec-head"><h3>Suggeriti per te · AI</h3><span class="a-pill ${o.attivo && !o.errore ? "on" : ""}">${esc(pill)}</span></div>
    ${intro}${tabs}${fields}
    ${o.errore && active ? `<p class="a-note err">${esc(o.errore)}</p>` : ""}
    ${c.configurata ? `<p class="a-note">Chiave attuale: <code>${esc(c.chiave)}</code>${c.da_env ? ` (da <code>${envName}</code>; se ne inserisci una qui, vale questa)` : ""}</p>` : ""}
    <form class="a-newtag a-wide" id="a-ai-form">
      <input type="password" id="a-ai-key" placeholder="${c.configurata ? "Nuova chiave (lascia vuoto per tenere quella attuale)" : sel === "anthropic" ? "Chiave API (sk-ant-…)" : "Chiave API (es. sk-or-…)"}" aria-label="Chiave API" autocomplete="off" spellcheck="false">
      <button type="submit" class="a-link">${active ? "Salva" : "Salva e usa questo servizio"}</button>
      ${c.configurata && !c.da_env ? `<button type="button" class="a-link" id="a-ai-remove">Rimuovi chiave</button>` : ""}
    </form>
    <p class="a-msg" id="a-ai-msg" role="status"></p>`;
}

async function loadAi() {
  try {
    admin.ai = await adminFetch("/api/admin/ai");
    admin.aiTab = admin.ai.servizio;
    renderAi();
  } catch (err) {
    if (err.status === 401) { setAdminToken(null); return showLock(true); }
    $("#a-ai").innerHTML = `<p class="a-note err">${esc(err.message)}</p>`;
  }
}

function renderAi() {
  $("#a-ai").innerHTML = aiHtml(admin.ai);
  if (admin.aiTab === "openai" && admin.ai.openai.configurata) loadAiModels(true);
}

async function loadAiModels(quiet = false) {
  const url = $("#a-ai-url")?.value.trim();
  if (!url) return;
  if (!quiet) adminMsg("#a-ai-msg", "Leggo i modelli disponibili…");
  try {
    const key = $("#a-ai-key")?.value.trim() || "";
    const r = await adminFetch("/api/admin/ai/modelli", { method: "POST", body: JSON.stringify({ url, ...(key ? { chiave: key } : {}) }) });
    const dl = $("#a-ai-models");
    if (!dl) return;
    dl.innerHTML = r.modelli.map((m) => `<option value="${esc(m)}"></option>`).join("");
    if (!quiet) adminMsg("#a-ai-msg", `${plural(r.modelli.length, "modello disponibile", "modelli disponibili")}: scrivi nel campo Modello per cercarlo.`, false);
  } catch (err) {
    if (err.status === 401) { setAdminToken(null); return showLock(true); }
    if (!quiet && $("#a-ai-msg")) adminMsg("#a-ai-msg", err.message, true);
  }
}

async function saveAi(body) {
  adminMsg("#a-ai-msg", "Verifico chiave e modello…");
  try {
    const o = await adminFetch("/api/admin/ai", { method: "PUT", body: JSON.stringify(body) });
    admin.ai = o;
    admin.aiTab = o.servizio;
    renderAi();
    adminMsg("#a-ai-msg", body.chiave === "" ? "Chiave rimossa."
      : o.attivo ? `Salvato. I prossimi suggerimenti li sceglie ${o.servizio === "anthropic" ? "Claude" : o.openai.modello}.`
        : "Salvato. Manca la chiave: intanto si usano i consigliati di TMDB.", false);
    state.servizi.ai = o.attivo;
    state.suggeriti = null;
    if (state.view === "per_te") hooks.loadSuggeriti();
  } catch (err) {
    if (err.status === 401) { setAdminToken(null); return showLock(true); }
    adminMsg("#a-ai-msg", err.message, true);
  }
}

// ------------------------------------------------------------- Già visti

function vistiHtml(v) {
  const rows = Object.entries(VISTI_NAMES).map(([k, n]) => {
    const linked = v.collegate[k];
    const on = linked && v.fonti.includes(k);
    return `<button type="button" class="a-tag${on ? " on" : ""}" data-src="${k}" aria-pressed="${on}" ${linked ? "" : "disabled"}
      title="${linked ? "" : `${n} non è collegato`}"><i aria-hidden="true">✓</i>${esc(n)}${linked ? "" : " · non collegato"}</button>`;
  }).join("");
  return `<div class="a-sec-head"><h3>Già visti</h3><span class="a-pill ${v.attive.length ? "on" : ""}">${
    v.attive.length ? esc(v.attive.map((k) => VISTI_NAMES[k]).join(" + ")) : "Nessuna fonte"}</span></div>
    <p class="a-note">Da dove leggere i film e le serie che hai già visto: vengono segnati sulle locandine, non ti vengono suggeriti
      e i tuoi voti (da 0 a 10) aiutano l'AI a capire i tuoi gusti. Puoi usarne una sola o tutte e due: se un titolo è in entrambe, vale Yamtrack.
      Da Plex si leggono i titoli guardati dall'account del token e i voti dati in Plex.</p>
    <div class="a-tags" id="a-visti-tags">${rows}</div>
    <p class="a-msg" id="a-visti-msg" role="status"></p>`;
}

async function loadVistiAdmin() {
  try {
    admin.visti = await adminFetch("/api/admin/visti");
    $("#a-visti").innerHTML = vistiHtml(admin.visti);
  } catch (err) {
    if (err.status === 401) { setAdminToken(null); return showLock(true); }
    $("#a-visti").innerHTML = `<p class="a-note err">${esc(err.message)}</p>`;
  }
}

// ------------------------------------------------------------- Yamtrack

function yamtrackHtml(y) {
  const pill = !y.configurato ? "Non collegato" : y.errore ? "Errore" : "Collegato";
  return `<div class="a-sec-head"><h3>Yamtrack</h3><span class="a-pill ${y.configurato && !y.errore ? "on" : ""}">${pill}</span></div>
    <p class="a-note">Collega il tuo Yamtrack per segnare i titoli che hai già visto, non suggerirteli di nuovo e usare i tuoi voti
      per capire meglio i tuoi gusti. CosaGuardo entra con il tuo utente e legge l'esportazione CSV (solo lettura, una volta l'ora).
      ${y.da_env ? "I dati arrivano da <code>YAMTRACK_URL</code>, <code>YAMTRACK_USER</code> e <code>YAMTRACK_PASSWORD</code>; se li inserisci qui, valgono questi." : ""}</p>
    ${y.errore ? `<p class="a-note err">${esc(y.errore)}</p>` : ""}
    ${y.configurato && y.titoli != null ? `<p class="a-note">Film e serie letti: ${y.titoli}</p>` : ""}
    <form id="a-yam-form">
      <div class="a-grid">
        <label class="a-field"><span class="ticket-label">Indirizzo</span>
          <input type="url" id="a-yam-url" value="${esc(y.url)}" placeholder="http://192.168.1.10:8000" autocomplete="off" spellcheck="false"></label>
        <label class="a-field"><span class="ticket-label">Utente</span>
          <input type="text" id="a-yam-user" value="${esc(y.utente)}" autocomplete="off" spellcheck="false"></label>
        <label class="a-field"><span class="ticket-label">Password</span>
          <input type="password" id="a-yam-pass" placeholder="${y.configurato ? "Invariata se vuota" : ""}" autocomplete="new-password"></label>
      </div>
      <div class="a-save">
        <button type="submit" class="btn-request">Collega e prova</button>
        ${y.configurato && !y.da_env ? `<button type="button" class="a-link" id="a-yam-remove">Scollega</button>` : ""}
        <p class="a-msg" id="a-yam-msg" role="status"></p>
      </div>
    </form>`;
}

async function loadYamtrack() {
  try {
    $("#a-yamtrack").innerHTML = yamtrackHtml(await adminFetch("/api/admin/yamtrack"));
  } catch (err) {
    if (err.status === 401) { setAdminToken(null); return showLock(true); }
    $("#a-yamtrack").innerHTML = `<p class="a-note err">${esc(err.message)}</p>`;
  }
}

async function saveYamtrack(body) {
  adminMsg("#a-yam-msg", body.url ? "Provo ad accedere a Yamtrack…" : "");
  try {
    const y = await adminFetch("/api/admin/yamtrack", { method: "PUT", body: JSON.stringify(body) });
    $("#a-yamtrack").innerHTML = yamtrackHtml(y);
    adminMsg("#a-yam-msg", y.configurato ? `Collegato: ${plural(y.titoli || 0, "titolo letto", "titoli letti")}.` : "Yamtrack scollegato.", false);
    state.servizi.yamtrack = y.configurato;
    state.visti = {};
    await loadVistiAdmin();
    state.servizi.visti = (admin.visti?.attive || []).length > 0;
    if (state.servizi.visti) hooks.loadVisti(); else hooks.rerender();
  } catch (err) {
    if (err.status === 401) { setAdminToken(null); return showLock(true); }
    adminMsg("#a-yam-msg", err.message, true);
  }
}

// ------------------------------------------------------ Backup / Ripristino

function renderBackup() {
  $("#a-backup").innerHTML = `
    <div class="a-sec-head"><h3>Backup dati personali</h3></div>
    <p class="a-note">Esporta o ripristina in un unico file JSON i tuoi giudizi, le note, la watchlist, gli ignorati,
      il profilo dei gusti AI e l'elenco delle richieste. Non include chiavi API, password né il PIN.</p>
    <div class="a-backup-actions">
      <button type="button" class="btn-request" id="a-backup-download">⬇ Scarica backup (.json)</button>
      <label class="btn-request a-file-btn">⬆ Ripristina da file…
        <input type="file" id="a-backup-file" accept=".json,application/json">
      </label>
    </div>
    <p class="a-msg" id="a-backup-msg" role="status"></p>`;
}

async function downloadBackup() {
  adminMsg("#a-backup-msg", "Preparo il backup…");
  try {
    const data = await adminFetch("/api/admin/backup");
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cosaguardo-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    adminMsg("#a-backup-msg", "Backup scaricato.", false);
  } catch (err) {
    if (err.status === 401) { setAdminToken(null); return showLock(true); }
    adminMsg("#a-backup-msg", err.message, true);
  }
}

async function restoreBackup(file) {
  if (!file) return;
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    adminMsg("#a-backup-msg", "Il file scelto non è un JSON valido.", true);
    return;
  }
  if (!confirm("Ripristinare questo backup? I giudizi, le liste, il profilo e le richieste attuali verranno sostituiti.")) {
    return;
  }
  adminMsg("#a-backup-msg", "Ripristino in corso…");
  try {
    const res = await adminFetch("/api/admin/backup", { method: "POST", body: JSON.stringify(parsed) });
    const r = res.ripristinati || {};
    const parts = [
      r.gusti != null ? plural(r.gusti, "giudizio", "giudizi") : "",
      r.liste?.watchlist != null ? `${r.liste.watchlist} in watchlist` : "",
      r.liste?.ignorati != null ? `${r.liste.ignorati} ignorati` : "",
      r.richieste != null ? plural(r.richieste, "richiesta", "richieste") : "",
      r.profilo ? "profilo AI" : "",
    ].filter(Boolean);
    adminMsg("#a-backup-msg", `Ripristinato: ${parts.join(", ") || "fatto"}.`, false);
    state.requestsLoaded = false;
    state.suggeriti = null;
    await Promise.all([hooks.loadGusti(), hooks.loadListe()]);
    if (state.view === "per_te") hooks.loadSuggeriti();
    else hooks.rerender();
  } catch (err) {
    if (err.status === 401) { setAdminToken(null); return showLock(true); }
    adminMsg("#a-backup-msg", err.message, true);
  }
}

// ------------------------------------------------ I tuoi abbonamenti streaming

function abbonamentiHtml(a) {
  const chosen = new Set(a.abbonamenti || []);
  const rows = (a.piattaforme || []).map((p) => {
    const on = chosen.has(p.id);
    return `<button type="button" class="a-tag${on ? " on" : ""}" data-sub="${esc(p.id)}" aria-pressed="${on}">
      <i aria-hidden="true">✓</i>${esc(p.nome)}</button>`;
  }).join("");
  const count = chosen.size;
  return `<div class="a-sec-head"><h3>I tuoi abbonamenti streaming</h3><span class="a-pill ${count ? "on" : ""}">${
    count ? plural(count, "attivo", "attivi") : "Nessuno"}</span></div>
    <p class="a-note">Indica i servizi streaming inclusi nei tuoi abbonamenti: prima di inviare un titolo a Radarr o Sonarr,
      CosaGuardo ti avviserà se è già disponibile su uno di questi (così confermi solo se lo vuoi in 4K o in libreria locale).</p>
    <div class="a-tags" id="a-abbonamenti-tags">${rows}</div>
    <p class="a-msg" id="a-abbonamenti-msg" role="status"></p>`;
}

async function loadAbbonamenti() {
  try {
    admin.abbonamenti = await adminFetch("/api/admin/abbonamenti");
    state.abbonamenti = new Set(admin.abbonamenti.abbonamenti || []);
    $("#a-abbonamenti").innerHTML = abbonamentiHtml(admin.abbonamenti);
  } catch (err) {
    if (err.status === 401) { setAdminToken(null); return showLock(true); }
    $("#a-abbonamenti").innerHTML = `<p class="a-note err">${esc(err.message)}</p>`;
  }
}

// --------------------------------------------------------------- pannello

async function showPanel() {
  $("#a-lock").hidden = true;
  $("#a-panel").hidden = false;
  $("#a-services").innerHTML = `<p class="a-note">Leggo le impostazioni di Sonarr e Radarr…</p>`;
  adminMsg("#a-save-msg", "");
  loadAbbonamenti();
  loadOmdb();
  loadAi();
  loadYamtrack();
  loadVistiAdmin();
  renderBackup();
  try {
    admin.conf = await adminFetch("/api/admin/impostazioni");
  } catch (err) {
    if (err.status === 401) { setAdminToken(null); return showLock(true); }
    $("#a-services").innerHTML = `<p class="a-note err">${esc(err.message)}</p>`;
    return;
  }
  admin.values = {};
  for (const k of ["sonarr", "radarr"]) admin.values[k] = structuredClone(admin.conf[k].valori);
  renderAdmin();
}

export function initAdmin(cb) {
  hooks = { ...hooks, ...cb };

  $("#a-lock").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const pin = $("#a-pin").value.trim();
    const create = form.dataset.mode === "create";
    if (!/^\d{4,8}$/.test(pin)) return adminMsg("#a-lock-msg", "Il PIN deve avere da 4 a 8 cifre.", true);
    if (create && pin !== $("#a-pin2").value.trim()) return adminMsg("#a-lock-msg", "I due PIN non coincidono.", true);
    const btn = $("#a-lock-btn");
    btn.disabled = true;
    try {
      const r = await adminFetch(create ? "/api/admin/pin" : "/api/admin/accesso", {
        method: "POST", body: JSON.stringify({ pin }),
      });
      setAdminToken(r.token);
      await showPanel();
    } catch (err) {
      form.classList.remove("shake");
      void form.offsetWidth;
      form.classList.add("shake");
      $("#a-pin").value = "";
      $("#a-pin").focus();
      adminMsg("#a-lock-msg", err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  $("#a-omdb").addEventListener("submit", (e) => {
    e.preventDefault();
    const key = $("#a-omdb-key").value.trim();
    if (!key) return $("#a-omdb-key").focus();
    saveOmdb(key);
  });
  $("#a-omdb").addEventListener("click", (e) => {
    if (e.target.id === "a-omdb-remove") saveOmdb("");
  });

  $("#a-ai").addEventListener("submit", (e) => {
    e.preventDefault();
    const key = $("#a-ai-key").value.trim();
    const body = { servizio: admin.aiTab, modello: $("#a-ai-model").value.trim(), ...(key ? { chiave: key } : {}) };
    if (admin.aiTab === "openai") {
      body.url = $("#a-ai-url").value.trim();
      if (!body.modello) return adminMsg("#a-ai-msg", "Scegli il modello da usare.", true);
    }
    saveAi(body);
  });
  $("#a-ai").addEventListener("click", (e) => {
    if (e.target.id === "a-ai-remove") saveAi({ servizio: admin.aiTab, chiave: "" });
    if (e.target.id === "a-ai-list") loadAiModels();
    const tab = e.target.closest("#a-ai-tabs button[data-p]");
    if (tab && tab.dataset.p !== admin.aiTab) {
      admin.aiTab = tab.dataset.p;
      renderAi();
    }
  });

  $("#a-abbonamenti").addEventListener("click", async (e) => {
    const b = e.target.closest(".a-tag[data-sub]");
    if (!b || !admin.abbonamenti) return;
    const set = new Set(admin.abbonamenti.abbonamenti || []);
    set.has(b.dataset.sub) ? set.delete(b.dataset.sub) : set.add(b.dataset.sub);
    try {
      const r = await adminFetch("/api/admin/abbonamenti", { method: "PUT", body: JSON.stringify({ abbonamenti: [...set] }) });
      admin.abbonamenti = r;
      state.abbonamenti = new Set(r.abbonamenti || []);
      $("#a-abbonamenti").innerHTML = abbonamentiHtml(r);
      const names = (r.piattaforme || []).filter((p) => state.abbonamenti.has(p.id)).map((p) => p.nome);
      adminMsg("#a-abbonamenti-msg", names.length ? `Salvato: ${names.join(", ")}.` : "Salvato: nessun abbonamento selezionato.", false);
    } catch (err) {
      if (err.status === 401) { setAdminToken(null); return showLock(true); }
      adminMsg("#a-abbonamenti-msg", err.message, true);
    }
  });

  $("#a-visti").addEventListener("click", async (e) => {
    const b = e.target.closest(".a-tag[data-src]");
    if (!b || b.disabled) return;
    const fonti = new Set(admin.visti.fonti);
    fonti.has(b.dataset.src) ? fonti.delete(b.dataset.src) : fonti.add(b.dataset.src);
    try {
      const r = await adminFetch("/api/admin/visti", { method: "PUT", body: JSON.stringify({ fonti: [...fonti] }) });
      admin.visti = r;
      $("#a-visti").innerHTML = vistiHtml(r);
      adminMsg("#a-visti-msg", r.attive.length ? `Salvato: ${plural(r.titoli, "titolo visto", "titoli visti")}.` : "Salvato: nessun titolo segnato come visto.", false);
      state.servizi.visti = r.attive.length > 0;
      state.visti = {};
      if (state.servizi.visti) hooks.loadVisti(); else hooks.rerender();
    } catch (err) {
      if (err.status === 401) { setAdminToken(null); return showLock(true); }
      adminMsg("#a-visti-msg", err.message, true);
    }
  });

  $("#a-yamtrack").addEventListener("submit", (e) => {
    e.preventDefault();
    const url = $("#a-yam-url").value.trim();
    if (!url) return $("#a-yam-url").focus();
    saveYamtrack({ url, utente: $("#a-yam-user").value.trim(), password: $("#a-yam-pass").value || null });
  });
  $("#a-yamtrack").addEventListener("click", (e) => {
    if (e.target.id === "a-yam-remove") saveYamtrack({ url: "" });
  });

  $("#a-backup").addEventListener("click", (e) => {
    if (e.target.id === "a-backup-download") downloadBackup();
  });
  $("#a-backup").addEventListener("change", (e) => {
    if (e.target.id === "a-backup-file") {
      const file = e.target.files?.[0];
      e.target.value = "";
      restoreBackup(file);
    }
  });

  $("#a-services").addEventListener("click", (e) => {
    const b = e.target.closest(".a-tag");
    if (!b) return;
    const list = admin.values[b.dataset.svc].tag;
    const id = Number(b.dataset.tag);
    const i = list.indexOf(id);
    i >= 0 ? list.splice(i, 1) : list.push(id);
    b.classList.toggle("on", i < 0);
    b.setAttribute("aria-pressed", i < 0);
    adminMsg("#a-save-msg", "");
  });

  $("#a-services").addEventListener("change", (e) => {
    const sel = e.target.closest("select[data-svc]");
    if (!sel) return;
    admin.values[sel.dataset.svc][sel.dataset.k] = sel.value;
    adminMsg("#a-save-msg", "");
  });

  $("#a-services").addEventListener("submit", async (e) => {
    const form = e.target.closest(".a-newtag");
    if (!form) return;
    e.preventDefault();
    const input = form.querySelector("input");
    const nome = input.value.trim();
    if (!nome) return input.focus();
    const svc = form.dataset.svc;
    try {
      const t = await adminFetch("/api/admin/tag", { method: "POST", body: JSON.stringify({ servizio: svc, nome }) });
      const opts = admin.conf[svc].opzioni.tag;
      if (!opts.some((x) => x.id === t.id)) opts.push(t);
      if (!admin.values[svc].tag.includes(t.id)) admin.values[svc].tag.push(t.id);
      renderAdmin();
      adminMsg("#a-save-msg", `Tag "${t.nome}" pronto: salva per applicarlo.`, false);
    } catch (err) {
      if (err.status === 401) { setAdminToken(null); return showLock(true); }
      adminMsg("#a-save-msg", err.message, true);
    }
  });

  $("#a-save").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const body = {};
    for (const k of ["sonarr", "radarr"]) if (admin.conf[k].configurato && admin.conf[k].opzioni) body[k] = admin.values[k];
    try {
      const saved = await adminFetch("/api/admin/impostazioni", { method: "PUT", body: JSON.stringify(body) });
      for (const k of Object.keys(body)) admin.conf[k].valori = saved[k];
      adminMsg("#a-save-msg", "Impostazioni salvate. Valgono per i prossimi titoli che richiedi.", false);
    } catch (err) {
      if (err.status === 401) { setAdminToken(null); return showLock(true); }
      adminMsg("#a-save-msg", err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  $("#a-pin-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await adminFetch("/api/admin/pin", {
        method: "PUT", body: JSON.stringify({ attuale: $("#a-pin-old").value.trim(), nuovo: $("#a-pin-new").value.trim() }),
      });
      e.currentTarget.reset();
      adminMsg("#a-pin-msg", "PIN cambiato.", false);
    } catch (err) {
      if (err.status === 401) { setAdminToken(null); return showLock(true); }
      adminMsg("#a-pin-msg", err.message, true);
    }
  });

  $("#a-logout").addEventListener("click", async () => {
    await adminFetch("/api/admin/esci", { method: "POST" }).catch(() => {});
    setAdminToken(null);
    showLock(true);
  });

  $("#admin-open").addEventListener("click", openAdmin);
  $("#admin").addEventListener("click", (e) => {
    if (e.target.matches("[data-close]") || e.target === e.currentTarget) e.currentTarget.close();
  });
}
