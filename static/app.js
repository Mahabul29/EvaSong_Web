"use strict";
const $ = (id) => document.getElementById(id);
const audio = $("audio");

function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem("eva_" + key)); return v ?? fallback; } catch (_) { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem("eva_" + key, JSON.stringify(value)); } catch (_) {}
}

const state = {
  liked: load("liked", []), history: load("history", []), follows: load("follows", []),
  played: load("played", 0), lang: load("lang", "Hindi"), ui: load("ui", "en"),
  quality: load("quality", 160), playlists: load("playlists", []), home: "home", shuffle: false, repeat: 0, profile: load("profile", { name: "Listener", user: "" }),
  queue: [], index: -1, mix: [], tab: "liked", fails: 0,
};

const HI = {
  home: "होम", playlists: "प्लेलिस्ट", forYou: "आपके लिए कलाकार", recent: "हाल में चलाए गए", favorites: "आपके पसंदीदा", trending: "ट्रेंडिंग", newSongs: "नए गाने",
  getApp: "ऐप डाउनलोड करें", other: "अन्य", refresh: "रीफ़्रेश", edit: "बदलें", likes: "पसंद", following: "फ़ॉलोइंग",
  played: "चलाए गए", likedTab: "पसंदीदा गाने", artistsTab: "कलाकार", historyTab: "इतिहास", settings: "सेटिंग्स",
  musicLang: "गानों की भाषा", appLang: "ऐप की भाषा", quality: "ऑडियो क्वालिटी", sleep: "स्लीप टाइमर",
  share: "EvaSong शेयर करें", install: "वेब ऐप इंस्टॉल करें", telegram: "टेलीग्राम से जुड़ें", clear: "मेरा डेटा मिटाएँ", music: "म्यूज़िक",
  search: "खोजें", me: "मैं", about: "EvaSong: गाने खोजें और सुनें। लाइब्रेरी सिंक करने के लिए “मैं” पेज पर साइन इन करें।",
};
const EN = {};
document.querySelectorAll("[data-t]").forEach((el) => (EN[el.dataset.t] = el.textContent));
function applyUiLanguage() {
  document.documentElement.lang = state.ui;
  const table = state.ui === "hi" ? HI : EN;
  document.querySelectorAll("[data-t]").forEach((el) => (el.textContent = table[el.dataset.t] || EN[el.dataset.t]));
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => ($("toast").hidden = true), 2500);
}
const fmt = (s) => (isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");
const current = () => state.queue[state.index];
const firstArtist = (song) => song.artist.split(",")[0].trim();

function renderList(box, songs, emptyText) {
  box.replaceChildren();
  if (!songs.length) return box.append(el("p", { className: "empty", textContent: emptyText }));
  songs.forEach((song, i) => {
    const row = el("button", { className: "song" },
      el("img", { src: song.image, alt: "", loading: "lazy" }),
      el("div", { className: "meta" }, el("b", { textContent: song.title }), el("span", { textContent: song.artist })));
    row.dataset.id = song.id;
    row.classList.toggle("on", current()?.id === song.id);
    row.onclick = () => playFrom(songs, i);
    box.append(row);
  });
}

/* ---------- playback ---------- */
function streamUrl(song) {
  const sorted = [...song.urls].sort((a, b) => a.kbps - b.kbps);
  return (sorted.filter((u) => u.kbps <= state.quality).pop() || sorted[0]).url;
}
function playFrom(list, index) {
  state.queue = [...list];
  state.index = index;
  state.fails = 0;
  start();
}
function start() {
  const song = current();
  if (!song) return;
  audio.src = streamUrl(song);
  audio.play().catch(() => {});
  state.history = [song, ...state.history.filter((s) => s.id !== song.id)].slice(0, 50);
  state.played += 1;
  save("history", state.history);
  save("played", state.played);
  showSong(song);
  renderMe();
}
function showSong(song) {
  $("mini").hidden = false;
  $("miniImg").src = $("bigImg").src = song.image;
  $("miniTitle").textContent = $("bigTitle").textContent = song.title;
  $("miniArtist").textContent = $("bigArtist").textContent = song.artist;
  document.querySelectorAll(".song").forEach((r) => r.classList.toggle("on", r.dataset.id === song.id));
  syncButtons();
  if ("mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: song.title, artist: song.artist, artwork: song.image ? [{ src: song.image, sizes: "500x500" }] : [],
    });
  }
}
function syncButtons() {
  const song = current();
  if (!song) return;
  const liked = state.liked.some((s) => s.id === song.id);
  $("like").textContent = liked ? "♥" : "♡";
  $("like").classList.toggle("on", liked);
  $("follow").textContent = state.follows.includes(firstArtist(song)) ? "Following" : "Follow";
}
function toggle() {
  if (!current()) return;
  audio.paused ? audio.play().catch(() => {}) : audio.pause();
}
async function next() {
  if (state.shuffle && state.index < state.queue.length - 2) {
    const i = state.index + 1;
    const pick = i + Math.floor(Math.random() * (state.queue.length - i));
    [state.queue[i], state.queue[pick]] = [state.queue[pick], state.queue[i]];
  }
  if (state.index < state.queue.length - 1) { state.index++; return start(); }
  if (state.repeat === 1) { state.index = 0; return start(); }
  // End of the queue: ask for more songs.
  try {
    const more = (await suggest(true)).songs.filter((s) => !state.queue.some((q) => q.id === s.id));
    if (!more.length) return toast("No more songs right now");
    state.queue.push(...more);
    state.index++;
    start();
  } catch (_) { toast("Couldn't load more songs"); }
}
function prev() {
  if (audio.currentTime > 4 || state.index <= 0) { audio.currentTime = 0; return; }
  state.index--;
  start();
}
audio.onplay = audio.onpause = () => {
  $("play").textContent = $("miniPlay").textContent = audio.paused ? "▶" : "❚❚";
};
audio.onplaying = () => (state.fails = 0);
audio.onended = () => {
  if (state.repeat === 2) { audio.currentTime = 0; audio.play().catch(() => {}); } else next();
};
audio.onerror = () => {
  if (++state.fails > 3) return toast("Can't play songs right now");
  toast("This song didn't load, skipping");
  next();
};
audio.ontimeupdate = () => {
  $("cur").textContent = fmt(audio.currentTime);
  $("dur").textContent = fmt(audio.duration);
  $("miniBar").style.width = audio.duration ? `${(audio.currentTime / audio.duration) * 100}%` : "0";
  if (audio.duration) $("seek").value = (audio.currentTime / audio.duration) * 1000;
};
$("seek").oninput = () => { if (audio.duration) audio.currentTime = ($("seek").value / 1000) * audio.duration; };
if ("mediaSession" in navigator) {
  for (const [action, fn] of [["play", toggle], ["pause", toggle], ["nexttrack", next], ["previoustrack", prev]]) {
    navigator.mediaSession.setActionHandler(action, fn);
  }
}

