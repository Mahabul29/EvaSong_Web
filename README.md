# EvaSong Web

The EvaSong music player as a website (Flask).

- Music: language chips (Hindi, English, Add Language) and suggestions based on what you play and skip
- Lyrics in the player, following the song when timing is available
- Endless Up Next with related songs, and artist photos
- Check the music API and Gemini key at `/health?check=1`
- Search, Me (profile, liked songs, artists, history), Settings
- Download App page for the Android APK
- Installable web app (Settings or Download page, then Install web app)

## Deploy on Koyeb

1. Create a Web Service from this GitHub repo, branch `main`.
2. Builder: **Dockerfile**. Exposed port: **8000**. Health check path: `/health`.
3. Add the environment variable `GEMINI_API_KEY` (mark it as a secret).
4. Deploy, then open `/health`. `"ai": true` means the key was picked up.

Without a key the site still works and shows a language mix instead of AI picks.

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | AI suggestions |
| `GEMINI_MODEL` | Optional model override |
| `JIOSAAVN_API_URL` | Optional music API override |
| `APK_URL` | Default APK download link |
| `ADMIN_PASSWORD` | Turns on the admin panel at `/admin` (use a long secret) |
| `MONGODB_URI` | Keeps the link saved in the admin panel across redeploys |
| `TELEGRAM_URL` | Optional Telegram link |

## Google sign-in (one time, in the Firebase console)

1. **Authentication → Settings → Authorized domains**: add your Koyeb domain (without `https://`).
2. **Authentication → Sign-in method**: make sure Google is enabled.
3. **Firestore → Rules**: the signed-in user needs access to their own data. Add this block inside
   `match /databases/{database}/documents` if it isn't there, then publish:

```
match /users/{uid}/{kind}/{docId} {
  allow read, write: if request.auth != null && request.auth.uid == uid
                     && kind in ['likedSongs', 'followedArtists'];
}
```

If sign-in reports an API key error, register a **Web app** in Project settings and set `FIREBASE_API_KEY`.

Liked songs and followed artists sync with the app after sign-in. History and profile edits stay in the browser.
