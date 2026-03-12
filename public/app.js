// app.js v10 — session-based auth, per-user playlists + history
'use strict';

const $ = id => document.getElementById(id);

// ─── Session ──────────────────────────────────────────────────────────────────
let SESSION = (() => {
  try {
    const s = JSON.parse(localStorage.getItem('hm_session') || 'null');
    // Validate it looks like a real session (not old plain token format)
    if (s && typeof s.token === 'string' && typeof s.username === 'string') return s;
    localStorage.removeItem('hm_session');
    return null;
  } catch { return null; }
})();

function saveSession(s) {
  SESSION = s;
  if (s) localStorage.setItem('hm_session', JSON.stringify(s));
  else localStorage.removeItem('hm_session');
}

function authHeader() {
  return SESSION?.token ? { 'Authorization': `Bearer ${SESSION.token}` } : {};
}

// ─── HTTP helpers ─────────────────────────────────────────────────────────────
async function api(method, url, body) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeader() },
  };
  if (body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  if (res.status === 401) { handleSessionExpired(); return null; }
  return res.json();
}
const get  = url        => api('GET',    url);
const post = (url, b)   => api('POST',   url, b);
const del  = (url, b)   => api('DELETE', url, b);

// ─── Toast ────────────────────────────────────────────────────────────────────
let _toastTimer = null;
function toast(msg, type = '', ms = 2800) {
  const el = $('toast');
  el.textContent = msg;
  el.className = `toast ${type}`;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

// ─── Modal helpers ────────────────────────────────────────────────────────────
function showModal(id)  { $(id).classList.remove('hidden'); }
function closeModal(id) { $(id).classList.add('hidden'); }

function customConfirm(msg) {
  return new Promise(resolve => {
    $('confirmMsg').textContent = msg;
    showModal('confirmModal');
    const cleanup = result => {
      closeModal('confirmModal');
      $('confirmOk').onclick = null;
      $('confirmCancel').onclick = null;
      resolve(result);
    };
    $('confirmOk').onclick     = () => cleanup(true);
    $('confirmCancel').onclick = () => cleanup(false);
  });
}

function esc(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ─── Auth screen ──────────────────────────────────────────────────────────────
async function initAuth() {
  const status = await fetch('/api/auth/status').then(r => r.json()).catch(() => ({ hasUsers: false }));

  if (!status.hasUsers) {
    showRegisterForm();
    const toggleP = $('showLogin')?.closest('p');
    if (toggleP) toggleP.innerHTML = '<em style="color:var(--muted);font-size:.8rem">First user — enter your access token to register</em>';
  }

  // Set AFTER the possible innerHTML replacement above
  const showRegLink = $('showRegister');
  const showLogLink = $('showLogin');
  if (showRegLink) showRegLink.onclick = e => { e.preventDefault(); showRegisterForm(); };
  if (showLogLink) showLogLink.onclick = e => { e.preventDefault(); showLoginForm(); };

  $('loginBtn').onclick    = handleLogin;
  $('registerBtn').onclick = handleRegister;

  // ── Live: username availability ──
  let usernameTimer = null;
  $('regUser').addEventListener('input', () => {
    clearTimeout(usernameTimer);
    const val = $('regUser').value.trim();
    const st  = $('regUserStatus');
    if (!val) { setStatus(st, '', ''); return; }
    if (val.length < 2)              { setStatus(st, 'error', 'Too short'); return; }
    if (!/^[a-z0-9_\-]+$/i.test(val)) { setStatus(st, 'error', 'Letters, numbers, _ - only'); return; }
    setStatus(st, 'checking', 'Checking…');
    usernameTimer = setTimeout(async () => {
      try {
        const res  = await fetch('/api/auth/check-username', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: val }),
        });
        const data = await res.json();
        if (data.taken) setStatus(st, 'error', 'Username already taken');
        else            setStatus(st, 'ok',    'Available ✓');
      } catch { setStatus(st, '', ''); }
    }, 450);
  });

  // ── Live: password match ──
  const checkPassMatch = () => {
    const p1 = $('regPass').value;
    const p2 = $('regPass2').value;
    const st = $('regPassStatus');
    if (!p2)        { setStatus(st, '', ''); return; }
    if (p1 === p2)  setStatus(st, 'ok',    'Passwords match ✓');
    else            setStatus(st, 'error', 'Passwords do not match');
  };
  $('regPass').addEventListener('input',  checkPassMatch);
  $('regPass2').addEventListener('input', checkPassMatch);

  // ── Clear token status when user types ──
  $('regInvite').addEventListener('input', () => setStatus($('regTokenStatus'), '', ''));

  [$('loginUser'), $('loginPass')].forEach(el => {
    el.addEventListener('keydown', e => { if (e.key === 'Enter') $('loginBtn').click(); });
  });
  [$('regUser'), $('regPass'), $('regPass2'), $('regInvite')].forEach(el => {
    el.addEventListener('keydown', e => { if (e.key === 'Enter') $('registerBtn').click(); });
  });
}

