// Plugin Stream Deck "Raybot" : zéro dépendance (Node 24 : WebSocket et fetch natifs).
const { spawn } = require("node:child_process");
const { existsSync } = require("node:fs");

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, s) => (i % 2 === 0 ? [...a, [v.replace(/^-+/, ""), s[i + 1]]] : a), []));
const ws = new WebSocket(`ws://127.0.0.1:${args.port}`);
const send = (o) => ws.send(JSON.stringify(o));

const DEFAULT_EXE = "C:\\Program Files (x86)\\Stream Launcher\\StreamLauncher.exe";
const LAUNCHER = "fr.tomline.rimfire.launcher";
const FAVORITE = "fr.tomline.rimfire.favorite";
const GIVEAWAY = "fr.tomline.rimfire.giveaway";
const QUEUE = "fr.tomline.rimfire.queue";
const QUEUE_ID = "queue"; // module « liste d'attente » du panneau
const MODULES = "fr.tomline.rimfire.modules";
const WHEEL = "fr.tomline.rimfire.wheel";
const EVENT = "fr.tomline.rimfire.lastevent";
const CLIP = "fr.tomline.rimfire.clip";
const SHOUTOUT = "fr.tomline.rimfire.shoutout";
const TIMER = "fr.tomline.rimfire.timer";
const SUBATHON = "fr.tomline.rimfire.subathon";
const TOOL = { [CLIP]: "clip", [SHOUTOUT]: "shoutout", [TIMER]: "timer", [SUBATHON]: "subathon" };
let global = {}; // { url, token, exe }
const ctxs = new Map(); // context -> { action, settings }

const base = () => (global.url || "https://raybot.fr").replace(/\/+$/, "");
const ids = (s) => String(s || "").split(";").map((x) => x.trim()).filter(Boolean);

const toPI = (action, context, payload) => send({ event: "sendToPropertyInspector", action, context, payload });
// Passage du site Team Rimfire à Raybot : le jeton de l'ancien site ne vaut rien sur le nouveau, il faut relier le compte une fois.
// Tout le reste est gardé (chemin de Stream Launcher, réglages de chaque touche : profils, modules, favoris, giveaway, affichage des molettes).
function migrateGlobal() {
  if (global.site === "raybot") return false;
  const old = global;
  saveGlobal({ exe: old.exe, site: "raybot", previous: old.token ? old.channel || "ancien compte" : "" });
  return true;
}
// adresses collées depuis l'ancien site (roue, alertes) : vidées, elles se remplissent seules une fois le compte Raybot lié
function migrateSettings(ctx, action, settings) {
  const stale = (v) => /rimfire\.fr/i.test(String(v || ""));
  const next = { ...settings };
  let changed = false;
  for (const k of ["wheel", "alerts"]) if (stale(next[k])) { delete next[k]; changed = true; }
  if (changed) send({ event: "setSettings", context: ctx, payload: next });
  return next;
}
function saveGlobal(g) { global = g; send({ event: "setGlobalSettings", context: args.pluginUUID, payload: g }); setImmediate(resync); } // Stream Deck ne renvoie pas au plugin ce qu'il enregistre

// ---- Liaison absente ou refusée : tous les outils qui parlent au site affichent « Lier », un appui lance la liaison.
let rejected = ""; // dernier jeton que le site ne connaît pas
const linked = () => !!global.token && global.token !== rejected;
function needsLink(c) {
  if (!c || linked()) return false;
  if (c.action === MODULES || c.action === QUEUE || c.action === GIVEAWAY || TOOL[c.action]) return true;
  if (c.action === WHEEL) return !String(c.settings.wheel || "").trim(); // une adresse collée marche sans compte
  if (c.action === EVENT) return !!global.token || !String(c.settings.alerts || "").trim();
  return false;
}
// ---- Outils en direct : clip, shoutout, timer, subathon (route /tools). Timer et subathon affichent le temps restant sur la touche.
let timers = null; // { at, timer: {started, running, remaining}, subathon: {…} }
const clock = (sec) => { const s = Math.max(0, Math.ceil(sec)), h = Math.floor(s / 3600), p = (n) => String(n).padStart(2, "0"); return (h ? h + ":" : "") + p(Math.floor(s / 60) % 60) + ":" + p(s % 60); };
const counting = () => linked() && [...ctxs.values()].some((c) => c.action === TIMER || c.action === SUBATHON);
async function loadTimers() {
  if (!counting()) return;
  try { timers = { at: Date.now(), ...(await site("/tools")) }; drawTimers(); } catch { /* hors ligne : on garde le décompte local */ }
}
function drawTimers() {
  if (!timers || !linked()) return;
  ctxs.forEach((c, id) => {
    const v = c.action === TIMER ? timers.timer : c.action === SUBATHON ? timers.subathon : null;
    if (!v) return;
    const title = v.started ? clock(v.remaining - (v.running ? (Date.now() - timers.at) / 1000 : 0)) : "";
    if (title === (c.shown || "")) return;
    c.shown = title;
    send({ event: "setTitle", context: id, payload: title ? { title } : {} });
  });
}
setInterval(drawTimers, 1000);
setInterval(loadTimers, 5000);

