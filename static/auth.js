// Google sign-in and library sync, using the same Firebase project and data layout as the Android app.
const SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
const config = JSON.parse(document.getElementById("firebaseConfig").textContent);
const button = document.getElementById("signIn");
const note = document.getElementById("syncNote");
const label = (text) => (button.textContent = text);

button.onclick = () => toast("Google sign-in is still loading or unavailable");

const safeId = (id) => id.replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 128) || "unknown_song";
const artistId = (name) => name.trim().toLowerCase().replace(/[^a-z0-9_\-]/g, "_").slice(0, 128) || "unknown_artist";
const httpsOnly = (url) => (typeof url === "string" && url.startsWith("https://") ? url : "");

try {
  const [{ initializeApp }, A, F] = await Promise.all(
    ["firebase-app.js", "firebase-auth.js", "firebase-firestore.js"].map((f) => import(SDK + f)));
  const app = initializeApp(config);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  let user = null;

  const ref = (kind, id) => F.doc(db, "users", user.uid, kind, id);
  const writeSong = (song, likedAt) => F.setDoc(ref("likedSongs", safeId(song.id)), {
    id: song.id, title: song.title.slice(0, 300), artist: song.artist.slice(0, 300), album: song.album || "",
    duration: song.duration || 0, image: song.image, url: streamUrl(song),
    primaryArtistImage: song.primaryArtistImage || song.image, likedAt,
  });
  const writeArtist = (name, followedAt) =>
    F.setDoc(ref("followedArtists", artistId(name)), { artistName: name.slice(0, 200), imageUrl: "", followedAt });

  function failed(error) {
    console.warn(error);
    save("owner", null); // merge again next time, so nothing is lost
    note.textContent = "Couldn't sync with your account. Your changes are saved in this browser.";
  }

  async function sync() {
    const uid = user.uid;
    const [songs, artists] = await Promise.all(["likedSongs", "followedArtists"].map(
      (kind) => F.getDocs(F.collection(db, "users", uid, kind))));
    if (user?.uid !== uid) return;
    const newestFirst = (field) => (a, b) => (b[field] || 0) - (a[field] || 0);
    const cloudSongs = songs.docs.map((d) => d.data()).filter((s) => s.id && httpsOnly(s.url))
      .sort(newestFirst("likedAt")).map((s) => ({
        id: String(s.id), title: String(s.title || "Untitled"), artist: String(s.artist || "Unknown Artist"),
        album: String(s.album || ""), image: httpsOnly(s.image), duration: s.duration || 0,
        urls: [{ kbps: 160, url: s.url }],
      }));
    const cloudArtists = artists.docs.map((d) => d.data()).sort(newestFirst("followedAt"))
      .map((a) => a.artistName).filter(Boolean);

    const owner = load("owner", null);
    let liked = cloudSongs;
    let follows = cloudArtists;
    // Likes made before signing in are uploaded. Another account's data is never copied over.
    if (owner === null) {
      const newSongs = state.liked.filter((s) => !cloudSongs.some((c) => c.id === s.id));
      const newArtists = state.follows.filter((n) => !cloudArtists.some((c) => artistId(c) === artistId(n)));
      const now = Date.now();
      await Promise.all([...newSongs.map((s, i) => writeSong(s, now - i)), ...newArtists.map((n, i) => writeArtist(n, now - i))]);
      liked = [...newSongs, ...cloudSongs];
      follows = [...newArtists, ...cloudArtists];
    }
    state.liked = liked;
    state.follows = follows;
    save("liked", liked);
    save("follows", follows);
    save("owner", uid);
    note.textContent = "Likes and followed artists are synced with the app.";
    renderMe();
    syncButtons();
  }

  window.evaSync = {
    like(song, on) {
      if (user) (on ? writeSong(song, Date.now()) : F.deleteDoc(ref("likedSongs", safeId(song.id)))).catch(failed);
    },
    follow(name, on) {
      if (user) (on ? writeArtist(name, Date.now()) : F.deleteDoc(ref("followedArtists", artistId(name)))).catch(failed);
    },
  };

  function signIn() {
    A.signInWithPopup(auth, new A.GoogleAuthProvider()).catch((error) => {
      if (error.code === "auth/unauthorized-domain") toast("Add this domain in Firebase Authorized domains");
      else if (error.code !== "auth/popup-closed-by-user") toast("Sign-in failed: " + (error.code || "unknown error"));
    });
  }
  async function signOut() {
    // Synced data stays in the account, so it is removed from this browser.
    if (load("owner", null) === user.uid) {
      state.liked = [];
      state.follows = [];
      state.history = [];
      for (const key of ["liked", "follows", "history"]) save(key, []);
      state.stats = { artists: {}, skipped: [] };
      save("stats", state.stats);
      save("owner", null);
    }
    await A.signOut(auth);
    renderMe();
    syncButtons();
  }

  A.onAuthStateChanged(auth, (next) => {
    user = next;
    label(user ? "Sign out" : "Sign in with Google");
    button.onclick = user ? signOut : signIn;
    if (!user) {
      note.textContent = "Sign in to sync your likes with the EvaSong app.";
      return;
    }
    if (state.profile.name === "Listener" && user.displayName) {
      state.profile.name = user.displayName.slice(0, 30);
      save("profile", state.profile);
      renderMe();
    }
    const owner = load("owner", null);
    if (owner && owner !== user.uid) { // someone else's library was left here
      state.liked = [];
      state.follows = [];
      save("owner", null);
    }
    sync().catch(failed);
  });
} catch (error) {
  console.warn(error);
  note.textContent = "Google sign-in isn't available right now.";
}
