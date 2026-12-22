const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');
const picaUiSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'PICAModule.tsx'), 'utf8');
const syncUiSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'SyncModule.tsx'), 'utf8');
const picaStoreSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
const p2hUiSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'ContractorModule.tsx'), 'utf8');
const syncEngineSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
const syncTypesSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'types.ts'), 'utf8');
const syncDbSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'db.ts'), 'utf8');
const authStateSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'auth-state.ts'), 'utf8');
const apiSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'api.ts'), 'utf8');

test('SOP visibility follows the same-company boundary in the client filter', () => {
  const start = picaStoreSource.indexOf('function isLocalRecordVisible(');
  const end = picaStoreSource.indexOf('function getFormVisibilityRecord(', start);
  assert.ok(start >= 0 && end > start);
  const helper = picaStoreSource.slice(start, end);
  assert.match(helper, /const own = getUserCompanyCode\(user\)/);
  assert.match(helper, /return company === own \|\| subkon === own \|\| parent === own/);
  assert.doesNotMatch(helper, /category.*SOP.*return true/s);
  const setterStart = picaStoreSource.indexOf('setCentralRepositoryDocuments(documents: DocumentItem[]): void');
  const setterEnd = picaStoreSource.indexOf('async mergeCloudOperationalRecords(', setterStart);
  const setter = picaStoreSource.slice(setterStart, setterEnd);
  assert.match(setter, /documents\.filter\(document => Boolean\(user\) && isLocalRecordVisible\(/);
});

test('stale login responses cannot replace a newer active session or undo its logout', () => {
  assert.match(apiSource, /let sessionMutationGeneration = 0/);
  assert.match(apiSource, /function beginSessionMutation\(\): number/);
  assert.match(apiSource, /function commitSessionToken\(token: string, generation: number\): void/);
  for (const method of ['async login(', 'async loginWithGoogle(', 'async submitGoogleProfile(']) {
    const start = apiSource.indexOf(method);
    assert.ok(start >= 0, method + ' exists');
    const end = apiSource.indexOf('  },', start);
    const block = apiSource.slice(start, end);
    assert.match(block, /beginSessionMutation\(\)/);
    assert.match(block, /commitSessionToken\(/);
  }
  const logoutStart = apiSource.indexOf('async logout(');
  const logoutEnd = apiSource.indexOf('me(authToken?', logoutStart);
  const logoutBlock = apiSource.slice(logoutStart, logoutEnd);
  assert.match(logoutBlock, /ownsCurrentSession &&/);
  assert.match(logoutBlock, /sessionGeneration === sessionMutationGeneration/);
  assert.match(logoutBlock, /getToken\(\) === tokenToRevoke/);
});


test('installed PWA keeps the authenticated session after the app is closed and reopened', () => {
  assert.match(apiSource, /window\.localStorage\.getItem\(TOKEN_KEY\)/);
  assert.match(apiSource, /window\.localStorage\.setItem\(TOKEN_KEY, token\)/);
  assert.match(apiSource, /window\.sessionStorage\.removeItem\(TOKEN_KEY\)/);
  assert.match(apiSource, /const legacyToken = window\.sessionStorage\.getItem\(TOKEN_KEY\)/);
  assert.match(authStateSource, /localStorage\.setItem\('hdos_current_user'/);
  assert.match(authStateSource, /localStorage\.getItem\('hdos_current_user'\)/);
  assert.match(authStateSource, /localStorage\.removeItem\('hdos_current_user'\)/);
  // Logout remains an explicit user action; closing the app must not call it.
  assert.doesNotMatch(apiSource, /addEventListener\(['"]beforeunload['"][\s\S]*?logout/);
});


test('PWA login persists across restarts and active sessions renew for 30 days', () => {
  assert.match(apiSource, /window\.localStorage\.getItem\(TOKEN_KEY\)/);
  assert.match(apiSource, /window\.localStorage\.setItem\(TOKEN_KEY, token\)/);
  assert.match(apiSource, /const legacyToken = window\.sessionStorage\.getItem\(TOKEN_KEY\)/);
  assert.match(authStateSource, /localStorage\.setItem\('hdos_current_user'/);
  assert.match(authStateSource, /localStorage\.getItem\('hdos_current_user'\)/);
  assert.match(source, /SESSION_TTL:\s*2592000\s*\/\/ 30 hari/);
  assert.match(source, /session\.expiresAt = now \+ \(CONFIG\.SESSION_TTL \* 1000\)/);
  assert.match(source, /Math\.min\(CONFIG\.SESSION_TTL, 21600\)/);
  assert.match(source, /23 \* 24 \* 60 \* 60 \* 1000/);
});

test('legacy schema migration aborts before clearing source rows when a payload is malformed', () => {
  const start = source.indexOf('function migrateLegacyEntityRows_(');
  const end = source.indexOf('function ', start + 12);
  assert.ok(start >= 0 && end > start);
  const migration = source.slice(start, end);
  assert.match(migration, /rowIndex \+ 2/);
  assert.match(migration, /throw new Error[\s\S]*?payload legacy tidak valid[\s\S]*?Data sumber dipertahankan/);
  assert.doesNotMatch(migration, /catch \(error\) \{\s*payload = \{\};/);
  assert.ok(migration.indexOf('throw new Error') < migration.indexOf('sheet.clearContents()'));
});

test('IndexedDB getById surfaces transaction setup failures instead of reporting a missing record', () => {
  const start = syncDbSource.indexOf('async getById<');
  assert.ok(start >= 0);
  const getByIdBlock = syncDbSource.slice(start);
  assert.match(getByIdBlock, /getById exception for \$\{storeName\}\/\$\{id\}[\s\S]*?reject\(new Error\(/);
  assert.doesNotMatch(getByIdBlock, /resolve\(null\)/);
});
function extractFunction(name, nextName) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1);
  const end = source.indexOf(`function ${nextName}(`, start + 1);
  assert.notEqual(end, -1);
  return source.slice(start, end);
}
function loadScope() {
  const context = {
    isAdminCGG_: u => (u.roles || []).includes('Admin CGG'),
    isCompanyAdmin_: u => (u.roles || []).includes('Company Admin'),
    isReadOnlyController_: u => (u.roles || []).some(r => ['KTT','SPT','SPV','Project Manager','PJO','SPV HSE','Foreman Safety'].includes(r)),
    requiresRoleVerification_: u => (u.roles || []).some(r => ['KTT','Project Manager','Superintendent','Supervisor','Foreman','SPV HSE','Foreman Safety','PJO'].includes(r)),
    isRecordVisibleToUser_: () => true,
    findCompanyRegistry_: code => (code === 'SLS' || code === 'VIP') ? {status:'ACTIVE',role:'Contractor',parentCompanyCode:''} : null,
    httpError_: (status, message) => Object.assign(new Error(message), {status})
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('applyRecordScope_', 'findCompanyUser_'), context);
  return context.applyRecordScope_;
}
const applyRecordScope = loadScope();

test('KTT client permission matrix does not expose PICA create, update, or oversight read access', () => {
  const row = authStateSource.split('\n').find(line => line.trim().startsWith("KTT: ")) || '';
  assert.match(row, /'inspection\.read'/);
  assert.match(row, /'hazard\.read'/);
  assert.doesNotMatch(row, /'pica\.(?:read|create|update)'/);
  assert.match(source, /function canMonitorPicas_\(user\)[\s\S]*\['Foreman Safety', 'SPV HSE'\]/);
});

test('closing a Hazard-origin PICA closes only its linked Hazard in the same tenant', () => {
  assert.match(source, /linkedHazardUpdate = syncHazardClosedFromPica_\(item, linkedHazardRollback\)/);
  const helper = extractFunction('syncHazardClosedFromPica_', 'parseRowValues_');
  const rows = [
    { id: 'h1', code: 'HAZ-2026-AAA', companyCode: 'CGG', status: 'PICA_ISSUED' },
    { id: 'h2', code: 'HAZ-2026-AAA', companyCode: 'SLS', status: 'PICA_ISSUED' }
  ];
  const writes = [];
  const sheet = {
    getLastRow: () => rows.length + 1,
    getRange: (rowNumber) => ({
      getValues: () => [rows[rowNumber - 2]],
      setValues: values => { rows[rowNumber - 2] = values[0]; writes.push({ rowNumber, value: values[0] }); }
    })
  };
  const context = {
    ENTITY_SCHEMAS: { hazards: ['id', 'code', 'companyCode', 'status', 'updatedAt'] },
    getSheet_: name => { assert.equal(name, 'hazards'); return sheet; },
    parseRow_: (_sheet, rowNumber) => rows[rowNumber - 2],
    buildEntityRow_: (_entity, item) => item,
    SpreadsheetApp: { flush: () => {} },
    Date
  };
  vm.createContext(context);
  vm.runInContext(helper, context);
  const closed = context.syncHazardClosedFromPica_({
    source: 'HAZARD', sourceRefCode: 'HAZ-2026-AAA', companyCode: 'CGG', code: 'PICA-1'
  });
  assert.equal(closed.id, 'h1');
  assert.equal(rows[0].status, 'CLOSED');
  assert.equal(rows[1].status, 'PICA_ISSUED');
  assert.equal(writes.length, 1);
  assert.equal(context.syncHazardClosedFromPica_({
    source: 'INSPECTION', sourceRefCode: 'INS-1', companyCode: 'CGG'
  }), null);
  assert.throws(() => context.syncHazardClosedFromPica_({
    source: 'HAZARD', sourceRefCode: 'HAZ-MISSING', companyCode: 'CGG'
  }), /tidak ditemukan/);
  assert.throws(() => context.syncHazardClosedFromPica_({
    source: 'HAZARD', sourceRefCode: 'HAZ-2026-AAA'
  }), /lebih dari satu kemungkinan/);
  const legacyRows = [{ id: 'legacy-h1', code: 'HAZ-LEGACY-1', status: 'PICA_ISSUED' }];
  const legacySheet = {
    getLastRow: () => 2,
    getRange: rowNumber => ({
      getValues: () => [legacyRows[rowNumber - 2]],
      setValues: values => { legacyRows[rowNumber - 2] = values[0]; }
    })
  };
  context.getSheet_ = () => legacySheet;
  context.parseRow_ = (_sheet, rowNumber) => legacyRows[rowNumber - 2];
  const legacyClosed = context.syncHazardClosedFromPica_({
    source: 'HAZARD', sourceRefCode: 'HAZ-LEGACY-1', companyCode: 'CGG', code: 'PICA-LEGACY'
  });
  assert.equal(legacyClosed.id, 'legacy-h1');
  assert.equal(legacyRows[0].status, 'CLOSED');
});

test('PICA and linked Hazard closure roll back together when the Spreadsheet commit fails', () => {
  const updateFunction = extractFunction('updateRecord_', 'syncHazardClosedFromPica_');
  const helperFunction = extractFunction('syncHazardClosedFromPica_', 'parseRowValues_');
  const oldPica = {
    id: 'p1', code: 'PICA-1', source: 'HAZARD', sourceRefCode: 'HAZ-1',
    companyCode: 'CGG', status: 'WAITING_HSE',
    approvalStages: { foreman: true, spvHse: true }, updatedAt: '2026-11-15T00:00:00.000Z',
    createdAt: '2026-11-14T00:00:00.000Z'
  };
  const oldHazard = { id: 'h1', code: 'HAZ-1', companyCode: 'CGG', status: 'PICA_ISSUED' };
  let picaRow = oldPica;
  let hazardRow = oldHazard;
  let flushCalls = 0;
  const picaSheet = {
    getRange: () => ({
      getValues: () => [picaRow],
      setValues: values => { picaRow = values[0]; }
    })
  };
  const hazardSheet = {
    getLastRow: () => 2,
    getRange: () => ({
      getValues: () => [hazardRow],
      setValues: values => { hazardRow = values[0]; }
    })
  };
  const context = {
    ENTITY_SCHEMAS: { picas: ['id','code','status','payload'], hazards: ['id','code','companyCode','status','payload'] },
    getSheet_: entity => entity === 'picas' ? picaSheet : hazardSheet,
    findRecordRow_: () => 2,
    parseRow_: sheet => sheet === picaSheet ? oldPica : hazardRow,
    isExpectedRecordVersionCurrent_: () => true,
    isUpdatePayloadAlreadyApplied_: () => false,
    isExpectedPicaStateCurrent_: () => true,
    isObject_: value => value !== null && typeof value === 'object' && !Array.isArray(value),
    buildEntityRow_: (_entity, item) => item,
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    SpreadsheetApp: { flush: () => { flushCalls += 1; if (flushCalls === 1) throw new Error('simulated flush failure'); } },
    logAudit_: () => {},
    Date,
    String,
    Object,
    Error
  };
  vm.createContext(context);
  vm.runInContext(helperFunction + '\n' + updateFunction, context);
  assert.throws(() => context.updateRecord_(
    'picas', 'p1', { status: 'CLOSED' }, { email: 'hse@cgg.co.id' }, null, {}, '2026-11-15T00:00:00.000Z'
  ), /simulated flush failure/);
  assert.equal(picaRow.status, 'WAITING_HSE');
  assert.equal(hazardRow.status, 'PICA_ISSUED');
  assert.equal(flushCalls, 2);
});

test('local Hazard register mirrors the linked PICA final-closure state without queuing a second cloud mutation', () => {
  const start = picaStoreSource.indexOf('async updatePICAStatus(');
  const end = picaStoreSource.indexOf('\n  async addIncident(', start);
  const block = picaStoreSource.slice(start, end);
  assert.match(block, /updates\.status === 'CLOSED' && current\.source === 'HAZARD'/);
  assert.match(block, /hazard\.code === current\.sourceRefCode/);
  assert.match(block, /status: 'CLOSED'/);
  assert.match(block, /storeName: 'hazard' as const, item: closedHazard/);
  assert.match(block, /this\.hazards\[hazardIndex\] = closedHazard/);
  assert.match(block, /action: 'UPDATE', entity: 'pica'/);
  assert.doesNotMatch(block, /action: 'UPDATE', entity: 'hazard'/);
});

test('Hazard-origin PICA requires a selected active verified Foreman-up account in its department and tenant', () => {
  const helper = extractFunction('validateOperationalPicaAssignee_', 'enforcePicaClosureRules_');
  const users = {
    'pic@cgg.co.id': { id: 'u-cgg', displayName: 'PIC CGG', status: 'ACTIVE', companyCode: 'CGG', department: 'Operations', roleVerified: true, roles: ['Foreman'] },
    'pic@sls.co.id': { id: 'u-sls', displayName: 'PIC SLS', status: 'ACTIVE', companyCode: 'SLS', department: 'Operations', roleVerified: true, roles: ['Foreman'] },
    'inactive@cgg.co.id': { id: 'u-inactive', displayName: 'PIC nonaktif', status: 'INACTIVE', companyCode: 'CGG', department: 'Operations', roleVerified: true, roles: ['Foreman'] }
  };
  const context = { error_: (status, message) => ({ status, message }), findUserByEmail_: email => users[email] || null, String };
  vm.createContext(context);
  vm.runInContext(helper, context);
  assert.equal(context.validateOperationalPicaAssignee_({ picDepartment: 'Operations', picName: 'PIC CGG', assignedToEmail: 'PIC@CGG.CO.ID', companyCode: 'CGG' }), null);
  assert.equal(context.validateOperationalPicaAssignee_({ picDepartment: 'Operations', picName: 'PIC SLS', assignedToEmail: 'pic@sls.co.id', companyCode: 'CGG' }).status, 403);
  assert.equal(context.validateOperationalPicaAssignee_({ picDepartment: 'Operations', picName: 'PIC nonaktif', assignedToEmail: 'inactive@cgg.co.id', companyCode: 'CGG' }).status, 400);
  assert.equal(context.validateOperationalPicaAssignee_({ picDepartment: 'Operations', picName: 'Tanpa PIC', companyCode: 'CGG' }).status, 400);
  assert.equal(context.validateOperationalPicaAssignee_({ picDepartment: 'Plant', picName: 'PIC CGG', assignedToEmail: 'pic@cgg.co.id', companyCode: 'CGG' }).status, 403);
});

test('Hazard reporting requires and maps the assigned PICA owner before queueing', () => {
  const start = picaStoreSource.indexOf('async addHazard(');
  const end = picaStoreSource.indexOf('\n  async addIncident(', start);
  const block = picaStoreSource.slice(start, end);
  assert.match(block, /!String\(hazard\.picaDepartment \|\| ''\)\.trim\(\)/);
  assert.match(block, /!String\(hazard\.picaPicName \|\| ''\)\.trim\(\)/);
  assert.match(block, /assignedToEmail: String\(hazard\.picaPicEmail \|\| ''\)\.trim\(\)\.toLowerCase\(\)/);
  assert.match(block, /storeName: 'pica', item: picaCreated/);
});

test('Repository upload decodes and validates file bytes before Drive persistence', () => {
  const start = source.indexOf("if (path === '/api/repository' && method === 'POST')");
  const end = source.indexOf("const repositoryDeleteMatch", start);
  assert.ok(start >= 0 && end > start);
  const route = source.slice(start, end);
  assert.match(route, /Utilities\.base64Decode\(base64\)/);
  assert.match(route, /bytes\.length > 10 \* 1024 \* 1024/);
  assert.match(route, /getRepositoryFileMetadata_\(fileName, bytes\)/);
  assert.match(route, /createRepositoryDocument_\(input, bytes, fileMetadata,/);
});
test('GAS source parses as valid JavaScript', () => assert.doesNotThrow(() => new vm.Script(source)));
test('conflict resolution resumes dependent UPDATE and DELETE operations for the same record', () => {
  const resolutionStart = syncEngineSource.indexOf('async resolveConflict(');
  const resolutionEnd = syncEngineSource.indexOf('async retryFailedItems()', resolutionStart);
  assert.ok(resolutionStart >= 0 && resolutionEnd > resolutionStart);
  const resolutionBlock = syncEngineSource.slice(resolutionStart, resolutionEnd);
  assert.match(resolutionBlock, /\(queued\.action === 'UPDATE' \|\| queued\.action === 'DELETE'\)/);
  assert.match(resolutionBlock, /queued\.status === 'CONFLICT'/);
  assert.match(resolutionBlock, /status: 'PENDING' as const/);
});
test('same-record sync operations use CREATE then UPDATE then DELETE when timestamps tie', () => {
  assert.ok(syncEngineSource.includes("const actionOrder: Record<SyncQueueItem['action'], number> = {"));
  assert.ok(syncEngineSource.includes('CREATE: 0,\n      UPDATE: 1,\n      DELETE: 2,'));
  assert.ok(syncEngineSource.includes('if (timeOrder) return timeOrder;'));
  assert.ok(syncEngineSource.includes('if (actionDifference) return actionDifference;'));
});
test('manual sync conflict resolution preserves every tenant ownership field from server snapshot', () => {
  assert.ok(syncEngineSource.includes("for (const key of ['companyCode', 'contractorCode', 'parentCompanyCode', 'subcontractorCode', 'subkonCode', 'ownerCompanyCode'])"));
  assert.ok(syncEngineSource.includes('protectedPayload[key] = serverRecord[key]'));
});
test('non-Admin CGG cannot change operational record tenant ownership fields', () => {
  const context = {
    isAdminCGG_: user => (user.roles || []).includes('Admin CGG'),
    httpError_: (status, message) => Object.assign(new Error(message), {status})
  };
  vm.createContext(context);
  const start = source.indexOf('function assertTenantOwnershipUnchanged_(');
  const end = source.indexOf('function applyRecordScope_(', start + 1);
  assert.notEqual(start, -1); assert.notEqual(end, -1);
  vm.runInContext(source.slice(start, end), context);
  const old = {companyCode:'SLS',contractorCode:'SLS',parentCompanyCode:'',subcontractorCode:'BCJ'};
  assert.doesNotThrow(() => context.assertTenantOwnershipUnchanged_(old, {companyCode:'sls',subcontractorCode:'BCJ'}, {roles:['Company Admin']}));
  for (const field of ['companyCode','contractorCode','parentCompanyCode','subcontractorCode','subkonCode','ownerCompanyCode']) {
    assert.throws(() => context.assertTenantOwnershipUnchanged_(old, {[field]:'VIP'}, {roles:['Company Admin']}), error => error.status === 403);
  }
  assert.doesNotThrow(() => context.assertTenantOwnershipUnchanged_(old, {companyCode:'VIP'}, {roles:['Admin CGG']}));
});
test('PJO, SPV HSE, Foreman Safety cannot create operational records', () => {
  for (const role of ['PJO','SPV HSE','Foreman Safety']) assert.throws(
    () => applyRecordScope('hazards', {}, {roles:[role],roleVerified:true,companyCode:'SLS'}, true),
    e => e.status === 403
  );
});
test('unverified elevated roles can submit only inspections and hazards', () => {
  const user={roles:['Foreman'],roleVerified:false,companyCode:'SLS',parentCompanyCode:''};
  assert.equal(applyRecordScope('hazards',{},user,true).companyCode,'SLS');
  assert.equal(applyRecordScope('inspections',{},user,true).companyCode,'SLS');
  assert.throws(()=>applyRecordScope('incidents',{},user,true),e=>e.status===403);
});
test('Employee can submit inspections, hazards, and their linked automatic PICA records', () => {
  const user={roles:['Employee'],companyCode:'VIP',parentCompanyCode:''};
  assert.equal(applyRecordScope('hazards',{},user,true).companyCode,'VIP');
  assert.equal(applyRecordScope('inspections',{},user,true).companyCode,'VIP');
  assert.equal(applyRecordScope('picas',{picDepartment:'Plant',picName:'PIC'},user,true).companyCode,'VIP');
});
test('Admin CGG creates records under the CGG tenant while retaining global administrative access', () => {
  const record={id:'admin-created',contractorCode:'SLS',subcontractorCode:'BCJ'};
  const scoped=applyRecordScope('incidents',record,{roles:['Admin CGG']},true);
  assert.notEqual(scoped,record);
  assert.equal(scoped.companyCode,'CGG');
  assert.equal(scoped.parentCompanyCode,'');
  assert.equal(scoped.contractorCode,undefined);
  assert.equal(scoped.subcontractorCode,undefined);
  assert.equal(record.contractorCode,'SLS');
  const existing={id:'existing',companyCode:'VIP',parentCompanyCode:'SLS'};
  const updated=applyRecordScope('picas',existing,{roles:['Admin CGG']},false);
  assert.equal(updated.companyCode,'VIP');
  assert.equal(updated.parentCompanyCode,'SLS');
});

test('Admin CGG photo uploads use the CGG Drive tenant folder even when profile companyCode is blank', () => {
  assert.match(source, /const companyCode = isAdminCGG_\(user\) \? 'CGG' : String\(user\.companyCode \|\| ''\)\.trim\(\)\.toUpperCase\(\);/);
});

test('PICA assignee must be an active verified Foreman-up account in the same company and department', () => {
  const start=source.indexOf('function validateOperationalPicaAssignee_(');
  const end=source.indexOf('function enforcePicaClosureRules_(',start);
  assert.ok(start>=0 && end>start);
  const validator=source.slice(start,end);
  assert.match(validator,/picDepartment/);
  assert.match(validator,/picName/);
  assert.match(validator,/if \(!assignedEmail\)/);
  assert.match(validator,/assignedUser\.roleVerified !== true/);
  assert.match(validator,/assignedUser\.department/);
  assert.match(validator,/eligibleRoles/);
});

test('PICA assignee directory is tenant-scoped and only lists active verified Foreman-up users', () => {
  const start=source.indexOf("if (path === '/api/pica/assignees' && method === 'GET')");
  const end=source.indexOf('// HSE OPERATIONAL STATISTICS',start);
  assert.ok(start>=0 && end>start);
  const route=source.slice(start,end);
  assert.match(route,/account\.status/);
  assert.match(route,/account\.roleVerified === true/);
  assert.match(route,/account\.companyCode/);
  assert.match(route,/account\.department/);
  assert.match(route,/eligibleRoles/);
});
test('Company Admin retains company-scoped write policy when Employee is a secondary role', () => {
  const user={roles:['Employee','Company Admin'],companyCode:'SLS',parentCompanyCode:'',roleVerified:true};
  const scoped=applyRecordScope('incidents',{id:'company-admin-incident'},user,true);
  assert.equal(scoped.companyCode,'SLS');
  assert.equal(scoped.contractorCode,'SLS');
  assert.throws(()=>applyRecordScope('incidents',{id:'employee-only'}, {roles:['Employee'],companyCode:'SLS',parentCompanyCode:''}, true), e=>e.status===403);
});
test('all supervisory roles are accepted and new elevated accounts start unverified', () => {
  assert.ok(source.includes("const companyAdminRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman'"));
  assert.ok(source.includes("const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager'"));
  assert.ok(source.includes("const allowedRoles = ['Company Admin', 'Contractor', 'Subkon', 'KTT', 'SPT', 'SPV', 'Project Manager'"));
  assert.ok(source.includes('const roleVerified = false;'));
});
test('Google onboarding requires a requested level and persists it separately from the authorized Employee role', () => {
  const start = source.indexOf('function googleOnboard_(payload)');
  const end = source.indexOf('function listPublicCompanies_(', start);
  assert.ok(start >= 0 && end > start);
  const onboarding = source.slice(start, end);
  assert.match(onboarding, /const companyWidePosition = \['KTT', 'PM', 'PJO'\]/);
  assert.match(onboarding, /!requestedLevel \|\| \(!companyWidePosition && \(!department \|\| !position\)\)/);
  assert.match(onboarding, /department\.length > 80 \|\| position\.length > 100/);
  assert.match(onboarding, /companyWidePosition \? '' : position, companyWidePosition \? '' : department, companyWidePosition \? '' : section, false, requestedLevel/);
  assert.match(onboarding, /role: 'Employee', requestedLevel: requestedLevel/);
  assert.match(source, /requestedLevel/);
  const helperStart = source.indexOf('function isRequestedLevelAllowed_(');
  const helperEnd = source.indexOf('function googleOnboard_(', helperStart);
  const context = {};
  vm.createContext(context);
  vm.runInContext(source.slice(helperStart, helperEnd), context);
  assert.equal(context.isRequestedLevelAllowed_('KTT', 'CGG', 'CGG'), true);
  assert.equal(context.isRequestedLevelAllowed_('PM', 'SLS', 'Contractor'), false);
  assert.equal(context.isRequestedLevelAllowed_('PJO', 'SLS', 'Contractor'), true);
  assert.equal(context.isRequestedLevelAllowed_('PJO', 'SUB1', 'Subkon'), true);
  assert.equal(context.isRequestedLevelAllowed_('KTT', 'SUB1', 'Subkon'), false);
});
test('Google self-registration accepts any valid verified email domain', () => {
  const helperStart = source.indexOf('function isCggEmailAllowed_(email)');
  const helperEnd = source.indexOf('function appendUniqueUser_(', helperStart + 1);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const context = {};
  vm.createContext(context);
  vm.runInContext(source.slice(helperStart, helperEnd), context);
  assert.equal(context.isCggEmailAllowed_('worker@ptcgg.com'), true);
  assert.equal(context.isCggEmailAllowed_('staff@gmail.com'), true);
  assert.equal(context.isCggEmailAllowed_('person@yahoo.com'), true);
  assert.equal(context.isCggEmailAllowed_('worker@sls.co.id'), true);
  assert.equal(context.isCggEmailAllowed_('not-an-email'), false);
  assert.equal(context.isCggEmailAllowed_(''), false);
  assert.match(source, /email_verified/);
  assert.doesNotMatch(source, /CGG_EMAIL_DOMAINS|CGG_ALLOWED_EMAILS/);
});
test('Company Admin can assign an operational role in its own company but cannot verify it', () => {
  const rows = [
    ['id','email','password','displayName','role','status','passwordHash','passwordSalt','googleSub','companyCode','parentCompanyCode','position','department','section','roleVerified'],
    ['user-1','worker@sls.co.id','', 'Worker','Employee','ACTIVE','hash','salt','',
    'SLS','','Crew','','',false]
  ];
  const writes = [];
  const sheet = {
    getDataRange: () => ({ getValues: () => rows }),
    getRange: (...args) => ({
      setValue: value => writes.push({args,value}),
      setValues: value => writes.push({args,value})
    })
  };
  const lockEvents = [];
  const context = {
    isObject_: value => value && typeof value === 'object' && !Array.isArray(value),
    isAdminCGG_: actor => (actor.roles || []).includes('Admin CGG'),
    isCompanyAdmin_: actor => (actor.roles || []).includes('Company Admin'),
    canManageCompany_: () => true,
    findCompanyRegistry_: () => ({status:'ACTIVE',role:'Contractor',parentCompanyCode:''}),
    getSheet_: () => sheet,
    error_: (status,message) => ({success:false,status,message}),
    success_: data => ({success:true,data}),
    LockService: { getScriptLock: () => ({ waitLock: () => lockEvents.push('lock'), releaseLock: () => lockEvents.push('unlock') }) },
    SpreadsheetApp: { flush: () => lockEvents.push('flush') },
    revokeUserSessions_: userId => lockEvents.push('revoke:' + userId),
    logAudit_: () => lockEvents.push('audit')
  };
  vm.createContext(context);
  const roleHelperStart=source.indexOf('function isRoleAllowedForCompany_(');
  const coreStart=source.indexOf('function updateUserAccessCore_(');
  const wrapperStart=source.indexOf('function updateUserAccess_(',coreStart+1);
  const end=source.indexOf('function isOversightRole_(',wrapperStart+1);
  assert.notEqual(roleHelperStart,-1); assert.notEqual(coreStart,-1); assert.notEqual(wrapperStart,-1); assert.notEqual(end,-1);
  vm.runInContext(source.slice(roleHelperStart,end),context);
  const actor={id:'admin-sls',roles:['Company Admin'],companyCode:'SLS'};
  const result=context.updateUserAccess_('user-1',{role:'Foreman Safety',position:'Foreman',status:'ACTIVE'},actor);
  assert.equal(result.success,true);
  assert.equal(result.data.roleVerified,false);
  assert.ok(writes.some(write=>write.args[0]===2 && write.args[1]===5 && write.value==='Foreman Safety'));
  assert.deepEqual(lockEvents.slice(0,5),['lock','flush','unlock','revoke:user-1','audit']);
  const cannotVerify=context.updateUserAccess_('user-1',{roleVerified:true},actor);
  assert.equal(cannotVerify.status,403);
  const cannotMoveCompany=context.updateUserAccess_('user-1',{companyCode:'VIP'},actor);
  assert.equal(cannotMoveCompany.status,403);
});
test('role assignment is constrained by the target company category', () => {
  const start = source.indexOf('function isRoleAllowedForCompany_(');
  const end = source.indexOf('function updateUserAccessCore_(', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const context = {};
  vm.createContext(context);
  vm.runInContext(source.slice(start, end), context);
  const allowed = context.isRoleAllowedForCompany_;
  assert.equal(allowed('KTT', 'CGG', 'CGG'), true);
  assert.equal(allowed('Project Manager', 'CGG', 'CGG'), true);
  assert.equal(allowed('Company Admin', 'CGG', 'CGG'), true);
  assert.equal(allowed('PJO', 'SLS', 'Contractor'), true);
  assert.equal(allowed('PJO', 'SUB1', 'Subkon'), true);
  assert.equal(allowed('Superintendent', 'SLS', 'Contractor'), true);
  assert.equal(allowed('Crew', 'CGG', 'CGG'), false);
  assert.equal(allowed('KTT', 'SLS', 'Contractor'), false);
  assert.equal(allowed('Project Manager', 'SUB1', 'Subkon'), false);
  assert.equal(allowed('Company Admin', 'SLS', 'Contractor'), false);
  assert.equal(allowed('Admin CGG', 'CGG', 'CGG'), false);
  assert.equal(allowed('Contractor', 'SUB1', 'Subkon'), false);
});

test('only Admin CGG and Company Admin can publish shared forms', () => {
  const context = {
    isAdminCGG_: user => (user.roles || []).includes('Admin CGG'),
    isCompanyAdmin_: user => (user.roles || []).includes('Company Admin')
  };
  vm.createContext(context);
  const start=source.indexOf('function canPublishForms_(');
  const end=source.indexOf('function isReadOnlyController_(',start+1);
  assert.notEqual(start,-1); assert.notEqual(end,-1);
  vm.runInContext(source.slice(start,end),context);
  assert.equal(context.canPublishForms_({roles:['Admin CGG']}),true);
  assert.equal(context.canPublishForms_({roles:['Company Admin']}),true);
  for (const role of ['PJO','SPV HSE','Foreman Safety','Foreman','Supervisor','Employee']) {
    assert.equal(context.canPublishForms_({roles:[role],roleVerified:true}),false);
  }
});
test('Spreadsheet ID is configured via Script Properties, not hardcoded', () => {
  assert.ok(source.includes("getProperty('HDOS_SPREADSHEET_ID')"));
  assert.doesNotMatch(source,/14DIOz1lMeck-pYAJxAq3TQvlrKbWS9esP7W06xri1PI/);
});


test('KTT, SPT, and SPV share read-only oversight of SLS, VIP, and active subcontracts', () => {
  const context = {
    isAdminCGG_: () => false,
    isCompanyScopedRole_: () => true,
    isOversightRole_: user => (user.roles || []).some(role => ['KTT','SPT','SPV','Project Manager','PJO','SPV HSE','Foreman Safety'].includes(role)),
    findCompanyRegistry_: code => code === 'CGG' ? null : ({status:'ACTIVE',role:'Contractor',parentCompanyCode:''}),
    getSheet_: () => ({ getDataRange: () => ({ getValues: () => [
      ['companyCode','companyName','role','parentCompanyCode','emailDomains','autoProvision','status'],
      ['SLS','PT SLS','Contractor','','','FALSE','ACTIVE'],
      ['VIP','PT VIP','Contractor','','','FALSE','ACTIVE'],
      ['BCJ','PT BCJ','Subkon','SLS','','FALSE','ACTIVE'],
      ['CHN','PT CHN','Subkon','VIP','','FALSE','ACTIVE'],
      ['NUS','PT Nusantara','Contractor','','','FALSE','ACTIVE'],
      ['DTA','PT Duta','Subkon','NUS','','FALSE','ACTIVE'],
      ['OTHER','Other Subkon','Subkon','OTHERCO','','FALSE','ACTIVE']
    ]}) })
  };
  vm.createContext(context);
  const start=source.indexOf('function getOversightCompanyCodes_(');
  const end=source.indexOf('function requiresRoleVerification_(',start+1);
  assert.notEqual(start,-1); assert.notEqual(end,-1);
  vm.runInContext(source.slice(start,end),context);
  for (const role of ['KTT','SPT','SPV','Project Manager','PJO','SPV HSE','Foreman Safety']) {
    const user={roles:[role],companyCode:'CGG',roleVerified:true};
    assert.equal(context.isRecordVisibleToUser_({companyCode:'SLS'},user),true);
    assert.equal(context.isRecordVisibleToUser_({companyCode:'VIP'},user),true);
    assert.equal(context.isRecordVisibleToUser_({companyCode:'BCJ',parentCompanyCode:'SLS'},user),true);
    assert.equal(context.isRecordVisibleToUser_({companyCode:'CHN',parentCompanyCode:'VIP'},user),true);
    assert.equal(context.isRecordVisibleToUser_({companyCode:'OTHER'},user),false);
    assert.equal(context.isRecordVisibleToUser_({companyCode:'NUS'},user),true);
    assert.equal(context.isRecordVisibleToUser_({companyCode:'DTA',parentCompanyCode:'NUS'},user),true);
  }
});
test('unverified KTT, SPT, and SPV cannot view cross-company records', () => {
  const context = {
    isAdminCGG_: () => false,
    isCompanyScopedRole_: () => true,
    isOversightRole_: user => (user.roles || []).some(role => ['KTT','SPT','SPV'].includes(role)),
    findCompanyRegistry_: () => null,
    getSheet_: () => ({ getDataRange: () => ({ getValues: () => [
      ['companyCode','companyName','role','parentCompanyCode','emailDomains','autoProvision','status'],
      ['SLS','PT SLS','Contractor','','','FALSE','ACTIVE'],
      ['VIP','PT VIP','Contractor','','','FALSE','ACTIVE']
    ]}) })
  };
  vm.createContext(context);
  const start=source.indexOf('function getOversightCompanyCodes_(');
  const end=source.indexOf('function requiresRoleVerification_(',start+1);
  vm.runInContext(source.slice(start,end),context);
  assert.equal(context.isRecordVisibleToUser_({companyCode:'SLS'},{roles:['KTT'],companyCode:'CGG',roleVerified:false}),false);
});
test('verified CGG oversight can read redacted company master dynamically', () => {
  assert.ok(source.includes("const isVerifiedCggOversight = user.roleVerified === true"));
  assert.ok(source.includes("!isAdminCGG_(user) && !isCompanyAdmin_(user) && !isVerifiedCggOversight && !isCompanyPassportViewer"));
  assert.ok(source.includes("emailDomains: '',"));
  assert.ok(source.includes("autoProvision: false,"));
  assert.ok(source.includes("return success_(visibleCompanies.map(function(company)"));
  assert.ok(source.includes("const isCggOversight = isOversightRole_(user) && user.roleVerified === true && ownCompany === 'CGG'"));
  assert.ok(source.includes("String(user.companyCode || '').trim().toUpperCase() === 'CGG'"));
  assert.ok(source.includes("const isCompanyPassportViewer = roles.some(function(role)"));
  assert.ok(source.includes("company.role === 'Subkon' && parent === ownCode"));
});
test('verified oversight reader scope is separate from operational write-controller roles', () => {
  assert.ok(source.includes("return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });"));
  assert.ok(source.includes("return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });"));
  assert.ok(source.includes("roles.indexOf('Project Manager') >= 0"));
});


test('Company Admin cannot overwrite a published form outside its tenant or change form ownership', () => {
  assert.ok(source.includes("if (!isAdminCGG_(user) && !isRecordVisibleToUser_(existing, user)) return error_(403, 'Anda tidak memiliki akses untuk memperbarui formulir perusahaan lain.')"));
  assert.ok(source.includes("safeForm.companyCode = String(existing.companyCode || user.companyCode || '').trim().toUpperCase();"));
  assert.ok(source.includes("safeForm.parentCompanyCode = String(existing.parentCompanyCode || user.parentCompanyCode || '').trim().toUpperCase();"));
});

test('Repository upload derives parent company from master registry and is idempotent before Drive upload', () => {
  const routeStart = source.indexOf("if (path === '/api/repository' && method === 'POST')");
  const routeEnd = source.indexOf('const repositoryDeleteMatch', routeStart);
  const route = source.slice(routeStart, routeEnd);
  const helperStart = source.indexOf('function createRepositoryDocument_(');
  const helperEnd = source.indexOf('function canPreviewRepositoryDocument_(', helperStart);
  const helper = source.slice(helperStart, helperEnd);
  assert.match(route, /const parentCompanyCode = registeredCompany && registeredCompany\.role === 'Subkon'/);
  assert.ok(route.includes('createRepositoryDocument_(input, bytes, fileMetadata, companyCode, parentCompanyCode, user)'));
  assert.ok(helper.includes('getExistingRecordForCreate_(sheet, id, user)'));
  assert.ok(helper.indexOf('getExistingRecordForCreate_') < helper.indexOf('folder.createFile(blob)'));
});


test('New published forms derive tenant parent from active company registry, not request payload', () => {
  assert.ok(source.includes("const registeredCompany = companyCode === 'CGG' ? null : findCompanyRegistry_(companyCode);"));
  assert.ok(source.includes("const parentCompanyCode = registeredCompany && registeredCompany.role === 'Subkon' ? String(registeredCompany.parentCompanyCode || '').trim().toUpperCase() : '';"));
  assert.ok(source.includes("parentCompanyCode: parentCompanyCode,"));
  assert.ok(!source.includes("parentCompanyCode: String(input.parentCompanyCode || user.parentCompanyCode || '')"));
});


test('Company Admin cannot change PICA approval stages or close PICA outside HSE validation', () => {
  assert.ok(source.includes("if (entity === 'picas' && isCompanyAdmin_(user) && !isAdminCGG_(user))"));
  assert.ok(source.includes("return error_(403, 'Admin Perusahaan tidak dapat mengubah tahapan persetujuan PICA.')"));
  assert.ok(source.includes("if (requestedStatusForCompanyAdmin === 'CLOSED')"));
  assert.ok(source.includes('Admin Perusahaan tidak dapat menutup PICA. Penutupan akhir hanya dapat dilakukan SPV HSE yang telah diverifikasi.'));
});
test('Operational tenant ownership remains immutable during PATCH for non-CGG admins', () => {
  assert.ok(source.includes("['companyCode', 'contractorCode', 'parentCompanyCode', 'subcontractorCode', 'subkonCode'].forEach(function(key)"));
});


test('Oversight scope follows all active Contractor roots and excludes inactive roots', () => {
  const context = {
    getSheet_: () => ({ getDataRange: () => ({ getValues: () => [
      ['companyCode','companyName','role','parentCompanyCode','emailDomains','autoProvision','status'],
      ['SLS','PT SLS','Contractor','','','FALSE','INACTIVE'],
      ['VIP','PT VIP','Contractor','','','FALSE','ACTIVE'],
      ['BCJ','PT BCJ','Subkon','SLS','','FALSE','ACTIVE'],
      ['CHN','PT CHN','Subkon','VIP','','FALSE','ACTIVE'],
      ['NUS','PT Nusantara','Contractor','','','FALSE','ACTIVE'],
      ['DTA','PT Duta','Subkon','NUS','','FALSE','ACTIVE']
    ]}) })
  };
  vm.createContext(context);
  const start=source.indexOf('function getOversightCompanyCodes_(');
  const end=source.indexOf('function isRecordVisibleToUser_(',start+1);
  vm.runInContext(source.slice(start,end),context);
  const allowed=context.getOversightCompanyCodes_();
  assert.equal(Boolean(allowed.SLS),false);
  assert.equal(Boolean(allowed.BCJ),false);
  assert.equal(Boolean(allowed.VIP),true);
  assert.equal(Boolean(allowed.CHN),true);
  assert.equal(Boolean(allowed.NUS),true);
  assert.equal(Boolean(allowed.DTA),true);
});

test('Inactive company accounts cannot read or create operational records', () => {
  const context = {
    isAdminCGG_: () => false,
    isCompanyAdmin_: () => false,
    isReadOnlyController_: () => false,
    requiresRoleVerification_: () => false,
    isCompanyScopedRole_: () => true,
    isOversightRole_: () => false,
    findCompanyRegistry_: () => ({status:'INACTIVE',role:'Contractor',parentCompanyCode:''}),
    httpError_: (status,message) => Object.assign(new Error(message),{status}),
    getSheet_: () => ({getDataRange:()=>({getValues:()=>[['companyCode','companyName','role','parentCompanyCode','emailDomains','autoProvision','status'],['SLS','PT SLS','Contractor','','','FALSE','INACTIVE']]})})
  };
  vm.createContext(context);
  const start=source.indexOf('function applyRecordScope_(');
  const end=source.indexOf('function findCompanyUser_(',start+1);
  vm.runInContext(source.slice(start,end),context);
  assert.throws(()=>context.applyRecordScope_('hazards',{}, {roles:['Employee'],companyCode:'SLS'}, true),e=>e.status===403);
});


test('CGG tenant code is reserved and cannot be registered as a contractor or subcontractor', () => {
  const start=source.indexOf('function upsertCompanyRegistryCore_(');
  const end=source.indexOf('function upsertCompanyRegistry_(',start+1);
  const fn=source.slice(start,end);
  const wrapperEnd=source.indexOf('function findCompanyRegistry_(',end+1);
  const wrapper=source.slice(end,wrapperEnd);
  assert.ok(fn.includes("if (code === 'CGG') return error_(400,"));
  assert.ok(wrapper.includes('LockService.getScriptLock()'));
  assert.ok(wrapper.indexOf('revokeCompanySessions_(code)') < wrapper.indexOf('lock.releaseLock()'));
  assert.ok(wrapper.indexOf('lock.releaseLock()') < wrapper.indexOf('logAudit_('));
});

test('Company Admin management scope requires active company registrations', () => {
  const context = {
    isAdminCGG_: () => false,
    isCompanyAdmin_: () => true,
    findCompanyRegistry_: code => code === 'SLS'
      ? {status:'INACTIVE',role:'Contractor',parentCompanyCode:''}
      : {status:'ACTIVE',role:'Subkon',parentCompanyCode:'SLS'}
  };
  vm.createContext(context);
  const start=source.indexOf('function canManageCompany_(');
  const end=source.indexOf('function listPublicUsers_(',start+1);
  vm.runInContext(source.slice(start,end),context);
  const actor={roles:['Company Admin'],companyCode:'SLS'};
  assert.equal(context.canManageCompany_(actor,'SLS'),false);
  assert.equal(context.canManageCompany_(actor,'BCJ'),false);
});

test('tenant activation is enforced for login sessions, including subcontractor parent status', () => {
  const context = {
    isAdminCGG_: user => (user.roles || []).includes('Admin CGG'),
    findCompanyRegistry_: code => ({
      SLS: {status:'ACTIVE',role:'Contractor',parentCompanyCode:''},
      VIP: {status:'INACTIVE',role:'Contractor',parentCompanyCode:''},
      BCJ: {status:'ACTIVE',role:'Subkon',parentCompanyCode:'SLS'},
      CHN: {status:'ACTIVE',role:'Subkon',parentCompanyCode:'VIP'}
    })[code] || null
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('isUserCompanyActive_', 'createSessionResponse_'), context);
  assert.equal(context.isUserCompanyActive_({roles:['Employee'],companyCode:'CGG'}), true);
  assert.equal(context.isUserCompanyActive_({roles:['Employee'],companyCode:'SLS'}), true);
  assert.equal(context.isUserCompanyActive_({roles:['Employee'],companyCode:'VIP'}), false);
  assert.equal(context.isUserCompanyActive_({roles:['Employee'],companyCode:'BCJ',parentCompanyCode:'SLS'}), true);
  assert.equal(context.isUserCompanyActive_({roles:['Employee'],companyCode:'CHN',parentCompanyCode:'VIP'}), false);
  assert.equal(context.isUserCompanyActive_({roles:['Employee'],companyCode:'BCJ',parentCompanyCode:'OTHER'}), false);
  assert.equal(context.isUserCompanyActive_({roles:['Admin CGG'],companyCode:''}), true);
});

test('company master changes revoke sessions for the company and its subcontractors only', () => {
  const properties = {
    'session:contractor': JSON.stringify({id:'u1',companyCode:'SLS'}),
    'session:subkon': JSON.stringify({id:'u2',companyCode:'BCJ',parentCompanyCode:'SLS'}),
    'session:other': JSON.stringify({id:'u3',companyCode:'VIP',parentCompanyCode:'VIP'}),
    'session:unrelated': JSON.stringify({id:'u4',companyCode:'CGG'}),
    'app:setting': 'keep'
  };
  const removed = [];
  const context = {
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => Object.assign({}, properties),
      deleteProperty: key => { removed.push(key); delete properties[key]; }
    }) },
    CacheService: { getScriptCache: () => ({ remove: key => removed.push('cache:' + key) }) }
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('revokeCompanySessions_', 'upsertCompanyRegistryCore_'), context);
  assert.equal(context.revokeCompanySessions_('sls'), 2);
  assert.equal(properties['session:contractor'], undefined);
  assert.equal(properties['session:subkon'], undefined);
  assert.ok(properties['session:other']);
  assert.ok(properties['session:unrelated']);
  assert.equal(properties['app:setting'], 'keep');
  assert.ok(removed.includes('cache:session:contractor'));
  assert.ok(removed.includes('cache:session:subkon'));
});

test('user access changes revoke every persistent session belonging to that user ID', () => {
  const properties = {
    'session:token-a': JSON.stringify({id:'u1',email:'one@example.com'}),
    'session:token-b': JSON.stringify({id:'u1',email:'one@example.com'}),
    'session:other-user': JSON.stringify({id:'u2',email:'two@example.com'}),
    'unrelated-setting': 'keep'
  };
  const removed = [];
  const context = {
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => Object.assign({}, properties),
      deleteProperty: key => { removed.push(key); delete properties[key]; }
    }) },
    CacheService: { getScriptCache: () => ({ remove: key => removed.push('cache:' + key) }) }
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('revokeUserSessions_', 'updateUserAccessCore_'), context);
  assert.equal(context.revokeUserSessions_('u1'), 2);
  assert.equal(properties['session:token-a'], undefined);
  assert.equal(properties['session:token-b'], undefined);
  assert.ok(properties['session:other-user']);
  assert.equal(properties['unrelated-setting'], 'keep');
  assert.ok(removed.includes('cache:session:token-a'));
  assert.ok(removed.includes('cache:session:token-b'));
});

test('expired sessions are deleted and rejected before account lookup', () => {
  let propertyDeleted = false;
  let cacheDeleted = false;
  let userLookupCalled = false;
  const context = {
    Date: { now: () => 200000 },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => key === 'session:expired' ? JSON.stringify({id:'u1',email:'worker@example.com',expiresAt:199999}) : null,
      deleteProperty: key => { if (key === 'session:expired') propertyDeleted = true; }
    }) },
    CacheService: { getScriptCache: () => ({
      get: () => null,
      remove: key => { if (key === 'session:expired') cacheDeleted = true; }
    }) },
    findUserByEmail_: () => { userLookupCalled = true; return null; },
    httpError_: (status,message) => Object.assign(new Error(message),{status})
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('requireAuth_', 'publicUser_'), context);
  assert.throws(() => context.requireAuth_('expired'), error => error.status === 401);
  assert.equal(propertyDeleted, true);
  assert.equal(cacheDeleted, true);
  assert.equal(userLookupCalled, false);
});

test('a session token cannot authenticate a different account reusing the same email', () => {
  let propertyDeleted = false;
  let cacheDeleted = false;
  const context = {
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => key === 'session:token-reused' ? JSON.stringify({id:'old-user',email:'shared@example.com',expiresAt:Date.now()+60000}) : null,
      deleteProperty: key => { if (key === 'session:token-reused') propertyDeleted = true; }
    }) },
    CacheService: { getScriptCache: () => ({
      get: () => null,
      remove: key => { if (key === 'session:token-reused') cacheDeleted = true; }
    }) },
    findUserByEmail_: () => ({id:'new-user',email:'shared@example.com',displayName:'New Account',roles:['Employee'],status:'ACTIVE',companyCode:'CGG'}),
    isUserCompanyActive_: () => true,
    httpError_: (status,message) => Object.assign(new Error(message),{status})
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('requireAuth_', 'publicUser_'), context);
  assert.throws(() => context.requireAuth_('token-reused'), error => error.status === 401);
  assert.equal(propertyDeleted, true);
  assert.equal(cacheDeleted, true);
});