function setStatus(el, type, msg) {
  if (!el) return;
  el.textContent = msg;
  el.className   = `field-status${type ? ' ' + type : ''}`;
}

function showLoginForm() {
  $('loginForm').classList.remove('hidden');
  $('registerForm').classList.add('hidden');
  $('loginError').classList.add('hidden');
  $('loginUser').focus();
}

function showRegisterForm() {
  $('registerForm').classList.remove('hidden');
  $('loginForm').classList.add('hidden');
  $('registerError').classList.add('hidden');
  $('regUser').focus();
}

async function handleLogin() {
  const username = $('loginUser').value.trim();
  const password = $('loginPass').value;
  $('loginError').classList.add('hidden');
  $('loginBtn').disabled = true;
  $('loginBtn').textContent = 'Signing in…';
  try {
    const data = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    }).then(r => r.json());

    if (data.ok) {
      saveSession({ token: data.token, username: data.username, displayName: data.displayName, isAdmin: data.isAdmin });
      launchApp();
    } else {
      showAuthError('loginError', data.error || 'Login failed.');
    }
  } catch { showAuthError('loginError', 'Could not reach server.'); }
  finally { $('loginBtn').disabled = false; $('loginBtn').textContent = 'Sign In'; }
}

async function handleRegister() {
  const username   = $('regUser').value.trim();
  const password   = $('regPass').value;
  const password2  = $('regPass2').value;
  const inviteCode = $('regInvite').value.trim();

  $('registerError').classList.add('hidden');
  setStatus($('regTokenStatus'), '', '');
  setStatus($('regPassStatus'), '', '');

  if (!username) return showAuthError('registerError', 'Username is required.');
  if (!password) return showAuthError('registerError', 'Password is required.');
  if (password !== password2) {
    setStatus($('regPassStatus'), 'error', 'Passwords do not match');
    return;
  }

  $('registerBtn').disabled = true;
  $('registerBtn').textContent = 'Creating…';
  try {
    const res  = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, inviteCode }),
    });
    const data = await res.json();
    console.log('[register] status:', res.status, 'body:', data);

    if (data.ok) {
      saveSession({ token: data.token, username: data.username, displayName: data.displayName, isAdmin: data.isAdmin });
      launchApp();
    } else {
      const err = data.error || 'Registration failed.';
      const lower = err.toLowerCase();
      if (lower.includes('token') || lower.includes('access') || res.status === 403) {
        setStatus($('regTokenStatus'), 'error', '✕ Incorrect access token');
      } else if (lower.includes('taken') || lower.includes('already')) {
        setStatus($('regUserStatus'), 'error', 'Username already taken');
      } else {
        showAuthError('registerError', err);
      }
    }
  } catch (e) {
    console.error('[register] fetch error:', e);
    showAuthError('registerError', 'Could not reach server: ' + e.message);
  } finally {
    $('registerBtn').disabled = false;
    $('registerBtn').textContent = 'Create Account';
  }
}

function showAuthError(id, msg) {
  const el = $(id);
  el.textContent = msg;
  el.classList.remove('hidden');
}

function handleSessionExpired() {
  saveSession(null);
  $('app').classList.add('hidden');
  $('authScreen').classList.remove('hidden');
  showLoginForm();
  toast('Session expired — please sign in again.', 'error', 4000);
}

// ─── App bootstrap ────────────────────────────────────────────────────────────
async function launchApp() {
  $('authScreen').classList.add('hidden');
  $('app').classList.remove('hidden');
  $('userBadge').textContent = SESSION.displayName || SESSION.username;
  $('settingsUsername').textContent = SESSION.displayName || SESSION.username;

  if (SESSION.isAdmin) {
    $('adminTab').classList.remove('hidden');
  }

  await Promise.all([loadGenres(), loadRecent(), loadPlaylists()]);
  navigate('home');
}

// ─── Navigation ───────────────────────────────────────────────────────────────
const PAGES = ['search','home','library','playlists','player','admin','settings'];

