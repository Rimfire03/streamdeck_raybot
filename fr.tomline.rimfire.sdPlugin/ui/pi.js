// Property inspector commun : champs [data-s] = réglages de l'action, [data-g] = réglages globaux (jeton, URL, exe).
let sock, uuid, actionUUID;
const $ = (q) => document.querySelector(q);
const fields = () => [...document.querySelectorAll("[data-s],[data-g]")];
let settings = {}, global = {}, devInfo = null;
const toPlugin = (cmd) => sock.send(JSON.stringify({ event: "sendToPlugin", action: actionUUID, context: uuid, payload: { cmd } }));

function connectElgatoStreamDeckSocket(port, inUUID, registerEvent, info, actionInfo) {
  uuid = inUUID;
  const ai = JSON.parse(actionInfo);
  actionUUID = ai.action;
  try { devInfo = JSON.parse(info).devices.find((d) => d.id === ai.device); } catch { /* sans info */ }
  settings = ai.payload.settings || {};
  sock = new WebSocket("ws://127.0.0.1:" + port);
  sock.onopen = () => {
    sock.send(JSON.stringify({ event: registerEvent, uuid }));
    sock.send(JSON.stringify({ event: "getGlobalSettings", context: uuid }));
    fill();
    fillParts();
    if ($("#link")) toPlugin("status");
    if ($("#profiles")) toPlugin("profiles");
    if ($("#favorites")) toPlugin("favorites");
  };
  sock.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.event === "didReceiveGlobalSettings") { global = m.payload.settings || {}; fill(); }
    if (m.event === "sendToPropertyInspector" && "linked" in m.payload) showLink(m.payload);
    if (m.event === "sendToPropertyInspector" && m.payload.code) $("#linkstate").textContent = "Dans la page qui s'ouvre, vérifie le code " + m.payload.code + " puis clique « Autoriser »…";
    if (m.event === "sendToPropertyInspector" && m.payload.favorites) fillFavorites(m.payload.favorites);
    if (m.event === "sendToPropertyInspector" && m.payload.profiles) fillProfiles(m.payload.profiles);
    if (m.event === "sendToPropertyInspector" && m.payload.modules) showModules(m.payload.modules);
    if (m.event === "sendToPropertyInspector" && m.payload.error) alert(m.payload.error);
  };
  fields().forEach((f) => f.addEventListener("input", save));
  if ($("#link")) { $("#link").onclick = () => toPlugin("link"); $("#unlink").onclick = () => toPlugin("unlink"); }
  const btn = $("#list");
  if (btn) btn.onclick = () => toPlugin("list");
}

function fill() {
  fields().forEach((f) => { const v = (f.dataset.g ? global : settings)[f.dataset.g || f.dataset.s]; if (v !== undefined) f.value = v; });
}

function save() {
  fields().forEach((f) => (f.dataset.g ? global : settings)[f.dataset.g || f.dataset.s] = f.value);
  sock.send(JSON.stringify({ event: "setSettings", context: uuid, payload: settings }));
  sock.send(JSON.stringify({ event: "setGlobalSettings", context: uuid, payload: global }));
}

function showModules(list) {
  const box = $("#modules");
  box.innerHTML = "";
  const chosen = new Set(($("[data-s=ids]").value || "").split(";").map((x) => x.trim()).filter(Boolean));
  list.forEach((m) => {
    const l = document.createElement("label");
    l.className = "sdpi-item";
    l.innerHTML = `<input type="checkbox" value="${m.id}" ${chosen.has(m.id) ? "checked" : ""}> ${(m.group ? m.group + " › " : "") + m.label}`;
    l.querySelector("input").onchange = () => {
      $("[data-s=ids]").value = [...box.querySelectorAll("input:checked")].map((i) => i.value).join("; ");
      save();
    };
    box.appendChild(l);
  });
}

function showLink(s) {
  $("#linkstate").textContent = s.linked ? "Lié" + (s.channel ? " : " + s.channel : "") : s.rejected ? "Liaison refusée par le site : relie ton compte Raybot." : s.previous ? "Non lié : le site est passé de Team Rimfire à Raybot, relie ton compte Raybot (tes réglages sont conservés)." : "Non lié";
  $("#link").style.display = s.linked ? "none" : ""; $("#unlink").style.display = s.linked ? "" : "none";
}

// menu déroulant des profils Stream Launcher ; garde le profil enregistré même s'il n'existe plus
function fillProfiles(list) {
  const sel = $("#profiles"), cur = settings.profile || "";
  const names = cur && !list.includes(cur) ? [...list, cur] : list;
  sel.innerHTML = '<option value="">— choisir —</option>' + names.map((n) => '<option>' + n.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])) + "</option>").join("");
  sel.value = cur;
  sel.onchange = () => { settings.profile = sel.value; save(); };
}

// nombre de molettes selon le modèle : 4 (Stream Deck +), 6 (Stream Deck + XL), 2 (Studio)
function dialMax() {
  const d = devInfo;
  if (!d) return 4;
  if (d.type === 12 || (d.size && d.size.columns === 9 && d.size.rows === 4)) return 6;
  if (d.type === 10) return 2;
  return 4;
}
function fillParts() {
  const sel = $("#parts");
  if (!sel) return;
  const max = dialMax();
  sel.innerHTML = '<option value="">Auto (nombre d\'actions placées)</option>' + Array.from({ length: max }, (_, i) => `<option value="${i + 1}">${i + 1} partie${i ? "s" : ""}${i + 1 === max ? " (toute la bande)" : ""}</option>`).join("");
  sel.value = String(settings.parts || "");
}

// menu des favoris Stream Launcher : « titre — jeu » ; la valeur est l'indice dans la liste
function fillFavorites(list) {
  const sel = $("#favorites"), cur = settings.favTitle || "";
  const key = (f) => f.title + "\u0000" + f.game;
  const known = list.some((f) => f.title === cur && f.game === (settings.favGame || ""));
  const all = cur && !known ? [...list, { title: cur, game: settings.favGame || "" }] : list;
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  sel.innerHTML = '<option value="">— choisir —</option>' + all.map((f, i) => '<option value="' + i + '">' + esc(f.title + (f.game ? " — " + f.game : "") + (f.tags && f.tags.length ? "  [" + f.tags.join(", ") + "]" : "")) + "</option>").join("");
  const at = all.findIndex((f) => f.title === cur && f.game === (settings.favGame || ""));
  sel.value = at >= 0 ? String(at) : "";
  sel.onchange = () => { const f = all[Number(sel.value)]; settings.favTitle = f ? f.title : ""; settings.favGame = f ? f.game : ""; save(); };
}
