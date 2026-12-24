// RJ BRAVO, standalone static version. Muse design, white notepad, Nunito.
// Live sync over free public MQTT, localStorage is the offline fallback.
// Admin PIN is never stored in plaintext. Only its SHA-256 hash is kept.
var LS = {
  requests: "rjbravo_requests",
  shows: "rjbravo_shows",
  bookings: "rjbravo_bookings",
  settings: "rjbravo_settings",
  pinHash: "rjbravo_pin_hash",
  lock: "rjbravo_lock",
  fails: "rjbravo_fails"
};
var DEFAULT_PIN_HASH = "96e2f44b7333c103dfc670c1489128f559dbe55475970bbab0e49e21c2e39c7f";
var DEFAULT_SETTINGS = {
  eventName: "Aaj ki Party",
  eventDate: "",
  shareLink: "",
  social: {
    instagram: "https://www.instagram.com/dj_rj_bravo_2019",
    whatsapp: "",
    gmail: "",
    facebook: "https://www.facebook.com/share/1522sCMb5yN/",
    youtube: "https://youtube.com/@djrjofficiel3152?si=nJLiTVYt3tXNb4Rt"
  },
  waMsg: "Namaste, kal raat maza aaya? Ye rahi party ki videos. Instagram pe follow karo RJ Bravo.",
  waHotMsg: "Namaste, shaadi season aa raha hai, dates book ho rahi hain. Apni date lock karo, RJ Bravo."
};
var DEFAULT_SHOW = { id: "default-show-1", date: "2026-12-27", place: "Balesore", time: "04:12" };

// Live sync over free public MQTT, HiveMQ broker, no account and no key.
// Broker: wss://broker.hivemq.com:8884/mqtt
// Topic root: rjbravo-djbravo-sidhanta
// If the broker or CDN is unreachable, the site keeps working with localStorage only.
var MQTT_URL = "wss://broker.hivemq.com:8884/mqtt";
var MQTT_ROOT = "rjbravo-djbravo-sidhanta";
var mqttClient = null;
var mqttConnected = false;
var mqttSeen = {};
var mqttInitialTimer = null;