function navigate(page) {
  // Hide search when leaving
  if (page !== 'search') {
    $('searchInput').value = '';
    $('searchClear').classList.add('hidden');
  }
  PAGES.forEach(p => {
    $(`page-${p}`).classList.toggle('hidden', p !== page);
  });
  document.querySelectorAll('.tab').forEach(t => {
    t.classList.toggle('active', t.dataset.page === page);
  });
  const mini = $('miniPlayer');
  if (!mini.classList.contains('hidden-permanently')) {
    mini.style.display = (page === 'player') ? 'none' : '';
  }
  if (page === 'library' && !S.currentPath) browseFolder('');
  if (page === 'admin') loadAdminUsers();
}

document.querySelectorAll('.tab').forEach(t => {
  t.onclick = () => navigate(t.dataset.page);
});

$('accountBtn').onclick = () => navigate('settings');
$('logoutBtn').onclick  = async () => {
  await post('/api/auth/logout');
  saveSession(null);
  location.reload();
};

// ─── State ────────────────────────────────────────────────────────────────────
const S = {
  queue: [], queueIdx: 0, shuffle: false,
  playlists: {}, currentPath: '',
};

let genresData = { genres: [], counts: {} };

// ─── Genres ───────────────────────────────────────────────────────────────────
async function loadGenres() {
  const data = await get('/api/genres');
  if (!data) return;
  genresData = data;
  renderGenreChips();
  renderGenreModal();
}

function renderGenreChips() {
  const chips = $('genreChips');
  chips.innerHTML = '';
  const sorted = [...(genresData.genres || [])].sort((a, b) => (genresData.counts[b] || 0) - (genresData.counts[a] || 0));
  for (const g of sorted) {
    const count = genresData.counts[g] || 0;
    const btn = document.createElement('button');
    btn.className = 'genre-chip';
    btn.innerHTML = `${esc(g)} <span class="chip-count">${count}</span>`;
    btn.onclick = () => toggleGenreView(g, btn);
    chips.appendChild(btn);
  }
}

let activeGenreView = null;
async function toggleGenreView(genre, btn) {
  const list = $('genreTrackList');
  if (activeGenreView === genre) {
    activeGenreView = null;
    list.classList.add('hidden');
    list.innerHTML = '';
    document.querySelectorAll('.genre-chip').forEach(c => c.classList.remove('active'));
    return;
  }
  activeGenreView = genre;
  document.querySelectorAll('.genre-chip').forEach(c => c.classList.remove('active'));
  btn.classList.add('active');
  list.innerHTML = '<div style="padding:12px;color:var(--muted)">Loading…</div>';
  list.classList.remove('hidden');
  const data = await get(`/api/genres/files?genre=${encodeURIComponent(genre)}`);
  if (!data) return;
  list.innerHTML = '';
  if (!data.files?.length) { list.innerHTML = '<div style="padding:12px;color:var(--muted)">No tracks in this genre.</div>'; return; }
  renderFiles(data.files, list, genre);
}

function renderGenreModal() {
  const el = $('genreModalList');
  el.innerHTML = '';
  for (const g of (genresData.genres || [])) {
    const row = document.createElement('div');
    row.className = 'genre-modal-row';
    row.innerHTML = `<span>${esc(g)}</span>`;
    const del = document.createElement('button');
    del.className = 'ghost'; del.style.cssText = 'color:var(--red);font-size:.8rem;padding:0 10px;height:28px;';
    del.textContent = 'Remove';
    del.onclick = async () => {
      const ok = await customConfirm(`Remove genre "${g}"? Songs won't be deleted.`);
      if (!ok) return;
      const r = await post('/api/genres/remove', { name: g });
      if (r?.ok) { await loadGenres(); toast(`Removed "${g}"`, 'success'); }
    };
    row.appendChild(del);
    el.appendChild(row);
  }
}

$('manageGenresBtn').onclick = () => showModal('genreModal');
$('closeGenreModal').onclick = () => closeModal('genreModal');