/* ---------- home ---------- */
async function getJson(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(res.status);
  return res.json();
}
function suggest(refresh = false) {
  const line = (s) => `${s.title} - ${firstArtist(s)}`;
  return getJson("/api/suggest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      language: state.lang, refresh, liked: state.liked.slice(0, 20).map(line),
      recent: state.history.slice(0, 20).map(line), artists: state.follows.slice(0, 10),
    }),
  });
}
function renderCards(box, songs, emptyText = "") {
  box.replaceChildren(...songs.map((song, i) => {
    const card = el("button", { className: "card song", onclick: () => playFrom(songs, i) },
      el("img", { src: song.image, alt: "", loading: "lazy" }),
      el("b", { textContent: song.title }), el("span", { textContent: song.artist }));
    card.dataset.id = song.id;
    card.classList.toggle("on", current()?.id === song.id);
    return card;
  }));
  if (!songs.length && emptyText) box.append(el("p", { className: "empty", textContent: emptyText }));
}
function renderShelves() {
  const artists = [...new Set([...state.follows, ...state.history.map(firstArtist), ...state.liked.map(firstArtist)])].slice(0, 10);
  $("artistRow").replaceChildren(...artists.map((name) => el("button", {
    className: "artist", onclick: () => { show("search"); search(name); },
  }, el("i", { textContent: name.charAt(0).toUpperCase() }), el("span", { textContent: name }))));
  renderCards($("recentRow"), state.history.slice(0, 15));
  renderCards($("favRow"), state.liked.slice(0, 30));
  $("artistBox").hidden = !artists.length;
  $("recentBox").hidden = !state.history.length;
  $("favBox").hidden = !state.liked.length;
}
let homeRequest = 0;
async function loadShelves(id) {
  for (const [box, query, render] of [["trendRow", `Top ${state.lang} songs`, renderCards], ["newList", `Latest ${state.lang} hits`, renderList]]) {
    render($(box), [], "Loading…");
    getJson("/api/search?q=" + encodeURIComponent(query))
      .then((data) => { if (id === homeRequest) render($(box), data.songs.slice(0, 12), "No songs found."); })
      .catch(() => { if (id === homeRequest) render($(box), [], "Couldn't load songs."); });
  }
}
async function loadHome(refresh = false) {
  const id = ++homeRequest;
  renderCards($("mix"), [], "Finding songs for you…");
  if (!refresh) loadShelves(id);
  try {
    const data = await suggest(refresh);
    if (id !== homeRequest) return; // the language changed meanwhile
    state.mix = data.songs;
    $("mixTitle").textContent = data.source === "ai" ? "AI Suggestions for you" : `${state.lang} mix`;
    renderCards($("mix"), state.mix, "No songs found. Tap Refresh to try again.");
  } catch (_) {
    if (id === homeRequest) renderCards($("mix"), [], "Couldn't load songs. Tap Refresh to try again.");
  }
}
function greet() {
  const hour = new Date().getHours();
  $("greetWord").textContent = hour >= 5 && hour < 12 ? "Morning" : hour >= 12 && hour < 17 ? "Afternoon" : hour >= 17 && hour < 21 ? "Evening" : "Night";
  const name = state.profile.name === "Listener" ? "" : state.profile.name.split(" ")[0] + ", ";
  $("greetSub").textContent = name ? name + "what do you want to listen to?" : "What do you want to listen to?";
}

