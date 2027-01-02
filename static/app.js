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
  played: load("played", 0), lang: load("lang", "All"), ui: load("ui", "en"),
  quality: load("quality", 320), showLyrics: load("showLyrics", true), theme: load("theme", "dark"), accent: load("accent", "pink"), playlists: load("playlists", []), langs: load("langs", ["Hindi", "English"]), stats: load("stats", { artists: {}, skipped: [] }), shuffle: false, repeat: 0, profile: load("profile", { name: "Listener", user: "" }),
  queue: [], index: -1, mix: [], tab: "liked", fails: 0,
};

const HI = {
  radio: "हाल में सुने गानों पर आधारित रेडियो", quick: "आपके लिए झटपट पसंद", bolly: "नए बॉलीवुड गाने", holly: "नए हॉलीवुड गाने",
  addLang: "+ भाषा जोड़ें", playlists: "प्लेलिस्ट", forYou: "आपके लिए कलाकार", recent: "हाल में चलाए गए", favorites: "आपके पसंदीदा", trending: "ट्रेंडिंग", newSongs: "नए गाने",
  getApp: "ऐप डाउनलोड करें", other: "अन्य", refresh: "रीफ़्रेश", edit: "बदलें", likes: "पसंद", following: "फ़ॉलोइंग",
  played: "चलाए गए", likedTab: "पसंदीदा गाने", artistsTab: "कलाकार", historyTab: "इतिहास", settings: "सेटिंग्स",
  musicLang: "गानों की भाषा", appLang: "ऐप की भाषा", quality: "ऑडियो क्वालिटी", sleep: "स्लीप टाइमर",
  install: "वेब ऐप", telegram: "टेलीग्राम से जुड़ें", theme: "थीम", accent: "एक्सेंट रंग", lyrics: "गाने के बोल", shareApp: "वेब ऐप शेयर करें", shareSite: "वेबसाइट शेयर करें", deleteAcc: "अकाउंट मिटाएँ", aboutRow: "जानकारी", gAppearance: "दिखावट", gTimer: "टाइमर", gMore: "अन्य", gWebsite: "वेबसाइट", gAbout: "हमारे बारे में", home: "होम",
  explore: "एक्सप्लोर", guides: "लेख और गाइड", newPlaylist: "नई प्लेलिस्ट", likedMusic: "पसंदीदा संगीत", musicHistory: "सुनने का इतिहास", likedArtists: "फ़ॉलो किए कलाकार", installPage: "ऐप इंस्टॉल करें", moods: "मूड और शैली", topArtists: "लोकप्रिय कलाकार",
  search: "खोजें", library: "लाइब्रेरी", about: "FreeSong: गाने खोजें और सुनें।",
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
    row.onclick = () => playFrom(songs, i, !["meList", "sheetBody", "artistSongs"].includes(box.id));
    box.append(row);
  });
}

/* ---------- playback ---------- */
function streamUrl(song) {
  const sorted = [...song.urls].sort((a, b) => a.kbps - b.kbps);
  return (sorted.filter((u) => u.kbps <= state.quality).pop() || sorted[0]).url;
}
/* A weak network can freeze a song. Reload it where it stopped; from the second try use a smaller file. */
let retries = 0;
let stallTimer = null;
let waitingForNet = false;
const clearStall = () => clearTimeout(stallTimer);
function recover() {
  clearStall();
  const song = current();
  if (!song) return true;
  if (!navigator.onLine) {
    waitingForNet = true;
    toast("No internet. The song will continue when it's back.");
    return true;
  }
  if (retries >= 3) return false;
  retries++;
  const at = audio.currentTime;
  const smaller = [...song.urls].sort((a, b) => a.kbps - b.kbps)
    .filter((u) => u.kbps < Math.min(state.quality, 160)).pop();
  audio.src = retries > 1 && smaller ? smaller.url : streamUrl(song);
  audio.currentTime = at;
  audio.play().catch(() => {});
  return true;
}
/* What the listener really does: finished-ish plays raise an artist, quick skips lower it. */
let nowPlaying = null;
let counted = false;
let newListens = 0;
const label = (s) => `${s.title} - ${firstArtist(s)}`;
function score(song, points) {
  const name = firstArtist(song);
  state.stats.artists[name] = (state.stats.artists[name] || 0) + points;
  save("stats", state.stats);
}
const topArtists = () => Object.entries(state.stats.artists).filter(([, v]) => v > 0)
  .sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name]) => name);
