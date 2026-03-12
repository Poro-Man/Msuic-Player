# 🎧 Home Music

A self-hosted music player built for personal use. Stream your local music library from anywhere, with user accounts, per-user playlists, play history, automatic genre tagging, and a Spotify-style interface.

Built with Node.js + Express on the backend and vanilla JS on the frontend. Designed to run on a home server or any Linux machine.

---

## Features

- **Stream your local library** — serves audio files directly from disk with range request support for seeking
- **User accounts** — register/login with hashed passwords (PBKDF2, 100k iterations), 30-day sessions
- **Access token gate** — only people with your token can create accounts
- **Per-user data** — playlists and play history are isolated per account
- **Auto genre tagging** — pattern matches filenames/artists then falls back to MusicBrainz + Last.fm APIs
- **Manual genre tagging** — override any track's genre from the UI
- **Search** — live search across title, artist, album, and filename
- **Mini player** — persistent playback bar above the tab bar, like Spotify/YT Music
- **Full-screen player** — album art with blurred color background, seek bar, volume, shuffle, repeat
- **Admin panel** — create/delete accounts, reset passwords, toggle admin roles
- **Album art** — reads embedded ID3 tags or looks for `cover.jpg`/`folder.jpg` in the folder

---

## Stack

| Layer | Technology |
|---|---|
| Server | Node.js + Express |
| Auth | PBKDF2 (SHA-512) + random session tokens |
| Metadata | `music-metadata`, `node-id3` |
| Genre APIs | MusicBrainz, Last.fm |
| Frontend | Vanilla JS (ES modules), CSS custom properties |
| Tunnel | Cloudflare Tunnel (optional, for remote access) |

---

## Project Structure

```
├── server.js          # Express API — auth, streaming, library, genres, search
├── auth.js            # User management, password hashing, session tokens
├── store.js           # Per-user playlists and play history (JSON files)
├── genres.js          # Auto-tagging engine — pattern matching + API fallback
├── .env               # Config (see below)
├── data/
│   ├── users.json     # User accounts (hashed passwords, never plaintext)
│   ├── sessions.json  # Active session tokens
│   ├── genres.json    # Genre cache and manual overrides
│   ├── playlists_<user>.json
│   └── recent_<user>.json
└── public/
    ├── index.html
    ├── app.js
    └── style.css
```

---

## Setup

### Prerequisites

- Node.js v18+
- npm
- A folder of music files (MP3, FLAC, M4A, OGG, WAV, AAC, OPUS)

### Install

```bash
git clone https://github.com/yourusername/home-music.git
cd home-music
npm install
```

### Configure

Create a `.env` file in the project root:

```env
# Path to your music folder
LIBRARY_DIR="/path/to/your/music"

# Token required to create accounts — share this only with people you trust
AUTH_TOKEN="your-secret-token-here"

# Port to run on
PORT=5173

# Public URL (used for PWA manifest, optional)
PUBLIC_URL="https://your-domain.com"
```

### Run

```bash
node server.js
```

Then open `http://localhost:5173` in your browser.

The first user to register automatically becomes admin.

---

## Running as a System Service (Linux)

Create `/etc/systemd/system/music-player.service`:

```ini
[Unit]
Description=Home Music Player
After=network.target

[Service]
Type=simple
User=youruser
WorkingDirectory=/path/to/home-music
ExecStart=/usr/bin/node server.js
Restart=on-failure
RestartSec=10

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable music-player
sudo systemctl start music-player
```

---

## Remote Access

The easiest way to expose it securely is with [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/):

```bash
# Install cloudflared, then:
cloudflared tunnel create my-music
cloudflared tunnel route dns my-music music.yourdomain.com
cloudflared tunnel run my-music
```

No open ports needed — traffic goes through Cloudflare's network.

---

## Genre System

Auto-tagging runs in the background when you browse your library. The pipeline is:

1. **Pattern matching** — checks filename and artist against built-in lists of ~300 anime titles, ~200 anime songs, ~100 composers, ~100 game franchises. Uses word-boundary regex to avoid false positives.
2. **MusicBrainz** — rate-limited to 1 req/sec, tries 3 query variants
3. **Last.fm track lookup** — `track.getInfo` with autocorrect
4. **Last.fm artist lookup** — fallback if track lookup returns nothing
5. **Uncategorized** — if nothing matched

Results are cached in `data/genres.json`. Manual tags (set from the UI) are stored separately in the `custom` field and always take priority over auto-tags.

Default genres:
`Anime / OST`, `Video Game / OST`, `Hip-Hop / Rap`, `Pop`, `Electronic / EDM`, `Rock`, `Lo-Fi / Chill`, `Nightcore`, `Remix`, `Mashup`, `Latin / Reggaeton`, `R&B / Soul`, `Uncategorized`

### Reset genre cache

```bash
node -e "
const fs = require('fs');
const db = {
  genres: ['Anime / OST','Video Game / OST','Hip-Hop / Rap','Pop','Electronic / EDM','Rock','Lo-Fi / Chill','Nightcore','Remix','Mashup','Latin / Reggaeton','R&B / Soul','Uncategorized'],
  files: {},
  custom: {}
};
fs.writeFileSync('data/genres.json', JSON.stringify(db, null, 2));
console.log('Cleared — browse your library to re-tag');
"
```

---

## User Management

### Via the UI (Admin panel)
Log in as an admin and open the 🛡 Admin tab to create accounts, reset passwords, delete users, or toggle admin roles.

### Via terminal

**List all users:**
```bash
node -e "
const fs = require('fs');
const db = JSON.parse(fs.readFileSync('data/users.json'));
for (const [key, u] of Object.entries(db.users)) {
  console.log(\`\${key} | admin: \${!!u.isAdmin} | created: \${new Date(u.createdAt).toLocaleString()}\`);
}
"
```

**Make a user admin:**
```bash
node -e "
const fs = require('fs');
const db = JSON.parse(fs.readFileSync('data/users.json'));
db.users['yourusername'].isAdmin = true;
fs.writeFileSync('data/users.json', JSON.stringify(db, null, 2));
console.log('Done');
"
```

---

## Security Notes

- Passwords are hashed with PBKDF2 (SHA-512, 100,000 iterations, 32-byte random salt) — never stored in plaintext
- Session tokens are 32 cryptographically random bytes, stored server-side only
- Password comparisons use `crypto.timingSafeEqual` to prevent timing attacks
- The `AUTH_TOKEN` in `.env` gates account creation — without it, no one can register
- All API endpoints (streaming, library, playlists, genres) require a valid session token
- Path traversal is prevented via `path.normalize` + sanitization on all file endpoints
- Resetting a password immediately invalidates all of that user's active sessions

---

## What's Not Included

This is a personal project, so some things are intentionally left out:

- No HTTPS termination (use Cloudflare Tunnel, nginx, or a reverse proxy)
- No transcoding (set `FFMPEG_TRANSCODE=false` in `.env` — serves files as-is)
- No multi-library support
- No mobile app (runs as a web app in the browser)

---

## License

MIT — do whatever you want with it.
