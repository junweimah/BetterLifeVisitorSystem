/**
 * Better Life Visitor System — move to another Google account
 * -----------------------------------------------------------
 * Paste this file ONLY into the NEW account's Apps Script project, as a second
 * file beside Code.gs. The live (old) project never needs it. Delete this file
 * from the new project once the move is finished.
 *
 * It only READS the old Sheet and photo folder. Everything it writes goes to
 * the new account.
 *
 * Before running (new project → Project Settings → Script properties):
 *   OLD_SHEET_ID   link or ID of the old Google Sheet
 *   OLD_FOLDER_ID  link or ID of the old "Better Life Visitor Photos" folder
 * Both must be shared with the new account as Viewer.
 *
 * Functions to run from the editor:
 *   copyFromOldSystem        copies visits and photos; continues by itself
 *   checkCopy                compares old and new; changes nothing
 *   copyVisitsWithoutPhotos  only if copyFromOldSystem reports photos that no
 *                            longer exist: copies those visits without them
 *   stopCopy                 stops the automatic continuing
 */

const COPY_RUN_MS = 4.5 * 60 * 1000; // Google stops a run at 6 minutes
const COPY_EVERY_MINUTES = 10;       // how often it continues by itself
const COPY_MAX_FAILS_IN_A_ROW = 5;

function copyFromOldSystem() { return runCopy_(false); }

function copyVisitsWithoutPhotos() { return runCopy_(true); }

function stopCopy() {
  const n = removeCopyTriggers_();
  Logger.log(n ? 'Stopped. Run copyFromOldSystem to continue later.' : 'Nothing was running automatically.');
}

function runCopy_(allowMissingPhotos) {
  const started = Date.now();
  // A user lock, not the script lock: visitors can still be saved while this runs.
  const only = LockService.getUserLock();
  if (!only.tryLock(1000)) {
    Logger.log('A copy is already running. Wait a few minutes, then run checkCopy.');
    return { busy: true };
  }
  try {
    let old;
    try { old = openOld_(); } catch (err) { removeCopyTriggers_(); throw err; }
    keepCopying_();

    const sheet = sheet_();
    ensureHeaders_(sheet);
    const have = indexRows_(readRows_(sheet));
    const todo = readRows_(old.sheet).filter((v) => v[COL['ID']] && !findIn_(have, v));

    let copied = 0, failsInARow = 0;
    const problems = [];
    for (let i = 0; i < todo.length; i++) {
      if (Date.now() - started > COPY_RUN_MS) {
        Logger.log('Copied ' + copied + ' visits in this run, ' + (todo.length - i) + ' to go. ' +
          'It continues by itself in about ' + COPY_EVERY_MINUTES + ' minutes.');
        return { done: false, copied: copied, left: todo.length - i, problems: problems };
      }
      try {
        if (copyVisit_(todo[i], allowMissingPhotos)) copied++;
        failsInARow = 0;
      } catch (err) {
        problems.push(String(todo[i][COL['ID']]) + ': ' + err.message);
        if (++failsInARow >= COPY_MAX_FAILS_IN_A_ROW) {
          removeCopyTriggers_();
          throw new Error('Stopped after ' + failsInARow + ' visits in a row could not be copied. ' + copied +
            ' were copied in this run and are safe. Check that the old photo folder is shared with this account, ' +
            'then run copyFromOldSystem again. If the message below mentions a limit or quota, wait a day first. ' +
            'Last error: ' + err.message);
        }
      }
    }

    removeCopyTriggers_();
    if (problems.length) {
      Logger.log('Copied ' + copied + ' visits. ' + problems.length + ' could NOT be copied:\n' + problems.join('\n') +
        '\nRun copyFromOldSystem again. If the same visits fail and their photos are really gone from the old ' +
        'folder, run copyVisitsWithoutPhotos.');
    } else {
      Logger.log((copied ? 'Copied ' + copied + ' visits. ' : 'Nothing new to copy. ') +
        'Every visit is now in the new system. Next, run checkCopy.');
    }
    return { done: true, copied: copied, left: 0, problems: problems };
  } finally {
    only.releaseLock();
  }
}