test('an inactive tenant invalidates an otherwise active user session', () => {
  let deleted = false;
  const context = {
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => key === 'session:token-1' ? JSON.stringify({id:'u1',email:'worker@sls.co.id',expiresAt:Date.now()+60000}) : null,
      deleteProperty: key => { if (key === 'session:token-1') deleted = true; }
    }) },
    CacheService: { getScriptCache: () => ({ get: () => null, remove: () => {} }) },
    findUserByEmail_: () => ({id:'u1',email:'worker@sls.co.id',displayName:'Worker',roles:['Employee'],status:'ACTIVE',companyCode:'SLS'}),
    isUserCompanyActive_: () => false,
    httpError_: (status,message) => Object.assign(new Error(message),{status})
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('requireAuth_', 'publicUser_'), context);
  assert.throws(() => context.requireAuth_('token-1'), error => error.status === 401);
  assert.equal(deleted, true);
});

test('PICA can be submitted by its assigned PIC and closed after Foreman and SPV HSE approvals', () => {
  const context = {
    isAdminCGG_: user => Boolean(user && user.roles && user.roles.includes('Admin CGG')),
    isDepartmentHSE_: user => Boolean(user && user.roleVerified === true && (user.roles || []).some(role => ['Foreman Safety', 'SPV HSE'].includes(role))),
    isDepartmentForemanOrAbove_: (record, user) => Boolean(user && user.roleVerified === true && String(record.picDepartment || '').toLowerCase() === String(user.department || '').toLowerCase() && (user.roles || []).some(role => ['Foreman', 'Supervisor', 'Superintendent', 'SPV', 'SPT', 'KTT', 'Project Manager'].includes(role))),
    error_: (status, message) => ({status, message}),
    Utilities: { formatDate: () => '2026-11-01' },
    Session: { getScriptTimeZone: () => 'Asia/Jakarta' },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'tenant-folder' }) },
    DriveApp: { getFileById: () => ({
      getUrl: () => 'https://drive.example/evidence.jpg',
      getMimeType: () => 'image/jpeg',
      getParents: () => { let parentRead = false; return { hasNext: () => !parentRead, next: () => { parentRead = true; return { getId: () => 'tenant-folder' }; } }; }
    }) }
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('enforcePicaClosureRules_', 'createSessionResponse_'), context);

  const open = {status:'PROGRESS',assignedToEmail:'pic@example.com',companyCode:'CGG',completionDate:''};
  const submit = {status:'WAITING_HSE',correctiveAction:'Guardrail repaired',evidencePhotoUrl:'https://drive.example/evidence.jpg',evidencePhotoFileId:'photo-1'};
  assert.equal(context.enforcePicaClosureRules_(open,submit,{roles:['Employee'],email:'pic@example.com',roleVerified:false}),null);
  assert.ok(submit.submittedAt);
  assert.ok(submit.closeRequestedAt);

  const noPhoto = {status:'WAITING_HSE',correctiveAction:'Done',evidencePhotoUrl:'https://drive.example/evidence.jpg'};
  assert.equal(context.enforcePicaClosureRules_(open,noPhoto,{roles:['Employee'],email:'pic@example.com'}).status,400);
  assert.equal(context.enforcePicaClosureRules_(open,{status:'WAITING_HSE',correctiveAction:'Done',evidencePhotoUrl:'x',evidencePhotoFileId:'photo-1'},{roles:['Employee'],email:'other@example.com'}).status,403);

  const waiting = {status:'WAITING_HSE',assignedToEmail:'pic@example.com',companyCode:'CGG',completionDate:'',approvalStages:{foreman:true,spvHse:true}};
  const close = {status:'CLOSED'};
  assert.equal(context.enforcePicaClosureRules_(waiting,close,{roles:['Employee','Foreman Safety'],displayName:'HSE Foreman',roleVerified:true}),null);
  const spvClose = {status:'CLOSED'};
  assert.equal(context.enforcePicaClosureRules_(waiting,spvClose,{roles:['SPV HSE'],displayName:'SPV HSE',roleVerified:true}),null);
  assert.equal(spvClose.hseValidatedBy,'SPV HSE');
  assert.equal(spvClose.hseValidatedRole,'SPV HSE');
  assert.match(spvClose.completionDate,/^\d{4}-\d{2}-\d{2}$/);
  assert.equal(context.enforcePicaClosureRules_(waiting,{status:'CLOSED'},{roles:['KTT'],roleVerified:true}).status,403);
  assert.equal(context.enforcePicaClosureRules_(waiting,{status:'CLOSED'},{roles:['Employee','Foreman Safety'],roleVerified:false}).status,403);

  const returned = {status:'PROGRESS',rejectionReason:'Foto belum jelas'};
  assert.equal(context.enforcePicaClosureRules_({...waiting,approvalStages:{foreman:false,spvHse:false}},returned,{roles:['SPV HSE'],roleVerified:true}),null);
  assert.equal(context.enforcePicaClosureRules_({status:'CLOSED'},{status:'OPEN'},{roles:['Foreman Safety'],roleVerified:true}).status,403);
});
test('PICA approval changes are included in the existing audit record', () => {
  assert.ok(source.includes('approvalStageChanges: stageChanges'));
  assert.ok(source.includes('statusFrom: oldStatus'));
  assert.match(source, /details:\s*details\s*\|\|\s*\{\}/);
  assert.match(source, /updateRecord_\(entity,\s*id,\s*scopedPayload,\s*user,\s*auditDetails,\s*expectedPicaState,\s*expectedRecordUpdatedAt\)/);
});

test('central company master returns Contractor Passport profile fields', () => {
  const context = {
    getSheet_: () => ({
      getDataRange: () => ({
        getValues: () => [
          ['companyCode','companyName','role','parentCompanyCode','emailDomains','autoProvision','status','passportStatus','picName','picContact','safetyPassportExpiry'],
          ['SLS','Sentosa Laju Sejahtera','Contractor','','sls.co.id','FALSE','ACTIVE','WARNING','Budi Safety','08123456789','2027-06-30'],
          ['SUB1','Subkon Mitra','Subkon','SLS','','FALSE','ACTIVE','ACTIVE','Sari HSE','08111111111','2027-03-31']
        ]
      })
    }),
    success_: data => ({success:true,data})
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('listCompanyRegistry_', 'revokeCompanySessions_'), context);
  const result = context.listCompanyRegistry_();
  assert.equal(result.data.length, 2);
  assert.equal(result.data[0].passportStatus, 'WARNING');
  assert.equal(result.data[0].picName, 'Budi Safety');
  assert.equal(result.data[0].picContact, '08123456789');
  assert.equal(result.data[0].safetyPassportExpiry, '2027-06-30');
  assert.equal(result.data[1].parentCompanyCode, 'SLS');
});

test('Repository API strips internal Drive identifiers and file bytes from metadata', () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(extractFunction('publicRepositoryDocument_', 'canPreviewRepositoryDocument_'), context);
  const safe = context.publicRepositoryDocument_({id:'doc-1',title:'SOP',driveFileId:'drive-secret',fileBase64:'private-bytes',companyCode:'SLS'});
  assert.equal(safe.id,'doc-1');
  assert.equal(safe.title,'SOP');
  assert.equal(Object.prototype.hasOwnProperty.call(safe,'driveFileId'),false);
  assert.equal(Object.prototype.hasOwnProperty.call(safe,'fileBase64'),false);
});

test('Repository preview is tenant-scoped while original download is CGG-only', () => {
  const context = {
    isAdminCGG_: user => (user.roles || []).includes('Admin CGG'),
    isRecordVisibleToUser_: (doc,user) => Boolean(doc && doc.companyCode === user.companyCode)
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('canPreviewRepositoryDocument_', 'canDownloadRepositoryDocument_'), context);
  vm.runInContext(extractFunction('canDownloadRepositoryDocument_', 'handleRoute_'), context);
  const slsDoc={id:'sls-doc',companyCode:'SLS'};
  const sls={roles:['Employee'],companyCode:'SLS'};
  const cgg={roles:['Employee'],companyCode:'CGG'};
  const admin={roles:['Admin CGG'],companyCode:'CGG'};
  assert.equal(context.canPreviewRepositoryDocument_(slsDoc,sls),true);
  assert.equal(context.canPreviewRepositoryDocument_(slsDoc,cgg),false);
  assert.equal(context.canDownloadRepositoryDocument_(slsDoc,sls),false);
  assert.equal(context.canDownloadRepositoryDocument_({id:'cgg-doc',companyCode:'CGG'},cgg),true);
  assert.equal(context.canDownloadRepositoryDocument_(slsDoc,admin),true);
});

test('idempotent create returns existing records only within the caller tenant', () => {
  const context = {
    findRecordRow_: () => 2,
    parseRow_: () => ({id:'existing-id',companyCode:'VIP'}),
    isAdminCGG_: user => (user.roles || []).includes('Admin CGG'),
    isRecordVisibleToUser_: (record,user) => record.companyCode === user.companyCode,
    httpError_: (status,message) => Object.assign(new Error(message),{status})
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('getExistingRecordForCreate_', 'createRecord_'), context);
  assert.equal(context.getExistingRecordForCreate_({},'existing-id',{roles:['Employee'],companyCode:'VIP'}).id,'existing-id');
  assert.throws(
    () => context.getExistingRecordForCreate_({},'existing-id',{roles:['Employee'],companyCode:'SLS'}),
    error => error.status === 403
  );
  assert.equal(context.getExistingRecordForCreate_({},'existing-id',{roles:['Admin CGG'],companyCode:'CGG'}).id,'existing-id');
});

test('idempotent operational CREATE rejects reuse of the same ID with a different payload', () => {
  const existing = { id: 'same-id', companyCode: 'VIP', details: { a: 1, b: 2 }, status: 'OPEN' };
  const context = {
    findRecordRow_: () => 2,
    parseRow_: () => existing,
    isAdminCGG_: user => (user.roles || []).includes('Admin CGG'),
    isRecordVisibleToUser_: (record, user) => record.companyCode === user.companyCode,
    httpError_: (status, message) => Object.assign(new Error(message), { status })
  };
  vm.createContext(context);
  const start = source.indexOf('function normalizeCreateValue_(');
  const end = source.indexOf('function createRecord_(', start);
  assert.ok(start >= 0 && end > start);
  vm.runInContext(source.slice(start, end), context);
  const user = { roles: ['Employee'], companyCode: 'VIP' };
  assert.equal(context.getExistingRecordForCreate_({}, 'same-id', user, {
    id: 'same-id', companyCode: 'VIP', details: { b: 2, a: 1 }
  }).id, 'same-id');
  assert.throws(
    () => context.getExistingRecordForCreate_({}, 'same-id', user, {
      id: 'same-id', companyCode: 'VIP', details: { a: 1, b: 3 }
    }),
    error => error.status === 409
  );
  assert.match(source, /getExistingRecordForCreate_\(sheet, id, user, safePayload\)/);
});

test('user creation enforces email uniqueness inside a script lock', () => {
  let locked = false;
  let released = false;
  let existing = null;
  const appended = [];
  const context = {
    LockService: { getScriptLock: () => ({
      waitLock: timeout => { assert.equal(timeout,10000); locked = true; },
      releaseLock: () => { released = true; }
    }) },
    findUserByEmail_: email => existing,
    getSheet_: () => ({ appendRow: row => appended.push(row) })
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('appendUniqueUser_', 'googleOnboard_'), context);
  assert.equal(context.appendUniqueUser_('worker@example.com',['id-1','worker@example.com']),true);
  assert.equal(locked,true);
  assert.equal(released,true);
  assert.equal(appended.length,1);
  existing = {id:'prior-user'};
  assert.equal(context.appendUniqueUser_('worker@example.com',['id-2','worker@example.com']),false);
  assert.equal(appended.length,1);
});

test('PICA approval sequence requires Foreman, then SPV HSE', () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(extractFunction('isPicaApprovalSequenceValid_', 'enforcePicaClosureRules_'), context);
  assert.equal(context.isPicaApprovalSequenceValid_({foreman:false,spvHse:false,ktt:false},'foreman'),true);
  assert.equal(context.isPicaApprovalSequenceValid_({foreman:false,spvHse:true,ktt:false},'spvHse'),false);
  assert.equal(context.isPicaApprovalSequenceValid_({foreman:true,spvHse:false},'spvHse'),true);
  assert.equal(context.isPicaApprovalSequenceValid_({foreman:true,spvHse:true},'spvHse'),true);
  assert.equal(context.isPicaApprovalSequenceValid_({foreman:true,spvHse:true},'ktt'),false);
});