/* ---------- playlists ---------- */
function savePlaylists() { save("playlists", state.playlists); renderHomeTab(); }
function newPlaylist(song) {
  const name = prompt("Playlist name")?.trim().slice(0, 40);
  if (!name) return false;
  state.playlists.push({ name, songs: song ? [song] : [] });
  savePlaylists();
  return true;
}
function openPlaylist(list) {
  const body = $("sheetBody");
  openSheet(list.name);
  renderList(body, list.songs, "Add songs with ＋ in the player.");
  body.append(el("button", { className: "setting danger", textContent: "Delete playlist", onclick: () => {
    if (!confirm(`Delete "${list.name}"?`)) return;
    state.playlists = state.playlists.filter((p) => p !== list);
    savePlaylists();
    $("sheet").hidden = true;
  } }));
}
function renderHomeTab() {
  document.querySelectorAll("#homeTabs button").forEach((b) => b.classList.toggle("on", b.dataset.home === state.home));
  $("homeMain").hidden = state.home !== "home";
  $("homeList").hidden = state.home === "home";
  if (state.home === "liked") renderList($("homeList"), state.liked, "Like songs by tapping the heart in the player.");
  if (state.home === "playlists") {
    $("homeList").replaceChildren(
      el("button", { className: "setting", textContent: "＋ New playlist", onclick: () => newPlaylist() }),
      ...state.playlists.map((list) => el("button", {
        className: "setting", textContent: `${list.name} (${list.songs.length})`, onclick: () => openPlaylist(list),
      })));
  }
}
document.querySelectorAll("#homeTabs button").forEach((b) => (b.onclick = () => { state.home = b.dataset.home; renderHomeTab(); }));

/* ---------- sheet: queue and add to playlist ---------- */
function openSheet(title) {
  $("sheetTitle").textContent = title;
  $("sheetBody").replaceChildren();
  $("sheet").hidden = false;
}
$("sheetClose").onclick = () => ($("sheet").hidden = true);
$("sheet").onclick = (e) => { if (e.target === $("sheet")) $("sheet").hidden = true; };
function showQueue() {
  openSheet("Up Next");
  const upcoming = state.queue.slice(state.index);
  renderList($("sheetBody"), upcoming, "Nothing queued.");
  // Keep the same queue when a row is tapped.
  $("sheetBody").querySelectorAll(".song").forEach((row, i) => (row.onclick = () => {
    state.index += i;
    start();
    $("sheet").hidden = true;
  }));
}
function showAddToPlaylist() {
  const song = current();
  openSheet("Add to playlist");
  $("sheetBody").append(
    el("button", { className: "setting", textContent: "＋ New playlist", onclick: () => { if (newPlaylist(song)) $("sheet").hidden = true; } }),
    ...state.playlists.map((list) => el("button", { className: "setting", textContent: list.name, onclick: () => {
      if (!list.songs.some((s) => s.id === song.id)) list.songs.push(song);
      savePlaylists();
      $("sheet").hidden = true;
      toast("Added to " + list.name);
    } })));
}