/** Copies one visit: photos first, then its row. Returns false if it was already there. */
function copyVisit_(v, allowMissingPhotos) {
  const rec = toRecord_(v);
  const taken = v[COL['Timestamp']] instanceof Date ? v[COL['Timestamp']] : new Date(rec.date + 'T12:00:00+08:00');
  if (isNaN(taken.getTime())) throw new Error('its date could not be read');
  const folder = monthFolder_(taken);
  const license = copyPhoto_(rec.licensePhotoId, folder, allowMissingPhotos);
  const plate = copyPhoto_(rec.platePhotoId, folder, allowMissingPhotos);

  const row = HEADERS.map((h, i) => {
    const cell = v[i];
    return cell instanceof Date || cell == null ? cell || '' : String(cell);
  });
  row[COL['Date']] = rec.date;
  row[COL['Time']] = rec.time;
  row[COL['Street']] = rec.street;
  row[COL['House No']] = rec.house;
  row[COL['Period']] = rec.period;
  row[COL['Note/Reason']] = safeText_(rec.notes, 300);
  row[COL['License Photo ID']] = license;
  row[COL['Plate Photo ID']] = plate;

  // The script lock is held only while writing the row, so saving visitors is never blocked for long.
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (rec.clientId && findByClientId_(rec.clientId)) { // the phone uploaded it here meanwhile
      [license, plate].forEach((id) => { if (id) DriveApp.getFileById(id).setTrashed(true); });
      return false;
    }
    const sheet = sheet_();
    const r = sheet.getLastRow() + 1;
    if (r > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 500);
    const range = sheet.getRange(r, 1, 1, row.length);
    range.setNumberFormats([rowFormats_()]);
    range.setValues([row]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return true;
}

/** Copies a photo into `folder` and returns the new ID. Reuses a copy left by an interrupted run. */
function copyPhoto_(oldId, folder, allowMissing) {
  if (!oldId) return '';
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const src = DriveApp.getFileById(oldId);
      const name = src.getName();
      const same = folder.getFilesByName(name);
      while (same.hasNext()) {
        const f = same.next();
        if (!f.isTrashed() && f.getSize() === src.getSize()) return f.getId();
      }
      return src.makeCopy(name, folder).getId();
    } catch (err) {
      lastError = err;
      if (attempt < 3) Utilities.sleep(1500 * attempt);
    }
  }
  if (allowMissing) return '';
  throw new Error('photo ' + oldId + ' could not be copied (' + lastError.message + ')');
}

/** Compares the two systems. Reads only; changes nothing. */
function checkCopy() {
  const old = openOld_();
  const oldRows = readRows_(old.sheet);
  const newRows = readRows_(sheet_());
  const have = indexRows_(newRows);
  const oldPhotos = listPhotos_(old.folder, 2);
  const newPhotos = listPhotos_(DriveApp.getFolderById(prop_('FOLDER_ID')), 2);

  const missing = [], different = [], photoProblems = [], alreadyGone = [], noId = [];
  const matched = {};
  let photosOk = 0;
  oldRows.forEach((v, i) => {
    if (!v[COL['ID']]) { if (v.some((c) => c !== '')) noId.push(i + 2); return; }
    const a = toRecord_(v);
    const label = a.id + ' (' + a.plate + ')';
    const w = findIn_(have, v);
    if (!w) { missing.push(label); return; }
    const b = toRecord_(w);
    matched[b.id] = true;
    const sameRow = a.id === b.id; // false: the phone uploaded this visit to both systems itself
    const fields = ['street', 'house', 'plate', 'by', 'notes'].concat(sameRow ? ['date', 'time', 'period', 'clientId'] : []);
    fields.forEach((f) => {
      if (plain_(a[f]) !== plain_(b[f])) different.push(label + ': ' + f + ' was "' + a[f] + '", now "' + b[f] + '"');
    });
    [['license', a.licensePhotoId, b.licensePhotoId], ['plate', a.platePhotoId, b.platePhotoId]].forEach((p) => {
      const kind = p[0], from = p[1], to = p[2];
      if (!from) return;
      if (to && to in newPhotos && (!sameRow || !(from in oldPhotos) || newPhotos[to] === oldPhotos[from])) { photosOk++; return; }
      if (!to && !(from in oldPhotos)) alreadyGone.push(label + ': ' + kind + ' photo');
      else photoProblems.push(label + ': ' + kind + ' photo is ' + (to in newPhotos ? 'a different size' : 'missing'));
    });
  });

  const settings = Object.keys(USERS).map((u) => USERS[u].passwordProperty).concat('SECRET').filter((k) => !PropertiesService.getScriptProperties().getProperty(k));
  const linked = {};
  oldRows.forEach((v) => { linked[v[COL['License Photo ID']]] = true; linked[v[COL['Plate Photo ID']]] = true; });
  const unlinked = Object.keys(oldPhotos).filter((id) => !linked[id]).length;
  const oldCount = oldRows.filter((v) => v[COL['ID']]).length;
  const extra = newRows.filter((v) => v[COL['ID']] && !matched[v[COL['ID']]]).length;
  const ok = !missing.length && !different.length && !photoProblems.length && !noId.length && !settings.length;

  const list = (title, items) => (items.length
    ? '\n' + title + ': ' + items.length + '\n  ' + items.slice(0, 20).join('\n  ') + (items.length > 20 ? '\n  … and ' + (items.length - 20) + ' more' : '') : '');
  Logger.log((ok ? 'PASS. Everything in the old system is in the new one.' : 'NOT READY. See below.') +
    '\nVisits in the old system: ' + oldCount + ', found in the new system: ' + (oldCount - missing.length) +
    '\nPhotos checked and present: ' + photosOk +
    '\nVisits only in the new system (recorded there directly): ' + extra +
    list('Visits still to copy', missing) + list('Details that differ', different) + list('Photo problems', photoProblems) +
    list('Old sheet rows with no ID, never copied (row numbers)', noId) +
    list('Script properties not set in this project', settings) +
    list('For information, photos already missing in the old system', alreadyGone) +
    (unlinked ? '\nFor information, photos in the old folder that no visit uses, not copied: ' + unlinked : ''));
  return { ok: ok, visits: oldCount, missing: missing, different: different, photoProblems: photoProblems,
    photosOk: photosOk, alreadyGone: alreadyGone, noId: noId, settings: settings, extra: extra, unlinked: unlinked };
}

