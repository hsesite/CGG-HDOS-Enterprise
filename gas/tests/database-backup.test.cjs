const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const backend = fs.readFileSync(
  path.join(__dirname, '..', 'Code.gs'),
  'utf8'
);

test('portable backup never auto-replays restored offline queue mutations', () => {
  const frontendBackup = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'core', 'backup.ts'),
    'utf8'
  );
  assert.match(frontendBackup, /status: 'CONFLICT'/);
  assert.match(frontendBackup, /retryCount: Math\.max\(Number\(item\.retryCount\) \|\| 0, 99\)/);
  assert.match(frontendBackup, /Antrean dari backup ditahan/);
  assert.match(frontendBackup, /retryCount: Math\.max\(Number\(decodedItem\.retryCount\) \|\| 0, 99\)/);
  assert.match(frontendBackup, /storeName === 'queue'[\s\S]*?status: 'CONFLICT'[\s\S]*?tidak dikirim otomatis/);
});

test('database readiness and recovery use one canonical schema validator', () => {
  assert.match(backend, /function validateDatabaseSpreadsheet_\(spreadsheet\)/);
  assert.match(backend, /const validation = validateDatabaseSpreadsheet_\(spreadsheet\)/);
  assert.match(backend, /schemaReady: validation\.valid/);
  assert.match(backend, /const recoveryValidation = validateDatabaseSpreadsheet_\(recoveredSpreadsheet\)/);
  assert.match(backend, /if \(!recoveryValidation\.valid\)/);
});

test('pre-migration database backup verifies the entire copied spreadsheet without requiring a ready schema', () => {
  const backupStart = backend.indexOf('function createDatabaseBackup()');
  const recoveryStart = backend.indexOf('function createDatabaseRecoveryCopy(', backupStart);
  assert.notEqual(backupStart, -1);
  assert.notEqual(recoveryStart, -1);
  const backup = backend.slice(backupStart, recoveryStart);
  const mimeCheck = backup.indexOf('verifiedBackup.getMimeType() !== MimeType.GOOGLE_SHEETS');
  const openCopy = backup.indexOf('SpreadsheetApp.openById(verifiedBackup.getId())');
  const snapshotCheck = backup.indexOf('compareAllSpreadsheetSnapshots_(spreadsheet, backupSpreadsheet)');
  const successLog = backup.indexOf("logSheet.appendRow([backupId, createdAt, verifiedBackup.getId()");
  assert.ok(mimeCheck >= 0);
  assert.ok(openCopy > mimeCheck);
  assert.ok(snapshotCheck > openCopy);
  assert.ok(successLog > snapshotCheck);
  assert.doesNotMatch(backup, /validateDatabaseSpreadsheet_\(backupSpreadsheet\)/);
});

test('database backup comparison detects changed cell values even when dimensions and headers match', () => {
  const vm = require('node:vm');
  const start = backend.indexOf('function normalizeDatabaseCellForComparison_');
  const end = backend.indexOf('\nfunction getHealthReadiness_', start);
  assert.ok(start >= 0 && end > start);
  const context = { CONFIG: { SHEETS: ['hazards'] }, Date, String, Math };
  vm.createContext(context);
  vm.runInContext(backend.slice(start, end) + '\nthis.compareDatabaseSpreadsheetSnapshots_ = compareDatabaseSpreadsheetSnapshots_;', context);

  const makeSheet = values => ({
    getLastRow: () => values.length,
    getLastColumn: () => values[0]?.length || 0,
    getRange: (row, column, rowCount, columnCount) => ({
      getValues: () => values.slice(row - 1, row - 1 + rowCount)
        .map(line => line.slice(column - 1, column - 1 + columnCount))
    })
  });
  const makeSpreadsheet = values => ({
    getSheetByName: name => name === 'hazards' || name === 'repository' ? makeSheet(values) : null
  });

  const source = [['id', 'status'], ['HZ-1', 'OPEN'], ['HZ-2', 'CLOSED']];
  const exactCopy = [['id', 'status'], ['HZ-1', 'OPEN'], ['HZ-2', 'CLOSED']];
  const alteredCopy = [['id', 'status'], ['HZ-1', 'OPEN'], ['HZ-2', 'OPEN']];
  assert.equal(context.compareDatabaseSpreadsheetSnapshots_(makeSpreadsheet(source), makeSpreadsheet(exactCopy)).valid, true);
  const altered = context.compareDatabaseSpreadsheetSnapshots_(makeSpreadsheet(source), makeSpreadsheet(alteredCopy));
  assert.equal(altered.valid, false);
  assert.match(altered.mismatches.join(' '), /isi berbeda pada baris/);
});

test('database backup comparison reads large sheets in bounded chunks', () => {
  assert.match(backend, /const chunkSize = 500/);
  assert.match(backend, /for \(let startRow = 2; startRow <= sourceLastRow; startRow \+= chunkSize\)/);
  assert.match(backend, /normalizeDatabaseCellForComparison_\(sourceValues\[row\]\[column\]\)/);
});

