/**
 * Better Life Visitor System — backend (Google Apps Script)
 * ---------------------------------------------------------
 * Stores visits in a Google Sheet and photos as JPEG files in a private
 * Google Drive folder. The GitHub Pages front end talks to this script
 * through its Web App URL.
 *
 * SETUP (once): see README.md → "Backend setup".
 *   1. Paste this file into Extensions → Apps Script of a new Google Sheet.
 *   2. Run `setup` once from the editor and accept the permissions.
 *   3. Set the passwords in Project Settings → Script properties:
 *        ADMIN_PASSWORD, MAIN_GUARD_PASSWORD and GUARD_PASSWORD
 *      (kept there, not in this file, so they never end up on GitHub).
 *   4. Deploy → New deployment → Web app
 *        Execute as: Me    Who has access: Anyone
 *   5. Copy the Web app URL into config.js of the website.
 *
 * Whenever you edit this file, use Deploy → Manage deployments → Edit →
 * Version: "New version" so the live URL picks up the change.
 */

// ===== Settings you may change =============================================

/**
 * Login accounts. The passwords are NOT in this file (it is public on GitHub).
 * Set them in Apps Script → Project Settings (⚙️) → Script properties:
 *   ADMIN_PASSWORD = …     MAIN_GUARD_PASSWORD = …     GUARD_PASSWORD = …
 * "yasir" is the main guard. "guard" is shared by temporary and replacement guards.
 * Changing a password there logs out everyone who used the old one.
 */
const USERS = {
  admin: { role: 'admin', name: 'Admin', passwordProperty: 'ADMIN_PASSWORD' },
  yasir: { role: 'guard', name: 'Yasir', passwordProperty: 'MAIN_GUARD_PASSWORD' },
  guard: { role: 'guard', name: 'Guard', passwordProperty: 'GUARD_PASSWORD' },
};

/** Streets the guard can pick from (must match config.js). */
const STREETS = ['8/7', '8/6'];

/** House numbers that exist on each street (must match HOUSES in js/app.js). */
const HOUSES = { '8/7': { max: 76 }, '8/6': { max: 75, odd: true } };

/** Time zone used for the recorded date and time. */
const TIMEZONE = 'Asia/Kuala_Lumpur';

/** How long a login lasts, in hours. Guards stay signed in on the guard phone. */
const SESSION_HOURS = { admin: 12, guard: 24 * 30 };

// ===== Internals ===========================================================

const SHEET_NAME = 'Visits';
const PHOTO_FOLDER_NAME = 'Better Life Visitor Photos';
const MAX_LIST_ROWS = 5000;
const MAX_RECENT_ROWS = 2000; // guard's list
const MAX_PHOTO_BYTES = 6 * 1024 * 1024;

const HEADERS = [
  'ID', 'Timestamp', 'Date', 'Time', 'Street', 'House No', 'Plate No',
  'License Photo ID', 'Plate Photo ID', 'Recorded By', 'Note/Reason', 'Device Time', 'Period',
  'Synced At', 'Client ID',
];

/** Time-of-day periods, by the hour they start (24-hour clock). */
const PERIODS = [
  { name: 'Midnight', from: 0 },   // 00:00 – 05:00
  { name: 'Morning', from: 5 },    // 05:00 – 12:00
  { name: 'Afternoon', from: 12 }, // 12:00 – 17:00
  { name: 'Evening', from: 17 },   // 17:00 – 20:00
  { name: 'Night', from: 20 },     // 20:00 – 24:00
];

/** "HH:mm:ss" → period name, e.g. "21:05:09" → "Night". */
function periodOf_(time) {
  const h = Number(String(time).slice(0, 2));
  let name = PERIODS[0].name;
  PERIODS.forEach((p) => { if (h >= p.from) name = p.name; });
  return name;
}
const COL = HEADERS.reduce((m, h, i) => (m[h] = i, m), {});