function setSyncStatus(online) {
  mqttConnected = !!online;
  ["syncStatusGuest", "syncStatusAdmin"].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.textContent = online ? "Live" : "Offline";
    el.className = "sync-pill " + (online ? "sync-live" : "sync-offline");
  });
}
function mqttPublish(topic, obj) {
  if (!mqttClient || !mqttConnected) return;
  try {
    mqttClient.publish(topic, obj === null ? "" : JSON.stringify(obj), { retain: true, qos: 1 });
  } catch (e) {}
}
function toMqttRequest(r) {
  return { id: r.id, name: r.name, number: r.phone, song: r.song, function: r.functionTiming, status: r.status, queueNumber: r.queueNo, createdAt: r.createdAt, event: getSettings().eventName };
}
function fromMqttRequest(m) {
  return { id: m.id, name: m.name, phone: m.number || m.phone || "", song: m.song || "", functionTiming: m.function || m.functionTiming || "", queueNo: m.queueNumber || m.queueNo || 0, status: m.status || "queued", createdAt: m.createdAt || new Date().toISOString() };
}
function toMqttBooking(b) {
  return { id: b.id, name: b.name, number: b.phone, date: b.date, city: b.city, message: b.message || "", createdAt: b.createdAt };
}
function fromMqttBooking(m) {
  return { id: m.id, name: m.name, phone: m.number || m.phone || "", date: m.date || "", city: m.city || "", message: m.message || "", createdAt: m.createdAt || new Date().toISOString() };
}
function publishRequest(r) { mqttPublish(MQTT_ROOT + "/requests/" + r.id, toMqttRequest(r)); }
function publishDeleteRequest(id) { mqttPublish(MQTT_ROOT + "/requests/" + id, null); }
function publishShow(sh) { mqttPublish(MQTT_ROOT + "/shows/" + sh.id, { id: sh.id, date: sh.date, place: sh.place, time: sh.time }); }
function publishDeleteShow(id) { mqttPublish(MQTT_ROOT + "/shows/" + id, null); }
function publishBooking(b) { mqttPublish(MQTT_ROOT + "/bookings/" + b.id, toMqttBooking(b)); }
function publishDeleteBooking(id) { mqttPublish(MQTT_ROOT + "/bookings/" + id, null); }
function publishSettings(settings) { mqttPublish(MQTT_ROOT + "/settings", settings || getSettings()); }
function rerenderFromSync() {
  renderSocial();
  renderShows();
  var adminView = document.getElementById("view-admin");
  if (adminView && !adminView.hidden) renderAdmin();
}
function upsertRequest(m) {
  var item = fromMqttRequest(m);
  if (!item.id) return false;
  var list = getRequests();
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === item.id) {
      if (JSON.stringify(list[i]) === JSON.stringify(item)) return false;
      list[i] = item; writeJSON(LS.requests, list); return true;
    }
  }
  list.push(item); writeJSON(LS.requests, list); return true;
}
function upsertShow(m) {
  if (!m.id) return false;
  var item = { id: m.id, date: m.date || "", place: m.place || "", time: m.time || "" };
  var list = getShows();
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === item.id) {
      if (JSON.stringify(list[i]) === JSON.stringify(item)) return false;
      list[i] = item; writeJSON(LS.shows, list); return true;
    }
  }
  list.push(item); writeJSON(LS.shows, list); return true;
}
function upsertBooking(m) {
  var item = fromMqttBooking(m);
  if (!item.id) return false;
  var list = getBookings();
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === item.id) {
      if (JSON.stringify(list[i]) === JSON.stringify(item)) return false;
      list[i] = item; writeJSON(LS.bookings, list); return true;
    }
  }
  list.push(item); writeJSON(LS.bookings, list); return true;
}
function applyRemoteSettings(m) {
  if (!m || typeof m !== "object") return false;
  var s = {
    eventName: m.eventName || DEFAULT_SETTINGS.eventName,
    eventDate: m.eventDate || "",
    shareLink: m.shareLink || "",
    social: {
      instagram: (m.social && m.social.instagram) || "",
      whatsapp: (m.social && m.social.whatsapp) || "",
      gmail: (m.social && m.social.gmail) || "",
      facebook: (m.social && m.social.facebook) || "",
      youtube: (m.social && m.social.youtube) || ""
    },
    waMsg: m.waMsg || DEFAULT_SETTINGS.waMsg,
    waHotMsg: m.waHotMsg || DEFAULT_SETTINGS.waHotMsg
  };
  var old = JSON.stringify(getSettings());
  if (old === JSON.stringify(s)) return false;
  writeJSON(LS.settings, s); return true;
}
function handleMqttMessage(topic, payload) {
  var text = payload ? payload.toString() : "";
  var changed = false;
  try {
    if (topic === MQTT_ROOT + "/settings") {
      mqttSeen["settings"] = true;
      if (!text) return;
      changed = applyRemoteSettings(JSON.parse(text));
    } else if (topic.indexOf(MQTT_ROOT + "/requests/") === 0) {
      var reqId = topic.slice((MQTT_ROOT + "/requests/").length);
      mqttSeen["requests:" + reqId] = true;
      if (!text) {
        var before = getRequests().length;
        writeJSON(LS.requests, getRequests().filter(function (r) { return r.id !== reqId; }));
        changed = getRequests().length !== before;
      } else { changed = upsertRequest(JSON.parse(text)); }
    } else if (topic.indexOf(MQTT_ROOT + "/shows/") === 0) {
      var showId = topic.slice((MQTT_ROOT + "/shows/").length);
      mqttSeen["shows:" + showId] = true;
      if (!text) {
        var b2 = getShows().length;
        writeJSON(LS.shows, getShows().filter(function (sh) { return sh.id !== showId; }));
        changed = getShows().length !== b2;
      } else { changed = upsertShow(JSON.parse(text)); }
    } else if (topic.indexOf(MQTT_ROOT + "/bookings/") === 0) {
      var bookId = topic.slice((MQTT_ROOT + "/bookings/").length);
      mqttSeen["bookings:" + bookId] = true;
      if (!text) {
        var b3 = getBookings().length;
        writeJSON(LS.bookings, getBookings().filter(function (b) { return b.id !== bookId; }));
        changed = getBookings().length !== b3;
      } else { changed = upsertBooking(JSON.parse(text)); }
    } else { return; }
  } catch (e) { return; }
  if (changed) rerenderFromSync();
}
function publishLocalMissing() {
  getRequests().forEach(function (r) { if (!mqttSeen["requests:" + r.id]) publishRequest(r); });
  getShows().forEach(function (sh) { if (!mqttSeen["shows:" + sh.id]) publishShow(sh); });
  getBookings().forEach(function (b) { if (!mqttSeen["bookings:" + b.id]) publishBooking(b); });
  if (!mqttSeen["settings"] && localStorage.getItem(LS.settings)) publishSettings();
}
function connectMqtt() {
  setSyncStatus(false);
  if (typeof mqtt === "undefined") return;
  try {
    mqttClient = mqtt.connect(MQTT_URL, {
      clientId: "rjbravo-" + Math.random().toString(36).slice(2, 8),
      clean: true, reconnectPeriod: 5000, connectTimeout: 10000
    });
  } catch (e) { setSyncStatus(false); return; }
  mqttClient.on("connect", function () {
    setSyncStatus(true);
    mqttSeen = {};
    try { mqttClient.subscribe(MQTT_ROOT + "/#", { qos: 1 }); } catch (e) {}
    if (mqttInitialTimer) clearTimeout(mqttInitialTimer);
    mqttInitialTimer = setTimeout(publishLocalMissing, 2000);
  });
  mqttClient.on("reconnect", function () { setSyncStatus(false); });
  mqttClient.on("offline", function () { setSyncStatus(false); });
  mqttClient.on("close", function () { setSyncStatus(false); });
  mqttClient.on("error", function () { setSyncStatus(false); });
  mqttClient.on("message", function (topic, payload) { handleMqttMessage(topic, payload); });
}

