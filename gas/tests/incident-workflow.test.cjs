const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const storeSource = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'),
  'utf8'
);
const incidentUiSource = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'IncidentModule.tsx'),
  'utf8'
);
const photoPickerSource = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'components', 'common', 'PhotoSourcePicker.tsx'),
  'utf8'
);
const backendSource = fs.readFileSync(
  path.join(__dirname, '..', 'Code.gs'),
  'utf8'
);
const syncSource = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'),
  'utf8'
);

test('local mutation policy mirrors backend Employee, verification, and read-only controller restrictions', () => {
  const start = storeSource.indexOf('private assertMutationAllowed(');
  const end = storeSource.indexOf('\n  public inspections:', start);
  assert.ok(start >= 0 && end > start);
  const policy = storeSource.slice(start, end);
  assert.match(policy, /roles\.includes\('Employee'\) && !roles\.includes\('Admin CGG'\) && !roles\.includes\('Company Admin'\)/);
  assert.match(policy, /verificationRequiredRoles/);
  assert.match(policy, /user\?\.roleVerified !== true && !\['inspection', 'hazard'\]\.includes\(action\)/);
  assert.match(policy, /readOnlyControllerRoles/);
  assert.match(policy, /user\?\.roleVerified === true/);
});

test('incident reporting UI is limited to roles accepted by the backend', () => {
  assert.match(incidentUiSource, /const incidentReportRoles = \['Company Admin', 'Contractor', 'Subkon', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'Safety Officer', 'Paramedis', 'Contractor PIC'\]/);
  assert.match(incidentUiSource, /const canCreateIncident = isAdminCGG \|\|/);
  assert.match(incidentUiSource, /const employeeRestricted = assignedRoles\.includes\('Employee'\)/);
  assert.match(incidentUiSource, /!canCreateIncident/);
  assert.match(incidentUiSource, /\{canCreateIncident && <button/);
  assert.match(backendSource, /const isLimitedEmployee = roles\.indexOf\('Employee'\) >= 0 && !isAdminCGG_\(user\) && !isCompanyAdmin_\(user\)/);
  assert.match(backendSource, /if \(isLimitedEmployee && \['inspections', 'hazards', 'picas'\]\.indexOf\(entity\) === -1\)/);
  assert.match(backendSource, /function isReadOnlyController_\(user\)/);
});

test('incident reporter role eligibility remains distinct from investigator, reviewer, and closer authority', () => {
  assert.match(incidentUiSource, /const canEditInvestigation = isAdminCGG \|\| \(isVerified && assignedRoles\.some\(role => \['Foreman Safety', 'SPV HSE'\]/);
  assert.match(incidentUiSource, /const canReviewIncident = isAdminCGG \|\| \(isVerified && assignedRoles\.some\(role => \['KTT', 'SPT', 'SPV'\]/);
  assert.match(incidentUiSource, /const canCloseIncident = isAdminCGG \|\| \(isVerified && assignedRoles\.includes\('KTT'\)\)/);
});

test('backend does not let Employee role override Admin CGG or Company Admin on multi-role accounts', () => {
  const gateStart = backendSource.indexOf("const isLimitedEmployee = roles.indexOf('Employee')");
  const gateEnd = backendSource.indexOf("const id =", gateStart);
  assert.ok(gateStart >= 0 && gateEnd > gateStart);
  const gate = backendSource.slice(gateStart, gateEnd);
  assert.match(gate, /!isAdminCGG_\(user\) && !isCompanyAdmin_\(user\)/);
  assert.match(gate, /if \(isLimitedEmployee &&/);
  assert.doesNotMatch(gate, /roles\.indexOf\('Employee'\) !== -1/);
});

test('verified Incident workflow roles reach action-specific store authorization', () => {
  const storeSource = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'),
    'utf8'
  );
  const start = storeSource.indexOf('private assertMutationAllowed(');
  const end = storeSource.indexOf('public inspections:', start);
  assert.ok(start >= 0 && end > start);
  const policy = storeSource.slice(start, end);
  // Incident edits are not generic writes: updateIncident applies the
  // investigator/reviewer/closer role and status checks immediately after.
  assert.match(policy, /if \(action !== 'incident' && user\?\.roleVerified === true && roles\.some\(candidate => readOnlyControllerRoles\.includes\(candidate\)\)\)/);
  const updateStart = storeSource.indexOf('async updateIncident(');
  const updateEnd = storeSource.indexOf('async updatePICAStatus(', updateStart);
  assert.ok(updateStart >= 0 && updateEnd > updateStart);
  const incidentUpdate = storeSource.slice(updateStart, updateEnd);
  assert.match(incidentUpdate, /isInvestigator/);
  assert.match(incidentUpdate, /isReviewer/);
  assert.match(incidentUpdate, /roles\.includes\('KTT'\)/);
  assert.match(incidentUpdate, /current\.status !== 'REVIEWED_KTT'/);
});


test('incident investigator identity is recorded and separated from reviewer and closer', () => {
  assert.match(backendSource, /function incidentActorHasInvestigationConflict_\(record, user\)/);
  assert.match(backendSource, /requestedPayload\.investigatorUserIds = investigatorIds/);
  assert.match(backendSource, /requestedPayload\.investigatorEmails = investigatorEmails/);
  assert.match(backendSource, /incidentActorHasInvestigationConflict_\(existingRecord, user\)/);
  assert.match(backendSource, /Investigator tidak boleh mereview insiden yang diinvestigasinya sendiri/);
  assert.match(backendSource, /Investigator tidak boleh menutup insiden yang diinvestigasinya sendiri/);
  assert.match(backendSource, /requestedPayload\.reviewedByUserId = String\(user\.id/);
  assert.match(backendSource, /requestedPayload\.closedByUserId = String\(user\.id/);
  assert.match(backendSource, /reviewedByUserId: requestedPayload\.reviewedByUserId/);
  assert.match(backendSource, /reviewedRole: requestedPayload\.reviewedRole/);
  assert.match(backendSource, /closedByUserId: requestedPayload\.closedByUserId/);
  assert.match(backendSource, /closedRole: requestedPayload\.closedRole/);

  const start = backendSource.indexOf('function incidentActorHasInvestigationConflict_(');
  const end = backendSource.indexOf('function enforcePicaApprovalStageRules_(', start);
  assert.ok(start >= 0 && end > start);
  const context = { String, Array, Boolean };
  require('node:vm').createContext(context);
  require('node:vm').runInContext(backendSource.slice(start, end), context);
  const record = { investigatorUserIds: ['investigator-1'], investigatorEmails: ['investigator@cgg.co.id'] };
  assert.equal(context.incidentActorHasInvestigationConflict_(record, { id: 'investigator-1', email: 'other@cgg.co.id' }), true);
  assert.equal(context.incidentActorHasInvestigationConflict_(record, { id: 'reviewer-1', email: 'investigator@cgg.co.id' }), true);
  assert.equal(context.incidentActorHasInvestigationConflict_(record, { id: 'reviewer-1', email: 'reviewer@cgg.co.id' }), false);
});

test('local incident workflow blocks an investigator from reviewing or closing their own case', () => {
  const updateStart = storeSource.indexOf('async updateIncident(');
  const updateEnd = storeSource.indexOf('async updatePICAStatus(', updateStart);
  const block = storeSource.slice(updateStart, updateEnd);
  assert.match(block, /investigatorIds\.includes\(actorId\)/);
  assert.match(block, /isInvestigatorConflict/);
  assert.match(block, /reviewedByUserId/);
  assert.match(block, /closedByUserId/);
});


test('incident review requires an accountable corrective-action PIC, email, and target date', () => {
  assert.match(storeSource, /correctiveActionPICEmail/);
  assert.match(storeSource, /correctiveActionTargetDate/);
  assert.match(storeSource, /Review memerlukan PIC tindakan koreksi/);
  assert.match(backendSource, /Review memerlukan PIC tindakan koreksi/);
  assert.match(incidentUiSource, /Nama PIC \*/);
  assert.match(incidentUiSource, /Email akun PIC \*/);
  assert.match(incidentUiSource, /type=\"date\"/);
});

test('incident closure is blocked until corrective action is completed and HSE effectiveness verification is recorded', () => {
  assert.match(storeSource, /current\.correctiveActionStatus !== 'COMPLETED'/);
  assert.match(storeSource, /correctiveActionEvidence/);
  assert.match(storeSource, /correctiveActionEffectivenessNotes/);
  assert.match(storeSource, /correctiveActionVerifiedByUserId/);
  assert.match(backendSource, /existingRecord\.correctiveActionStatus \|\| ''\) !== 'COMPLETED'/);
  assert.match(backendSource, /correctiveActionVerifiedAt/);
  assert.match(backendSource, /efektivitas telah diverifikasi HSE/);
});

test('corrective-action PIC assignment is bound to an active same-tenant immutable account ID', () => {
  assert.match(backendSource, /const assignedActionUser = findUserByEmail_\(actionPICEmail\)/);
  assert.match(backendSource, /assignedActionUser\.status !== 'ACTIVE'/);
  assert.match(backendSource, /assignedActionUser\.companyCode/);
  assert.match(backendSource, /requestedPayload\.correctiveActionPICUserId = String\(assignedActionUser\.id/);
  assert.match(backendSource, /assignedActionUserId === String\(user\.id/);
  assert.match(storeSource, /assignedPICId \? assignedPICId === actorId/);
});

test('assigned corrective-action PIC can update progress and submit completion evidence only for their own action', () => {
  assert.match(storeSource, /isAssignedActionPIC/);
  assert.match(storeSource, /PIC hanya dapat mengubah status item menjadi IN_PROGRESS atau COMPLETED/);
  assert.match(backendSource, /isAssignedActionPIC/);
  assert.match(backendSource, /PIC hanya dapat mengubah status menjadi IN_PROGRESS atau COMPLETED/);
  assert.match(backendSource, /Bukti pelaksanaan wajib diisi sebelum tindakan ditandai selesai/);
  assert.match(incidentUiSource, /isAssignedPIC/);
  assert.match(incidentUiSource, /Dalam Proses/);
  assert.match(incidentUiSource, /Kirim Bukti/);
});

test('corrective-action verification produces a dedicated audit transition without requiring incident status change', () => {
  assert.match(backendSource, /String\(scopedPayload\.correctiveActionStatus \|\| ''\) !== String\(existingRecord\.correctiveActionStatus \|\| ''\)/);
  assert.match(backendSource, /correctiveActionVerifiedByUserId: scopedPayload\.correctiveActionVerifiedByUserId/);
  assert.match(backendSource, /correctiveActionVerifiedAt: scopedPayload\.correctiveActionVerifiedAt/);
  assert.match(backendSource, /JSON\.stringify\(scopedPayload\.correctiveActionItems \|\| \[\]\) !== JSON\.stringify\(existingRecord\.correctiveActionItems \|\| \[\]\)/);
  assert.match(backendSource, /String\(scopedPayload\.status \|\| ''\) !== String\(existingRecord\.status \|\| ''\) \|\|/);
});

test('only an independent verified HSE account can verify corrective-action effectiveness', () => {
  assert.match(storeSource, /Foreman Safety', 'SPV HSE'\]\.includes\(role\)/);
  assert.match(storeSource, /!isHseVerifier \|\| isInvestigatorConflict/);
  assert.match(backendSource, /if \(!isHseVerifier\) return error_\(403, 'Verifikasi efektivitas tindakan koreksi/);
  assert.match(backendSource, /incidentActorHasInvestigationConflict_\(existingRecord, user\)/);
  assert.match(incidentUiSource, /handleVerifyCorrectiveAction/);
  assert.match(incidentUiSource, /Verifikasi Efektivitas/);
});


test('incident corrective actions are independently assigned and reviewed per item', () => {
  assert.match(incidentUiSource, /Daftar tindakan koreksi \(PIC dan target per item\)/);
  assert.match(incidentUiSource, /actionDrafts\.map/);
  assert.match(incidentUiSource, /picEmail/);
  assert.match(backendSource, /const actionItems = Array\.isArray\(existingRecord\.correctiveActionItems\)/);
  assert.match(backendSource, /Setiap item tindakan wajib memiliki uraian, PIC, email, dan target tanggal yang valid/);
  assert.match(backendSource, /picUserId: picUserId/);
});

test('each corrective-action item is updated by its own PIC and independently verified by HSE', () => {
  assert.match(backendSource, /Satu pembaruan hanya boleh mengubah satu item tindakan koreksi/);
  assert.match(backendSource, /isAssignedPIC/);
  assert.match(backendSource, /Verifikasi item memerlukan status COMPLETED/);
  assert.match(backendSource, /changedItem\.verifiedByUserId = actorId/);
  assert.match(storeSource, /Perubahan item tindakan koreksi tidak valid/);
  assert.match(incidentUiSource, /handleUpdateCorrectiveAction\(item\.id/);
  assert.match(incidentUiSource, /handleVerifyCorrectiveAction\(item\.id\)/);
});

test('incident closure requires every corrective-action item to be completed and independently verified', () => {
  assert.match(backendSource, /const allItemsVerified = closureItems\.every/);
  assert.match(backendSource, /seluruh item tindakan koreksi harus selesai/);
  assert.match(storeSource, /const allVerified = actionItems\.every/);
});


test('completed or verified corrective-action items cannot be modified again by PIC or HSE', () => {
  assert.match(backendSource, /Item yang sudah selesai tidak dapat diubah kembali oleh PIC/);
  assert.match(backendSource, /Efektivitas item ini sudah diverifikasi dan tidak dapat diubah/);
  assert.match(storeSource, /oldItem\.status === 'COMPLETED'/);
  assert.match(storeSource, /oldItem\.verifiedAt/);
});


test('corrective-action target dates must be real calendar dates, not normalized impossible dates', () => {
  const start = backendSource.indexOf('function isValidISODateString_(');
  const end = backendSource.indexOf('\nfunction incidentActorHasInvestigationConflict_(', start);
  assert.ok(start >= 0 && end > start);
  const context = { String, Date, isNaN };
  require('node:vm').createContext(context);
  require('node:vm').runInContext(backendSource.slice(start, end), context);
  assert.equal(context.isValidISODateString_('2026-12-04'), true);
  assert.equal(context.isValidISODateString_('2026-02-31'), false);
  assert.equal(context.isValidISODateString_('2026-13-01'), false);
  assert.equal(context.isValidISODateString_('04-12-2026'), false);
  assert.match(storeSource, /toISOString\(\)\.slice\(0, 10\) !== String\(item\.targetDate/);
});


test('review requires one-to-one correspondence between corrective-action descriptions and item assignments', () => {
  assert.match(backendSource, /Daftar tindakan koreksi dan detail setiap item harus sama urutan dan jumlahnya/);
  assert.match(storeSource, /actionItems\.length > 100 \|\| actions\.length !== actionItems\.length/);
});


test('UI hides HSE verification from investigators and disables closure until all items are verified', () => {
  assert.match(incidentUiSource, /isInvestigatorOnSelectedIncident/);
  assert.match(incidentUiSource, /canVerifySelectedIncident = canVerifyCorrectiveAction && !isInvestigatorOnSelectedIncident/);
  assert.match(incidentUiSource, /selectedIncidentActionsVerified/);
  assert.match(incidentUiSource, /canCloseSelectedIncident = Boolean/);
  assert.match(incidentUiSource, /\{canCloseSelectedIncident && \(/);
  assert.match(incidentUiSource, /isValidCalendarDate\(String\(item\.targetDate/);
});


test('corrective-action photo evidence is tenant-validated and uploaded through the offline sync queue', () => {
  assert.match(incidentUiSource, /saveOfflineOperationalPhoto\(selectedFile\)/);
  assert.match(photoPickerSource, /accept = 'image\/jpeg,image\/png,image\/webp'/);
  assert.match(photoPickerSource, /capture="environment"/);
  assert.match(photoPickerSource, /type="file" accept=\{accept\}/);
  assert.match(photoPickerSource, /cameraInput/);
  assert.match(photoPickerSource, /galleryInput/);
  assert.match(syncSource, /localEvidencePhotoId/);
  assert.match(syncSource, /uploadOfflineOperationalPhoto\(localPhoto\)/);
  assert.match(syncSource, /localEvidencePhotoId: _localEvidencePhotoId/);
  assert.match(syncSource, /completedEvidencePhotoIds/);
  assert.match(syncSource, /filter\(action => Boolean\(action\.evidencePhotoFileId && action\.evidencePhotoUrl\)\)/);
  assert.match(backendSource, /HDOS_PHOTO_FOLDER_/);
  assert.match(backendSource, /Foto bukti tindakan tidak valid atau bukan milik folder perusahaan insiden/);
  assert.doesNotMatch(backendSource, /localEvidencePhotoId/);
  assert.match(storeSource, /String\(changedItem\.localEvidencePhotoId \|\| ''\) !== String\(oldItem\.localEvidencePhotoId \|\| ''\)/);
  assert.match(incidentUiSource, /disabled=\{Boolean\(item\.evidencePhotoUrl \|\| item\.localEvidencePhotoId\)\}/);
});


test('corrective-action item updates cannot replace, duplicate, add, or omit original item IDs', () => {
  assert.match(backendSource, /oldIdSet\.size !== oldIds\.length \|\| nextIdSet\.size !== nextIds\.length/);
  assert.match(backendSource, /Daftar ID tindakan koreksi tidak boleh ditambah, dihapus, digandakan, atau diganti setelah review/);
  assert.match(storeSource, /oldIdSet\.size !== oldIds\.length \|\| nextIdSet\.size !== nextIds\.length/);
  assert.match(storeSource, /oldIds\.some\(itemId => !itemId \|\| !nextIdSet\.has\(itemId\)\)/);
});


test('PIC cannot alter evidence after completion or after HSE verification; existing approval cannot survive changed evidence', () => {
  assert.match(backendSource, /Item yang sudah diverifikasi tidak dapat diubah kembali; bukti dan persetujuannya terkunci/);
  assert.match(backendSource, /String\(oldItem\.status \|\| ''\) === 'COMPLETED' \|\| String\(oldItem\.verifiedAt \|\| ''\)\.trim\(\)/);
  assert.match(storeSource, /Item yang sudah diverifikasi tidak dapat diubah kembali; bukti dan persetujuannya terkunci/);
  assert.match(storeSource, /oldItem\.status === 'COMPLETED' \|\| String\(oldItem\.verifiedAt \|\| ''\)\.trim\(\)/);
  assert.match(backendSource, /PIC tidak dapat mengubah verifikasi efektivitas/);
  assert.match(storeSource, /PIC tidak dapat mengubah verifikasi efektivitas/);
});


test('new incident creation server-stamps the per-item workflow and ignores client-supplied actor/approval metadata', () => {
  assert.match(backendSource, /scopedCreatePayload\.correctiveActionWorkflowVersion = 'PER_ITEM_V1'/);
  assert.match(backendSource, /'investigatorUserIds', 'investigatorEmails', 'investigatorUserId', 'investigatorEmail'/);
  assert.match(backendSource, /'reviewedBy', 'reviewedAt', 'reviewedByUserId', 'reviewedByEmail', 'reviewedRole'/);
  assert.match(backendSource, /'closedBy', 'closedAt', 'closedByUserId', 'closedByEmail', 'closedRole'/);
  assert.match(backendSource, /'correctiveActionItems', 'correctiveActionPIC', 'correctiveActionPICEmail'/);
  assert.match(backendSource, /PER_ITEM_V1' && actionItems\.length === 0/);
  assert.match(storeSource, /PER_ITEM_V1' && actionItems\.length === 0/);
});


test('reviewed legacy incidents retain PIC progress and HSE verification controls with Admin CGG identity reconciliation', () => {
  assert.match(incidentUiSource, /Kompatibilitas tindakan koreksi legacy/);
  assert.match(incidentUiSource, /handleUpdateLegacyCorrectiveAction/);
  assert.match(incidentUiSource, /handleVerifyLegacyCorrectiveAction/);
  assert.match(incidentUiSource, /canReconcileLegacyPIC/);
  assert.match(backendSource, /correctiveActionPICReconciledByUserId/);
  assert.match(backendSource, /Akun PIC legacy harus berasal dari perusahaan pemilik insiden/);
  assert.match(backendSource, /oldItems\.length === 0 && isAdmin && !String\(existingRecord\.correctiveActionPICUserId/);
  assert.match(storeSource, /Admin CGG harus mengisi nama dan email akun PIC legacy yang valid/);
  assert.match(backendSource, /Tindakan legacy yang sudah selesai atau diverifikasi tidak dapat diubah kembali oleh PIC/);
  assert.match(backendSource, /Tindakan legacy sudah diverifikasi dan tidak dapat diverifikasi ulang/);
  assert.match(storeSource, /Tindakan legacy yang sudah selesai atau diverifikasi tidak dapat diubah kembali oleh PIC/);
  assert.match(storeSource, /Tindakan legacy sudah diverifikasi dan tidak dapat diverifikasi ulang/);
});