/** Run this once from the Apps Script editor. Safe to run again. */
function setup() {
  const props = PropertiesService.getScriptProperties();

  let ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss && props.getProperty('SHEET_ID')) ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
  if (!ss) ss = SpreadsheetApp.create('Better Life Visitor Log');
  ss.setSpreadsheetTimeZone(TIMEZONE);
  props.setProperty('SHEET_ID', ss.getId());

  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  // Keep text columns as text so "012" or "8/7" are not turned into numbers/dates.
  rowFormats_().forEach((f, i) => sheet.getRange(1, i + 1, sheet.getMaxRows(), 1).setNumberFormat(f));
  sheet.getRange(1, 1, 1, HEADERS.length).setNumberFormat('@');

  let folderId = props.getProperty('FOLDER_ID');
  let folder = null;
  if (folderId) { try { folder = DriveApp.getFolderById(folderId); } catch (e) { folder = null; } }
  if (!folder) {
    folder = DriveApp.createFolder(PHOTO_FOLDER_NAME);
    props.setProperty('FOLDER_ID', folder.getId());
  }

  if (!props.getProperty('SECRET')) {
    props.setProperty('SECRET', Utilities.getUuid() + Utilities.getUuid());
  }

  Logger.log('Sheet:  ' + ss.getUrl());
  Logger.log('Photos: ' + folder.getUrl());
  Logger.log('Setup complete. Now Deploy → New deployment → Web app.');
}

function doGet() {
  return json_({ ok: true, service: 'better-life-visitor-system', time: new Date().toISOString() });
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'Bad request.' });
  }
  try {
    if (req.action === 'login') return json_(login_(req));
    if (req.action === 'ping') return json_({ ok: true }); // lets the phone check it is back online

    const user = verifyToken_(req.token);
    if (!user) return json_({ ok: false, code: 'AUTH', error: 'Your session has ended. Please log in again.' });

    switch (req.action) {
      case 'me':     return json_({ ok: true, user: user });
      case 'submit': return json_(submit_(req, user));
      case 'list':   requireAdmin_(user); return json_(list_(req));
      case 'today':  return json_(today_());
      case 'recent': return json_(recent_(req));
      case 'photo':  requireAdmin_(user); return json_(photo_(req));
      case 'info':   requireAdmin_(user); return json_(info_());
      default:       return json_({ ok: false, error: 'Unknown action.' });
    }
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

// ----- Auth ----------------------------------------------------------------

function login_(req) {
  const username = String(req.username || '').trim().toLowerCase();
  const acct = USERS[username];
  const pw = acct ? passwordOf_(acct) : '';
  if (acct && !pw) {
    return { ok: false, error: 'Login not set up: add ' + acct.passwordProperty + ' in Apps Script → Project Settings → Script properties.' };
  }
  if (!acct || String(req.password || '') !== pw) {
    Utilities.sleep(800); // slow down guessing
    return { ok: false, error: 'Wrong username or password.' };
  }
  const hours = SESSION_HOURS[acct.role] || 12;
  const exp = Date.now() + hours * 3600 * 1000;
  const user = { u: username, r: acct.role, name: acct.name };
  const payload = { u: username, r: acct.role, exp: exp, v: pwVersion_(pw) };
  return { ok: true, token: sign_(payload), user: user, exp: exp };
}

function verifyToken_(token) {
  if (!token || typeof token !== 'string' || token.indexOf('.') < 0) return null;
  const parts = token.split('.');
  const body = parts[0], sig = parts[1];
  if (sig !== hmac_(body)) return null;
  let p;
  try { p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(body)).getDataAsString()); }
  catch (e) { return null; }
  const acct = USERS[p.u];
  if (!acct || acct.role !== p.r) return null;
  if (p.exp < Date.now()) return null;
  const pw = passwordOf_(acct);
  if (!pw || p.v !== pwVersion_(pw)) return null; // password changed → old logins end
  return { u: p.u, r: p.r, name: acct.name };
}

function sign_(payload) {
  const body = Utilities.base64EncodeWebSafe(JSON.stringify(payload));
  return body + '.' + hmac_(body);
}

function hmac_(text) {
  const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!secret) throw new Error('Backend not set up. Run setup() in the Apps Script editor.');
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, secret));
}

function passwordOf_(acct) {
  return PropertiesService.getScriptProperties().getProperty(acct.passwordProperty) || '';
}

function pwVersion_(pw) {
  return Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, pw)).slice(0, 10);
}

function requireAdmin_(user) {
  if (user.r !== 'admin') throw new Error('Only the admin can do this.');
}

// ----- Actions -------------------------------------------------------------