function readJSON(key, fallback) {
  try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
  catch (e) { return fallback; }
}
function writeJSON(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
function getPinHash() {
  try { localStorage.removeItem("rjbravo_pin"); } catch (e) {}
  return localStorage.getItem(LS.pinHash) || DEFAULT_PIN_HASH;
}
async function sha256Hex(text) {
  if (window.crypto && crypto.subtle) {
    var buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
  }
  var h = 0;
  for (var i = 0; i < text.length; i++) { h = (h * 31 + text.charCodeAt(i)) >>> 0; }
  return "fallback-" + h.toString(16);
}
function getSettings() {
  var s = readJSON(LS.settings, null);
  if (!s) {
    s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    writeJSON(LS.settings, s);
    return s;
  }
  return {
    eventName: s.eventName || DEFAULT_SETTINGS.eventName,
    eventDate: s.eventDate || "",
    shareLink: s.shareLink || "",
    social: {
      instagram: (s.social && s.social.instagram !== undefined) ? s.social.instagram : DEFAULT_SETTINGS.social.instagram,
      whatsapp: (s.social && s.social.whatsapp !== undefined) ? s.social.whatsapp : "",
      gmail: (s.social && s.social.gmail !== undefined) ? s.social.gmail : "",
      facebook: (s.social && s.social.facebook !== undefined) ? s.social.facebook : DEFAULT_SETTINGS.social.facebook,
      youtube: (s.social && s.social.youtube !== undefined) ? s.social.youtube : DEFAULT_SETTINGS.social.youtube
    },
    waMsg: s.waMsg || DEFAULT_SETTINGS.waMsg,
    waHotMsg: s.waHotMsg || DEFAULT_SETTINGS.waHotMsg
  };
}
function getRequests() { return readJSON(LS.requests, []); }
function getShows() {
  var list = readJSON(LS.shows, null);
  if (!list) { list = [JSON.parse(JSON.stringify(DEFAULT_SHOW))]; writeJSON(LS.shows, list); }
  return list;
}
function getBookings() { return readJSON(LS.bookings, []); }
function uid() { return "id" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function todayStr() {
  var d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function formatDateLong(iso) {
  if (!iso) return "";
  var d = new Date(iso + "T12:00:00");
  if (isNaN(d.getTime())) return iso;
  var days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return days[d.getDay()] + ", " + d.getDate() + " " + months[d.getMonth()] + " " + d.getFullYear();
}
function formatDate(iso) { return formatDateLong(iso); }
function formatTime(t) {
  if (!t) return "";
  var parts = t.split(":");
  var h = parseInt(parts[0], 10);
  var m = parts[1] || "00";
  var ap = h >= 12 ? "pm" : "am";
  var hh = h % 12 || 12;
  return hh + ":" + m + " " + ap;
}
function isPastShow(show) {
  if (!show.date) return false;
  return show.date < todayStr();
}

var selectedFunction = "";
var editingShowId = null;
var queueFilter = "all";
var showRefreshTimer = null;

function showView(name) {
  ["home", "next-show", "admin"].forEach(function (v) {
    var el = document.getElementById("view-" + v);
    if (el) el.hidden = (v !== name);
  });
  if (showRefreshTimer) { clearInterval(showRefreshTimer); showRefreshTimer = null; }
  if (name === "next-show") {
    renderShows();
    showRefreshTimer = setInterval(renderShows, 5000);
  }
  if (name === "admin") renderAdmin();
  if (name === "home") renderSocial();
  window.scrollTo(0, 0);
}
function go(name) {
  if (name === "home") location.hash = "#home";
  else if (name === "next-show") location.hash = "#next-show";
  else if (name === "admin") location.hash = "#admin";
  else showView(name);
}
function route() {
  var params = new URLSearchParams(location.search);
  if (params.get("page") === "next-show") { showView("next-show"); return; }
  var hash = location.hash || "#home";
  if (hash === "#next-show") showView("next-show");
  else if (hash === "#admin") {
    if (sessionStorage.getItem("rjbravo_admin") === "yes") showView("admin");
    else openLogin();
  } else showView("home");
}
function openLogin() {
  var m = document.getElementById("loginModal");
  if (m) { m.hidden = false; }
  var pin = document.getElementById("pinInput");
  if (pin) setTimeout(function () { pin.focus(); }, 50);
}
function closeLogin() {
  var m = document.getElementById("loginModal");
  if (m) m.hidden = true;
  var pin = document.getElementById("pinInput");
  if (pin) pin.value = "";
  var err = document.getElementById("loginError");
  if (err) err.hidden = true;
}

function normalizeWhatsapp(v) {
  if (!v) return "";
  var s = String(v).trim();
  if (!s) return "";
  if (s.indexOf("http://") === 0 || s.indexOf("https://") === 0) return s;
  if (s.indexOf("wa.me/") === 0 || s.indexOf("api.whatsapp.com/") === 0) return "https://" + s;
  var digits = s.replace(/[^0-9]/g, "");
  while (digits.length > 10 && digits.charAt(0) === "0") digits = digits.slice(1);
  if (!digits) return s;
  return "https://wa.me/" + digits;
}

var SOCIAL_ICONS = {
  instagram: '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="igGrad" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#feda75"/><stop offset="0.25" stop-color="#fa7e1e"/><stop offset="0.5" stop-color="#d62976"/><stop offset="0.75" stop-color="#962fbf"/><stop offset="1" stop-color="#4f5bd5"/></linearGradient></defs><rect x="2" y="2" width="20" height="20" rx="5.5" fill="url(#igGrad)"/><rect x="5.6" y="5.6" width="12.8" height="12.8" rx="3.8" fill="none" stroke="#ffffff" stroke-width="1.8"/><circle cx="12" cy="12" r="3.1" fill="none" stroke="#ffffff" stroke-width="1.8"/><circle cx="17" cy="7" r="1.2" fill="#ffffff"/></svg>',
  whatsapp: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#25d366"/><path fill="#ffffff" d="M12 5.5c-3.6 0-6.5 2.9-6.5 6.5 0 1.2.3 2.3.9 3.3L5.5 18.5l3.3-.9c.9.5 2 .8 3.2.8 3.6 0 6.5-2.9 6.5-6.5S15.6 5.5 12 5.5zm0 11.9c-1 0-2-.3-2.8-.8l-.2-.1-1.9.5.5-1.9-.1-.2c-.6-.9-.9-1.9-.9-3 0-3 2.4-5.4 5.4-5.4s5.4 2.4 5.4 5.4-2.4 5.5-5.4 5.5zm3-4.1c-.2-.1-.9-.4-1-.5-.1 0-.2-.1-.3.1-.1.1-.4.5-.5.6-.1.1-.2.1-.3 0-.2-.1-.7-.3-1.3-.8-.5-.4-.8-.9-.9-1.1-.1-.2 0-.3.1-.4l.2-.3c.1-.1.1-.2 0-.3-.1-.1-.3-.7-.4-1-.1-.3-.2-.2-.3-.2h-.3c-.1 0-.3 0-.4.2-.1.2-.5.5-.5 1.2s.5 1.4.6 1.5c.1.1 1 1.6 2.5 2.2.4.2.6.3.9.3.2.1.5.1.7 0 .2-.1.9-.4 1-.8.1-.4.1-.7.1-.8 0-.1-.1-.1-.3-.2z"/></svg>',
  gmail: '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><clipPath id="gmailClip"><rect x="2" y="5" width="20" height="14" rx="2"/></clipPath></defs><g clip-path="url(#gmailClip)"><rect x="2" y="5" width="20" height="14" fill="#ffffff"/><path fill="#fbbc04" d="M2 19 L12 13 L22 19 L22 19 L2 19 Z"/><path fill="#4285f4" d="M2 5 L12 13 L2 19 Z"/><path fill="#34a853" d="M22 5 L12 13 L22 19 Z"/><path fill="#ea4335" d="M2 5 L12 13 L22 5 L22 5 L2 5 Z"/><path fill="none" stroke="#dadce0" stroke-width="0.6" d="M3 5.5h18v13H3z"/></g></svg>',
  facebook: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#1877f2"/><path fill="#ffffff" d="M13.5 21v-6.2h2.1l0.3-2.4h-2.4V10.9c0-0.7 0.3-1.2 1.2-1.2h1.3V7.5c-0.3 0-1.1-0.1-2-0.1-2 0-3.3 1.2-3.3 3.4v1.6H8.6v2.4h2.1V21z"/></svg>',
  youtube: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="1.5" y="5" width="21" height="14" rx="4" fill="#ff0000"/><path fill="#ffffff" d="M10 9.2v5.6L15.5 12z"/></svg>'
};
function socialUrl(key, value) {
  if (!value) return "";
  if (key === "whatsapp") return normalizeWhatsapp(value);
  if (key === "gmail") {
    if (value.indexOf("@") !== -1 && value.indexOf("http") !== 0) return "mailto:" + value;
    return value;
  }
  if (value.indexOf("http") !== 0) return "https://" + value;
  return value;
}
function renderSocial() {
  var settings = getSettings();
  var row = document.getElementById("socialRow");
  if (!row) return;
  var order = ["instagram", "whatsapp", "gmail", "facebook", "youtube"];
  var names = { instagram: "Instagram", whatsapp: "WhatsApp", gmail: "Gmail", facebook: "Facebook", youtube: "YouTube" };
  var html = "";
  order.forEach(function (key) {
    var val = settings.social[key];
    if (!val) return;
    html += '<a class="social-item" href="' + esc(socialUrl(key, val)) + '" target="_blank" rel="noopener" aria-label="' + names[key] + '">' + SOCIAL_ICONS[key] + "<span>" + names[key] + "</span></a>";
  });
  row.innerHTML = html;
  var block = document.getElementById("socialBlock");
  if (block) block.hidden = !html;
}
function renderShows() {
  var shows = getShows().slice().sort(function (a, b) { return (a.date || "").localeCompare(b.date || ""); });
  var list = document.getElementById("showList");
  var empty = document.getElementById("noShows");
  if (!list) return;
  if (!shows.length) {
    list.innerHTML = "";
    if (empty) empty.hidden = false;
    return;
  }
  if (empty) empty.hidden = true;
  list.innerHTML = shows.map(function (s) {
    var past = isPastShow(s);
    var pill = past
      ? '<span class="show-done-pill">Ho gaya</span>'
      : '<span class="show-time-pill">' + esc(formatTime(s.time)) + "</span>";
    return '<div class="show-row"><div><div class="show-date">' + esc(formatDateLong(s.date)) + '</div><div class="show-place">' + esc(s.place) + "</div></div><div>" + pill + "</div></div>";
  }).join("");
}

function renderAdmin() {
  var reqs = getRequests();
  var queued = reqs.filter(function (r) { return r.status === "queued"; }).length;
  var played = reqs.filter(function (r) { return r.status === "played"; }).length;
  var hot = reqs.filter(function (r) { return r.functionTiming === "Is saal"; }).length;
  var setText = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
  setText("countTotal", reqs.length);
  setText("countQueued", queued);
  setText("countPlayed", played);
  setText("countHot", hot);
  setText("tabLiveBadge", queued);
  setText("tabLeadsBadge", hot);
  var liveBadge = document.getElementById("tabLiveBadge");
  if (liveBadge) liveBadge.hidden = queued === 0;
  var hotBadge = document.getElementById("tabLeadsBadge");
  if (hotBadge) hotBadge.hidden = hot === 0;

  var qList = document.getElementById("queueList");
  var live = reqs.filter(function (r) {
    if (queueFilter === "queued") return r.status === "queued";
    if (queueFilter === "played") return r.status === "played";
    if (queueFilter === "skipped") return r.status === "skipped";
    return true;
  });
  var noQ = document.getElementById("noQueue");
  if (noQ) noQ.hidden = live.length > 0;
  if (qList) {
    qList.innerHTML = live.map(function (r) {
      var when = r.createdAt ? new Date(r.createdAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "";
      return '<div class="queue-item"><div class="queue-top"><div class="queue-no-circle">#' + (r.queueNo || 0) + '</div><div><p class="queue-song">' + esc(r.song) + "</p>" +
        '<p class="queue-meta">' + esc(r.name) + " - " + esc(r.phone) + (when ? " - " + esc(when) : "") + "</p>" +
        (r.functionTiming === "Is saal" ? '<span class="hot-pill">HOT</span>' : "") +
        '</div></div><div class="actions"><button class="btn-small red" type="button" data-play="' + r.id + '">Baj gaya</button>' +
        '<button class="btn-small" type="button" data-skip="' + r.id + '">Skip</button>' +
        '<button class="btn-small" type="button" data-del-req="' + r.id + '">Delete</button></div></div>';
    }).join("");
  }
  renderLeads();
  renderAdminShows();
  renderBookings();
  renderSettingsForm();
  renderNextShowLink();
}
function renderLeads() {
  var reqs = getRequests().slice().reverse();
  var searchEl = document.getElementById("leadSearch");
  var filterEl = document.getElementById("leadFilter");
  var q = (searchEl && searchEl.value || "").toLowerCase();
  var f = filterEl ? filterEl.value : "all";
  var filtered = reqs.filter(function (r) {
    if (f === "hot" && r.functionTiming !== "Is saal") return false;
    if (f === "next" && r.functionTiming !== "Agle saal") return false;
    if (f === "no" && r.functionTiming !== "Abhi nahi") return false;
    if (q && (r.name + " " + r.phone + " " + r.song).toLowerCase().indexOf(q) === -1) return false;
    return true;
  });
  var settings = getSettings();
  var noEl = document.getElementById("noLeads");
  if (noEl) noEl.hidden = filtered.length > 0;
  var list = document.getElementById("leadList");
  if (!list) return;
  list.innerHTML = filtered.map(function (r) {
    var msg = r.functionTiming === "Is saal" ? settings.waHotMsg : settings.waMsg;
    var wa = "https://wa.me/91" + r.phone + "?text=" + encodeURIComponent(msg + " Aapka gaana: " + r.song);
    return '<div class="lead-item"><div class="queue-top"><div><p class="queue-song">' + esc(r.name) + "</p>" +
      '<p class="queue-meta">' + esc(r.phone) + " - " + esc(r.song) + "</p>" +
      '<p class="queue-meta">Function: ' + esc(r.functionTiming) + " " + (r.functionTiming === "Is saal" ? '<span class="hot-pill">HOT</span>' : "") + "</p>" +
      '</div></div><div class="actions"><a class="btn-small green" href="' + wa + '" target="_blank" rel="noopener">WhatsApp karo</a>' +
      '<button class="btn-small" type="button" data-del-req="' + r.id + '">Delete</button></div></div>';
  }).join("");
}
function renderAdminShows() {
  var shows = getShows().slice().sort(function (a, b) { return (a.date || "").localeCompare(b.date || ""); });
  var list = document.getElementById("adminShowList");
  if (!list) return;
  list.innerHTML = shows.map(function (s) {
    var past = isPastShow(s);
    var pill = past ? '<span class="show-done-pill">Ho gaya</span>' : '<span class="show-time-pill">' + esc(formatTime(s.time)) + "</span>";
    return '<div class="show-row"><div><div class="show-date">' + esc(formatDateLong(s.date)) + '</div><div class="show-place">' + esc(s.place) + "</div></div><div>" + pill + '</div><div class="actions"><button class="btn-small" type="button" data-edit-show="' + s.id + '">Edit</button><button class="btn-small" type="button" data-del-show="' + s.id + '">Delete</button></div></div>';
  }).join("");
}
function renderBookings() {
  var list = getBookings().slice().reverse();
  var noEl = document.getElementById("noBookings");
  if (noEl) noEl.hidden = list.length > 0;
  var el = document.getElementById("bookingList");
  if (!el) return;
  el.innerHTML = list.map(function (b) {
    var wa = "https://wa.me/91" + b.phone + "?text=" + encodeURIComponent("Namaste " + b.name + ", aapki booking enquiry mil gayi. Event date: " + b.date + ", City: " + b.city);
    return '<div class="lead-item"><p class="queue-song">' + esc(b.name) + "</p>" +
      '<p class="queue-meta">' + esc(b.phone) + " - Date: " + esc(formatDateLong(b.date)) + " - " + esc(b.city) + "</p>" +
      '<p class="queue-meta">' + esc(b.message || "") + '</p><div class="actions"><a class="btn-small green" href="' + wa + '" target="_blank" rel="noopener">WhatsApp karo</a>' +
      '<button class="btn-small" type="button" data-del-book="' + b.id + '">Delete</button></div></div>';
  }).join("");
}
function renderNextShowLink() {
  var settings = getSettings();
  var base = settings.shareLink || location.href.split("#")[0].split("?")[0];
  var link = base.split("#")[0] + "#next-show";
  var el = document.getElementById("nextShowLinkText");
  if (el) el.textContent = link;
}
function renderSettingsForm() {
  var s = getSettings();
  var setVal = function (id, v) { var el = document.getElementById(id); if (el) el.value = v; };
  setVal("setEventName", s.eventName);
  setVal("setEventDate", s.eventDate);
  setVal("setShareLink", s.shareLink);
  setVal("setInstagram", s.social.instagram);
  setVal("setWhatsapp", s.social.whatsapp);
  setVal("setGmail", s.social.gmail);
  setVal("setFacebook", s.social.facebook);
  setVal("setYoutube", s.social.youtube);
  setVal("setWaMsg", s.waMsg);
  setVal("setWaHotMsg", s.waHotMsg);
  renderQR();
}
function qrText() {
  var s = getSettings();
  if (s.shareLink) return s.shareLink;
  return location.href.split("#")[0].split("?")[0];
}
function renderQR() {
  var box = document.getElementById("qrBox");
  if (!box) return;
  var text = qrText();
  box.innerHTML = "";
  var linkEl = document.getElementById("qrLinkText");
  if (linkEl) linkEl.textContent = text;
  if (typeof QRCode === "undefined") {
    box.innerHTML = '<p class="qr-error">QR library nahi load hua, share link copy karke use karo.</p>';
    return;
  }
  try {
    new QRCode(box, { text: text, width: 180, height: 180, correctLevel: QRCode.CorrectLevel.M });
  } catch (e) {
    box.innerHTML = '<p class="qr-error">QR library nahi load hua, share link copy karke use karo.</p>';
  }
}
function downloadCSV() {
  var reqs = getRequests();
  var rows = [["Name", "WhatsApp", "Song", "Function Timing", "Queue No", "Status", "Date"]];
  reqs.forEach(function (r) { rows.push([r.name, r.phone, r.song, r.functionTiming, r.queueNo, r.status, r.createdAt || ""]); });
  var csv = rows.map(function (row) {
    return row.map(function (c) { return '"' + String(c == null ? "" : c).replace(/"/g, '""') + '"'; }).join(",");
  }).join("\n");
  var blob = new Blob([csv], { type: "text/csv" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "rj-bravo-leads.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}
async function tryLogin(pin) {
  var errEl = document.getElementById("loginError");
  var lockUntil = parseInt(localStorage.getItem(LS.lock) || "0", 10);
  if (Date.now() < lockUntil) {
    if (errEl) { errEl.hidden = false; errEl.textContent = "Login 10 minute ke liye lock hai. Thoda wait karo."; }
    return;
  }
  var hash = await sha256Hex(pin);
  if (hash === getPinHash()) {
    localStorage.setItem(LS.fails, "0");
    sessionStorage.setItem("rjbravo_admin", "yes");
    if (errEl) errEl.hidden = true;
    var pinEl = document.getElementById("pinInput");
    if (pinEl) pinEl.value = "";
    closeLogin();
    go("admin");
  } else {
    var fails = parseInt(localStorage.getItem(LS.fails) || "0", 10) + 1;
    localStorage.setItem(LS.fails, String(fails));
    if (errEl) {
      if (fails >= 5) {
        localStorage.setItem(LS.lock, String(Date.now() + 10 * 60 * 1000));
        localStorage.setItem(LS.fails, "0");
        errEl.textContent = "5 galat try. Login 10 minute ke liye lock ho gaya.";
      } else {
        errEl.textContent = "Galat PIN. Dobara try karo. (" + fails + "/5)";
      }
      errEl.hidden = false;
    }
  }
}

document.addEventListener("DOMContentLoaded", function () {
  renderSocial();
  renderShows();
  setSyncStatus(false);
  connectMqtt();
  route();
  window.addEventListener("hashchange", route);

  document.querySelectorAll("[data-view]").forEach(function (btn) {
    btn.addEventListener("click", function () { go(btn.getAttribute("data-view")); });
  });
  document.querySelectorAll("[data-open-login]").forEach(function (btn) {
    btn.addEventListener("click", openLogin);
  });
  var loginClose = document.getElementById("loginClose");
  if (loginClose) loginClose.addEventListener("click", closeLogin);
  var loginOverlay = document.getElementById("loginModal");
  if (loginOverlay) loginOverlay.addEventListener("click", function (e) { if (e.target === loginOverlay) closeLogin(); });

  document.querySelectorAll("#functionPills button").forEach(function (btn) {
    btn.addEventListener("click", function () {
      selectedFunction = btn.getAttribute("data-value");
      document.querySelectorAll("#functionPills button").forEach(function (b) { b.classList.remove("selected"); });
      btn.classList.add("selected");
    });
  });

  var requestForm = document.getElementById("requestForm");
  if (requestForm) requestForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var name = document.getElementById("guestName").value.trim();
    var phone = document.getElementById("guestPhone").value.replace(/\D/g, "");
    var song = document.getElementById("guestSong").value.trim();
    var err = document.getElementById("requestError");
    if (!name || !song || phone.length !== 10 || !selectedFunction) {
      if (err) { err.textContent = "Naam, 10 digit number, gaana aur function timing, sab bharo."; err.hidden = false; }
      return;
    }
    if (err) err.hidden = true;
    var reqs = getRequests();
    var queueNo = reqs.reduce(function (m, r) { return Math.max(m, r.queueNo || 0); }, 0) + 1;
    var newReq = { id: uid(), name: name, phone: phone, song: song, functionTiming: selectedFunction, queueNo: queueNo, status: "queued", createdAt: new Date().toISOString() };
    reqs.push(newReq);
    writeJSON(LS.requests, reqs);
    publishRequest(newReq);
    var qEl = document.getElementById("successQueue");
    if (qEl) qEl.textContent = "#" + queueNo;
    var tEl = document.getElementById("successText");
    if (tEl) tEl.textContent = name + ", tumhara gaana '" + song + "' queue me hai.";
    var sBox = document.getElementById("successBox");
    if (sBox) sBox.hidden = false;
    requestForm.hidden = true;
  });
  var anotherBtn = document.getElementById("anotherRequest");
  if (anotherBtn) anotherBtn.addEventListener("click", function () {
    var f = document.getElementById("requestForm");
    if (f) { f.reset(); f.hidden = false; }
    var sBox = document.getElementById("successBox");
    if (sBox) sBox.hidden = true;
    selectedFunction = "";
    document.querySelectorAll("#functionPills button").forEach(function (b) { b.classList.remove("selected"); });
  });

  var bookingToggle = document.getElementById("bookingToggle");
  var bookingForm = document.getElementById("bookingForm");
  if (bookingToggle && bookingForm) bookingToggle.addEventListener("click", function () {
    bookingForm.hidden = !bookingForm.hidden;
  });
  if (bookingForm) bookingForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var name = document.getElementById("bookName").value.trim();
    var phone = document.getElementById("bookPhone").value.replace(/\D/g, "");
    var date = document.getElementById("bookDate").value;
    var city = document.getElementById("bookCity").value.trim();
    var msg = document.getElementById("bookMsg").value.trim();
    var err = document.getElementById("bookingError");
    if (!name || phone.length !== 10 || !date || !city) {
      if (err) { err.textContent = "Naam, 10 digit number, event date aur city, sab bharo."; err.hidden = false; }
      return;
    }
    if (err) err.hidden = true;
    var list = getBookings();
    var newBooking = { id: uid(), name: name, phone: phone, date: date, city: city, message: msg, createdAt: new Date().toISOString() };
    list.push(newBooking);
    writeJSON(LS.bookings, list);
    publishBooking(newBooking);
    var okEl = document.getElementById("bookingOk");
    if (okEl) okEl.hidden = false;
    e.target.reset();
  });

  var loginForm = document.getElementById("loginForm");
  if (loginForm) loginForm.addEventListener("submit", function (e) {
    e.preventDefault();
    tryLogin(document.getElementById("pinInput").value.trim());
  });
  var pinInput = document.getElementById("pinInput");
  if (pinInput) pinInput.addEventListener("input", function (e) {
    var v = e.target.value.replace(/\D/g, "").slice(0, 6);
    e.target.value = v;
    if (v.length === 6) tryLogin(v);
  });

  var logoutBtn = document.getElementById("logoutBtn");
  if (logoutBtn) logoutBtn.addEventListener("click", function () {
    sessionStorage.removeItem("rjbravo_admin");
    go("home");
  });

  document.querySelectorAll(".admin-tab").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll(".admin-tab").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      var tab = btn.getAttribute("data-tab");
      document.querySelectorAll(".admin-tab-panel").forEach(function (p) { p.hidden = true; });
      var panel = document.getElementById("tab-" + tab);
      if (panel) panel.hidden = false;
    });
  });
  var guestTab = document.getElementById("tabGuestPage");
  if (guestTab) guestTab.addEventListener("click", function () { go("home"); });

  document.querySelectorAll(".filter-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      queueFilter = btn.getAttribute("data-filter") || "all";
      document.querySelectorAll(".filter-btn").forEach(function (b) { b.classList.remove("selected"); });
      btn.classList.add("selected");
      renderAdmin();
    });
  });

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t.getAttribute) return;
    var play = t.getAttribute("data-play");
    var skip = t.getAttribute("data-skip");
    var delReq = t.getAttribute("data-del-req");
    var delShow = t.getAttribute("data-del-show");
    var editShow = t.getAttribute("data-edit-show");
    var delBook = t.getAttribute("data-del-book");
    if (play || skip) {
      var reqs = getRequests();
      var changedReq = null;
      reqs.forEach(function (r) { if (r.id === (play || skip)) { r.status = play ? "played" : "skipped"; changedReq = r; } });
      writeJSON(LS.requests, reqs);
      if (changedReq) publishRequest(changedReq);
      renderAdmin();
    }
    if (delReq) {
      writeJSON(LS.requests, getRequests().filter(function (r) { return r.id !== delReq; }));
      publishDeleteRequest(delReq);
      renderAdmin();
    }
    if (delShow) {
      writeJSON(LS.shows, getShows().filter(function (s) { return s.id !== delShow; }));
      publishDeleteShow(delShow);
      renderAdmin(); renderShows();
    }
    if (delBook) {
      writeJSON(LS.bookings, getBookings().filter(function (b) { return b.id !== delBook; }));
      publishDeleteBooking(delBook);
      renderAdmin();
    }
    if (editShow) {
      var s = getShows().find(function (x) { return x.id === editShow; });
      if (s) {
        editingShowId = s.id;
        document.getElementById("showDate").value = s.date;
        document.getElementById("showPlace").value = s.place;
        document.getElementById("showTime").value = s.time;
        document.getElementById("showSubmit").textContent = "Update Show";
        var cancelBtn = document.getElementById("showCancel");
        if (cancelBtn) cancelBtn.hidden = false;
        document.getElementById("showDate").focus();
      }
    }
  });

  var showForm = document.getElementById("showForm");
  if (showForm) showForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var date = document.getElementById("showDate").value;
    var place = document.getElementById("showPlace").value.trim();
    var time = document.getElementById("showTime").value;
    var err = document.getElementById("showError");
    if (!date || !place || !time) {
      if (err) { err.textContent = "Date, place aur time, teeno bharo."; err.hidden = false; }
      return;
    }
    if (err) err.hidden = true;
    var shows = getShows();
    var savedShow = null;
    if (editingShowId) {
      shows.forEach(function (s) { if (s.id === editingShowId) { s.date = date; s.place = place; s.time = time; savedShow = s; } });
      editingShowId = null;
      document.getElementById("showSubmit").textContent = "Add Show";
      var cancelBtn2 = document.getElementById("showCancel");
      if (cancelBtn2) cancelBtn2.hidden = true;
    } else {
      savedShow = { id: uid(), date: date, place: place, time: time };
      shows.push(savedShow);
    }
    writeJSON(LS.shows, shows);
    if (savedShow) publishShow(savedShow);
    e.target.reset();
    renderAdmin(); renderShows();
  });
  var showCancel = document.getElementById("showCancel");
  if (showCancel) showCancel.addEventListener("click", function () {
    editingShowId = null;
    var f = document.getElementById("showForm");
    if (f) f.reset();
    document.getElementById("showSubmit").textContent = "Add Show";
    this.hidden = true;
  });

  var clearBtn = document.getElementById("clearFinished");
  if (clearBtn) clearBtn.addEventListener("click", function () {
    var removed = getRequests().filter(function (r) { return r.status !== "queued"; });
    writeJSON(LS.requests, getRequests().filter(function (r) { return r.status === "queued"; }));
    removed.forEach(function (r) { publishDeleteRequest(r.id); });
    renderAdmin();
  });
  var leadSearch = document.getElementById("leadSearch");
  if (leadSearch) leadSearch.addEventListener("input", renderLeads);
  var leadFilter = document.getElementById("leadFilter");
  if (leadFilter) leadFilter.addEventListener("change", renderLeads);
  var csvBtn = document.getElementById("csvBtn");
  if (csvBtn) csvBtn.addEventListener("click", downloadCSV);

  var saveBtn = document.getElementById("saveSettings");
  if (saveBtn) saveBtn.addEventListener("click", function () {
    var s = {
      eventName: document.getElementById("setEventName").value.trim() || DEFAULT_SETTINGS.eventName,
      eventDate: document.getElementById("setEventDate").value,
      shareLink: document.getElementById("setShareLink").value.trim(),
      social: {
        instagram: document.getElementById("setInstagram").value.trim(),
        whatsapp: normalizeWhatsapp(document.getElementById("setWhatsapp").value.trim()),
        gmail: document.getElementById("setGmail").value.trim(),
        facebook: document.getElementById("setFacebook").value.trim(),
        youtube: document.getElementById("setYoutube").value.trim()
      },
      waMsg: document.getElementById("setWaMsg").value.trim() || DEFAULT_SETTINGS.waMsg,
      waHotMsg: document.getElementById("setWaHotMsg").value.trim() || DEFAULT_SETTINGS.waHotMsg
    };
    writeJSON(LS.settings, s);
    publishSettings(s);
    var okEl = document.getElementById("settingsOk");
    if (okEl) okEl.hidden = false;
    renderSocial(); renderQR(); renderNextShowLink();
  });

  var copyShare = document.getElementById("copyShareLink");
  if (copyShare) copyShare.addEventListener("click", function () {
    var v = document.getElementById("setShareLink").value.trim() || qrText();
    if (v && navigator.clipboard) navigator.clipboard.writeText(v);
  });
  var copyNext = document.getElementById("copyNextShow");
  if (copyNext) copyNext.addEventListener("click", function () {
    var link = document.getElementById("nextShowLinkText").textContent;
    if (link && navigator.clipboard) navigator.clipboard.writeText(link);
  });

  var changePinBtn = document.getElementById("changePinBtn");
  if (changePinBtn) changePinBtn.addEventListener("click", async function () {
    var oldPin = document.getElementById("oldPin").value.trim();
    var newPin = document.getElementById("newPin").value.trim();
    var confirmPin = document.getElementById("confirmPin").value.trim();
    var err = document.getElementById("pinError");
    var ok = document.getElementById("pinOk");
    if (err) err.hidden = true;
    if (ok) ok.hidden = true;
    var oldHash = await sha256Hex(oldPin);
    if (oldHash !== getPinHash()) { if (err) { err.textContent = "Current PIN galat hai."; err.hidden = false; } return; }
    if (!/^\d{4,6}$/.test(newPin)) { if (err) { err.textContent = "New PIN 4 se 6 digit ka hona chahiye."; err.hidden = false; } return; }
    if (newPin !== confirmPin) { if (err) { err.textContent = "New PIN dobara same nahi hai."; err.hidden = false; } return; }
    localStorage.setItem(LS.pinHash, await sha256Hex(newPin));
    if (ok) ok.hidden = false;
    document.getElementById("oldPin").value = "";
    document.getElementById("newPin").value = "";
    document.getElementById("confirmPin").value = "";
  });
});