async function tool(action, s, ctx) {
  const name = TOOL[action];
  const body = { tool: name };
  if (name === "shoutout") body.login = String(s.login || "").trim();
  if (name === "timer" || name === "subathon") {
    body.action = s.mode || "toggle";
    if (body.action === "toggle") { const now = await site("/tools"); body.action = now[name].running ? "pause" : "start"; }
    if (body.action === "add") body.seconds = Math.round((Number(s.minutes) || 5) * 60);
  }
  const r = await site("/tools", body);
  if (r.timer) { timers = { at: Date.now(), ...r }; drawTimers(); }
}

function markLink() {
  ctxs.forEach((c, id) => {
    if (c.action === EVENT) return paint(id, tokenOf(c.settings));
    const lier = needsLink(c);
    if (!lier && !c.lier) return;
    c.lier = lier;
    c.shown = "";
    send({ event: "setTitle", context: id, payload: lier ? { title: "Lier" } : {} }); // sans titre : celui de la touche revient
  });
}
let synced = ""; // compte et site des flux en cours
function resync() {
  timers = null;
  const now = `${global.token || ""}|${global.url || ""}`;
  if (now !== synced) { synced = now; ov = null; rejected = ""; feeds.forEach((f) => clearInterval(f.timer)); feeds.clear(); view.clear(); }
  markLink();
  ctxs.forEach((_, c) => { refresh(c); startFeed(c); });
  loadTimers();
}

