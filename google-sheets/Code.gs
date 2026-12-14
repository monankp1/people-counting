// Paste this into your Google Sheet: Extensions > Apps Script.
// Full steps are in README.md.

// A new day starts at this hour (24-hour clock). Visitors who come after
// midnight but before it still count for the previous date.
const DAY_START_HOUR = 4;

const SHEET_NAME = 'People Count';
const DAILY_SHEET_NAME = 'Daily Total';
const HEADERS = ['Time', 'People added', 'Total', 'ID'];
const MAX_PER_ENTRY = 99999;
const HOUR_MS = 60 * 60 * 1000;
const READ_ROWS = 1000;
const DUPLICATE_CHECK_ROWS = 10000;

// Opening the web app URL in a browser shows this, to check the deployment.
function doGet() {
  return ContentService.createTextOutput('People Counter is connected.');
}

// Saves the entries a device sends (often none) and answers with today's total
// from all devices.
function doPost(e) {
  try {
    const entries = JSON.parse(e.postData.contents).entries;
    const file = SpreadsheetApp.getActiveSpreadsheet();
    const dayStart = getDayStart_(file);
    if (entries.length > 0) saveEntries_(file, entries, dayStart);
    return json_({
      ok: true,
      total: getTodayTotal_(file.getSheetByName(SHEET_NAME), dayStart),
      dayStart: dayStart,
    });
  } catch (error) {
    return json_({ ok: false, error: String(error) });
  }
}

function saveEntries_(file, entries, dayStart) {
  entries.forEach(function (entry) {
    const valid =
      Number.isSafeInteger(entry.time) &&
      Number.isSafeInteger(entry.added) &&
      entry.added > 0 &&
      entry.added <= MAX_PER_ENTRY &&
      /^[a-z0-9-]{1,40}$/.test(entry.id);
    if (!valid) throw new Error('Invalid entry');
  });

  // One device writes at a time, so rows never overwrite each other.
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sheet = getOrCreateSheet_(file);
    createDailySheetIfMissing_(file);
    const lastRow = sheet.getLastRow();

    // The app resends when it never got our answer, so skip rows already saved.
    const firstRow = Math.max(2, lastRow - DUPLICATE_CHECK_ROWS + 1);
    const savedIds = new Set(
      lastRow > 1
        ? sheet
            .getRange(firstRow, 4, lastRow - firstRow + 1, 1)
            .getValues()
            .map(function (row) {
              return String(row[0]);
            })
        : []
    );

    const now = Date.now();
    let total = getTodayTotal_(sheet, dayStart);
    const rows = entries
      .filter(function (entry) {
        return !savedIds.has(entry.id);
      })
      .map(function (entry) {
        // A phone with a fast clock must not add to a future day.
        const time = Math.min(entry.time, now);
        const isToday = time >= dayStart;
        if (isToday) total += entry.added;
        // A late entry from an earlier day has no place in today's total.
        return [new Date(time), entry.added, isToday ? total : '', entry.id];
      });
    if (rows.length === 0) return;

    const missingRows = lastRow + rows.length - sheet.getMaxRows();
    if (missingRows > 0) {
      sheet.insertRowsAfter(sheet.getMaxRows(), missingRows + READ_ROWS);
    }
    const range = sheet.getRange(lastRow + 1, 1, rows.length, HEADERS.length);
    // '@' keeps IDs as plain text.
    range.setNumberFormats(
      rows.map(function () {
        return ['dd mmm yyyy, hh:mm:ss', '0', '0', '@'];
      })
    );
    range.setValues(rows);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

// When the current counting day began, in the time zone set in the sheet
// (File > Settings).
function getDayStart_(file) {
  const zone = file.getSpreadsheetTimeZone();
  const shift = DAY_START_HOUR * HOUR_MS;
  const day = Utilities.formatDate(new Date(Date.now() - shift), zone, 'yyyy-MM-dd');
  return Utilities.parseDate(day, zone, 'yyyy-MM-dd').getTime() + shift;
}

// New rows go at the bottom, so read upwards and stop at a block with nothing
// from today. This stays fast however much history the sheet has.
function getTodayTotal_(sheet, dayStart) {
  let total = 0;
  let end = sheet ? sheet.getLastRow() : 0;
  while (end > 1) {
    const start = Math.max(2, end - READ_ROWS + 1);
    const todayRows = sheet
      .getRange(start, 1, end - start + 1, 2)
      .getValues()
      .filter(function (row) {
        return Number(row[0]) >= dayStart;
      });
    if (todayRows.length === 0) break;
    todayRows.forEach(function (row) {
      total += Number(row[1]) || 0;
    });
    end = start - 1;
  }
  return total;
}

function getOrCreateSheet_(file) {
  const existing = file.getSheetByName(SHEET_NAME);
  if (existing) return existing;

  const sheet = file.insertSheet(SHEET_NAME);
  sheet.appendRow(HEADERS);
  sheet.setFrozenRows(1);
  sheet.setColumnWidth(1, 180);
  return sheet;
}

// One row per date, kept up to date by a formula.
function createDailySheetIfMissing_(file) {
  if (file.getSheetByName(DAILY_SHEET_NAME)) return;

  const sheet = file.insertSheet(DAILY_SHEET_NAME, 0);
  const source = "'" + SHEET_NAME + "'!";
  // Moving each time back by the start hour gives the date it counts for.
  // Semicolons work in every sheet locale, commas don't.
  sheet.getRange('A1').setFormula(
    '=QUERY(ARRAYFORMULA(HSTACK(INT(' + source + 'A2:A - ' + DAY_START_HOUR + '/24); ' +
      source + 'B2:B)); ' +
      '"select Col1, sum(Col2) where Col2 > 0 group by Col1 order by Col1 ' +
      "label Col1 'Date', sum(Col2) 'Total people'\"; 0)"
  );
  sheet.getRange('A2:A').setNumberFormat('dd mmm, yyyy');
  sheet.setFrozenRows(1);
  sheet.setColumnWidth(1, 140);
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(
    ContentService.MimeType.JSON
  );
}