function submit_(req, user) {
  const street = String(req.street || '').trim();
  if (STREETS.indexOf(street) < 0) throw new Error('Please choose the street.');

  const house = String(req.house || '').replace(/[^0-9]/g, '').replace(/^0+/, '');
  if (!house) throw new Error('Please enter the house number.');
  if (house.length > 2) throw new Error('House number can be at most 2 digits.');
  const rule = HOUSES[street];
  const n = Number(house);
  if (rule && (n < 1 || n > rule.max || (rule.odd && n % 2 === 0))) {
    throw new Error('No. ' + house + ' is not on ' + street + '. ' + (rule.odd
      ? street + ' has odd numbers only: 1, 3, 5 … ' + rule.max + '.'
      : 'House numbers on ' + street + ' are 1 to ' + rule.max + '.'));
  }

  const plate = String(req.plate || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 12); // no spaces
  if (!plate) throw new Error('Please enter the car plate number.');

  if (!req.licensePhoto) throw new Error("Please take a photo of the driver's license.");

  const notes = safeText_(req.notes, 300);
  if (!notes) throw new Error('Please enter the note/reason for the visit.');
  const deviceTime = safeText_(req.deviceTime, 40);
  // Entries can wait on the phone and upload after another guard has logged in.
  // savedBy is the login that pressed Save, so the visit keeps the right name.
  const savedBy = String(req.savedBy || '');
  const by = Object.prototype.hasOwnProperty.call(USERS, savedBy) ? savedBy : user.u;

  // Entries are saved on the phone first and uploaded when there is internet.
  // clientId lets a retried upload be recognised, so it never makes a second row.
  const clientId = String(req.clientId || '').replace(/[^A-Za-z0-9\-]/g, '').slice(0, 40);
  if (clientId) {
    const existing = findByClientId_(clientId);
    if (existing) return { ok: true, record: existing, duplicate: true };
  }

  const received = new Date();
  const captured = captureTime_(req.capturedAt, received);
  const id = Utilities.formatDate(captured, TIMEZONE, 'yyyyMMdd-HHmmss') + '-' +
             Utilities.getUuid().replace(/-/g, '').slice(0, 5).toUpperCase();

  const folder = monthFolder_(captured); // e.g. Better Life Visitor Photos / 2026 / 12 Dec
  const licenseId = savePhoto_(folder, req.licensePhoto, id + '_license.jpg');
  const plateId = req.platePhoto ? savePhoto_(folder, req.platePhoto, id + '_plate.jpg') : '';

  const date = Utilities.formatDate(captured, TIMEZONE, 'yyyy-MM-dd');
  const time = Utilities.formatDate(captured, TIMEZONE, 'HH:mm:ss');
  const row = [id, captured, date, time, street, house, plate, licenseId, plateId, by, notes, deviceTime,
               periodOf_(time), received, clientId];

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    // Check again inside the lock, in case the same entry arrived twice at once.
    const dup = clientId ? findByClientId_(clientId) : null;
    if (dup) {
      [licenseId, plateId].forEach((fid) => { if (fid) { try { DriveApp.getFileById(fid).setTrashed(true); } catch (e) { /* ignore */ } } });
      return { ok: true, record: dup, duplicate: true };
    }
    const sheet = sheet_();
    ensureHeaders_(sheet);
    const r = sheet.getLastRow() + 1;
    if (r > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 500);
    const range = sheet.getRange(r, 1, 1, row.length);
    // Set the formats first so Sheets keeps "8/7", "2026-12-12" etc. as text
    // instead of turning them into dates (appendRow does that).
    range.setNumberFormats([rowFormats_()]);
    range.setValues([row]);
    SpreadsheetApp.flush(); // finish writing before anyone else looks for the next free row
  } finally {
    lock.releaseLock();
  }
  return { ok: true, record: toRecord_(row) };
}

/**
 * The time the guard pressed Save on the phone. Used only when the upload came
 * later (more than 2 minutes); a live upload keeps the server's own clock.
 * Ignored if the phone's clock is clearly wrong (in the future, or > 30 days old).
 */