test('PICA monitoring permission is centralized and requires verified HSE roles', () => {
  const context = {
    isAdminCGG_: user => Boolean(user && (user.roles || []).includes('Admin CGG')),
    isCompanyAdmin_: user => Boolean(user && (user.roles || []).includes('Company Admin'))
  };
  vm.createContext(context);
  const helperStart = source.indexOf('function canMonitorPicas_(user) {');
  const helperEnd = source.indexOf('function isReadOnlyController_(user) {', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  vm.runInContext(source.slice(helperStart, helperEnd), context);
  assert.equal(context.canMonitorPicas_(null), false);
  assert.equal(context.canMonitorPicas_({ roles: ['Foreman Safety'], roleVerified: true }), true);
  assert.equal(context.canMonitorPicas_({ roles: ['SPV HSE'], roleVerified: true }), true);
  assert.equal(context.canMonitorPicas_({ roles: ['Foreman Safety'], roleVerified: false }), false);
  assert.equal(context.canMonitorPicas_({ roles: ['KTT'], roleVerified: true }), false);
  assert.equal(context.canMonitorPicas_({ roles: ['Project Manager'], roleVerified: true }), false);
  assert.equal(context.canMonitorPicas_({ roles: ['Company Admin'] }), false);
  assert.equal(context.canMonitorPicas_({ roles: ['Admin CGG'] }), true);
  const routeStart = source.indexOf("path.match(\n      /^\\/api\\/(inspections|hazards|picas|incidents)");
  const getAllEnd = source.indexOf('// GET ONE', routeStart);
  const getOneEnd = source.indexOf('// CREATE', getAllEnd);
  assert.match(source.slice(routeStart, getAllEnd), /canMonitorPicas_\(user\)/);
  assert.match(source.slice(getAllEnd, getOneEnd), /canMonitorPicas_\(user\)/);
});

test('PICA oversight reads and updates are limited to Foreman Safety and SPV HSE', () => {
  assert.match(source, /function canMonitorPicas_\(user\) \{/);
  assert.equal((source.match(/canMonitorPicas_\(user\)/g) || []).length, 3);
  assert.ok(source.includes('const isHSEValidator = isDepartmentHSE_(user)'));
  const routeStart = source.indexOf("path.match(\n      /^\\/api\\/(inspections|hazards|picas|incidents)");
  const getAllEnd = source.indexOf('// GET ONE', routeStart);
  const getOneEnd = source.indexOf('// CREATE', getAllEnd);
  const getAllRoute = source.slice(routeStart, getAllEnd);
  const getOneRoute = source.slice(getAllEnd, getOneEnd);
  assert.match(getAllRoute, /canMonitorPicas_\(user\)/);
  assert.match(getOneRoute, /canMonitorPicas_\(user\)/);
  assert.doesNotMatch(getAllRoute, /\['Foreman Safety', 'SPV HSE', 'KTT', 'Project Manager'\]/);
  assert.doesNotMatch(getOneRoute, /Project Manager/);
});
test('operational photo upload serializes idempotency and verifies owner plus content digest', () => {
  const start = source.indexOf("if (path === '/api/photos' && method === 'POST')");
  const end = source.indexOf('// CENTRAL REPOSITORY', start);
  assert.ok(start >= 0 && end > start);
  const upload = source.slice(start, end);
  assert.match(upload, /const uploadLock = LockService\.getScriptLock\(\)/);
  assert.match(upload, /uploadLock\.waitLock\(10000\)/);
  assert.ok(upload.indexOf('uploadLock.waitLock') < upload.indexOf('folder.getFilesByName(fileName)'));
  assert.match(upload, /folder\.getFilesByName\(legacyFileName\)/);
  assert.ok(upload.indexOf('folder.getFilesByName(fileName)') < upload.indexOf('folder.createFile('));
  assert.match(upload, /Utilities\.DigestAlgorithm\.SHA_256/);
  assert.ok(upload.includes("const marker = 'HDOS_UPLOAD_KEY:' + uploadKey + '|OWNER:' + uploadOwner + '|SHA256:' + contentDigest;"));
  assert.match(upload, /existingDigest !== contentDigest/);
  assert.match(upload, /existingFile\.setDescription\(marker\)/);
  assert.match(upload, /finally \{\s*uploadLock\.releaseLock\(\);\s*\}/);
});

test('operational photo upload verifies the configured Drive folder tenant marker', () => {
  const start = source.indexOf("if (path === '/api/photos' && method === 'POST')");
  const end = source.indexOf('// CENTRAL REPOSITORY', start);
  assert.ok(start >= 0 && end > start);
  const upload = source.slice(start, end);
  assert.match(upload, /expectedFolderName = 'CGG HDOS Photos - ' \+ companyCode/);
  assert.match(upload, /folder\.getName\(\)[\s\S]*?expectedFolderName/);
  assert.match(upload, /folderMarker = 'HDOS_PHOTO_TENANT:' \+ companyCode/);
  assert.match(upload, /currentFolderMarker && currentFolderMarker !== folderMarker/);
  assert.match(upload, /if \(!currentFolderMarker\) folder\.setDescription\(folderMarker\)/);
});

test('operational photo upload requires an active registered tenant', () => {
  assert.ok(source.includes("const registeredCompany = findCompanyRegistry_(companyCode);\n      if (!registeredCompany || registeredCompany.status !== 'ACTIVE') return error_(403, 'Perusahaan akun belum terdaftar aktif pada master perusahaan.');"));
});
test('PICA register is visible by department and permits department foreman-or-above submission', () => {
  assert.ok(source.includes('function isSameDepartment_(record, user)'));
  assert.ok(source.includes('function isDepartmentForemanOrAbove_(record, user)'));
  assert.ok(source.includes('const isDepartmentLead = isDepartmentForemanOrAbove_(existingRecord, user)'));
  assert.ok(source.includes('Pengajuan penyelesaian hanya dapat dilakukan PIC atau Foreman ke atas dari departemen PICA.'));
  assert.ok(source.includes('HSE terverifikasi atau Admin CGG'));
  assert.ok(source.includes('PICA hasil Hazard/Inspeksi wajib memiliki departemen dan nama PIC.'));
});
test('operational PICA creation resolves missing assignment from its source report', () => {
  assert.match(source, /function resolveOperationalPicaAssignment_\(payload\)/);
  assert.match(source, /sourceRecord\.picaDepartment \|\| sourceRecord\.picDepartment \|\| sourceRecord\.department/);
  assert.match(source, /sourceRecord\.picaPicName \|\| sourceRecord\.picName \|\| sourceRecord\.pic/);
  assert.match(source, /resolveOperationalPicaAssignment_\(scopedCreatePayload\)/);
  assert.match(source, /validateOperationalPicaAssignee_\(resolvedPicaPayload\)/);
});
test('missing records fail closed in tenant visibility checks', () => {
  const context = {
    isAdminCGG_: user => (user.roles || []).includes('Admin CGG'),
    isCompanyScopedRole_: () => true
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('isRecordVisibleToUser_', 'requiresRoleVerification_'), context);
  assert.equal(context.isRecordVisibleToUser_(null,{roles:['Admin CGG']}),false);
  assert.equal(context.isRecordVisibleToUser_(undefined,{roles:['Employee'],companyCode:'SLS'}),false);
});

test('unverified oversight roles behave like crew for own-tenant reporting and visibility', () => {
  const user={roles:['KTT'],roleVerified:false,companyCode:'CGG',parentCompanyCode:''};
  assert.equal(applyRecordScope('inspections',{},user,true).companyCode,'CGG');
  assert.equal(applyRecordScope('hazards',{},user,true).companyCode,'CGG');
  assert.throws(()=>applyRecordScope('incidents',{},user,true),error=>error.status===403);

  const context={
    isAdminCGG_:()=>false,
    isCompanyScopedRole_:()=>true,
    isOversightRole_:u=>(u.roles||[]).some(role=>['KTT','SPT','SPV'].includes(role)),
    getOversightCompanyCodes_:()=>({SLS:true,VIP:true}),
    findCompanyRegistry_:()=>null
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('isRecordVisibleToUser_', 'requiresRoleVerification_'),context);
  assert.equal(context.isRecordVisibleToUser_({companyCode:'CGG'},{...user}),true);
  assert.equal(context.isRecordVisibleToUser_({companyCode:'SLS'},{...user}),false);
});

test('Repository Drive file ownership fails closed unless the file belongs to the configured folder', () => {
  const context = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => key === 'HDOS_REPOSITORY_FOLDER_ID' ? 'repository-folder' : null }) }
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('isRepositoryDriveFile_', 'canPreviewRepositoryDocument_'), context);
  const inFolder = { getParents: () => {
    let read = false;
    return { hasNext: () => !read, next: () => { read = true; return { getId: () => 'repository-folder' }; } };
  } };
  const outsideFolder = { getParents: () => {
    let read = false;
    return { hasNext: () => !read, next: () => { read = true; return { getId: () => 'other-folder' }; } };
  } };
  assert.equal(context.isRepositoryDriveFile_(inFolder), true);
  assert.equal(context.isRepositoryDriveFile_(outsideFolder), false);
  assert.equal(context.isRepositoryDriveFile_(null), false);
  context.PropertiesService.getScriptProperties = () => ({ getProperty: () => '' });
  assert.equal(context.isRepositoryDriveFile_(inFolder), false);
  context.PropertiesService.getScriptProperties = () => { throw new Error('Drive unavailable'); };
  assert.equal(context.isRepositoryDriveFile_(inFolder), false);
});

test('Repository upload transaction locks idempotency, Drive creation, and metadata commit together', () => {
  const start = source.indexOf('function createRepositoryDocument_(');
  const end = source.indexOf('function canPreviewRepositoryDocument_(', start + 1);
  assert.ok(start >= 0 && end > start);
  const helper = source.slice(start, end);
  assert.match(helper, /lock\.waitLock\(10000\)/);
  assert.match(helper, /getExistingRecordForCreate_\(sheet, id, user\)/);
  assert.ok(helper.indexOf('getExistingRecordForCreate_') < helper.indexOf('folder.createFile(blob)'));
  assert.ok(helper.indexOf('folder.createFile(blob)') < helper.indexOf("sheet.appendRow(buildEntityRow_('repository'"));
  assert.match(helper, /createdFile\.setTrashed\(true\)/);
  assert.match(helper, /finally\s*\{\s*lock\.releaseLock\(\)/);
  assert.ok(helper.indexOf('lock.releaseLock()') < helper.indexOf("logAudit_(user, 'CREATE', 'repository', id)"));
  const routeStart = source.indexOf("if (path === '/api/repository' && method === 'POST')");
  const routeEnd = source.indexOf('const repositoryDeleteMatch', routeStart);
  const route = source.slice(routeStart, routeEnd);
  assert.match(route, /createRepositoryDocument_\(input, bytes, fileMetadata, companyCode, parentCompanyCode, user\)/);
});

test('Repository preview and download accesses are recorded in the audit log', () => {
  assert.ok(source.includes("logAudit_(user, 'REPOSITORY_DOCUMENT_PREVIEWED', 'repository', doc.id"));
  assert.ok(source.includes("logAudit_(user, 'REPOSITORY_DOCUMENT_DOWNLOADED', 'repository', doc.id"));
});

test('Repository file validation rejects MIME-spoofed and unsupported uploads', () => {
  const context = {
    httpError_: (status,message) => Object.assign(new Error(message),{status})
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('getRepositoryFileMetadata_', 'publicRepositoryDocument_'), context);
  const pdfMetadata = context.getRepositoryFileMetadata_('safe.pdf',[37,80,68,70,45,49]);
  assert.equal(pdfMetadata.fileType,'PDF');
  assert.equal(pdfMetadata.mimeType,'application/pdf');
  assert.throws(()=>context.getRepositoryFileMetadata_('spoofed.pdf',[60,104,116,109,108]),error=>error.status===400);
  assert.equal(context.getRepositoryFileMetadata_('procedure.docx',[80,75,3,4]).mimeType,'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(context.getRepositoryFileMetadata_('register.xlsx',[80,75,3,4]).fileType,'XLSX');
  assert.throws(()=>context.getRepositoryFileMetadata_('script.html',[60,115,99,114]),error=>error.status===400);
});

test('operational updates reject stale record versions to prevent concurrent overwrite', () => {
  const context = {};
  vm.createContext(context);
  const start = source.indexOf('function isExpectedRecordVersionCurrent_(');
  const end = source.indexOf('function updateRecord_(', start + 1);
  assert.ok(start >= 0 && end > start);
  vm.runInContext(source.slice(start, end), context);
  const current = { updatedAt: '2026-11-01T10:05:00.000Z' };
  assert.equal(context.isExpectedRecordVersionCurrent_(current, '2026-11-01T10:05:00.000Z'), true);
  assert.equal(context.isExpectedRecordVersionCurrent_(current, '2026-11-01T10:00:00.000Z'), false);
  assert.equal(context.isExpectedRecordVersionCurrent_(current, null), true);
  assert.ok(source.includes('expectedRecordUpdatedAt'));
  assert.ok(source.includes("throw httpError_(409, 'Data telah diperbarui oleh pengguna lain. Muat ulang data sebelum menyimpan perubahan.')"));
});

test('PICA updates reject stale approval states to prevent concurrent stage overwrite', () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(extractFunction('isExpectedPicaStateCurrent_', 'updateRecord_'), context);
  const expected={status:'PROGRESS',approvalStages:{foreman:true,spvHse:false,ktt:false}};
  assert.equal(context.isExpectedPicaStateCurrent_({status:'PROGRESS',approvalStages:{foreman:true,spvHse:false,ktt:false}},expected),true);
  assert.equal(context.isExpectedPicaStateCurrent_({status:'PROGRESS',approvalStages:{foreman:true,spvHse:true,ktt:false}},expected),false);
  assert.equal(context.isExpectedPicaStateCurrent_({status:'CLOSED',approvalStages:{foreman:true,spvHse:false,ktt:false}},expected),false);
});

test('login attempts are atomically rate-limited per normalized email and can be cleared', () => {
  const values = new Map();
  const context = {
    Utilities: {
      DigestAlgorithm: {SHA_256:'SHA_256'},
      Charset: {UTF_8:'UTF_8'},
      computeDigest: () => [1,2,3],
      base64EncodeWebSafe: () => 'hashed-email'
    },
    CacheService: {getScriptCache: () => ({
      get: key => values.get(key) || null,
      put: (key,value,ttl) => { assert.equal(ttl,300); values.set(key,value); },
      remove: key => values.delete(key)
    })},
    LockService: {getScriptLock: () => ({waitLock:ms=>assert.equal(ms,5000),releaseLock:()=>{}})}
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('loginRateLimitKey_', 'reserveLoginAttempt_'),context);
  vm.runInContext(extractFunction('reserveLoginAttempt_', 'clearLoginFailures_'),context);
  vm.runInContext(extractFunction('clearLoginFailures_', 'login_'),context);
  for(let i=0;i<10;i++) assert.equal(context.reserveLoginAttempt_('Worker@Example.com'),true);
  assert.equal(context.reserveLoginAttempt_('worker@example.com'),false);
  context.clearLoginFailures_('worker@example.com');
  assert.equal(context.reserveLoginAttempt_('worker@example.com'),true);
});

test('password hash comparison checks the full fixed-format value', () => {
  const context = {};
  vm.createContext(context);
  const start = source.indexOf('function constantTimeStringEquals_(');
  const end = source.indexOf('function migrateLegacyPassword_(', start + 1);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  vm.runInContext(source.slice(start, end), context);
  assert.equal(context.constantTimeStringEquals_('same-hash-value', 'same-hash-value'), true);
  assert.equal(context.constantTimeStringEquals_('same-hash-value', 'xame-hash-value'), false);
  assert.equal(context.constantTimeStringEquals_('same-hash-value', 'same-hash-valuX'), false);
  assert.equal(context.constantTimeStringEquals_('short', 'longer'), false);
  assert.equal(context.constantTimeStringEquals_('', ''), true);
  assert.ok(source.includes('constantTimeStringEquals_(passwordHash_(password, user.passwordSalt), user.passwordHash)'));
});


test('central mining area master is readable by authenticated sessions and writes are CGG-admin only', () => {
  assert.ok(source.includes("if (path === '/api/locations' && method === 'GET')"));
  assert.ok(source.includes("if (path === '/api/locations' && method === 'POST')"));
  assert.ok(source.includes("if (!isAdminCGG_(user)) return error_(403, 'Hanya Admin CGG yang dapat mengubah master Area Kerja.')"));
  assert.ok(source.includes("if (!isAdminCGG_(user)) return error_(403, 'Hanya Admin CGG yang dapat menghapus master Area Kerja.')"));
  assert.ok(source.includes("locations: ['id', 'name', 'utm', 'lat', 'lng', 'description', 'zoneType'"));
  assert.ok(source.includes("logAudit_(user, 'CREATE', 'locations'"));
  assert.ok(source.includes("logAudit_(user, 'DELETE', 'locations'"));
});

test('central mining area master validates coordinates, category, and duplicate name/category under lock', () => {
  assert.ok(source.includes("lat < -90 || lat > 90"));
  assert.ok(source.includes("lng < -180 || lng > 180"));
  assert.ok(source.includes("allowedZones.indexOf(zoneType) === -1"));
  assert.ok(source.includes("Area dengan nama dan kategori yang sama sudah terdaftar."));
  assert.ok(source.includes("lock.waitLock(10000)"));
});

test('operational store queues Inspection, Hazard, generated PICA, Incident, and PICA approvals for central sync', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const inspectionStart = storeSource.indexOf('async addInspection(');
  const hazardStart = storeSource.indexOf('async addHazard(');
  const incidentStart = storeSource.indexOf('async addIncident(');
  const picaUpdateStart = storeSource.indexOf('async updatePICAStatus(');
  assert.ok(inspectionStart >= 0 && hazardStart > inspectionStart && incidentStart > hazardStart && picaUpdateStart > incidentStart);

  const inspection = storeSource.slice(inspectionStart, hazardStart);
  const hazard = storeSource.slice(hazardStart, incidentStart);
  const incident = storeSource.slice(incidentStart, picaUpdateStart);
  const picaUpdate = storeSource.slice(picaUpdateStart);

  assert.match(inspection, /action: 'CREATE'[\s\S]*?entity: 'pica'/);
  assert.match(inspection, /action: 'CREATE'[\s\S]*?entity: 'inspection'/);
  assert.match(hazard, /action: 'CREATE'[\s\S]*?entity: 'pica'/);
  assert.match(hazard, /action: 'CREATE'[\s\S]*?entity: 'hazard'/);
  assert.match(incident, /action: 'CREATE'[\s\S]*?entity: 'incident'/);
  assert.match(picaUpdate, /action: 'UPDATE'[\s\S]*?entity: 'pica'/);
  assert.match(storeSource, /await hdosSync\.enqueueBatch\(/);
});

test('GAS operational creates preserve client IDs and are idempotent under a script lock', () => {
  const createStart = source.indexOf('function createRecord_(');
  const createEnd = source.indexOf('function isExpectedPicaStateCurrent_(', createStart + 1);
  assert.ok(createStart >= 0 && createEnd > createStart);
  const create = source.slice(createStart, createEnd);
  assert.match(create, /safePayload\.id/);
  assert.match(create, /getExistingRecordForCreate_\(sheet, id, user, safePayload\)/);
  assert.match(create, /getScriptLock\(\)/);
  assert.match(create, /lock\.waitLock\(\s*10000\s*\)/);
  assert.match(create, /SpreadsheetApp\.flush\(\)/);
});


test('operational GET ALL returns a complete unpaginated tenant-filtered snapshot', () => {
  const routeStart = source.indexOf("path.match(\n      /^\\/api\\/(inspections|hazards|picas|incidents)");
  const routeEnd = source.indexOf('// GET ONE', routeStart);
  assert.notEqual(routeStart, -1);
  assert.notEqual(routeEnd, -1);
  const getAllRoute = source.slice(routeStart, routeEnd);
  assert.match(getAllRoute, /const records = readAll_\(entity\)/);
  assert.match(getAllRoute, /records\.filter\(function\(record\) \{/);
  assert.match(getAllRoute, /isRecordVisibleToUser_\(record, user\)/);
  assert.match(getAllRoute, /assignedToEmail/);

  const readAllStart = source.indexOf('function readAll_(');
  const readOneStart = source.indexOf('function readOne_(', readAllStart + 1);
  assert.notEqual(readAllStart, -1);
  assert.notEqual(readOneStart, -1);
  const readAll = source.slice(readAllStart, readOneStart);
  assert.match(readAll, /const lastRow =\s*sheet\.getLastRow\(\)/);
  assert.match(readAll, /getRange\(1, 1, lastRow, columnCount\)/);
  assert.match(readAll, /values\.slice\(1\)/);
  assert.doesNotMatch(readAll, /LIMIT|OFFSET|pageToken|nextPage/);
});


test('contractor reads own records and its registered subkon only', () => {
  const companies = {
    SLS: {status:'ACTIVE',role:'Contractor',parentCompanyCode:''},
    VIP: {status:'ACTIVE',role:'Contractor',parentCompanyCode:''},
    BCJ: {status:'ACTIVE',role:'Subkon',parentCompanyCode:'SLS'},
    CHN: {status:'ACTIVE',role:'Subkon',parentCompanyCode:'VIP'}
  };
  const context = {
    isAdminCGG_: user => (user.roles || []).includes('Admin CGG'),
    isCompanyScopedRole_: () => true,
    isOversightRole_: () => false,
    findCompanyRegistry_: code => companies[code] || null
  };
  vm.createContext(context);
  const start=source.indexOf('function isRecordVisibleToUser_(');
  const end=source.indexOf('function requiresRoleVerification_(',start+1);
  assert.notEqual(start,-1); assert.notEqual(end,-1);
  vm.runInContext(source.slice(start,end),context);
  const user={roles:['Employee'],companyCode:'SLS',parentCompanyCode:''};
  assert.equal(context.isRecordVisibleToUser_({companyCode:'SLS'},user),true);
  assert.equal(context.isRecordVisibleToUser_({companyCode:'BCJ',parentCompanyCode:'SLS'},user),true);
  assert.equal(context.isRecordVisibleToUser_({companyCode:'VIP'},user),false);
  assert.equal(context.isRecordVisibleToUser_({companyCode:'CHN',parentCompanyCode:'VIP'},user),false);
});

test('subkon reads only its own tenant records, not parent or sibling records', () => {
  const companies = {
    SLS: {status:'ACTIVE',role:'Contractor',parentCompanyCode:''},
    BCJ: {status:'ACTIVE',role:'Subkon',parentCompanyCode:'SLS'},
    BKR: {status:'ACTIVE',role:'Subkon',parentCompanyCode:'SLS'}
  };
  const context = {
    isAdminCGG_: () => false,
    isCompanyScopedRole_: () => true,
    isOversightRole_: () => false,
    findCompanyRegistry_: code => companies[code] || null
  };
  vm.createContext(context);
  const start=source.indexOf('function isRecordVisibleToUser_(');
  const end=source.indexOf('function requiresRoleVerification_(',start+1);
  vm.runInContext(source.slice(start,end),context);
  const user={roles:['Employee'],companyCode:'BCJ',parentCompanyCode:'SLS'};
  assert.equal(context.isRecordVisibleToUser_({companyCode:'BCJ',parentCompanyCode:'SLS'},user),true);
  assert.equal(context.isRecordVisibleToUser_({companyCode:'SLS'},user),false);
  assert.equal(context.isRecordVisibleToUser_({companyCode:'BKR',parentCompanyCode:'SLS'},user),false);
  assert.equal(context.isRecordVisibleToUser_({companyCode:'VIP'},user),false);
});


test('offline sync queue is bound to the authenticated user and company before replay', () => {
  const syncSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');

  // Every newly queued item receives immutable owner metadata from the active
  // authenticated profile; legacy ownerless items are quarantined, not replayed.
  assert.match(syncSource, /ownerUserId:\s*owner\.userId/);
  assert.match(syncSource, /ownerCompanyCode:\s*owner\.companyCode/);
  assert.match(syncSource, /!item\.ownerUserId\s*\|\|\s*!item\.ownerCompanyCode/);
  assert.match(syncSource, /item\.status\s*=\s*'CONFLICT'/);

  // A queue snapshot is filtered to the current user AND tenant, then identity
  // is refreshed from the server before any queued write is sent.
  assert.match(syncSource, /item\.ownerUserId\s*===\s*owner\.userId\s*&&\s*item\.ownerCompanyCode\s*===\s*owner\.companyCode/);
  assert.match(syncSource, /const verifiedProfile\s*=\s*await hseApi\.me\(syncToken\)/);
  assert.match(syncSource, /verifiedOwner\.userId\s*!==\s*owner\.userId/);
  assert.match(syncSource, /verifiedOwner\.companyCode\s*!==\s*owner\.companyCode/);
  assert.match(syncSource, /hseApi\.create<Record<string, unknown>>\(endpoint, createPayload, syncToken\)/);

  // Cloud snapshots must not erase local records still waiting in this tenant's
  // queue, and must not expose another tenant's cached operational records.
  assert.match(storeSource, /isLocalRecordVisible\(record as unknown as Record<string, unknown>, currentUser, allowedCompanyCodes\)/);
  assert.match(storeSource, /pendingIds\.has\(local\.id\)/);
  assert.match(storeSource, /\.filter\(local => !remoteIds\.has\(local\.id\) && !pendingIds\.has\(local\.id\)\)/);
});


test('store initialization preserves operational offline data during upgrades', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  assert.doesNotMatch(storeSource, /cgg_hdos_empty_start_v1/);
  assert.doesNotMatch(storeSource, /for\s*\([^)]*storeName[^)]*\)\s*\{[\s\S]{0,300}hdosDB\.delete\(storeName/);
  assert.match(storeSource, /const seededDemoDocument = storedDocuments\.find\(\(doc\) => doc\.id === 'doc_1'\)/);
  assert.match(storeSource, /Only explicitly identified demo seed records are removed below/);
});


test('same-tab login scopes the tenant cache and queue before revealing the authenticated workspace', () => {
  const appSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'App.tsx'), 'utf8');
  const start = appSource.indexOf('async function handleLoggedIn()');
  const end = appSource.indexOf('async function handleLogout()', start + 1);
  assert.ok(start >= 0 && end > start);
  const handler = appSource.slice(start, end);
  assert.ok(handler.indexOf('await hdosStore.init()') >= 0);
  assert.ok(handler.indexOf('setIsAuthenticated(true)') > handler.indexOf('await hdosStore.init()'));
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const storeInitStart = storeSource.indexOf('async init(): Promise<void>');
  const queueInit = storeSource.indexOf('await hdosSync.init()', storeInitStart);
  const localLoad = storeSource.indexOf('// Preserve all operational offline data', storeInitStart);
  assert.ok(storeInitStart >= 0 && queueInit > storeInitStart && localLoad > queueInit,
    'the active account queue is loaded before local workspace hydration');
  assert.match(handler, /hseApi\.authToken !== loginToken/);
  assert.match(handler, /activeUser\.id !== user\.id/);
  assert.match(handler, /setIsAuthenticated\(false\)/);
});


