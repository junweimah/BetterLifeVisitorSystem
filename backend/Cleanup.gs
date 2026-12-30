/**
 * Better Life Visitor System — daily photo clean-up
 * -------------------------------------------------
 * Once a day, moves photos of visits older than KEEP_PHOTO_DAYS to the Google
 * Drive trash. Google deletes them for good 30 days after that, so a mistake
 * can still be undone for a month. The visit's row in the Sheet is kept
 * forever; its photo cell changes to "deleted" and the date.
 *
 * Add this as a separate file beside Code.gs, then run from the editor:
 *   previewCleanup     shows what would be removed; changes nothing
 *   startDailyCleanup  turns it on (every night at about 3 am)
 *   stopDailyCleanup   turns it off
 */

/** Photos are removed once the visit is more than this many days old. */
const KEEP_PHOTO_DAYS = 90;

const CLEANUP_HOUR = 3;
const CLEANUP_RUN_MS = 4.5 * 60 * 1000; // Google stops a run at 6 minutes; the rest waits for the next night

function startDailyCleanup() {
  removeCleanupTriggers_();
  ScriptApp.newTrigger('dailyCleanup').timeBased().everyDays(1).atHour(CLEANUP_HOUR).inTimezone(TIMEZONE).create();
  PropertiesService.getScriptProperties().setProperty('CLEANUP_ON', 'yes'); // shown on the admin's How it works page
  Logger.log('Daily clean-up is ON. Every night at about ' + CLEANUP_HOUR + ' am, photos of visits older than ' +
    KEEP_PHOTO_DAYS + ' days move to the Drive trash.');
}

function stopDailyCleanup() {
  PropertiesService.getScriptProperties().setProperty('CLEANUP_ON', 'no');
  Logger.log(removeCleanupTriggers_() ? 'Daily clean-up is OFF.' : 'Daily clean-up was not on.');
}

function dailyCleanup() { return cleanUp_(false); }

function previewCleanup() { return cleanUp_(true); }

function cleanUp_(preview) {
  if (!(KEEP_PHOTO_DAYS >= 30)) throw new Error('KEEP_PHOTO_DAYS must be 30 or more. Nothing was removed.');
  const now = Date.now();
  // Visits dated before this day are more than KEEP_PHOTO_DAYS old.
  const cutoff = Utilities.formatDate(new Date(now - KEEP_PHOTO_DAYS * 24 * 3600 * 1000), TIMEZONE, 'yyyy-MM-dd');
  const run = { preview: preview, cutoff: cutoff, stopAt: now + CLEANUP_RUN_MS, complete: true,
    removed: {}, count: 0, keptIds: {}, unknown: 0, failed: [] };

  cleanFiles_(DriveApp.getFolderById(prop_('FOLDER_ID')), run);
  eachMonthFolder_(run, (folder, isOver) => {
    cleanFiles_(folder, run);
    if (!preview && isOver && run.complete && isEmpty_(folder)) folder.setTrashed(true);
  });
  const rows = preview ? 0 : markRows_(run);
  if (!preview) {
    PropertiesService.getScriptProperties().setProperty('LAST_CLEANUP', JSON.stringify({ at: new Date(now).toISOString(), photos: run.count }));
  }

  Logger.log((preview ? 'PREVIEW, nothing was changed. Photos that would move to the trash: ' : 'Photos moved to the trash: ') + run.count +
    ' (visits before ' + cutoff + ').' + (preview ? '' : ' Visits marked: ' + rows + '.') +
    (run.complete ? '' : ' Not finished; the rest follows on the next run.') +
    (run.unknown ? ' Files left alone because they are not visitor photos: ' + run.unknown + '.' : ''));
  if (run.failed.length) { // makes the run show as Failed under Executions
    throw new Error(run.failed.length + ' photos could not be moved to the trash and will be tried again tomorrow. First error: ' + run.failed[0]);
  }
  return { cutoff: cutoff, count: run.count, rows: rows, complete: run.complete, unknown: run.unknown };
}

/** Moves the old photos directly inside `folder` to the trash. The date comes from the file name (yyyyMMdd-…). */
function cleanFiles_(folder, run) {
  const old = [];
  const files = folder.getFiles();
  while (files.hasNext()) {
    const f = files.next();
    if (f.isTrashed()) continue;
    const m = /^(\d{4})(\d{2})(\d{2})-\d{6}-/.exec(f.getName());
    if (!m) { run.unknown++; run.keptIds[f.getId()] = true; continue; }
    if (m[1] + '-' + m[2] + '-' + m[3] < run.cutoff) old.push(f);
  }
  old.forEach((f) => {
    if (Date.now() > run.stopAt) { run.complete = false; return; }
    try {
      if (!run.preview) f.setTrashed(true);
      run.removed[f.getId()] = true;
      run.count++;
    } catch (err) {
      run.keptIds[f.getId()] = true;
      run.failed.push(err.message);
    }
  });
}

/** Visits <root>/<yyyy>/<NN Mon> for months that can hold old photos. Any other folder is left alone. */
function eachMonthFolder_(run, fn) {
  const lastMonth = run.cutoff.slice(0, 7); // yyyy-MM
  const years = DriveApp.getFolderById(prop_('FOLDER_ID')).getFolders();
  while (years.hasNext()) {
    const y = years.next();
    if (y.isTrashed() || !/^\d{4}$/.test(y.getName())) continue;
    const months = y.getFolders();
    while (months.hasNext()) {
      const f = months.next();
      const m = /^(?:\d{2} )?([A-Z][a-z]{2})$/.exec(f.getName());
      const n = m ? MONTHS.indexOf(m[1]) + 1 : 0;
      if (f.isTrashed() || !n) continue;
      const month = y.getName() + '-' + ('0' + n).slice(-2);
      if (month <= lastMonth) fn(f, month < lastMonth);
    }
  }
}

/** Writes "deleted <date>" in the photo cells of old visits. Nothing else in the row changes. */
function markRows_(run) {
  const mark = 'deleted ' + Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
  const cols = [COL['License Photo ID'], COL['Plate Photo ID']];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = sheet_();
    const last = sheet.getLastRow();
    if (last < 2) return 0;
    let rows = 0;
    sheet.getRange(2, 1, last - 1, HEADERS.length).getValues().forEach((v, i) => {
      if (!v[COL['ID']] || toRecord_(v).date >= run.cutoff) return;
      let touched = false;
      cols.forEach((c) => {
        const id = photoIdOf_(v[c]);
        if (!id || run.keptIds[id] || !(run.removed[id] || run.complete)) return;
        sheet.getRange(i + 2, c + 1).setValue(mark);
        touched = true;
      });
      if (touched) rows++;
    });
    SpreadsheetApp.flush();
    return rows;
  } finally {
    lock.releaseLock();
  }
}

function isEmpty_(folder) {
  const files = folder.getFiles(), subs = folder.getFolders();
  while (files.hasNext()) if (!files.next().isTrashed()) return false;
  while (subs.hasNext()) if (!subs.next().isTrashed()) return false;
  return true;
}

function removeCleanupTriggers_() {
  const mine = ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'dailyCleanup');
  mine.forEach((t) => ScriptApp.deleteTrigger(t));
  return mine.length;
}
