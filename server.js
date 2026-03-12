// server.js
import express from "express";
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import mime from "mime";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import serveStatic from "serve-static";
import { parseFile } from "music-metadata";
import NodeID3 from "node-id3";
import { getPlaylists, savePlaylists, getRecent, pushRecent } from "./store.js";
import {
  getGenresDB, getFileGenre, setCustomGenre,
  addGenre, removeGenre, getGenreCounts, getGenreFiles, autoTagMany
} from "./genres.js";
import {
  registerUser, loginUser, validateSession, logoutSession,
  hasAnyUsers, listUsers, changePassword, deleteUser, userExists,
  adminCreateUser, adminResetPassword, adminSetAdmin, isAdmin as checkIsAdmin
} from "./auth.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '.env') });

const app = express();
app.use(express.json());
app.set("etag", false);

const LIBRARY_DIR = process.env.LIBRARY_DIR || path.join(__dirname, "music");
const PORT        = Number(process.env.PORT || 5173);
const INVITE_CODE = process.env.AUTH_TOKEN || process.env.INVITE_CODE || "";

console.log(`[auth] INVITE_CODE loaded: ${INVITE_CODE ? '✓ set (' + INVITE_CODE.length + ' chars)' : '✗ EMPTY'}`);

app.use("/", serveStatic(path.join(__dirname, "public"), {
  index: ["index.html"],
  setHeaders: (res, fp) => {
    if (/sw\.js|app\.js|style\.css/.test(fp)) res.setHeader("Cache-Control", "no-store");
    else res.setHeader("Cache-Control", "public, max-age=86400");
  },
}));

// ─── Auth middleware ──────────────────────────────────────────────────────────
async function requireAuth(req, res, next) {
  const header = req.header("authorization") || "";
  const token  = header.startsWith("Bearer ") ? header.slice(7) : (req.query.token || "");
  const session = await validateSession(token);
  if (!session) return res.status(401).json({ error: "Session expired — please log in again." });
  req.session = session;
  next();
}

function safeRel(p) {
  return path.normalize(p).replace(/^\.{1,2}(\/|\\|$)/, "");
}

// ─── Auth routes ──────────────────────────────────────────────────────────────
app.get("/api/auth/status", async (req, res) => {
  res.json({ hasUsers: await hasAnyUsers(), requireInvite: !!INVITE_CODE });
});

// Check if username is taken (no auth needed)
app.post("/api/auth/check-username", async (req, res) => {
  const username = (req.body?.username || "").toLowerCase().trim();
  res.json({ taken: await userExists(username) });
});