test('database readiness detects a recent successful backup and rejects stale or failed backup logs', () => {
  const vm = require('node:vm');
  const start = backend.indexOf('function isAccessibleDatabaseBackupFile_(');
  const end = backend.indexOf('\nfunction getHealthReadiness_()', start);
  assert.ok(start >= 0 && end > start);
  let fileAvailable = true;
  let fileParentId = 'backup-folder';
  let fileMimeType = 'google-sheet';
  const context = {
    Date, Math, Number, String,
    MimeType: { GOOGLE_SHEETS: 'google-sheet' },
    DriveApp: {
      getFileById: () => {
        if (!fileAvailable) throw new Error('file missing');
        return {
          getMimeType: () => fileMimeType,
          getParents: () => {
            let read = false;
            return {
              hasNext: () => !read,
              next: () => { read = true; return { getId: () => fileParentId }; }
            };
          }
        };
      }
    }
  };
  vm.createContext(context);
  vm.runInContext(backend.slice(start, end), context);

  const headers = ['id', 'createdAt', 'fileId', 'fileName', 'status', 'triggeredBy', 'message'];
  let record = ['b1', new Date().toISOString(), 'drive-file-1', 'backup', 'SUCCESS', 'SCRIPT', 'verified'];
  const sheet = {
    getLastRow: () => 2,
    getLastColumn: () => headers.length,
    getRange: (row, column, rowCount, columnCount) => ({
      getValues: () => [ (row === 1 ? headers : record).slice(column - 1, column - 1 + columnCount) ]
    })
  };
  const spreadsheet = { getSheetByName: name => name === 'backup_logs' ? sheet : null };
  assert.equal(context.hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, 'backup-folder'), true);
  fileAvailable = false;
  assert.equal(context.hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, 'backup-folder'), false);
  fileAvailable = true;
  fileParentId = 'other-folder';
  assert.equal(context.hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, 'backup-folder'), false);
  fileParentId = 'backup-folder';
  fileMimeType = 'text/plain';
  assert.equal(context.hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, 'backup-folder'), false);
  fileMimeType = 'google-sheet';
  record = ['b1', '2020-01-01T00:00:00.000Z', 'drive-file-1', 'backup', 'SUCCESS', 'SCRIPT', 'verified'];
  assert.equal(context.hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, 'backup-folder'), false);
  record = ['b1', new Date().toISOString(), 'drive-file-1', 'backup', 'FAILED', 'SCRIPT', 'failed'];
  assert.equal(context.hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, 'backup-folder'), false);
  record = ['b1', new Date().toISOString(), '', 'backup', 'SUCCESS', 'SCRIPT', 'missing file id'];
  assert.equal(context.hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, 'backup-folder'), false);
});

test('recovery validation failure reports missing sheets and invalid schemas without undefined variables', () => {
  const start = backend.indexOf('function createDatabaseRecoveryCopy(backupFileId)');
  const end = backend.indexOf('function installDailyDatabaseBackupTrigger()', start);
  const recovery = backend.slice(start, end);
  assert.match(recovery, /recoveryValidation\.missingSheets\.join\(', '\)/);
  assert.match(recovery, /recoveryValidation\.invalidSheets\.join\(', '\)/);
  assert.doesNotMatch(recovery, /invalidSheets\.length/);
});


test('full pre-migration backup comparison verifies every existing sheet and catches missing or changed content', () => {
  const vm = require('node:vm');
  const start = backend.indexOf('function normalizeDatabaseCellForComparison_');
  const end = backend.indexOf('\nfunction getHealthReadiness_', start);
  assert.ok(start >= 0 && end > start);
  const context = { Date, String, Math, JSON };
  vm.createContext(context);
  vm.runInContext(backend.slice(start, end) + '\nthis.compareAllSpreadsheetSnapshots_ = compareAllSpreadsheetSnapshots_;', context);

  const makeSheet = (name, values) => ({
    getName: () => name,
    getLastRow: () => values.length,
    getLastColumn: () => values[0]?.length || 0,
    getRange: (row, column, rowCount, columnCount) => ({
      getValues: () => values.slice(row - 1, row - 1 + rowCount)
        .map(line => line.slice(column - 1, column - 1 + columnCount))
    })
  });
  const makeSpreadsheet = sheets => ({
    getSheets: () => sheets,
    getSheetByName: name => sheets.find(sheet => sheet.getName() === name) || null
  });
  const source = makeSpreadsheet([
    makeSheet('users', [['id', 'email'], ['u1', 'safe@example.com']]),
    makeSheet('hazards', [['id', 'status'], ['h1', 'OPEN']])
  ]);
  const exact = makeSpreadsheet([
    makeSheet('users', [['id', 'email'], ['u1', 'safe@example.com']]),
    makeSheet('hazards', [['id', 'status'], ['h1', 'OPEN']])
  ]);
  assert.equal(context.compareAllSpreadsheetSnapshots_(source, exact).valid, true);
  const changed = makeSpreadsheet([
    makeSheet('users', [['id', 'email'], ['u1', 'changed@example.com']]),
    makeSheet('hazards', [['id', 'status'], ['h1', 'OPEN']])
  ]);
  assert.equal(context.compareAllSpreadsheetSnapshots_(source, changed).valid, false);
  const missing = makeSpreadsheet([makeSheet('users', [['id', 'email']])]);
  assert.equal(context.compareAllSpreadsheetSnapshots_(source, missing).valid, false);
});
