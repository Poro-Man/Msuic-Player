// store.js — per-user playlists and recent play history
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);
const DATA_DIR   = path.join(__dirname, 'data');

const RECENT_MAX = 50;

function userFile(username, type) {
  // type: 'playlists' | 'recent'
  const safe = username.replace(/[^a-z0-9_\-]/g, '_');
  return path.join(DATA_DIR, `${type}_${safe}.json`);
}

// ─── Recent ───────────────────────────────────────────────────────────────────
export async function getRecent(username) {
  try {
    const data = JSON.parse(await fs.readFile(userFile(username, 'recent'), 'utf8'));
    return data.recent || [];
  } catch { return []; }
}

export async function pushRecent(username, item) {
  // item=null clears history
  if (!item) {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(userFile(username, 'recent'), JSON.stringify({ recent: [] }));
    return [];
  }
  let recent = await getRecent(username);
  // Remove duplicate
  recent = recent.filter(r => r.relPath !== item.relPath);
  recent.unshift(item);
  if (recent.length > RECENT_MAX) recent = recent.slice(0, RECENT_MAX);
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(userFile(username, 'recent'), JSON.stringify({ recent }, null, 2));
  return recent;
}

// ─── Playlists ────────────────────────────────────────────────────────────────
export async function getPlaylists(username) {
  try {
    const data = JSON.parse(await fs.readFile(userFile(username, 'playlists'), 'utf8'));
    return data.playlists || {};
  } catch { return {}; }
}

export async function savePlaylists(username, playlists) {
  if (!playlists || typeof playlists !== 'object') throw new Error('Invalid playlists payload');
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(userFile(username, 'playlists'), JSON.stringify({ playlists }, null, 2));
  return playlists;
}