function noteSkip() {
  if (!nowPlaying || counted || audio.error || audio.currentTime <= 0 || audio.currentTime >= 20) return;
  state.stats.skipped = [label(nowPlaying), ...state.stats.skipped.filter((s) => s !== label(nowPlaying))].slice(0, 30);
  score(nowPlaying, -1);
}
function noteListen() {
  if (counted || !nowPlaying || audio.currentTime < Math.min(30, (audio.duration || 60) / 2)) return;
  counted = true;
  newListens++;
  state.stats.skipped = state.stats.skipped.filter((s) => s !== label(nowPlaying));
  score(nowPlaying, 2);
}
/* Up Next works like the app: it never runs out, and a song heard to 80% brings related ones. */
let relatedOn = true;
let relatedFor = null;
let topUpJob = null;
/* One song is listed under many ids (single, album, "From …" versions), so compare names too. */
const songKey = (s) => (s.title.replace(/\(.*?\)|\[.*?\]|\s[-–|]\s.*$/g, "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "") || s.id);
function unique(songs, taken = []) {
  const seen = new Set(taken.flatMap((s) => [s.id, songKey(s)]));
  return songs.filter((s) => {
    if (seen.has(s.id) || seen.has(songKey(s))) return false;
    seen.add(s.id).add(songKey(s));
    return true;
  });
}
/* Songs added automatically: not queued, not skipped and, while there are others, not just heard. */
function freshOnly(songs) {
  const wanted = songs.filter((s) => !state.stats.skipped.includes(label(s)));
  const unheard = unique(wanted, [...state.queue, ...state.history]);
  return unheard.length ? unheard : unique(wanted, state.queue);
}
function topUp() {
  topUpJob ||= songsFor((l) => "/api/upnext?language=" + encodeURIComponent(l))
    .then((data) => {
      if (!state.queue.length) return 0; // the player was closed meanwhile
      const more = freshOnly(data.songs);
      state.queue.push(...more);
      return more.length;
    })
    .finally(() => (topUpJob = null));
  return topUpJob;
}
const languageOf = (song) => (state.lang !== "All" ? state.lang : song.language === "english" ? "English" : "Hindi");
async function addRelated() {
  const song = current();
  if (!relatedOn || !song || relatedFor === song.id || !audio.duration || audio.currentTime < audio.duration * 0.8) return;
  relatedFor = song.id;
  const query = new URLSearchParams({ artist: song.artist, album: song.album || "", language: languageOf(song) });
  try {
    const data = await getJson(`/api/related/${encodeURIComponent(song.id)}?${query}`);
    if (current()?.id === song.id) state.queue.splice(state.index + 1, 0, ...freshOnly(data.songs).slice(0, 6));
  } catch (_) {}
}
function playFrom(list, index, related = true) {
  relatedOn = related;
  const picked = list[index];
  // The listener's own lists play as saved; suggested lists drop second copies of a song.
  state.queue = related ? [...unique(list.slice(0, index), [picked]), picked, ...unique(list.slice(index + 1), [picked, ...list.slice(0, index)])] : [...list];
  state.index = state.queue.indexOf(picked);
  state.fails = 0;
  start();
}
function start() {
  const song = current();
  if (!song) return;
  noteSkip();
  nowPlaying = song;
  counted = false;
  retries = 0;
  waitingForNet = false;
  clearStall();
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
  loadLyrics(song);
  updateNotification();
  if (state.repeat !== 1 && state.queue.length - state.index < 15) topUp().catch(() => {});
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
  // End of the queue: get more songs.
  try {
    await topUp();
    if (state.index >= state.queue.length - 1) return toast("No more songs right now");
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
audio.addEventListener("waiting", () => {
  clearStall();
  stallTimer = setTimeout(() => { if (!audio.paused) recover(); }, 8000);
});
["playing", "pause", "timeupdate"].forEach((type) => audio.addEventListener(type, clearStall));
window.addEventListener("online", () => {
  if (!waitingForNet) return;
  waitingForNet = false;
  recover();
});
audio.onerror = () => {
  if (recover()) return;
  if (++state.fails > 3) return toast("Can't play songs right now");
  toast("This song didn't load, skipping");
  next();
};
audio.ontimeupdate = () => {
  addRelated();
  syncLyrics();
  noteListen();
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

/* ---------- lyrics (subtitles), like the app ---------- */
let lyrics = [];
let lyricsId = null;
let lyricsChoice = null; // null = show by itself after 2 seconds of playing
let lyricIndex = -1;
function showLyrics(on) {
  if ($("art").classList.contains("subs") === on) return;
  $("art").classList.toggle("subs", on);
  $("lyricsToggle").textContent = on ? "Poster" : "Lyrics";
  if (on) { lyricIndex = -1; syncLyrics(); }
}
async function loadLyrics(song) {
  if (lyricsId === song.id) return;
  lyricsId = song.id;
  lyrics = [];
  lyricsChoice = null;
  showLyrics(false);
  $("lyrics").replaceChildren();
  $("lyricsToggle").hidden = true;
  if (!state.showLyrics) { lyricsId = null; return; }
  let lines = [];
  try { lines = (await getJson("/api/lyrics/" + encodeURIComponent(song.id))).lines; }
  catch (_) { if (lyricsId === song.id) lyricsId = null; return; } // try again next time
  if (lyricsId !== song.id || !state.showLyrics || !lines.length) return;
  lyrics = lines;
  lyricIndex = -1;
  $("lyrics").replaceChildren(...lines.map((line) => {
    const row = el("p", { textContent: line.text || "\u00a0" });
    if (line.t !== null) row.onclick = () => { audio.currentTime = line.t / 1000; };
    return row;
  }));
  $("lyrics").classList.toggle("plain", !lines.some((l) => l.t !== null));
  $("lyrics").scrollTop = 0;
  $("lyricsToggle").hidden = false;
  $("lyricsToggle").textContent = "Lyrics";
}
function syncLyrics() {
  if (!lyrics.length) return;
  if (lyricsChoice === null && audio.currentTime >= 2 && !$("art").classList.contains("subs")) return showLyrics(true);
  const now = audio.currentTime * 1000 + 300;
  let index = -1;
  lyrics.forEach((line, i) => { if (line.t !== null && line.t <= now) index = i; });
  if (index === lyricIndex || $("player").hidden) return;
  lyricIndex = index;
  const box = $("lyrics");
  [...box.children].forEach((row, i) => row.classList.toggle("now", i === index));
  if (index >= 0) box.scrollTo({ top: box.children[index].offsetTop - box.clientHeight * 0.35, behavior: "smooth" });
}
$("lyricsToggle").onclick = () => {
  lyricsChoice = !$("art").classList.contains("subs");
  showLyrics(lyricsChoice);
};

/* ---------- home ---------- */
async function getJson(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(res.status);
  return res.json();
}
/* "All" means Hindi and English together, taking one song from each in turn. */
const mixLangs = () => (state.lang === "All" ? state.langs.slice(0, 4) : [state.lang]);
async function combined(jobs) {
  const results = await Promise.allSettled(jobs);
  const done = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
  if (!done.length) throw results[0].reason;
  const songs = [];
  for (let i = 0; done.some((d) => i < d.songs.length); i++) {
    for (const d of done) if (d.songs[i]) songs.push(d.songs[i]);
  }
  return { ...done[0], songs: [...new Map(songs.map((s) => [s.id, s])).values()] };
}
const songsFor = (url, langs = mixLangs()) => combined(langs.map((l) => getJson(url(l))));
const suggest = (refresh = false) => combined(mixLangs().map((l) => suggestFor(l, refresh)));
function suggestFor(language, refresh) {
  return getJson("/api/suggest", {
    signal: AbortSignal.timeout(15000),
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      language, refresh, liked: state.liked.slice(0, 20).map(label),
      recent: state.history.slice(0, 20).map(label), skipped: state.stats.skipped.slice(0, 20),
      artists: [...new Set([...topArtists(), ...state.follows])].slice(0, 10),
    }),
  }).then((data) => {
    if (!data.songs.length) throw new Error("empty");
    return data;
  }).catch(() => getJson("/api/trending?language=" + encodeURIComponent(language), { signal: AbortSignal.timeout(20000) })
    .then((data) => ({ ...data, source: "mix" })))
    .then((data) => ({ ...data, songs: data.songs.filter((s) => !state.stats.skipped.includes(label(s))) }));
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
const photos = new Map();
function artistPhoto(name) {
  if (!photos.has(name)) {
    photos.set(name, getJson("/api/artist-photo?name=" + encodeURIComponent(name))
      .then((data) => data.image)
      .catch(() => { photos.delete(name); return ""; }));
  }
  return photos.get(name);
}
function artistCircle(name) {
  const face = el("i", { textContent: name.charAt(0).toUpperCase() });
  artistPhoto(name).then((image) => {
    if (image) face.replaceChildren(el("img", { src: image, alt: "" }));
  });
  return el("button", { className: "artist", onclick: () => openArtist(name) }, face, el("span", { textContent: name }));
}
/* A radio station starts with one song and continues with songs related to it. */
async function playRadio(song) {
  playFrom([song], 0);
  relatedFor = song.id; // its related songs are added here, not a second time at 80%
  const query = new URLSearchParams({ artist: song.artist, album: song.album || "", language: languageOf(song) });
  try {
    const data = await getJson(`/api/related/${encodeURIComponent(song.id)}?${query}`);
    if (current()?.id === song.id) state.queue.splice(state.index + 1, 0, ...freshOnly(data.songs));
  } catch (_) {}
}
function renderRadio() {
  const seeds = [...new Map(state.history.map((s) => [firstArtist(s), s])).values()].slice(0, 10);
  $("radioRow").replaceChildren(...seeds.map((song) => el("button", { className: "card song", onclick: () => playRadio(song) },
    el("img", { src: song.image, alt: "", loading: "lazy" }),
    el("b", { textContent: firstArtist(song) + " Radio" }), el("span", { textContent: "From " + song.title }))));
  $("radioBox").hidden = !seeds.length;
}
/* Quick picks: liked and earlier played songs first, filled up with trending ones. */
let trendingPicks = [];
function renderQuick() {
  const picks = unique([...state.liked, ...state.history.slice(3), ...trendingPicks]).slice(0, 6);
  if (picks.length) renderList($("quickList"), picks, "");
  $("quickBox").hidden = !picks.length;
}
function renderShelves() {
  renderRadio();
  renderQuick();
  const artists = [...new Set([...state.follows, ...state.history.map(firstArtist), ...state.liked.map(firstArtist)])].slice(0, 10);
  $("artistRow").replaceChildren(...artists.map(artistCircle));
  renderCards($("recentRow"), state.history.slice(0, 15));
  renderCards($("favRow"), state.liked.slice(0, 30));
  $("artistBox").hidden = !artists.length;
  $("recentBox").hidden = !state.history.length;
  $("favBox").hidden = !state.liked.length;
}
let homeRequest = 0;
async function loadShelves(id) {
  // Hindi and English new songs have their own shelves, so "New Releases" is only for other languages.
  const other = !["All", "Hindi", "English"].includes(state.lang);
  $("newBox").hidden = !other;
  trendingPicks = [];
  for (const [box, url, langs] of [["trendRow", (l) => "/api/search?q=" + encodeURIComponent(`Top ${l} songs`)],
    ["bollyRow", () => "/api/new?language=Hindi", ["Hindi"]], ["hollyRow", () => "/api/new?language=English", ["English"]],
    ...(other ? [["newList", (l) => "/api/new?language=" + encodeURIComponent(l)]] : [])]) {
    renderCards($(box), [], "Loading…");
    songsFor(url, langs)
      .then((data) => {
        if (id !== homeRequest) return;
        renderCards($(box), data.songs.slice(0, 12), "No songs found.");
        if (box === "trendRow") { trendingPicks = data.songs.slice(0, 12); renderQuick(); }
      })
      .catch(() => { if (id === homeRequest) renderCards($(box), [], "Couldn't load songs."); });
  }
}
async function loadSuggestions(id, refresh) {
  newListens = 0;
  renderCards($("mix"), [], "Finding songs for you…");
  renderAi("Finding songs for you…");
  try {
    const data = await suggest(refresh);
    if (id !== homeRequest) return; // the language changed meanwhile
    state.mix = data.songs;
    $("mixTitle").textContent = data.source === "mix" ? (state.lang === "All" ? mixLangs().join(" + ") + " mix" : `${state.lang} mix`) : "Suggested for You";
    renderCards($("mix"), state.mix, "No songs found. Tap Refresh to try again.");
    renderAi();
  } catch (_) {
    if (id !== homeRequest) return;
    renderCards($("mix"), [], "Couldn't load songs. Tap Refresh to try again.");
    renderAi("Couldn't load suggestions. Tap ⟳ to try again.");
  }
}
function loadHome() {
  const id = ++homeRequest;
  loadShelves(id);
  loadSuggestions(id, false);
}
function greet() {
  const hour = new Date().getHours();
  $("greetWord").textContent = hour >= 5 && hour < 12 ? "Morning" : hour >= 12 && hour < 17 ? "Afternoon" : hour >= 17 && hour < 21 ? "Evening" : "Night";
  const name = state.profile.name === "Listener" ? "" : state.profile.name.split(" ")[0] + ", ";
  $("greetSub").textContent = name ? name + "what do you want to listen to?" : "What do you want to listen to?";
}

/* ---------- playlists ---------- */
function savePlaylists() { save("playlists", state.playlists); renderMe(); }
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
/* ---------- sheet: queue and add to playlist ---------- */
function openSheet(title) {
  $("sheetTitle").textContent = title;
  $("sheetBody").replaceChildren();
  $("sheet").hidden = false;
}
$("sheetClose").onclick = () => ($("sheet").hidden = true);
$("sheet").onclick = (e) => { if (e.target === $("sheet")) $("sheet").hidden = true; };
async function showQueue() {
  openSheet("Up Next");
  if (state.repeat !== 1 && state.queue.length - state.index < 15) {
    renderList($("sheetBody"), [], "Finding more songs…");
    await topUp().catch(() => {});
    if ($("sheet").hidden || $("sheetTitle").textContent !== "Up Next") return;
  }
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
  if (state.lang !== "All" && !state.langs.includes(state.lang)) state.langs.push(state.lang);
  save("langs", state.langs);
  $("chips").replaceChildren(
    ...["All", ...state.langs].map((l) => el("button", { textContent: l, className: l === state.lang ? "on" : "", onclick: () => setLanguage(l) })),
    el("button", { textContent: state.ui === "hi" ? HI.addLang : "+ Add Language", onclick: showAddLanguage }));
  $("setLang").value = state.lang;
}
function showAddLanguage() {
  openSheet("Add Language");
  const all = [...$("setLang").options].map((o) => o.value).filter((l) => l !== "All");
  const rows = all.filter((l) => !state.langs.includes(l)).map((l) => el("button", {
    className: "setting", textContent: "＋ " + l,
    onclick: () => { $("sheet").hidden = true; setLanguage(l); },
  }));
  const removable = state.langs.filter((l) => !["Hindi", "English"].includes(l)).map((l) => el("button", {
    className: "setting danger", textContent: "Remove " + l,
    onclick: () => {
      $("sheet").hidden = true;
      state.langs = state.langs.filter((x) => x !== l);
      if (state.lang === l) setLanguage("Hindi"); else markLanguage();
    },
  }));
  $("sheetBody").append(...rows, ...removable);
}

/* ---------- like button in notifications ---------- */
let likeNotify = load("likeNotify", false);
const canNotify = () => "serviceWorker" in navigator && "Notification" in window && Notification.permission === "granted";
async function updateNotification() {
  if (!("serviceWorker" in navigator)) return;
  try {
    const worker = await navigator.serviceWorker.ready;
    const song = current();
    if (!likeNotify || !song || !canNotify()) {
      (await worker.getNotifications({ tag: "eva-like" })).forEach((n) => n.close());
      return;
    }
    const liked = state.liked.some((s) => s.id === song.id);
    await worker.showNotification(song.title, {
      tag: "eva-like", body: song.artist, icon: "/static/icon-192.png", silent: true,
      data: { id: song.id }, actions: [{ action: "like", title: liked ? "♥ Liked" : "♡ Like" }],
    });
  } catch (error) { console.warn(error); }
}
function drawLikeNotify() {
  $("likeNotify").textContent = likeNotify && canNotify() ? "On" : "Off";
}
$("likeNotifyRow").onclick = async () => {
  if (!("Notification" in window) || !("serviceWorker" in navigator)) return toast("This browser doesn't support it");
  if (likeNotify && canNotify()) likeNotify = false;
  else {
    likeNotify = (await Notification.requestPermission()) === "granted";
    if (!likeNotify) toast("Allow notifications for this site in your browser settings");
  }
  save("likeNotify", likeNotify);
  drawLikeNotify();
  updateNotification();
};
navigator.serviceWorker?.addEventListener("message", (e) => {
  if (e.data?.type === "like" && current()?.id === e.data.id) $("like").onclick();
});
navigator.serviceWorker?.startMessages();
drawLikeNotify();

/* ---------- search (like the app's Explore screen) ---------- */
async function openArtist(name) {
  const artist = (name || "").trim();
  if (!artist) return;
  $("artistName").textContent = artist;
  $("artistBio").textContent = "Popular songs and releases";
  $("artistPhoto").src = "";
  $("artistPhoto").alt = artist + " profile picture";
  $("artistFollow").textContent = state.follows.includes(artist) ? "Following" : "Follow";
  renderList($("artistSongs"), [], "Loading artist songs…");
  show("artist");
  const id = ++artistRequest;
  try {
    const data = await getJson("/api/search?q=" + encodeURIComponent(artist));
    if (id !== artistRequest) return;
    const songs = data.songs.filter((song) => song.artist.toLowerCase().includes(artist.toLowerCase()));
    const popular = songs.length ? songs : data.songs;
    const photo = (await artistPhoto(artist)) || popular[0]?.image;
    if (id !== artistRequest) return;
    if (photo) $("artistPhoto").src = photo;
    $("artistBio").textContent = popular.length ? popular.length + " tracks found" : "Artist music";
    renderList($("artistSongs"), popular, "No songs found for this artist.");
  } catch (_) {
    renderList($("artistSongs"), [], "Couldn't load artist songs.");
  }
}
let artistRequest = 0;
$("artistBack").onclick = () => show("music");
$("artistFollow").onclick = () => {
  const name = $("artistName").textContent;
  if (!name) return;
  const following = state.follows.includes(name);
  state.follows = following ? state.follows.filter((n) => n !== name) : [name, ...state.follows];
  save("follows", state.follows);
  $("artistFollow").textContent = following ? "Follow" : "Following";
  renderMe();
  toast(following ? "Unfollowed " + name : "Following " + name);
};
let searchRequest = 0;
function renderAi(message) {
  if (message) renderList($("searchAi"), [], message);
  else renderList($("searchAi"), state.mix.slice(0, 12), "No suggestions right now. Tap ⟳ to try again.");
}
let trendLang = null;
async function loadTrending() {
  const lang = state.lang;
  if (trendLang === lang) return;
  trendLang = lang;
  renderList($("trendList"), [], "Loading…");
  try {
    const data = await songsFor((l) => "/api/trending?language=" + encodeURIComponent(l));
    if (trendLang !== lang) return;
    if (!data.songs.length) trendLang = null; // try again next time
    renderList($("trendList"), data.songs, "No trending songs right now.");
    $("trendList").querySelectorAll(".song").forEach((row, i) => row.prepend(el("b", { className: "rank", textContent: i + 1 })));
  } catch (_) {
    if (trendLang !== lang) return;
    trendLang = null;
    renderList($("trendList"), [], "Couldn't load trending songs.");
  }
}
function showExplore() {
  searchRequest++;
  clearTimeout(typing);
  $("explore").hidden = false;
  $("found").hidden = true;
  document.querySelectorAll("#cats button").forEach((b) => b.classList.remove("on"));
}
function showArtists(artists) {
  $("resultArtists").replaceChildren(...artists.slice(0, 10).map((a) => {
    if (a.image) photos.set(a.name, Promise.resolve(a.image));
    return artistCircle(a.name);
  }));
  $("artistFound").hidden = !artists.length;
}
let typing;
async function search(query) {
  if (!query) return showExplore();
  clearTimeout(typing);
  const id = ++searchRequest;
  $("q").value = query;
  $("explore").hidden = true;
  $("found").hidden = false;
  $("foundTitle").textContent = `Songs for "${query}"`;
  $("artistFound").hidden = true;
  document.querySelectorAll("#cats button").forEach((b) => b.classList.toggle("on", b.textContent === query));
  renderList($("results"), [], "Searching…");
  const q = encodeURIComponent(query);
  const artists = getJson("/api/artists?q=" + q).then((d) => d.artists).catch(() => []);
  try {
    const { songs } = await getJson("/api/search?q=" + q);
    if (id !== searchRequest) return;
    renderList($("results"), songs, "No matching songs found.");
    const found = await artists;
    if (id !== searchRequest) return;
    showArtists(found.length ? found : [...new Set(songs.map(firstArtist))].map((name) => ({ name })));
  } catch (_) {
    if (id === searchRequest) renderList($("results"), [], "Search failed. Try again.");
  }
}
$("q").onfocus = () => { if ($("view-search").hidden) show("search"); };
$("searchForm").onsubmit = (e) => { e.preventDefault(); search($("q").value.trim()); $("q").blur(); };
// Search while typing, after a short pause (same 400 ms as the app).
$("q").oninput = () => {
  clearTimeout(typing);
  const query = $("q").value.trim();
  if (!query) return showExplore();
  typing = setTimeout(() => search(query), 400);
};
$("aiRefresh").onclick = () => loadSuggestions(++homeRequest, true);
["Romantic", "Punjabi", "Lo-fi", "Party", "Sad songs", "English pop", "Devotional", "Retro", "Workout"]
  .forEach((c) => $("cats").append(el("button", { textContent: c, onclick: () => search(c) })));

/* ---------- me ---------- */
function renderMe() {
  $("nLiked").textContent = state.liked.length;
  $("nLists").textContent = state.playlists.length;
  $("nHistory").textContent = state.history.length;
  $("nArtists").textContent = state.follows.length;
  $("meActions").hidden = !libSongs().length;
  $("drawerLikes").textContent = `${state.liked.length} ${state.liked.length === 1 ? "song" : "songs"}`;
  $("drawerLists").replaceChildren(...state.playlists.map((list) => el("button", {
    className: "d-item", textContent: `${list.name} (${list.songs.length})`,
    onclick: () => { setDrawer(false); openPlaylist(list); },
  })));
  renderShelves();
  greet();
  document.querySelectorAll("#meTabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === state.tab));
  if (state.tab === "liked") renderList($("meList"), state.liked, "Like songs by tapping the heart in the player.");
  else if (state.tab === "playlists") {
    $("meList").replaceChildren(
      el("button", { className: "setting", textContent: "＋ New playlist", onclick: () => newPlaylist() }),
      ...state.playlists.map((list) => el("button", {
        className: "setting", textContent: `${list.name} (${list.songs.length})`, onclick: () => openPlaylist(list),
      })));
  }
  else if (state.tab === "history") renderList($("meList"), state.history, "Songs you listen to will appear here.");
  else {
    $("meList").replaceChildren(...state.follows.map((name) => {
      const row = el("button", { className: "song", onclick: () => openArtist(name) },
        el("div", { className: "meta" }, el("b", { textContent: name })));
      artistPhoto(name).then((image) => { if (image) row.prepend(el("img", { src: image, alt: "" })); });
      return row;
    }));
    if (!state.follows.length) $("meList").append(el("p", { className: "empty", textContent: "Follow artists from the player." }));
  }
}
document.querySelectorAll("#meTabs button").forEach((b) => (b.onclick = () => { state.tab = b.dataset.tab; renderMe(); }));
const libSongs = () => (state.tab === "liked" ? state.liked : state.tab === "history" ? state.history : []);
$("mePlay").onclick = () => { const songs = [...libSongs()]; if (songs.length) playFrom(songs, 0, false); };
$("meShuffle").onclick = () => {
  const songs = [...libSongs()].sort(() => Math.random() - 0.5);
  if (songs.length) playFrom(songs, 0, false);
};

/* ---------- player buttons ---------- */
$("like").onclick = () => {
  const song = current();
  if (!song) return;
  const without = state.liked.filter((s) => s.id !== song.id);
  const liked = without.length === state.liked.length;
  state.liked = liked ? [song, ...without] : without;
  save("liked", state.liked);
  updateNotification();
  syncButtons();
  renderMe();
  toast(liked ? "♥ Added to your liked songs" : "Removed from liked songs");
};
$("follow").onclick = () => {
  const name = firstArtist(current());
  state.follows = state.follows.includes(name) ? state.follows.filter((n) => n !== name) : [name, ...state.follows];
  save("follows", state.follows);
  syncButtons();
  renderMe();
};
$("bigArtist").onclick = () => { $("player").hidden = true; openArtist(firstArtist(current())); };
$("play").onclick = $("miniPlay").onclick = toggle;
$("next").onclick = $("miniNext").onclick = next;
$("prev").onclick = prev;
$("miniClose").onclick = () => {
  audio.removeAttribute("src");
  audio.load();
  state.queue = [];
  state.index = -1;
  $("mini").hidden = true;
  updateNotification();
  $("play").textContent = $("miniPlay").textContent = "▶";
  document.querySelectorAll(".song.on").forEach((r) => r.classList.remove("on"));
};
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
$("openPlayer").onclick = $("miniImg").onclick = () => { $("player").hidden = false; lyricIndex = -1; syncLyrics(); };
$("closePlayer").onclick = () => ($("player").hidden = true);

/* ---------- navigation and settings ---------- */
function show(view) {
  if (!$("view-" + view)) view = "music";
  document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== "view-" + view));
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.view === view));
  history.replaceState(null, "", "#" + view);
  markDrawer(view);
  scrollTo(0, 0);
  if (view === "music" && newListens >= 3) loadSuggestions(homeRequest, false);
  if (view === "search") loadTrending();
  if (view === "explore") loadExplore();
}
document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => show(b.dataset.view)));
$("refresh").onclick = () => loadSuggestions(++homeRequest, true);
$("setLang").onchange = (e) => setLanguage(e.target.value);
$("setUi").value = state.ui;
$("setUi").onchange = (e) => { state.ui = e.target.value; save("ui", state.ui); applyUiLanguage(); markLanguage(); };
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
  const data = { title: "FreeSong", text: "Listen to music on FreeSong 🎧", url: location.origin };
  try {
    if (navigator.share) await navigator.share(data);
    else { await navigator.clipboard.writeText(data.url); toast("Link copied"); }
  } catch (_) {}
};
$("sharePlayer").onclick = $("share").onclick;
function applyLook() {
  document.documentElement.dataset.theme = state.theme;
  document.documentElement.dataset.accent = state.accent;
}
applyLook();
for (const [id, key] of [["setTheme", "theme"], ["setAccent", "accent"]]) {
  $(id).value = state[key];
  $(id).onchange = (e) => { state[key] = e.target.value; save(key, state[key]); applyLook(); };
}
$("setLyrics").checked = state.showLyrics;
$("setLyrics").onchange = (e) => {
  state.showLyrics = e.target.checked;
  save("showLyrics", state.showLyrics);
  lyricsId = null;
  lyrics = [];
  showLyrics(false);
  $("lyricsToggle").hidden = true;
  if (current()) loadLyrics(current());
};
$("shareSite").onclick = $("share").onclick;
$("aboutSite").onclick = () => {
  openSheet("About FreeSong");
  $("sheetBody").append(
    el("p", { className: "muted", textContent: "FreeSong is a web music player. Search, listen, like songs and follow artists. It does not host or upload audio files." }),
    el("a", { className: "setting", href: "/legal", textContent: "Disclaimer, privacy and terms" }));
};
// Nothing is stored per account on the server, so this clears the browser (including the sign-in).
$("deleteAccount").onclick = () => {
  if (!confirm("Delete your likes, follows, history and settings from this browser?")) return;
  try { Object.keys(localStorage).filter((k) => k.startsWith("eva_")).forEach((k) => localStorage.removeItem(k)); } catch (_) {}
  location.reload();
};