test('operational create and approval methods commit records and queue before publishing in-memory success', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const methods = [
    ['async addInspection(', 'async addHazard(', 'this.inspections.unshift(newInspection)'],
    ['async addHazard(', 'async addIncident(', 'this.hazards.unshift(newHazard)'],
    ['async addIncident(', 'async updatePICAStatus(', 'this.incidents.unshift(newInc)'],
    ['async updatePICAStatus(', '}\n\nexport const hdosStore', 'this.picas[index] = updated']
  ];
  for (const [startMarker, endMarker, publishMarker] of methods) {
    const start = storeSource.indexOf(startMarker);
    const end = storeSource.indexOf(endMarker, start + 1);
    assert.ok(start >= 0 && end > start, 'method boundaries exist: ' + startMarker);
    const method = storeSource.slice(start, end);
    const bundlePosition = method.indexOf('await hdosSync.enqueueBatch(');
    const publishPosition = method.indexOf(publishMarker);
    assert.ok(bundlePosition >= 0 && publishPosition > bundlePosition, 'bundle commits before UI publish: ' + startMarker);
    assert.doesNotMatch(method, /hdosDB\.put\(/);
    assert.doesNotMatch(method, /hdosSync\.enqueue\(/);
  }
});

test('operational records and matching sync queue entries use one atomic IndexedDB bundle', () => {
  const dbSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'db.ts'), 'utf8');
  const syncSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  assert.match(dbSource, /db\.transaction\(storeNames, 'readwrite'\)/);
  assert.match(dbSource, /tx\.oncomplete = \(\) => resolve\(\)/);
  assert.match(dbSource, /async putBundle(?:<[^>]+>)?\(/);
  assert.match(syncSource, /async enqueueBatch\(/);
  assert.match(syncSource, /await hdosDB\.reconcileSnapshotBundle\(/);
  assert.match(syncSource, /ownerUserId: owner\.userId/);
  assert.match(syncSource, /ownerCompanyCode: owner\.companyCode/);
  for (const marker of ['async addInspection(', 'async addHazard(', 'async addIncident(', 'async updatePICAStatus(']) {
    const start = storeSource.indexOf(marker);
    const next = storeSource.indexOf('\n  async ', start + marker.length);
    const method = storeSource.slice(start, next < 0 ? storeSource.length : next);
    assert.match(method, /hdosSync\.enqueueBatch\(/, marker + ' uses atomic bundle');
    assert.doesNotMatch(method, /hdosDB\.put\(/, marker + ' does not write records separately');
    assert.doesNotMatch(method, /hdosSync\.enqueue\(/, marker + ' does not queue separately');
  }
});


test('sync initialization recovers interrupted items only when the tenant lock is available or lease expired', () => {
  const syncSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const initStart = syncSource.indexOf('async init(): Promise<void>');
  const initEnd = syncSource.indexOf('getIsOnline(): boolean', initStart + 1);
  const initMethod = syncSource.slice(initStart, initEnd);
  const ownerFilter = initMethod.indexOf('this.queue = owner ? storedQueue.filter');
  const recovery = initMethod.indexOf('const recoverInterruptedQueue');
  assert.ok(ownerFilter >= 0 && recovery > ownerFilter, 'owner filter precedes interrupted-item recovery');
  assert.match(initMethod, /navigator\.locks\.request\(/);
  assert.match(initMethod, /\{ mode: 'exclusive', ifAvailable: true \}/);
  assert.match(initMethod, /if \(lock && !abandonStaleInitialization\(\)\) await recoverInterruptedQueue\(\)/);
  assert.match(initMethod, /Date\.now\(\) - SYNC_LEASE_TIMEOUT_MS/);
  assert.match(initMethod, /item\.status = 'PENDING'/);
  assert.match(initMethod, /item\.syncStartedAt = undefined/);
  assert.match(initMethod, /await hdosDB\.put\('queue', item\)/);
  assert.match(syncSource, /hdosDB\.claimQueueItem<SyncQueueItem>/);
});
test('sync retries transient failures but holds permanent API errors for manual correction', () => {
  const sync = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  assert.ok(sync.includes('function isRetryableSyncError(error: unknown): boolean'));
  assert.ok(sync.includes('if (!(error instanceof ApiError)) return false;'));
  assert.ok(sync.includes('status === 0 || status === 408 || status === 425 ||'));
  assert.ok(sync.includes('status === 429 || status >= 500'));
  assert.ok(sync.includes("item.status === 'PENDING' &&"));
  assert.ok(sync.includes("item.status = retryable && item.retryCount < MAX_RETRIES"));
  assert.ok(sync.includes('Perlu pemeriksaan atau retry manual.'));
  assert.ok(sync.includes('if (!(error instanceof ApiError)) return false;'));
});

test('operational DELETE is tenant-authorized, locked, and idempotent after a lost response', () => {
  const routeStart = source.indexOf('// DELETE — admin-only and idempotent so a lost response can be safely replayed.');
  const routeEnd = source.indexOf('// UPDATE', routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart);
  const route = source.slice(routeStart, routeEnd);
  assert.match(route, /isAdminCGG_\(user\).*isCompanyAdmin_\(user\)/);
  assert.match(route, /deleteLock\.waitLock\(10000\)/);
  assert.match(route, /const targetRow = findRecordRow_\(targetSheet, id\)/);
  assert.match(route, /if \(!targetRow\) return success_\(\{ id: id, deleted: true, alreadyDeleted: true \}\)/);
  assert.match(route, /const existingRecord = parseRow_\(targetSheet, targetRow\)/);
  assert.match(route, /isRecordVisibleToUser_\(existingRecord, user\)/);
  assert.doesNotMatch(route, /readOne_\(entity, id\)/);
  assert.match(route, /deleteLock\.releaseLock\(\)/);
  assert.match(route, /SpreadsheetApp\.flush\(\)/);
  assert.match(route, /if \(deleted\) logAudit_\(user, 'OPERATIONAL_RECORD_DELETED'/);
});


test('Admin can explicitly archive only server-rejected legacy PICA close queue items', () => {
  assert.match(syncEngineSource, /async archiveRejectedPicaCloseConflicts\(\)/);
  assert.match(syncEngineSource, /error\.includes\('PICA belum diajukan PIC untuk validasi HSE'\)/);
  assert.match(syncEngineSource, /status: 'RESOLVED' as const/);
  assert.match(syncEngineSource, /permintaan CLOSED lama tidak dikirim ulang/);
  assert.match(syncEngineSource, /storeName: 'queue' as const/);
});
test('rejected legacy PICA close requests are archived and never replayed', () => {
  assert.match(syncEngineSource, /function resolveRejectedLegacyPicaClosures/);
  assert.match(syncEngineSource, /PICA belum diajukan PIC untuk validasi HSE/);
  assert.match(syncEngineSource, /status: 'RESOLVED'/);
  assert.match(syncEngineSource, /REJECTED_STALE_CLOSE/);
  assert.doesNotMatch(syncEngineSource, /recoverLegacyClosedPicaUpdates/);
  assert.match(syncEngineSource, /resolveRejectedLegacyPicaClosures\(storedQueue\)/);
});
test('cloud snapshots do not resurrect deleted records from conflicted or resolved local queue items', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const start = storeSource.indexOf('async mergeCloudOperationalRecords(');
  const end = storeSource.indexOf('\\n  subscribe(', start);
  const merge = storeSource.slice(start, end);
  assert.match(merge, /item\\.status === 'PENDING' \\|\\| item\\.status === 'SYNCING'/);
  assert.doesNotMatch(merge, /item\\.status !== 'SYNCED'/);
});
test('cloud snapshot merge cannot publish stale account data after an account switch', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const start = storeSource.indexOf('async mergeCloudOperationalRecords(');
  const end = storeSource.indexOf('\n  subscribe(', start);
  assert.ok(start >= 0 && end > start);
  const merge = storeSource.slice(start, end);
  assert.match(merge, /const ownerKey = currentUser\?\.id/);
  assert.match(merge, /if \(!currentUser \|\| !ownerKey \|\| activeOwnerKey\(\) !== ownerKey \|\| !isCurrentMerge\(\)\) return;/);
  assert.match(merge, /hdosSync\.getOwnerSnapshot\(\)/);
  assert.match(merge, /queueMatchesOwner/);
  assert.match(merge, /if \(activeOwnerKey\(\) !== ownerKey \|\| !isCurrentMerge\(\)\) return/);
  const publish = merge.indexOf('if (activeOwnerKey() !== ownerKey || !isCurrentMerge()) return');
  const assign = merge.indexOf('this.inspections = snapshot');
  assert.ok(publish >= 0 && assign > publish, 'identity is rechecked before in-memory publication');
});


test('unexpected sync engine errors release current-owner SYNCING items for retry', () => {
  const sync = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const triggerStart = sync.indexOf('  async triggerSync()');
  const errorLog = sync.indexOf("[HDOS Sync] Sync engine error:", triggerStart);
  const start = sync.lastIndexOf('    } catch (error) {', errorLog);
  const end = sync.indexOf('    } finally {', errorLog);
  const catchBlock = sync.slice(start, end);
  assert.match(catchBlock, /activeOwnerAfterError/);
  assert.match(catchBlock, /claimedQueueLeases\.get\(queued\.id\)/);
  assert.match(catchBlock, /persisted\.status !== 'SYNCING'/);
  assert.match(catchBlock, /persisted\.syncStartedAt !== claimedLease/);
  assert.match(catchBlock, /persisted\.ownerUserId !== owner\.userId/);
  assert.match(catchBlock, /status: 'PENDING' as const/);
  assert.match(catchBlock, /await hdosDB\.put\('queue', recovered\)/);
  assert.match(catchBlock, /hseApi\.authToken === syncToken/);
  assert.ok(catchBlock.lastIndexOf('await hdosDB.put') < catchBlock.indexOf('this.scheduleRetry()'));
});

test('queue item claiming is atomic and scoped to the exact owner across browser tabs', () => {
  const start = syncDbSource.indexOf('async claimQueueItem<');
  const end = syncDbSource.indexOf('async delete(', start);
  assert.ok(start >= 0 && end > start);
  const claim = syncDbSource.slice(start, end);
  assert.match(claim, /db\.transaction\('queue', 'readwrite'\)/);
  assert.match(claim, /const request = store\.get\(id\)/);
  assert.match(claim, /current\.status !== 'PENDING'/);
  assert.match(claim, /current\.ownerUserId !== ownerUserId/);
  assert.match(claim, /current\.ownerCompanyCode !== ownerCompanyCode/);
  assert.match(claim, /store\.put\(claimed\)/);
  assert.match(syncEngineSource, /hdosDB\.claimQueueItem<SyncQueueItem>/);
  assert.match(syncEngineSource, /if \(!claimedItem\)/);
  assert.match(syncEngineSource, /const ownerAfterClaim = this\.getCurrentOwner\(\)/);
});

test('successful sync removes its queue item and local evidence in one atomic transaction', () => {
  const sync = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const cleanupStart = sync.indexOf('// Commit queue acknowledgement and local binary cleanup together.');
  const cleanupEnd = sync.indexOf('this.queue =', cleanupStart);
  assert.ok(cleanupStart >= 0 && cleanupEnd > cleanupStart);
  const cleanup = sync.slice(cleanupStart, cleanupEnd);
  assert.match(cleanup, /const completedPhotoId/);
  assert.match(cleanup, /await hdosDB\.reconcileSnapshotBundle\(/);
  assert.match(cleanup, /storeName: 'queue', deleteIds: \[item\.id\]/);
  assert.match(cleanup, /const completedPhotoIds = Array.from\(new Set\(/);
  assert.match(cleanup, /storeName: 'photos' as const, deleteIds: completedPhotoIds/);
  assert.doesNotMatch(cleanup, /await hdosDB\.delete\(/);
});

test('unexpected sync recovery clears the interrupted lease timestamp', () => {
  const sync = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const errorLog = sync.indexOf('[HDOS Sync] Sync engine error:');
  const start = sync.lastIndexOf('    } catch (error) {', errorLog);
  const end = sync.indexOf('    } finally {', errorLog);
  const recovery = sync.slice(start, end);
  assert.match(recovery, /status: 'PENDING' as const/);
  assert.match(recovery, /syncStartedAt: undefined/);
  assert.match(recovery, /await hdosDB\.put\('queue', recovered\)/);
});

test('offline sync replays queue by creation time and blocks later writes to a failed record', () => {
  const sync = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  assert.match(sync, /function compareQueueItemsByTime\(a: SyncQueueItem, b: SyncQueueItem\)/);
  assert.match(sync, /normalized === 'INSPECTION'[\s\S]*?return 'inspection'/);
  assert.match(sync, /normalized === 'HAZARD'[\s\S]*?return 'hazard'/);
  assert.match(sync, /bPicaSourceEntity === aSourceEntity[\s\S]*?sourceRefCode[\s\S]*?return -1/);
  assert.match(sync, /aPicaSourceEntity === bSourceEntity[\s\S]*?sourceRefCode[\s\S]*?return 1/);
  assert.match(sync, /storedQueue\.filter\(item => item\.ownerUserId === owner\.userId && item\.ownerCompanyCode === owner\.companyCode\)\.sort\(compareQueueItemsByTime\)/);
  assert.match(sync, /const orderedQueueIds = \[\.\.\.this\.queue\][\s\S]*?\.map\(queued => queued\.id\)/);
  assert.match(sync, /for \(const queuedId of orderedQueueIds\) \{\s*let item = this\.queue\.find\(queued => queued\.id === queuedId\)/);
  assert.match(sync, /const blockedRecordIds = new Set<string>\(\)/);
  assert.match(sync, /if \(itemRecordId && blockedRecordIds\.has\(itemRecordId\)\)/);
  assert.match(sync, /Perubahan ditahan karena sinkronisasi perubahan sebelumnya untuk record ini belum berhasil/);
  assert.match(sync, /if \(itemRecordId\) blockedRecordIds\.add\(itemRecordId\)/);
});


test('a retried update whose first response was lost is accepted without a second write and reuses its stable audit event', () => {
  const current = {
    id: 'haz-1',
    title: 'Guardrail repaired',
    status: 'CLOSED',
    riskMatrix: { severity: 2, likelihood: 1 },
    updatedAt: '2026-11-01T10:05:00.000Z'
  };
  const payload = {
    id: 'haz-1',
    title: 'Guardrail repaired',
    status: 'CLOSED',
    riskMatrix: { likelihood: 1, severity: 2 },
    updatedAt: '2026-11-01T10:00:00.000Z'
  };
  let writes = 0;
  let audits = 0;
  const context = {
    ENTITY_SCHEMAS: { hazards: ['id','title','status','riskMatrix','updatedAt'] },
    isObject_: value => value && typeof value === 'object' && !Array.isArray(value),
    getSheet_: () => ({ getRange: () => ({ setValues: () => { writes++; } }) }),
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    findRecordRow_: () => 2,
    parseRow_: () => current,
    isExpectedPicaStateCurrent_: () => true,
    isExpectedRecordVersionCurrent_: (record, expected) => String(record.updatedAt) === String(expected),
    httpError_: (status, message) => Object.assign(new Error(message), {status}),
    buildEntityRow_: (_entity, record) => [record.id,record.title,record.status,record.riskMatrix,record.updatedAt],
    SpreadsheetApp: { flush: () => {} },
    logAudit_: () => { audits++; },
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('areUpdateValuesEqual_', 'isUpdatePayloadAlreadyApplied_') +
    extractFunction('isUpdatePayloadAlreadyApplied_', 'updateRecord_') +
    extractFunction('updateRecord_', 'parseRow_'), context);
  const result = context.updateRecord_('hazards','haz-1',payload,{id:'user-1',roles:['Employee']},{},null,'2026-11-01T10:00:00.000Z');
  assert.equal(result.updatedAt, current.updatedAt);
  assert.equal(writes, 0);
  assert.equal(audits, 1);
  // The replay must attempt the same version-scoped audit so a missing first
  // audit append can be recovered; logAudit_ deduplicates an existing event.
  // Nested objects are merged by the backend; a replay with only the
  // submitted subset must still be recognized as already committed.
  assert.equal(context.isUpdatePayloadAlreadyApplied_(current, { riskMatrix: { severity: 2 } }), true);
  assert.equal(context.isUpdatePayloadAlreadyApplied_(current, { riskMatrix: { severity: 3 } }), false);
  assert.equal(context.isUpdatePayloadAlreadyApplied_(current, { riskMatrix: { severity: 2, likelihood: 1, exposure: 5 } }), false);
  assert.throws(
    () => context.updateRecord_('hazards','haz-1',{...payload,status:'OPEN'},{id:'user-1',roles:['Employee']},{},null,'2026-11-01T10:00:00.000Z'),
    error => error.status === 409
  );
});


test('normalized sheet schema migration maps values by header and preserves unknown columns', () => {
  const rows = [
    ['id','payload','status','createdAt','updatedAt','legacyNote'],
    ['haz-1','{"severity":3}','OPEN','2026-11-01T00:00:00.000Z','2026-11-01T01:00:00.000Z','retain-me']
  ];
  const sheet = {
    getLastRow: () => rows.length,
    getLastColumn: () => rows[0].length,
    getRange: (row, column, rowCount, columnCount) => ({
      getValues: () => Array.from({ length: rowCount }, (_, rowOffset) =>
        Array.from({ length: columnCount }, (_, columnOffset) =>
          (rows[row - 1 + rowOffset] || [])[column - 1 + columnOffset] ?? ''
        )
      ),
      setValues: values => values.forEach((newRow, rowOffset) => {
        const targetRow = row - 1 + rowOffset;
        while (rows.length <= targetRow) rows.push([]);
        newRow.forEach((value, columnOffset) => {
          rows[targetRow][column - 1 + columnOffset] = value;
        });
      })
    }),
    setFrozenRows: () => {}
  };
  const context = {
    isLegacySchema_: headers => headers.length === 6 &&
      headers[0] === 'id' && headers[1] === 'code' &&
      headers[2] === 'payload' && headers[3] === 'status' &&
      headers[4] === 'createdAt' && headers[5] === 'updatedAt',
    migrateLegacyEntityRows_: () => { throw new Error('legacy path should not run'); }
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('ensureSheetSchema_', 'isLegacySchema_'), context);

  context.ensureSheetSchema_(sheet, ['id','status','createdAt','updatedAt','payload','newField']);

  assert.deepEqual(rows[0], ['id','status','createdAt','updatedAt','payload','newField','legacyNote']);
  assert.equal(rows[1][0], 'haz-1');
  assert.equal(rows[1][1], 'OPEN');
  assert.equal(rows[1][2], '2026-11-01T00:00:00.000Z');
  assert.equal(rows[1][3], '2026-11-01T01:00:00.000Z');
  assert.equal(rows[1][4], '{"severity":3}');
  assert.equal(rows[1][5], '');
  assert.equal(rows[1][6], 'retain-me');
});


test('normalized row parser restores nested Hazard and PICA fields from canonical payload', () => {
  const context = {};
  vm.createContext(context);
  const start = source.indexOf('function parseRowValues_(');
  const end = source.indexOf('function parseRow_(', start + 1);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  vm.runInContext(source.slice(start, end), context);

  const hazard = context.parseRowValues_('hazards',
    ['id', 'severity', 'likelihood', 'riskScore', 'riskLevel', 'payload'],
    ['h-1', 4, 3, 12, 'HIGH', JSON.stringify({ title: 'Guardrail damage', riskMatrix: { severity: 2, likelihood: 2, score: 4, level: 'LOW' } })]
  );
  assert.equal(hazard.title, 'Guardrail damage');
  assert.deepEqual(JSON.parse(JSON.stringify(hazard.riskMatrix)), { severity: 4, likelihood: 3, score: 12, level: 'HIGH' });

  const pica = context.parseRowValues_('picas',
    ['id', 'foremanApproval', 'spvHseApproval', 'kttApproval', 'payload'],
    ['p-1', true, true, false, JSON.stringify({ findingDescription: 'Missing berm', approvalStages: { foreman: false, spvHse: false, ktt: true } })]
  );
  assert.equal(pica.findingDescription, 'Missing berm');
  assert.deepEqual(JSON.parse(JSON.stringify(pica.approvalStages)), { foreman: true, spvHse: true });
});

test('readAll reads the full register once instead of issuing per-row Spreadsheet reads', () => {
  const values = [
    ['id', 'code', 'status', 'payload'],
    ['h-1', 'HAZ-2026-001', 'OPEN', JSON.stringify({ title: 'First hazard' })],
    ['', '', '', ''],
    ['h-2', 'HAZ-2026-002', 'CLOSED', JSON.stringify({ title: 'Second hazard' })]
  ];
  let rangeReads = 0;
  const sheet = {
    getLastRow: () => values.length,
    getLastColumn: () => values[0].length,
    getName: () => 'hazards',
    getRange: () => ({ getValues: () => { rangeReads += 1; return values; } })
  };
  const context = { getSheet_: () => sheet };
  vm.createContext(context);
  const parseStart = source.indexOf('function parseRowValues_(');
  const parseEnd = source.indexOf('function parseRow_(', parseStart + 1);
  const readStart = source.indexOf('function readAll_(');
  const readEnd = source.indexOf('function readOne_(', readStart + 1);
  assert.notEqual(parseStart, -1);
  assert.notEqual(parseEnd, -1);
  assert.notEqual(readStart, -1);
  assert.notEqual(readEnd, -1);
  vm.runInContext(source.slice(parseStart, parseEnd) + source.slice(readStart, readEnd), context);

  const records = context.readAll_('hazards');
  assert.equal(rangeReads, 1);
  assert.equal(records.length, 2);
  assert.equal(records[0].title, 'First hazard');
  assert.equal(records[1].title, 'Second hazard');
});


test('users and companies master setup use safe header-based schema reconciliation', () => {
  const companiesStart = source.indexOf('function setupCompaniesSheet_(ss) {');
  const usersStart = source.indexOf('function setupUsersSheet_(ss) {');
  const dataSetupStart = source.indexOf('function setupDataSheets_(', usersStart);
  assert.notEqual(companiesStart, -1);
  assert.notEqual(usersStart, -1);
  assert.notEqual(dataSetupStart, -1);
  const companiesSetup = source.slice(companiesStart, usersStart);
  const usersSetup = source.slice(usersStart, dataSetupStart);
  assert.match(companiesSetup, /ensureSheetSchema_\(sheet, headers\)/);
  assert.match(usersSetup, /ensureSheetSchema_\(sheet, headers\)/);
  assert.doesNotMatch(companiesSetup, /headers\.forEach\(function\(header, index\)/);
  assert.doesNotMatch(usersSetup, /headers\.forEach\(function\(header, index\)/);
});


test('central database backup is serialized, uniquely named, verified, and audited', () => {
  assert.ok(source.includes('backup_logs: ['));
  const start = source.indexOf('function createDatabaseBackup()');
  const end = source.indexOf('function installDailyDatabaseBackupTrigger()', start);
  assert.ok(start >= 0 && end > start);
  const backup = source.slice(start, end);
  assert.ok(backup.includes('LockService.getScriptLock()'));
  assert.ok(backup.includes('lock.waitLock(30000)'));
  assert.ok(backup.includes('yyyyMMdd_HHmmss_SSS'));
  assert.ok(backup.includes('makeCopy(fileName, folder)'));
  assert.ok(backup.includes('getMimeType() !== MimeType.GOOGLE_SHEETS'));
  assert.ok(backup.includes("'SUCCESS'"));
  assert.ok(backup.includes("'FAILED'"));
  assert.ok(backup.includes('lock.releaseLock()'));
  assert.ok(source.includes('function installDailyDatabaseBackupTrigger()'));
  assert.ok(source.includes('HDOS_BACKUP_FOLDER_ID'));
});



test('database recovery creates a validated isolated copy and never overwrites the live database', () => {
  const start = source.indexOf('function createDatabaseRecoveryCopy(backupFileId)');
  const end = source.indexOf('function installDailyDatabaseBackupTrigger()', start);
  assert.ok(start >= 0 && end > start);
  const recovery = source.slice(start, end);
  assert.ok(recovery.includes("sourceFile.getName().indexOf('CGG_HDOS_DB_BACKUP_') !== 0"));
  assert.ok(recovery.includes('sourceFile.getMimeType() !== MimeType.GOOGLE_SHEETS'));
  assert.ok(recovery.includes("parents.next().getId() === backupFolderId"));
  assert.ok(recovery.includes('sourceFile.makeCopy(recoveryName, folder)'));
  assert.ok(recovery.includes('validateDatabaseSpreadsheet_(recoveredSpreadsheet)'));
  assert.ok(source.includes('function validateDatabaseSpreadsheet_(spreadsheet)'));
  assert.ok(recovery.includes("'RECOVERY_COPY_VERIFIED'"));
  assert.ok(recovery.includes('recoveryFile.setTrashed(true)'));
  assert.ok(recovery.includes('liveDatabaseChanged: false'));
  assert.doesNotMatch(recovery, /setProperty\(['"]HDOS_SPREADSHEET_ID/);
  assert.doesNotMatch(recovery, /deleteSheet\(|clearContents\(|setValues\(/);
});


test('central audit trail is readable only by Admin CGG and returns bounded recent events', () => {
  const routeStart = source.indexOf("if (path === '/api/audit' && method === 'GET')");
  const routeEnd = source.indexOf('// CURRENT USER', routeStart);
  assert.notEqual(routeStart, -1);
  assert.notEqual(routeEnd, -1);
  const route = source.slice(routeStart, routeEnd);
  assert.match(route, /if \(!isAdminCGG_\(user\)\) return error_\(403/);
  assert.match(route, /readRecentAuditLogs_\(500\)/);
  assert.match(source, /function readRecentAuditLogs_\(limit\)/);
  assert.match(source, /lastRow - safeLimit \+ 1/);
  assert.match(route, /email: row\.email/);
  assert.match(route, /details: isObject_\(row\.details\)/);
});


test('incident investigation updates, KTT review, and closure are role- and state-gated', () => {
  const incidentRuleAnchor = source.indexOf('const changedIncidentKeys = Object.keys(requestedPayload)');
  const incidentRuleStart = source.lastIndexOf("if (entity === 'incidents') {", incidentRuleAnchor);
  assert.notEqual(incidentRuleAnchor, -1);
  assert.notEqual(incidentRuleStart, -1);
  const route = source.slice(incidentRuleStart, source.indexOf('const isPrivilegedEditor', incidentRuleStart));
  assert.match(route, /Foreman Safety.*SPV HSE/);
  assert.match(route, /KTT.*SPT.*SPV/);
  assert.match(route, /whys\.filter[\s\S]{0,180}length < 5/);
  assert.match(route, /oldIncidentStatus !== 'REVIEWED_KTT'/);
  assert.match(route, /oldIncidentStatus === 'CLOSED'/);
  assert.match(route, /isKTT/);
});

test('successful sync advances server version for later queued updates of the same record', () => {
  const syncSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  assert.match(syncSource, /serverUpdatedAt/);
  assert.match(syncSource, /queued\.status === 'PENDING'/);
  assert.match(syncSource, /queued\.ownerUserId !== owner\.userId/);
  assert.match(syncSource, /queued\.ownerCompanyCode !== owner\.companyCode/);
  assert.match(syncSource, /this\.queueOwnerKey === requestedOwnerKey/);
  assert.match(syncSource, /versionedQueueItems = persistedQueue\.filter[\s\S]{0,700}updatedAt: serverUpdatedAt/);
  assert.match(syncSource, /await hdosDB\.putBundle\(versionBundle\)/);
  assert.match(syncSource, /versionBundle\.push\(\.\.\.versionedQueueItems\.map/);
  assert.doesNotMatch(syncSource, /hdosDB\.put\(localStoreName, \{ \.\.\.localRecord, updatedAt: serverUpdatedAt \}\)/);
});


test('operational reference codes are year-scoped and unique across client devices', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  assert.match(storeSource, /INS-\$\{new Date\(\)\.getFullYear\(\)\}-\$\{id\.slice\(0, 8\)\.toUpperCase\(\)\}/);
  assert.match(storeSource, /HAZ-\$\{year\}-\$\{id\.slice\(0, 8\)\.toUpperCase\(\)\}/);
  assert.match(storeSource, /INC-\$\{new Date\(\)\.getFullYear\(\)\}-\$\{id\.slice\(0, 8\)\.toUpperCase\(\)\}/);
});

test('a queued update after CREATE inherits the server-created updatedAt version', () => {
  const syncSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  assert.match(syncSource, /hseApi\.create<Record<string, unknown>>/);
  assert.match(syncSource, /serverRecord = await hseApi\.create<Record<string, unknown>>/);
  assert.match(syncSource, /queued\.action === 'UPDATE'/);
  assert.match(syncSource, /updatedAt: serverUpdatedAt/);
});


test('dashboard and repository access follow the registered company master', () => {
  const dashboardSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'DashboardModule.tsx'), 'utf8');
  const repositorySource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'RepositoryModule.tsx'), 'utf8');
  assert.match(dashboardSource, /store\.contractors\.some\(company => company\.code\.toUpperCase\(\) === companyCode/);
  assert.match(dashboardSource, /new Set\(store\.contractors\.flatMap/);
  assert.match(dashboardSource, /if \(isContractor\) \{ const allowed = new Set\(tenantDashboardCodes\); return allowed\.has\(recordCompany\) \|\| allowed\.has\(recordParent\) \|\| allowed\.has\(recordSubkon\); \}/);
  assert.ok(dashboardSource.includes("const isOversight = companyCode === 'CGG'"));
  assert.match(repositorySource, /new Set\(store\.contractors\.flatMap/);
  assert.match(repositorySource, /'KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety'/);
  assert.equal(dashboardSource.includes("['SLS', 'VIP']"), false);
  assert.equal(repositorySource.includes("['SLS', 'VIP']"), false);
});

test('frontend local tenant visibility follows registered contractor scope, not hard-coded SLS/VIP codes', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const dashboardSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'DashboardModule.tsx'), 'utf8');
  assert.match(storeSource, /if \(own === 'CGG' && user\.roleVerified === true && oversightRoles\.some/);
  assert.match(storeSource, /user\?\.roles \|\| \[\]\)\.includes\('Admin CGG'\) \? 'CGG' : ''/);
  assert.match(storeSource, /allowedCompanyCodes: ReadonlySet<string>/);
  assert.match(storeSource, /'KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'/);
  assert.ok(storeSource.includes("const oversightRoles = ['KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'];"));
  assert.ok(dashboardSource.includes("['KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'].includes(role)"));
  assert.match(storeSource, /allowedCompanyCodes\.has\(company\)/);
  assert.match(storeSource, /allowedCompanyCodes\.has\(subkon\)/);
  assert.equal(storeSource.includes("['SLS', 'VIP']"), false);
  assert.equal(storeSource.includes('private getAllowedCompanyCodes(): Set<string>'), true);
  assert.equal(storeSource.includes('const allowedCompanyCodes = this.getAllowedCompanyCodes()'), true);
});


test('contractor compliance report validates reporting period and aggregate counts', () => {
  const context = {
    isObject_: value => value !== null && typeof value === 'object' && !Array.isArray(value),
    httpError_: (status, message) => Object.assign(new Error(message), { status })
  };
  vm.createContext(context);
  const start = source.indexOf('function normalizeContractorComplianceReport_(');
  const end = source.indexOf('function canSubmitContractorComplianceReport_(', start + 1);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  vm.runInContext(source.slice(start, end), context);
  const valid = context.normalizeContractorComplianceReport_({
    period: '2026-11', manpowerCount: 120, equipmentCount: 35,
    mcuEligibleCount: 100, mcuFitCount: 96,
    inductionRequiredCount: 120, inductionCompletedCount: 118,
    safeHours: 250000, ltiCount: 0, remarks: 'Rekap bulan November'
  });
  assert.equal(valid.period, '2026-11');
  assert.equal(valid.manpowerCount, 120);
  assert.throws(() => context.normalizeContractorComplianceReport_({
    period: '2026-13', manpowerCount: 1, equipmentCount: 1,
    mcuEligibleCount: 1, mcuFitCount: 1, inductionRequiredCount: 1,
    inductionCompletedCount: 1, safeHours: 1, ltiCount: 0
  }), error => error.status === 400);
  assert.throws(() => context.normalizeContractorComplianceReport_({
    period: '2026-11', manpowerCount: 1, equipmentCount: 1,
    mcuEligibleCount: 2, mcuFitCount: 3, inductionRequiredCount: 1,
    inductionCompletedCount: 1, safeHours: 1, ltiCount: 0
  }), error => error.status === 400);
});

test('contractor compliance report endpoints enforce submit, review, and view roles', () => {
  assert.ok(source.includes("if (path === '/api/contractor/reports' && method === 'GET')"));
  assert.ok(source.includes("if (path === '/api/contractor/reports' && method === 'POST')"));
  assert.ok(source.includes("const contractorReportMatch = path.match(/^\\/api\\/contractor\\/reports\\/([^/]+)$/)"));
  assert.ok(source.includes("['Company Admin', 'Contractor', 'Subkon', 'Contractor PIC']"));
  assert.ok(source.includes("['Foreman Safety', 'SPV HSE'].indexOf(role) >= 0"));
  assert.ok(source.includes("emailDomains: '',"));
  assert.ok(source.includes("contractor_reports: ["));
});


test('Contractor Passport master read is limited to own company hierarchy and redacts provisioning data', () => {
  assert.ok(source.includes("const isCompanyPassportViewer = roles.some(function(role)"));
  assert.ok(source.includes("['Contractor', 'Subkon', 'Contractor PIC'].indexOf(role) >= 0"));
  assert.ok(source.includes("return code === ownCode || Boolean(ownRegistry && ownRegistry.role === 'Contractor'"));
  assert.ok(source.includes("company.role === 'Subkon' && parent === ownCode"));
  assert.ok(source.includes("emailDomains: '',"));
  assert.ok(source.includes("autoProvision: false,"));
});


test('contractor fleet register schema, API, tenant ownership, and input validation are defined', () => {
  assert.ok(source.includes("'contractor_fleet'"));
  assert.ok(source.includes("function createContractorFleetUnit_(payload, user)"));
  assert.ok(source.includes("function updateContractorFleetUnit_(id, payload, user)"));
  assert.ok(source.includes("function normalizeContractorFleetInput_(payload, existing)"));
  assert.ok(source.includes("parentCompanyCode: company.role === 'Subkon' ? String(company.parentCompanyCode || '').trim().toUpperCase() : ''"));
  assert.ok(source.includes("ownCompany !== String(existing.companyCode || '').trim().toUpperCase()"));
  assert.ok(source.includes("path === '/api/contractor/fleet' && method === 'GET'"));

  const context = {
    isObject_: value => value && typeof value === 'object' && !Array.isArray(value),
    httpError_: (status, message) => Object.assign(new Error(message), { status })
  };
  vm.createContext(context);
  const start = source.indexOf('function normalizeContractorFleetInput_(');
  const end = source.indexOf('function createContractorFleetUnit_(', start + 1);
  assert.ok(start >= 0 && end > start);
  vm.runInContext(source.slice(start, end), context);

  const normalized = context.normalizeContractorFleetInput_({
    unitNumber: 'DT-001',
    unitType: 'Dump Truck',
    brand: 'XCMG',
    model: 'XDE400',
    ownershipType: 'LEASED',
    p2hStatus: 'READY',
    siaExpiry: '2027-05-10'
  });
  assert.equal(normalized.unitNumber, 'DT-001');
  assert.equal(normalized.ownershipType, 'LEASED');
  assert.equal(normalized.p2hStatus, 'READY');
  assert.throws(() => context.normalizeContractorFleetInput_({
    unitNumber: 'DT-002', unitType: 'Dump Truck', ownershipType: 'UNKNOWN',
    p2hStatus: 'READY', siaExpiry: ''
  }), error => error.status === 400);
});


test('contractor fleet input validates unit identity, P2H state, ownership, and SIA expiry', () => {
  const context = {
    isObject_: value => value !== null && typeof value === 'object' && !Array.isArray(value),
    httpError_: (status, message) => Object.assign(new Error(message), { status })
  };
  vm.createContext(context);
  const start = source.indexOf('function normalizeContractorFleetInput_(');
  const end = source.indexOf('function createContractorFleetUnit_(', start + 1);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  vm.runInContext(source.slice(start, end), context);
  const valid = context.normalizeContractorFleetInput_({
    unitNumber: 'DT-001', unitType: 'Dump Truck', brand: 'XCMG',
    model: 'DH400', ownershipType: 'RENTAL', p2hStatus: 'READY',
    siaExpiry: '2027-06-30'
  });
  assert.equal(valid.unitNumber, 'DT-001');
  assert.equal(valid.p2hStatus, 'READY');
  assert.throws(() => context.normalizeContractorFleetInput_({
    unitNumber: 'DT-002', unitType: 'Dump Truck', ownershipType: 'OWNED',
    p2hStatus: 'UNKNOWN', siaExpiry: ''
  }), error => error.status === 400);
  assert.throws(() => context.normalizeContractorFleetInput_({
    unitNumber: 'DT-003', unitType: 'Dump Truck', ownershipType: 'OWNED',
    p2hStatus: 'READY', siaExpiry: '2027-02-31'
  }), error => error.status === 400);
});

test('Contractor SIA preview and replacement cleanup verify the tenant Drive folder', () => {
  assert.match(source, /function isContractorSiaDriveFile_\(file, companyCode\)/);
  assert.match(source, /const expectedFolderId = String\(PropertiesService\.getScriptProperties\(\)\.getProperty\(folderKey\) \|\| ''\)\.trim\(\)/);
  assert.match(source, /if \(!isContractorSiaDriveFile_\(file, unit\.companyCode\)\) return error_\(403/);
  assert.match(source, /if \(isContractorSiaDriveFile_\(oldFile, companyCode\)\) \{\s*oldFile\.setTrashed\(true\)/);
  assert.match(source, /Fail closed: Drive metadata must prove tenant-folder ownership/);
});

test('contractor fleet API applies company-scoped read and write rules', () => {
  assert.ok(source.includes("if (path === '/api/contractor/fleet' && method === 'GET')"));
  assert.ok(source.includes("if (path === '/api/contractor/fleet' && method === 'POST')"));
  assert.ok(source.includes("const contractorFleetMatch = path.match(/^\\/api\\/contractor\\/fleet\\/([^/]+)$/)"));
  assert.ok(source.includes("return isRecordVisibleToUser_(unit, user);"));
  assert.ok(source.includes("String(item.companyCode || '').trim().toUpperCase() === companyCode"));
  assert.ok(source.includes("String(existing.companyCode || '').trim().toUpperCase()"));
  assert.ok(source.includes("logAudit_(user, 'CREATE', 'contractor_fleet'"));
  assert.ok(source.includes('p2hLastCheckedAt: normalized.p2hStatus'));
  assert.ok(source.includes('p2hCheckedBy: normalized.p2hStatus'));
  assert.ok(source.includes("'FLT-' + String(existing.companyCode"));
  assert.ok(source.includes("ownCompany === 'CGG'"));

});


test('verified oversight roles assigned to a contractor tenant do not bypass inactive-company restrictions', () => {
  const context = {
    isAdminCGG_: () => false,
    isCompanyScopedRole_: () => true,
    isOversightRole_: user => (user.roles || []).includes('Foreman Safety'),
    findCompanyRegistry_: () => ({ status: 'INACTIVE', role: 'Contractor', parentCompanyCode: '' }),
    getSheet_: () => ({ getDataRange: () => ({ getValues: () => [
      ['companyCode','companyName','role','parentCompanyCode','emailDomains','autoProvision','status'],
      ['SLS','PT SLS','Contractor','','','FALSE','INACTIVE']
    ]}) })
  };
  vm.createContext(context);
  const start = source.indexOf('function getOversightCompanyCodes_(');
  const end = source.indexOf('function requiresRoleVerification_(', start + 1);
  vm.runInContext(source.slice(start, end), context);
  assert.equal(context.isRecordVisibleToUser_({companyCode:'SLS'}, {
    roles:['Foreman Safety'], companyCode:'SLS', roleVerified:true
  }), false);
});

test('successful HTTP responses with unreadable bodies are classified as retryable gateway failures', () => {
  const apiSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'api.ts'), 'utf8');
  assert.match(apiSource, /throw new ApiError\(\s*0,/);
  assert.match(apiSource, /response\.ok \? 502 : \(response\.status \|\| 502\)/);
  assert.match(apiSource, /body\?\.status \|\|\s*\(response\.ok \? 502 : \(response\.status \|\| 500\)\)/);
  assert.match(apiSource, /idempotent CREATE/);
});

test('P2H READY requires an active unit with an attached SIA valid on the inspection date', () => {
  const start = source.indexOf('function getContractorSiaEligibility_(');
  const end = source.indexOf('function createContractorP2HRecord_(', start);
  assert.ok(start >= 0 && end > start);
  const helper = vm.runInNewContext('(' + source.slice(start, end).trim() + ')');
  const unit = { status: 'ACTIVE', siaFileId: 'sia-file-123456', siaExpiry: '2026-11-30' };
  assert.equal(helper(unit, '2026-11-11').eligible, true);
  assert.equal(helper(unit, '2026-11-30').eligible, true, 'SIA remains valid through its printed expiry date');
  assert.equal(helper(unit, '2026-12-01').eligible, false);
  assert.equal(helper({ ...unit, siaFileId: '' }, '2026-11-11').eligible, false);
  assert.equal(helper({ ...unit, siaExpiry: '' }, '2026-11-11').eligible, false);
  assert.equal(helper({ ...unit, status: 'INACTIVE' }, '2026-11-11').eligible, false);
  assert.match(source, /if \(status === 'READY'\) \{[\s\S]*?getContractorSiaEligibility_\(unit, inspectionDate\)/);
});

test('P2H idempotency helper accepts exact replay and rejects changed inspection data', () => {
  const start = source.indexOf('function isSameContractorP2HRequest_(');
  const end = source.indexOf('function getContractorSiaEligibility_(', start);
  assert.ok(start >= 0 && end > start);
  const helper = vm.runInNewContext('(' + source.slice(start, end).trim() + ')');
  const original = {
    fleetId: 'fleet-01', companyCode: 'SLS', inspectionDate: '2026-11-09',
    status: 'NOT_READY', hourMeter: 1234, operatorName: 'Operator A',
    findings: 'Rem bermasalah', correctiveAction: 'Hentikan unit dan perbaiki',
    photoFileId: 'photo123456789', photoFileName: 'p2h.jpg', photoMimeType: 'image/jpeg'
  };
  assert.equal(helper(original, { ...original, companyCode: 'sls', status: 'not_ready', photoMimeType: 'IMAGE/JPEG' }), true);
  assert.equal(helper(original, { ...original, findings: 'Temuan diubah' }), false);
  assert.equal(helper(original, { ...original, fleetId: 'fleet-02' }), false);
  assert.equal(helper(original, { ...original, photoFileId: 'photo987654321' }), false);
  assert.equal(helper(original, { ...original, hourMeter: 1235 }), false);
});

test('P2H submission uses a stable request key and backend idempotency', () => {
  assert.match(p2hUiSource, /const requestId = p2hRequestId \|\|/);
  assert.match(p2hUiSource, /if \(p2hSubmitLock\.current\) return/);
  assert.match(p2hUiSource, /p2hSubmitLock\.current = true/);
  assert.match(p2hUiSource, /setP2hRequestId\(requestId\)/);
  assert.match(p2hUiSource, /requestId, photoReference: p2hPhotoReference/);
  assert.match(p2hUiSource, /p2hSubmitLock\.current = false/);
  assert.match(p2hUiSource, /await hdosSync\.enqueue\(\{/);
  assert.match(p2hUiSource, /setP2hRequestId\(''\)/);
  assert.match(source, /const requestId = String\(input\.requestId \|\| ''\)\.trim\(\)/);
  assert.match(source, /const existingRequestRow = findRecordRow_\(historySheet, requestId\)/);
  assert.match(source, /const sameRequest = isSameContractorP2HRequest_\(existingRequest, \{/);
  assert.match(source, /if \(!sameRequest\) return error_\(409/);
  assert.match(source, /function isSameContractorP2HRequest_\(existing, requested\)/);
  assert.match(source, /if \(!sameRequest\) return error_\(409/);
  const offlinePhotoSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'offline-photos.ts'), 'utf8');
  assert.match(offlinePhotoSource, /uploadKey: `hdos-\$\{photo\.id\}`/);
  assert.match(p2hUiSource, /saveOfflineOperationalPhoto\(file\)/);
  assert.match(p2hUiSource, /localPhotoId: p2hLocalPhotoId \|\| undefined/);
  assert.doesNotMatch(p2hUiSource, /capture="environment"/);
  assert.match(syncEngineSource, /const completedPhotoIds = Array.from\(new Set\(/);
  assert.match(syncEngineSource, /storeName: 'photos' as const, deleteIds: completedPhotoIds/);
  assert.doesNotMatch(p2hUiSource, /p2hPhotoFile && !p2hPhotoReference/);
  assert.match(p2hUiSource, /photoReference: p2hPhotoReference/);
  assert.match(p2hUiSource, /setP2hPhotoReference\(null\)/);
  assert.match(source, /id: requestId, code: 'P2H-'/);
});

test('Sync queue displays readable descriptions for Contractor P2H and monthly reports', () => {
  assert.match(syncUiSource, /Laporan kepatuhan periode/);
  assert.match(syncUiSource, /P2H \$\{unit\}/);
  assert.match(p2hUiSource, /unitNumber: unit\.unitNumber/);
});

test('Contractor fleet register and P2H history use tenant-scoped offline caches', () => {
  assert.match(p2hUiSource, /contractor-fleet-cache:\$\{sessionUser\.id\}:\$\{ownCompanyCode\}/);
  assert.match(p2hUiSource, /contractor-p2h-history:\$\{sessionUser\.id\}:\$\{ownCompanyCode\}:\$\{unit\.id\}/);
  assert.match(p2hUiSource, /ownerUserId === String\(sessionUser\?\.id \|\| ''\)/);
  assert.match(p2hUiSource, /ownerCompanyCode === ownCompanyCode/);
  assert.match(p2hUiSource, /Register fleet ditampilkan dari cache perangkat/);
  assert.match(p2hUiSource, /Riwayat P2H ditampilkan dari cache perangkat/);
});

test('Contractor monthly compliance reports enter the offline queue and replay through the report endpoint', () => {
  assert.match(p2hUiSource, /entity: 'contractor-report'/);
  assert.match(p2hUiSource, /contractor-report:\$\{requestId\}/);
  assert.match(p2hUiSource, /tersimpan di perangkat dan akan dikirim otomatis saat koneksi kembali/);
  assert.match(syncEngineSource, /case 'contractor-report':[\s\S]*?return 'contractor-report'/);
  assert.match(syncEngineSource, /submitContractorComplianceReport\(payload\.input/);
  assert.match(syncEngineSource, /Antrean Contractor hanya mendukung operasi CREATE/);
});

test('Contractor P2H submissions enter the owner-scoped offline queue and replay with photo evidence', () => {
  assert.match(p2hUiSource, /hdosSync\.enqueue\([\s\S]*?entity: 'contractor'/);
  assert.match(p2hUiSource, /fleetId: unit\.id,[\s\S]*?input:[\s\S]*?requestId,[\s\S]*?localPhotoId: p2hLocalPhotoId \|\| undefined/);
  assert.match(p2hUiSource, /tersimpan di antrean offline perangkat/);
  assert.match(syncEngineSource, /case 'contractor':[\s\S]*?return 'contractor-p2h'/);
  assert.match(syncEngineSource, /createContractorP2HRecord\(payload\.fleetId, input/);
  assert.match(syncEngineSource, /uploadOfflineOperationalPhoto\(localPhoto\)/);
});

test('Contractor P2H and compliance report drafts persist locally with tenant ownership', () => {
  assert.match(p2hUiSource, /contractor-p2h-draft:/);
  assert.match(p2hUiSource, /getById<\{id:string;ownerUserId:string;ownerCompanyCode:string;draft:ContractorP2HInput/);
  assert.match(p2hUiSource, /ownerUserId === draftOwner\.ownerUserId && saved\.ownerCompanyCode === draftOwner\.ownerCompanyCode/);
  assert.match(p2hUiSource, /hdosDB\.put\('contractor', \{ id: p2hDraftKey/);
  assert.match(p2hUiSource, /localPhotoId: p2hLocalPhotoId \|\| undefined/);
  assert.match(p2hUiSource, /loadedP2HDraftKey\.current !== p2hDraftKey/);
  assert.match(p2hUiSource, /contractor-report-draft:/);
  assert.match(p2hUiSource, /hdosDB\.put\('contractor', \{ id: reportDraftKey/);
  assert.match(p2hUiSource, /hdosDB\.delete\('contractor', p2hDraftKey\)/);
});

test('Contractor fleet refresh and P2H history ignore responses from a previous tenant session', () => {
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'ContractorModule.tsx'), 'utf8');
  assert.match(moduleSource, /const isCurrentSessionScope = \(scopeKey: string\) =>/);
  assert.match(moduleSource, /const units = await hseApi\.listContractorFleet\(\);[\s\S]*?if \(!isCurrentSessionScope\(requestScope\)\) return;[\s\S]*?setFleetUnits\(units\)/);
  assert.match(moduleSource, /const history = await hseApi\.listContractorP2HHistory\(unit\.id\);[\s\S]*?if \(!isCurrentSessionScope\(requestScope\)\) return;[\s\S]*?setP2hHistory\(history\)/);
  assert.match(moduleSource, /if \(isCurrentSessionScope\(requestScope\)\) setP2hLoading\(false\)/);
});

test('Contractor SIA/photo previews and compliance refresh ignore stale tenant responses', () => {
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'ContractorModule.tsx'), 'utf8');
  const siaPreviewStart = moduleSource.indexOf('const previewSiaDocument = async');
  const photoPreviewStart = moduleSource.indexOf('const openP2HPhoto = async');
  const reportsRefreshStart = moduleSource.indexOf('const refreshComplianceReports = async');
  assert.ok(siaPreviewStart >= 0 && photoPreviewStart > siaPreviewStart && reportsRefreshStart > photoPreviewStart);
  const siaPreview = moduleSource.slice(siaPreviewStart, photoPreviewStart);
  const photoPreview = moduleSource.slice(photoPreviewStart, reportsRefreshStart);
  const reportsRefresh = moduleSource.slice(reportsRefreshStart, moduleSource.indexOf('const submitComplianceReport = async', reportsRefreshStart));
  assert.ok(siaPreview.includes('const requestScope = sessionScopeKey;'));
  assert.ok(siaPreview.includes('if (!isCurrentSessionScope(requestScope)) return;'));
  assert.ok(photoPreview.includes('const requestScope = sessionScopeKey;'));
  assert.ok(photoPreview.includes('if (!isCurrentSessionScope(requestScope)) return;'));
  assert.ok(reportsRefresh.includes('const reports = await hseApi.listContractorComplianceReports();'));
  assert.ok(reportsRefresh.includes('if (isCurrentSessionScope(requestScope)) setComplianceReports(reports);'));
  assert.ok(reportsRefresh.includes('if (isCurrentSessionScope(requestScope)) setReportsLoading(false);'));
});

test('Sync initialization revalidates tenant after asynchronous queue recovery before publishing', () => {
  const syncSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  assert.match(syncSource, /const abandonStaleInitialization = \(\): boolean =>/);
  assert.match(syncSource, /initGeneration !== this\.initGeneration \|\| this\.queueOwnerKey !== requestedOwnerKey/);
  assert.match(syncSource, /if \(initGeneration === this\.initGeneration && this\.queueOwnerKey === requestedOwnerKey\) \{\s*this\.queue = \[\];\s*this\.queueOwnerKey = '';\s*hdosEvents\.emit\('sync:queue_updated', \[\]\);/);
  const emit = syncSource.indexOf("hdosEvents.emit('sync:queue_updated', [...this.queue]);");
  assert.ok(syncSource.lastIndexOf('if (abandonStaleInitialization()) return;', emit) < emit);
});

test('Contractor Passport clears tenant-scoped registers and ignores stale responses on account changes', () => {
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'ContractorModule.tsx'), 'utf8');
  assert.match(moduleSource, /const sessionScopeKey = sessionUser/);
  assert.match(moduleSource, /setComplianceReports\(\[\]\);[\s\S]*?\}, \[sessionScopeKey\]\);/);
  assert.match(moduleSource, /setFleetUnits\(\[\]\);[\s\S]*?setP2hHistory\(\[\]\);[\s\S]*?\}, \[sessionScopeKey\]\);/);
  assert.match(moduleSource, /if \(active\) setComplianceReports\(reports\)/);
  assert.match(moduleSource, /if \(active\) setFleetUnits\(units\)/);
});

test('Contractor write operations suppress stale tenant UI updates after account changes', () => {
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'ContractorModule.tsx'), 'utf8');
  const blocks = [
    ['uploadSiaDocument', 'const previewSiaDocument = async'],
    ['submitP2HRecord', 'const submitFleetUnit = async'],
    ['submitFleetUnit', 'const updateFleetUnit = async'],
    ['updateFleetUnit', 'const refreshComplianceReports = async'],
    ['submitComplianceReport', 'const reviewComplianceReport = async'],
    ['reviewComplianceReport', 'const startReportCorrection =']
  ];
  for (const [name, nextName] of blocks) {
    const start = moduleSource.indexOf(`const ${name} = async`);
    const end = moduleSource.indexOf(nextName, start + 1);
    assert.ok(start >= 0 && end > start, `missing function block: ${name}`);
    const block = moduleSource.slice(start, end);
    assert.ok(block.includes('const requestScope = sessionScopeKey;'), `${name} must capture its session scope`);
    assert.ok(block.includes('if (isCurrentSessionScope(requestScope))'), `${name} must guard state updates`);
  }
  const p2hBlock = moduleSource.slice(moduleSource.indexOf('const submitP2HRecord = async'), moduleSource.indexOf('const submitFleetUnit = async'));
  assert.ok(p2hBlock.includes('if (!isCurrentSessionScope(requestScope)) return;'), 'P2H must stop between photo upload and record creation when the session changes');
});

test('Manual sync retry revalidates tenant after asynchronous IndexedDB persistence', () => {
  const syncSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const start = syncSource.indexOf('async retryFailedItems()');
  const end = syncSource.indexOf('async triggerSync()', start);
  assert.ok(start >= 0 && end > start);
  const retryBlock = syncSource.slice(start, end);
  const writeIndex = retryBlock.indexOf("await hdosDB.put('queue', item);");
  const recheckIndex = retryBlock.indexOf('const ownerAfterWrite = this.getCurrentOwner();', writeIndex);
  const publishIndex = retryBlock.indexOf('this.queue = this.queue.map', writeIndex);
  assert.ok(writeIndex >= 0 && recheckIndex > writeIndex && publishIndex > recheckIndex);
  assert.ok(retryBlock.slice(recheckIndex, publishIndex).includes('this.queueOwnerKey !== ownerKey'));
});

test('Overlapping sync initialization cannot let an older IndexedDB read clear a newer tenant snapshot', () => {
  const syncSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  assert.match(syncSource, /private initGeneration = 0;/);
  assert.ok(syncSource.includes('const initGeneration = ++this.initGeneration;'));
  const initStart = syncSource.indexOf('async init(): Promise<void>');
  const initEnd = syncSource.indexOf('getIsOnline(): boolean', initStart);
  assert.ok(initStart >= 0 && initEnd > initStart);
  const initBlock = syncSource.slice(initStart, initEnd);
  const queueRead = initBlock.indexOf("storedQueue = await hdosDB.getAll<SyncQueueItem>('queue')");
  const queuePublish = initBlock.indexOf("hdosEvents.emit('sync:queue_updated', [...this.queue]);");
  assert.ok(queueRead >= 0 && initBlock.indexOf('if (abandonStaleInitialization()) return;', queueRead) > queueRead);
  assert.ok(initBlock.lastIndexOf('if (abandonStaleInitialization()) return;', queuePublish) < queuePublish);
});


test('Frontend module access and PICA approval helper match server-enforced roles', () => {
  const authSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'auth.ts'), 'utf8');
  const policySource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'access-policy.ts'), 'utf8');
  assert.ok(authSource.includes("return canAccessModule(sessionUser, moduleName as import('./access-policy').HDOSModule);"));
  const picaApprovalStart = authSource.indexOf('canApprovePICA(): boolean {');
  const picaApprovalEnd = authSource.indexOf('\n  }', picaApprovalStart);
  assert.ok(picaApprovalStart >= 0 && picaApprovalEnd > picaApprovalStart);
  const picaApproval = authSource.slice(picaApprovalStart, picaApprovalEnd);
  assert.match(picaApproval, /user\.roleVerified !== true/);
  assert.match(picaApproval, /role === 'Foreman Safety' \|\| role === 'SPV HSE'/);
  const executablePicaApproval = picaApproval.replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(executablePicaApproval, /Admin CGG|KTT|Project Manager|PJO/);
  assert.ok(policySource.includes("if (requiresRoleVerification(user) && user.roleVerified !== true)"));
  assert.ok(policySource.includes("if (roles.includes('Employee'))"));
});





test('GAS readiness validates required sheet headers without exposing configuration secrets', () => {
  assert.ok(source.includes("if (path === '/api/health/ready' && method === 'GET')"));
  const properties = {
    HDOS_SPREADSHEET_ID: 'test-sheet-id',
    GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
    HDOS_BACKUP_FOLDER_ID: 'test-backup-folder'
  };
  const requiredSheets = ['users','companies','locations','forms','inspections','hazards','picas','incidents','audit_logs','document_register','document_register_history','backup_logs','contractor_reports','contractor_fleet','contractor_p2h_history','repository'];
  const headersBySheet = {
    users: ['id','email','password','displayName','role','status','passwordHash','passwordSalt','googleSub','companyCode','parentCompanyCode','position','department','section','roleVerified','requestedLevel'],
    companies: ['companyCode','companyName','role','parentCompanyCode','emailDomains','autoProvision','status','passportStatus','picName','picContact','safetyPassportExpiry']
  };
  const schemaNames = ['locations','repository','forms','hazards','picas','inspections','incidents','audit_logs','backup_logs','contractor_reports','contractor_fleet','contractor_p2h_history'];
  schemaNames.forEach(name => {
    const match = source.match(new RegExp('\\b' + name + ': \\[([\\s\\S]*?)\\]'));
    assert.ok(match, 'schema exists for ' + name);
    headersBySheet[name] = Array.from(match[1].matchAll(/'([^']+)'/g), item => item[1]);
  });
  headersBySheet.document_register = ['DOCUMENT_ID','DEPARTMENT','NO','LEVEL_DOKUMEN','JENIS_DOKUMEN','DOKUMEN','NOMOR','STATUS_REVISI','TANGGAL_PENGESAHAN','KETERANGAN','WEIGHT','ACT_WEIGHT','SOFT_COPY','HARD_COPY','PLAN_MP','ACTUAL_DISTRIBUSI','NAMA_MP_TERDISTRIBUSI','USER','COMPANY_CODE','PARENT_COMPANY_CODE','REGISTER_SHEET','SOURCE_FILE_NAME','SOURCE_MIME_TYPE','SOURCE_DRIVE_FILE_ID','SOURCE_SHA256','REPOSITORY_STATUS','AUDIT_READINESS','VALIDATION_ISSUES','UPLOADED_AT','UPDATED_AT','CREATED_BY','OWNER_USER_ID'];
  headersBySheet.document_register_history = ['EVENT_ID','DOCUMENT_ID','EVENT_TYPE','EVENT_AT','ACTOR_USER_ID','ACTOR_EMAIL','COMPANY_CODE','BEFORE_JSON','AFTER_JSON','SOURCE_SHA256','REASON'];
  const sheets = {};
  let recentBackupAvailable = true;
  requiredSheets.forEach(name => {
    sheets[name] = {
      getLastColumn: () => headersBySheet[name].length,
      getRange: () => ({ getValues: () => [headersBySheet[name]] })
    };
  });
  const context = {
    CONFIG: { SPREADSHEET_ID: '', SHEETS: requiredSheets.slice(0, -1) },
    ENTITY_SCHEMAS: Object.fromEntries(schemaNames.map(name => [name, headersBySheet[name]])),
    DOCUMENT_REGISTER_HEADERS_: ['DOCUMENT_ID','DEPARTMENT','NO','LEVEL_DOKUMEN','JENIS_DOKUMEN','DOKUMEN','NOMOR','STATUS_REVISI','TANGGAL_PENGESAHAN','KETERANGAN','WEIGHT','ACT_WEIGHT','SOFT_COPY','HARD_COPY','PLAN_MP','ACTUAL_DISTRIBUSI','NAMA_MP_TERDISTRIBUSI','USER','COMPANY_CODE','PARENT_COMPANY_CODE','REGISTER_SHEET','SOURCE_FILE_NAME','SOURCE_MIME_TYPE','SOURCE_DRIVE_FILE_ID','SOURCE_SHA256','REPOSITORY_STATUS','AUDIT_READINESS','VALIDATION_ISSUES','UPLOADED_AT','UPDATED_AT','CREATED_BY','OWNER_USER_ID'],
    DOCUMENT_REGISTER_HISTORY_HEADERS_: ['EVENT_ID','DOCUMENT_ID','EVENT_TYPE','EVENT_AT','ACTOR_USER_ID','ACTOR_EMAIL','COMPANY_CODE','BEFORE_JSON','AFTER_JSON','SOURCE_SHA256','REASON'],
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties[key] ?? null }) },
    SpreadsheetApp: { openById: () => ({ getSheetByName: name => sheets[name] || null }) },
    DriveApp: { getFolderById: id => ({ getId: () => id }) },
    ScriptApp: { getProjectTriggers: () => [{ getHandlerFunction: () => 'createDatabaseBackup' }] },
    hasRecentSuccessfulDatabaseBackup_: () => recentBackupAvailable,
    success_: data => ({ success: true, data }),
    error_: (status, message) => ({ success: false, status, message })
  };
  vm.createContext(context);
  const validatorStart = source.indexOf('function validateDatabaseSpreadsheet_(spreadsheet) {');
  const backupHelperStart = source.indexOf('function hasRecentSuccessfulDatabaseBackup_(');
  const validatorEnd = backupHelperStart;
  const helperStart = source.indexOf('function getHealthReadiness_() {');
  const helperEnd = source.indexOf('function getSpreadsheet_()', helperStart + 1);
  assert.ok(validatorStart >= 0 && validatorEnd > validatorStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const readinessHelpers = source.slice(helperStart, helperEnd);
  vm.runInContext(source.slice(validatorStart, validatorEnd) + readinessHelpers, context);
  context.hasRecentSuccessfulDatabaseBackup_ = () => recentBackupAvailable;
  const ready = context.getHealthReadiness_();
  assert.equal(ready.success, true);
  assert.equal(ready.data.status, 'ready');
  assert.deepEqual(JSON.parse(JSON.stringify(ready.data.checks)), {
    spreadsheetAccessible: true,
    schemaReady: true,
    googleOAuthConfigured: true,
    backupFolderAccessible: true,
    dailyBackupTriggerInstalled: true,
    recentSuccessfulBackup: true,
    backupReady: true,
    missingSheetCount: 0,
    missingSheets: [],
    invalidSchemaSheetCount: 0,
    invalidSchemaSheets: []
  });
  assert.equal(JSON.stringify(ready).includes('test-sheet-id'), false);
  assert.equal(JSON.stringify(ready).includes('test-client.apps'), false);

  const missingBackupTriggerContext = {
    ...context,
    ScriptApp: { getProjectTriggers: () => [] }
  };
  vm.createContext(missingBackupTriggerContext);
  vm.runInContext(source.slice(validatorStart, validatorEnd) + readinessHelpers, missingBackupTriggerContext);
  missingBackupTriggerContext.hasRecentSuccessfulDatabaseBackup_ = () => recentBackupAvailable;
  const missingBackupTrigger = missingBackupTriggerContext.getHealthReadiness_();
  assert.equal(missingBackupTrigger.data.status, 'not_ready');
  assert.equal(missingBackupTrigger.data.checks.dailyBackupTriggerInstalled, false);
  assert.equal(missingBackupTrigger.data.checks.backupReady, false);

  recentBackupAvailable = false;
  const staleBackup = context.getHealthReadiness_();
  assert.equal(staleBackup.data.status, 'not_ready');
  assert.equal(staleBackup.data.checks.recentSuccessfulBackup, false);
  recentBackupAvailable = true;

  headersBySheet.hazards = headersBySheet.hazards.filter(header => header !== 'riskScore');
  const invalidSchema = context.getHealthReadiness_();
  assert.equal(invalidSchema.data.status, 'not_ready');
  assert.equal(invalidSchema.data.checks.schemaReady, false);
  assert.equal(invalidSchema.data.checks.invalidSchemaSheetCount, 1);

  sheets.hazards = null;
  const missingSheet = context.getHealthReadiness_();
  assert.equal(missingSheet.data.status, 'not_ready');
  assert.equal(missingSheet.data.checks.missingSheetCount, 1);
  assert.equal(missingSheet.data.checks.invalidSchemaSheetCount, 0);

});


test('browser authentication token and cached user profile persist across installed-PWA restarts', () => {
  const apiSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'api.ts'), 'utf8');
  const authStateSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'auth-state.ts'), 'utf8');
  assert.match(apiSource, /window\.localStorage\.getItem\(TOKEN_KEY\)/);
  assert.match(apiSource, /window\.localStorage\.setItem\(TOKEN_KEY, token\)/);
  assert.match(apiSource, /window\.localStorage\.removeItem\(TOKEN_KEY\)/);
  assert.match(apiSource, /window\.sessionStorage\.getItem\(TOKEN_KEY\)/); // legacy migration
  assert.match(authStateSource, /localStorage\.setItem\('hdos_current_user'/);
  assert.match(authStateSource, /localStorage\.getItem\('hdos_current_user'/);
  assert.match(authStateSource, /localStorage\.removeItem\('hdos_current_user'/);
  assert.match(authStateSource, /sessionStorage\.removeItem\('hdos_current_user'/); // legacy cleanup
});


test('login attempt reservation atomically checks and increments the five-minute limit', () => {
  const reserve = extractFunction('reserveLoginAttempt_', 'clearLoginFailures_');
  assert.match(reserve, /LockService\.getScriptLock\(\)/);
  assert.match(reserve, /lock\.waitLock\(5000\)/);
  assert.match(reserve, /attempts >= 10/);
  assert.match(reserve, /cache\.put\(key, String\(attempts \+ 1\), 300\)/);
  assert.match(reserve, /lock\.releaseLock\(\)/);
  const loginStart = source.indexOf('function login_(payload)');
  const loginEnd = source.indexOf('function register_(payload)', loginStart);
  const login = source.slice(loginStart, loginEnd);
  assert.match(login, /reserveLoginAttempt_\(email\)/);
  assert.doesNotMatch(login, /isLoginRateLimited_|recordLoginFailure_/);
});

test('Operational CREATE allocates a monotonic unique register code inside the Script Lock', () => {
  const start = source.indexOf('function createRecord_(');
  const end = source.indexOf('function isExpectedPicaStateCurrent_(', start + 1);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const create = source.slice(start, end);
  const lockStart = create.indexOf('lock.waitLock(');
  const codeAllocation = create.indexOf('buildEntityCode_(entity, sheet)');
  const uniquenessCheck = create.indexOf('isEntityCodeInUse_(sheet, code)');
  const append = create.indexOf('sheet.appendRow(');
  assert.ok(lockStart >= 0 && codeAllocation > lockStart);
  assert.ok(uniquenessCheck > codeAllocation);
  assert.ok(append > uniquenessCheck);
  assert.ok(create.indexOf('getExistingRecordForCreate_(sheet, id, user, safePayload)') < codeAllocation);
  assert.ok(create.indexOf('getExistingRecordForCreate_(sheet, id, user, safePayload)', create.indexOf('lock.waitLock(')) > lockStart);
});

test('Register code generator advances from the highest existing sequence, not row count', () => {
  const start = source.indexOf('function getEntityCodePrefix_(');
  const end = source.indexOf('function logAudit_(', start);
  assert.ok(start >= 0 && end > start);
  const properties = new Map();
  const context = {
    Date: class extends Date { constructor() { super('2026-11-15T00:00:00Z'); } },
    String, Math, Number,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => properties.get(key) || null,
      setProperty: (key, value) => { properties.set(key, value); }
    }) }
  };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end), context);
  let rows = [['id','code'],['1','HAZ-2026-001'],['2','HAZ-2026-008'],['3','HAZ-2026-ABC']];
  const makeSheet = () => ({
    getName: () => 'hazards',
    getLastRow: () => rows.length,
    getLastColumn: () => 2,
    getRange: (r,c,n,w) => ({ getValues: () => rows.slice(r-1,r-1+n).map(row => row.slice(c-1,c-1+w)) })
  });
  assert.equal(context.buildEntityCode_('hazards', makeSheet()), 'HAZ-2026-009');
  assert.equal(context.isEntityCodeInUse_(makeSheet(), 'HAZ-2026-008'), true);
  assert.equal(context.isEntityCodeInUse_(makeSheet(), 'HAZ-2026-009'), false);
  rows = [['id','code'],['1','HAZ-2026-001']];
  assert.equal(context.buildEntityCode_('hazards', makeSheet()), 'HAZ-2026-010');
  assert.equal(properties.get('HDOS_CODE_SEQUENCE_HAZARDS_2026'), '10');
});


test('PICA approval stages must follow Foreman → SPV HSE sequence', () => {
  const context = {};
  vm.createContext(context);
  const start = source.indexOf('function isPicaApprovalSequenceValid_(');
  const end = source.indexOf('function enforcePicaClosureRules_(', start + 1);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  vm.runInContext(source.slice(start, end), context);

  const valid = context.isPicaApprovalSequenceValid_;
  assert.equal(valid({ foreman: false, spvHse: false, ktt: false }, 'foreman'), true);
  assert.equal(valid({ foreman: false, spvHse: true, ktt: false }, 'spvHse'), false);
  assert.equal(valid({ foreman: true, spvHse: false }, 'spvHse'), true);
  assert.equal(valid({ foreman: true, spvHse: true }, 'spvHse'), true);
  assert.equal(valid({ foreman: true, spvHse: true }, 'ktt'), false);
  assert.equal(valid({ foreman: true, spvHse: true }, 'unknown'), false);
});


test('PICA approval updates enforce verified role, one stage at a time, and strict sequence', () => {
  const context = {
    isObject_: value => Boolean(value && typeof value === 'object' && !Array.isArray(value)),
    error_: (status, message) => ({ status, message })
  };
  vm.createContext(context);
  const start = source.indexOf('function enforcePicaApprovalStageRules_(');
  const end = source.indexOf('function enforcePicaClosureRules_(', start + 1);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  vm.runInContext(source.slice(start, end), context);
  const enforce = context.enforcePicaApprovalStageRules_;

  const base = { status: 'WAITING_HSE', approvalStages: { foreman: false, spvHse: false } };
  const foreman = { id: 'u-foreman', email: 'foreman@cgg.co.id', displayName: 'Foreman', roles: ['Foreman Safety'], roleVerified: true };
  const spv = { id: 'u-spv', email: 'spv@cgg.co.id', displayName: 'SPV HSE', roles: ['SPV HSE'], roleVerified: true };
  const sameActorSpv = { id: 'u-foreman', email: 'foreman@cgg.co.id', roles: ['SPV HSE'], roleVerified: true };
  const ktt = { roles: ['KTT'], roleVerified: true };
  const admin = { roles: ['Admin CGG'], roleVerified: true };

  const foremanApproval = { approvalStages: { foreman: true } };
  assert.equal(enforce(base, foremanApproval, foreman), null);
  assert.equal(foremanApproval.foremanApprovedByUserId, 'u-foreman');
  assert.equal(foremanApproval.foremanApprovedByEmail, 'foreman@cgg.co.id');
  assert.equal(enforce(base, { approvalStages: { spvHse: true } }, spv).status, 409);
  assert.equal(enforce(base, { approvalStages: { foreman: true } }, spv).status, 403);
  assert.equal(enforce(base, { approvalStages: { foreman: true } }, { roles: ['Foreman Safety'], roleVerified: false }).status, 403);
  assert.equal(enforce(base, { approvalStages: { foreman: true, spvHse: true } }, foreman).status, 403);
  assert.equal(enforce(base, { approvalStages: { foreman: true } }, admin).status, 403);
  assert.equal(enforce(base, { approvalStages: { ktt: true } }, ktt).status, 400);
  const approvedByDifferentAccount = { ...base, approvalStages: { foreman: true }, foremanApprovedByUserId: 'u-foreman', foremanApprovedByEmail: 'foreman@cgg.co.id' };
  const spvApproval = { approvalStages: { foreman: true, spvHse: true } };
  assert.equal(enforce(approvedByDifferentAccount, spvApproval, spv), null);
  assert.equal(spvApproval.spvHseApprovedByUserId, 'u-spv');
  assert.equal(enforce(approvedByDifferentAccount, { approvalStages: { foreman: true, spvHse: true } }, sameActorSpv).status, 403);
  assert.equal(enforce({ ...base, approvalStages: { foreman: true } }, { approvalStages: { foreman: true, spvHse: true } }, spv).status, 409);
  assert.equal(enforce(approvedByDifferentAccount, { approvalStages: { foreman: true, spvHse: true }, foremanApprovedByUserId: 'spoof' }, spv).status, 403);
  assert.equal(enforce(base, { approvalStages: { ktt: true } }, ktt).status, 400);
  assert.equal(enforce({ ...base, approvalStages: { foreman: true } }, { approvalStages: { foreman: false } }, foreman).status, 403);
  assert.equal(enforce(base, { approvalStages: [] }, foreman).status, 400);
  assert.equal(enforce({ ...base, status: 'OPEN' }, { approvalStages: { foreman: true } }, foreman).status, 409);
});


test('PICA closure rules reject unauthorized, incomplete, and invalid status transitions', () => {
  const context = {
    isAdminCGG_: user => Boolean(user && user.roles && user.roles.includes('Admin CGG')),
    isDepartmentHSE_: user => Boolean(user && user.roleVerified === true && (user.roles || []).some(role => ['Foreman Safety', 'SPV HSE'].includes(role))),
    isDepartmentForemanOrAbove_: (record, user) => Boolean(user && user.roleVerified === true && String(record.picDepartment || '').toLowerCase() === String(user.department || '').toLowerCase() && (user.roles || []).some(role => ['Foreman', 'Supervisor', 'Superintendent', 'SPV', 'SPT', 'KTT', 'Project Manager'].includes(role))),
    error_: (status, message) => ({ status, message }),
    Utilities: { formatDate: () => '2026-11-09' },
    Session: { getScriptTimeZone: () => 'Asia/Jakarta' },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => key === 'HDOS_PHOTO_FOLDER_CGG' ? 'photo-folder-cgg' : null }) },
    DriveApp: {
      getFileById: id => ({
        getParents: () => {
          let available = true;
          return {
            hasNext: () => available,
            next: () => { available = false; return { getId: () => 'photo-folder-cgg' }; }
          };
        },
        getUrl: () => 'https://drive.google.com/file/d/photo',
        getMimeType: () => 'image/jpeg'
      })
    }
  };
  vm.createContext(context);
  const start = source.indexOf('function enforcePicaClosureRules_(');
  const end = source.indexOf('function ', start + 12);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  vm.runInContext(source.slice(start, end), context);
  const enforce = context.enforcePicaClosureRules_;

  const pic = { email: 'pic@example.test', roles: ['Employee'], roleVerified: false };
  const foreman = { email: 'foreman@example.test', displayName: 'Foreman', roles: ['Foreman Safety'], roleVerified: true };
  const pica = { status: 'OPEN', assignedToEmail: 'pic@example.test', correctiveAction: '', evidencePhotoUrl: '', evidencePhotoFileId: '', approvalStages: { foreman: false, spvHse: false, ktt: false } };

  assert.equal(enforce({ ...pica, status: 'CLOSED' }, { status: 'PROGRESS' }, pic).status, 403);
  assert.equal(enforce(pica, { completionDate: '2026-11-09' }, pic).status, 403);
  assert.equal(enforce(pica, { status: 'WAITING_HSE' }, { ...pic, email: 'other@example.test' }).status, 403);
  assert.equal(enforce(pica, { status: 'WAITING_HSE' }, pic).status, 400);
  assert.equal(enforce({ ...pica, correctiveAction: 'Perbaikan dilakukan' }, { status: 'WAITING_HSE' }, pic).status, 400);
  const hazardPica = {
    ...pica,
    source: 'HAZARD',
    companyCode: 'CGG',
    correctiveAction: 'Perbaikan dilakukan',
    evidencePhotoUrl: 'https://drive.google.com/file/d/photo',
    evidencePhotoFileId: 'photo-1'
  };
  assert.equal(enforce(hazardPica, { status: 'WAITING_HSE', evidencePhotoUrl: hazardPica.evidencePhotoUrl, evidencePhotoFileId: hazardPica.evidencePhotoFileId }, pic).status, 400,
    'Hazard PICA without closure method must be rejected even when valid photo evidence exists.');
  const validHazardSubmission = {
    status: 'WAITING_HSE',
    closureMethod: 'Mengganti komponen rusak dan memasang pengaman',
    evidencePhotoUrl: hazardPica.evidencePhotoUrl,
    evidencePhotoFileId: hazardPica.evidencePhotoFileId
  };
  assert.equal(enforce(hazardPica, validHazardSubmission, pic), null,
    'Hazard PICA with closure method and verified tenant Drive photo should be accepted.');
  assert.ok(validHazardSubmission.submittedAt);
  assert.match(source, /'status', 'correctiveAction', 'closureMethod', 'evidencePhotoUrl'/,
    'GAS PICA API allowlist must accept the closure method field.');
  assert.match(picaStoreSource, /'status', 'correctiveAction', 'closureMethod', 'evidencePhotoUrl'/,
    'Local PICA mutation allowlist must accept the closure method field.');
  const nonHazardPica = { ...hazardPica, source: 'INSPECTION' };
  assert.equal(enforce(nonHazardPica, {
    status: 'WAITING_HSE',
    evidencePhotoUrl: nonHazardPica.evidencePhotoUrl,
    evidencePhotoFileId: nonHazardPica.evidencePhotoFileId
  }, pic), null, 'Non-Hazard PICA must not be forced to provide a Hazard-specific closure method.');
  assert.equal(enforce({ ...pica, status: 'WAITING_HSE' }, { status: 'CLOSED' }, foreman), null);
  const admin = { id: 'admin-1', email: 'admin@cgg.example', displayName: 'Admin CGG', roles: ['Admin CGG'], roleVerified: true, companyCode: 'CGG' };
  const adminHazardPica = { ...hazardPica, status: 'PROGRESS' };
  const adminDirectClose = { status: 'CLOSED' };
  assert.equal(enforce(adminHazardPica, adminDirectClose, admin), null,
    'Admin CGG may directly close a pre-production Hazard PICA without PIC registration, approval stages, or uploaded evidence.');
  assert.equal(adminDirectClose.adminOverride, true);
  assert.equal(adminDirectClose.hseValidatedRole, 'Admin CGG');
  assert.equal(adminDirectClose.completionDate, '2026-11-09');
  assert.equal(enforce({ ...hazardPica, status: 'OPEN' }, { status: 'CLOSED' }, admin), null,
    'Admin CGG may directly close a newly created OPEN Hazard PICA for pre-production testing.');
  assert.equal(enforce({ ...pica, status: 'WAITING_HSE' }, { status: 'CLOSED' }, { ...foreman, roleVerified: false }).status, 403);
  assert.equal(enforce({ ...pica, status: 'WAITING_HSE' }, { status: 'CLOSED' }, foreman), null);
  assert.equal(enforce({ ...pica, status: 'WAITING_HSE', approvalStages: { foreman: false, spvHse: false } }, { status: 'CLOSED' }, foreman), null);
  assert.equal(enforce({ ...pica, status: 'WAITING_HSE', approvalStages: { foreman: true, spvHse: true } }, { status: 'CLOSED' }, { email: 'spv@example.test', displayName: 'SPV HSE', roles: ['SPV HSE'], roleVerified: true }), null);
  const multiRoleCloser = {
    id: 'user-spv-1',
    email: 'spv@example.test',
    displayName: 'SPV HSE',
    roles: ['Foreman Safety', 'SPV HSE'],
    roleVerified: true
  };
  const serverStampedClosure = {
    status: 'CLOSED',
    hseValidatedBy: 'forged name',
    hseValidatedRole: 'Foreman Safety',
    hseValidatedByUserId: 'forged-user',
    hseValidatedByEmail: 'forged@example.test',
    hseValidatedAt: 'forged-time'
  };
  assert.equal(enforce({
    ...pica,
    status: 'WAITING_HSE',
    approvalStages: { foreman: true, spvHse: true }
  }, serverStampedClosure, multiRoleCloser), null);
  assert.equal(serverStampedClosure.hseValidatedBy, 'SPV HSE');
  assert.equal(serverStampedClosure.hseValidatedRole, 'SPV HSE',
    'SPV HSE is recorded as the highest HSE role when an account has both HSE roles.');
  assert.equal(serverStampedClosure.hseValidatedByUserId, 'user-spv-1');
  assert.equal(serverStampedClosure.hseValidatedByEmail, 'spv@example.test');
  assert.notEqual(serverStampedClosure.hseValidatedAt, 'forged-time');
  assert.match(source, /hseValidatedByUserId: scopedPayload\.hseValidatedByUserId \|\| null/);
  assert.match(source, /hseValidatedByEmail: scopedPayload\.hseValidatedByEmail \|\| null/);
  assert.equal(enforce({ ...pica, status: 'WAITING_HSE', approvalStages: { foreman: true } }, { status: 'PROGRESS', rejectionReason: 'Perlu perbaikan' }, foreman).status, 409);
  assert.equal(enforce({ ...pica, status: 'WAITING_HSE' }, { status: 'PROGRESS' }, foreman).status, 400);
  assert.equal(enforce(pica, { status: 'NOT_A_STATUS' }, pic).status, 400);
});

test('PICA approval actor identity is immutable and two different accounts are required', () => {
  assert.match(source, /foremanApprovedByUserId/);
  assert.match(source, /spvHseApprovedByUserId/);
  assert.match(source, /Persetujuan Foreman Safety dan SPV HSE wajib dilakukan oleh dua akun yang berbeda/);
  assert.match(source, /Identitas persetujuan Foreman Safety belum tercatat/);
  assert.match(source, /approvalAuditFields/);
  assert.match(picaStoreSource, /current\.foremanApprovedByUserId === sessionUser\.id/);
  assert.match(picaStoreSource, /updated\.foremanApprovedByUserId/);
  assert.match(picaStoreSource, /updated\.spvHseApprovedByUserId/);
});


test('PICA final closure requires HSE or Admin, not duplicate approval stages', () => {
  assert.ok(source.includes('const isFinalPicaCloser = isAdmin || isHSEValidator;'));
  assert.doesNotMatch(source, /if \(!isAdmin && \(approvalStages\.foreman !== true \|\| approvalStages\.spvHse !== true\)\)/);
  assert.ok(source.includes("PICA tidak dapat dikembalikan setelah proses persetujuan dimulai."));
  assert.ok(source.includes("Persetujuan PICA hanya dapat dilakukan setelah PIC mengajukan penyelesaian."));
  assert.ok(source.includes("const requiredRole = stageKey === 'foreman' ? 'Foreman Safety' : 'SPV HSE';"));
  assert.ok(source.includes("roles.indexOf(requiredRole) < 0"));
});

test('PICA close action requires only Foreman Safety and SPV HSE approvals', () => {
  assert.match(picaUiSource, /isAdminCGG \|\| isHSEValidator/);
  assert.doesNotMatch(picaUiSource, /approvalStagesFor\(selectedPica\)\.ktt/);
  assert.match(picaUiSource, /Pengajuan penyelesaian dapat dilakukan PIC atau Foreman ke atas pada departemen terkait/);
  assert.match(picaUiSource, /Metode penutupan temuan Hazard wajib diisi/);
  assert.match(source, /closureMethod/);
  assert.match(picaStoreSource, /approvalStages: current\.approvalStages \|\| \{ foreman: false, spvHse: false \}/);
  assert.match(picaStoreSource, /if \(!isAdminCGG && !isHSEValidator\)/);
  assert.match(picaStoreSource, /const requiredRole = stage === 'foreman' \? 'Foreman Safety' : 'SPV HSE'/);
  assert.match(picaStoreSource, /Satu permintaan hanya boleh menyetujui satu tahapan yang belum disetujui/);
  assert.match(picaStoreSource, /PICA tidak dapat dikembalikan setelah proses persetujuan dimulai/);
});


test('sync refreshes persisted tenant queue after acquiring the cross-tab lock', () => {
  assert.match(syncEngineSource, /if \(!lock\) \{[\s\S]*?this\.scheduleRetry\(\);[\s\S]*?return false;/);
  assert.match(syncEngineSource, /const persistedQueue = await hdosDB\.getAll<SyncQueueItem>\('queue'\)/);
  assert.match(syncEngineSource, /const ownerAfterQueueRead = this\.getCurrentOwner\(\)/);
  assert.match(syncEngineSource, /this\.queue = persistedQueue\.filter\(item =>/);
  assert.match(syncEngineSource, /hseApi\.authToken !== syncToken/);
});

test('sync safely defers when persisted queue cannot be read', () => {
  assert.match(syncEngineSource, /let persistedQueue: SyncQueueItem\[\]/);
  assert.match(syncEngineSource, /try \{\s*persistedQueue = await hdosDB\.getAll<SyncQueueItem>\('queue'\);\s*\} catch \(error\) \{/);
  assert.match(syncEngineSource, /Antrean lokal gagal dibaca/);
  assert.match(syncEngineSource, /this\.scheduleRetry\(\);\s*return false;/);
});

test('unresolved conflict items are not replayed by an unrelated sync trigger', () => {
  assert.match(syncEngineSource, /if \(item\.status === 'CONFLICT'\) \{[\s\S]*?blockedRecordIds\.add\(itemRecordId\);[\s\S]*?continue;/);
});

test('sync recovery does not reset another tab active lease and timestamps each attempt', () => {
  assert.match(syncEngineSource, /navigator\.locks\.request\(\s*recoveryLockName/);
  assert.match(syncEngineSource, /\{ mode: 'exclusive', ifAvailable: true \}/);
  assert.match(syncEngineSource, /if \(lock && !abandonStaleInitialization\(\)\) await recoverInterruptedQueue\(\)/);
  assert.match(syncEngineSource, /Date\.now\(\) - SYNC_LEASE_TIMEOUT_MS/);
  assert.match(syncEngineSource, /hdosDB\.claimQueueItem<SyncQueueItem>/);
  assert.match(syncEngineSource, /item\.ownerUserId !== owner\?\.userId/);
  assert.match(syncTypesSource, /syncStartedAt\?: string/);
});



test('Admin CGG can reactivate only known Hazard/PICA validation conflicts without changing payloads', () => {
  assert.match(syncEngineSource, /async retryKnownAdminConflicts\(\): Promise<number>/);
  assert.match(syncEngineSource, /!user\?\.roles\?\.includes\('Admin CGG'\)/);
  assert.match(syncEngineSource, /Akun belum memiliki perusahaan untuk penyimpanan foto/);
  assert.match(syncEngineSource, /PICA hasil Hazard\/Inspeksi wajib memiliki departemen/);
  assert.match(syncEngineSource, /Perubahan ditahan karena sinkronisasi perubahan sebelumnya/);
  assert.match(syncEngineSource, /payload asli tidak diubah/);
  assert.match(syncEngineSource, /sourceRefCode/);
});

test('PICA sync omits server-owned completionDate and Admin can recover that exact 403 conflict', () => {
  assert.match(syncEngineSource, /item\.entity === 'pica' && updatePayload/);
  assert.match(syncEngineSource, /delete picaUpdatePayload\.completionDate/);
  assert.match(syncEngineSource, /Tanggal penyelesaian ditetapkan otomatis oleh server\./);
});
 
test('server version propagation commits local record and follow-up queue updates atomically', () => {
  const syncLoopStart = syncEngineSource.indexOf('private async triggerSyncUnlocked');
  const createStart = syncEngineSource.indexOf("item.action === 'CREATE'", syncLoopStart);
  const updateStart = syncEngineSource.indexOf("item.action === 'UPDATE'", createStart);
  const deleteStart = syncEngineSource.indexOf("item.action === 'DELETE'", updateStart);
  assert.ok(createStart >= 0 && updateStart > createStart && deleteStart > updateStart);
  const createBlock = syncEngineSource.slice(createStart, updateStart);
  const updateBlock = syncEngineSource.slice(updateStart, deleteStart);
  for (const block of [createBlock, updateBlock]) {
    assert.match(block, /const versionBundle:/);
    assert.match(block, /versionBundle\.push\(\.\.\.versionedQueueItems\.map/);
    assert.match(block, /await hdosDB\.putBundle\(versionBundle\)/);
    assert.doesNotMatch(block, /await hdosDB\.put\(/);
  }
  assert.match(syncDbSource, /const tx = db\.transaction\(storeNames, 'readwrite'\)/);
});


test('overlapping cloud reconciliation ignores superseded snapshots before cache mutation and publication', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  assert.match(storeSource, /private cloudMergeGeneration = new Map<'inspections' \| 'hazards' \| 'picas' \| 'incidents', number>\(\)/);
  const start = storeSource.indexOf('async mergeCloudOperationalRecords(');
  const end = storeSource.indexOf('async refreshCloudData()', start);
  assert.ok(start >= 0 && end > start);
  const merge = storeSource.slice(start, end);
  assert.match(merge, /const generation = \(this\.cloudMergeGeneration\.get\(entity\) \|\| 0\) \+ 1/);
  assert.match(merge, /const isCurrentMerge = \(\): boolean => this\.cloudMergeGeneration\.get\(entity\) === generation/);
  assert.match(merge, /!isCurrentMerge\(\) \|\| activeOwnerKey\(\) !== ownerKey/);
  assert.match(merge, /activeOwnerKey\(\) !== ownerKey \|\| !isCurrentMerge\(\)/);
});


test('version conflicts preserve local queue payload and capture a tenant-scoped server comparison snapshot', () => {
  assert.match(syncTypesSource, /conflictServerRecord\?: Record<string, unknown>/);
  assert.match(syncTypesSource, /conflictDetectedAt\?: string/);
  const conflictStart = syncEngineSource.indexOf('// Preserve both sides of an optimistic-concurrency conflict.');
  const conflictEnd = syncEngineSource.indexOf('if (itemRecordId) blockedRecordIds.add(itemRecordId);', conflictStart);
  assert.ok(conflictStart >= 0 && conflictEnd > conflictStart);
  const conflictBlock = syncEngineSource.slice(conflictStart, conflictEnd);
  assert.match(conflictBlock, /status === 409 && item\.action === 'UPDATE' && itemRecordId/);
  assert.match(conflictBlock, /hseApi\.getOperationalRecord\(/);
  assert.match(conflictBlock, /String\(remoteRecord\.id \|\| ''\) === itemRecordId/, 'snapshot must match the exact requested record ID');
  assert.match(conflictBlock, /itemRecordId,\s*syncToken/);
  assert.match(conflictBlock, /ownerAfterConflictRead\.userId === owner\.userId/);
  assert.match(conflictBlock, /ownerAfterConflictRead\.companyCode === owner\.companyCode/);
  assert.match(conflictBlock, /item\.conflictServerRecord = remoteRecord/);
  assert.match(conflictBlock, /item\.error = .*perubahan lokal tidak ditimpa/);
  assert.match(syncEngineSource, /await hdosDB\.put\(\s*'queue',\s*item\s*\)/);
  assert.match(syncUiSource, /Bandingkan versi server/);
  assert.match(syncUiSource, /JSON\.stringify\(item\.conflictServerRecord, null, 2\)/);
  assert.match(syncTypesSource, /'RESOLVED'/);
  assert.match(syncTypesSource, /resolvedQueueItemId\?: string/);
  const resolutionStart = syncEngineSource.indexOf('async resolveConflict(');
  const resolutionEnd = syncEngineSource.indexOf('async retryFailedItems()', resolutionStart);
  assert.ok(resolutionStart >= 0 && resolutionEnd > resolutionStart);
  const resolutionBlock = syncEngineSource.slice(resolutionStart, resolutionEnd);
  assert.match(resolutionBlock, /original\.status !== 'CONFLICT'/);
  assert.match(resolutionBlock, /original\.ownerUserId !== owner\.userId/);
  assert.match(resolutionBlock, /hseApi\.authToken !== resolutionToken/, 'resolution must remain bound to the same login session');
  assert.match(resolutionBlock, /serverRecordId !== recordId \|\| !serverUpdatedAt/);
  assert.match(resolutionBlock, /updatedAt: serverUpdatedAt/);
  assert.match(resolutionBlock, /protectedPayload\[key\] = serverRecord\[key\]/);
  assert.match(resolutionBlock, /status: 'RESOLVED'/);
  assert.match(resolutionBlock, /resolvedBy: owner\.userId/);
  assert.match(resolutionBlock, /resolutionOfQueueItemId: original\.id/);
  assert.match(resolutionBlock, /await hdosDB\.putBundle\(/);
  assert.match(resolutionBlock, /persistedQueue\.filter\(/);
  assert.match(resolutionBlock, /startsWith\('Perubahan ditahan karena sinkronisasi perubahan sebelumnya'/);
  assert.match(resolutionBlock, /status: 'PENDING' as const/);
  assert.match(resolutionBlock, /dependentItems\.map\(item => \(\{ storeName: 'queue' as const, item \}\)\)/);
  assert.match(syncEngineSource, /sameRecord && Boolean\(a\.resolutionOfQueueItemId\) !== Boolean\(b\.resolutionOfQueueItemId\)/);

  assert.match(syncEngineSource, /if \(!item \|\| item\.status === 'RESOLVED'\) continue;/);
  assert.match(syncUiSource, /Simpan Revisi & Antrekan Ulang/);
  assert.match(syncUiSource, /JSON\.parse\(rawDraft\)/);

});


test('Repository DELETE serializes lookup, tenant authorization, Drive trashing, and row removal', () => {
  const routeStart = source.indexOf('const repositoryDeleteMatch = path.match(');
  const routeEnd = source.indexOf('const repositoryPreviewMatch =', routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart);
  const route = source.slice(routeStart, routeEnd);
  assert.ok(route.includes('deleteLock.waitLock(10000)'));
  assert.ok(route.includes('finally {\n      deleteLock.releaseLock();'));
  assert.ok(route.indexOf('findRecordRow_(sheet, documentId)') < route.indexOf("String(doc.companyCode || '')"));
  assert.ok(route.indexOf('isRepositoryDriveFile_(repositoryFile)') < route.indexOf('sheet.deleteRow(rowNumber)'));
  assert.ok(route.indexOf('sheet.deleteRow(rowNumber)') < route.indexOf('logAudit_(user, \'REPOSITORY_DOCUMENT_DELETED\''));
  assert.match(route, /alreadyDeleted: true/);
});


test('manual retry never reactivates unresolved CONFLICT or RESOLVED queue items', () => {
  const start = syncEngineSource.indexOf('async retryFailedItems()');
  const end = syncEngineSource.indexOf('async triggerSync()', start + 1);
  assert.ok(start >= 0 && end > start);
  const retryBlock = syncEngineSource.slice(start, end);
  assert.match(retryBlock, /item\.status === 'CONFLICT'/);
  assert.match(retryBlock, /item\.status === 'RESOLVED'/);
  assert.match(retryBlock, /item\.retryCount < MAX_RETRIES/);
  assert.ok(retryBlock.indexOf("item.status === 'CONFLICT'") < retryBlock.indexOf("item.status = 'PENDING'"));
  assert.ok(retryBlock.indexOf("item.status === 'RESOLVED'") < retryBlock.indexOf("item.status = 'PENDING'"));
});

test('IndexedDB synchronous open exceptions do not leave a cached failed initialization promise', () => {
  const initStart = syncDbSource.indexOf('async init(): Promise<IDBDatabase | null>');
  const initEnd = syncDbSource.indexOf('private getFallbackKey(', initStart);
  assert.ok(initStart >= 0 && initEnd > initStart);
  const initBlock = syncDbSource.slice(initStart, initEnd);
  assert.ok(initBlock.indexOf('request = indexedDB.open(DB_NAME, DB_VERSION)') < initBlock.indexOf('this.initPromise = new Promise'));
  const openCatch = initBlock.slice(initBlock.indexOf('} catch (err) {'), initBlock.indexOf('this.initPromise = new Promise'));
  assert.match(openCatch, /this\.initPromise = null/);
  assert.match(openCatch, /return Promise\.reject\(new Error\(/);
});

test('IndexedDB open failures reject instead of silently switching to a split localStorage queue', () => {
  const initStart = syncDbSource.indexOf('async init(): Promise<IDBDatabase | null>');
  const initEnd = syncDbSource.indexOf('private getFallbackKey(', initStart);
  const initBlock = syncDbSource.slice(initStart, initEnd);
  assert.match(initBlock, /return Promise\.reject\(new Error\('IndexedDB tidak dapat dibuka/);
  assert.match(initBlock, /request\.onerror = \(\) => \{[\s\S]*?this\.initPromise = null;[\s\S]*?reject\(new Error\('IndexedDB gagal dibuka/);
  assert.match(initBlock, /typeof window === 'undefined' \|\| !window\.indexedDB\)[\s\S]*?return null/);
});

test('repository and published-form snapshots reconcile atomically without partial cache updates', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const bundleStart = syncDbSource.indexOf('async reconcileSnapshotBundle(');
  const bundleEnd = syncDbSource.indexOf('async putBundle', bundleStart);
  assert.ok(bundleStart >= 0 && bundleEnd > bundleStart);
  const bundle = syncDbSource.slice(bundleStart, bundleEnd);
  assert.match(bundle, /db\.transaction\(storeNames, 'readwrite'\)/);
  assert.match(bundle, /for \(const id of change\.deleteIds\) store\.delete\(id\)/);
  assert.match(bundle, /for \(const record of change\.records\.values\(\)\) store\.put\(record\)/);
  assert.match(bundle, /for \(const \[key, value\] of snapshots\)/);
  assert.match(bundle, /Multi-store snapshot rollback failed/);

  const refreshStart = storeSource.indexOf('async refreshCloudData()');
  const refreshEnd = storeSource.indexOf('subscribe(listener:', refreshStart);
  assert.ok(refreshStart >= 0 && refreshEnd > refreshStart);
  const refresh = storeSource.slice(refreshStart, refreshEnd);
  assert.match(refresh, /await hdosDB\.reconcileSnapshotBundle\(\[/);
  assert.match(refresh, /storeName: 'repository', deleteIds: staleCloudDocuments\.map/);
  assert.match(refresh, /storeName: 'photos', deleteIds: staleCloudDocuments\.map/);
  assert.doesNotMatch(refresh, /await hdosDB\.put\('repository'/);
  assert.doesNotMatch(refresh, /await hdosDB\.delete\('repository'/);

  const formsStart = storeSource.indexOf('async mergePublishedFormDefinitions(');
  const formsEnd = storeSource.indexOf('async addInspection(', formsStart);
  assert.ok(formsStart >= 0 && formsEnd > formsStart);
  const forms = storeSource.slice(formsStart, formsEnd);
  assert.match(forms, /await hdosDB\.reconcileSnapshot\('form-definition', staleIds, nextVisible\)/);
  assert.match(forms, /previousOtherTenants = previous\.filter\(form => !isVisibleToActiveTenant\(form\)\)/);
  assert.match(forms, /getFormVisibilityRecord\(remote, this\.documents\)/);
  assert.match(forms, /if \(shouldPublish && !shouldPublish\(\)\) return;\s*await hdosDB\.reconcileSnapshot/);
  assert.doesNotMatch(forms, /await hdosDB\.put\('form-definition'/);
  assert.doesNotMatch(forms, /await hdosDB\.delete\('form-definition'/);
  assert.match(refresh, /Rekonsiliasi repository gagal; cache sebelumnya dipertahankan/);
  assert.match(refresh, /Rekonsiliasi formulir gagal; cache sebelumnya dipertahankan/);
  assert.match(refresh, /Rekonsiliasi snapshot \$\{entities\[index\]\} gagal; cache lokal dipertahankan/);
  assert.match(forms, /shouldPublish && !shouldPublish\(\)/);
  assert.doesNotMatch(refresh, /this\.formDefinitions = this\.formDefinitions\.filter/);
});

test('standalone published forms survive startup and partial repository refreshes', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const initStart = storeSource.indexOf('async init(): Promise<void>');
  const initEnd = storeSource.indexOf('async refreshCloudData()', initStart);
  assert.ok(initStart >= 0 && initEnd > initStart);
  const init = storeSource.slice(initStart, initEnd);
  assert.match(init, /this\.formDefinitions = this\.formDefinitions\.filter\(form =>\s*isLocalRecordVisible\(\s*getFormVisibilityRecord\(form, this\.documents\)/);
  assert.doesNotMatch(init, /this\.formDefinitions = this\.formDefinitions\.filter\(form => this\.documents\.some/);

  const refreshStart = storeSource.indexOf('async refreshCloudData()');
  const refreshEnd = storeSource.indexOf('subscribe(listener:', refreshStart);
  const refresh = storeSource.slice(refreshStart, refreshEnd);
  assert.match(refresh, /const availableForms = formsResult\.value as unknown as FormDefinition\[\]/);
  assert.doesNotMatch(refresh, /availableDocumentIds/);
});

test('form definition updates cannot change tenant ownership metadata', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const updateStart = storeSource.indexOf('async updateFormDefinition(');
  const updateEnd = storeSource.indexOf('getFormDefinitionByDocumentId(', updateStart);
  assert.ok(updateStart >= 0 && updateEnd > updateStart);
  const update = storeSource.slice(updateStart, updateEnd);
  assert.match(update, /const immutableTenantFields = \{[\s\S]*?companyCode: existingTenant\.companyCode[\s\S]*?ownerCompanyCode: existingTenant\.ownerCompanyCode/);
  for (const field of ['companyCode', 'contractorCode', 'parentCompanyCode', 'subcontractorCode', 'subkonCode', 'ownerCompanyCode']) {
    assert.match(update, new RegExp(field + ': existingTenant\\.' + field));
  }
  assert.match(update, /\.\.\.updates,\s*\.\.\.immutableTenantFields/);
});

test('locally generated form definitions inherit immutable tenant ownership from their source document', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const createStart = storeSource.indexOf('async addFormDefinition(');
  const createEnd = storeSource.indexOf('async updateFormDefinition(', createStart);
  assert.ok(createStart >= 0 && createEnd > createStart);
  const create = storeSource.slice(createStart, createEnd);
  assert.match(create, /const sourceTenant = sourceDocument as unknown as Record<string, unknown>/);
  assert.match(create, /const formTenantFields = \{/);
  assert.match(create, /sourceTenant\.companyCode/);
  assert.match(create, /sourceTenant\.contractorCode/);
  assert.match(create, /sourceTenant\.parentCompanyCode/);
  assert.match(create, /sourceTenant\.subcontractorCode/);
  assert.match(create, /\.\.\.input,\s*\.\.\.formTenantFields/);
});

test('cloud operational snapshot applies tenant-scoped deletes and upserts atomically', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  assert.match(syncDbSource, /async reconcileSnapshot<T extends \{ id: string \}>/);
  const start = syncDbSource.indexOf('async reconcileSnapshot<');
  const end = syncDbSource.indexOf('async putBundle', start);
  assert.ok(start >= 0 && end > start);
  const method = syncDbSource.slice(start, end);
  assert.match(method, /db\.transaction\(storeName, 'readwrite'\)/);
  assert.match(method, /for \(const id of deleteIds\) store\.delete\(id\)/);
  assert.match(method, /for \(const record of records\) store\.put\(record\)/);
  assert.match(method, /tx\.oncomplete = \(\) => resolve\(\)/);
  assert.match(method, /localStorage\.setItem\(key, previous\)/);
  assert.match(method, /let snapshotCaptured = false/);
  assert.match(method, /if \(snapshotCaptured\) \{/);
  const storeStart = storeSource.indexOf('async mergeCloudOperationalRecords(');
  const storeEnd = storeSource.indexOf('async refreshCloudData()', storeStart);
  const merge = storeSource.slice(storeStart, storeEnd);
  assert.match(merge, /await hdosDB\.reconcileSnapshot\(storeName, staleIds, snapshot\)/);
  assert.doesNotMatch(merge, /await hdosDB\.delete\(storeName, local\.id\)/);
});


test('repository deletion atomically removes local metadata, photo, forms, and queues offline delete', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const syncSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const deleteStart = storeSource.indexOf('async deleteDocument(documentId: string)');
  const deleteEnd = storeSource.indexOf('async addFormDefinition(', deleteStart);
  assert.ok(deleteStart >= 0 && deleteEnd > deleteStart);
  const deletion = storeSource.slice(deleteStart, deleteEnd);
  assert.match(deletion, /const deletes = \[/);
  assert.match(deletion, /storeName: 'repository'/);
  assert.match(deletion, /storeName: 'photos'/);
  assert.match(deletion, /storeName: 'form-definition'/);
  assert.match(deletion, /await hdosSync\.enqueueBatch\(\[\], \[[\s\S]*?\], deletes\)/);
  assert.match(deletion, /existing\.cloudStored && hseApi\.baseUrl && hseApi\.isAuthenticated && hdosSync\.getIsOnline\(\)/);
  assert.match(deletion, /await hseApi\.deleteRepositoryDocument\(documentId\);[\s\S]*?await hdosDB\.reconcileSnapshotBundle/);
  assert.doesNotMatch(deletion, /await hdosDB\.delete\(/);
  assert.match(syncSource, /deletes: Array<\{ storeName: StoreName; id: string \}> = \[\]/);
  assert.match(syncSource, /await hdosDB\.reconcileSnapshotBundle\(/);
  assert.match(syncSource, /deleteIds: deletes\.filter\(entry => entry\.storeName === storeName\)/);
});


test('repository metadata and original binary are committed atomically during upload', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'RepositoryModule.tsx'), 'utf8');
  const addStart = storeSource.indexOf('async addDocument(');
  const addEnd = storeSource.indexOf('async updateDocument(', addStart);
  assert.ok(addStart >= 0 && addEnd > addStart);
  const add = storeSource.slice(addStart, addEnd);
  assert.match(add, /localFile\?: \{ blob: Blob/);
  assert.match(add, /await hdosDB\.putBundle\(\[/);
  assert.match(add, /storeName: 'repository', item: newDocument/);
  assert.match(add, /storeName: 'photos'/);
  assert.match(add, /id: `document-file-\$\{newDocument\.id\}`/);
  const uploadStart = moduleSource.indexOf('const handleCreateDoc');
  const uploadEnd = moduleSource.indexOf('const closeOriginalPreview', uploadStart);
  assert.ok(uploadStart >= 0 && uploadEnd > uploadStart);
  const upload = moduleSource.slice(uploadStart, uploadEnd);
  assert.match(upload, /store\.addDocument\([\s\S]*?blob: selectedFile[\s\S]*?ownerCompanyCode:/);
  assert.doesNotMatch(upload, /await hdosDB\.put\('photos', storedFile\)/);
});


test('Repository preview and form generation abort when the active account changes mid-operation', () => {
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'RepositoryModule.tsx'), 'utf8');
  assert.match(moduleSource, /const captureRepositorySession = \(\): RepositorySessionSnapshot =>/);
  assert.match(moduleSource, /const isRepositorySessionCurrent = \(snapshot: RepositorySessionSnapshot\): boolean =>/);
  assert.match(moduleSource, /hseApi\.authToken === snapshot\.token/);
  const previewStart = moduleSource.indexOf('const handlePreviewOriginal = async');
  const previewEnd = moduleSource.indexOf('const handleDownloadDoc = async', previewStart);
  const preview = moduleSource.slice(previewStart, previewEnd);
  assert.match(preview, /const sessionSnapshot = captureRepositorySession\(\)/);
  assert.match(preview, /await hseApi\.previewRepositoryFile\(doc\.id\);\s*assertRepositorySessionCurrent\(sessionSnapshot\)/);
  assert.ok(preview.indexOf('assertRepositorySessionCurrent(sessionSnapshot)') < preview.indexOf('URL.createObjectURL(blob)'));
  const generateStart = moduleSource.indexOf('const handleGenerateForm = async');
  const generateEnd = moduleSource.indexOf('// Automatically convert existing local Repository documents', generateStart);
  const generate = moduleSource.slice(generateStart, generateEnd);
  assert.match(generate, /const sessionSnapshot = captureRepositorySession\(\)/);
  assert.match(generate, /await extractDocumentText\([\s\S]*?assertRepositorySessionCurrent\(sessionSnapshot\)/);
  assert.match(generate, /await extractChecklistItemsFromDocument\([\s\S]*?assertRepositorySessionCurrent\(sessionSnapshot\)/);
  assert.match(generate, /assertRepositorySessionCurrent\(sessionSnapshot\);\s*if \(existingForm\)/);
  assert.match(generate, /await store\.addFormDefinition\(formInput\);\s*assertRepositorySessionCurrent\(sessionSnapshot\)/);
});

test('Repository upload and delete flows stop after the active account changes', () => {
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'RepositoryModule.tsx'), 'utf8');
  const createStart = moduleSource.indexOf('const handleCreateDoc = async');
  const createEnd = moduleSource.indexOf('const closeOriginalPreview =', createStart);
  const create = moduleSource.slice(createStart, createEnd);
  assert.match(create, /const sessionSnapshot = captureRepositorySession\(\)/);
  assert.match(create, /await hdosDB\.init\(\);\s*assertRepositorySessionCurrent\(sessionSnapshot\)/);
  assert.match(create, /await fileToBase64\(selectedFile\);\s*assertRepositorySessionCurrent\(sessionSnapshot\)/);
  assert.match(create, /await hseApi\.uploadRepositoryDocument\([\s\S]*?assertRepositorySessionCurrent\(sessionSnapshot\)/);
  assert.match(create, /await store\.updateDocument\([\s\S]*?assertRepositorySessionCurrent\(sessionSnapshot\)/);
  assert.match(create, /if \(!isRepositorySessionCurrent\(sessionSnapshot\)\) return/);
  assert.match(create, /assertRepositorySessionCurrent\(sessionSnapshot\);\s*await store\.deleteDocument\(newDoc\.id\)/);
  const deleteStart = moduleSource.indexOf('const handleDeleteDocument = async');
  const deleteEnd = moduleSource.indexOf('const handleGenerateForm = async', deleteStart);
  const remove = moduleSource.slice(deleteStart, deleteEnd);
  assert.match(remove, /const sessionSnapshot = captureRepositorySession\(\)/);
  assert.match(remove, /await store\.deleteDocument\(doc\.id\);\s*assertRepositorySessionCurrent\(sessionSnapshot\)/);
  assert.match(remove, /if \(isRepositorySessionCurrent\(sessionSnapshot\)\)/);
});

test('Repository store document mutations bind ownership and publication to the initiating session', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const addStart = storeSource.indexOf('async addDocument(');
  const updateStart = storeSource.indexOf('async updateDocument(', addStart);
  const deleteStart = storeSource.indexOf('async deleteDocument(', updateStart);
  const formStart = storeSource.indexOf('async addFormDefinition(', deleteStart);
  assert.ok(addStart >= 0 && updateStart > addStart && deleteStart > updateStart && formStart > deleteStart);
  const add = storeSource.slice(addStart, updateStart);
  const update = storeSource.slice(updateStart, deleteStart);
  const remove = storeSource.slice(deleteStart, formStart);
  assert.match(add, /const sessionToken = hseApi\.authToken/);
  assert.match(add, /ownerUserId: sessionUser\.id/);
  assert.match(add, /\.\.\.tenantFields/);
  assert.match(add, /if \(!isCurrentSession\(\)\)[\s\S]*?Dokumen tidak dipublikasikan ke akun yang baru/);
  assert.match(update, /if \(!isCurrentSession\(\)\)[\s\S]*?Perubahan tidak dipublikasikan ke akun yang baru/);
  assert.match(update, /const immutableTenantFields: Pick<DocumentItem, 'companyCode' \| 'parentCompanyCode' \| 'ownerUserId'> = \{[\s\S]*?parentCompanyCode: existing\.parentCompanyCode[\s\S]*?ownerUserId: existing\.ownerUserId/);
  assert.match(update, /\.\.\.immutableTenantFields/);
  assert.match(remove, /await hseApi\.deleteRepositoryDocument\(documentId\);\s*if \(!isCurrentSession\(\)\)/);
  assert.match(remove, /await hdosSync\.enqueueBatch\([\s\S]*?if \(!isCurrentSession\(\)\)/);
  assert.match(remove, /if \(!isCurrentSession\(\)\)[\s\S]*?Muat ulang Repository akun aktif/);
});

test('Repository clears selected document and preview state when the tenant changes', () => {
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'RepositoryModule.tsx'), 'utf8');
  assert.match(moduleSource, /Clear account-bound UI state immediately when the active tenant changes/);
  assert.match(moduleSource, /setSelectedDoc\(null\);[\s\S]*?setModalNewDocOpen\(false\);[\s\S]*?URL\.revokeObjectURL\(originalFileUrl\)/);
  assert.match(moduleSource, /\[sessionUser\?\.id, sessionUser\?\.companyCode, sessionUser\?\.parentCompanyCode\]\);/);
  assert.match(moduleSource, /hseApi\.authToken, hseApi\.baseUrl, store\.documents\.length/);
});

test('form-definition store writes do not publish into a newer account session', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const addStart = storeSource.indexOf('async addFormDefinition(');
  const addEnd = storeSource.indexOf('async updateFormDefinition(', addStart);
  const updateStart = addEnd;
  const updateEnd = storeSource.indexOf('getFormDefinitionByDocumentId(', updateStart);
  assert.ok(addStart >= 0 && addEnd > addStart && updateEnd > updateStart);
  const add = storeSource.slice(addStart, addEnd);
  const update = storeSource.slice(updateStart, updateEnd);
  for (const method of [add, update]) {
    assert.match(method, /const sessionToken = hseApi\.authToken/);
    assert.match(method, /const sessionGeneration = this\.initGeneration/);
    assert.match(method, /currentUser\?\.id === sessionUser\?\.id/);
    assert.match(method, /hseApi\.authToken === sessionToken/);
    assert.match(method, /await hdosDB\.put\('form-definition'/);
    assert.match(method, /if \(!isCurrentSession\(\)\)[\s\S]*?Data tidak dipublikasikan ke akun yang baru/);
  }
});

test('central Repository snapshots are tenant-filtered before entering the shared client store', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const setterStart = storeSource.indexOf('setCentralRepositoryDocuments(documents: DocumentItem[]): void');
  const setterEnd = storeSource.indexOf('async mergeCloudOperationalRecords(', setterStart);
  assert.ok(setterStart >= 0 && setterEnd > setterStart);
  const setter = storeSource.slice(setterStart, setterEnd);
  assert.match(setter, /const user = AuthState\.getUser\(\)/);
  assert.match(setter, /const allowedCompanyCodes = this\.getAllowedCompanyCodes\(\)/);
  assert.match(setter, /documents\.filter\(document => Boolean\(user\) && isLocalRecordVisible\(/);
  assert.doesNotMatch(setter, /isGlobalDocument/);
  assert.match(setter, /this\.documents = documents\.filter\(document =>/);
  assert.match(setter, /this\.notify\(\)/);
  assert.doesNotMatch(setter, /this\.documents = documents;/);
});

test('tenant store initialization cannot publish stale account snapshots after a session switch', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const initStart = storeSource.indexOf('async init(): Promise<void>');
  const initEnd = storeSource.indexOf('setCentralRepositoryDocuments(', initStart);
  assert.ok(initStart >= 0 && initEnd > initStart);
  const init = storeSource.slice(initStart, initEnd);
  assert.ok(storeSource.includes('private initGeneration = 0'));
  assert.ok(init.includes('const generation = ++this.initGeneration'));
  assert.ok(init.includes('const initialOwnerKey = initialUser?.id'));
  assert.ok(init.includes('const initialToken = hseApi.authToken'));
  assert.ok(init.includes('generation === this.initGeneration'));
  assert.ok(init.includes('activeOwnerKey === initialOwnerKey'));
  assert.ok(init.includes('hseApi.authToken === initialToken'));
  assert.ok(init.includes("await hdosSync.init();\n    if (!isCurrentInitialization()) return;"));
  // Independent IndexedDB stores load together; the tenant/session guard
  // must run before any of the local snapshots are published.
  assert.match(init, /const \[\s*storedInspections,[\s\S]*?storedFormDefinitions,\s*\] = await Promise\.all\(\[/);
  assert.match(init, /hdosDB\.getAll<Inspection>\('inspection'\)/);
  assert.match(init, /hdosDB\.getAll<Hazard>\('hazard'\)/);
  assert.match(init, /hdosDB\.getAll<PICA>\('pica'\)/);
  assert.match(init, /hdosDB\.getAll<Incident>\('incident'\)/);
  assert.match(init, /if \(!isCurrentInitialization\(\)\) return;\s*this\.inspections = storedInspections/);
  // Independent cloud reference masters are fetched concurrently.
  assert.match(init, /Promise\.allSettled\(\[\s*hseApi\.listLocations\(\),\s*hseApi\.listCompanies\(\),\s*\]\)/);
  assert.ok(init.includes('setContractorsFromCompanyMaster(companiesResult.value, isCurrentInitialization)'));
  // Cloud snapshots run after local data is exposed and must not block startup.
  assert.match(init, /void this\.refreshCloudData\(\)\.catch\(/);
  assert.doesNotMatch(init, /await this\.refreshCloudData\(\)/);
  assert.ok(init.includes('setContractorsFromCompanyMaster(companiesResult.value, isCurrentInitialization)'));
});


test('sync queue recovery stops after account, token, or initialization generation changes', () => {
  const syncSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const initStart = syncSource.indexOf('async init(): Promise<void>');
  const initEnd = syncSource.indexOf('getIsOnline(): boolean', initStart);
  assert.ok(initStart >= 0 && initEnd > initStart);
  const init = syncSource.slice(initStart, initEnd);
  assert.match(init, /if \(this\.queueOwnerKey !== requestedOwnerKey\) \{[\s\S]*?this\.queue = \[\];[\s\S]*?hdosEvents\.emit\('sync:queue_updated', \[\]\)/);
  assert.match(init, /const requestedToken = hseApi\.authToken/);
  assert.match(init, /initGeneration !== this\.initGeneration/);
  assert.match(init, /activeOwnerKey === requestedOwnerKey && hseApi\.authToken === requestedToken/);
  assert.match(init, /const abandonStaleInitialization = \(\): boolean =>/);
  assert.match(init, /if \(abandonStaleInitialization\(\)\) return;/);
  assert.match(init, /await hdosDB\.put\('queue', item\);\s*if \(abandonStaleInitialization\(\)\) return;/);
  assert.match(init, /if \(lock && !abandonStaleInitialization\(\)\) await recoverInterruptedQueue\(\)/);
  assert.match(init, /if \(isCurrentInitialization\(\)\) void this\.triggerSync\(\)/);
  assert.match(init, /Do not clear a newer initialization's queue snapshot/);
});


test('store tenant ownership keys use the same Admin CGG company fallback as sync engine', () => {
  const storeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'store.ts'), 'utf8');
  const syncSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  assert.match(storeSource, /function getUserCompanyCode\(user: ReturnType<typeof AuthState\.getUser>\): string/);
  assert.match(storeSource, /user\?\.companyCode \|\| \(\(user\?\.roles \|\| \[\]\)\.includes\('Admin CGG'\) \? 'CGG' : ''\)/);
  assert.match(storeSource, /getUserCompanyCode\(initialUser\)/);
  assert.match(storeSource, /getUserCompanyCode\(activeUser\)/);
  assert.match(storeSource, /getUserCompanyCode\(currentUser\)/);
  assert.match(storeSource, /getUserCompanyCode\(active\)/);
  assert.match(syncSource, /user\.companyCode \|\| \(\(user\.roles \|\| \[\]\)\.includes\('Admin CGG'\) \? 'CGG' : ''\)/);
});


test('sync initialization invalidates its queue scope when persisted queue read fails', () => {
  const syncSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const initStart = syncSource.indexOf('async init(): Promise<void>');
  const initEnd = syncSource.indexOf('getIsOnline(): boolean', initStart);
  assert.ok(initStart >= 0 && initEnd > initStart);
  const init = syncSource.slice(initStart, initEnd);
  const readStart = init.indexOf("storedQueue = await hdosDB.getAll<SyncQueueItem>('queue')");
  const readEnd = init.indexOf('if (abandonStaleInitialization()) return;', readStart);
  assert.ok(readStart >= 0 && readEnd > readStart);
  const read = init.slice(readStart, readEnd);
  assert.match(read, /catch \(error\)/);
  assert.match(read, /this\.queue = \[\]/);
  assert.match(read, /this\.queueOwnerKey = ''/);
  assert.match(read, /hdosEvents\.emit\('sync:queue_updated', \[\]\)/);
  assert.match(read, /throw error/);
});


test('sync replay reads each queued operation from the latest snapshot after server-version propagation', () => {
  const syncSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const replayStart = syncSource.indexOf('const blockedRecordIds = new Set<string>()');
  const replayEnd = syncSource.indexOf('this.lastSyncTime =', replayStart);
  assert.ok(replayStart >= 0 && replayEnd > replayStart);
  const replay = syncSource.slice(replayStart, replayEnd);
  assert.match(replay, /const orderedQueueIds = \[\.\.\.this\.queue\][\s\S]*?\.map\(queued => queued\.id\)/);
  assert.match(replay, /for \(const queuedId of orderedQueueIds\) \{\s*let item = this\.queue\.find\(queued => queued\.id === queuedId\)/);
  assert.match(replay, /this\.queue = this\.queue\.map\(current => updatedById\.get\(current\.id\) \|\| current\)/);
  assert.doesNotMatch(replay, /for \(const item of \[\.\.\.this\.queue\]\.sort\(compareQueueItemsByTime\)\)/);
});


test('mobile evidence photo picker offers separate rear-camera and gallery choices', () => {
  const picker = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'common', 'PhotoSourcePicker.tsx'), 'utf8');
  const inspection = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'InspectionModule.tsx'), 'utf8');
  const hazard = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'HazardModule.tsx'), 'utf8');
  const incident = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'IncidentModule.tsx'), 'utf8');
  const contractor = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'ContractorModule.tsx'), 'utf8');
  assert.match(picker, /capture="environment"/);
  assert.match(picker, /galleryInput\.current\?\.click\(\)/);
  assert.match(picker, /cameraInput\.current\?\.click\(\)/);
  assert.match(picker, /Pilih dari Galeri/);
  assert.match(picker, /Ambil Foto/);
  for (const source of [inspection, hazard, incident, contractor]) assert.match(source, /PhotoSourcePicker/);
  for (const source of [inspection, hazard]) assert.match(source, /10 \* 1024 \* 1024/);
  assert.match(picker, /multiple/);
});


test('operational photo uploads carry an idempotency key and GAS reuses committed evidence on retry', () => {
  const api = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'api.ts'), 'utf8');
  const offlinePhotos = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'offline-photos.ts'), 'utf8');
  const gas = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');
  assert.match(api, /fileBase64: string; uploadKey: string/);
  assert.match(offlinePhotos, /uploadKey: `hdos-\$\{photo\.id\}`/);
  assert.match(gas, /HDOS_UPLOAD_KEY:/);
  assert.match(gas, /existingFile\.getDescription\(\)/);
  assert.match(gas, /existingFile\.getId\(\)/);
  assert.match(gas, /file\.setDescription\(marker\)/);
});


test('inspection and hazard evidence is persisted locally and uploaded during queue replay', () => {
  const inspection = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'InspectionModule.tsx'), 'utf8');
  const hazard = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'HazardModule.tsx'), 'utf8');
  const offlinePhotos = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'offline-photos.ts'), 'utf8');
  const sync = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const backup = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'backup.ts'), 'utf8');
  for (const ui of [inspection, hazard]) {
    assert.match(ui, /saveOfflineOperationalPhoto\(/);
    assert.match(ui, /localPhotoIds,/);
    assert.doesNotMatch(ui, /uploadOperationalPhoto/);
  }
  assert.match(offlinePhotos, /await hdosDB\.put\('photos', record\)/);
  assert.match(offlinePhotos, /photo\.ownerUserId !== owner\.userId/);
  assert.match(offlinePhotos, /uploadKey: `hdos-\$\{photo\.id\}`/);
  assert.match(sync, /getById<OfflineOperationalPhoto>\('photos', localId\)/);
  assert.match(sync, /uploadOfflineOperationalPhoto\(localPhoto\)/);
  assert.match(sync, /delete cloudPayload\.localPhotoId/);
  assert.match(sync, /delete cloudPayload\.localPhotoIds/);
  assert.match(sync, /const completedPhotoIds = Array.from\(new Set\(/);
  assert.match(sync, /storeName: 'photos' as const, deleteIds: completedPhotoIds/);
  assert.match(backup, /await encodeBinary\(scoped\)/);
  assert.match(backup, /storeName === 'photos'/);
  assert.match(backup, /photo\.ownerUserId === owner\.userId/);
  assert.match(backup, /item\.ownerUserId !== owner\.userId/);
  assert.match(backup, /new Blob\(\[bytes\]/);
});

test('PICA evidence photos are stored offline and uploaded during queued UPDATE replay', () => {
  assert.match(picaUiSource, /saveOfflineOperationalPhoto\(evidencePhotoFile\)/);
  assert.match(picaUiSource, /offline:\$\{localPhotoId\}/);
  assert.match(picaUiSource, /diunggah otomatis saat sinkronisasi/);
  assert.match(syncTypesSource, /evidencePhotoFileId\?: string;[\s\S]*?localPhotoId\?: string;/);
  assert.match(syncEngineSource, /item\.action === 'UPDATE'[\s\S]*?originalPayload\.localPhotoId/);
  assert.match(syncEngineSource, /delete \(updatePayload as Record<string, unknown>\)\.localPhotoId/);
  assert.match(syncEngineSource, /const laterUpdates = persistedQueue\.filter/);
  assert.match(syncEngineSource, /evidencePhotoFileId: photoFileId,[\s\S]*?evidencePhotoUrl: photoUrl/);
  assert.match(syncEngineSource, /const completedPhotoId = item\.payload[\s\S]*?\.localPhotoId/);
});


test('Contractor SIA documents are stored offline and replayed with an idempotent upload key', () => {
  const helper = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'offline-documents.ts'), 'utf8');
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'ContractorModule.tsx'), 'utf8');
  const sync = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const api = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'api.ts'), 'utf8');
  const gas = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');
  assert.match(helper, /kind: 'contractor-sia'/);
  assert.match(helper, /10 \* 1024 \* 1024/);
  assert.match(helper, /uploadKey: `hdos-\$\{document\.id\}`/);
  assert.match(moduleSource, /saveOfflineContractorSia\(file, unit\.id\)/);
  assert.match(moduleSource, /entity: 'contractor-sia'/);
  assert.match(sync, /endpoint === 'contractor-sia'/);
  assert.match(sync, /uploadOfflineContractorSia\(localDocument\)/);
  assert.match(sync, /localDocument\.kind !== 'contractor-sia'/);
  assert.match(api, /uploadKey\?: string/);
  assert.match(gas, /uploadMarkerPrefix = uploadKey \? 'HDOS_SIA_UPLOAD_KEY:'/);
  assert.match(gas, /Utilities\.DigestAlgorithm\.SHA_256/);
  assert.match(gas, /existingDigest !== contentDigest/);
  assert.match(gas, /description !== uploadMarker && description !== uploadMarkerPrefix/);
  assert.match(gas, /expectedFolderName = 'CGG HDOS SIA - ' \+ companyCode/);
  assert.match(gas, /folder\.getName\(\)[\s\S]*?expectedFolderName/);
  assert.match(gas, /folderMarker = 'HDOS_SIA_TENANT:' \+ companyCode/);
  assert.match(gas, /currentFolderMarker && currentFolderMarker !== folderMarker/);
  assert.match(gas, /candidate\.getDescription\(\)/);
});

test('Repository digital-form generation uses tenant-authorized cloud preview and never falls back after a denied preview', () => {
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'RepositoryModule.tsx'), 'utf8');
  const start = moduleSource.indexOf('const handleGenerateForm = async');
  const end = moduleSource.indexOf('// Automatically convert existing local Repository documents', start);
  assert.ok(start >= 0 && end > start);
  const generate = moduleSource.slice(start, end);
  assert.match(generate, /const sessionSnapshot = captureRepositorySession\(\)/);
  assert.match(generate, /if \(hseApi\.baseUrl && sessionUser\) \{[\s\S]*?await hseApi\.previewRepositoryFile\(doc\.id\)[\s\S]*?assertRepositorySessionCurrent\(sessionSnapshot\)/);
  assert.doesNotMatch(generate, /downloadRepositoryDocument/);
  assert.match(generate, /if \(\(!hseApi\.baseUrl \|\| !sessionUser\) && !canUseLocalDocumentFile\(/);
  assert.match(generate, /await extractDocumentText\([\s\S]*?assertRepositorySessionCurrent\(sessionSnapshot\)/);
  assert.match(generate, /await extractChecklistItemsFromDocument\([\s\S]*?assertRepositorySessionCurrent\(sessionSnapshot\)/);
  assert.match(generate, /catch \(error\) \{[\s\S]*?if \(!isRepositorySessionCurrent\(sessionSnapshot\)\) return false/);
});

test('Contractor SIA idempotency lookup and Drive creation are serialized with the Spreadsheet commit', () => {
  const gas = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');
  const start = gas.indexOf('function uploadContractorSia_(');
  const end = gas.indexOf('function previewContractorSia_(', start);
  assert.ok(start >= 0 && end > start);
  const upload = gas.slice(start, end);
  const lock = upload.indexOf('lock.waitLock(10000)');
  const folderLookup = upload.indexOf('folder.getFiles()');
  const driveCreate = upload.indexOf('folder.createFile(');
  const sheetCommit = upload.indexOf('.setValues([buildEntityRow_');
  const release = upload.indexOf('lock.releaseLock()');
  assert.ok(lock >= 0 && folderLookup > lock && driveCreate > lock && sheetCommit > driveCreate && release > sheetCommit);
  assert.match(upload, /uploadMarkerPrefix = uploadKey \? 'HDOS_SIA_UPLOAD_KEY:'/);
  assert.match(upload, /if \(!createdFile && latest\.siaFileId === file\.getId\(\)\) \{[\s\S]*?alreadyApplied = true/);
  assert.match(upload, /if \(committed && !alreadyApplied && oldFileId/);
  assert.match(upload, /if \(!alreadyApplied\) logAudit_\(user, 'CONTRACTOR_SIA_UPLOADED'/);
  assert.match(upload, /if \(createdFile && file\) \{[\s\S]*?file\.setTrashed\(true\)/);
});

test('Contractor SIA queue and offline Blob are removed in one IndexedDB snapshot transaction after upload', () => {
  const sync = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'sync.ts'), 'utf8');
  const start = sync.indexOf("if (endpoint === 'contractor-sia') {");
  const end = sync.indexOf("} else if (endpoint === 'contractor-p2h')", start);
  assert.ok(start >= 0 && end > start);
  const replay = sync.slice(start, end);
  assert.match(replay, /await uploadOfflineContractorSia\(localDocument\)/);
  assert.match(replay, /await hdosDB\.reconcileSnapshotBundle\(\[[\s\S]*?storeName: 'photos', deleteIds: \[payload\.localDocumentId\], records: \[\][\s\S]*?storeName: 'queue', deleteIds: \[item\.id\], records: \[\]/);
  assert.doesNotMatch(replay, /await hdosDB\.delete\('photos', payload\.localDocumentId\)/);
});


test('backup and recovery copies preserve every required sheet dimension and header', () => {
  const names = ['users','companies','locations','forms','inspections','hazards','picas','incidents','audit_logs','backup_logs','contractor_reports','contractor_fleet','contractor_p2h_history','repository'];
  const context = { CONFIG: { SHEETS: names.slice(0, -1) } };
  vm.createContext(context);
  const start = source.indexOf('function normalizeDatabaseCellForComparison_(');
  const end = source.indexOf('function getHealthReadiness_(', start + 1);
  assert.ok(start >= 0 && end > start);
  vm.runInContext(source.slice(start, end), context);
  function makeSpreadsheet(overrides = {}) {
    const sheets = {};
    names.forEach(name => {
      const rows = overrides[name] || [['id','payload'],['record-1','{}']];
      sheets[name] = {
        getLastRow: () => rows.length,
        getLastColumn: () => rows[0].length,
        getRange: (row, column, rowCount, columnCount) => ({
          getValues: () => rows.slice(row - 1, row - 1 + rowCount)
            .map(line => line.slice(column - 1, column - 1 + columnCount))
        })
      };
    });
    return { getSheetByName: name => sheets[name] || null };
  }
  assert.equal(context.compareDatabaseSpreadsheetSnapshots_(makeSpreadsheet(), makeSpreadsheet()).valid, true);
  const rowMismatch = context.compareDatabaseSpreadsheetSnapshots_(makeSpreadsheet(), makeSpreadsheet({hazards:[['id','payload'],['h1','{}'],['h2','{}']]}));
  assert.equal(rowMismatch.valid, false);
  assert.ok(rowMismatch.mismatches.some(item => item.includes('hazards: dimensi')));
  const headerMismatch = context.compareDatabaseSpreadsheetSnapshots_(makeSpreadsheet(), makeSpreadsheet({picas:[['id','wrong'],['p1','{}']]}));
  assert.equal(headerMismatch.valid, false);
  assert.ok(headerMismatch.mismatches.some(item => item.includes('picas: header berbeda')));
  const contentMismatch = context.compareDatabaseSpreadsheetSnapshots_(makeSpreadsheet(), makeSpreadsheet({hazards:[['id','payload'],['record-1','{"status":"CLOSED"}']]}));
  assert.equal(contentMismatch.valid, false);
  assert.ok(contentMismatch.mismatches.some(item => item.includes('hazards: isi berbeda')));
});


test('operational CREATE retry uses immutable original fingerprint after later record updates', () => {
  const start = source.indexOf('function normalizeCreateValue_(');
  const end = source.indexOf('function getExistingRecordForCreate_(', start);
  assert.ok(start >= 0 && end > start);
  const context = {
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_algorithm, value) => Array.from(String(value)).map(char => char.charCodeAt(0)),
      base64EncodeWebSafe: bytes => bytes.map(byte => String.fromCharCode(byte)).join('')
    }
  };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end), context);

  const original = {
    id: 'hazard-001',
    companyCode: 'SLS',
    description: 'Retak pada tangga akses',
    riskMatrix: { severity: 3, likelihood: 2 }
  };
  const fingerprint = context.createPayloadFingerprint_(original);
  const updatedRecord = {
    ...original,
    description: 'Tangga akses telah diperbaiki',
    status: 'CLOSED',
    _createFingerprint: fingerprint
  };

  assert.equal(context.isSameCreatePayload_(updatedRecord, original), true);
  assert.equal(context.isSameCreatePayload_(updatedRecord, {
    ...original, description: 'Temuan berbeda'
  }), false);
  assert.equal(context.isSameCreatePayload_({
    id: 'legacy-001', description: 'Legacy finding'
  }, { id: 'legacy-001', description: 'Legacy finding' }), true);
});


test('Contractor Passport guidance reflects implemented offline P2H photo and SIA upload flows', () => {
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'ContractorModule.tsx'), 'utf8');
  assert.match(moduleSource, /Bukti foto inspeksi disimpan di perangkat dan diunggah saat sinkronisasi/);
  assert.match(moduleSource, /dokumen SIA mengikuti antrean unggah yang sama/);
  assert.doesNotMatch(moduleSource, /Dokumen bukti inspeksi dan lampiran SIA masih dalam tahap pengembangan/);
  assert.match(moduleSource, /saveOfflineOperationalPhoto\(file\)/);
  assert.match(moduleSource, /saveOfflineContractorSia\(file, unit\.id\)/);
});


test('CREATE fingerprint survives Spreadsheet payload round-trip and cannot be replaced by UPDATE', () => {
  const parseStart = source.indexOf('function parseRowValues_(');
  const parseEnd = source.indexOf('function parseRow_(', parseStart);
  const buildStart = source.indexOf('function buildEntityRow_(');
  const buildEnd = source.indexOf('function findRecordRow_(', buildStart);
  assert.ok(parseStart >= 0 && parseEnd > parseStart);
  assert.ok(buildStart >= 0 && buildEnd > buildStart);

  const context = {};
  vm.createContext(context);
  vm.runInContext(
    source.slice(parseStart, parseEnd) + '\n' + source.slice(buildStart, buildEnd),
    context
  );

  const headers = ['id', 'code', 'status', 'createdAt', 'updatedAt', 'payload'];
  const original = {
    id: 'hazard-roundtrip-01',
    code: 'HZ-2026-001',
    status: 'OPEN',
    createdAt: '2026-11-10T00:00:00.000Z',
    updatedAt: '2026-11-10T00:00:00.000Z',
    description: 'Retak pada tangga akses',
    _createFingerprint: 'immutable-server-fingerprint'
  };
  const row = context.buildEntityRow_('inspections', original, headers);
  const restored = context.parseRowValues_('inspections', headers, row);
  assert.equal(restored._createFingerprint, original._createFingerprint);

  const updateStart = source.indexOf('function updateRecord_(');
  const updateEnd = source.indexOf('// ============================================================\n// PARSE SHEET ROW', updateStart);
  assert.ok(updateStart >= 0 && updateEnd > updateStart);
  const updateSource = source.slice(updateStart, updateEnd);
  assert.match(updateSource, /_createFingerprint:\s*old\._createFingerprint/);
  assert.match(updateSource, /Object\.assign\(\{\}, old, safePayload, \{/);
});


test('Hazard submission prevents duplicate clicks while the offline photo and record are being saved', () => {
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'HazardModule.tsx'), 'utf8');
  assert.match(moduleSource, /useRef, useState/);
  assert.match(moduleSource, /const submittingRef = useRef\(false\)/);
  assert.match(moduleSource, /if \(submittingRef\.current\) return/);
  assert.match(moduleSource, /submittingRef\.current = true;[\s\S]*?for \(const file of hazardPhotos\) localPhotoIds\.push\(await saveOfflineOperationalPhoto\(file\)\)/);
  assert.match(moduleSource, /finally \{\s*submittingRef\.current = false;\s*setSubmitting\(false\);\s*\}/);
});

test('Repository inspection submission prevents duplicate clicks until record creation settles', () => {
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'InspectionModule.tsx'), 'utf8');
  assert.match(moduleSource, /useRef, useState/);
  assert.match(moduleSource, /const submittingRef = useRef\(false\)/);
  assert.match(moduleSource, /if \(submittingRef\.current\) return/);
  assert.match(moduleSource, /submittingRef\.current = true;[\s\S]*?for \(const file of inspectionPhotos\) localPhotoIds\.push\(await saveOfflineOperationalPhoto\(file\)\)/);
  assert.match(moduleSource, /finally \{\s*submittingRef\.current = false;\s*setSubmitting\(false\);\s*\}/);
});


test('PICA actions are protected from repeated clicks and validate evidence file constraints', () => {
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'PICAModule.tsx'), 'utf8');
  assert.match(moduleSource, /useRef, useState/);
  assert.match(moduleSource, /const busyRef = useRef\(false\)/);
  assert.equal((moduleSource.match(/if \(busyRef\.current\) return;/g) || []).length, 5);
  assert.equal((moduleSource.match(/busyRef\.current = false; setBusy\(false\);/g) || []).length, 5);
  assert.match(moduleSource, /image\/jpeg', 'image\/png', 'image\/webp/);
  assert.match(moduleSource, /evidencePhotoFile\.size > 5 \* 1024 \* 1024/);
});


test('Hazard-origin PICA requires a closure method in UI, local store, and GAS persistence', () => {
  assert.match(picaUiSource, /selectedPica\.source === 'HAZARD' && !closureMethod\.trim\(\)/);
  assert.match(picaUiSource, /Metode penutupan temuan Hazard \*/);
  assert.match(picaUiSource, /closureMethod: closureMethod\.trim\(\)/);
  assert.match(picaStoreSource, /current\.source === 'HAZARD' && !String\(updates\.closureMethod \|\| current\.closureMethod \|\| ''\)\.trim\(\)/);
  assert.match(picaStoreSource, /'status', 'correctiveAction', 'closureMethod', 'evidencePhotoUrl'/);
  assert.match(source, /existingRecord\.source \|\| ''\)\.trim\(\)\.toUpperCase\(\) === 'HAZARD' && !String\(requestedPayload\.closureMethod/);
  assert.match(source, /'status', 'correctiveAction', 'closureMethod', 'evidencePhotoUrl'/);
});

test('PICA final closure allows Admin CGG override and otherwise requires verified SPV HSE plus ordered approvals', () => {
  const helperStart = source.indexOf('function enforcePicaClosureRules_(');
  const helperEnd = source.indexOf('function createSessionResponse_(', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const evidenceFile = {
    getUrl: () => 'https://drive.google.com/file/d/evidence-admin/view',
    getMimeType: () => 'image/jpeg',
    getParents: () => {
      let returned = false;
      return { hasNext: () => !returned, next: () => { returned = true; return { getId: () => 'cgg-photo-folder' }; } };
    }
  };
  const context = {
    error_: (status, message) => ({ status, message }),
    isAdminCGG_: (user) => Boolean(user && user.roles && user.roles.some(role => String(role || '').trim() === 'Admin CGG')),
    isDepartmentHSE_: user => Boolean(user && user.roleVerified === true && (user.roles || []).some(role => ['Foreman Safety', 'SPV HSE'].includes(role))),
    isDepartmentForemanOrAbove_: (record, user) => Boolean(user && user.roleVerified === true && String(record.picDepartment || '').toLowerCase() === String(user.department || '').toLowerCase() && (user.roles || []).some(role => ['Foreman', 'Supervisor', 'Superintendent', 'SPV', 'SPT', 'KTT', 'Project Manager'].includes(role))),
    isCompanyAdmin_: () => false,
    DriveApp: { getFileById: () => evidenceFile },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'cgg-photo-folder' }) },
    Utilities: { formatDate: () => '2026-11-11' },
    Session: { getScriptTimeZone: () => 'Asia/Jakarta' },
    Date
  };
  vm.createContext(context);
  vm.runInContext(source.slice(helperStart, helperEnd), context);
  const existing = {
    status: 'WAITING_HSE',
    approvalStages: { foreman: false, spvHse: false },
    assignedToEmail: 'pic@example.com',
    source: 'HAZARD',
    correctiveAction: 'Perbaikan telah diselesaikan',
    closureMethod: 'Perbaikan fisik selesai',
    evidencePhotoUrl: 'https://drive.google.com/file/d/evidence-admin/view',
    evidencePhotoFileId: 'evidence-admin',
    companyCode: 'CGG'
  };
  const adminPayload = { status: 'CLOSED' };
  const admin = context.enforcePicaClosureRules_(existing, adminPayload, { roles: ['Admin CGG'], roleVerified: false, email: 'admin@example.com', displayName: 'Admin HDOS' });
  assert.equal(admin, null);
  assert.equal(adminPayload.hseValidatedRole, 'Admin CGG');
  assert.equal(adminPayload.adminOverride, true);
  const spvWithoutStages = context.enforcePicaClosureRules_(existing, { status: 'CLOSED' }, { roles: ['SPV HSE'], roleVerified: true, email: 'spv@example.com' });
  assert.equal(spvWithoutStages, null);
  const approved = { status: 'WAITING_HSE', approvalStages: { foreman: true, spvHse: true }, assignedToEmail: 'pic@example.com' };
  const spv = context.enforcePicaClosureRules_(approved, { status: 'CLOSED' }, { roles: ['SPV HSE'], roleVerified: true, email: 'spv@example.com', displayName: 'SPV HSE' });
  assert.equal(spv, null);
  const unverifiedSpv = context.enforcePicaClosureRules_(approved, { status: 'CLOSED' }, { roles: ['SPV HSE'], roleVerified: false, email: 'spv@example.com' });
  assert.equal(unverifiedSpv.status, 403);
  const companyAdmin = context.enforcePicaClosureRules_(existing, { status: 'CLOSED' }, { roles: ['Company Admin'], roleVerified: true, email: 'company-admin@example.com' });
  assert.equal(companyAdmin.status, 403);
});

test('PICA UI reviewer visibility and return permissions match backend HSE roles', () => {
  assert.match(picaUiSource, /const isVerifiedReviewer = sessionUser\?\.roleVerified === true && sessionRoles\.some\(\(role\) => \['Foreman Safety', 'SPV HSE'\]\.includes\(role\)\)/);
  assert.doesNotMatch(picaUiSource, /const isVerifiedReviewer =[^;]*'KTT'|const isVerifiedReviewer =[^;]*'Project Manager'/);
  assert.match(picaUiSource, /isVerifiedReviewer && selectedPica\.status === 'WAITING_HSE'[\s\S]*?Kembalikan ke PIC/);
  assert.match(picaUiSource, /canClosePica && \(isAdminCGG \? selectedPica\.status !== 'CLOSED' : selectedPica\.status === 'WAITING_HSE'\)[\s\S]*?Validasi & Close PICA/);
  assert.match(picaUiSource, /isPIC = \(pica: PICA\) => isAdminCGG \|\|/);
  assert.match(picaStoreSource, /if \(!isAdminCGG && current\.status !== 'WAITING_HSE'\)/);
  assert.match(picaStoreSource, /const canReturnToPIC = sessionUser\?\.roleVerified === true && roles\.some\(\(candidateRole\) => \['Foreman Safety', 'SPV HSE'\]\.includes\(candidateRole\)\)/);
  assert.match(picaStoreSource, /if \(!canReturnToPIC\) throw new Error\('Pengembalian PICA hanya dapat dilakukan Foreman Safety atau SPV HSE yang telah diverifikasi\.'/);
});


test('unverified supervisory roles cannot receive client-side elevated permissions', () => {
  assert.match(authStateSource, /verificationRequiredRoles[\s\S]*?user\.roleVerified !== true[\s\S]*?return false/);
  assert.match(authStateSource, /'SPV HSE', 'Foreman Safety'/);
});


test('frontend API routes have corresponding GAS handlers', () => {
  const routes = [
    '/api/health/ready', '/api/auth/login', '/api/users',
    '/api/auth/google', '/api/auth/google/onboard',
    '/api/public/companies', '/api/companies',
    '/api/contractor/fleet', '/api/contractor/reports',
    '/api/locations', '/api/audit', '/api/repository',
    '/api/photos', '/api/forms', '/api/auth/logout', '/api/me'
  ];
  for (const route of routes) {
    assert.ok(apiSource.includes(route), 'Frontend route exists: ' + route);
    assert.ok(source.includes(route), 'GAS route handler exists: ' + route);
  }
  for (const entity of ['inspections', 'hazards', 'picas', 'incidents']) {
    assert.ok(apiSource.includes('/api/' + entity) || apiSource.includes('${entity}'),
      'Frontend operational route exists: ' + entity);
    assert.ok(source.includes(entity), 'GAS operational route exists: ' + entity);
  }
});


test('verified Foreman Safety and SPV HSE approval-stage PATCH is not treated as a PIC resubmission', () => {
  const approvalSource = source.slice(
    source.indexOf("const allowedKeys = nextStatus === 'CLOSED'"),
    source.indexOf("const scopedPayload =", source.indexOf("const allowedKeys = nextStatus === 'CLOSED'"))
  );
  assert.match(approvalSource, /nextStatus === 'WAITING_HSE'[\s\S]*?'approvalStages'[\s\S]*?'updatedAt'/);
  assert.match(approvalSource, /const isApprovalStageUpdate = changedKeys\.indexOf\('approvalStages'\) >= 0/);
  assert.match(approvalSource, /if \(isApprovalStageUpdate\)[\s\S]*?if \(!isHSEValidator\)/);
  assert.ok(
    approvalSource.indexOf('if (isApprovalStageUpdate)') <
    approvalSource.indexOf("if (nextStatus === 'WAITING_HSE' || (nextStatus === 'PROGRESS' && oldStatus !== 'WAITING_HSE'))"),
    'Approval-stage PATCH must be handled before the assigned-PIC branch.'
  );
});


test('Admin CGG can close submitted PICA in frontend UI and local store without HSE approval stages', () => {
  assert.match(picaUiSource, /const isAdminCGG = sessionRoles\.includes\('Admin CGG'\)/);
  assert.match(picaUiSource, /const canClosePica = isAdminCGG \|\| isHSEValidator/);
  assert.match(picaUiSource, /isAdminCGG \|\| isHSEValidator/);
  assert.match(picaStoreSource, /if \(!isAdminCGG && !isHSEValidator\)/);
  assert.match(picaStoreSource, /if \(!isAdminCGG && !isHSEValidator\)/);
  assert.match(source, /requestedPayload\.adminOverride = isAdmin/);
  assert.match(source, /'adminOverride', 'updatedAt'/);
});


test('read-only backend diagnostic reports exact blockers without mutating production data', () => {
  const start = source.indexOf('function diagnoseBackendSetup()');
  const end = source.indexOf('function getSpreadsheet_()', start);
  assert.ok(start >= 0 && end > start);
  const diagnostic = source.slice(start, end);
  for (const field of [
    'missingSheets', 'invalidSchemaSheets', 'spreadsheetAccessible',
    'googleOAuthConfigured',
    'backupFolderAccessible', 'dailyBackupTriggerInstalled',
    'recentSuccessfulBackup', 'backupReady', 'schemaReady', 'ready'
  ]) {
    assert.ok(diagnostic.includes(field), 'Diagnostic reports ' + field);
  }
  assert.match(diagnostic, /validateDatabaseSpreadsheet_\(spreadsheet\)/);
  assert.match(diagnostic, /hasRecentSuccessfulDatabaseBackup_\(spreadsheet, 30, backupFolderId\)/);
  assert.match(diagnostic, /Logger\.log\('HDOS BACKEND DIAGNOSTIC:/);
  assert.doesNotMatch(diagnostic, /insertSheet|setValues|setProperty|deleteProperty|createDatabaseBackup\(/);
});


test('backend preparation verifies a full pre-migration backup before schema setup and installs verified backup trigger', () => {
  assert.match(source, /function compareAllSpreadsheetSnapshots_\(sourceSpreadsheet, copySpreadsheet\)/);
  assert.match(source, /const snapshotComparison = compareAllSpreadsheetSnapshots_\(spreadsheet, backupSpreadsheet\)/);
  assert.doesNotMatch(source.slice(source.indexOf('function createDatabaseBackup()'), source.indexOf('function createDatabaseRecoveryCopy(')), /validateDatabaseSpreadsheet_\(backupSpreadsheet\)/);
  const start = source.indexOf('function prepareBackendAfterVerifiedBackup()');
  const end = source.indexOf('function diagnoseBackendSetup()', start);
  assert.ok(start >= 0 && end > start);
  const workflow = source.slice(start, end);
  const backupAt = workflow.indexOf('createDatabaseBackup()');
  const setupAt = workflow.indexOf('setup()');
  const triggerAt = workflow.indexOf('installDailyDatabaseBackupTrigger()');
  const secondBackupAt = workflow.lastIndexOf('createDatabaseBackup()');
  const diagnosticAt = workflow.indexOf('diagnoseBackendSetup()');
  assert.ok(backupAt >= 0 && backupAt < setupAt);
  assert.ok(setupAt < triggerAt && triggerAt < secondBackupAt && secondBackupAt < diagnosticAt);
  assert.doesNotMatch(workflow, /clearOperationalDataForCleanStart|CONFIRM_CLEAN_START|setProperty\('CGG_EMAIL_DOMAINS'/);
});


test('audit events with an idempotency key are safely replayed without duplicate rows', () => {
  const rows = [];
  const sheet = { appendRow: row => rows.push(row) };
  const context = {
    getSheet_: () => sheet,
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_algorithm, value) => Array.from(String(value)).map(char => char.charCodeAt(0)),
      base64EncodeWebSafe: bytes => bytes.map(value => value.toString(16).padStart(2, '0')).join(''),
      formatDate: () => '20261217-120000'
    },
    findRecordRow_: (_sheet, id) => rows.findIndex(row => row[0] === id) + 1 || 0,
    SpreadsheetApp: { flush: () => {} },
    Session: { getScriptTimeZone: () => 'Asia/Makassar' },
    UtilitiesFormatDate: null,
    Date,
    JSON,
    String,
    Object
  };
  vm.createContext(context);
  vm.runInContext(extractFunction('logAudit_', 'getNestedValue_'), context);
  const actor = { id: 'u1', email: 'hse@example.test', roles: ['Foreman Safety'] };
  context.logAudit_(actor, 'CREATE', 'hazards', 'haz-1', { code: 'HAZ-2026-001' }, 'CREATE:hazards:haz-1');
  context.logAudit_(actor, 'CREATE', 'hazards', 'haz-1', { code: 'HAZ-2026-001' }, 'CREATE:hazards:haz-1');
  assert.equal(rows.length, 1);
  assert.match(rows[0][0], /^AUDIT-/);
  assert.equal(JSON.parse(rows[0][2]).recordId, 'haz-1');
  assert.equal(rows[0][3], 'RECORDED');
});

test('CREATE and UPDATE retries re-attempt their stable audit event after a committed write', () => {
  const createStart = source.indexOf('function createRecord_(');
  const createEnd = source.indexOf('function isExpectedPicaStateCurrent_(', createStart);
  const create = source.slice(createStart, createEnd);
  assert.match(create, /if \(existing\) \{[\s\S]*?logAudit_\(user, 'CREATE', entity, id,[\s\S]*?'CREATE:' \+ entity \+ ':' \+ id\)/);
  assert.match(create, /'CREATE:' \+ entity \+ ':' \+ id/);
  const updateStart = source.indexOf('function updateRecord_(');
  const updateEnd = source.indexOf('function findLinkedHazardForPica_(', updateStart);
  const update = source.slice(updateStart, updateEnd);
  assert.match(update, /const updateAuditKey = 'UPDATE:' \+ entity \+ ':' \+ id \+ ':' \+ String\(item\.updatedAt \|\| ''\)/);
  assert.match(update, /logAudit_\(user, 'UPDATE', entity, id, auditDetails, updateAuditKey\)/);
  assert.doesNotMatch(update, /if \(!replayedUpdate\) \{[\s\S]*?logAudit_/);
});


test('published forms linked to deleted Repository documents are excluded while manual forms remain available', () => {
  const helper = extractFunction('isPublishedFormSourceAvailable_', 'isRepositoryDriveFile_');
  const context = {};
  vm.createContext(context);
  vm.runInContext(helper, context);
  const activeDocuments = ['doc-active'];
  assert.equal(context.isPublishedFormSourceAvailable_({ sourceDocumentId: 'doc-active' }, activeDocuments), true);
  assert.equal(context.isPublishedFormSourceAvailable_({ sourceDocumentId: 'doc-deleted' }, activeDocuments), false);
  assert.equal(context.isPublishedFormSourceAvailable_({ title: 'Manual form' }, activeDocuments), true);
  assert.equal(context.isPublishedFormSourceAvailable_({ sourceDocumentId: 'doc-deleted' }, []), false);
  assert.match(source, /isPublishedFormSourceAvailable_\(form, repositoryDocumentIds\)/);
});

test('operational sheet reads and record lookup honor the id header when column A is blank', () => {
  const readStart = source.indexOf('function readAll_(');
  const readEnd = source.indexOf('function readOne_(', readStart);
  const findStart = source.indexOf('function findRecordRow_(');
  const findEnd = source.indexOf('function getEntityCodePrefix_(', findStart);
  assert.ok(readStart >= 0 && readEnd > readStart && findStart >= 0 && findEnd > findStart);
  const values = [
    ['', 'id', 'code'],
    ['', 'haz-1', 'HAZ-001'],
    ['', '', ''],
    ['', 'haz-2', 'HAZ-002']
  ];
  const sheet = {
    getLastRow: () => values.length,
    getLastColumn: () => values[0].length,
    getName: () => 'hazards',
    getRange: (row, column, numRows, numColumns) => ({
      getValues: () => values.slice(row - 1, row - 1 + numRows)
        .map(line => line.slice(column - 1, column - 1 + numColumns))
    })
  };
  const context = {
    getSheet_: () => sheet,
    parseRowValues_: (_name, headers, row) => Object.fromEntries(headers.map((header, index) => [header, row[index]])),
    String,
    Error
  };
  vm.createContext(context);
  vm.runInContext(source.slice(readStart, readEnd) + '\n' + source.slice(findStart, findEnd), context);
  const records = context.readAll_('hazards');
  assert.deepEqual(JSON.parse(JSON.stringify(records)), [
    { '': '', id: 'haz-1', code: 'HAZ-001' },
    { '': '', id: 'haz-2', code: 'HAZ-002' }
  ]);
  assert.equal(context.findRecordRow_(sheet, 'haz-2'), 4);
  assert.equal(context.findRecordRow_(sheet, 'missing'), null);
});


test('incident investigation separation of duties matches both immutable user ID and normalized email', () => {
  const start = source.indexOf('function incidentActorHasInvestigationConflict_(');
  const end = source.indexOf('function ', start + 12);
  assert.notEqual(start, -1, 'incident conflict guard must exist in the GAS backend');
  assert.notEqual(end, -1, 'incident conflict guard must be a standalone function');
  const context = {};
  vm.createContext(context);
  vm.runInContext(source.slice(start, end), context);
  const conflicts = context.incidentActorHasInvestigationConflict_;

  const record = {
    investigatorUserIds: ['investigator-01', 'investigator-02'],
    investigatorEmails: ['lead.hse@example.test', 'second.hse@example.test']
  };
  assert.equal(conflicts(record, { id: 'investigator-01', email: 'other@example.test' }), true,
    'matching investigator user ID must prevent self-verification even if email differs');
  assert.equal(conflicts(record, { id: 'other-user', email: 'LEAD.HSE@example.test ' }), true,
    'normalized investigator email must prevent self-verification if account IDs differ');
  assert.equal(conflicts(record, { id: 'other-user', email: 'independent.hse@example.test' }), false,
    'an independent HSE account must remain eligible to verify effectiveness');
  assert.equal(conflicts({
    investigatorUserId: 'legacy-investigator',
    investigatorEmail: 'legacy.hse@example.test'
  }, { id: 'legacy-investigator', email: 'legacy.hse@example.test' }), true,
    'legacy single-investigator fields must remain protected during migration');
});


test('idempotent replay of a closed Hazard-origin PICA repairs a missing linked Hazard closure', () => {
  const updateStart = source.indexOf('function updateRecord_(');
  const helperStart = source.indexOf('function syncHazardClosedFromPica_(');
  const helperEnd = source.indexOf('function ', helperStart + 12);
  assert.notEqual(updateStart, -1);
  assert.notEqual(helperStart, -1);
  assert.notEqual(helperEnd, -1);
  const updateSource = source.slice(updateStart, source.indexOf('function findLinkedHazardForPica_(', updateStart));
  const helperSource = source.slice(helperStart, helperEnd);

  assert.match(updateSource, /if \(replayedUpdate\) \{[\s\S]*?entity === 'picas'[\s\S]*?item\.status[\s\S]*?'CLOSED'[\s\S]*?item\.source[\s\S]*?'HAZARD'[\s\S]*?syncHazardClosedFromPica_\(item, null\)/,
    'a replayed CLOSED Hazard PICA must retry linked Hazard synchronization');
  assert.match(helperSource, /String\(match\.hazard\.status \|\| ''\)\.trim\(\)\.toUpperCase\(\) === 'CLOSED'\) return null/,
    'repeated reconciliation must not rewrite an already CLOSED Hazard');
  assert.match(helperSource, /sourceRefCode[\s\S]*?companyCode[\s\S]*?hazardCompany !== companyCode/,
    'Hazard matching must retain tenant scope whenever company metadata is available');
  assert.match(helperSource, /matches\.length !== 1/,
    'legacy matching without company metadata must reject ambiguous Hazard links');
});


test('Admin CGG can directly close an OPEN PICA without PIC, approval, or evidence prerequisites', () => {
  const helperStart = source.indexOf('function enforcePicaClosureRules_(');
  const helperEnd = source.indexOf('function createSessionResponse_(', helperStart);
  const context = {
    error_: (status, message) => ({ status, message }),
    isAdminCGG_: user => (user.roles || []).includes('Admin CGG'),
    isDepartmentHSE_: () => false,
    isDepartmentForemanOrAbove_: () => false,
    isCompanyAdmin_: () => false,
    Utilities: { formatDate: () => '2026-12-19' },
    Session: { getScriptTimeZone: () => 'Asia/Makassar' },
    Date
  };
  vm.createContext(context);
  vm.runInContext(source.slice(helperStart, helperEnd), context);
  const payload = { status: 'CLOSED' };
  assert.equal(context.enforcePicaClosureRules_(
    { status: 'OPEN', source: 'INSPECTION', companyCode: 'CGG' },
    payload,
    { roles: ['Admin CGG'], email: 'admin@example.test', displayName: 'Admin CGG' }
  ), null);
  assert.equal(payload.adminOverride, true);
  assert.equal(payload.hseValidatedRole, 'Admin CGG');
  assert.equal(payload.completionDate, '2026-12-19');
  assert.match(picaStoreSource, /const uiSessionUser = hdosAuth\.getCurrentUser\(\)/);
  assert.match(picaStoreSource, /const roles = \[\.\.\.new Set\(\[\.\.\.\(sessionUser\?\.roles \|\| \[\]\), \.\.\.\(uiSessionUser\?\.role \? \[uiSessionUser\.role\] : \[\]\)\]\)\]/);
  assert.match(picaStoreSource, /const syncPayload = updates\.status === 'CLOSED'[\s\S]*?completionDate: current\.completionDate \|\| ''/);
  assert.match(picaUiSource, /Admin CGG has unrestricted PICA close authority/);
});

test('HSE statistics database is persisted in its dedicated Spreadsheet tab and protected for company administrators', () => {
  assert.match(source, /hse_statistics:\s*\['id', 'code', 'workDate', 'companyCode', 'parentCompanyCode', 'createdAt', 'updatedAt', 'payload'\]/);
  assert.match(source, /'hse_statistics'/);
  const setupStart = source.indexOf('function setupDataSheets_(');
  const setupEnd = source.indexOf('function ', setupStart + 12);
  const setupBlock = source.slice(setupStart, setupEnd);
  assert.match(setupBlock, /'hse_statistics'/);
  const routeStart = source.indexOf("if (path === '/api/hse/statistics' && method === 'GET')");
  const routeEnd = source.indexOf('// CONTRACTOR MONTHLY COMPLIANCE REPORTS', routeStart);
  const route = source.slice(routeStart, routeEnd);
  assert.match(route, /GET'[\s\S]*?isAdminCGG_\(user\) && !isCompanyAdmin_\(user\)/);
  assert.match(route, /POST'[\s\S]*?isAdminCGG_\(user\) && !isCompanyAdmin_\(user\)/);
  assert.match(route, /!isAdminCGG_\(user\) && companyCode !== String\(user\.companyCode/);
});

test('only Admin CGG and Company Admin can access HSE statistics in the client access policy', () => {
  const policy = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'core', 'access-policy.ts'), 'utf8');
  assert.match(policy, /if \(isCggAdmin\(user\)\) return true;[\s\S]*?if \(module === 'hse-statistics'\) return Boolean\(user\.roles\?\.includes\('Company Admin'\)\)/);
  assert.match(policy, /module === 'hse-statistics'[\s\S]*?Company Admin/);
});

test('dashboard consumes the authorized HSE statistics API and presents the company rollup', () => {
  const dashboard = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'DashboardModule.tsx'), 'utf8');
  assert.match(dashboard, /const canSeeHSERegister = isOwnerAdmin \|\| isCompanyAdmin/);
  assert.match(dashboard, /hseApi\.listHSEStatistics\(\)/);
  assert.match(dashboard, /Ringkasan Data Operasional & Statistik HSE/);
  assert.match(dashboard, /isOwnerAdmin && Object\.keys\(hseSummary\.companies\)/);
});


test('Repository preview opens its loading shell immediately and skips unused DOCX parsing', () => {
  const moduleSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'components', 'modules', 'RepositoryModule.tsx'), 'utf8');
  const start = moduleSource.indexOf('const handlePreviewOriginal = async');
  const end = moduleSource.indexOf('const handleDownloadDoc = async', start);
  assert.ok(start >= 0 && end > start);
  const preview = moduleSource.slice(start, end);
  assert.ok(preview.indexOf('setPreviewingOriginal(true)') < preview.indexOf('await hseApi.previewRepositoryFile(doc.id)'));
  assert.match(preview, /setOriginalFileLoading\(true\)/);
  assert.match(preview, /if \(doc\.fileType === 'XLSX'\)/);
  assert.doesNotMatch(preview, /doc\.fileType === 'DOCX'/);
  assert.match(preview, /previewRequestRef\.current !== requestId/);
  assert.match(moduleSource, /originalFileLoadingMessage/);
});


test('Repository preview and download reuse one Drive byte read for validation and base64 response', () => {
  const previewStart = source.indexOf('const repositoryPreviewMatch = path.match');
  const previewEnd = source.indexOf('const repositoryFileMatch = path.match', previewStart);
  const downloadEnd = source.indexOf('// CENTRAL MINING AREA MASTER', previewEnd);
  assert.ok(previewStart >= 0 && previewEnd > previewStart && downloadEnd > previewEnd);
  const routes = source.slice(previewStart, downloadEnd);
  assert.equal((routes.match(/const fileBytes = blob\.getBytes\(\)/g) || []).length, 2);
  assert.doesNotMatch(routes, /getRepositoryFileMetadata_\(doc\.fileName \|\| file\.getName\(\), blob\.getBytes\(\)\)/);
  assert.match(routes, /base64: Utilities\.base64Encode\(fileBytes\)/);
});