// ----- Helpers -------------------------------------------------------------

/** Opens the old Sheet and folder, and refuses to run if they are this project's own. */
function openOld_() {
  const props = PropertiesService.getScriptProperties();
  const idOf = (key) => {
    const m = /[-\w]{25,}/.exec(props.getProperty(key) || '');
    if (!m) throw new Error('Add ' + key + ' in Project Settings → Script properties (the link or ID from the old account).');
    return m[0];
  };
  const sheetId = idOf('OLD_SHEET_ID'), folderId = idOf('OLD_FOLDER_ID');
  if (sheetId === prop_('SHEET_ID') || folderId === prop_('FOLDER_ID')) {
    throw new Error('OLD_SHEET_ID or OLD_FOLDER_ID points to this project\'s own data. Run this in the NEW account, with the links from the OLD one.');
  }
  let sheet, folder;
  try { sheet = SpreadsheetApp.openById(sheetId).getSheetByName(SHEET_NAME); }
  catch (e) { throw new Error('Cannot open the old Sheet. Share it with this account as Viewer. (' + e.message + ')'); }
  if (!sheet) throw new Error('The old Sheet has no "' + SHEET_NAME + '" tab. Check OLD_SHEET_ID.');
  try { folder = DriveApp.getFolderById(folderId); folder.getName(); }
  catch (e) { throw new Error('Cannot open the old photo folder. Share it with this account as Viewer. (' + e.message + ')'); }

  const head = sheet.getRange(1, 1, 1, Math.min(HEADERS.length, sheet.getLastColumn())).getValues()[0];
  head.forEach((h, i) => {
    if (h && h !== HEADERS[i] && !(HEADERS[i] === 'Note/Reason' && h === 'Notes')) {
      throw new Error('Column ' + (i + 1) + ' of the old Sheet is "' + h + '" but should be "' + HEADERS[i] + '". Nothing was copied.');
    }
  });
  return { sheet: sheet, folder: folder };
}

function readRows_(sheet) {
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const cols = Math.min(HEADERS.length, sheet.getLastColumn());
  return sheet.getRange(2, 1, last - 1, cols).getValues()
    .map((v) => v.concat(new Array(HEADERS.length - v.length).fill('')));
}

function indexRows_(rows) {
  const ix = { id: new Map(), client: new Map() };
  rows.forEach((v) => {
    if (!v[COL['ID']]) return;
    ix.id.set(String(v[COL['ID']]), v);
    if (v[COL['Client ID']]) ix.client.set(String(v[COL['Client ID']]), v);
  });
  return ix;
}

function findIn_(ix, v) {
  return ix.id.get(String(v[COL['ID']])) || (v[COL['Client ID']] && ix.client.get(String(v[COL['Client ID']]))) || null;
}

/** { fileId: size } for a folder and `depth` levels of folders below it. */
function listPhotos_(folder, depth) {
  const out = {};
  const files = folder.getFiles();
  while (files.hasNext()) { const f = files.next(); if (!f.isTrashed()) out[f.getId()] = f.getSize(); }
  if (depth > 0) {
    const subs = folder.getFolders();
    while (subs.hasNext()) Object.assign(out, listPhotos_(subs.next(), depth - 1));
  }
  return out;
}

function plain_(s) { return String(s == null ? '' : s).replace(/^'/, '').trim(); }

function keepCopying_() {
  const on = ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'copyFromOldSystem');
  if (!on) ScriptApp.newTrigger('copyFromOldSystem').timeBased().everyMinutes(COPY_EVERY_MINUTES).create();
}

function removeCopyTriggers_() {
  const mine = ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'copyFromOldSystem');
  mine.forEach((t) => ScriptApp.deleteTrigger(t));
  return mine.length;
}
