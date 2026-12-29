# EvaSong Web

The EvaSong music player as a website (Flask).

- Music: language chips (Hindi, English, Other) and AI song suggestions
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
| `APK_URL` | Optional new APK download link |
| `TELEGRAM_URL` | Optional Telegram link |

Likes, history and profile are stored in the visitor's browser.