app.post("/api/auth/register", async (req, res) => {
  const { username, password, inviteCode } = req.body || {};
  if (!inviteCode || inviteCode !== INVITE_CODE)
    return res.status(403).json({ error: "Invalid access token." });
  try {
    const key     = await registerUser(username, password);
    const session = await loginUser(key, password);
    res.json({ ok: true, ...session });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.post("/api/auth/login", async (req, res) => {
  const { username, password } = req.body || {};
  try {
    const session = await loginUser(username, password);
    res.json({ ok: true, ...session });
  } catch (e) { res.status(401).json({ error: e.message }); }
});

app.post("/api/auth/logout", requireAuth, async (req, res) => {
  const header = req.header("authorization") || "";
  const token  = header.startsWith("Bearer ") ? header.slice(7) : req.query.token;
  await logoutSession(token);
  res.json({ ok: true });
});

app.get("/api/auth/me", requireAuth, async (req, res) => {
  res.json({ username: req.session.username, displayName: req.session.displayName, isAdmin: !!req.session.isAdmin });
});

app.post("/api/auth/password", requireAuth, async (req, res) => {
  const { oldPassword, newPassword } = req.body || {};
  try {
    await changePassword(req.session.username, oldPassword, newPassword);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Self-delete only
app.delete("/api/auth/user", requireAuth, async (req, res) => {
  const target = (req.body?.username || "").toLowerCase().trim();
  if (target !== req.session.username)
    return res.status(403).json({ error: "You can only delete your own account." });
  try { await deleteUser(target); res.json({ ok: true }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// ─── Admin middleware ─────────────────────────────────────────────────────────
async function requireAdmin(req, res, next) {
  if (!req.session?.isAdmin) return res.status(403).json({ error: "Admin access required." });
  next();
}

// ─── Admin routes ─────────────────────────────────────────────────────────────
app.get("/api/admin/users", requireAuth, requireAdmin, async (req, res) => {
  res.json({ users: await listUsers() });
});

app.post("/api/admin/create-user", requireAuth, requireAdmin, async (req, res) => {
  const { username, password } = req.body || {};
  try {
    const key = await adminCreateUser(username, password);
    res.json({ ok: true, username: key });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.post("/api/admin/reset-password", requireAuth, requireAdmin, async (req, res) => {
  const { username, newPassword } = req.body || {};
  try {
    await adminResetPassword(username, newPassword);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.post("/api/admin/set-admin", requireAuth, requireAdmin, async (req, res) => {
  const { username, isAdmin } = req.body || {};
  try {
    await adminSetAdmin(username, isAdmin);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.delete("/api/admin/user", requireAuth, requireAdmin, async (req, res) => {
  const target = (req.body?.username || "").toLowerCase().trim();
  if (target === req.session.username) return res.status(400).json({ error: "Cannot delete your own account here." });
  try { await deleteUser(target); res.json({ ok: true }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// ─── Search ───────────────────────────────────────────────────────────────────
app.get("/api/search", requireAuth, async (req, res) => {
  const q = (req.query.q || "").trim().toLowerCase();
  if (!q || q.length < 2) return res.json({ results: [] });
  res.set("Cache-Control", "no-store");

  const results = [];
  const seen = new Set();

  async function walk(rel) {
    try {
      const abs     = path.join(LIBRARY_DIR, rel);
      const entries = await fsp.readdir(abs, { withFileTypes: true });
      await Promise.all(entries.map(async e => {
        if (e.name.startsWith('.')) return;
        const rp = path.join(rel, e.name).replaceAll('\\', '/');
        if (e.isDirectory()) return walk(rp);
        const ext = path.extname(e.name).toLowerCase();
        if (!['.mp3','.flac','.m4a','.ogg','.wav','.aac','.opus','.wma'].includes(ext)) return;
        if (seen.has(rp)) return;
        seen.add(rp);
        try {
          const abs2 = path.join(LIBRARY_DIR, rp);
          const meta = await parseFile(abs2, { duration: false, skipCovers: true });
          const title  = meta.common.title  || e.name;
          const artist = meta.common.artist || '';
          const album  = meta.common.album  || '';
          if (
            title.toLowerCase().includes(q)  ||
            artist.toLowerCase().includes(q) ||
            album.toLowerCase().includes(q)  ||
            e.name.toLowerCase().includes(q)
          ) {
            const stat = await fsp.stat(abs2);
            results.push({
              name: e.name, relPath: rp,
              title, artist, album,
              duration: meta.format.duration,
              size: stat.size,
              type: mime.getType(ext) || 'audio/mpeg',
            });
          }
        } catch {}
      }));
    } catch {}
  }

  await walk('');
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  results.sort((a, b) => collator.compare(a.title || a.name, b.title || b.name));
  res.json({ results: results.slice(0, 100) });
});

// ─── Recent ───────────────────────────────────────────────────────────────────
app.get("/api/recent", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ recent: await getRecent(req.session.username) });
});

app.post("/api/recent", requireAuth, async (req, res) => {
  const item = req.body?.item;
  if (!item) return res.status(400).json({ error: "Missing item" });
  res.set("Cache-Control", "no-store");
  res.json({ recent: await pushRecent(req.session.username, item) });
});

app.delete("/api/recent", requireAuth, async (req, res) => {
  await pushRecent(req.session.username, null);
  res.json({ ok: true });
});

// ─── Playlists ────────────────────────────────────────────────────────────────
app.get("/api/playlists", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ playlists: await getPlaylists(req.session.username) });
});

app.post("/api/playlists", requireAuth, async (req, res) => {
  try {
    const saved = await savePlaylists(req.session.username, req.body?.playlists);
    res.set("Cache-Control", "no-store");
    res.json({ ok: true, playlists: saved });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ─── Genres ───────────────────────────────────────────────────────────────────
app.get("/api/genres", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const db     = await getGenresDB();
    const counts = await getGenreCounts();
    res.json({ genres: db.genres, counts });
  } catch { res.status(500).json({ error: "Failed to load genres" }); }
});

app.post("/api/genres/add", requireAuth, async (req, res) => {
  const name = (req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "Missing name" });
  res.json({ ok: true, genres: await addGenre(name) });
});

app.post("/api/genres/remove", requireAuth, async (req, res) => {
  const name = (req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "Missing name" });
  res.json({ ok: true, genres: await removeGenre(name) });
});

app.get("/api/genres/files", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  const genre = (req.query?.genre || "").trim();
  if (!genre) return res.status(400).json({ error: "Missing genre" });
  try {
    const paths = await getGenreFiles(genre);
    const files = await Promise.all(paths.map(async (relPath) => {
      try {
        const abs  = path.join(LIBRARY_DIR, relPath);
        const stat = await fsp.stat(abs);
        const base = path.basename(abs);
        const type = mime.getType(path.extname(base)) || "application/octet-stream";
        const info = { name: base, relPath, size: stat.size, mtime: stat.mtimeMs, type };
        const meta = await parseFile(abs, { duration: true, skipCovers: false }).catch(() => null);
        if (meta) {
          info.title    = meta.common.title  || base;
          info.artist   = meta.common.artist || undefined;
          info.album    = meta.common.album  || undefined;
          info.duration = meta.format.duration || undefined;
        }
        return info;
      } catch { return null; }
    }));
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    res.json({ genre, files: files.filter(Boolean).sort((a, b) =>
      collator.compare(a.title || a.name || '', b.title || b.name || '')
    ) });
  } catch { res.status(500).json({ error: "Failed to fetch genre files" }); }
});

app.post("/api/genres/tag", requireAuth, async (req, res) => {
  const { path: relPath, genre } = req.body || {};
  if (!relPath) return res.status(400).json({ error: "Missing path" });
  await setCustomGenre(relPath, genre || null);
  res.json({ ok: true });
});

app.post("/api/genres/untag", requireAuth, async (req, res) => {
  const { path: relPath, genre } = req.body || {};
  if (!relPath || !genre) return res.status(400).json({ error: "Missing path or genre" });
  const current = await getFileGenre(relPath);
  const updated = (current || []).filter(g => g !== genre);
  await setCustomGenre(relPath, updated.length ? updated : null);
  res.json({ ok: true });
});

// ─── Library ──────────────────────────────────────────────────────────────────
async function fileInfo(absPath, relPath) {
  const stat = await fsp.stat(absPath);
  const base = path.basename(absPath);
  const type = mime.getType(path.extname(base)) || "application/octet-stream";
  const info = { name: base, relPath, size: stat.size, mtime: stat.mtimeMs, type };
  if (type.startsWith("audio/") || type.startsWith("video/")) {
    try {
      const meta    = await parseFile(absPath, { duration: true, skipCovers: false });
      info.title    = meta.common.title  || base;
      info.artist   = meta.common.artist || undefined;
      info.album    = meta.common.album  || undefined;
      info.duration = meta.format.duration || undefined;
    } catch {}
  }
  return info;
}

app.get("/api/list", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const rel     = safeRel((req.query.path || "").toString());
    const abs     = path.join(LIBRARY_DIR, rel);
    const entries = await fsp.readdir(abs, { withFileTypes: true });
    const folders = [], files = [];
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const rp = path.join(rel, e.name).replaceAll("\\", "/");
      if (e.isDirectory()) folders.push({ name: e.name, relPath: rp });
      else files.push(await fileInfo(path.join(LIBRARY_DIR, rp), rp));
    }
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    files.sort((a, b) => collator.compare(a.title || a.name || '', b.title || b.name || ''));
    res.json({ path: rel, folders, files });
    const audio = files.filter(f => f.type?.startsWith("audio/") || f.type?.startsWith("video/"));
    autoTagMany(audio.map(f => ({ relPath: f.relPath, name: f.name, artist: f.artist, title: f.title }))).catch(() => {});
  } catch (e) { console.error(e); res.status(500).json({ error: "Failed to list" }); }
});

// ─── Streaming ────────────────────────────────────────────────────────────────
app.get("/stream", requireAuth, async (req, res) => {
  res.set("Accept-Ranges", "bytes");
  try {
    const rel      = safeRel((req.query.path || "").toString());
    if (!rel) return res.status(400).send("Missing path");
    const full     = path.join(LIBRARY_DIR, rel);
    const stat     = await fsp.stat(full);
    const type     = mime.getType(path.extname(full)) || "application/octet-stream";
    const fileSize = stat.size;
    const range    = req.headers.range;
    if (range) {
      const [, s, e] = /bytes=(\d+)-(\d+)?/.exec(range) || [];
      const start = Number(s || 0);
      const end   = Number(e || Math.min(start + 1024 * 1024 * 8, fileSize - 1));
      res.writeHead(206, { "Content-Range": `bytes ${start}-${end}/${fileSize}`, "Content-Length": end - start + 1, "Content-Type": type, "Cache-Control": "public, max-age=3600" });
      fs.createReadStream(full, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { "Content-Length": fileSize, "Content-Type": type, "Cache-Control": "public, max-age=3600" });
      fs.createReadStream(full).pipe(res);
    }
  } catch { res.status(404).end(); }
});

// ─── Covers ───────────────────────────────────────────────────────────────────
app.get("/cover", requireAuth, async (req, res) => {
  try {
    const rel  = safeRel((req.query.path || "").toString());
    if (!rel) return res.status(400).send("Missing path");
    const full = path.join(LIBRARY_DIR, rel);
    const dir  = path.dirname(full);
    for (const c of ["cover.jpg","Cover.jpg","folder.jpg","cover.png","folder.png"]) {
      const p = path.join(dir, c);
      if (fs.existsSync(p)) {
        res.setHeader("Cache-Control", "public, max-age=86400");
        res.setHeader("Content-Type", mime.getType(path.extname(p)) || "image/jpeg");
        return fs.createReadStream(p).pipe(res);
      }
    }
    try {
      const meta = await parseFile(full, { duration: false, skipCovers: false });
      const pics = meta.common.picture || [];
      if (pics.length) {
        const pic = pics[0];
        res.setHeader("Cache-Control", "public, max-age=86400");
        res.setHeader("Content-Type", pic.format || "image/jpeg");
        return res.end(Buffer.isBuffer(pic.data) ? pic.data : Buffer.from(pic.data));
      }
    } catch {}
    try {
      const tags = NodeID3.read(full);
      const img  = tags?.image;
      if (img?.imageBuffer) {
        res.setHeader("Cache-Control", "public, max-age=86400");
        res.setHeader("Content-Type", img.mime || img.mimeType || "image/jpeg");
        return res.end(img.imageBuffer);
      }
    } catch {}
    res.status(404).end();
  } catch { res.status(404).end(); }
});

app.listen(PORT, "0.0.0.0", () => console.log(`[home-music] listening on http://localhost:${PORT}`));