function setLanguage(lang) {
  state.lang = lang;
  save("lang", lang);
  markLanguage();
  loadHome();
}
function markLanguage() {
  const other = !["Hindi", "English"].includes(state.lang);
  document.querySelectorAll("#chips button, #moreChips button").forEach((b) =>
    b.classList.toggle("on", b.dataset.lang === state.lang || (other && b.dataset.lang === "other")));
  $("moreChips").hidden = !other;
  $("setLang").value = state.lang;
}
document.querySelectorAll("#chips button, #moreChips button").forEach((b) => (b.onclick = () => {
  if (b.dataset.lang === "other") $("moreChips").hidden = !$("moreChips").hidden;
  else setLanguage(b.dataset.lang);
}));

/* ---------- search ---------- */
let searchRequest = 0;
async function search(query) {
  if (!query) return;
  const id = ++searchRequest;
  $("q").value = query;
  renderList($("results"), [], "Searching…");
  try {
    const data = await getJson("/api/search?q=" + encodeURIComponent(query));
    if (id === searchRequest) renderList($("results"), data.songs, "No songs found.");
  } catch (_) {
    if (id === searchRequest) renderList($("results"), [], "Search failed. Try again.");
  }
}
$("searchForm").onsubmit = (e) => { e.preventDefault(); search($("q").value.trim()); $("q").blur(); };
["Romantic", "Punjabi", "Lo-fi", "Party", "Sad songs", "English pop", "Devotional", "Retro", "Workout"]
  .forEach((c) => $("cats").append(el("button", { textContent: c, onclick: () => search(c) })));