$('addGenreBtn').onclick = async () => {
  const name = $('newGenreInput').value.trim();
  if (!name) return;
  const r = await post('/api/genres/add', { name });
  if (r?.ok) { $('newGenreInput').value = ''; await loadGenres(); toast(`Added "${name}"`, 'success'); }
};
$('newGenreInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('addGenreBtn').click(); });

// ─── Genre tag modal ──────────────────────────────────────────────────────────
$('closeGenreTagModal').onclick = () => closeModal('genreTagModal');

async function showGenreTagPrompt(relPath, trackName) {
  $('genreTagTrackName').textContent = trackName;
  const list = $('genreTagList');
  list.innerHTML = '';

  const data = await get(`/api/genres/files?genre=`).catch(() => null);
  // Just use known genres
  const genres = genresData.genres?.filter(g => g !== 'Uncategorized') || [];

  // Get current genre from genres db by checking which genre has this file
  let current = [];
  for (const g of genresData.genres || []) {
    if ((genresData.counts[g] || 0) > 0) {
      // We'll set selected state after rendering
    }
  }

  genres.forEach(g => {
    const btn = document.createElement('button');
    btn.className = 'genre-chip';
    btn.textContent = g;
    btn.dataset.genre = g;
    btn.onclick = async () => {
      btn.classList.toggle('active');
      const selected = [...list.querySelectorAll('.genre-chip.active')].map(b => b.dataset.genre);
      const r = await post('/api/genres/tag', { path: relPath, genre: selected.length ? selected : null });
      if (r?.ok) { await loadGenres(); toast(`Genre saved`, 'success'); }
    };
    list.appendChild(btn);
  });

  $('genreTagClear').onclick = async () => {
    const r = await post('/api/genres/tag', { path: relPath, genre: null });
    if (r?.ok) { await loadGenres(); closeModal('genreTagModal'); toast('Genre cleared', 'success'); }
  };

  showModal('genreTagModal');
}

// ─── Recent ───────────────────────────────────────────────────────────────────
async function loadRecent() {
  const data = await get('/api/recent');
  if (!data) return;
  renderRecent(data.recent || []);
}

function renderRecent(items) {
  const el = $('recentList');
  el.innerHTML = '';
  if (!items.length) { el.innerHTML = '<p style="color:var(--muted);padding:12px">Nothing played yet.</p>'; return; }
  items.slice(0, 20).forEach((f, i) => el.appendChild(makeTrackRow(f, i, items, el)));
}

async function pushRecent(file) {
  await post('/api/recent', { item: file });
}

// ─── Playlists ────────────────────────────────────────────────────────────────
async function loadPlaylists() {
  const data = await get('/api/playlists');
  if (!data) return;
  S.playlists = data.playlists || {};
  renderPlaylistList();
}

async function savePlaylists() {
  await post('/api/playlists', { playlists: S.playlists });
}

function renderPlaylistList() {
  const el = $('playlistList');
  el.innerHTML = '';
  for (const [name, tracks] of Object.entries(S.playlists)) {
    const row = document.createElement('div');
    row.className = 'playlist-row';
    row.innerHTML = `<span class="pl-name">${esc(name)}</span><span class="pl-count">${tracks.length} tracks</span>`;
    const btns = document.createElement('div');
    btns.style.display = 'flex'; btns.style.gap = '6px';

    const play = document.createElement('button');
    play.className = 'btn-pill'; play.textContent = '▶ Play';
    play.onclick = () => { playFrom(tracks, 0); };

    const del = document.createElement('button');
    del.className = 'ghost'; del.style.color = 'var(--red)'; del.textContent = '✕';
    del.onclick = async () => {
      const ok = await customConfirm(`Delete playlist "${name}"?`);
      if (!ok) return;
      delete S.playlists[name];
      await savePlaylists();
      renderPlaylistList();
      toast(`Deleted "${name}"`, 'success');
    };

    btns.append(play, del);
    row.appendChild(btns);
    el.appendChild(row);

    // Show tracks when clicking name
    row.querySelector('.pl-name').style.cursor = 'pointer';
    row.querySelector('.pl-name').onclick = () => {
      const items = $('playlistItems');
      items.innerHTML = '';
      tracks.forEach((f, i) => items.appendChild(makeTrackRow(f, i, tracks, items)));
    };
  }
}

$('createPlaylistBtn').onclick = async () => {
  const name = $('newPlaylistName').value.trim();
  if (!name) return;
  if (!S.playlists[name]) S.playlists[name] = [];
  await savePlaylists();
  renderPlaylistList();
  $('newPlaylistName').value = '';
  toast(`Created "${name}"`, 'success');
};
$('newPlaylistName').addEventListener('keydown', e => { if (e.key === 'Enter') $('createPlaylistBtn').click(); });

// Playlist picker modal
function showPlaylistPicker(file, onPick) {
  const names = Object.keys(S.playlists);
  const list  = $('playlistPickerList');
  const inp   = $('playlistPickerNew');
  $('playlistPickerTitle').textContent = file ? `Add to Playlist` : 'Add Folder to Playlist';
  list.innerHTML = '';
  inp.value = '';

  if (!names.length) {
    list.innerHTML = '<div style="color:var(--muted);font-size:.85rem">No playlists yet — create one below.</div>';
  }
  names.forEach(name => {
    const btn = document.createElement('button');
    btn.className = 'ghost'; btn.style.cssText = 'width:100%;text-align:left;padding:10px 14px;';
    btn.textContent = `${name}  (${S.playlists[name]?.length || 0} tracks)`;
    btn.onclick = () => { closeModal('playlistPickerModal'); onPick(name); };
    list.appendChild(btn);
  });

  $('playlistPickerCreate').onclick = () => {
    const name = inp.value.trim();
    if (!name) return;
    if (!S.playlists[name]) S.playlists[name] = [];
    closeModal('playlistPickerModal');
    onPick(name);
  };
  inp.onkeydown = e => { if (e.key === 'Enter') $('playlistPickerCreate').click(); };
  $('closePlaylistPicker').onclick = () => closeModal('playlistPickerModal');
  showModal('playlistPickerModal');
}

function addToPlaylistPrompt(file) {
  showPlaylistPicker(file, async name => {
    if (!S.playlists[name]) S.playlists[name] = [];
    S.playlists[name].push(file);
    await savePlaylists();
    renderPlaylistList();
    toast(`Added to "${name}"`, 'success');
  });
}

// ─── Library ──────────────────────────────────────────────────────────────────
$('addFolderBtn').onclick = () => {
  showPlaylistPicker(null, async name => {
    const data = await get(`/api/list?path=${encodeURIComponent(S.currentPath)}`);
    const files = (data?.files || []).filter(f => f.type?.startsWith('audio/'));
    if (!S.playlists[name]) S.playlists[name] = [];
    S.playlists[name].push(...files);
    await savePlaylists();
    renderPlaylistList();
    toast(`Added ${files.length} tracks to "${name}"`, 'success');
  });
};

async function browseFolder(relPath) {
  S.currentPath = relPath;
  const data = await get(`/api/list?path=${encodeURIComponent(relPath)}`);
  if (!data) return;
  renderBreadcrumb(relPath);
  renderFolders(data.folders || []);
  renderFiles(data.files || [], $('files'));
}

function renderBreadcrumb(relPath) {
  const el = $('breadcrumb');
  el.innerHTML = '';
  const parts = relPath ? relPath.split('/') : [];
  const home = document.createElement('a');
  home.textContent = '🏠 Library'; home.href = '#';
  home.onclick = e => { e.preventDefault(); browseFolder(''); };
  el.appendChild(home);
  let built = '';
  parts.filter(Boolean).forEach((p, i) => {
    built += (built ? '/' : '') + p;
    el.append(' › ');
    const a = document.createElement('a'); a.href = '#';
    a.textContent = p;
    const path = built;
    a.onclick = e => { e.preventDefault(); browseFolder(path); };
    el.appendChild(a);
  });
}

function renderFolders(folders) {
  const el = $('folders');
  el.innerHTML = '';
  folders.forEach(f => {
    const btn = document.createElement('button');
    btn.className = 'folder-card';
    btn.innerHTML = `<span class="folder-icon">📁</span><span>${esc(f.name)}</span>`;
    btn.onclick = () => browseFolder(f.relPath);
    el.appendChild(btn);
  });
}

// ─── Track rows ───────────────────────────────────────────────────────────────
function coverUrl(relPath) {
  return `/cover?path=${encodeURIComponent(relPath)}&token=${SESSION?.token || ''}`;
}

function streamUrl(relPath) {
  return `/stream?path=${encodeURIComponent(relPath)}&token=${SESSION?.token || ''}`;
}

function renderFiles(files, container, activeGenre) {
  const el = container || $('files');
  el.innerHTML = '';
  const audio = files.filter(f => f.type?.startsWith('audio/') || f.type?.startsWith('video/'));
  audio.forEach((f, i) => el.appendChild(makeTrackRow(f, i, audio, container, activeGenre)));
}

function makeTrackRow(f, idx, allFiles, container, activeGenre) {
  const row = document.createElement('div');
  row.className = 'track';

  const img = document.createElement('img');
  img.className = 'cover';
  img.src = coverUrl(f.relPath);
  img.onerror = () => { img.style.visibility = 'hidden'; };

  const meta = document.createElement('div');
  meta.style.minWidth = '0';
  meta.innerHTML = `<div class="title">${esc(f.title || f.name)}</div><div class="sub">${esc(f.artist || '')}</div>`;

  if (activeGenre) {
    const pill = document.createElement('span');
    pill.className = 'genre-pill';
    pill.innerHTML = `${esc(activeGenre)} <button class="genre-pill-remove" title="Remove from ${esc(activeGenre)}">✕</button>`;
    pill.querySelector('.genre-pill-remove').onclick = async e => {
      e.stopPropagation();
      const r = await post('/api/genres/untag', { path: f.relPath, genre: activeGenre });
      if (r?.ok) { row.remove(); await loadGenres(); toast('Removed from genre', 'success'); }
    };
    meta.appendChild(pill);
  }

  const actions = document.createElement('div');
  actions.className = 'track-actions';

  const playBtn = document.createElement('button');
  playBtn.className = 'btn-pill'; playBtn.textContent = '▶';
  playBtn.onclick = () => playFrom(allFiles, idx);

  const addBtn = document.createElement('button');
  addBtn.className = 'btn-pill'; addBtn.textContent = '＋'; addBtn.title = 'Add to playlist';
  addBtn.onclick = () => addToPlaylistPrompt(f);

  const tagBtn = document.createElement('button');
  tagBtn.className = 'btn-pill'; tagBtn.textContent = '🏷'; tagBtn.title = 'Set genre';
  tagBtn.onclick = () => showGenreTagPrompt(f.relPath, f.title || f.name);

  actions.append(playBtn, addBtn, tagBtn);
  row.append(img, meta, actions);
  return row;
}

// ─── Playback ─────────────────────────────────────────────────────────────────
const audio   = $('audio');
const seekBar = $('seekBar');
const volBar  = $('volumeBar');

let repeat = false;

function playFrom(files, idx) {
  const audio_files = files.filter(f => f.type?.startsWith('audio/') || f.type?.startsWith('video/'));
  S.queue    = audio_files;
  S.queueIdx = idx;
  playTrack(audio_files[idx]);
  navigate('player');
}

function playTrack(f) {
  if (!f) return;
  audio.src = streamUrl(f.relPath);
  audio.play();
  $('trackTitle').textContent  = f.title  || f.name;
  $('trackArtist').textContent = f.artist || '—';
  $('cover').src = coverUrl(f.relPath);
  $('cover').classList.add('playing');
  $('playPauseBtn').textContent = '⏸';
  $('playPauseBtn').classList.remove('paused');
  $('playerBg').style.backgroundImage = `url('${coverUrl(f.relPath)}')`;
  $('playerBg').style.backgroundSize  = 'cover';
  $('playerBg').style.backgroundPosition = 'center';
  updateMiniPlayer(f);
  pushRecent(f);
}

// Single set of play/pause listeners — update both full player and mini player
audio.addEventListener('play', () => {
  $('playPauseBtn').textContent = '⏸';
  $('playPauseBtn').classList.remove('paused');
  $('cover').classList.add('playing');
  $('miniPlay').textContent = '⏸';
  $('miniPlay').classList.remove('paused');
});
audio.addEventListener('pause', () => {
  $('playPauseBtn').textContent = '▶';
  $('playPauseBtn').classList.add('paused');
  $('cover').classList.remove('playing');
  $('miniPlay').textContent = '▶';
  $('miniPlay').classList.add('paused');
});

audio.addEventListener('ended', () => {
  if (repeat) { audio.currentTime = 0; audio.play(); return; }
  const next = S.shuffle
    ? Math.floor(Math.random() * S.queue.length)
    : S.queueIdx + 1;
  if (next < S.queue.length) { S.queueIdx = next; playTrack(S.queue[next]); }
});

audio.addEventListener('timeupdate', () => {
  if (!audio.duration) return;
  const pct = (audio.currentTime / audio.duration) * 100;
  // Full player seek bar
  seekBar.value = pct;
  seekBar.style.backgroundSize = `${pct}% 100%`;
  $('timeNow').textContent = fmt(audio.currentTime);
  $('timeDur').textContent = fmt(audio.duration);
  // Mini player progress strip
  $('miniProgress').style.width = `${pct}%`;
});

seekBar.addEventListener('input', () => {
  if (audio.duration) {
    audio.currentTime = (seekBar.value / 100) * audio.duration;
    seekBar.style.backgroundSize = `${seekBar.value}% 100%`;
  }
});

volBar.addEventListener('input', () => {
  audio.volume = volBar.value / 100;
  volBar.style.backgroundSize = `${volBar.value}% 100%`;
});
volBar.style.backgroundSize = '100% 100%';

function fmt(s) {
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2,'0')}`;
}

$('playPauseBtn').onclick = () => audio.paused ? audio.play() : audio.pause();
$('prevBtn').onclick = () => { if (S.queueIdx > 0) { S.queueIdx--; playTrack(S.queue[S.queueIdx]); } };
$('nextBtn').onclick = () => { if (S.queueIdx < S.queue.length - 1) { S.queueIdx++; playTrack(S.queue[S.queueIdx]); } };

$('shuffleBtn').onclick = () => {
  S.shuffle = !S.shuffle;
  $('shuffleBtn').classList.toggle('active', S.shuffle);
};

$('repeatBtn').onclick = () => {
  repeat = !repeat;
  $('repeatBtn').classList.toggle('active', repeat);
};

$('likeBtn').onclick = () => {
  $('likeBtn').classList.toggle('liked');
  $('likeBtn').textContent = $('likeBtn').classList.contains('liked') ? '♥' : '♡';
};

// ─── Mini Player ──────────────────────────────────────────────────────────────
function updateMiniPlayer(f) {
  if (!f) return;
  $('miniCover').src          = coverUrl(f.relPath);
  $('miniTitle').textContent  = f.title  || f.name;
  $('miniArtist').textContent = f.artist || '—';
  $('miniPlayer').classList.remove('hidden');
  document.getElementById('app').classList.add('with-miniplayer');
}

// Click anywhere on mini info → go to full player
$('miniPlayerInfo').onclick = () => navigate('player');
$('miniCover').onclick      = () => navigate('player');

$('miniPlay').onclick = e => {
  e.stopPropagation();
  audio.paused ? audio.play() : audio.pause();
};
$('miniPrev').onclick = e => {
  e.stopPropagation();
  if (S.queueIdx > 0) { S.queueIdx--; playTrack(S.queue[S.queueIdx]); }
};
$('miniNext').onclick = e => {
  e.stopPropagation();
  if (S.queueIdx < S.queue.length - 1) { S.queueIdx++; playTrack(S.queue[S.queueIdx]); }
};

audio.addEventListener('play',  () => {
  $('miniPlay').textContent = '⏸';
  $('miniPlay').classList.remove('paused');
});
audio.addEventListener('pause', () => {
  $('miniPlay').textContent = '▶';
  $('miniPlay').classList.add('paused');
});
$('changePassBtn').onclick = async () => {
  const oldPassword = $('oldPass').value;
  const newPassword = $('newPass').value;
  const confirm2    = $('newPass2').value;
  if (newPassword !== confirm2) return toast('New passwords do not match', 'error');
  const r = await post('/api/auth/password', { oldPassword, newPassword });
  if (r?.ok) {
    toast('Password updated — please sign in again', 'success');
    setTimeout(() => { saveSession(null); location.reload(); }, 2000);
  } else {
    toast(r?.error || 'Failed to update password', 'error');
  }
};

$('syncNowBtn').onclick = async () => {
  await Promise.all([loadRecent(), loadPlaylists(), loadGenres()]);
  toast('Synced!', 'success');
};

$('clearRecent').onclick = async () => {
  const ok = await customConfirm('Clear your recent play history?');
  if (!ok) return;
  await del('/api/recent');
  loadRecent();
  toast('History cleared', 'success');
};

// ─── Search ───────────────────────────────────────────────────────────────────
let _searchTimer = null;

$('searchInput').addEventListener('input', () => {
  const q = $('searchInput').value.trim();
  $('searchClear').classList.toggle('hidden', !q);
  clearTimeout(_searchTimer);
  if (!q) { navigate('home'); return; }
  navigate('search');
  $('searchResults').innerHTML = '<div style="padding:16px;color:var(--muted)">Searching…</div>';
  _searchTimer = setTimeout(() => runSearch(q), 350);
});

$('searchClear').onclick = () => {
  $('searchInput').value = '';
  $('searchClear').classList.add('hidden');
  navigate('home');
  $('searchInput').focus();
};

async function runSearch(q) {
  const data = await get(`/api/search?q=${encodeURIComponent(q)}`);
  const el   = $('searchResults');
  el.innerHTML = '';
  if (!data) return;
  if (!data.results?.length) {
    el.innerHTML = `<div style="padding:16px;color:var(--muted)">No results for "<strong>${esc(q)}</strong>"</div>`;
    return;
  }
  const header = document.createElement('p');
  header.style.cssText = 'padding:0 4px 12px;color:var(--muted);font-size:.82rem';
  header.textContent = `${data.results.length} result${data.results.length !== 1 ? 's' : ''} for "${q}"`;
  el.appendChild(header);
  data.results.forEach((f, i) => el.appendChild(makeTrackRow(f, i, data.results, el)));
}

// ─── Admin ────────────────────────────────────────────────────────────────────
async function loadAdminUsers() {
  const data = await get('/api/admin/users');
  if (!data) return;
  const el = $('adminUserList');
  el.innerHTML = '';
  if (!data.users?.length) {
    el.innerHTML = '<div style="color:var(--muted);font-size:.85rem">No users found.</div>';
    return;
  }
  for (const u of data.users) {
    const row = document.createElement('div');
    row.className = 'admin-user-row';
    const isSelf = u.username === SESSION.username;

    row.innerHTML = `
      <div class="admin-user-info">
        <span class="admin-user-name">${esc(u.displayName || u.username)}</span>
        <span class="admin-user-sub">@${esc(u.username)}${u.isAdmin ? ' · Admin' : ''}${isSelf ? ' · You' : ''}</span>
      </div>`;

    const btns = document.createElement('div');
    btns.className = 'admin-user-btns';

    if (!isSelf) {
      const resetBtn = document.createElement('button');
      resetBtn.className = 'btn-pill';
      resetBtn.textContent = '🔑 Reset PW';
      resetBtn.onclick = () => showResetPass(u.username);

      const toggleAdmin = document.createElement('button');
      toggleAdmin.className = 'btn-pill';
      toggleAdmin.textContent = u.isAdmin ? '⬇ Remove Admin' : '⬆ Make Admin';
      toggleAdmin.onclick = async () => {
        const r = await post('/api/admin/set-admin', { username: u.username, isAdmin: !u.isAdmin });
        if (r?.ok) { toast(`Updated ${u.username}`, 'success'); loadAdminUsers(); }
        else toast(r?.error || 'Failed', 'error');
      };

      const delBtn = document.createElement('button');
      delBtn.className = 'btn-pill';
      delBtn.style.color = 'var(--red)';
      delBtn.textContent = '✕ Delete';
      delBtn.onclick = async () => {
        const ok = await customConfirm(`Delete user "${u.username}"? This cannot be undone.`);
        if (!ok) return;
        const r = await del('/api/admin/user', { username: u.username });
        if (r?.ok) { toast(`Deleted ${u.username}`, 'success'); loadAdminUsers(); }
        else toast(r?.error || 'Failed', 'error');
      };

      btns.append(resetBtn, toggleAdmin, delBtn);
    } else {
      btns.innerHTML = '<span style="color:var(--muted);font-size:.8rem">Your account</span>';
    }

    row.appendChild(btns);
    el.appendChild(row);
  }
}

$('adminCreateBtn').onclick = async () => {
  const username = $('adminNewUser').value.trim();
  const password = $('adminNewPass').value;
  const msg = $('adminCreateMsg');
  msg.textContent = '';
  const r = await post('/api/admin/create-user', { username, password });
  if (r?.ok) {
    msg.style.color = 'var(--green)';
    msg.textContent = `✓ Created account "${r.username}"`;
    $('adminNewUser').value = '';
    $('adminNewPass').value = '';
    loadAdminUsers();
  } else {
    msg.style.color = 'var(--red)';
    msg.textContent = r?.error || 'Failed to create user.';
  }
};

function showResetPass(username) {
  $('resetPassTarget').textContent = username;
  $('resetPassNew').value = '';
  $('resetPassMsg').textContent = '';
  $('resetPassCard').classList.remove('hidden');
  $('resetPassNew').focus();
}

$('resetPassConfirm').onclick = async () => {
  const username = $('resetPassTarget').textContent;
  const newPassword = $('resetPassNew').value;
  const msg = $('resetPassMsg');
  const r = await post('/api/admin/reset-password', { username, newPassword });
  if (r?.ok) {
    msg.style.color = 'var(--green)';
    msg.textContent = '✓ Password updated. User will be logged out.';
    setTimeout(() => $('resetPassCard').classList.add('hidden'), 2000);
  } else {
    msg.style.color = 'var(--red)';
    msg.textContent = r?.error || 'Failed.';
  }
};

$('resetPassCancel').onclick = () => $('resetPassCard').classList.add('hidden');
$('resetPassNew').addEventListener('keydown', e => { if (e.key === 'Enter') $('resetPassConfirm').click(); });
$('adminNewPass').addEventListener('keydown', e => { if (e.key === 'Enter') $('adminCreateBtn').click(); });

// ─── Boot ─────────────────────────────────────────────────────────────────────
if (SESSION?.token) {
  fetch('/api/auth/me', { headers: authHeader() }).then(async r => {
    if (r.ok) {
      const data = await r.json();
      SESSION.username    = data.username;
      SESSION.displayName = data.displayName;
      SESSION.isAdmin     = data.isAdmin;
      saveSession(SESSION);
      launchApp();
    } else {
      saveSession(null);
      initAuth();
    }
  }).catch(() => initAuth());
} else {
  initAuth();
}