/* ---------- side menu ---------- */
// Highlights the menu entry for the page on screen.
function markDrawer(view) {
  document.querySelectorAll("#drawer [data-go]").forEach((b) => b.classList.toggle("on",
    b.dataset.go === view && (view !== "me" || b.dataset.tab === state.tab)));
}
function setDrawer(open) {
  $("drawer").hidden = !open;
  $("menuButton").setAttribute("aria-expanded", String(open));
  document.body.style.overflow = open ? "hidden" : "";
}
$("menuButton").onclick = () => {
  markDrawer(document.querySelector(".view:not([hidden])").id.slice(5));
  setDrawer(true);
};
$("drawerNew").onclick = () => newPlaylist();
$("drawerClose").onclick = () => setDrawer(false);
$("drawer").onclick = (e) => { if (e.target === $("drawer")) setDrawer(false); };
document.addEventListener("keydown", (e) => { if (e.key === "Escape") setDrawer(false); });
document.querySelectorAll("#drawer [data-go]").forEach((b) => (b.onclick = () => {
  setDrawer(false);
  if (b.dataset.tab) { state.tab = b.dataset.tab; renderMe(); }
  show(b.dataset.go);
}));

/* ---------- explore ---------- */
[["Romantic", "#c2185b"], ["Party", "#6a1b9a"], ["Sad", "#283593"], ["Lo-fi", "#00695c"], ["Workout", "#d84315"],
  ["Devotional", "#a66300"], ["Retro", "#5d4037"], ["Punjabi", "#2e7d32"]].forEach(([mood, color]) => {
  const tile = el("button", { textContent: mood, onclick: () => {
    show("search");
    search(mood === "Punjabi" ? "Punjabi songs" : state.lang === "All" ? `${mood} songs` : `${state.lang} ${mood} songs`);
  } });
  tile.style.background = color;
  $("moods").append(tile);
});
let exploreLang = null;
async function loadExplore() {
  const lang = state.lang;
  if (exploreLang === lang) return;
  exploreLang = lang;
  renderCards($("exploreNew"), [], "Loading…");
  renderList($("exploreTrend"), [], "Loading…");
  $("exploreArtists").replaceChildren();
  const retry = () => { if (exploreLang === lang) exploreLang = null; };
  songsFor((l) => "/api/new?language=" + encodeURIComponent(l))
    .then((d) => { if (lang === state.lang) renderCards($("exploreNew"), d.songs, "No new songs right now."); })
    .catch(() => { retry(); renderCards($("exploreNew"), [], "Couldn't load songs."); });
  songsFor((l) => "/api/trending?language=" + encodeURIComponent(l))
    .then((d) => {
      if (lang !== state.lang) return;
      renderList($("exploreTrend"), d.songs.slice(0, 15), "No trending songs right now.");
      $("exploreArtists").replaceChildren(...[...new Set(d.songs.map(firstArtist))].slice(0, 12).map(artistCircle));
    })
    .catch(() => { retry(); renderList($("exploreTrend"), [], "Couldn't load songs."); });
}