function captureTime_(capturedAt, received) {
  const t = capturedAt ? new Date(String(capturedAt)) : null;
  if (!t || isNaN(t.getTime())) return received;
  const diff = received.getTime() - t.getTime();
  if (diff < 2 * 60 * 1000) return received;           // uploaded straight away
  if (diff > 30 * 24 * 3600 * 1000) return received;   // phone clock looks wrong
  return t;
}

function findByClientId_(clientId) {
  const sheet = sheet_();
  const last = sheet.getLastRow();
  if (last < 2 || sheet.getLastColumn() < COL['Client ID'] + 1) return null;
  const cell = sheet.getRange(2, COL['Client ID'] + 1, last - 1, 1)
    .createTextFinder(clientId).matchEntireCell(true).findNext();
  if (!cell) return null;
  return toRecord_(sheet.getRange(cell.getRow(), 1, 1, HEADERS.length).getValues()[0]);
}

function rowFormats_() {
  return HEADERS.map((h) => (h === 'Timestamp' || h === 'Synced At' ? 'yyyy-mm-dd hh:mm:ss' : '@'));
}

function list_(req) {
  const from = isYmd_(req.from) ? req.from : '0000-00-00';
  const to = isYmd_(req.to) ? req.to : '9999-99-99';
  const out = readRecords_(from, to, MAX_LIST_ROWS);
  return { ok: true, records: out, truncated: out.length >= MAX_LIST_ROWS };
}

/** Today's entries from every device, for the guard screen. No photos. */
function today_() {
  const d = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
  return { ok: true, records: readRecords_(d, d, 300).map(withoutPhotos_) };
}

/**
 * The guard's "Yesterday" and "Last 7 days" lists. No photos. Only these two
 * ranges exist, so a guard login can never read further back than 7 days.
 */
function recent_(req) {
  const day = (back) => Utilities.formatDate(new Date(Date.now() - back * 24 * 3600 * 1000), TIMEZONE, 'yyyy-MM-dd');
  let from, to;
  if (req.range === 'yesterday') { from = day(1); to = day(1); }
  else if (req.range === '7d') { from = day(6); to = day(0); }
  else throw new Error('Unknown date range.');
  const recs = readRecords_(from, to, MAX_RECENT_ROWS);
  return { ok: true, records: recs.map(withoutPhotos_), truncated: recs.length >= MAX_RECENT_ROWS };
}

function withoutPhotos_(r) {
  return {
    id: r.id, ts: r.ts, date: r.date, time: r.time, street: r.street,
    house: r.house, plate: r.plate, by: r.by, notes: r.notes, period: r.period, clientId: r.clientId,
  };
}

function readRecords_(from, to, limit) {
  const sheet = sheet_();
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const values = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues();
  const out = [];
  for (let i = values.length - 1; i >= 0; i--) { // newest rows are at the bottom
    const v = values[i];
    if (!v[COL['ID']]) continue;
    const rec = toRecord_(v);
    if (rec.date < from || rec.date > to) continue;
    out.push(rec);
    if (out.length >= limit) break;
  }
  out.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0));
  return out;
}

function photo_(req) {
  const id = String(req.id || '');
  if (!/^[A-Za-z0-9_\-]{10,}$/.test(id)) throw new Error('Invalid photo.');
  const file = DriveApp.getFileById(id);
  // Photos live in <root>/<year>/<month>; older ones may sit in <root> itself.
  if (!insideFolder_(file, prop_('FOLDER_ID'), 2)) throw new Error('Photo not found.');
  const blob = file.getBlob();
  return {
    ok: true,
    dataUrl: 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes()),
    url: file.getUrl(),
  };
}

/** Facts for the admin's "How it works" page. */
function info_() {
  const props = PropertiesService.getScriptProperties();
  const sheet = sheet_();
  const last = sheet.getLastRow();
  const dates = last < 2 ? [] : sheet.getRange(2, 1, last - 1, HEADERS.length).getValues()
    .filter((v) => v[COL['ID']]).map((v) => toRecord_(v).date).sort();
  let lastCleanup = null;
  try { lastCleanup = JSON.parse(props.getProperty('LAST_CLEANUP') || 'null'); } catch (e) { /* ignore */ }
  return {
    ok: true,
    visits: dates.length,
    since: dates[0] || '',
    keepPhotoDays: typeof KEEP_PHOTO_DAYS === 'undefined' ? null : KEEP_PHOTO_DAYS, // set in Cleanup.gs
    cleanupOn: props.getProperty('CLEANUP_ON') === 'yes',
    lastCleanup: lastCleanup,
    sheetUrl: SpreadsheetApp.openById(prop_('SHEET_ID')).getUrl(),
    folderUrl: DriveApp.getFolderById(prop_('FOLDER_ID')).getUrl(),
  };
}

