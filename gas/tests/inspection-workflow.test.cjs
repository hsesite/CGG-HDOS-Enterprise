const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const moduleSource = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'InspectionModule.tsx'),
  'utf8'
);
const backendSource = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');
const storeSource = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'),
  'utf8'
);

test('built-in and Repository inspection flows require an evidence photo saved for offline replay', () => {
  assert.match(moduleSource, /if \(inspectionPhotos\.length === 0\)/);
  assert.match(moduleSource, /saveOfflineOperationalPhoto\(file\)/);
  assert.match(moduleSource, /localPhotoIds,/);
  assert.match(moduleSource, /10 \* 1024 \* 1024/);
  assert.match(moduleSource, /Foto bukti pemeriksaan wajib dilampirkan/);
  assert.match(storeSource, /!inspection\.localPhotoId && !\(inspection\.photoFileId && inspection\.photoUrl\)/);
});

test('failed inspection findings require a department-filtered HDOS PIC account selection', () => {
  assert.ok(moduleSource.includes('if (failedItems.length > 0 &&'));
  assert.ok(moduleSource.includes('picaDepartment.trim()'));
  assert.ok(moduleSource.includes('picaPicName.trim()'));
  assert.ok(moduleSource.includes('picaPicEmail.trim().toLowerCase()'));
  assert.ok(moduleSource.includes('picaPicUserId.trim()'));
  assert.ok(moduleSource.includes('hseApi.listPicaAssignees()'));
  assert.ok(moduleSource.includes('<SearchableSelect'));
  assert.ok(moduleSource.includes('!picaTargetDate'));
  assert.doesNotMatch(moduleSource, /type=[\"']email[\"']/i);
  const addInspection = storeSource.slice(storeSource.indexOf('async addInspection'), storeSource.indexOf('async addHazard'));
  assert.ok(addInspection.includes('inspection.picaDepartment'));
  assert.ok(addInspection.includes('inspection.picaPicName'));
  assert.ok(addInspection.includes('inspection.picaPicEmail'));
  assert.ok(addInspection.includes('inspection.picaPicUserId'));
  assert.ok(addInspection.includes('inspection.picaTargetDate'));
  assert.doesNotMatch(storeSource, /PIC Belum Ditentukan/);
});
test('default inspection submit is duplicate guarded and always releases its submitting state', () => {
  const start = moduleSource.indexOf('const handleSubmit = async');
  const end = moduleSource.indexOf('\n  return (', start);
  const handler = moduleSource.slice(start, end);
  assert.match(handler, /if \(submittingRef\.current\) return/);
  assert.match(handler, /submittingRef\.current = true/);
  assert.match(handler, /finally \{[\s\S]*?submittingRef\.current = false/);
});

test('legacy operational PICA reconciliation is preview-first, idempotent, and restores source links', () => {
  assert.match(backendSource, /function previewMissingOperationalPicas\(\)/);
  assert.match(backendSource, /function applyMissingOperationalPicas\(\)/);
  assert.match(backendSource, /CONFIRM_PICA_RECONCILIATION/);
  assert.match(backendSource, /operationalPicaNaturalKey_\(pica\.source, pica\.sourceRefCode, pica\.findingDescription/);
  assert.match(backendSource, /item\.picaId = pica\.id/);
  assert.match(backendSource, /picaId: matchedId/);
  assert.match(backendSource, /PICA_TRIGGERED/);
  assert.match(backendSource, /PICA_ISSUED/);
  assert.match(backendSource, /PREVIEW-/);
  assert.match(backendSource, /Recheck natural key under the same Script Lock before appending/);
});