/* ---------- Gmail sign-in (Google Identity Services) ---------- */
const clientId = document.body.dataset.google;
let user = load("google", null);
let gsiJob = null;
function loadGsi() {
  gsiJob ||= new Promise((resolve, reject) => {
    document.head.append(el("script", { src: "https://accounts.google.com/gsi/client", onload: resolve,
      onerror: () => { gsiJob = null; reject(); } }));
  }).then(() => google.accounts.id.initialize({ client_id: clientId, callback: signedIn }));
  return gsiJob;
}
function drawAccount() {
  if (!user) return;
  $("account").replaceChildren(user.picture
    ? el("img", { src: user.picture, alt: "", referrerPolicy: "no-referrer" })
    : el("b", { textContent: user.name.charAt(0).toUpperCase() }));
  $("account").setAttribute("aria-label", "Your account");
}
async function signedIn({ credential }) {
  try {
    user = await getJson("/api/login", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential }) });
  } catch (_) { return toast("Sign-in failed. Try again."); }
  save("google", user);
  if (state.profile.name === "Listener") {
    state.profile.name = user.name.slice(0, 30);
    save("profile", state.profile);
  }
  drawAccount();
  renderMe();
  $("sheet").hidden = true;
  toast("Signed in as " + user.email);
}
function signOut() {
  try { localStorage.removeItem("eva_google"); } catch (_) {}
  window.google?.accounts.id.disableAutoSelect();
  location.reload();
}
function openLibrary(tab) {
  $("sheet").hidden = true;
  $("player").hidden = true;
  state.tab = tab;
  renderMe();
  show("me");
}
function editUsername() {
  const answer = prompt("Username (3-20 letters, numbers, _ or .)", state.profile.user);
  if (answer === null) return;
  const name = answer.trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_.]{3,20}$/.test(name)) return toast("Use 3-20 letters, numbers, _ or .");
  state.profile.user = name;
  save("profile", state.profile);
  $("account").onclick();
}
function accountDetails() {
  const stat = (number, text, tab) => el("button", { onclick: () => openLibrary(tab) },
    el("b", { textContent: number }), el("span", { textContent: text }));
  const row = (text, value, onclick) => el("button", { className: "setting", onclick },
    el("span", { textContent: text }), el("em", { textContent: value + " ›" }));
  return el("div", { className: "auth-details" },
    el("div", { className: "auth-stats" }, stat(state.liked.length, "Liked", "liked"),
      stat(state.follows.length, "Following", "artists"), stat(state.played, "Played", "history")),
    row("Username", state.profile.user ? "@" + state.profile.user.replace(/^@/, "") : "Add", editUsername),
    row("♥ Liked songs", state.liked.length, () => openLibrary("liked")));
}
const logo = () => el("img", { className: "auth-logo", src: "/static/logo.png", alt: "" });
$("account").onclick = async () => {
  openSheet(user ? "Your account" : "");
  const body = $("sheetBody");
  const view = el("div", { className: "auth" });
  body.append(view);
  if (user) {
    const initial = el("b", { className: "auth-photo", textContent: user.name.charAt(0).toUpperCase() });
    view.append(
      user.picture ? el("img", { className: "auth-photo", src: user.picture, alt: "", referrerPolicy: "no-referrer", onerror: (e) => e.target.replaceWith(initial) }) : initial,
      el("h3", { textContent: user.name }), el("p", { className: "muted", textContent: user.email }),
      accountDetails(),
      el("button", { className: "auth-out", textContent: "Sign out", onclick: signOut }),
      el("button", { className: "auth-delete", textContent: "Delete account", onclick: () => $("deleteAccount").onclick() }),
      el("p", { className: "auth-legal", textContent: "Likes and username are saved in this browser only." }));
    return;
  }
  const box = el("div", { className: "gbox" });
  const legal = el("p", { className: "auth-legal" }, "By signing in you agree to our ",
    el("a", { href: "/legal#terms", textContent: "Terms of Use" }), " and ",
    el("a", { href: "/legal#privacy", textContent: "Privacy Policy" }), ".");
  view.append(logo(), el("h3", { textContent: "Welcome to FreeSong" }),
    el("p", { className: "muted", textContent: "Sign in with Google to personalise your profile." }),
    box, el("button", { className: "auth-skip", textContent: "Continue without signing in", onclick: () => ($("sheet").hidden = true) }), legal);
  if (!clientId) return (box.textContent = "Gmail sign-in isn't set up yet.");
  box.textContent = "Loading…";
  try {
    await loadGsi();
    box.textContent = "";
    google.accounts.id.renderButton(box, { theme: "filled_black", size: "large", shape: "pill", text: "continue_with",
      width: Math.min(320, box.clientWidth || 280) });
  } catch (_) { box.textContent = "Couldn't reach Google. Check your connection."; }
};
drawAccount();

applyUiLanguage();
markLanguage();
renderMe();
show(location.hash.slice(1));
loadHome();

// Anonymous user count for the admin page: a random ID for this browser.
(() => {
  try {
    let id = localStorage.getItem("eva_visitor");
    if (!id) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
      localStorage.setItem("eva_visitor", id);
    }
    fetch("/api/visit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => {});
  } catch (_) {}
})();
