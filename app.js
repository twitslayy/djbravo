// RJ BRAVO, static version. Live sync over free public MQTT, localStorage is the offline fallback.
var LS = {
  requests: "rjbravo_requests",
  shows: "rjbravo_shows",
  bookings: "rjbravo_bookings",
  settings: "rjbravo_settings",
  pin: "rjbravo_pin",
  lock: "rjbravo_lock",
  fails: "rjbravo_fails"
};
var DEFAULT_PIN = "235889";
var DEFAULT_SETTINGS = {
  eventName: "RJ Bravo",
  eventDate: "",
  shareLink: "",
  social: { instagram: "", gmail: "", facebook: "", youtube: "" },
  waMsg: "Namaste, kal raat maza aaya? Ye rahi party ki videos. Instagram pe follow karo RJ Bravo.",
  waHotMsg: "Namaste, shaadi season aa raha hai, dates book ho rahi hain. Apni date lock karo, RJ Bravo."
};

// Live sync over free public MQTT, HiveMQ broker, no account and no key.
// Broker: wss://broker.hivemq.com:8884/mqtt
// Topic root: rjbravo-djbravo-sidhanta
// If the broker or CDN is unreachable, the site keeps working with localStorage only.
var MQTT_URL = "wss://broker.hivemq.com:8884/mqtt";
var MQTT_ROOT = "rjbravo-djbravo-sidhanta";
var mqttClient = null;
var mqttConnected = false;
var mqttSeen = {};
var mqttInitialDone = false;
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
      list[i] = item;
      writeJSON(LS.requests, list);
      return true;
    }
  }
  list.push(item);
  writeJSON(LS.requests, list);
  return true;
}
function upsertShow(m) {
  if (!m.id) return false;
  var item = { id: m.id, date: m.date || "", place: m.place || "", time: m.time || "" };
  var list = getShows();
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === item.id) {
      if (JSON.stringify(list[i]) === JSON.stringify(item)) return false;
      list[i] = item;
      writeJSON(LS.shows, list);
      return true;
    }
  }
  list.push(item);
  writeJSON(LS.shows, list);
  return true;
}
function upsertBooking(m) {
  var item = fromMqttBooking(m);
  if (!item.id) return false;
  var list = getBookings();
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === item.id) {
      if (JSON.stringify(list[i]) === JSON.stringify(item)) return false;
      list[i] = item;
      writeJSON(LS.bookings, list);
      return true;
    }
  }
  list.push(item);
  writeJSON(LS.bookings, list);
  return true;
}
function applyRemoteSettings(m) {
  if (!m || typeof m !== "object") return false;
  var s = {
    eventName: m.eventName || DEFAULT_SETTINGS.eventName,
    eventDate: m.eventDate || "",
    shareLink: m.shareLink || "",
    social: {
      instagram: (m.social && m.social.instagram) || "",
      gmail: (m.social && m.social.gmail) || "",
      facebook: (m.social && m.social.facebook) || "",
      youtube: (m.social && m.social.youtube) || ""
    },
    waMsg: m.waMsg || DEFAULT_SETTINGS.waMsg,
    waHotMsg: m.waHotMsg || DEFAULT_SETTINGS.waHotMsg
  };
  var old = JSON.stringify(getSettings());
  if (old === JSON.stringify(s)) return false;
  writeJSON(LS.settings, s);
  return true;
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
      } else {
        changed = upsertRequest(JSON.parse(text));
      }
    } else if (topic.indexOf(MQTT_ROOT + "/shows/") === 0) {
      var showId = topic.slice((MQTT_ROOT + "/shows/").length);
      mqttSeen["shows:" + showId] = true;
      if (!text) {
        var b2 = getShows().length;
        writeJSON(LS.shows, getShows().filter(function (sh) { return sh.id !== showId; }));
        changed = getShows().length !== b2;
      } else {
        changed = upsertShow(JSON.parse(text));
      }
    } else if (topic.indexOf(MQTT_ROOT + "/bookings/") === 0) {
      var bookId = topic.slice((MQTT_ROOT + "/bookings/").length);
      mqttSeen["bookings:" + bookId] = true;
      if (!text) {
        var b3 = getBookings().length;
        writeJSON(LS.bookings, getBookings().filter(function (b) { return b.id !== bookId; }));
        changed = getBookings().length !== b3;
      } else {
        changed = upsertBooking(JSON.parse(text));
      }
    } else {
      return;
    }
  } catch (e) { return; }
  if (changed) rerenderFromSync();
}
function publishLocalMissing() {
  getRequests().forEach(function (r) { if (!mqttSeen["requests:" + r.id]) publishRequest(r); });
  getShows().forEach(function (sh) { if (!mqttSeen["shows:" + sh.id]) publishShow(sh); });
  getBookings().forEach(function (b) { if (!mqttSeen["bookings:" + b.id]) publishBooking(b); });
  if (!mqttSeen["settings"] && localStorage.getItem(LS.settings)) publishSettings();
  mqttInitialDone = true;
}
function connectMqtt() {
  setSyncStatus(false);
  if (typeof mqtt === "undefined") return;
  try {
    mqttClient = mqtt.connect(MQTT_URL, {
      clientId: "rjbravo-" + Math.random().toString(36).slice(2, 8),
      clean: true,
      reconnectPeriod: 5000,
      connectTimeout: 10000
    });
  } catch (e) {
    setSyncStatus(false);
    return;
  }
  mqttClient.on("connect", function () {
    setSyncStatus(true);
    mqttSeen = {};
    mqttInitialDone = false;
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
  try {
    var v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch (e) { return fallback; }
}
function writeJSON(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}
function getPin() { return localStorage.getItem(LS.pin) || DEFAULT_PIN; }
function getSettings() {
  var s = readJSON(LS.settings, {});
  return {
    eventName: s.eventName || DEFAULT_SETTINGS.eventName,
    eventDate: s.eventDate || "",
    shareLink: s.shareLink || "",
    social: {
      instagram: (s.social && s.social.instagram) || "",
      gmail: (s.social && s.social.gmail) || "",
      facebook: (s.social && s.social.facebook) || "",
      youtube: (s.social && s.social.youtube) || ""
    },
    waMsg: s.waMsg || DEFAULT_SETTINGS.waMsg,
    waHotMsg: s.waHotMsg || DEFAULT_SETTINGS.waHotMsg
  };
}
function getRequests() { return readJSON(LS.requests, []); }
function getShows() { return readJSON(LS.shows, []); }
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
function formatDate(iso) {
  if (!iso) return "";
  var parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return parts[2] + "/" + parts[1] + "/" + parts[0];
}
function formatTime(t) {
  if (!t) return "";
  var parts = t.split(":");
  var h = parseInt(parts[0], 10);
  var m = parts[1] || "00";
  var ap = h >= 12 ? "PM" : "AM";
  var hh = h % 12 || 12;
  return hh + ":" + m + " " + ap;
}
function isPastShow(show) {
  if (!show.date) return false;
  return show.date < todayStr();
}

var selectedFunction = "";
var editingShowId = null;

function showView(name) {
  var views = ["home", "next-show", "login", "admin"];
  views.forEach(function (v) {
    var el = document.getElementById("view-" + v);
    if (el) el.hidden = (v !== name);
  });
  if (name === "next-show") renderShows();
  if (name === "admin") renderAdmin();
  if (name === "home") renderSocial();
  window.scrollTo(0, 0);
}
function go(name) {
  if (name === "home") location.hash = "#home";
  else if (name === "next-show") location.hash = "#next-show";
  else if (name === "login") location.hash = "#login";
  else if (name === "admin") location.hash = "#admin";
  else showView(name);
}
function route() {
  var hash = location.hash || "#home";
  if (hash === "#next-show") showView("next-show");
  else if (hash === "#login") showView("login");
  else if (hash === "#admin") {
    if (sessionStorage.getItem("rjbravo_admin") === "yes") showView("admin");
    else showView("login");
  } else showView("home");
}

var SOCIAL_ICONS = {
  instagram: '<svg viewBox="0 0 24 24"><path d="M12 2.2c3.2 0 3.6 0 4.9.1 3.3.1 4.8 1.7 4.9 4.9.1 1.3.1 1.6.1 4.8s0 3.6-.1 4.8c-.1 3.2-1.7 4.8-4.9 4.9-1.3.1-1.6.1-4.9.1s-3.6 0-4.9-.1c-3.3-.1-4.8-1.7-4.9-4.9-.1-1.3-.1-1.6-.1-4.8s0-3.6.1-4.8C2.3 4 3.9 2.4 7.1 2.3 8.4 2.2 8.8 2.2 12 2.2zm0 3.6a6.2 6.2 0 1 0 0 12.4 6.2 6.2 0 0 0 0-12.4zm0 10.2a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.4-10.5a1.4 1.4 0 1 0 0 2.9 1.4 1.4 0 0 0 0-2.9z"/></svg>',
  gmail: '<svg viewBox="0 0 24 24"><path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z"/></svg>',
  facebook: '<svg viewBox="0 0 24 24"><path d="M22 12a10 10 0 1 0-11.6 9.9v-7H7.9V12h2.5V9.8c0-2.5 1.5-3.9 3.8-3.9 1.1 0 2.2.2 2.2.2v2.5h-1.3c-1.2 0-1.6.8-1.6 1.6V12h2.8l-.4 2.9h-2.4v7A10 10 0 0 0 22 12z"/></svg>',
  youtube: '<svg viewBox="0 0 24 24"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8zM9.6 15.6V8.4L15.8 12l-6.2 3.6z"/></svg>'
};
function socialUrl(key, value) {
  if (!value) return "";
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
  var hint = document.getElementById("socialHint");
  var names = { instagram: "Instagram", facebook: "Facebook", youtube: "YouTube", gmail: "Gmail" };
  var html = "";
  var count = 0;
  Object.keys(names).forEach(function (key) {
    var val = settings.social[key];
    if (!val) return;
    count++;
    html += '<a href="' + esc(socialUrl(key, val)) + '" target="_blank" rel="noopener" aria-label="' + names[key] + '">' + SOCIAL_ICONS[key] + "</a>";
  });
  row.innerHTML = html;
  if (hint) hint.hidden = count > 0;
  var line = document.getElementById("eventLine");
  if (line) {
    line.textContent = settings.eventName + (settings.eventDate ? " - " + formatDate(settings.eventDate) : " - Live Song Request");
  }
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
    return '<div class="show-row"><div><div class="date">' + esc(formatDate(s.date)) + '</div><div class="place">' + esc(s.place) + '</div></div><div><strong>' + esc(formatTime(s.time)) + '</strong> ' + (past ? '<span class="chip done">Ho gaya</span>' : '<span class="chip">Upcoming</span>') + '</div></div>';
  }).join("");
}

function renderAdmin() {
  var reqs = getRequests();
  var queued = reqs.filter(function (r) { return r.status === "queued"; }).length;
  var played = reqs.filter(function (r) { return r.status === "played"; }).length;
  var hot = reqs.filter(function (r) { return r.functionTiming === "Is saal"; }).length;
  document.getElementById("countTotal").textContent = reqs.length;
  document.getElementById("countQueued").textContent = queued;
  document.getElementById("countPlayed").textContent = played;
  document.getElementById("countHot").textContent = hot;

  var qList = document.getElementById("queueList");
  var live = reqs.filter(function (r) { return r.status === "queued"; });
  document.getElementById("noQueue").hidden = live.length > 0;
  qList.innerHTML = live.map(function (r) {
    return '<div class="queue-item"><div class="row-top"><strong>#' + r.queueNo + ' ' + esc(r.name) + '</strong><span>' + esc(r.phone) + '</span></div><div class="song">' + esc(r.song) + '</div><div>' + esc(r.functionTiming) + ' function</div><div class="actions"><button class="small-btn" data-play="' + r.id + '">Baj gaya</button><button class="small-btn" data-skip="' + r.id + '">Skip</button><button class="small-btn" data-del-req="' + r.id + '">Delete</button></div></div>';
  }).join("");

  renderLeads();
  renderAdminShows();
  renderBookings();
  renderSettingsForm();
  renderNextShowLink();
}

function renderLeads() {
  var reqs = getRequests().slice().reverse();
  var q = (document.getElementById("leadSearch").value || "").toLowerCase();
  var f = document.getElementById("leadFilter").value;
  var filtered = reqs.filter(function (r) {
    if (f === "hot" && r.functionTiming !== "Is saal") return false;
    if (f === "next" && r.functionTiming !== "Agle saal") return false;
    if (f === "no" && r.functionTiming !== "Abhi nahi") return false;
    if (q && (r.name + " " + r.phone + " " + r.song).toLowerCase().indexOf(q) === -1) return false;
    return true;
  });
  var settings = getSettings();
  document.getElementById("noLeads").hidden = filtered.length > 0;
  document.getElementById("leadList").innerHTML = filtered.map(function (r) {
    var msg = r.functionTiming === "Is saal" ? settings.waHotMsg : settings.waMsg;
    var wa = "https://wa.me/91" + r.phone + "?text=" + encodeURIComponent(msg + " Aapka gaana: " + r.song);
    return '<div class="lead-item"><div class="row-top"><strong>' + esc(r.name) + '</strong><span>' + esc(r.phone) + '</span></div><div>Gaana: ' + esc(r.song) + '</div><div>Function: ' + esc(r.functionTiming) + ' ' + (r.functionTiming === "Is saal" ? '<span class="chip hot">Hot Lead</span>' : "") + '</div><div class="actions"><a class="small-btn" href="' + wa + '" target="_blank" rel="noopener">WhatsApp karo</a><button class="small-btn" data-del-req="' + r.id + '">Delete</button></div></div>';
  }).join("");
}

function renderAdminShows() {
  var shows = getShows().slice().sort(function (a, b) { return (a.date || "").localeCompare(b.date || ""); });
  var list = document.getElementById("adminShowList");
  if (!list) return;
  list.innerHTML = shows.map(function (s) {
    var past = isPastShow(s);
    return '<div class="show-row"><div><div class="date">' + esc(formatDate(s.date)) + '</div><div class="place">' + esc(s.place) + '</div></div><div><strong>' + esc(formatTime(s.time)) + '</strong> ' + (past ? '<span class="chip done">Ho gaya</span>' : "") + '</div><div class="actions"><button class="small-btn" data-edit-show="' + s.id + '">Edit</button><button class="small-btn" data-del-show="' + s.id + '">Delete</button></div></div>';
  }).join("");
}

function renderBookings() {
  var list = getBookings().slice().reverse();
  document.getElementById("noBookings").hidden = list.length > 0;
  document.getElementById("bookingList").innerHTML = list.map(function (b) {
    var wa = "https://wa.me/91" + b.phone + "?text=" + encodeURIComponent("Namaste " + b.name + ", aapki booking enquiry mil gayi. Event date: " + b.date + ", City: " + b.city);
    return '<div class="lead-item"><div class="row-top"><strong>' + esc(b.name) + '</strong><span>' + esc(b.phone) + '</span></div><div>Date: ' + esc(formatDate(b.date)) + ' - ' + esc(b.city) + '</div><div>' + esc(b.message || "") + '</div><div class="actions"><a class="small-btn" href="' + wa + '" target="_blank" rel="noopener">WhatsApp karo</a><button class="small-btn" data-del-book="' + b.id + '">Delete</button></div></div>';
  }).join("");
}

function renderNextShowLink() {
  var settings = getSettings();
  var base = settings.shareLink || location.href.split("#")[0];
  var link = base.split("#")[0] + "#next-show";
  var el = document.getElementById("nextShowLinkText");
  if (el) el.textContent = link;
}

function renderSettingsForm() {
  var s = getSettings();
  document.getElementById("setEventName").value = s.eventName;
  document.getElementById("setEventDate").value = s.eventDate;
  document.getElementById("setShareLink").value = s.shareLink;
  document.getElementById("setInstagram").value = s.social.instagram;
  document.getElementById("setGmail").value = s.social.gmail;
  document.getElementById("setFacebook").value = s.social.facebook;
  document.getElementById("setYoutube").value = s.social.youtube;
  document.getElementById("setWaMsg").value = s.waMsg;
  document.getElementById("setWaHotMsg").value = s.waHotMsg;
  renderQR();
}

function renderQR() {
  var box = document.getElementById("qrBox");
  var hint = document.getElementById("qrHint");
  var s = getSettings();
  box.innerHTML = "";
  if (!s.shareLink) {
    if (hint) hint.textContent = "Share link bharo, QR yahan ban jayega.";
    return;
  }
  if (typeof QRCode === "undefined") {
    if (hint) hint.textContent = "QR library load nahi hui. Link copy karke use karo: " + s.shareLink;
    return;
  }
  try {
    new QRCode(box, { text: s.shareLink, width: 180, height: 180, correctLevel: QRCode.CorrectLevel.M });
    if (hint) hint.textContent = "Ye QR print karke DJ console pe laga do.";
  } catch (e) {
    if (hint) hint.textContent = "QR ban nahi paya. Link copy karke use karo.";
  }
}

function downloadCSV() {
  var reqs = getRequests();
  var rows = [["Name", "WhatsApp", "Song", "Function Timing", "Queue No", "Status", "Date"]];
  reqs.forEach(function (r) {
    rows.push([r.name, r.phone, r.song, r.functionTiming, r.queueNo, r.status, r.createdAt || ""]);
  });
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

function tryLogin(pin) {
  var lockUntil = parseInt(localStorage.getItem(LS.lock) || "0", 10);
  if (Date.now() < lockUntil) {
    document.getElementById("loginError").hidden = false;
    document.getElementById("loginError").textContent = "Login 10 minute ke liye lock hai. Thoda wait karo.";
    return;
  }
  if (pin === getPin()) {
    localStorage.setItem(LS.fails, "0");
    sessionStorage.setItem("rjbravo_admin", "yes");
    document.getElementById("loginError").hidden = true;
    document.getElementById("pinInput").value = "";
    go("admin");
  } else {
    var fails = parseInt(localStorage.getItem(LS.fails) || "0", 10) + 1;
    localStorage.setItem(LS.fails, String(fails));
    var err = document.getElementById("loginError");
    if (fails >= 5) {
      localStorage.setItem(LS.lock, String(Date.now() + 10 * 60 * 1000));
      localStorage.setItem(LS.fails, "0");
      err.textContent = "5 galat try. Login 10 minute ke liye lock ho gaya.";
    } else {
      err.textContent = "Galat PIN. Dobara try karo. (" + fails + "/5)";
    }
    err.hidden = false;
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

  document.querySelectorAll("#functionPills button").forEach(function (btn) {
    btn.addEventListener("click", function () {
      selectedFunction = btn.getAttribute("data-value");
      document.querySelectorAll("#functionPills button").forEach(function (b) { b.classList.remove("selected"); });
      btn.classList.add("selected");
    });
  });

  document.getElementById("requestForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = document.getElementById("guestName").value.trim();
    var phone = document.getElementById("guestPhone").value.replace(/\D/g, "");
    var song = document.getElementById("guestSong").value.trim();
    var err = document.getElementById("requestError");
    if (!name || !song || phone.length !== 10 || !selectedFunction) {
      err.textContent = "Naam, 10 digit number, gaana aur function timing, sab bharo.";
      err.hidden = false;
      return;
    }
    err.hidden = true;
    var reqs = getRequests();
    var queueNo = reqs.reduce(function (m, r) { return Math.max(m, r.queueNo || 0); }, 0) + 1;
    var newReq = { id: uid(), name: name, phone: phone, song: song, functionTiming: selectedFunction, queueNo: queueNo, status: "queued", createdAt: new Date().toISOString() };
    reqs.push(newReq);
    writeJSON(LS.requests, reqs);
    publishRequest(newReq);
    document.getElementById("successQueue").textContent = "#" + queueNo;
    document.getElementById("successText").textContent = name + ", tumhara gaana '" + song + "' queue me hai.";
    document.getElementById("successBox").hidden = false;
    document.getElementById("requestForm").hidden = true;
  });

  document.getElementById("anotherRequest").addEventListener("click", function () {
    document.getElementById("requestForm").reset();
    document.getElementById("requestForm").hidden = false;
    document.getElementById("successBox").hidden = true;
    selectedFunction = "";
    document.querySelectorAll("#functionPills button").forEach(function (b) { b.classList.remove("selected"); });
  });

  document.getElementById("bookingForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = document.getElementById("bookName").value.trim();
    var phone = document.getElementById("bookPhone").value.replace(/\D/g, "");
    var date = document.getElementById("bookDate").value;
    var city = document.getElementById("bookCity").value.trim();
    var msg = document.getElementById("bookMsg").value.trim();
    var err = document.getElementById("bookingError");
    if (!name || phone.length !== 10 || !date || !city) {
      err.textContent = "Naam, 10 digit number, event date aur city, sab bharo.";
      err.hidden = false;
      return;
    }
    err.hidden = true;
    var list = getBookings();
    var newBooking = { id: uid(), name: name, phone: phone, date: date, city: city, message: msg, createdAt: new Date().toISOString() };
    list.push(newBooking);
    writeJSON(LS.bookings, list);
    publishBooking(newBooking);
    document.getElementById("bookingOk").hidden = false;
    e.target.reset();
  });

  document.getElementById("loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    tryLogin(document.getElementById("pinInput").value.trim());
  });
  document.getElementById("pinInput").addEventListener("input", function (e) {
    var v = e.target.value.replace(/\D/g, "").slice(0, 6);
    e.target.value = v;
    if (v.length === 6) tryLogin(v);
  });

  document.getElementById("logoutBtn").addEventListener("click", function () {
    sessionStorage.removeItem("rjbravo_admin");
    go("home");
  });

  document.querySelectorAll(".tabs button").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll(".tabs button").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      var tab = btn.getAttribute("data-tab");
      document.querySelectorAll(".tab-panel").forEach(function (p) { p.hidden = true; });
      document.getElementById("tab-" + tab).hidden = false;
    });
  });

  document.addEventListener("click", function (e) {
    var t = e.target;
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
      renderAdmin();
      renderShows();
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
        document.getElementById("showCancel").hidden = false;
        document.getElementById("showDate").focus();
      }
    }
  });

  document.getElementById("showForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var date = document.getElementById("showDate").value;
    var place = document.getElementById("showPlace").value.trim();
    var time = document.getElementById("showTime").value;
    var err = document.getElementById("showError");
    if (!date || !place || !time) {
      err.textContent = "Date, place aur time, teeno bharo.";
      err.hidden = false;
      return;
    }
    err.hidden = true;
    var shows = getShows();
    var savedShow = null;
    if (editingShowId) {
      shows.forEach(function (s) { if (s.id === editingShowId) { s.date = date; s.place = place; s.time = time; savedShow = s; } });
      editingShowId = null;
      document.getElementById("showSubmit").textContent = "Add Show";
      document.getElementById("showCancel").hidden = true;
    } else {
      savedShow = { id: uid(), date: date, place: place, time: time };
      shows.push(savedShow);
    }
    writeJSON(LS.shows, shows);
    if (savedShow) publishShow(savedShow);
    e.target.reset();
    renderAdmin();
    renderShows();
  });
  document.getElementById("showCancel").addEventListener("click", function () {
    editingShowId = null;
    document.getElementById("showForm").reset();
    document.getElementById("showSubmit").textContent = "Add Show";
    this.hidden = true;
  });

  document.getElementById("clearFinished").addEventListener("click", function () {
    var removed = getRequests().filter(function (r) { return r.status !== "queued"; });
    writeJSON(LS.requests, getRequests().filter(function (r) { return r.status === "queued"; }));
    removed.forEach(function (r) { publishDeleteRequest(r.id); });
    renderAdmin();
  });
  document.getElementById("leadSearch").addEventListener("input", renderLeads);
  document.getElementById("leadFilter").addEventListener("change", renderLeads);
  document.getElementById("csvBtn").addEventListener("click", downloadCSV);

  document.getElementById("saveSettings").addEventListener("click", function () {
    var s = {
      eventName: document.getElementById("setEventName").value.trim() || DEFAULT_SETTINGS.eventName,
      eventDate: document.getElementById("setEventDate").value,
      shareLink: document.getElementById("setShareLink").value.trim(),
      social: {
        instagram: document.getElementById("setInstagram").value.trim(),
        gmail: document.getElementById("setGmail").value.trim(),
        facebook: document.getElementById("setFacebook").value.trim(),
        youtube: document.getElementById("setYoutube").value.trim()
      },
      waMsg: document.getElementById("setWaMsg").value.trim() || DEFAULT_SETTINGS.waMsg,
      waHotMsg: document.getElementById("setWaHotMsg").value.trim() || DEFAULT_SETTINGS.waHotMsg
    };
    writeJSON(LS.settings, s);
    publishSettings(s);
    document.getElementById("settingsOk").hidden = false;
    renderSocial();
    renderQR();
    renderNextShowLink();
  });

  document.getElementById("copyShareLink").addEventListener("click", function () {
    var v = document.getElementById("setShareLink").value.trim();
    if (v && navigator.clipboard) navigator.clipboard.writeText(v);
  });
  document.getElementById("copyNextShow").addEventListener("click", function () {
    var link = document.getElementById("nextShowLinkText").textContent;
    if (link && navigator.clipboard) navigator.clipboard.writeText(link);
  });

  document.getElementById("changePinBtn").addEventListener("click", function () {
    var oldPin = document.getElementById("oldPin").value.trim();
    var newPin = document.getElementById("newPin").value.trim();
    var confirmPin = document.getElementById("confirmPin").value.trim();
    var err = document.getElementById("pinError");
    var ok = document.getElementById("pinOk");
    err.hidden = true;
    ok.hidden = true;
    if (oldPin !== getPin()) { err.textContent = "Current PIN galat hai."; err.hidden = false; return; }
    if (!/^\d{6}$/.test(newPin)) { err.textContent = "New PIN 6 digit ka hona chahiye."; err.hidden = false; return; }
    if (newPin !== confirmPin) { err.textContent = "New PIN dobara same nahi hai."; err.hidden = false; return; }
    localStorage.setItem(LS.pin, newPin);
    ok.hidden = false;
    document.getElementById("oldPin").value = "";
    document.getElementById("newPin").value = "";
    document.getElementById("confirmPin").value = "";
  });
});