/* ---------- me ---------- */
function renderMe() {
  $("pName").textContent = state.profile.name;
  $("pUser").textContent = state.profile.user ? "@" + state.profile.user : "";
  $("avatar").textContent = state.profile.name.charAt(0).toUpperCase();
  $("sLikes").textContent = state.liked.length;
  $("sFollow").textContent = state.follows.length;
  $("sPlayed").textContent = state.played;
  renderShelves();
  renderHomeTab();
  greet();
  document.querySelectorAll("#meTabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === state.tab));
  if (state.tab === "liked") renderList($("meList"), state.liked, "Like songs by tapping the heart in the player.");
  else if (state.tab === "history") renderList($("meList"), state.history, "Songs you listen to will appear here.");
  else {
    $("meList").replaceChildren(...state.follows.map((name) => el("button", {
      className: "song", onclick: () => { show("search"); search(name); },
    }, el("div", { className: "meta" }, el("b", { textContent: name })))));
    if (!state.follows.length) $("meList").append(el("p", { className: "empty", textContent: "Follow artists from the player." }));
  }
}
document.querySelectorAll("#meTabs button").forEach((b) => (b.onclick = () => { state.tab = b.dataset.tab; renderMe(); }));
$("editProfile").onclick = () => {
  const name = prompt("Your display name", state.profile.name);
  if (name === null) return;
  const user = prompt("Username (letters, numbers, _ and .)", state.profile.user);
  state.profile = {
    name: name.trim().slice(0, 30) || "Listener",
    user: (user ?? state.profile.user).replace(/[^a-z0-9_.]/gi, "").slice(0, 20),
  };
  save("profile", state.profile);
  renderMe();
};

/* ---------- player buttons ---------- */
$("like").onclick = () => {
  const song = current();
  const without = state.liked.filter((s) => s.id !== song.id);
  state.liked = without.length === state.liked.length ? [song, ...without] : without;
  save("liked", state.liked);
  window.evaSync?.like(song, state.liked.some((s) => s.id === song.id));
  syncButtons();
  renderMe();
};
$("follow").onclick = () => {
  const name = firstArtist(current());
  state.follows = state.follows.includes(name) ? state.follows.filter((n) => n !== name) : [name, ...state.follows];
  save("follows", state.follows);
  window.evaSync?.follow(name, state.follows.includes(name));
  syncButtons();
  renderMe();
};
$("bigArtist").onclick = () => { $("player").hidden = true; show("search"); search(firstArtist(current())); };
$("play").onclick = $("miniPlay").onclick = toggle;
$("next").onclick = $("miniNext").onclick = next;
$("prev").onclick = prev;
$("miniClose").onclick = () => {
  audio.removeAttribute("src");
  audio.load();
  state.queue = [];
  state.index = -1;
  $("mini").hidden = true;
  $("play").textContent = $("miniPlay").textContent = "▶";
  document.querySelectorAll(".song.on").forEach((r) => r.classList.remove("on"));
};
const seekBy = (seconds) => { if (audio.duration) audio.currentTime = Math.min(Math.max(audio.currentTime + seconds, 0), audio.duration); };
$("back10").onclick = () => seekBy(-10);
$("fwd10").onclick = () => seekBy(10);
$("shuffle").onclick = () => {
  state.shuffle = !state.shuffle;
  $("shuffle").classList.toggle("active", state.shuffle);
  toast(state.shuffle ? "Shuffle on" : "Shuffle off");
};
$("repeat").onclick = () => {
  state.repeat = (state.repeat + 1) % 3;
  $("repeat").classList.toggle("active", state.repeat > 0);
  $("repeat").textContent = state.repeat === 2 ? "🔂" : "🔁";
  toast(["Repeat off", "Repeat all", "Repeat this song"][state.repeat]);
};
$("addList").onclick = showAddToPlaylist;
$("openQueue").onclick = showQueue;
$("sleepButton").onclick = () => {
  openSheet("Sleep timer");
  $("sheetBody").append(...[0, 15, 30, 45, 60, 90].map((m) => el("button", {
    className: "setting", textContent: m ? `${m} minutes` : "Off",
    onclick: () => { setSleep(m); $("sheet").hidden = true; },
  })));
};
$("openPlayer").onclick = () => ($("player").hidden = false);
$("closePlayer").onclick = () => ($("player").hidden = true);

/* ---------- navigation and settings ---------- */
function show(view) {
  if (!$("view-" + view)) view = "music";
  document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== "view-" + view));
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.view === view));
  history.replaceState(null, "", "#" + view);
  scrollTo(0, 0);
}
document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => show(b.dataset.view)));
$("refresh").onclick = () => loadHome(true);
$("setLang").onchange = (e) => setLanguage(e.target.value);
$("setUi").value = state.ui;
$("setUi").onchange = (e) => { state.ui = e.target.value; save("ui", state.ui); applyUiLanguage(); };
$("setQuality").value = state.quality;
$("setQuality").onchange = (e) => { state.quality = Number(e.target.value); save("quality", state.quality); toast("Applies from the next song"); };
let sleepTimer;
function setSleep(minutes) {
  clearTimeout(sleepTimer);
  const reset = () => { $("setSleep").value = "0"; $("sleepLabel").textContent = "Sleep"; };
  reset();
  if (minutes) {
    sleepTimer = setTimeout(() => { audio.pause(); reset(); }, minutes * 60000);
    $("setSleep").value = String(minutes);
    $("sleepLabel").textContent = minutes + " min";
  }
  toast(minutes ? `Music will pause in ${minutes} minutes` : "Sleep timer off");
}
$("setSleep").onchange = (e) => setSleep(Number(e.target.value));
$("share").onclick = async () => {
  const data = { title: "EvaSong", text: "Listen to music on EvaSong 🎧", url: location.origin };
  try {
    if (navigator.share) await navigator.share(data);
    else { await navigator.clipboard.writeText(data.url); toast("Link copied"); }
  } catch (_) {}
};
$("sharePlayer").onclick = $("share").onclick;
$("clearData").onclick = () => {
  if (!confirm("Delete your likes, follows, history and settings from this browser?")) return;
  try { Object.keys(localStorage).filter((k) => k.startsWith("eva_")).forEach((k) => localStorage.removeItem(k)); } catch (_) {}
  location.reload();
};

applyUiLanguage();
markLanguage();
renderMe();
show(location.hash.slice(1));
loadHome();