// Liaison au compte du site (flux « code appareil », comme Stream Launcher) : le navigateur s'ouvre sur le site, on clique « Autoriser », le jeton revient seul.
let linking = false;
async function link(action, ctx) {
  if (linking) return;
  linking = true;
  try {
    const post = async (path, body) => {
      const r = await fetch(base() + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      return j;
    };
    const st = await post("/api/remote/link/start", {});
    const given = new URL(st.url, base());
    if (!given.pathname.startsWith("/lier-stream-launcher")) throw new Error("adresse de liaison invalide");
    send({ event: "openUrl", payload: { url: base() + given.pathname + given.search } }); // seul le chemin est repris : l'hôte est celui que l'on connaît
    toPI(action, ctx, { code: st.userCode });
    const end = Date.now() + (st.expiresIn || 600) * 1000;
    while (Date.now() < end) {
      await new Promise((r) => setTimeout(r, Math.max(1, st.interval || 3) * 1000));
      const p = await post("/api/remote/link/poll", { deviceCode: st.deviceCode });
      if (p.status === "linked") { saveGlobal({ ...global, token: p.token, channel: p.channel || "" }); toPI(action, ctx, { linked: true, channel: p.channel || "" }); return; }
      if (p.status === "denied") throw new Error("liaison refusée sur le site");
      if (p.status === "expired") break;
    }
    throw new Error("code expiré, recommence");
  } catch (e) { toPI(action, ctx, { error: e.message }); }
  finally { linking = false; }
}

async function site(path, body) {
  if (!global.token) throw new Error("jeton manquant");
  const r = await fetch(`${base()}/api/remote/${encodeURIComponent(global.token)}${path}`, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 404 && String(j.error || "").startsWith("Télécommande")) {
    if (rejected !== global.token) { rejected = global.token; markLink(); }
    throw new Error("liaison refusée : relie le compte");
  }
  if (r.ok && rejected === global.token) { rejected = ""; markLink(); }
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

// "wheel" : adresse de lancement copiée depuis l'onglet Roue du panneau, ou seulement son jeton secret
// adresses des overlays lues sur le site avec le jeton lié (mises en cache) : rien à coller
let ov = null;
async function overlays() {
  if (!global.token) return {};
  if (ov && ov.for === global.token) return ov.data;
  const token = global.token;
  const data = await site("/overlays").catch(() => null); // un échec n'est pas mis en cache
  if (data) ov = { for: token, data };
  return data || {};
}

async function wheel(s, ctx) {
  const v = String(s.wheel || "").trim() || (await overlays()).wheel || "";
  if (!v) throw new Error("adresse de la roue manquante");
  const u = /^https?:\/\//i.test(v) ? new URL(v) : new URL(`${base()}/api/overlay/wheel/${encodeURIComponent(v)}/spin`);
  u.searchParams.set("format", "json");
  const r = await fetch(u, { method: "POST", signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.error || `HTTP ${r.status}`);
  send({ event: "setTitle", context: ctx, payload: { title: String(j.result || "").slice(0, 12) } });
  setTimeout(() => send({ event: "setTitle", context: ctx, payload: { title: "" } }), 8000);
}

// profils lus dans profiles.json, à côté de StreamLauncher.exe
function profiles() {
  const file = require("node:path").join(require("node:path").dirname(global.exe || DEFAULT_EXE), "profiles.json");
  if (!existsSync(file)) throw new Error("profiles.json introuvable (chemin de StreamLauncher.exe ?)");
  const j = JSON.parse(require("node:fs").readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  return (j.Profiles || []).map((p) => p.Name).filter(Boolean);
}

// favoris lus dans streaming.json (%LOCALAPPDATA%\\StreamLauncher) ; appliqués par StreamLauncher.exe --favorite
function favorites() {
  const file = require("node:path").join(process.env.LOCALAPPDATA || "", "StreamLauncher", "streaming.json");
  if (!existsSync(file)) throw new Error("streaming.json introuvable (aucun favori enregistré dans Stream Launcher)");
  const j = JSON.parse(require("node:fs").readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  return (j.Favorites || []).filter((f) => f.Title).map((f) => ({ title: f.Title, game: f.GameName || "", tags: f.Tags || [] }));
}

function favorite(s) {
  const exe = global.exe || DEFAULT_EXE;
  if (!existsSync(exe)) throw new Error("StreamLauncher.exe introuvable");
  if (!s.favTitle) throw new Error("favori non choisi");
  const a = ["--favorite", s.favTitle];
  if (s.favGame) a.push("--game", s.favGame);
  spawn(exe, a, { detached: true, stdio: "ignore", windowsHide: true }).unref();
}

// giveaway : le tirage passe par la télécommande du site (compte lié) ; le gagnant s'affiche sur la touche
async function giveaway(s, ctx) {
  const mode = ["start", "suspend", "resume", "reset", "close", "draw"].includes(s.mode) ? s.mode : "draw";
  const r = await site("/giveaway", { action: mode });
  if (mode === "draw") {
    const w = r.winner ? r.winner.displayName : "Personne";
    send({ event: "setTitle", context: ctx, payload: { title: w.length > 10 ? w.slice(0, 9) + "…" : w } });
    setTimeout(() => send({ event: "setTitle", context: ctx, payload: { title: "Tirage" } }), 15000);
  }
}

function launcher(s) {
  const exe = global.exe || DEFAULT_EXE;
  if (!existsSync(exe)) throw new Error("StreamLauncher.exe introuvable");
  if (!s.profile) throw new Error("profil non choisi");
  const flag = { start: "--start", stop: "--stop" }[s.mode] || "--profile";
  spawn(exe, [flag, s.profile], { detached: true, stdio: "ignore", windowsHide: true }).unref();
}

async function modules(s, ctx) {
  const want = ids(s.ids);
  if (!want.length) throw new Error("aucun module choisi");
  let enabled = s.mode === "off" ? false : true;
  if (s.mode === "toggle" || !s.mode) {
    const cur = (await site("/modules")).modules.filter((m) => want.includes(m.id));
    enabled = !cur.every((m) => m.enabled);
  }
  const r = await site("/modules", { enabled, ids: want });
  const bad = r.modules.filter((m) => want.includes(m.id) && m.enabled !== enabled);
  if (bad.length) throw new Error("non confirmé : " + bad.map((m) => m.label).join(", "));
  send({ event: "setState", context: ctx, payload: { state: enabled ? 1 : 0 } });
}

async function refresh(ctx) {
  const c = ctxs.get(ctx);
  if (c && global.token && (c.action === WHEEL || c.action === GIVEAWAY)) return void overlays(); // vérifie que le jeton est accepté
  if (!c || (c.action !== MODULES && c.action !== QUEUE) || !global.token) return;
  try {
    const want = c.action === QUEUE ? [QUEUE_ID] : ids(c.settings.ids);
    const cur = (await site("/modules")).modules.filter((m) => want.includes(m.id));
    send({ event: "setState", context: ctx, payload: { state: cur.length && cur.every((m) => m.enabled) ? 1 : 0 } });
  } catch { /* hors ligne : état inchangé */ }
}

ws.onopen = () => {
  send({ event: args.registerEvent, uuid: args.pluginUUID });
  send({ event: "getGlobalSettings", context: args.pluginUUID });
};

ws.onmessage = async ({ data }) => {
  const m = JSON.parse(data);
  const ctx = m.context;
  switch (m.event) {
    case "didReceiveGlobalSettings":
      global = m.payload.settings || {};
      if (migrateGlobal()) break; // saveGlobal renvoie les réglages migrés
      autoAlerts = "";
      resync();
      break;
    case "willAppear":
      ctxs.set(ctx, { action: m.action, settings: migrateSettings(ctx, m.action, m.payload.settings || {}) });
      markLink();
      refresh(ctx);
      if (m.action === TIMER || m.action === SUBATHON) loadTimers();
      break;
    case "willDisappear":
      ctxs.delete(ctx);
      break;
    case "didReceiveSettings":
      ctxs.set(ctx, { ...ctxs.get(ctx), action: m.action, settings: m.payload.settings || {} });
      refresh(ctx);
      break;
    case "sendToPlugin":
      if (m.payload.cmd === "favorites") { try { toPI(m.action, ctx, { favorites: favorites() }); } catch (e) { toPI(m.action, ctx, { error: e.message }); } break; }
      if (m.payload.cmd === "profiles") { try { toPI(m.action, ctx, { profiles: profiles() }); } catch (e) { toPI(m.action, ctx, { error: e.message }); } break; }
      if (m.payload.cmd === "link") { link(m.action, ctx); break; }
      if (m.payload.cmd === "unlink") { saveGlobal({ ...global, token: "", channel: "" }); toPI(m.action, ctx, { linked: false }); break; }
      if (m.payload.cmd === "status") { toPI(m.action, ctx, { linked: linked(), channel: global.channel || "", previous: global.previous || "", rejected: !!global.token && !linked() }); break; }
      if (m.payload.cmd === "list") site("/modules").then((r) => send({ event: "sendToPropertyInspector", action: m.action, context: ctx, payload: { modules: r.modules } })).catch((e) => send({ event: "sendToPropertyInspector", action: m.action, context: ctx, payload: { error: e.message } }));
      break;
    case "keyDown": {
      const s = (ctxs.get(ctx) || {}).settings || m.payload.settings || {};
      if (needsLink(ctxs.get(ctx))) { link(m.action, ctx); break; }
      try {
        if (m.action === LAUNCHER) launcher(s);
        else if (m.action === FAVORITE) favorite(s);
        else if (m.action === MODULES) await modules(s, ctx);
        else if (m.action === QUEUE) await modules({ ids: QUEUE_ID, mode: s.mode }, ctx);
        else if (m.action === WHEEL) await wheel(s, ctx);
        else if (m.action === GIVEAWAY) await giveaway(s, ctx);
        else if (TOOL[m.action]) await tool(m.action, s, ctx);
        send({ event: "showOk", context: ctx });
      } catch (e) {
        send({ event: "logMessage", payload: { message: `${m.action}: ${e.message}` } });
        send({ event: "showAlert", context: ctx });
      }
      break;
    }
  }
};

// ---- Dernier événement (écran tactile) : interroge l'overlay d'alertes du site (/api/overlay/alerts/<jeton>?since=N).
const LABEL = { follow: ["Follow", "#3498db"], sub: ["Sub", "#9146ff"], resub: ["Re-sub", "#9146ff"], giftsub: ["Sub offert", "#e91e63"], massgift: ["Subs offerts", "#e91e63"], raid: ["Raid", "#e67e22"], bits: ["Bits", "#f1c40f"], kicks: ["Kicks", "#53fc18"], powerup: ["Power-Up", "#1abc9c"], watchstreak: ["Série", "#16a085"], donation: ["Don", "#2ecc71"], custom: ["Alerte", "#95a5a6"] };
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));
const log = (message) => send({ event: "logMessage", payload: { message } });
const feeds = new Map(); // jeton -> { seq, history: [], timer }
const view = new Map(); // jeton -> index dans l'historique (0 = dernier)

// Image large de 800x100 (4 molettes) : chaque touche n'affiche que sa tranche (colonne 0 à 3) via le viewBox.
let logo = "";
try { logo = "data:image/png;base64," + require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "imgs", "points-r.png")).toString("base64"); } catch { /* sans logo */ }

// ---- Modèles : nombre de molettes (4 : Stream Deck +, 6 : Stream Deck + XL, 2 : Studio). Valeurs du SDK ; défaut 4.
const devs = new Map(); // id -> { type, size }
try { for (const d of JSON.parse(args.info).devices || []) devs.set(d.id, d); } catch { /* sans info */ }
function dialCount(id) {
  const d = devs.get(id);
  if (!d) return 4;
  if (d.type === 12 || (d.size && d.size.columns === 9 && d.size.rows === 4)) return 6;
  if (d.type === 10) return 2;
  return 4;
}

// ---- Rendu : chaque molette reçoit sa propre image de 200x100 ; aucun texte ne chevauche deux molettes.
const UNIT = { raid: "viewers", resub: "mois", bits: "bits", kicks: "Kicks", massgift: "subs", powerup: "bits", watchstreak: "streams" };
const PLAN = { 1: ["solo"], 2: ["badge", "who"], 3: ["badge", "user", "msg"], 4: ["badge", "user", "amount", "msg"], 5: ["badge", "user", "amount", "msg", "msg"], 6: ["badge", "user", "amount", "msg", "msg", "msg"] };
const fit = (t, w, base, min) => Math.max(min, Math.min(base, Math.floor(w / (0.56 * Math.max(String(t).length, 1)))));
const clip = (t, size, w = 188) => { const m = Math.floor(w / (0.56 * size)); t = String(t); return t.length > m ? t.slice(0, m - 1) + "…" : t; };
function wrap(text, max) {
  const lines = []; let cur = "";
  for (let w of String(text).split(/\s+/).filter(Boolean)) {
    while (w.length > max) { if (cur) { lines.push(cur); cur = ""; } lines.push(w.slice(0, max)); w = w.slice(max); }
    if ((cur + " " + w).trim().length > max) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}
const T = (x, y, size, str, fill = "#fff", weight = 700, anchor = "middle") => `<text x="${x}" y="${y}" font-family="Segoe UI" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(str)}</text>`;
const svg = (inner, bg = "#111", stripe = "") => "data:image/svg+xml;charset=utf8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100" fill="${bg}"/>${stripe ? `<rect width="200" height="5" fill="${stripe}"/>` : ""}${inner}</svg>`);
const img = (x, y, w) => (logo ? `<image xlink:href="${logo}" x="${x}" y="${y}" width="${w}" height="${w}"/>` : "");

// images d'emotes : téléchargées une fois, gardées en data URL (Stream Deck n'affiche pas les adresses distantes dans une image SVG)
const emoteImgs = new Map(); // url -> data URL, ou "" si indisponible
async function loadEmotes(events) {
  const urls = [...new Set((events || []).flatMap((e) => (e.parts || []).filter((p) => p.emote).map((p) => p.emote)))].filter((u) => !emoteImgs.has(u) && /^https:\/\//.test(u)).slice(0, 24);
  await Promise.all(urls.map(async (u) => {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
      const buf = Buffer.from(await r.arrayBuffer());
      emoteImgs.set(u, r.ok && buf.length < 400000 ? `data:${(r.headers.get("content-type") || "image/png").split(";")[0]};base64,${buf.toString("base64")}` : "");
    } catch { emoteImgs.set(u, ""); }
  }));
}

// texte et emotes sur des lignes de 186 px : un mot ou une emote ne coupe jamais une ligne (une emote vaut 22 px)
function flow(parts, size = 17, width = 186) {
  const lines = [[]]; let x = 0;
  const put = (item, w) => { if (x > 0 && x + w > width) { lines.push([]); x = 0; } lines[lines.length - 1].push({ ...item, x }); x += w + size * 0.3; };
  for (const p of parts) {
    if (p.emote) put({ emote: p.emote, name: p.name }, emoteImgs.get(p.emote) ? 22 : size * 0.56 * p.name.length);
    else for (const w of String(p.text).split(/\s+/).filter(Boolean)) put({ word: w }, size * 0.56 * w.length);
  }
  return lines.filter((l) => l.length);
}

function card(ev, idx, n, pos, total, chosen) {
  if (typeof ev === "string" || !ev) {
    // état d'attente : le logo sur la première partie, le texte sur la deuxième (ou sur la seule partie s'il n'y en a qu'une)
    const lines = wrap(typeof ev === "string" ? ev : "Aucun événement", n > 1 ? 14 : 16).slice(0, 4);
    const text = lines.map((l, i) => T(100, 62 + i * 20 - (lines.length - 1) * 10, 18, l, "#bbb", 600)).join("");
    if (n === 1) return svg(img(78, 4, 40) + text.replace(/y="(\d+)"/g, (_, y) => `y="${Number(y) + 16}"`));
    return idx === 0 ? svg(img(52, 22, 96)) : idx === 1 ? svg(text) : svg("");
  }
  const [name, color] = LABEL[ev.type] || [ev.type, "#888"];
  const v = ev.vars || {};
  const amount = v.amount && v.amount !== "0" ? String(v.amount) : "";
  const user = String(v.user || "");
  const msg = String(v.message || "");
  // contenu choisi pour chaque partie (réglage de la molette), sinon la répartition automatique
  const roles = PLAN[Math.min(n, 6)].map((r, i) => chosen?.[i] || r);
  const role = roles[idx];
  if (!role) return svg("");
  const hasAmountRole = roles.includes("amount") || role === "solo";
  const stripe = color;
  switch (role) {
    case "solo":
      return svg(`<rect width="200" height="30" fill="${color}"/>${img(4, 3, 24)}${T(32, 21, 17, clip(name + (amount ? " · " + amount : ""), 17, 160), "#fff", 700, "start")}${T(100, 64, fit(user, 188, 30, 14), clip(user, fit(user, 188, 30, 14)))}${msg ? T(100, 90, 13, clip(msg, 13), "#bbb", 400) : ""}`);
    case "badge":
      return svg(`${img(72, 6, 56)}${T(100, hasAmountRole ? 90 : 80, fit(name, 188, 26, 14), name)}${!hasAmountRole && amount ? T(100, 96, 18, amount + (UNIT[ev.type] ? " " + UNIT[ev.type] : ""), "#fff", 600) : ""}`, color);
    case "user": {
      const sz = fit(user, 188, 40, 16);
      return svg(T(100, 58, sz, clip(user, sz)) + (total > 1 ? T(100, 92, 12, `${pos + 1}/${total}`, "#777", 400) : ""), "#111", stripe);
    }
    case "amount": {
      if (amount) return svg(T(100, 60, fit(amount, 188, 56, 24), amount) + T(100, 88, 18, UNIT[ev.type] || name, "#bbb", 400), "#111", stripe);
      if (v.tier) return svg(T(100, 62, 34, v.tier === "Prime" ? "Prime" : "Tier " + v.tier) + T(100, 88, 16, name, "#bbb", 400), "#111", stripe);
      return svg(T(100, 62, 34, `${pos + 1}/${total}`) + T(100, 88, 14, "historique", "#bbb", 400), "#111", stripe);
    }
    case "who": {
      const sz = fit(user, 188, 32, 15);
      const lines = wrap(msg, 22).slice(0, 3);
      return svg(T(100, 42, sz, clip(user, sz)) + lines.map((l, i) => T(100, 64 + i * 18, 15, l, "#bbb", 400)).join(""), "#111", stripe);
    }
    case "msg": {
      const k = roles.slice(0, idx).filter((r) => r === "msg").length;
      const count = roles.filter((r) => r === "msg").length;
      if (ev.parts && ev.parts.length) {
        const L = flow(ev.parts);
        const mine = L.slice(k * 4, k * 4 + 4);
        return svg(mine.map((line, i) => line.map((it) => it.emote && emoteImgs.get(it.emote) ? `<image xlink:href="${emoteImgs.get(it.emote)}" x="${6 + it.x}" y="${6 + i * 24}" width="22" height="22"/>` : T(6 + it.x, 22 + i * 24, 17, it.word ?? it.name, "#ddd", 400, "start")).join("")).join(""), "#111", stripe);
      }
      const lines = wrap(msg, 19);
      let part = lines.slice(k * 4, k * 4 + 4);
      if (k === count - 1 && lines.length > count * 4 && part.length) part[part.length - 1] = part[part.length - 1].slice(0, 17) + "…";
      if (!msg && k === 0) part = ["(pas de message)"];
      return svg(part.map((l, i) => T(100, 26 + i * 21, 17, l, "#ddd", 400)).join(""), "#111", stripe);
    }
  }
  return svg("");
}

// la touche appartient à un groupe : mêmes appareil et jeton ; son rang (par colonne) donne le morceau à afficher
function group(ctx, tok) {
  const me = ctxs.get(ctx) || {};
  return [...ctxs.entries()].filter(([, c]) => c.action === EVENT && c.device === me.device && tokenOf(c.settings) === tok).sort((x, y) => (x[1].col || 0) - (y[1].col || 0)).map(([id]) => id);
}

function paint(ctx, tok) {
  const f = feeds.get(tok);
  const me = ctxs.get(ctx) || {};
  const g = group(ctx, tok);
  const max = dialCount(me.device);
  const n = Math.min(Math.max(Number(me.settings?.parts) || g.length, 1), max);
  const pos = Math.min(view.get(tok) || 0, Math.max((f?.history.length || 1) - 1, 0));
  const chosen = g.map((id) => ctxs.get(id)?.settings?.content);
  const c = card(needsLink(me) ? "Appuyer pour lier le compte" : f?.history[pos] ?? (f?.error || null), Math.max(g.indexOf(ctx), 0), n, pos, f?.history.length || 0, chosen);
  send({ event: "setFeedback", context: ctx, payload: { canvas: c } });
}
const paintAll = (tok) => ctxs.forEach((c, id) => { if (c.action === EVENT && tokenOf(c.settings) === tok) paint(id, tok); });

function tokenOf(s) {
  if (global.token) return "site"; // compte lié : on suit les événements enregistrés par le site (tous les types, quelle que soit la config des alertes)
  const v = String(s.alerts || "").trim();
  const m = v.match(/\/alerts\/([^/?#]+)/);
  return m ? m[1] : v;
}

// compte lié : relève /events toutes les 5 s ; les nouveaux événements (id inconnu) passent devant et l'affichage revient sur le dernier
async function pollSite(tok, f) {
  try {
    const r = await site("/events?limit=10");
    const list = r.events || [];
    await loadEmotes(list);
    const known = new Set(f.history.map((e) => e.id));
    const fresh = f.seeded && list.some((e) => !known.has(e.id));
    f.history = list;
    f.seeded = true;
    f.error = "";
    if (fresh || !f.painted) { f.painted = true; if (fresh) view.set(tok, 0); paintAll(tok); }
  } catch (e) { if (f.error !== e.message) log("événements : " + e.message); f.error = e.message; paintAll(tok); }
}

async function poll(tok) {
  const f = feeds.get(tok);
  if (!f) return;
  if (global.token) return pollSite(tok, f);
  if (tok === "site") return; // compte délié
  // rien à afficher : on redemande l'historique au site toutes les 30 s (compte lié)
  if (!f.history.length && global.token && Date.now() - (f.lastSeed || 0) > 30000) { f.lastSeed = Date.now(); f.seeded = false; await seed(tok); if (f.history.length) paintAll(tok); }
  try {
    const r = await fetch(`${base()}/api/overlay/alerts/${encodeURIComponent(tok)}${f.seq === null && f.seeded ? "" : "?since=" + (f.seq ?? 0)}`, { signal: AbortSignal.timeout(10000) });
    const j = await r.json();
    if (!r.ok) { f.error = j.error || `HTTP ${r.status}`; log("alertes : " + f.error); paintAll(tok); }
    if (r.ok) {
      f.error = "";
      const fresh = j.events || [];
      f.seq = j.seq;
      if (fresh.length) { f.history.unshift(...fresh.reverse()); f.history.length = Math.min(f.history.length, 10); }
      if (fresh.length) { view.set(tok, 0); paintAll(tok); }
    }
  } catch (e) { log("alertes : " + e.message); }
}

let autoAlerts = ""; // jeton des alertes issu du site quand le champ est vide
// historique réel depuis le site (compte lié) : l'affichage ne démarre jamais vide
async function seed(tok) {
  const f = feeds.get(tok);
  if (!f || f.seeded || !global.token) return;
  try {
    const r = await site("/events?limit=10");
    f.history = (r.events || []).slice(0, 10);
    await loadEmotes(f.history);
    f.seeded = true;
  } catch (e) { log("événements : " + e.message); }
}

async function startFeed(ctx) {
  const c = ctxs.get(ctx);
  if (!c || c.action !== EVENT) return;
  const tok = tokenOf(c.settings);
  if (!tok) { log("alertes : jeton introuvable (compte non lié, ou route /overlays pas encore déployée sur le site)"); feeds.set("", { seq: null, history: [], error: "Lier le compte ou coller l'adresse" }); return paint(ctx, ""); }
  if (!feeds.has(tok)) { const f = { seq: null, history: [] }; feeds.set(tok, f); await seed(tok); paintAll(tok); poll(tok); f.timer = setInterval(() => poll(tok), global.token ? 5000 : 2000); }
  paintAll(tok);
}

setInterval(() => { // arrête les flux sans touche
  const used = new Set([...ctxs.values()].filter((c) => c.action === EVENT).map((c) => tokenOf(c.settings)));
  for (const [t, f] of feeds) if (!used.has(t)) { clearInterval(f.timer); feeds.delete(t); }
}, 30000);

const prev = ws.onmessage;
ws.onmessage = (e) => {
  prev(e);
  const m = JSON.parse(e.data), ctx = m.context;
  if (m.event === "deviceDidConnect") devs.set(m.device, m.deviceInfo);
  if (m.action !== EVENT) return;
  if (m.event === "willAppear" && ctxs.get(ctx)) { Object.assign(ctxs.get(ctx), { col: m.payload.coordinates?.column ?? 0, device: m.device }); setTimeout(() => paintAll(tokenOf(ctxs.get(ctx)?.settings || {})), 300); }
  if (m.event === "willAppear" || m.event === "didReceiveSettings") startFeed(ctx);
  if (m.event === "willDisappear") setTimeout(() => feeds.forEach((_, t) => paintAll(t)), 300);
  const f = feeds.get(tokenOf((ctxs.get(ctx) || {}).settings || {}));
  const tk = tokenOf((ctxs.get(ctx) || {}).settings || {});
  if (m.event === "dialRotate" && f) { view.set(tk, Math.max(0, Math.min((view.get(tk) || 0) + Math.sign(m.payload.ticks), f.history.length - 1))); paintAll(tk); }
  if ((m.event === "dialDown" || m.event === "touchTap") && needsLink(ctxs.get(ctx))) return void link(m.action, ctx);
  if (m.event === "dialDown" && f) { view.set(tk, 0); paintAll(tk); }
};