// ----- Helpers -------------------------------------------------------------

/** A photo cell holds a Drive ID, or "deleted <date>" once the daily clean-up (Cleanup.gs) removed it. */
function photoIdOf_(cell) {
  const id = String(cell || '');
  return /^deleted/.test(id) ? '' : id;
}

/**
 * Turns a sheet row into a record. Copes with cells that Google Sheets
 * auto-converted to dates or numbers (e.g. "8/7" → 7 Aug, "2026-12-12" → a date).
 */
function toRecord_(v) {
  const tsCell = v[COL['Timestamp']];
  let ts, date, time;
  if (tsCell instanceof Date) {
    ts = tsCell.toISOString();
    date = Utilities.formatDate(tsCell, TIMEZONE, 'yyyy-MM-dd');
    time = Utilities.formatDate(tsCell, TIMEZONE, 'HH:mm:ss');
  } else {
    ts = String(tsCell);
    date = cellText_(v[COL['Date']], 'yyyy-MM-dd');
    time = cellText_(v[COL['Time']], 'HH:mm:ss');
  }
  return {
    id: String(v[COL['ID']]),
    ts: ts,
    date: date,
    time: time,
    period: periodOf_(time),
    street: streetText_(v[COL['Street']]),
    house: String(v[COL['House No']]),
    plate: String(v[COL['Plate No']]),
    licensePhotoId: photoIdOf_(v[COL['License Photo ID']]),
    platePhotoId: photoIdOf_(v[COL['Plate Photo ID']]),
    by: String(v[COL['Recorded By']] || ''),
    byName: (USERS[v[COL['Recorded By']]] || {}).name || '',
    notes: String(v[COL['Note/Reason']] || ''),
    syncedAt: v[COL['Synced At']] instanceof Date ? v[COL['Synced At']].toISOString() : '',
    clientId: String(v[COL['Client ID']] || ''),
  };
}

let sheetTz_cache_ = null;
function sheetTz_() {
  if (!sheetTz_cache_) sheetTz_cache_ = SpreadsheetApp.openById(prop_('SHEET_ID')).getSpreadsheetTimeZone();
  return sheetTz_cache_;
}

function cellText_(cell, pattern) {
  if (cell instanceof Date) {
    const tz = sheetTz_();
    return Utilities.formatDate(cell, tz, pattern);
  }
  return String(cell == null ? '' : cell);
}

/** A street such as "8/7" may have been turned into a date (7 Aug or 8 Jul). */
function streetText_(cell) {
  if (!(cell instanceof Date)) return String(cell == null ? '' : cell);
  const tz = sheetTz_();
  const md = Utilities.formatDate(cell, tz, 'M/d');
  const dm = Utilities.formatDate(cell, tz, 'd/M');
  if (STREETS.indexOf(md) >= 0) return md;
  if (STREETS.indexOf(dm) >= 0) return dm;
  return md;
}

/**
 * Optional: run once from the editor to rewrite rows saved before this fix,
 * so the Date, Time and Street columns show as plain text in the sheet.
 */
function repairRows() {
  const sheet = sheet_();
  ensureHeaders_(sheet);
  const last = sheet.getLastRow();
  if (last < 2) return;
  const range = sheet.getRange(2, 1, last - 1, HEADERS.length);
  const fixed = range.getValues().map((v) => {
    if (!v[COL['ID']]) return v;
    const r = toRecord_(v);
    const out = v.slice();
    out[COL['Date']] = r.date;
    out[COL['Time']] = r.time;
    out[COL['Street']] = r.street;
    out[COL['House No']] = r.house;
    out[COL['Period']] = r.period;
    return out;
  });
  range.setNumberFormats(fixed.map(() => rowFormats_()));
  range.setValues(fixed);
  Logger.log('Repaired ' + fixed.length + ' rows.');
}

