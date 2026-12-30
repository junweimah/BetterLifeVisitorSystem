/* Better Life Visitor System — front end (no build step, no libraries). */
(() => {
  'use strict';

  const CFG = Object.assign({
    API_URL: '', ESTATE_NAME: 'Better Life', STREETS: ['8/7', '8/6'], TIMEZONE: 'Asia/Kuala_Lumpur',
    SHOW_HOW_IT_WORKS: false, CONTACT: 'the committee',
  }, window.APP_CONFIG || {});
  const DEMO = !String(CFG.API_URL || '').trim();
  const TZ = CFG.TIMEZONE;
  const PAGE_SIZE = 50;

  // ---------- small utilities ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  };
  const normPlate = (s) => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  // Plates are letters and digits only: no spaces (e.g. WXY1234).
  const cleanPlate = (s) => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  const normHouse = (s) => String(s || '').toUpperCase().replace(/\s+/g, '');

  const fmtYmd = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  const fmtHms = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  // Build yyyy-mm-dd from parts: some browsers format en-CA dates differently.
  const ymd = (d) => { const p = {}; fmtYmd.formatToParts(d).forEach((x) => { p[x.type] = x.value; }); return `${p.year}-${p.month}-${p.day}`; };
  const hms = (d) => fmtHms.format(d);
  const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
  const prettyDate = (s) => {
    const today = ymd(new Date());
    if (s === today) return 'Today';
    if (s === addDays(today, -1)) return 'Yesterday';
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: y === Number(today.slice(0, 4)) ? undefined : 'numeric' });
  };
  const hm = (t) => String(t || '').slice(0, 5);
  // Each street gets its own colour (st-0, st-1, …) so 8/7 and 8/6 are easy to tell apart.
  const streetCls = (s) => 'st-' + Math.max(0, CFG.STREETS.indexOf(s)) % 4;
  const streetTag = (s) => `<span class="street-tag ${streetCls(s)}">${esc(s)}</span>`;
  // Time-of-day periods (same as PERIODS in backend/Code.gs), by starting hour.
  const PERIODS = [['Midnight', 0], ['Morning', 5], ['Afternoon', 12], ['Evening', 17], ['Night', 20]];
  const periodOf = (time) => { const h = Number(String(time || '').slice(0, 2)); let n = PERIODS[0][0]; PERIODS.forEach(([name, from]) => { if (h >= from) n = name; }); return n; };
  const periodOfRec = (r) => r.period || periodOf(r.time);
  const periodTag = (p) => `<span class="period-tag pd-${esc(p.toLowerCase())}">${esc(p)}</span>`;
  // House numbers that exist on each street (same rule as HOUSES in backend/Code.gs).
  const HOUSES = { '8/7': { max: 76 }, '8/6': { max: 75, odd: true } };
  // Returns a message if the house number does not exist on that street, otherwise ''.
  const houseProblem = (street, house) => {
    const rule = HOUSES[street];
    if (!rule || !house) return '';
    const n = Number(house);
    if (!Number.isInteger(n) || n < 1 || n > rule.max || (rule.odd && n % 2 === 0)) {
      return `No. ${house} is not on ${street}. ` + (rule.odd
        ? `${street} has odd numbers only: 1, 3, 5 … ${rule.max}.`
        : `House numbers on ${street} are 1 to ${rule.max}.`);
    }
    return '';
  };
  const REASONS = ['Visiting family / friends', 'Delivery', 'Grab / taxi', 'Contractor / repair', 'House Viewing'];

  const ICON = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/></svg>',
    camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h2l1.6-2h5.8l1.6 2h2A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><circle cx="12" cy="13" r="3.8"/></svg>',
    id: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.6-1.4 1.7-2 3-2s2.4.6 3 2"/><path d="M15 10h3M15 13h3"/></svg>',
    car: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 16V11l2-5h10l2 5v5"/><path d="M3 16h18v3H3z"/><circle cx="7.5" cy="13" r=".5"/><circle cx="16.5" cy="13" r=".5"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5"/><path d="M5 12h11"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>',
    offline: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8.8a15 15 0 0 1 4.2-2.6M9.9 5.2A15 15 0 0 1 22 8.8"/><path d="M5 12.6a10 10 0 0 1 3.4-2M13.5 10.2A10 10 0 0 1 19 12.6"/><path d="M8.5 16.1a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r=".8" fill="currentColor"/><path d="M3 3l18 18"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  };

  // ---------- toast ----------
  let toastTimer = null;
  function toast(msg, kind) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast' + (kind === 'error' ? ' error' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, kind === 'error' ? 6000 : 2500);
  }

  // ---------- session ----------
  let session = store.get('vs_session', null);
  if (session && session.exp && session.exp < Date.now()) session = null;
  function setSession(s) { session = s; if (s) store.set('vs_session', s); else store.del('vs_session'); }

  // ---------- API ----------
  class AuthError extends Error {}
  class NetworkError extends Error {}

  async function api(action, payload) {
    const body = Object.assign({ action, token: session && session.token }, payload || {});
    let data;
    if (DEMO) {
      data = await Demo.call(body);
    } else {
      let res;
      try {
        res = await fetch(CFG.API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // avoids a CORS preflight with Apps Script
          body: JSON.stringify(body),
          redirect: 'follow',
        });
      } catch (e) {
        setOnline(false);
        throw new NetworkError('No internet connection.');
      }
      // A page that is not JSON usually means a Wi-Fi login page or no real internet.
      try { data = await res.json(); } catch (e) { setOnline(false); throw new NetworkError('No working internet connection (server not reachable).'); }
      setOnline(true);
    }
    if (!data.ok) {
      if (data.code === 'AUTH') throw new AuthError(data.error || 'Please log in again.');
      throw new Error(data.error || 'Something went wrong.');
    }
    return data;
  }

  function handleError(err) {
    if (err instanceof AuthError) {
      setSession(null);
      renderLogin(err.message);
      return;
    }
    toast(err.message || String(err), 'error');
  }

  // ---------- Demo backend (localStorage) ----------
  const Demo = {
    users: { admin: { password: 'admin', role: 'admin', name: 'Admin' }, guard: { password: 'guard', role: 'guard', name: 'Guard' } },
    records() {
      let r = store.get('vs_demo_records', null);
      if (!r) { r = this.seed(); store.set('vs_demo_records', r); }
      return r;
    },
    seed() {
      const plates = ['WXY1234', 'BMK8821', 'VEA302', 'JRT5590', 'PKN77', 'WB4410K', 'BPQ6123', 'VDE9001', 'AKC318', 'WTU2667'];
      const notes = ['Visiting family / friends', 'Delivery', 'Grab / taxi', 'Contractor - aircond service', 'Visiting family / friends', 'Delivery - Lalamove', 'Family visit', 'Grab / taxi', 'House Viewing', 'Delivery'];
      const out = [];
      const now = Date.now();
      let seq = 0;
      for (let i = 1; i < 47; i++) {
        const t = new Date(now - (i * 5.3 + (i % 3)) * 3600 * 1000);
        const hour = Number(hms(t).slice(0, 2));
        if (hour < 7 || hour > 22) continue;
        const p = plates[(i * 7) % plates.length];
        const id = 'DEMO-' + (++seq);
        out.push({
          id, ts: t.toISOString(), date: ymd(t), time: hms(t),
          street: CFG.STREETS[i % CFG.STREETS.length], house: String([12, 3, 27, 8, 15, 21, 5, 30][(i * 3) % 8]),
          plate: p, licensePhotoId: 'seed:' + id, platePhotoId: i % 4 === 0 ? 'seedplate:' + p : '',
          by: 'guard', notes: notes[i % notes.length],
        });
      }
      return out;
    },
    async call(req) {
      await sleep(250 + Math.random() * 250);
      if (req.action === 'ping') return { ok: true };
      if (req.action === 'login') {
        const u = String(req.username || '').trim().toLowerCase();
        const acct = this.users[u];
        if (!acct || acct.password !== req.password) return { ok: false, error: 'Wrong username or password.' };
        return { ok: true, token: 'demo.' + u, user: { u, r: acct.role, name: acct.name }, exp: Date.now() + 7 * 864e5 };
      }
      const u = String(req.token || '').split('.')[1];
      const acct = this.users[u];
      if (!acct) return { ok: false, code: 'AUTH', error: 'Please log in again.' };
      const user = { u, r: acct.role, name: acct.name };
      if (req.action === 'submit') {
        if (!String(req.notes || '').trim()) return { ok: false, error: 'Please enter the note/reason for the visit.' };
        const dup = req.clientId && this.records().find((r) => r.clientId === req.clientId);
        if (dup) return { ok: true, record: dup, duplicate: true };
        const received = new Date();
        const cap = req.capturedAt ? new Date(req.capturedAt) : received;
        const now = received - cap > 120000 && received - cap < 30 * 864e5 ? cap : received;
        const id = 'DEMO-' + now.getTime() + '-' + Math.random().toString(36).slice(2, 6);
        const rec = {
          clientId: req.clientId || '', syncedAt: received.toISOString(),
          id, ts: now.toISOString(), date: ymd(now), time: hms(now), street: req.street,
          house: String(req.house || '').toUpperCase(), plate: cleanPlate(req.plate).trim(),
          licensePhotoId: 'local:' + id + ':lic', platePhotoId: req.platePhoto ? 'local:' + id + ':plate' : '',
          by: req.savedBy || u, notes: req.notes || '',
        };
        store.set('vs_demo_photo_' + rec.licensePhotoId, req.licensePhoto);
        if (req.platePhoto && !store.set('vs_demo_photo_' + rec.platePhotoId, req.platePhoto)) rec.platePhotoId = '';
        const all = this.records(); all.push(rec);
        if (!store.set('vs_demo_records', all)) return { ok: false, error: 'Demo storage on this device is full. Clear site data to reset.' };
        return { ok: true, record: rec };
      }
      if (req.action === 'recent') {
        const t = ymd(new Date());
        const [from, to] = req.range === '7d' ? [addDays(t, -6), t] : [addDays(t, -1), addDays(t, -1)];
        return { ok: true, records: this.records().filter((r) => r.date >= from && r.date <= to).sort((a, b) => (a.ts < b.ts ? 1 : -1)) };
      }
      if (req.action === 'today') {
        const d = ymd(new Date());
        return { ok: true, records: this.records().filter((r) => r.date === d).sort((a, b) => (a.ts < b.ts ? 1 : -1)) };
      }
      if (user.r !== 'admin') return { ok: false, error: 'Only the admin can do this.' };
      if (req.action === 'list') {
        const from = req.from || '0000', to = req.to || '9999';
        const recs = this.records().filter((r) => r.date >= from && r.date <= to).sort((a, b) => (a.ts < b.ts ? 1 : -1));
        return { ok: true, records: recs, truncated: false };
      }
      if (req.action === 'info') {
        const d = this.records().map((r) => r.date).sort();
        return { ok: true, visits: d.length, since: d[0] || '', keepPhotoDays: 90, cleanupOn: true, lastCleanup: { at: new Date().toISOString(), photos: 0 }, sheetUrl: '', folderUrl: '' };
      }
      if (req.action === 'photo') {
        const id = String(req.id);
        if (id.startsWith('seed:')) return { ok: true, dataUrl: demoLicense(id) };
        if (id.startsWith('seedplate:')) return { ok: true, dataUrl: demoPlate(id.slice(10)) };
        const d = store.get('vs_demo_photo_' + id, null);
        return d ? { ok: true, dataUrl: d } : { ok: false, error: 'Photo not found.' };
      }
      return { ok: false, error: 'Unknown action.' };
    },
  };

  function demoLicense(seed) {
    const c = document.createElement('canvas'); c.width = 640; c.height = 404;
    const g = c.getContext('2d');
    g.fillStyle = '#dfe9f3'; g.fillRect(0, 0, 640, 404);
    g.fillStyle = '#2f5d8a'; g.fillRect(0, 0, 640, 64);
    g.fillStyle = '#fff'; g.font = 'bold 26px system-ui, sans-serif'; g.fillText('SAMPLE DRIVING LICENCE (DEMO)', 24, 42);
    g.fillStyle = '#b9c7d6'; g.fillRect(28, 96, 150, 190);
    g.fillStyle = '#8ea3b8'; g.beginPath(); g.arc(103, 165, 42, 0, Math.PI * 2); g.fill(); g.fillRect(48, 220, 110, 66);
    g.fillStyle = '#1d2b3a'; g.font = '20px system-ui, sans-serif';
    ['Name: DEMO VISITOR', 'ID: 000000-00-0000', 'Class: D', 'Valid to: 01/01/2030', 'Ref: ' + seed.slice(-6)].forEach((t, i) => g.fillText(t, 210, 120 + i * 36));
    return c.toDataURL('image/jpeg', 0.8);
  }
  function demoPlate(p) {
    const c = document.createElement('canvas'); c.width = 640; c.height = 300;
    const g = c.getContext('2d');
    g.fillStyle = '#6b7780'; g.fillRect(0, 0, 640, 300);
    g.fillStyle = '#111'; g.fillRect(110, 100, 420, 100);
    g.fillStyle = '#fff'; g.font = 'bold 60px ui-monospace, monospace'; g.textAlign = 'center'; g.fillText(p, 320, 172);
    return c.toDataURL('image/jpeg', 0.8);
  }

  // ---------- Outbox: entries saved on this phone until uploaded ----------
  // IndexedDB holds far more than localStorage (hundreds of photos), and
  // survives closing the browser or restarting the phone.
  const Outbox = (() => {
    let dbp = null;
    const open = () => {
      if (!dbp) {
        dbp = new Promise((resolve, reject) => {
          if (!window.indexedDB) return reject(new Error('Phone storage not available'));
          const r = indexedDB.open('better_life_visitor_outbox', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('entries', { keyPath: 'clientId' });
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error || new Error('Phone storage not available'));
        });
        dbp.catch(() => { dbp = null; });
      }
      return dbp;
    };
    const run = (mode, fn) => open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction('entries', mode);
      const req = fn(t.objectStore('entries'));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error || new Error('Phone storage error'));
      t.onabort = () => reject(t.error || new Error('Phone storage is full'));
    }));
    return {
      put: (e) => run('readwrite', (st) => st.put(e)),
      del: (id) => run('readwrite', (st) => st.delete(id)),
      all: () => run('readonly', (st) => st.getAll()).then((l) => (l || []).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))),
    };
  })();

  const newClientId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID()
    : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10));

  // A saved entry, shaped like a server record, for showing on screen.
  const localRecord = (e) => {
    const d = new Date(e.createdAt);
    return { clientId: e.clientId, date: ymd(d), time: hms(d), plate: e.payload.plate, house: e.payload.house,
      street: e.payload.street, notes: e.payload.notes, pending: true, lastError: e.lastError || '' };
  };

  const Sync = { online: DEMO ? true : navigator.onLine !== false, syncing: false, pending: 0, authNeeded: false, lastError: '' };

  function setOnline(v) {
    if (Sync.online === v) return;
    Sync.online = v;
    paintNet();
    if (v) { // back online: upload what is waiting and refresh today's list
      loadRecent();
      if (Sync.pending) setTimeout(() => syncNow(), 300);
    }
  }

  async function refreshPending() {
    try { Sync.pending = (await Outbox.all()).length; } catch (e) { /* storage unavailable */ }
    paintNet();
  }

  /** Upload waiting entries, oldest first. Safe to call any time. */
  async function syncNow(manual) {
    if (Sync.syncing || !session) return;
    let list;
    try { list = await Outbox.all(); } catch (e) { return; }
    Sync.pending = list.length;
    if (!list.length) { paintNet(); if (manual) toast('Nothing waiting to upload.'); return; }
    Sync.syncing = true; Sync.lastError = ''; paintNet();
    let done = 0;
    for (const e of list) {
      try {
        await api('submit', Object.assign({}, e.payload, { clientId: e.clientId, savedBy: e.user || '', capturedAt: e.createdAt, deviceTime: e.createdAt }));
        await Outbox.del(e.clientId);
        done++; Sync.pending--; Sync.authNeeded = false;
        paintNet(); paintSaveStatus(e.clientId, 'uploaded');
      } catch (err) {
        if (err instanceof NetworkError) break;               // still offline: try again later
        if (err instanceof AuthError) { Sync.authNeeded = true; break; }
        e.attempts = (e.attempts || 0) + 1;                   // the server refused this entry
        e.lastError = err.message; Sync.lastError = err.message;
        await Outbox.put(e).catch(() => {});
      }
    }
    Sync.syncing = false;
    await refreshPending();
    paintSaveStatus();
    if (done) { toast(`${done} saved entr${done === 1 ? 'y' : 'ies'} uploaded.`); A.loaded = false; loadRecent(); }
    else if (manual && !Sync.online) toast('Still no internet. The entries are safe on this phone.', 'error');
  }

  function ping() { if (!DEMO) api('ping').catch(() => {}); }

  // The banner under the header: no internet / waiting to upload / login needed.
  function paintNet() {
    const el = $('#netBanner');
    if (!el) return;
    const n = Sync.pending;
    const ent = (k) => `${k} entr${k === 1 ? 'y' : 'ies'}`;
    let cls = '', html = '';
    if (Sync.authNeeded) {
      cls = 'bad';
      html = `<span><b>Your login has ended.</b> ${n ? `Log in again to upload ${ent(n)} saved on this phone.` : 'Please log in again.'}</span><button class="nb-btn" data-net="login">Log in</button>`;
    } else if (!Sync.online) {
      cls = 'bad';
      html = `${ICON.offline}<span><b>No internet.</b> ${n ? `<b>${ent(n)}</b> saved on this phone, waiting.` : 'Entries will be saved on this phone.'} They upload automatically when the internet is back.</span>${n ? '<button class="nb-btn" data-net="sync">Sync now</button>' : ''}`;
    } else if (Sync.syncing && n) {
      cls = 'info';
      html = `<span class="nb-spin"></span><span>Uploading ${ent(n)} saved on this phone…</span>`;
    } else if (n) {
      cls = 'warn';
      html = `<span><b>${ent(n)}</b> saved on this phone, not uploaded yet.${Sync.lastError ? ` <small>(${esc(Sync.lastError)})</small>` : ''}</span><button class="nb-btn" data-net="sync">Sync now</button>`;
    }
    el.className = 'net-banner ' + cls;
    el.hidden = !html;
    el.innerHTML = html;
    const sb = $('[data-net="sync"]', el); if (sb) sb.onclick = () => syncNow(true);
    const lb = $('[data-net="login"]', el); if (lb) lb.onclick = () => { setSession(null); Sync.authNeeded = false; renderLogin(); };
  }

  // Status line on the "Visitor saved" screen.
  function paintSaveStatus(id, state) {
    const el = $('#saveStatus');
    if (!el || (id && el.dataset.id !== id)) return;
    if (state === 'uploaded') el.dataset.state = 'uploaded';
    if (el.dataset.state === 'uploaded') { el.innerHTML = `${ICON.check}<span>Uploaded</span>`; el.className = 'save-status ok'; return; }
    if (Sync.syncing) { el.innerHTML = '<span class="nb-spin"></span><span>Uploading…</span>'; el.className = 'save-status'; return; }
    el.innerHTML = `${ICON.offline}<span>${Sync.online ? 'Saved on this phone. It will upload shortly.' : 'No internet. Saved on this phone. It will upload when the internet is back.'}</span>`;
    el.className = 'save-status wait';
  }

  // ---------- image compression ----------
  async function compressImage(file, maxDim = 1600, quality = 0.72) {
    let src, w, h;
    try {
      src = await createImageBitmap(file, { imageOrientation: 'from-image' });
      w = src.width; h = src.height;
    } catch (e) {
      src = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Could not read the photo. Please try again.'));
        img.src = URL.createObjectURL(file);
      });
      w = src.naturalWidth; h = src.naturalHeight;
    }
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const cw = Math.round(w * scale), ch = Math.round(h * scale);
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch);
    g.drawImage(src, 0, 0, cw, ch);
    if (src.close) src.close();
    return c.toDataURL('image/jpeg', quality);
  }

  // ---------- shell ----------
  const app = $('#app');

  function header(sub) {
    const u = session && session.user;
    return `
      <header class="topbar">
        <div class="brand">
          <div class="brand-mark">${ICON.home}</div>
          <div class="brand-text"><strong>${esc(CFG.ESTATE_NAME)} Visitor Log</strong><span>${esc(sub)}</span></div>
        </div>
        ${u ? `<span class="who">${esc(u.name)}</span><button class="icon-btn" id="logoutBtn" aria-label="Log out">${ICON.logout}</button>` : ''}
      </header>
      <div id="netBanner" class="net-banner" role="status" hidden></div>
      ${DEMO ? '<div class="demo-banner"><b>Demo mode</b> — data stays on this device. Set API_URL in config.js to go live.</div>' : ''}`;
  }

  function bindLogout() {
    const b = $('#logoutBtn');
    if (b) b.onclick = () => {
      const n = Sync.pending;
      const msg = n ? `${n} entr${n === 1 ? 'y is' : 'ies are'} saved on this phone but not uploaded yet.\nThey stay safe on this phone and upload after you log in again.\n\nLog out anyway?` : 'Log out?';
      if (!confirm(msg)) return;
      setSession(null); renderLogin();
    };
    paintNet();
  }

  function route() {
    if (!session) return renderLogin();
    if (session.user.r === 'admin') return renderAdmin();
    return renderGuard();
  }

  // ---------- Login ----------
  function renderLogin(message) {
    document.title = 'Log in · Visitor Log';
    app.innerHTML = `
      <div class="login">
        <form class="card login-card" id="loginForm" autocomplete="on">
          <div class="login-logo">${ICON.home}</div>
          <h1>${esc(CFG.ESTATE_NAME)} Visitor Log</h1>
          <p class="sub">Guards record visitors. Admin reviews them.</p>
          ${message ? `<div class="error">${esc(message)}</div>` : ''}
          ${DEMO ? '<div class="error demo-hint">Demo mode. Try <b>guard / guard</b> or <b>admin / admin</b>.</div>' : ''}
          <div class="stack">
            <div><label class="lbl" for="u">Username</label>
              <input class="input" id="u" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required></div>
            <div><label class="lbl" for="p">Password</label>
              <input class="input" id="p" name="password" type="password" autocomplete="current-password" required></div>
            <button class="btn primary block big" type="submit" id="loginBtn">Log in</button>
          </div>
        </form>
      </div>`;
    const form = $('#loginForm');
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('#loginBtn');
      btn.disabled = true; btn.textContent = 'Logging in…';
      try {
        const res = await api('login', { username: $('#u').value, password: $('#p').value });
        setSession({ token: res.token, user: res.user, exp: res.exp });
        A.loaded = false; A.records = [];
        Sync.authNeeded = false;
        route();
        syncNow(); // upload anything saved on this phone while logged out
      } catch (err) {
        renderLogin(err.message);
      }
    };
  }

  // ---------- Guard form ----------
  const blankForm = () => ({ license: null, platePhoto: null, plate: '', street: '', house: '', notes: '' });
  let form = blankForm();

  function renderGuard() {
    document.title = 'New visitor · Visitor Log';
    Recent.range = 'today'; Recent.shown = RECENT_PAGE; // a new entry always goes back to today's list
    app.innerHTML = header('Record a visitor') + `<main class="wrap">${guardFormHtml()}${recentHtml()}</main>`;
    bindLogout();
    bindGuardForm();
    bindRecent();
    loadRecent();
  }

  function guardFormHtml() {
    const streets = CFG.STREETS.map((s) => `<button type="button" role="radio" class="${streetCls(s)}" aria-checked="${form.street === s}" data-street="${esc(s)}" aria-label="Street ${esc(s)}">${esc(s)}</button>`).join('');
    return `
      <form id="visitForm" novalidate>
        <section class="field" id="fLicense">
          <div class="field-head"><span class="step">1</span><h2>Driver's license</h2></div>
          <label class="capture" id="licTile">
            <input type="file" accept="image/*" capture="environment" id="licInput" aria-label="Take photo of driver's license">
            <div id="licView"></div>
          </label>
        </section>

        <section class="field" id="fPlate">
          <div class="field-head"><span class="step">2</span><h2>Car plate number</h2></div>
          <input class="plate-input" id="plate" placeholder="WXY1234" maxlength="12" value="${esc(form.plate)}"
            autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="next" aria-label="Car plate number">
          <div class="mini-capture" id="plateCap"></div>
        </section>

        <section class="field" id="fStreet">
          <div class="field-head"><span class="step">3</span><h2>Street</h2></div>
          <div class="seg" role="radiogroup" aria-label="Street">${streets}</div>
        </section>

        <section class="field" id="fHouse">
          <div class="field-head"><span class="step">4</span><h2>House number</h2></div>
          <div class="house-row">
            <input class="input" id="house" maxlength="2" value="${esc(form.house)}" inputmode="numeric" pattern="[0-9]*"
              autocomplete="off" enterkeyhint="done" placeholder="e.g. 12" aria-label="House number" aria-describedby="houseErr">
          </div>
          <div class="field-error" id="houseErr" role="alert" hidden></div>
        </section>

        <section class="field" id="fNotes">
          <div class="field-head"><span class="step">5</span><h2>Note / Reason</h2></div>
          <div class="reason-chips">${REASONS.map((r) => `<button type="button" class="reason-chip" data-reason="${esc(r)}" aria-pressed="${form.notes === r}">${esc(r)}</button>`).join('')}</div>
          <textarea id="notes" class="notes-input" maxlength="300" rows="2" placeholder="Tap a reason above, or type it here">${esc(form.notes)}</textarea>
        </section>

        <div class="submit-bar"><div class="inner">
          <button type="submit" class="btn primary block big" id="saveBtn">Save entry</button>
        </div></div>
      </form>`;
  }

  // Entries from every device (loaded from the server, so the list is the same
  // on the guard phone and on any other browser). The guard can switch between
  // Today, Yesterday and Last 7 days, and also sees the reason and time of day.
  // The admin's New entry tab shows the plain list of today's entries.
  const RECENT_PAGE = 60;
  const RECENT_RANGES = [
    { key: 'today', label: 'Today', title: "Today's entries", empty: 'Nothing recorded yet today.' },
    { key: 'yesterday', label: 'Yesterday', title: "Yesterday's entries", empty: 'Nothing was recorded yesterday.' },
    { key: '7d', label: 'Last 7 days', title: 'Last 7 days', empty: 'Nothing recorded in the last 7 days.' },
  ];
  const Recent = { range: 'today', shown: RECENT_PAGE };
  const isGuard = () => !!session && session.user.r === 'guard';
  const recentRange = () => (isGuard() ? RECENT_RANGES.find((x) => x.key === Recent.range) : RECENT_RANGES[0]);

  function recentHtml() {
    const guard = isGuard();
    const chips = guard ? `<div class="chips" role="group" aria-label="Date range">${RECENT_RANGES.map((x) => `<button type="button" class="chip" data-recent="${x.key}" aria-pressed="${x.key === Recent.range}">${x.label}</button>`).join('')}</div>` : '';
    return `<section class="recent${guard ? ' detailed' : ''}" id="recent">
      <h3><span id="recentTitle">${recentRange().title}</span> <span class="count" id="recentCount">…</span></h3>
      ${chips}
      <div id="recentList"><div class="empty">Loading…</div></div>
    </section>`;
  }

  function bindRecent() {
    $$('[data-recent]').forEach((b) => b.onclick = () => {
      Recent.range = b.dataset.recent; Recent.shown = RECENT_PAGE;
      $$('[data-recent]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      $('#recentTitle').textContent = recentRange().title;
      loadRecent();
    });
  }

  async function loadRecent() {
    if (!$('#recentList')) return;
    const range = recentRange().key;
    const current = () => $('#recentList') && recentRange().key === range; // still the chosen range?
    const today = ymd(new Date());
    const cacheKey = range === 'today' ? 'vs_today_cache' : 'vs_recent_cache_' + range;
    const cache = store.get(cacheKey, null);
    const saved = cache && cache.date === today ? cache.records : null;
    await paintRecent(saved, { stale: true });
    try {
      const res = range === 'today' ? await api('today') : await api('recent', { range });
      const server = res.records || [];
      store.set(cacheKey, { date: today, records: server });
      if (current()) await paintRecent(server, { truncated: !!res.truncated });
    } catch (err) {
      if (err instanceof AuthError) { Sync.authNeeded = true; paintNet(); }
      if (!current()) return;
      const failed = err instanceof NetworkError || err instanceof AuthError ? ''
        : /unknown action/i.test(err.message) ? 'This list is not available yet. The admin needs to update the system.' : 'Could not load this list. ' + err.message;
      await paintRecent(saved, { stale: true, failed });
    }
  }

  // Entries waiting on this phone are listed first, marked "Not uploaded".
  async function paintRecent(server, state) {
    if (!$('#recentList')) return;
    const { key: range, empty } = recentRange();
    let pend = [];
    try { pend = (await Outbox.all()).map(localRecord).reverse(); } catch (e) { /* ignore */ }
    if (!$('#recentList') || recentRange().key !== range) return;
    const { stale, failed, truncated } = state;
    const guard = isGuard();
    const today = ymd(new Date());
    if (range === 'yesterday') pend = pend.filter((r) => r.date === addDays(today, -1));
    if (range === '7d') pend = pend.filter((r) => r.date >= addDays(today, -6));
    const pendIds = new Set(pend.map((r) => r.clientId));
    const srv = (server || []).filter((r) => !r.clientId || !pendIds.has(r.clientId));
    const waiting = (r) => (r.pending ? `<small class="nu">${r.date === today ? '' : esc(prettyDate(r.date)) + ' · '}Not uploaded</small>` : '');
    const time = (r) => `<span class="t">${esc(hm(r.time))}</span>`;
    const plate = (r) => `<span class="plate-tag">${esc(r.plate)}</span>`;
    const house = (r) => `<span class="h">No. ${esc(r.house)} ${streetTag(r.street)}</span>`;
    const row = (r) => `<li class="${r.pending ? 'pending' : ''}">${guard
      ? `${time(r)}<span class="p">${plate(r)}</span><span class="n">${esc(r.notes)}</span>${house(r)}<span class="g">${periodTag(periodOfRec(r))}${waiting(r)}</span>`
      : `${time(r)}<span class="p">${plate(r)}${waiting(r)}</span>${house(r)}`}</li>`;
    const all = pend.concat(srv);
    const counted = range === 'today' ? pend.filter((r) => r.date === today).length + srv.length : all.length;
    $('#recentCount').textContent = server === null && !pend.length ? (failed ? '–' : '…') : counted + (truncated ? '+' : '');
    // Last 7 days: a heading where each day starts.
    let day = '';
    const heading = (r) => {
      if (range !== '7d' || r.pending || r.date === day) return '';
      day = r.date;
      return `<li class="day">${esc(prettyDate(r.date))}</li>`;
    };
    const max = guard ? Recent.shown : RECENT_PAGE;
    let html = all.length ? `<ul>${all.slice(0, max).map((r) => heading(r) + row(r)).join('')}</ul>` : '';
    if (all.length > max) {
      html += guard ? `<button type="button" class="btn block more" id="recentMore">Show more (${all.length - max} left)</button>`
        : `<div class="empty">+ ${all.length - max} more (admin can see all)</div>`;
    }
    if (failed) html += `<div class="empty">${esc(failed)}</div>`;
    else if (server === null && stale) html += `<div class="empty">${Sync.online ? 'Loading…' : (range === 'today' ? "No internet. Today's list" : 'No internet. This list') + ' from the server will show when the internet is back.'}</div>`;
    else if (stale && !Sync.online) html += '<div class="empty muted-note">No internet. Showing the list from the last time it loaded.</div>';
    else if (!all.length) html = `<div class="empty">${empty}</div>`;
    $('#recentList').innerHTML = html;
    const more = $('#recentMore');
    if (more) more.onclick = () => { Recent.shown += RECENT_PAGE; paintRecent(server, state); };
  }

  function paintLicense() {
    const tile = $('#licTile'), view = $('#licView');
    if (form.license) {
      tile.classList.add('has-img');
      view.innerHTML = `<img src="${form.license}" alt="Driver's license photo"><span class="retake">${ICON.camera} Retake</span>`;
    } else {
      tile.classList.remove('has-img');
      view.innerHTML = `<div class="capture-empty">${ICON.id}<strong>Tap to photograph the license</strong><small>Hold the card flat and fill the frame</small></div>`;
    }
  }

  function paintPlatePhoto() {
    const box = $('#plateCap');
    box.innerHTML = form.platePhoto
      ? `<img class="mini-thumb" src="${form.platePhoto}" alt="Plate / car photo"><span class="muted" style="flex:1;font-size:14px">Plate / car photo added</span><button type="button" class="link-btn" id="rmPlate">Remove</button>`
      : `<label class="btn sm">${ICON.camera} Add plate photo / car (optional)<input type="file" accept="image/*" capture="environment" id="plateInput"></label>`;
    const rm = $('#rmPlate');
    if (rm) rm.onclick = () => { form.platePhoto = null; paintPlatePhoto(); };
    const inp = $('#plateInput');
    if (inp) inp.onchange = async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      box.innerHTML = '<span class="muted">Processing photo…</span>';
      try { form.platePhoto = await compressImage(f, 1280, 0.7); } catch (e) { toast(e.message, 'error'); }
      paintPlatePhoto();
    };
  }

  function missing() {
    const m = [];
    if (!form.license) m.push('license photo');
    if (!form.plate.trim()) m.push('plate number');
    if (!form.street) m.push('street');
    if (!form.house.trim()) m.push('house number');
    if (!form.notes.trim()) m.push('note/reason');
    return m;
  }

  function paintStatus() {
    $('#fLicense').classList.toggle('done', !!form.license);
    $('#fPlate').classList.toggle('done', !!form.plate.trim());
    $('#fStreet').classList.toggle('done', !!form.street);
    const prob = houseProblem(form.street, form.house.trim());
    $('#fHouse').classList.toggle('done', !!form.house.trim() && !prob);
    const err = $('#houseErr');
    err.textContent = prob; err.hidden = !prob;
    $('#house').setAttribute('aria-invalid', String(!!prob));
    $('#fNotes').classList.toggle('done', !!form.notes.trim());
  }

  function bindGuardForm() {
    paintLicense();
    paintPlatePhoto();
    paintStatus();

    const licInput = $('#licInput');
    licInput.onchange = async () => {
      const f = licInput.files && licInput.files[0];
      if (!f) return;
      const tile = $('#licTile');
      const busy = document.createElement('div'); busy.className = 'busy'; busy.textContent = 'Processing photo…';
      tile.appendChild(busy);
      try { form.license = await compressImage(f); } catch (e) { toast(e.message, 'error'); }
      licInput.value = '';
      busy.remove();
      paintLicense(); paintStatus();
      if (form.license && !form.plate) setTimeout(() => $('#plate').focus(), 50);
    };

    // Plate: no spaces. The text is NOT rewritten on every keystroke: doing that
    // confuses phone keyboards (Android's "double-space = full stop" then deletes
    // the previous letter). Instead the saved value is always cleaned, and the
    // field itself is tidied once typing pauses or the guard leaves the field.
    const plate = $('#plate');
    let composing = false, tidyTimer = null;
    const tidyPlate = () => {
      clearTimeout(tidyTimer);
      if (composing) return;
      const v = cleanPlate(plate.value);
      if (v === plate.value) return;
      const pos = cleanPlate(plate.value.slice(0, plate.selectionStart || 0)).length;
      plate.value = v;
      if (document.activeElement === plate) { try { plate.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } }
    };
    plate.oninput = () => {
      form.plate = cleanPlate(plate.value); paintStatus();
      clearTimeout(tidyTimer); tidyTimer = setTimeout(tidyPlate, 900);
    };
    plate.addEventListener('compositionstart', () => { composing = true; });
    plate.addEventListener('compositionend', () => { composing = false; clearTimeout(tidyTimer); tidyTimer = setTimeout(tidyPlate, 900); });
    plate.addEventListener('blur', () => { composing = false; tidyPlate(); });
    plate.onkeydown = (e) => {
      if (e.key === ' ' || e.key === 'Spacebar') e.preventDefault(); // hardware keyboards / iPhone: block space outright
      if (e.key === 'Enter') { e.preventDefault(); plate.blur(); }
    };

    $$('.seg [data-street]').forEach((b) => {
      b.onclick = () => {
        form.street = b.dataset.street;
        $$('.seg [data-street]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
        paintStatus();
        if (!form.house) $('#house').focus();
      };
    });

    const house = $('#house');
    house.oninput = () => {
      const v = house.value.replace(/[^0-9]/g, '').replace(/^0+/, '').slice(0, 2); // digits only, max 2, no leading 0
      if (v !== house.value) house.value = v;
      form.house = v; paintStatus();
    };
    house.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); house.blur(); } };

    const notes = $('#notes');
    const markChips = () => $$('.reason-chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.reason === form.notes.trim())));
    notes.oninput = () => { form.notes = notes.value; markChips(); paintStatus(); };
    $$('.reason-chip').forEach((c) => c.onclick = () => {
      form.notes = c.dataset.reason; notes.value = form.notes; markChips(); paintStatus();
    });

    $('#visitForm').onsubmit = async (e) => {
      e.preventDefault();
      const prob = houseProblem(form.street, form.house.trim());
      if (prob) {
        toast(prob, 'error');
        $('#fHouse').scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const m = missing();
      if (m.length) {
        toast('Please add: ' + m.join(', '), 'error');
        const first = !form.license ? '#fLicense' : !form.plate.trim() ? '#fPlate' : !form.street ? '#fStreet' : !form.house.trim() ? '#fHouse' : '#fNotes';
        $(first).scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const btn = $('#saveBtn');
      btn.disabled = true; btn.textContent = 'Saving…';
      // 1) Save on the phone first (works with no internet). 2) Upload in the background.
      const entry = {
        clientId: newClientId(), createdAt: new Date().toISOString(), user: session.user.u, attempts: 0,
        payload: {
          street: form.street, house: form.house.trim(), plate: form.plate.trim(), notes: form.notes.trim(),
          licensePhoto: form.license, platePhoto: form.platePhoto || '',
        },
      };
      try {
        await Outbox.put(entry);
      } catch (storeErr) {
        // Phone storage unavailable or full: fall back to uploading straight away.
        try {
          const res = await api('submit', Object.assign({}, entry.payload, { clientId: entry.clientId, savedBy: entry.user, capturedAt: entry.createdAt, deviceTime: entry.createdAt }));
          form = blankForm(); A.loaded = false;
          showSaved(res.record, null);
        } catch (err) {
          btn.disabled = false; btn.textContent = 'Save entry';
          if (err instanceof NetworkError) toast('Could not save: the phone storage is full and there is no internet. Connect to the internet, then save again.', 'error');
          else handleError(err);
        }
        return;
      }
      form = blankForm();
      A.loaded = false; // admin's records list reloads with the new entry
      Sync.pending++;
      showSaved(localRecord(entry), entry.clientId);
      syncNow();
    };
  }

  function showSaved(r, clientId) {
    const el = document.createElement('div');
    el.className = 'overlay';
    el.innerHTML = `
      <div class="tick">${ICON.check}</div>
      <h2>Visitor saved</h2>
      <div class="meta">${esc(prettyDate(r.date))}, ${esc(r.time)}</div>
      <div class="plate-big">${esc(r.plate)}</div>
      <div class="meta">to No. ${esc(r.house)} ${streetTag(r.street)}</div>
      <div class="meta">${esc(r.notes)}</div>
      ${clientId ? `<div class="save-status" id="saveStatus" data-id="${esc(clientId)}"></div>` : `<div class="save-status ok">${ICON.check}<span>Uploaded</span></div>`}
      <button class="btn big" id="nextBtn">Next visitor</button>`;
    document.body.appendChild(el);
    if (clientId) paintSaveStatus();
    const done = () => { el.remove(); route(); window.scrollTo(0, 0); };
    $('#nextBtn', el).onclick = done;
    $('#nextBtn', el).focus();
  }

  // ---------- Admin ----------
  const A = {
    tab: 'records',
    range: 'today', from: '', to: '',
    street: '', house: '', plate: '', text: '', period: '',
    records: [], loaded: false, loading: false, truncated: false,
    sort: { key: 'ts', dir: 'desc' }, page: 0,
  };

  function rangeDates() {
    const today = ymd(new Date());
    switch (A.range) {
      case 'today': return [today, today];
      case 'yesterday': { const y = addDays(today, -1); return [y, y]; }
      case '7d': return [addDays(today, -6), today];
      case '30d': return [addDays(today, -29), today];
      case 'month': return [today.slice(0, 8) + '01', today];
      case 'all': return ['', ''];
      default: return [A.from || today, A.to || today];
    }
  }

  function renderAdmin() {
    document.title = 'Records · Visitor Log';
    app.innerHTML = header('Admin') + `
      <nav class="tabs" role="tablist">
        <button role="tab" data-tab="records" aria-selected="${A.tab === 'records'}">Records</button>
        <button role="tab" data-tab="new" aria-selected="${A.tab === 'new'}">New entry</button>${CFG.SHOW_HOW_IT_WORKS ? `
        <button role="tab" data-tab="help" aria-selected="${A.tab === 'help'}">How it works</button>` : ''}
      </nav>
      <div id="tabBody"></div>`;
    bindLogout();
    $$('.tabs [data-tab]').forEach((b) => b.onclick = () => { A.tab = b.dataset.tab; renderAdmin(); });
    if (A.tab === 'help' && CFG.SHOW_HOW_IT_WORKS) return renderHelp();
    if (A.tab === 'new') {
      $('#tabBody').innerHTML = `<main class="wrap">${guardFormHtml()}${recentHtml()}</main>`;
      bindGuardForm();
      loadRecent();
      return;
    }
    $('#tabBody').innerHTML = `<main class="wrap wide">${filtersHtml()}<section class="stats" id="stats"></section>
      <section class="card results"><div class="results-head"><h2 id="resTitle">Visits</h2><div class="actions">
        <button class="btn sm" id="csvBtn">${ICON.download}<span>CSV</span></button>
        <button class="btn sm" id="refreshBtn" aria-label="Refresh">${ICON.refresh}</button>
      </div></div><div id="results"></div><div id="pager"></div></section></main>`;
    bindFilters();
    if (!A.loaded) load(); else paintResults();
  }

  // ---------- Admin: How it works ----------
  // This text is public (it is part of the website), so it must never contain
  // passwords, the RA's email address or links to the data. Those links come
  // from the server, after an admin login.
  function renderHelp() {
    document.title = 'How it works · Visitor Log';
    $('#tabBody').innerHTML = `<main class="wrap help">
      <h1>How this system works</h1>
      <p class="lead">Guards record every visitor's car at the gate. The committee can look up who came, when, and to which house.</p>
      <section class="card facts" id="facts"><div class="fact"><span>Checking the system…</span></div></section>

      <h2>Who can log in</h2>
      <p>The main guard has his own login. Temporary and replacement guards share the <b>guard</b> login. The committee uses the <b>admin</b> login.</p>
      <p>Guards can record visits and see the last 7 days, without photos. Only the admin can see all records and photos.</p>

      <h2>How a visit is recorded</h2>
      <p>The guard photographs the driver's license, enters the car plate, picks the street and house number, and gives a reason. A photo of the plate or car is optional. The date and time are saved automatically.</p>

      <h2>Where the data is</h2>
      <p>Everything is in the RA's own Google account. The website itself stores no visitor data.</p>
      <div class="card where">
        <div><h3>Visit details</h3><p>Date, time, plate, house, reason and guard</p><dl><dt>Where</dt><dd>Google Sheet, <i>Better Life Visitor Log</i></dd><dt>Kept for</dt><dd>Forever</dd></dl></div>
        <div><h3>Photos</h3><p>License, and plate or car</p><dl><dt>Where</dt><dd>Google Drive folder, <i>Better Life Visitor Photos</i>, by year and month</dd><dt>Kept for</dt><dd><span data-days>90</span> days, then 30 days in the trash</dd></dl></div>
        <div><h3>Visits not uploaded yet</h3><p>Recorded while there was no internet</p><dl><dt>Where</dt><dd>The guard's phone</dd><dt>Kept for</dt><dd>Until the phone is back online</dd></dl></div>
      </div>

      <h2>When photos are deleted</h2>
      <p>Every night at about 3 am, photos of visits more than <span data-days>90</span> days old move to the Google Drive trash. Google deletes them for good 30 days later. The visit details stay.</p>
      <p>If you need a photo for longer, for example after an incident, download it from <b>Records</b> before the <span data-days>90</span> days are up.</p>

      <h2>When there is no internet</h2>
      <p>The guard keeps recording as usual. Visits are saved on the phone and upload by themselves later, with the original time. Until then, they don't show in <b>Records</b>.</p>

      <h2>If something looks wrong</h2>
      <p>Reload the page first. If visits are missing, ask the guard whether the phone shows entries waiting to upload. If the problem stays, contact ${esc(CFG.CONTACT)}.</p>
    </main>`;
    loadFacts();
  }

  async function loadFacts() {
    let i;
    try { i = await api('info'); } catch (err) {
      if (err instanceof AuthError) return handleError(err);
      if ($('#facts')) $('#facts').innerHTML = '<div class="fact"><span>Live figures are not available right now.</span></div>';
      return;
    }
    if (!$('#facts')) return; // the admin has moved to another tab
    const day = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }); };
    const c = i.lastCleanup, at = c && new Date(c.at);
    const cleanup = !i.cleanupOn ? '<b class="off">Not turned on</b>'
      : c ? `<b>${esc(day(ymd(at)))}, ${esc(hm(hms(at)))}</b><small>${c.photos ? `${c.photos} photo${c.photos === 1 ? '' : 's'} removed` : 'Nothing was old enough to remove'}</small>`
        : '<b>On</b><small>First run is tonight</small>';
    if (i.keepPhotoDays) $$('[data-days]').forEach((e) => { e.textContent = i.keepPhotoDays; });
    const link = (url, label) => (/^https:\/\//.test(url || '') ? `<a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>` : '');
    const links = link(i.sheetUrl, 'Open the Sheet') + link(i.folderUrl, 'Open the photo folder');
    $('#facts').innerHTML = `
      <div class="fact"><span>Visits recorded</span><div><b>${Number(i.visits).toLocaleString('en-GB')}</b>${i.since ? `<small>since ${esc(day(i.since))}</small>` : ''}</div></div>
      <div class="fact"><span>Photos kept for</span><div><b>${i.keepPhotoDays ? i.keepPhotoDays + ' days' : 'No limit set'}</b></div></div>
      <div class="fact"><span>Last photo clean-up</span><div>${cleanup}</div></div>
      ${links ? `<div class="fact-links">${links}<small>Opens only for people signed in to a Google account with access.</small></div>` : ''}`;
  }

  function filtersHtml() {
    const chips = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['month', 'This month'], ['all', 'All time'], ['custom', 'Custom']]
      .map(([k, l]) => `<button class="chip" data-range="${k}" aria-pressed="${A.range === k}">${l}</button>`).join('');
    const [f, t] = rangeDates();
    return `<section class="card filters">
      <div class="chips" role="group" aria-label="Date range">${chips}</div>
      <div class="custom-range" id="customRange" ${A.range === 'custom' ? '' : 'hidden'}>
        <div><label class="lbl" for="dFrom">From</label><input class="input" type="date" id="dFrom" value="${esc(f)}"></div>
        <div><label class="lbl" for="dTo">To</label><input class="input" type="date" id="dTo" value="${esc(t)}"></div>
      </div>
      <div class="filter-grid">
        <div><label class="lbl" for="fStreet">Street</label><select class="select" id="fStreet">
          <option value="">All streets</option>${CFG.STREETS.map((s) => `<option value="${esc(s)}" ${A.street === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
        </select></div>
        <div><label class="lbl" for="fPeriod">Time of day</label><select class="select" id="fPeriod">
          <option value="">Any time</option>${PERIODS.map(([p, from], i) => {
            const to = i + 1 < PERIODS.length ? PERIODS[i + 1][1] : 24;
            const hh = (h) => String(h).padStart(2, '0') + ':00';
            return `<option value="${p}" ${A.period === p ? 'selected' : ''}>${p} (${hh(from)}–${hh(to)})</option>`;
          }).join('')}
        </select></div>
        <div><label class="lbl" for="fHouse">House no.</label><input class="input" id="fHouse" placeholder="Any" value="${esc(A.house)}" inputmode="numeric" autocomplete="off"></div>
        <div><label class="lbl" for="fPlate">Plate</label><input class="input" id="fPlate" placeholder="Search plate" value="${esc(A.plate)}" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false"></div>
        <div><label class="lbl" for="fText">Note/Reason or guard</label><input class="input" id="fText" placeholder="e.g. Grab" value="${esc(A.text)}" autocomplete="off"></div>
      </div>
      <div class="filter-foot"><span class="count" id="rangeLabel"></span><button class="btn ghost sm" id="clearBtn">Clear filters</button></div>
    </section>`;
  }

  function bindFilters() {
    $$('.chip[data-range]').forEach((b) => b.onclick = () => {
      const prev = rangeDates();
      A.range = b.dataset.range;
      if (A.range === 'custom') { A.from = prev[0] || ymd(new Date()); A.to = prev[1] || ymd(new Date()); }
      $$('.chip[data-range]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      $('#customRange').hidden = A.range !== 'custom';
      if (A.range === 'custom') { $('#dFrom').value = A.from; $('#dTo').value = A.to; }
      load();
    });
    const onDate = () => {
      A.from = $('#dFrom').value; A.to = $('#dTo').value;
      if (A.from && A.to && A.from > A.to) { [A.from, A.to] = [A.to, A.from]; $('#dFrom').value = A.from; $('#dTo').value = A.to; }
      load();
    };
    $('#dFrom').onchange = onDate; $('#dTo').onchange = onDate;
    $('#fStreet').onchange = (e) => { A.street = e.target.value; A.page = 0; paintResults(); };
    $('#fPeriod').onchange = (e) => { A.period = e.target.value; A.page = 0; paintResults(); };
    let tmr;
    const deb = (fn) => { clearTimeout(tmr); tmr = setTimeout(fn, 180); };
    $('#fHouse').oninput = (e) => { A.house = e.target.value; A.page = 0; deb(paintResults); };
    $('#fPlate').oninput = (e) => { A.plate = e.target.value; A.page = 0; deb(paintResults); };
    $('#fText').oninput = (e) => { A.text = e.target.value; A.page = 0; deb(paintResults); };
    $('#clearBtn').onclick = () => {
      A.street = A.house = A.plate = A.text = A.period = ''; A.page = 0;
      $('#fStreet').value = ''; $('#fHouse').value = ''; $('#fPlate').value = ''; $('#fText').value = ''; $('#fPeriod').value = '';
      paintResults();
    };
    $('#refreshBtn').onclick = () => load();
    $('#csvBtn').onclick = exportCsv;
  }

  async function load() {
    const [from, to] = rangeDates();
    A.loading = true; A.page = 0;
    $('#results').innerHTML = '<div class="loading"><div class="spinner"></div>Loading visits…</div>';
    $('#pager').innerHTML = '';
    try {
      const res = await api('list', { from, to });
      A.records = res.records || []; A.truncated = !!res.truncated; A.loaded = true;
    } catch (err) {
      A.loading = false;
      if (err instanceof AuthError) return handleError(err);
      $('#results').innerHTML = `<div class="empty-state"><strong>Could not load visits</strong>${esc(err.message)}<div style="margin-top:12px"><button class="btn sm" id="retryBtn">Try again</button></div></div>`;
      $('#retryBtn').onclick = load;
      return;
    }
    A.loading = false;
    paintResults();
  }

  function filtered() {
    const h = normHouse(A.house), p = normPlate(A.plate), t = A.text.trim().toLowerCase();
    return A.records.filter((r) =>
      (!A.street || r.street === A.street) &&
      (!A.period || periodOfRec(r) === A.period) &&
      (!h || normHouse(r.house) === h) &&
      (!p || normPlate(r.plate).includes(p)) &&
      (!t || (r.notes || '').toLowerCase().includes(t) || (r.by || '').toLowerCase().includes(t) || (r.byName || '').toLowerCase().includes(t)));
  }

  function sorted(list) {
    const { key, dir } = A.sort;
    const val = (r) => key === 'house' ? (r.street + ' ' + String(r.house).padStart(6, '0')) : String(r[key] || '');
    const m = dir === 'asc' ? 1 : -1;
    return list.slice().sort((a, b) => { const x = val(a), y = val(b); return x < y ? -m : x > y ? m : (a.ts < b.ts ? 1 : -1); });
  }

  function paintStats(list) {
    const byStreet = {};
    CFG.STREETS.forEach((s) => byStreet[s] = 0);
    const houses = {}, plates = {};
    list.forEach((r) => {
      byStreet[r.street] = (byStreet[r.street] || 0) + 1;
      const hk = r.house + '|' + r.street; houses[hk] = (houses[hk] || 0) + 1;
      const pk = normPlate(r.plate); if (!plates[pk]) plates[pk] = { n: 0, plate: r.plate }; plates[pk].n++;
    });
    const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0];
    const topHouse = top(houses);
    const repeat = Object.values(plates).filter((x) => x.n > 1).sort((a, b) => b.n - a.n);
    const streetLine = CFG.STREETS.map((s) => `${streetTag(s)} ${byStreet[s] || 0}`).join(' &nbsp;');
    $('#stats').innerHTML = `
      <div class="card stat"><div class="k">Visits</div><div class="v">${list.length}</div><div class="s">${streetLine}</div></div>
      <div class="card stat"><div class="k">Unique cars</div><div class="v">${Object.keys(plates).length}</div><div class="s">by plate number</div></div>
      <div class="card stat"><div class="k">Most visited</div><div class="v">${topHouse ? 'No. ' + esc(topHouse[0].split('|')[0]) : '—'}</div>
        <div class="s">${topHouse ? `${streetTag(topHouse[0].split('|')[1])} ${topHouse[1]} visit${topHouse[1] > 1 ? 's' : ''}` : 'no visits'}</div></div>
      <div class="card stat"><div class="k">Repeat cars</div><div class="v">${repeat.length}</div>
        <div class="s">${repeat.length ? `Top: <b>${esc(repeat[0].plate)}</b> (${repeat[0].n}×)` : 'none in this range'}</div></div>`;
  }

  function paintResults() {
    if (!$('#results')) return;
    const [from, to] = rangeDates();
    $('#rangeLabel').textContent = A.range === 'all' ? 'All dates' : (from === to ? prettyDate(from) : `${prettyDate(from)} – ${prettyDate(to)}`);
    const list = sorted(filtered());
    paintStats(list);
    $('#resTitle').textContent = `${list.length} visit${list.length === 1 ? '' : 's'}` + (A.truncated ? ' (latest 5,000 only)' : '');
    if (!list.length) {
      $('#results').innerHTML = `<div class="empty-state"><strong>No visits found</strong>${A.records.length ? 'Try clearing some filters.' : 'Nothing was recorded in this date range.'}</div>`;
      $('#pager').innerHTML = '';
      bindTableClicks();
      return;
    }
    const pages = Math.ceil(list.length / PAGE_SIZE);
    A.page = Math.min(A.page, pages - 1);
    const rows = list.slice(A.page * PAGE_SIZE, (A.page + 1) * PAGE_SIZE);
    $('#results').innerHTML = `<table class="data">
      <thead><tr><th>Date &amp; time</th><th>Plate</th><th>House</th><th>Photos</th><th>Recorded by</th><th>Note/Reason</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td class="c-when"><div class="when"><b>${esc(prettyDate(r.date))}</b><span>${esc(r.time)}</span> ${periodTag(periodOfRec(r))}${uploadedLater(r)}</div></td>
        <td class="c-plate"><span class="plate-tag">${esc(r.plate)}</span></td>
        <td class="c-house"><span class="house-no">No. ${esc(r.house)}</span> ${streetTag(r.street)}</td>
        <td class="c-photos">
          ${r.licensePhotoId ? `<button class="photo-btn" data-photo="${esc(r.licensePhotoId)}" data-kind="License" data-id="${esc(r.id)}">${ICON.id}License</button>` : '<span class="muted">—</span>'}
          ${r.platePhotoId ? `<button class="photo-btn" data-photo="${esc(r.platePhotoId)}" data-kind="Plate / car" data-id="${esc(r.id)}">${ICON.car}Plate / car</button>` : ''}
        </td>
        <td class="c-by">${esc(r.byName || r.by)}</td>
        <td class="c-notes notes-cell">${esc(r.notes)}</td>
      </tr>`).join('')}</tbody></table>`;
    $('#pager').innerHTML = pages > 1 ? `<button class="btn sm" id="prevPg" ${A.page === 0 ? 'disabled' : ''}>Previous</button>
      <span>Page ${A.page + 1} of ${pages}</span><button class="btn sm" id="nextPg" ${A.page >= pages - 1 ? 'disabled' : ''}>Next</button>` : '';
    if ($('#prevPg')) { $('#prevPg').onclick = () => { A.page--; paintResults(); $('.results').scrollIntoView(); }; $('#nextPg').onclick = () => { A.page++; paintResults(); $('.results').scrollIntoView(); }; }
    bindTableClicks();
  }

  // Only the photo buttons in the list are clickable.
  // Entries saved on the phone with no internet and uploaded more than 5 minutes later.
  function uploadedLater(r) {
    if (!r.syncedAt || !r.ts) return '';
    const s = new Date(r.syncedAt);
    if (s - new Date(r.ts) < 5 * 60000) return '';
    return `<div class="late" title="Saved on the phone without internet, uploaded ${esc(ymd(s) + ' ' + hms(s))}">Uploaded later · ${esc(ymd(s) === r.date ? hm(hms(s)) : prettyDate(ymd(s)) + ' ' + hm(hms(s)))}</div>`;
  }

  function bindTableClicks() {
    $$('[data-photo]').forEach((b) => b.onclick = () => {
      const r = A.records.find((x) => x.id === b.dataset.id);
      openPhoto(b.dataset.photo, b.dataset.kind, r);
    });
  }

  const photoCache = new Map();
  async function openPhoto(photoId, kind, r) {
    const el = document.createElement('div');
    el.className = 'viewer';
    el.innerHTML = `<div class="viewer-top">
        <div class="title">${esc(kind)} · <b>${esc(r ? r.plate : '')}</b><span>${r ? `${esc(prettyDate(r.date))} ${esc(r.time)} · No. ${esc(r.house)} ${streetTag(r.street)}` : ''}</span></div>
        <a class="icon-btn" id="dlPhoto" hidden download="${esc((r ? r.id : 'photo') + '_' + kind.toLowerCase())}.jpg">${ICON.download}</a>
        <button class="icon-btn" id="closeViewer" aria-label="Close">${ICON.close}</button>
      </div>
      <div class="viewer-body"><div class="loading" style="color:#fff"><div class="spinner"></div>Loading photo…</div></div>`;
    document.body.appendChild(el);
    const close = () => { el.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    $('#closeViewer', el).onclick = close;
    el.addEventListener('click', (e) => { if (e.target.classList.contains('viewer-body')) close(); });
    try {
      let url = photoCache.get(photoId);
      if (!url) { url = (await api('photo', { id: photoId })).dataUrl; photoCache.set(photoId, url); }
      if (!el.isConnected) return;
      $('.viewer-body', el).innerHTML = `<img src="${url}" alt="${esc(kind)} photo">`;
      const dl = $('#dlPhoto', el); dl.href = url; dl.hidden = false;
    } catch (err) {
      if (err instanceof AuthError) { close(); return handleError(err); }
      $('.viewer-body', el).innerHTML = `<div class="loading" style="color:#fff">${esc(err.message)}</div>`;
    }
  }

  function exportCsv() {
    const list = sorted(filtered());
    if (!list.length) return toast('Nothing to export.');
    const driveLink = (id) => (!id || DEMO ? '' : 'https://drive.google.com/file/d/' + id + '/view');
    const cell = (v) => { let s = String(v == null ? '' : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const head = ['Date', 'Time', 'Period', 'Street', 'House No', 'Plate No', 'Recorded By', 'Note/Reason', 'License Photo', 'Plate Photo', 'Uploaded At', 'ID'];
    const lines = [head.join(',')].concat(list.map((r) => [r.date, r.time, periodOfRec(r), r.street, r.house, r.plate, r.byName || r.by, r.notes, driveLink(r.licensePhotoId), driveLink(r.platePhotoId), r.syncedAt ? ymd(new Date(r.syncedAt)) + ' ' + hms(new Date(r.syncedAt)) : '', r.id].map(cell).join(',')));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const [from, to] = rangeDates();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `visitors_${from || 'all'}${to && to !== from ? '_to_' + to : ''}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- start ----------
  // Cache the app on the phone so it opens even with no internet.
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  // Ask the browser not to clear saved entries when the phone is low on space.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  window.addEventListener('online', () => { ping(); syncNow(); });
  window.addEventListener('offline', () => setOnline(false));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && session) { syncNow(); if (!Sync.online) ping(); } });
  setInterval(() => {
    if (!session) return;
    if (Sync.pending) syncNow();      // keep trying to upload
    else if (!Sync.online) ping();    // check whether the internet is back
  }, 20000);

  route();
  refreshPending().then(() => { if (session) syncNow(); });
})();
