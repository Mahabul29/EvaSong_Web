"use strict";
/* Keeps the library of a signed-in user the same on every device. Uses the globals from app.js. */
const SYNC_KEYS = ["liked", "history", "follows", "playlists", "langs", "stats", "profile", "played"];
let syncInfo = load("sync", { owner: "", rev: 0, dirty: false });
let syncTimer = null;
let syncJob = Promise.resolve();
let syncReady = false;
let changes = 0;
let syncStatus = "Not synced yet";
const blank = () => ({ liked: [], history: [], follows: [], playlists: [], langs: ["Hindi", "English"],
  stats: { artists: {}, skipped: [] }, profile: { name: user?.name?.slice(0, 30) || "Listener", user: "" }, played: 0 });
const snapshot = () => Object.fromEntries(SYNC_KEYS.map((k) => [k, state[k]]));

function apply(data) {
  for (const key of SYNC_KEYS) {
    if (data[key] === undefined) continue;
    state[key] = data[key];
    // Written directly, so that it doesn't count as a new change.
    try { localStorage.setItem("eva_" + key, JSON.stringify(data[key])); } catch (_) {}
  }
  renderMe();
  if (current()) syncButtons();
}
/* Used when both sides have something: nothing is thrown away. */
function merge(mine, cloud) {
  const songs = (a = [], b = []) => [...new Map([...a, ...b].map((s) => [s.id, s])).values()];
  const names = (a = [], b = []) => [...new Set([...a, ...b])];
  const lists = new Map((cloud.playlists || []).map((p) => [p.name, p]));
  for (const p of mine.playlists) lists.set(p.name, { ...p, songs: songs(p.songs, lists.get(p.name)?.songs) });
  const artists = { ...cloud.stats?.artists };
  for (const [name, score] of Object.entries(mine.stats.artists)) artists[name] = Math.max(score, artists[name] ?? score);
  return {
    liked: songs(mine.liked, cloud.liked), history: songs(mine.history, cloud.history).slice(0, 50),
    follows: names(mine.follows, cloud.follows), playlists: [...lists.values()],
    langs: cloud.langs || mine.langs, profile: cloud.profile || mine.profile,
    stats: { artists, skipped: names(mine.stats.skipped, cloud.stats?.skipped).slice(0, 30) },
    played: Math.max(mine.played, cloud.played || 0),
  };
}
async function call(method, body) {
  const text = body && JSON.stringify(body);
  const response = await fetch("/api/sync", {
    method, body: text, signal: AbortSignal.timeout(15000), keepalive: !!text && text.length < 20000,
    headers: { Authorization: "Bearer " + user.token, ...(text && { "Content-Type": "application/json" }) },
  });
  if (response.status === 401) {
    delete user.token;
    save("google", user);
    toast("Please sign in again to sync your library.");
  }
  if (!response.ok && response.status !== 409) {
    syncStatus = { 401: "Sign in again to sync", 413: "Library is too big to sync", 503: "Sync is unavailable right now" }[response.status] || "Sync failed";
    throw new Error("sync " + response.status);
  }
  return { status: response.status, ...(method === "DELETE" ? {} : await response.json()) };
}
function synced(rev, seen) {
  syncInfo = { owner: user.email, rev, dirty: changes !== seen };
  save("sync", syncInfo);
  syncStatus = "Library synced with your account";
}
async function push() {
  for (let attempt = 0; attempt < 3 && syncInfo.dirty; attempt++) {
    const seen = changes;
    const reply = await call("POST", { rev: syncInfo.rev, data: snapshot() });
    if (reply.status === 409) {
      if (reply.data) apply(merge(snapshot(), reply.data));
      syncInfo.rev = reply.rev;
    } else synced(reply.rev, seen);
  }
}
async function pull() {
  const seen = changes;
  const cloud = await call("GET");
  const otherAccount = syncInfo.owner && syncInfo.owner !== user.email;
  const firstTime = !syncInfo.owner;
  if (otherAccount) apply({ ...blank(), ...cloud.data });
  else if (cloud.data && (firstTime || (syncInfo.dirty && cloud.rev !== syncInfo.rev))) apply(merge(snapshot(), cloud.data));
  else if (cloud.data && !syncInfo.dirty && changes === seen) apply(cloud.data);
  const upload = !cloud.data || firstTime || (!otherAccount && syncInfo.dirty);
  syncInfo = { owner: user.email, rev: cloud.rev, dirty: upload };
  save("sync", syncInfo);
  syncStatus = "Library synced with your account";
  syncReady = true;
  await push();
}
/* One request at a time. */
function syncNow(full = false) {
  clearTimeout(syncTimer);
  syncJob = syncJob.then(() => {
    if (!user?.token) return;
    return full || !syncReady ? pull() : push();
  }).catch(() => {});
  return syncJob;
}
function onSave(key) {
  if (!SYNC_KEYS.includes(key)) return;
  changes++;
  syncInfo.dirty = true;
  save("sync", syncInfo);
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, 1500);
}
document.addEventListener("visibilitychange", () => syncNow(document.visibilityState === "visible"));
window.addEventListener("online", () => syncNow(true));
syncNow(true);