/**
 * The Drive folder for photos taken on `date`: <root>/<yyyy>/<MMM>, for
 * example "Better Life Visitor Photos/2026/Dec". Creates the year and month
 * folders the first time they are needed, and remembers their IDs.
 */
function monthFolder_(date) {
  const year = Utilities.formatDate(date, TIMEZONE, 'yyyy');
  const m = Number(Utilities.formatDate(date, TIMEZONE, 'M'));
  const month = monthFolderName_(m);          // "01 Jan" … "12 Dec" so Drive lists them in order
  const key = 'FOLDER_' + year + '_' + month;
  const props = PropertiesService.getScriptProperties();

  const known = usableFolder_(props.getProperty(key));
  if (known) return known;

  const lock = LockService.getScriptLock();
  lock.waitLock(20000); // stops two guards creating the same folder at once
  try {
    const again = usableFolder_(props.getProperty(key));
    if (again) return again;
    const root = DriveApp.getFolderById(prop_('FOLDER_ID'));
    const yearFolder = childFolder_(root, year);
    renameOldMonthFolder_(yearFolder, MONTHS[m - 1], month);
    const folder = childFolder_(yearFolder, month);
    props.setProperty(key, folder.getId());
    return folder;
  } finally {
    lock.releaseLock();
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthFolderName_(m) {
  return ('0' + m).slice(-2) + ' ' + MONTHS[m - 1];
}

/** Folders made by the earlier version were named "Dec"; rename them to "12 Dec". */
function renameOldMonthFolder_(yearFolder, oldName, newName) {
  if (yearFolder.getFoldersByName(newName).hasNext()) return;
  const it = yearFolder.getFoldersByName(oldName);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed()) { f.setName(newName); return; }
  }
}

function usableFolder_(id) {
  if (!id) return null;
  try {
    const f = DriveApp.getFolderById(id);
    return f.isTrashed() ? null : f;
  } catch (e) {
    return null;
  }
}

function childFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed()) return f;
  }
  return parent.createFolder(name);
}

/** True if `item` is inside folder `rootId`, up to `depth` extra levels down. */
function insideFolder_(item, rootId, depth) {
  const parents = item.getParents();
  while (parents.hasNext()) {
    const p = parents.next();
    if (p.getId() === rootId) return true;
    if (depth > 0 && insideFolder_(p, rootId, depth - 1)) return true;
  }
  return false;
}

/**
 * Optional: run once from the editor to move photos saved before the
 * year/month folders existed into the right folders.
 */
function organizePhotos() {
  const root = DriveApp.getFolderById(prop_('FOLDER_ID'));
  const files = root.getFiles();
  let moved = 0;
  while (files.hasNext()) {
    const f = files.next();
    const m = /^(\d{4})(\d{2})(\d{2})-/.exec(f.getName()); // names start with yyyyMMdd-
    const date = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : f.getDateCreated();
    f.moveTo(monthFolder_(date));
    moved++;
  }
  Logger.log('Moved ' + moved + ' photos into year/month folders.');
}

function savePhoto_(folder, dataUrl, name) {
  const m = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+\/=]+)$/.exec(String(dataUrl));
  if (!m) throw new Error('Photo format not supported.');
  const bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > MAX_PHOTO_BYTES) throw new Error('Photo is too large.');
  const type = m[1] === 'jpg' ? 'jpeg' : m[1];
  const file = folder.createFile(Utilities.newBlob(bytes, 'image/' + type, name));
  return file.getId();
}

function safeText_(s, max) {
  let t = String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  if (/^[=+\-@]/.test(t)) t = "'" + t; // never let text become a spreadsheet formula
  return t;
}

function isYmd_(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }

function prop_(key) {
  const v = PropertiesService.getScriptProperties().getProperty(key);
  if (!v) throw new Error('Backend not set up. Run setup() in the Apps Script editor.');
  return v;
}

/** Adds any new column headings (e.g. "Period") to a sheet made by an older version. */
function ensureHeaders_(sheet) {
  if (sheet.getRange(1, HEADERS.length).getValue() === HEADERS[HEADERS.length - 1]) return;
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
}

function sheet_() {
  const ss = SpreadsheetApp.openById(prop_('SHEET_ID'));
  const sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) throw new Error('Sheet "' + SHEET_NAME + '" is missing. Run setup() again.');
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
