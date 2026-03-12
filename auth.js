// auth.js — User management, password hashing, session tokens
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);
const USERS_PATH    = path.join(__dirname, 'data', 'users.json');
const SESSIONS_PATH = path.join(__dirname, 'data', 'sessions.json');

const PBKDF2_ITERS  = 100000;
const PBKDF2_KEYLEN = 64;
const PBKDF2_DIGEST = 'sha512';
const SESSION_DAYS  = 30;

// ─── Persistence ─────────────────────────────────────────────────────────────
let _users    = null;
let _sessions = null;

async function loadUsers() {
  if (_users) return _users;
  try { _users = JSON.parse(await fs.readFile(USERS_PATH, 'utf8')); }
  catch { _users = { users: {} }; }
  return _users;
}

async function saveUsers() {
  await fs.mkdir(path.dirname(USERS_PATH), { recursive: true });
  await fs.writeFile(USERS_PATH, JSON.stringify(_users, null, 2));
}

async function loadSessions() {
  if (_sessions) return _sessions;
  try { _sessions = JSON.parse(await fs.readFile(SESSIONS_PATH, 'utf8')); }
  catch { _sessions = { sessions: {} }; }
  const now = Date.now();
  for (const [tok, s] of Object.entries(_sessions.sessions)) {
    if (s.expiresAt < now) delete _sessions.sessions[tok];
  }
  return _sessions;
}

async function saveSessions() {
  await fs.mkdir(path.dirname(SESSIONS_PATH), { recursive: true });
  await fs.writeFile(SESSIONS_PATH, JSON.stringify(_sessions, null, 2));
}

// ─── Password hashing ────────────────────────────────────────────────────────
function hashPassword(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(password, salt, PBKDF2_ITERS, PBKDF2_KEYLEN, PBKDF2_DIGEST, (err, key) => {
      if (err) reject(err);
      else resolve(key.toString('hex'));
    });
  });
}

// ─── Public API ──────────────────────────────────────────────────────────────
export async function userExists(username) {
  const db = await loadUsers();
  return !!db.users[username.toLowerCase()];
}

export async function hasAnyUsers() {
  const db = await loadUsers();
  return Object.keys(db.users).length > 0;
}

export async function listUsers() {
  const db = await loadUsers();
  return Object.entries(db.users).map(([key, u]) => ({
    username:    key,
    displayName: u.displayName || key,
    isAdmin:     !!u.isAdmin,
    createdAt:   u.createdAt,
  }));
}

export async function isAdmin(username) {
  const db  = await loadUsers();
  const key  = username.toLowerCase().trim();
  return !!db.users[key]?.isAdmin;
}

export async function registerUser(username, password) {
  const db  = await loadUsers();
  const key  = username.toLowerCase().trim();

  if (!key || key.length < 2) throw new Error('Username must be at least 2 characters.');
  if (!/^[a-z0-9_\-]+$/.test(key)) throw new Error('Username can only contain letters, numbers, _ and -.');
  if (db.users[key]) throw new Error('Username already taken.');
  if (!password || password.length < 6) throw new Error('Password must be at least 6 characters.');

  const salt = crypto.randomBytes(32).toString('hex');
  const hash = await hashPassword(password, salt);

  // First user ever becomes admin
  const firstUser = Object.keys(db.users).length === 0;
  db.users[key] = { hash, salt, createdAt: Date.now(), displayName: username.trim(), isAdmin: firstUser };
  await saveUsers();
  return key;
}

export async function adminCreateUser(username, password) {
  // Same as register but no invite code needed — called by admin
  return registerUser(username, password);
}

export async function adminResetPassword(targetUsername, newPassword) {
  const db  = await loadUsers();
  const key  = targetUsername.toLowerCase().trim();
  if (!db.users[key]) throw new Error('User not found.');
  if (!newPassword || newPassword.length < 6) throw new Error('Password must be at least 6 characters.');

  const salt = crypto.randomBytes(32).toString('hex');
  const hash = await hashPassword(newPassword, salt);
  db.users[key] = { ...db.users[key], hash, salt };
  await saveUsers();

  // Invalidate all sessions for that user
  const sd = await loadSessions();
  for (const [tok, s] of Object.entries(sd.sessions)) {
    if (s.username === key) delete sd.sessions[tok];
  }
  await saveSessions();
}

export async function adminSetAdmin(targetUsername, makeAdmin) {
  const db  = await loadUsers();
  const key  = targetUsername.toLowerCase().trim();
  if (!db.users[key]) throw new Error('User not found.');
  db.users[key].isAdmin = !!makeAdmin;
  await saveUsers();
}

export async function loginUser(username, password) {
  const db  = await loadUsers();
  const key  = username.toLowerCase().trim();
  const user = db.users[key];
  if (!user) throw new Error('Invalid username or password.');

  const hash = await hashPassword(password, user.salt);
  const expected = Buffer.from(user.hash, 'hex');
  const actual   = Buffer.from(hash, 'hex');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    throw new Error('Invalid username or password.');
  }

  const token = crypto.randomBytes(32).toString('hex');
  const sd    = await loadSessions();
  sd.sessions[token] = {
    username:    key,
    displayName: user.displayName || key,
    isAdmin:     !!user.isAdmin,
    createdAt:   Date.now(),
    expiresAt:   Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000,
  };
  await saveSessions();
  return { token, username: key, displayName: user.displayName || key, isAdmin: !!user.isAdmin };
}

export async function validateSession(token) {
  if (!token) return null;
  const sd = await loadSessions();
  const s  = sd.sessions[token];
  if (!s) return null;
  if (s.expiresAt < Date.now()) {
    delete sd.sessions[token];
    await saveSessions();
    return null;
  }
  return s;
}

export async function logoutSession(token) {
  const sd = await loadSessions();
  if (sd.sessions[token]) {
    delete sd.sessions[token];
    await saveSessions();
  }
}

export async function changePassword(username, oldPassword, newPassword) {
  const db  = await loadUsers();
  const key  = username.toLowerCase().trim();
  const user = db.users[key];
  if (!user) throw new Error('User not found.');

  const oldHash = await hashPassword(oldPassword, user.salt);
  const expected = Buffer.from(user.hash, 'hex');
  const actual   = Buffer.from(oldHash, 'hex');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    throw new Error('Current password is incorrect.');
  }
  if (!newPassword || newPassword.length < 6) throw new Error('New password must be at least 6 characters.');

  const salt = crypto.randomBytes(32).toString('hex');
  const hash = await hashPassword(newPassword, salt);
  db.users[key] = { ...user, hash, salt };
  await saveUsers();

  const sd = await loadSessions();
  for (const [tok, s] of Object.entries(sd.sessions)) {
    if (s.username === key) delete sd.sessions[tok];
  }
  await saveSessions();
}

export async function deleteUser(username) {
  const db  = await loadUsers();
  const key  = username.toLowerCase().trim();
  if (!db.users[key]) throw new Error('User not found.');
  delete db.users[key];
  await saveUsers();

  const sd = await loadSessions();
  for (const [tok, s] of Object.entries(sd.sessions)) {
    if (s.username === key) delete sd.sessions[tok];
  }
  await saveSessions();
}
