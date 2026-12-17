// ============================================================
// CGG HDOS — Google Apps Script Backend
// C-1E-G Normalized HSE Register Connector
//
// Architecture:
//   GitHub Pages
//        ↓
//   Google Apps Script Web App
//        ↓
//   Google Spreadsheet
//
// IMPORTANT:
// - No Render
// - No Express
// - No PostgreSQL
// - IndexedDB remains the local/offline source
//
// C-1E-G:
// - Normalized Hazard Register
// - Normalized PICA Register
// - Legacy 6-column migration
// - Local ID preservation
// - Idempotent CREATE
// - CRUD compatible with frontend
// - Audit trail
// ============================================================


// ============================================================
// CONFIGURATION
// ============================================================

const CONFIG = {
  // Configure the spreadsheet ID in Script Properties as HDOS_SPREADSHEET_ID.
  SPREADSHEET_ID: '',

  SHEETS: [
    'users',
    'companies',
    'locations',
    'forms',
    'inspections',
    'hazards',
    'picas',
    'incidents',
    'audit_logs',
    'backup_logs',
    'contractor_reports',
    'contractor_fleet',
    'contractor_p2h_history'
  ],

  SESSION_TTL:
    21600 // 6 jam
};


// ============================================================
// ENTITY SCHEMAS
// ============================================================

const ENTITY_SCHEMAS = {

  locations: ['id', 'name', 'utm', 'lat', 'lng', 'description', 'zoneType', 'activeHazards', 'activeInspections', 'safetyStatus', 'createdAt', 'updatedAt', 'payload'],
  repository: ['id', 'code', 'title', 'status', 'createdAt', 'updatedAt', 'driveFileId', 'fileName', 'mimeType', 'companyCode', 'parentCompanyCode', 'payload'],
  forms: ['id', 'code', 'title', 'status', 'createdAt', 'updatedAt', 'companyCode', 'parentCompanyCode', 'payload'],


  // ----------------------------------------------------------
  // HAZARD REGISTER
  // ----------------------------------------------------------

  hazards: [
    'id',
    'code',
    'title',
    'category',
    'location',
    'specificLocation',
    'severity',
    'likelihood',
    'riskScore',
    'riskLevel',
    'reporter',
    'reporterRole',
    'status',
    'actionTaken',
    'picaId',
    'photoUrl',
    'aiDetected',
    'aiSuggestions',
    'createdAt',
    'updatedAt',
    'payload'
  ],


  // ----------------------------------------------------------
  // PICA REGISTER
  // ----------------------------------------------------------

  picas: [
    'id',
    'code',
    'source',
    'sourceRefCode',
    'findingDescription',
    'correctiveAction',
    'closureMethod',
    'preventiveAction',
    'picDepartment',
    'picName',
    'targetDate',
    'completionDate',
    'status',
    'daysAging',
    'foremanApproval',
    'spvHseApproval',
    'kttApproval',
    'evidencePhotoUrl',
    'evidencePhotoFileId',
    'createdAt',
    'updatedAt',
    'payload'
  ],


  // ----------------------------------------------------------
  // INSPECTION
  // ----------------------------------------------------------

  inspections: [
    'id',
    'code',
    'status',
    'createdAt',
    'updatedAt',
    'payload'
  ],


  // ----------------------------------------------------------
  // INCIDENT
  // ----------------------------------------------------------

  incidents: [
    'id',
    'code',
    'status',
    'createdAt',
    'updatedAt',
    'payload'
  ],


  // ----------------------------------------------------------
  // AUDIT LOG
  // ----------------------------------------------------------

  audit_logs: [
    'id',
    'code',
    'payload',
    'status',
    'createdAt',
    'updatedAt'
  ],

  backup_logs: [
    'id',
    'createdAt',
    'fileId',
    'fileName',
    'status',
    'triggeredBy',
    'message'
  ],

  contractor_reports: [
    'id', 'code', 'period', 'companyCode', 'parentCompanyCode',
    'status', 'createdAt', 'updatedAt', 'payload'
  ],
  contractor_fleet: [
    'id', 'code', 'companyCode', 'parentCompanyCode', 'unitNumber',
    'unitType', 'brand', 'model', 'ownershipType', 'p2hStatus',
    'p2hLastCheckedAt', 'p2hCheckedBy', 'siaExpiry', 'siaFileId', 'siaFileName', 'siaMimeType', 'status',
    'createdAt', 'updatedAt', 'payload'
  ],
  contractor_p2h_history: [
    'id', 'code', 'fleetId', 'companyCode', 'parentCompanyCode', 'unitNumber',
    'inspectionDate', 'status', 'hourMeter', 'operatorName', 'findings',
    'correctiveAction', 'checkedBy', 'photoFileId', 'photoFileName', 'photoMimeType', 'createdAt', 'payload'
  ]
};


// ============================================================
// SETUP
// ============================================================

function setup() {
  const ss =
    getSpreadsheet_();

  CONFIG.SHEETS.forEach(
    function(name) {
      if (!ss.getSheetByName(name)) {
        ss.insertSheet(name);
      }
    }
  );

  setupUsersSheet_(
    ss
  );

  setupCompaniesSheet_(ss);

  setupDataSheets_(
    ss
  );

  SpreadsheetApp.flush();

  Logger.log(
    'HDOS C-1E-H-ADMIN-QUEUE-RECOVERY setup selesai. Database siap digunakan.'
  );
}


// ============================================================
// USERS SETUP
// ============================================================

function setupCompaniesSheet_(ss) {
  let sheet = ss.getSheetByName('companies');
  if (!sheet) sheet = ss.insertSheet('companies');
  const headers = ['companyCode', 'companyName', 'role', 'parentCompanyCode', 'emailDomains', 'autoProvision', 'status', 'passportStatus', 'picName', 'picContact', 'safetyPassportExpiry'];
  ensureSheetSchema_(sheet, headers);
  sheet.setFrozenRows(1);
  // Populate this protected master sheet with approved companies and verified corporate email domains.
  // Never put public email domains (gmail.com, yahoo.com, outlook.com) in emailDomains.
}

function setupUsersSheet_(ss) {
  const sheet = ss.getSheetByName('users');
  if (!sheet) throw new Error('Sheet users tidak ditemukan.');

  const headers = ['id', 'email', 'password', 'displayName', 'role', 'status', 'passwordHash', 'passwordSalt', 'googleSub', 'companyCode', 'parentCompanyCode', 'position', 'department', 'section', 'roleVerified', 'requestedLevel'];
  ensureSheetSchema_(sheet, headers);
  sheet.setFrozenRows(1);
  // Intentionally do not create a hard-coded demo administrator or default password.
  // Bootstrap the first Admin CGG account manually in the protected users sheet.
}

// ============================================================
// DATA SHEET SETUP
// ============================================================

function setupDataSheets_(
  ss
) {
  const names = [
    'repository',
    'locations',
    'forms',
    'inspections',
    'hazards',
    'picas',
    'incidents',
    'audit_logs',
    'backup_logs',
    'contractor_reports',
    'contractor_fleet',
    'contractor_p2h_history'
  ];

  names.forEach(
    function(name) {
      const existingSheet = ss.getSheetByName(name);
      const desiredHeaders = ENTITY_SCHEMAS[name];
      if (!desiredHeaders) return;
      const sheet = existingSheet || ss.insertSheet(name);
      ensureSheetSchema_(sheet, desiredHeaders);
    }
  );
}


// ============================================================
// SCHEMA ENSURE / MIGRATION
// ============================================================

function ensureSheetSchema_(
  sheet,
  desiredHeaders
) {
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();

  let existingHeaders = [];

  if (lastRow >= 1 && lastColumn >= 1) {
    existingHeaders = sheet
      .getRange(1, 1, 1, lastColumn)
      .getValues()[0]
      .map(function(value) {
        return String(value || '').trim();
      });
  }

  // Legacy six-column records use the dedicated payload migration.
  if (lastRow > 1 && isLegacySchema_(existingHeaders)) {
    migrateLegacyEntityRows_(sheet, existingHeaders, desiredHeaders);
    return;
  }

  // Empty sheets receive the canonical schema directly.
  if (lastRow === 0 || existingHeaders.length === 0) {
    sheet.getRange(1, 1, 1, desiredHeaders.length).setValues([desiredHeaders]);
    sheet.setFrozenRows(1);
    return;
  }

  // Reconcile normalized schemas by header name, never by blindly replacing
  // the header row. This prevents old values being relabelled as other fields
  // when columns were added or reordered between application versions.
  const sourceIndexes = desiredHeaders.map(function(header) {
    return existingHeaders.indexOf(header);
  });
  const mappedIndexes = new Set(
    sourceIndexes.filter(function(index) { return index >= 0; })
  );
  const mergedHeaders = desiredHeaders.slice();

  // Preserve unknown/legacy columns at the end instead of silently discarding
  // data that may have been written by a newer or customized deployment.
  existingHeaders.forEach(function(header, index) {
    if (mappedIndexes.has(index)) return;
    let preservedHeader = header || ('legacy_column_' + (index + 1));
    if (mergedHeaders.indexOf(preservedHeader) >= 0) {
      preservedHeader += '_legacy_' + (index + 1);
    }
    mergedHeaders.push(preservedHeader);
    sourceIndexes.push(index);
  });

  const schemaMatches =
    mergedHeaders.length === lastColumn &&
    mergedHeaders.every(function(header, index) {
      return header === existingHeaders[index];
    });

  if (!schemaMatches) {
    let remappedRows = [];
    if (lastRow > 1) {
      const existingRows = sheet
        .getRange(2, 1, lastRow - 1, lastColumn)
        .getValues();

      remappedRows = existingRows.map(function(row) {
        return sourceIndexes.map(function(sourceIndex) {
          return sourceIndex >= 0 ? row[sourceIndex] : '';
        });
      });
    }

    sheet.getRange(1, 1, 1, mergedHeaders.length).setValues([mergedHeaders]);

    if (remappedRows.length > 0) {
      sheet.getRange(2, 1, remappedRows.length, mergedHeaders.length)
        .setValues(remappedRows);
    }
  }

  sheet.setFrozenRows(1);
}


// ============================================================
// LEGACY SCHEMA DETECTOR
// ============================================================

function isLegacySchema_(
  headers
) {
  return (
    headers.length === 6 &&
    headers[0] === 'id' &&
    headers[1] === 'code' &&
    headers[2] === 'payload' &&
    headers[3] === 'status' &&
    headers[4] === 'createdAt' &&
    headers[5] === 'updatedAt'
  );
}


// ============================================================
// MIGRATE OLD DATA
// ============================================================

function migrateLegacyEntityRows_(
  sheet,
  oldHeaders,
  desiredHeaders
) {
  const lastRow =
    sheet.getLastRow();

  if (
    lastRow < 2
  ) {
    sheet
      .getRange(
        1,
        1,
        1,
        desiredHeaders.length
      )
      .setValues([
        desiredHeaders
      ]);

    sheet.setFrozenRows(1);
    return;
  }

  const rows =
    sheet
      .getRange(
        2,
        1,
        lastRow - 1,
        oldHeaders.length
      )
      .getValues();

  const oldIndex = {};

  oldHeaders.forEach(
    function(header, index) {
      oldIndex[header] =
        index;
    }
  );

  const migrated =
    rows.map(
      function(row) {
        let payload = {};

        try {
          payload =
            JSON.parse(
              String(
                row[
                  oldIndex.payload
                ] || '{}'
              )
            );
        } catch (error) {
          payload = {};
        }

        const record =
          Object.assign(
            {},
            payload,
            {
              id:
                String(
                  row[
                    oldIndex.id
                  ] || ''
                ),

              code:
                String(
                  row[
                    oldIndex.code
                  ] || ''
                ),

              status:
                String(
                  row[
                    oldIndex.status
                  ] || ''
                ),

              createdAt:
                String(
                  row[
                    oldIndex.createdAt
                  ] || ''
                ),

              updatedAt:
                String(
                  row[
                    oldIndex.updatedAt
                  ] || ''
                )
            }
          );

        return buildEntityRow_(
          sheet.getName(),
          record,
          desiredHeaders
        );
      }
    );

  sheet.clearContents();

  sheet
    .getRange(
      1,
      1,
      1,
      desiredHeaders.length
    )
    .setValues([
      desiredHeaders
    ]);

  if (
    migrated.length > 0
  ) {
    sheet
      .getRange(
        2,
        1,
        migrated.length,
        desiredHeaders.length
      )
      .setValues(
        migrated
      );
  }

  sheet.setFrozenRows(1);

  Logger.log(
    'Migrasi selesai: ' +
    sheet.getName() +
    ' (' +
    migrated.length +
    ' record)'
  );
}


// ============================================================
// WEB APP — GET
// ============================================================

function doGet(
  e
) {
  try {
    const params =
      e &&
      e.parameter
        ? e.parameter
        : {};


    // --------------------------------------------------------
    // DIRECT HEALTH CHECK
    // --------------------------------------------------------

    if (
      params.path ===
        '/api/health/live' ||
      (
        !params.path &&
        !params.method
      )
    ) {
      return respond_(
        success_({
          status: 'live',
          service:
            'CGG HDOS Google Apps Script',
          version:
            'C-1E-H-ADMIN-QUEUE-RECOVERY'
        })
      );
    }


    const result =
      handleRoute_(
        String(
          params.method ||
            'GET'
        ).toUpperCase(),

        String(
          params.path ||
            '/'
        ),

        {
          token:
            params.token ||
            '',

          payload:
            parseJSON_(
              params.payload ||
                '{}'
            )
        }
      );

    return respond_(
      result
    );

  } catch (err) {
    return respond_(
      error_(
        getErrorStatus_(
          err
        ),
        err
      )
    );
  }
}


// ============================================================
// WEB APP — POST
// ============================================================

function doPost(
  e
) {
  try {
    const body =
      parseRequestBody_(
        e
      );

    const method =
      String(
        body.method ||
          'POST'
      ).toUpperCase();

    const path =
      String(
        body.path ||
          '/'
      );

    const token =
      String(
        body.token ||
          ''
      );

    const payload =
      body.payload !==
      undefined
        ? body.payload
        : {};

    const result =
      handleRoute_(
        method,
        path,
        {
          token:
            token,

          payload:
            payload
        }
      );

    return respond_(
      result
    );

  } catch (err) {
    return respond_(
      error_(
        getErrorStatus_(
          err
        ),
        err
      )
    );
  }
}


// ============================================================
// ROUTING
// ============================================================

function getRepositoryFileMetadata_(fileName, bytes) {
  const extension = String(fileName || '').split('.').pop().toLowerCase();
  const data = bytes || [];

  if (extension === 'pdf') {
    let header = '';
    for (let i = 0; i < Math.min(data.length, 1024); i++) {
      header += String.fromCharCode((Number(data[i]) + 256) % 256);
    }
    if (header.indexOf('%PDF-') < 0) throw httpError_(400, 'Isi berkas tidak sesuai dengan format PDF.');
    return { fileType: 'PDF', mimeType: 'application/pdf' };
  }

  if (extension === 'docx' || extension === 'xlsx') {
    if (data.length < 4 || Number(data[0]) !== 0x50 || Number(data[1]) !== 0x4B || Number(data[2]) !== 0x03 || Number(data[3]) !== 0x04) {
      throw httpError_(400, 'Isi berkas Office tidak valid atau tidak sesuai dengan ekstensi.');
    }
    return extension === 'docx'
      ? { fileType: 'DOCX', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }
      : { fileType: 'XLSX', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  }

  throw httpError_(400, 'Repository hanya menerima berkas PDF, DOCX, atau XLSX.');
}

function publicRepositoryDocument_(doc) {
  if (!doc) return doc;
  const safe = Object.assign({}, doc);
  // Expose storage readiness without leaking the private Google Drive file ID.
  safe.cloudStored = Boolean(doc.driveFileId);
  delete safe.driveFileId;
  delete safe.fileBase64;
  return safe;
}

function isPublishedFormSourceAvailable_(form, repositoryDocumentIds) {
  const sourceDocumentId = String(form && form.sourceDocumentId || '').trim();
  // Legacy/manual forms without a Repository source remain publishable.
  if (!sourceDocumentId) return true;
  return Array.isArray(repositoryDocumentIds) && repositoryDocumentIds.indexOf(sourceDocumentId) !== -1;
}

function isRepositoryDriveFile_(file) {
  if (!file) return false;
  try {
    const folderId = String(PropertiesService.getScriptProperties().getProperty('HDOS_REPOSITORY_FOLDER_ID') || '').trim();
    if (!folderId) return false;
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (String(parents.next().getId()) === folderId) return true;
    }
    return false;
  } catch (error) {
    // Fail closed if Drive metadata cannot prove repository-folder ownership.
    return false;
  }
}

function createRepositoryDocument_(input, bytes, fileMetadata, companyCode, parentCompanyCode, user) {
  const sheet = getSheet_('repository');
  const id = String(input.id || Utilities.getUuid());
  const fileName = String(input.fileName || 'document.bin');
  const lock = LockService.getScriptLock();
  let document = null;
  let createdFile = null;
  let committed = false;

  // Keep the idempotency check, Drive upload, and metadata append in one
  // critical section so simultaneous retries cannot create duplicate files.
  lock.waitLock(10000);
  try {
    const existing = getExistingRecordForCreate_(sheet, id, user);
    if (existing) return publicRepositoryDocument_(existing);

    const props = PropertiesService.getScriptProperties();
    const configuredFolderId = String(props.getProperty('HDOS_REPOSITORY_FOLDER_ID') || '').trim();
    const folder = configuredFolderId
      ? DriveApp.getFolderById(configuredFolderId)
      : DriveApp.createFolder('CGG HDOS Repository');
    if (!configuredFolderId) props.setProperty('HDOS_REPOSITORY_FOLDER_ID', folder.getId());

    const blob = Utilities.newBlob(bytes, fileMetadata.mimeType, fileName);
    createdFile = folder.createFile(blob);
    document = Object.assign({}, input, {
      id: id,
      code: String(input.docNumber || input.code || id),
      driveFileId: createdFile.getId(),
      fileName: fileName,
      fileType: fileMetadata.fileType,
      mimeType: fileMetadata.mimeType,
      fileBase64: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      companyCode: companyCode,
      parentCompanyCode: parentCompanyCode
    });
    delete document.fileBase64;

    const headers = ENTITY_SCHEMAS.repository;
    if (!headers) throw new Error('Schema entity tidak ditemukan: repository');
    sheet.appendRow(buildEntityRow_('repository', document, headers));
    SpreadsheetApp.flush();
    committed = true;
  } catch (error) {
    if (createdFile && !committed) {
      try { createdFile.setTrashed(true); }
      catch (cleanupError) { console.error('[HDOS Repository] Gagal membersihkan file upload yang metadata-nya gagal disimpan.', cleanupError); }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }

  // Audit logging uses its own ScriptLock; it must run after releasing the
  // repository transaction lock. A logging failure must not turn a committed
  // upload into a retryable failure that could create duplicate Drive files.
  try { logAudit_(user, 'CREATE', 'repository', id); }
  catch (auditError) { console.error('[HDOS Repository] Dokumen tersimpan tetapi audit log gagal dicatat.', auditError); }
  return publicRepositoryDocument_(document);
}

function canPreviewRepositoryDocument_(doc, user) {
  return Boolean(doc && isRecordVisibleToUser_(doc, user));
}

function canDownloadRepositoryDocument_(doc, user) {
  if (!doc) return false;
  if (isAdminCGG_(user)) return true;
  const userCompanyCode = String(user.companyCode || '').trim().toUpperCase();
  return userCompanyCode === 'CGG' && isRecordVisibleToUser_(doc, user);
}

function handleRoute_(
  method,
  path,
  params
) {

  // ----------------------------------------------------------
  // HEALTH
  // ----------------------------------------------------------

  if (
    path ===
      '/api/health/live' &&
    method === 'GET'
  ) {
    return success_({
      status: 'live',
      service:
        'CGG HDOS Google Apps Script',
      version:
        'C-1E-H-ADMIN-QUEUE-RECOVERY'
    });
  }

  if (path === '/api/health/ready' && method === 'GET') {
    return getHealthReadiness_();
  }


  // ----------------------------------------------------------
  // LOGIN
  // ----------------------------------------------------------

  if (
    path ===
      '/api/auth/login' &&
    method === 'POST'
  ) {
    return login_(
      params.payload
    );
  }


  if (path === '/api/auth/google' && method === 'POST') {
    return googleLogin_(params.payload);
  }

  if (path === '/api/auth/google/onboard' && method === 'POST') {
    return googleOnboard_(params.payload);
  }

  if (path === '/api/public/companies' && method === 'GET') {
    return listPublicCompanies_();
  }

  // ----------------------------------------------------------
  // AUTHENTICATED ROUTES
  // ----------------------------------------------------------

  const user =
    requireAuth_(
      params.token
    );


  // ----------------------------------------------------------
  // LOGOUT
  // ----------------------------------------------------------

  if (
    path ===
      '/api/auth/logout' &&
    method === 'POST'
  ) {
    if (
      params.token
    ) {
      CacheService
        .getScriptCache()
        .remove(
          'session:' +
          params.token
        );
      PropertiesService.getScriptProperties().deleteProperty('session:' + params.token);
    }

    return success_(
      null
    );
  }


  // ----------------------------------------------------------
  // CENTRAL AUDIT TRAIL — ADMIN CGG ONLY
  // ----------------------------------------------------------
  if (path === '/api/audit' && method === 'GET') {
    if (!isAdminCGG_(user)) return error_(403, 'Audit trail hanya dapat diakses Admin CGG.');
    const rows = readRecentAuditLogs_(500);
    const recent = rows.map(function(row) {
      return {
        id: row.id,
        code: row.code,
        action: row.action || '',
        entity: row.entity || '',
        recordId: row.recordId || '',
        userId: row.userId || '',
        email: row.email || '',
        roles: Array.isArray(row.roles) ? row.roles : [],
        timestamp: row.timestamp || row.createdAt || '',
        details: isObject_(row.details) ? row.details : {},
        status: row.status || ''
      };
    });
    return success_(recent);
  }

  // ----------------------------------------------------------
  // CURRENT USER
  // ----------------------------------------------------------

  if (
    path === '/api/me' &&
    method === 'GET'
  ) {
    return success_(
      publicUser_(
        user
      )
    );
  }


  // ----------------------------------------------------------
  // ACCOUNT MANAGEMENT — ADMIN CGG ONLY
  // ----------------------------------------------------------
  if (path === '/api/users' && method === 'GET') {
    if (!isAdminCGG_(user) && !isCompanyAdmin_(user)) return error_(403, 'Hanya Admin CGG atau Admin Perusahaan yang dapat mengelola daftar akun.');
    const users = listPublicUsers_();
    return success_(isAdminCGG_(user) ? users : users.filter(function(account) { return canManageCompany_(user, account.companyCode); }));
  }
  // ----------------------------------------------------------
  // CONTRACTOR MONTHLY COMPLIANCE REPORTS
  // ----------------------------------------------------------
  if (path === '/api/contractor/reports' && method === 'GET') {
    if (!canViewContractorComplianceReports_(user)) return error_(403, 'Akun ini tidak memiliki akses ke laporan kepatuhan kontraktor.');
    const reports = readAll_('contractor_reports').filter(function(report) {
      return isRecordVisibleToUser_(report, user);
    });
    return success_(reports);
  }
  if (path === '/api/contractor/reports' && method === 'POST') {
    return createContractorComplianceReport_(params.payload, user);
  }
  const contractorReportMatch = path.match(/^\/api\/contractor\/reports\/([^/]+)$/);
  if (contractorReportMatch && method === 'PATCH') {
    return updateContractorComplianceReport_(decodeURIComponent(contractorReportMatch[1]), params.payload, user);
  }

  // ----------------------------------------------------------
  // CONTRACTOR FLEET REGISTER
  // ----------------------------------------------------------
  if (path === '/api/contractor/fleet' && method === 'GET') {
    if (!canViewContractorComplianceReports_(user)) return error_(403, 'Akun ini tidak memiliki akses ke register fleet kontraktor.');
    return success_(readAll_('contractor_fleet').filter(function(unit) {
      return isRecordVisibleToUser_(unit, user);
    }));
  }
  if (path === '/api/contractor/fleet' && method === 'POST') {
    return createContractorFleetUnit_(params.payload, user);
  }
  const contractorSiaMatch = path.match(/^\/api\/contractor\/fleet\/([^/]+)\/sia$/);
  if (contractorSiaMatch && method === 'POST') return uploadContractorSia_(decodeURIComponent(contractorSiaMatch[1]), params.payload, user);
  if (contractorSiaMatch && method === 'GET') return previewContractorSia_(decodeURIComponent(contractorSiaMatch[1]), user);

  const contractorP2hMatch = path.match(/^\/api\/contractor\/fleet\/([^/]+)\/p2h$/);
  if (contractorP2hMatch && method === 'GET') {
    if (!canViewContractorComplianceReports_(user)) return error_(403, 'Akun ini tidak memiliki akses ke riwayat P2H.');
    const fleetId = decodeURIComponent(contractorP2hMatch[1]);
    const unit = readAll_('contractor_fleet').filter(function(item) { return item.id === fleetId; })[0];
    if (!unit) return error_(404, 'Unit fleet tidak ditemukan.');
    if (!isRecordVisibleToUser_(unit, user)) return error_(403, 'Unit berada di luar cakupan perusahaan akun Anda.');
    return success_(readAll_('contractor_p2h_history').filter(function(item) { return item.fleetId === fleetId && isRecordVisibleToUser_(item, user); }).sort(function(a,b) { return String(b.inspectionDate || '').localeCompare(String(a.inspectionDate || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')); }));
  }
  if (contractorP2hMatch && method === 'POST') return createContractorP2HRecord_(decodeURIComponent(contractorP2hMatch[1]), params.payload, user);

  const p2hPhotoMatch = path.match(/^\/api\/contractor\/p2h\/([^/]+)\/photo$/);
  if (p2hPhotoMatch && method === 'GET') {
    const record = readOne_('contractor_p2h_history', decodeURIComponent(p2hPhotoMatch[1]));
    if (!record) return error_(404, 'Catatan P2H tidak ditemukan.');
    if (!isRecordVisibleToUser_(record, user)) return error_(403, 'Anda tidak memiliki akses ke bukti foto P2H ini.');
    if (!record.photoFileId) return error_(404, 'Bukti foto tidak tersedia.');
    const photo = DriveApp.getFileById(String(record.photoFileId));
    const blob = photo.getBlob();
    return success_({ fileName: record.photoFileName || photo.getName(), mimeType: record.photoMimeType || blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()) });
  }

  const contractorFleetMatch = path.match(/^\/api\/contractor\/fleet\/([^/]+)$/);
  if (contractorFleetMatch && method === 'PATCH') {
    return updateContractorFleetUnit_(decodeURIComponent(contractorFleetMatch[1]), params.payload, user);
  }

  if (path === '/api/companies' && method === 'GET') {
    const roles = user.roles || [];
    const isVerifiedCggOversight = user.roleVerified === true &&
      (isReadOnlyController_(user) || roles.indexOf('Project Manager') >= 0) &&
      String(user.companyCode || '').trim().toUpperCase() === 'CGG';
    const isCompanyPassportViewer = roles.some(function(role) {
      return ['Contractor', 'Subkon', 'Contractor PIC'].indexOf(role) >= 0;
    });
    if (!isAdminCGG_(user) && !isCompanyAdmin_(user) && !isVerifiedCggOversight && !isCompanyPassportViewer) {
      return error_(403, 'Akses master perusahaan tidak tersedia untuk akun ini.');
    }
    const response = listCompanyRegistry_();
    if (isAdminCGG_(user)) return response;
    const companyData = response.data || [];
    if (isCompanyAdmin_(user)) {
      return success_(companyData.filter(function(company) { return canManageCompany_(user, company.code); }));
    }

    let visibleCompanies = companyData;
    if (isCompanyPassportViewer) {
      const ownCode = String(user.companyCode || '').trim().toUpperCase();
      const ownRegistry = findCompanyRegistry_(ownCode);
      if (!ownRegistry || ownRegistry.status !== 'ACTIVE') return error_(403, 'Perusahaan akun tidak aktif atau tidak terdaftar pada master HDOS.');
      if (ownRegistry.role === 'Subkon') {
        const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
        if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor') {
          return error_(403, 'Perusahaan induk Subkon tidak aktif atau tidak valid.');
        }
      }
      visibleCompanies = companyData.filter(function(company) {
        const code = String(company.code || '').trim().toUpperCase();
        const parent = String(company.parentCompanyCode || '').trim().toUpperCase();
        return code === ownCode || Boolean(ownRegistry && ownRegistry.role === 'Contractor' &&
          company.role === 'Subkon' && parent === ownCode);
      });
    }

    // Read-only oversight and contractor passport users receive operational
    // fields only. Corporate domains and auto-provision settings remain private.
    return success_(visibleCompanies.map(function(company) {
      return {
        code: company.code,
        name: company.name,
        role: company.role,
        parentCompanyCode: company.parentCompanyCode,
        emailDomains: '',
        autoProvision: false,
        status: company.status,
        passportStatus: company.passportStatus,
        picName: company.picName,
        picContact: company.picContact,
        safetyPassportExpiry: company.safetyPassportExpiry
      };
    }));
  }
  if (path === '/api/companies' && method === 'POST') {
    if (!isAdminCGG_(user)) return error_(403, 'Hanya Admin CGG yang dapat menambah atau mengubah master perusahaan.');
    return upsertCompanyRegistry_(params.payload, user);
  }
  if (path === '/api/users' && method === 'POST') {
    if (!isAdminCGG_(user) && !isCompanyAdmin_(user)) return error_(403, 'Hanya Admin CGG atau Admin Perusahaan yang dapat menambahkan akun.');
    return createManagedUser_(params.payload, user);
  }

  const userMatch = path.match(/^\/api\/users\/([^/]+)$/);
  if (userMatch && method === 'PATCH') {
    if (!isAdminCGG_(user) && !isCompanyAdmin_(user)) return error_(403, 'Hanya Admin CGG atau Admin Perusahaan yang dapat mengelola akun.');
    return updateUserAccess_(decodeURIComponent(userMatch[1]), params.payload, user);
  }

  // ----------------------------------------------------------
  // OPERATIONAL PHOTO UPLOAD — tenant-scoped Google Drive storage
  // ----------------------------------------------------------
  if (path === '/api/photos' && method === 'POST') {
    const input = isObject_(params.payload) ? params.payload : {};
    const mimeType = String(input.mimeType || '').toLowerCase();
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
    const base64 = String(input.fileBase64 || '');
    if (allowedMimeTypes.indexOf(mimeType) < 0) return error_(400, 'Foto harus berformat JPG, PNG, atau WEBP.');
    if (!base64 || base64.length > 7000000) return error_(400, 'Foto wajib diisi dan ukuran maksimal 5 MB.');
    const companyCode = isAdminCGG_(user) ? 'CGG' : String(user.companyCode || '').trim().toUpperCase();
    if (!companyCode) return error_(403, 'Akun belum memiliki perusahaan untuk penyimpanan foto.');
    if (companyCode !== 'CGG') {
      const registeredCompany = findCompanyRegistry_(companyCode);
      if (!registeredCompany || registeredCompany.status !== 'ACTIVE') return error_(403, 'Perusahaan akun belum terdaftar aktif pada master perusahaan.');
    }
    const bytes = Utilities.base64Decode(base64);
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) return error_(400, 'Ukuran foto melebihi batas 5 MB.');
    const signature = bytes.slice(0, 12).map(function(value) { return (Number(value) + 256) % 256; });
    const validSignature = mimeType === 'image/jpeg'
      ? signature[0] === 0xFF && signature[1] === 0xD8 && signature[2] === 0xFF
      : mimeType === 'image/png'
        ? signature[0] === 0x89 && signature[1] === 0x50 && signature[2] === 0x4E && signature[3] === 0x47
        : signature[0] === 0x52 && signature[1] === 0x49 && signature[2] === 0x46 && signature[3] === 0x46 && signature[8] === 0x57 && signature[9] === 0x45 && signature[10] === 0x42 && signature[11] === 0x50;
    if (!validSignature) return error_(400, 'Isi foto tidak sesuai dengan tipe berkas.');
    const safeName = String(input.fileName || 'operational-photo').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
    const uploadKey = String(input.uploadKey || '').trim();
    if (!uploadKey || !/^[a-zA-Z0-9_-]{12,100}$/.test(uploadKey)) return error_(400, 'Kunci unggah foto tidak valid. Silakan pilih ulang foto.');
    const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/png' ? 'png' : 'webp';
    // The idempotency key, not the client filename, defines the cloud object name.
    const fileName = 'HDOS-' + uploadKey + '.' + extension;
    const uploadOwner = String(user.id || user.email || '').trim();
    if (!uploadOwner) return error_(403, 'Identitas pemilik unggahan tidak tersedia.');

    // Serialize lookup + creation. Without a script lock, simultaneous retries
    // can both miss the marker and create duplicate Drive evidence files.
    const uploadLock = LockService.getScriptLock();
    uploadLock.waitLock(10000);
    try {
      const folderKey = 'HDOS_PHOTO_FOLDER_' + companyCode.replace(/[^A-Z0-9_-]/g, '_');
      const props = PropertiesService.getScriptProperties();
      let folderId = props.getProperty(folderKey);
      let folder;
      const expectedFolderName = 'CGG HDOS Photos - ' + companyCode;
      const folderMarker = 'HDOS_PHOTO_TENANT:' + companyCode;
      if (folderId) {
        folder = DriveApp.getFolderById(folderId);
      } else {
        folder = DriveApp.createFolder(expectedFolderName);
        folder.setDescription(folderMarker);
        props.setProperty(folderKey, folder.getId());
      }
      // Script Properties are the tenant-folder pointer. Verify the pointed
      // folder identity and fail closed rather than writing into another tenant.
      if (String(folder.getName() || '') !== expectedFolderName) {
        return error_(403, 'Folder bukti foto tidak sesuai dengan perusahaan akun aktif.');
      }
      const currentFolderMarker = String(folder.getDescription() || '');
      if (currentFolderMarker && currentFolderMarker !== folderMarker) {
        return error_(403, 'Folder bukti foto telah ditandai untuk perusahaan lain.');
      }
      if (!currentFolderMarker) folder.setDescription(folderMarker);

      const digestBytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
      const contentDigest = Utilities.base64EncodeWebSafe(digestBytes);
      const marker = 'HDOS_UPLOAD_KEY:' + uploadKey + '|OWNER:' + uploadOwner + '|SHA256:' + contentDigest;
      const legacyMarker = 'HDOS_UPLOAD_KEY:' + uploadKey;
      // Deterministic name also recovers the narrow crash window where Drive
      // created the file but setting its description/returning the response failed.
      const legacyFileName = safeName.replace(/\.(jpg|jpeg|png|webp)$/i, '') + '-' + uploadKey + '.' + extension;
      // Exact-name lookups avoid scanning every historical photo in a tenant folder.
      // The second lookup preserves retries created by the previous filename scheme.
      const candidateIterators = [
        folder.getFilesByName(fileName),
        folder.getFilesByName(legacyFileName),
      ];
      for (let iteratorIndex = 0; iteratorIndex < candidateIterators.length; iteratorIndex++) {
        const matchingFiles = candidateIterators[iteratorIndex];
        while (matchingFiles.hasNext()) {
          const existingFile = matchingFiles.next();
          const existingDescription = String(existingFile.getDescription() || '');
          const keyPrefix = 'HDOS_UPLOAD_KEY:' + uploadKey;
          const isMatchingKey = existingDescription === legacyMarker || existingDescription.indexOf(keyPrefix + '|') === 0;
          const isInterruptedCreate = existingFile.getName() === fileName && !existingDescription;
          if (!isMatchingKey && !isInterruptedCreate) continue;
          if (isMatchingKey && existingDescription !== marker && existingDescription !== legacyMarker) {
            return error_(409, 'Kunci unggah foto sudah terikat pada pemilik atau isi berkas berbeda.');
          }
          if (String(existingFile.getMimeType() || '').toLowerCase() !== mimeType) {
            return error_(409, 'Kunci unggah foto sudah digunakan untuk berkas dengan tipe berbeda.');
          }
          const existingBytes = existingFile.getBlob().getBytes();
          const existingDigest = Utilities.base64EncodeWebSafe(
            Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, existingBytes)
          );
          if (existingDigest !== contentDigest) {
            return error_(409, 'Kunci unggah foto sudah digunakan untuk isi berkas berbeda.');
          }
          if (existingDescription && existingDescription !== marker && existingDescription !== legacyMarker) {
            return error_(409, 'Metadata kunci unggah foto tidak cocok dengan pemilik akun aktif.');
          }
          // Upgrade legacy markers and repair a file created just before a
          // previous request was interrupted while writing its description.
          if (existingDescription !== marker) existingFile.setDescription(marker);
          return success_({ photoFileId: existingFile.getId(), photoUrl: existingFile.getUrl(), fileName: existingFile.getName(), mimeType: mimeType });
        }
      }

      const file = folder.createFile(Utilities.newBlob(bytes, mimeType, fileName));
      // If this write fails after Drive creation, a retry finds the deterministic
      // filename, verifies the content digest, and repairs the marker above.
      file.setDescription(marker);
      try {
        logAudit_(user, 'OPERATIONAL_PHOTO_UPLOADED', 'photos', file.getId(), { companyCode: companyCode, mimeType: mimeType, size: bytes.length });
      } catch (auditError) {
        // The Drive upload is already committed. Do not return a failed response
        // that could cause the client to repeat the upload and create duplicates.
        console.error('[HDOS PHOTO] Foto tersimpan tetapi audit log gagal dicatat.', auditError);
      }
      return success_({ photoFileId: file.getId(), photoUrl: file.getUrl(), fileName: fileName, mimeType: mimeType });
    } finally {
      uploadLock.releaseLock();
    }
  }

  // ----------------------------------------------------------
  // CENTRAL REPOSITORY — shared metadata + Google Drive files
  // ----------------------------------------------------------
  if (path === '/api/repository' && method === 'GET') {
    const rows = readAll_('repository');
    const visible = rows.filter(function(doc) {
      if (isAdminCGG_(user)) return true;
      return isRecordVisibleToUser_(doc, user);
    }).map(function(doc) { return publicRepositoryDocument_(doc); });
    return success_(visible);
  }
  if (path === '/api/repository' && method === 'POST') {
    if (!isAdminCGG_(user) && !isCompanyAdmin_(user)) return error_(403, 'Hanya Admin CGG atau Admin Perusahaan yang dapat mengunggah dokumen.');
    const input = isObject_(params.payload) ? params.payload : {};
    const base64 = String(input.fileBase64 || '');
    if (!base64 || base64.length > 14000000) return error_(400, 'Berkas wajib diisi dan maksimal 10 MB.');
    const bytes = Utilities.base64Decode(base64);
    if (!bytes.length || bytes.length > 10 * 1024 * 1024) return error_(400, 'Ukuran berkas Repository maksimal 10 MB.');
    const fileName = String(input.fileName || '').trim();
    if (!fileName) return error_(400, 'Nama berkas Repository wajib diisi.');
    const fileMetadata = getRepositoryFileMetadata_(fileName, bytes);
    const companyCode = String(isAdminCGG_(user) ? (input.companyCode || user.companyCode || 'CGG') : (user.companyCode || '')).trim().toUpperCase();
    if (!companyCode) return error_(403, 'Akun belum memiliki perusahaan untuk Repository.');
    if (!isAdminCGG_(user) && companyCode !== String(user.companyCode || '').trim().toUpperCase()) return error_(403, 'Anda hanya dapat mengunggah dokumen untuk perusahaan Anda.');
    const registeredCompany = companyCode === 'CGG' ? null : findCompanyRegistry_(companyCode);
    if (companyCode !== 'CGG' && (!registeredCompany || registeredCompany.status !== 'ACTIVE')) return error_(400, 'Perusahaan dokumen tidak terdaftar aktif pada master perusahaan.');
    const parentCompanyCode = registeredCompany && registeredCompany.role === 'Subkon' ? String(registeredCompany.parentCompanyCode || '').trim().toUpperCase() : '';
    return success_(createRepositoryDocument_(input, bytes, fileMetadata, companyCode, parentCompanyCode, user));
  }
  const repositoryDeleteMatch = path.match(/^\/api\/repository\/([^/]+)$/);
  if (repositoryDeleteMatch && method === 'DELETE') {
    if (!isAdminCGG_(user) && !isCompanyAdmin_(user)) return error_(403, 'Hanya Admin CGG atau Admin Perusahaan yang dapat menghapus dokumen Repository.');
    const documentId = decodeURIComponent(repositoryDeleteMatch[1]);
    const deleteLock = LockService.getScriptLock();
    let deleted = false;
    let formCleanupFailed = false;
    // Serialize lookup, tenant authorization, Drive trashing, and row removal.
    // Without this lock, concurrent retries can act on a stale row index.
    deleteLock.waitLock(10000);
    try {
      const sheet = getSheet_('repository');
      const rowNumber = findRecordRow_(sheet, documentId);
      if (!rowNumber) return success_({ id: documentId, deleted: true, alreadyDeleted: true });
      const doc = parseRow_(sheet, rowNumber);
      if (!isAdminCGG_(user) && String(doc.companyCode || '').trim().toUpperCase() !== String(user.companyCode || '').trim().toUpperCase()) return error_(403, 'Anda tidak dapat menghapus dokumen perusahaan lain.');
      const driveFileId = String(doc.driveFileId || '');
      if (driveFileId) {
        try {
          const repositoryFile = DriveApp.getFileById(driveFileId);
          if (!isRepositoryDriveFile_(repositoryFile)) throw httpError_(403, 'Berkas tidak berada di folder Repository HDOS yang terdaftar.');
          repositoryFile.setTrashed(true);
        } catch (driveError) {
          throw httpError_(getErrorStatus_(driveError) || 500, 'Metadata tidak dihapus karena kepemilikan berkas Repository tidak dapat diverifikasi: ' + driveError.message);
        }
      }
      sheet.deleteRow(rowNumber);
      SpreadsheetApp.flush();
      deleted = true;
      // Remove published form definitions sourced from this document so they cannot remain as orphaned forms.
      try {
        const formsSheet = getSheet_('forms');
        const formRows = formsSheet.getDataRange().getValues();
        for (let formIndex = formRows.length - 1; formIndex >= 1; formIndex--) {
          const formRecord = parseRow_(formsSheet, formIndex + 1);
          if (String(formRecord.sourceDocumentId || '') === documentId) formsSheet.deleteRow(formIndex + 1);
        }
        SpreadsheetApp.flush();
      } catch (formDeleteError) {
        formCleanupFailed = true;
      }
    } finally {
      deleteLock.releaseLock();
    }
    if (formCleanupFailed) logAudit_(user, 'REPOSITORY_FORM_CLEANUP_FAILED', 'repository', documentId);
    if (deleted) logAudit_(user, 'REPOSITORY_DOCUMENT_DELETED', 'repository', documentId);
    return success_({ id: documentId, deleted: true });
  }

  const repositoryPreviewMatch = path.match(/^\/api\/repository\/([^/]+)\/preview$/);
  if (repositoryPreviewMatch && method === 'GET') {
    const doc = readOne_('repository', decodeURIComponent(repositoryPreviewMatch[1]));
    if (!doc) return error_(404, 'Dokumen Repository tidak ditemukan.');
    if (!canPreviewRepositoryDocument_(doc, user)) return error_(403, 'Anda tidak memiliki akses pratinjau dokumen ini.');
    const fileId = String(doc.driveFileId || '');
    if (!fileId) return error_(404, 'Berkas pusat tidak ditemukan.');
    const file = DriveApp.getFileById(fileId);
    if (!isRepositoryDriveFile_(file)) return error_(403, 'Berkas tidak berada di folder Repository HDOS yang terdaftar.');
    const blob = file.getBlob();
    const fileMetadata = getRepositoryFileMetadata_(doc.fileName || file.getName(), blob.getBytes());
    blob.setContentType(fileMetadata.mimeType);
    logAudit_(user, 'REPOSITORY_DOCUMENT_PREVIEWED', 'repository', doc.id, {
      fileName: file.getName(),
      mimeType: fileMetadata.mimeType
    });
    return success_({ fileName: file.getName(), mimeType: fileMetadata.mimeType, base64: Utilities.base64Encode(blob.getBytes()) });
  }

  const repositoryFileMatch = path.match(/^\/api\/repository\/([^/]+)\/file$/);
  if (repositoryFileMatch && method === 'GET') {
    const doc = readOne_('repository', decodeURIComponent(repositoryFileMatch[1]));
    if (!doc) return error_(404, 'Dokumen Repository tidak ditemukan.');
    // Download is restricted to CGG internal accounts; preview uses a separate scoped route.
    if (!canDownloadRepositoryDocument_(doc, user)) return error_(403, 'Unduhan dokumen Repository hanya tersedia untuk personel internal CGG yang memiliki akses ke dokumen ini.');
    const fileId = String(doc.driveFileId || '');
    if (!fileId) return error_(404, 'Berkas pusat tidak ditemukan.');
    const file = DriveApp.getFileById(fileId);
    if (!isRepositoryDriveFile_(file)) return error_(403, 'Berkas tidak berada di folder Repository HDOS yang terdaftar.');
    const blob = file.getBlob();
    const fileMetadata = getRepositoryFileMetadata_(doc.fileName || file.getName(), blob.getBytes());
    blob.setContentType(fileMetadata.mimeType);
    logAudit_(user, 'REPOSITORY_DOCUMENT_DOWNLOADED', 'repository', doc.id, {
      fileName: file.getName(),
      mimeType: fileMetadata.mimeType
    });
    return success_({ fileName: file.getName(), mimeType: fileMetadata.mimeType, base64: Utilities.base64Encode(blob.getBytes()) });
  }

  // ----------------------------------------------------------
  // CENTRAL MINING AREA MASTER — readable by authenticated users,
  // writable only by Admin CGG.
  // ----------------------------------------------------------
  if (path === '/api/locations' && method === 'GET') {
    return success_(readAll_('locations'));
  }
  if (path === '/api/locations' && method === 'POST') {
    if (!isAdminCGG_(user)) return error_(403, 'Hanya Admin CGG yang dapat mengubah master Area Kerja.');
    const input = isObject_(params.payload) ? params.payload : {};
    const name = String(input.name || '').trim();
    const zoneType = String(input.zoneType || '').trim().toUpperCase();
    const allowedZones = ['PIT', 'HAUL_ROAD', 'STOCKPILE', 'PREPARASI', 'NURSERY', 'JETTY', 'ETO', 'SAMPLE_HOUSE', 'PORT', 'FACILITY'];
    const lat = Number(input.lat);
    const lng = Number(input.lng);
    if (name.length < 2 || name.length > 120) return error_(400, 'Nama area wajib 2–120 karakter.');
    if (allowedZones.indexOf(zoneType) === -1) return error_(400, 'Kategori area tidak valid.');
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) return error_(400, 'Latitude harus berada pada rentang -90 sampai 90.');
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) return error_(400, 'Longitude harus berada pada rentang -180 sampai 180.');
    const sheet = getSheet_('locations');
    const lock = LockService.getScriptLock();
    let item;
    lock.waitLock(10000);
    try {
      const existing = readAll_('locations');
      const duplicate = existing.some(function(area) {
        return String(area.name || '').trim().toLocaleLowerCase() === name.toLocaleLowerCase() &&
          String(area.zoneType || '').toUpperCase() === zoneType;
      });
      if (duplicate) return error_(409, 'Area dengan nama dan kategori yang sama sudah terdaftar.');
      const now = new Date().toISOString();
      item = {
        id: String(input.id || Utilities.getUuid()),
        name: name,
        utm: String(input.utm || '').trim(),
        lat: lat,
        lng: lng,
        description: String(input.description || '').trim(),
        zoneType: zoneType,
        activeHazards: 0,
        activeInspections: 0,
        safetyStatus: 'SAFE',
        createdAt: now,
        updatedAt: now
      };
      if (findRecordRow_(sheet, item.id)) return error_(409, 'ID area sudah digunakan.');
      sheet.appendRow(buildEntityRow_('locations', item, ENTITY_SCHEMAS.locations));
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
    logAudit_(user, 'CREATE', 'locations', item.id, { name: item.name, zoneType: item.zoneType });
    return success_(item);
  }
  const locationDeleteMatch = path.match(/^\/api\/locations\/([^/]+)$/);
  if (locationDeleteMatch && method === 'DELETE') {
    if (!isAdminCGG_(user)) return error_(403, 'Hanya Admin CGG yang dapat menghapus master Area Kerja.');
    const id = decodeURIComponent(locationDeleteMatch[1]);
    const sheet = getSheet_('locations');
    const lock = LockService.getScriptLock();
    let deleted = false;
    lock.waitLock(10000);
    try {
      const rowNumber = findRecordRow_(sheet, id);
      if (rowNumber) {
        sheet.deleteRow(rowNumber);
        SpreadsheetApp.flush();
        deleted = true;
      }
    } finally {
      lock.releaseLock();
    }
    if (deleted) logAudit_(user, 'DELETE', 'locations', id);
    return success_({ id: id, deleted: deleted });
  }

  // ----------------------------------------------------------
  // CENTRAL PUBLISHED FORMS — shared between authorized users
  // ----------------------------------------------------------
  if (path === '/api/forms' && method === 'GET') {
    const repositoryDocumentIds = readAll_('repository').map(function(doc) {
      return String(doc.id || '').trim();
    }).filter(Boolean);
    const forms = readAll_('forms').filter(function(form) {
      return String(form.status || '').toUpperCase() === 'PUBLISHED' &&
        isRecordVisibleToUser_(form, user) &&
        isPublishedFormSourceAvailable_(form, repositoryDocumentIds);
    });
    return success_(forms);
  }
  if (path === '/api/forms' && method === 'POST') {
    if (!canPublishForms_(user)) return error_(403, 'Penerbitan formulir hanya untuk Admin CGG atau Admin Perusahaan.');
    const input = isObject_(params.payload) ? params.payload : {};
    if (String(input.status || '').toUpperCase() !== 'PUBLISHED' || !Array.isArray(input.fields) || input.fields.length === 0) return error_(400, 'Formulir harus berstatus PUBLISHED dan memiliki minimal satu pertanyaan.');
    const companyCode = String(isAdminCGG_(user) ? (input.companyCode || user.companyCode || 'CGG') : (user.companyCode || '')).trim().toUpperCase();
    if (!companyCode) return error_(403, 'Akun belum memiliki perusahaan untuk menerbitkan formulir.');
    if (!isAdminCGG_(user) && companyCode !== String(user.companyCode || '').trim().toUpperCase()) return error_(403, 'Admin Perusahaan hanya dapat menerbitkan formulir untuk perusahaannya.');
    const registeredCompany = companyCode === 'CGG' ? null : findCompanyRegistry_(companyCode);
    if (companyCode !== 'CGG' && (!registeredCompany || registeredCompany.status !== 'ACTIVE')) return error_(400, 'Perusahaan formulir tidak terdaftar aktif pada master perusahaan.');
    const parentCompanyCode = registeredCompany && registeredCompany.role === 'Subkon' ? String(registeredCompany.parentCompanyCode || '').trim().toUpperCase() : '';
    const safeForm = Object.assign({}, input, {
      id: String(input.id || Utilities.getUuid()),
      code: String(input.formNumber || input.code || input.id || Utilities.getUuid()),
      title: String(input.title || 'Form Inspeksi'),
      status: 'PUBLISHED', companyCode: companyCode,
      parentCompanyCode: parentCompanyCode,
      updatedAt: new Date().toISOString()
    });
    const existingRow = findRecordRow_(getSheet_('forms'), safeForm.id);
    if (existingRow) {
      const existing = readOne_('forms', safeForm.id);
      // A Company Admin may update only a form already visible within its tenant scope.
      if (!isAdminCGG_(user) && !isRecordVisibleToUser_(existing, user)) return error_(403, 'Anda tidak memiliki akses untuk memperbarui formulir perusahaan lain.');
      // Form ownership is immutable for Company Admins; only Admin CGG may move a form between tenants.
      if (!isAdminCGG_(user)) {
        safeForm.companyCode = String(existing.companyCode || user.companyCode || '').trim().toUpperCase();
        safeForm.parentCompanyCode = String(existing.parentCompanyCode || user.parentCompanyCode || '').trim().toUpperCase();
      }
      return success_(updateRecord_('forms', safeForm.id, Object.assign({}, existing, safeForm, { createdAt: existing.createdAt || safeForm.createdAt || new Date().toISOString() }), user));
    }
    safeForm.createdAt = safeForm.createdAt || new Date().toISOString();
    return success_(createRecord_('forms', safeForm, user));
  }

  // ----------------------------------------------------------
  // ENTITY ROUTES
  // ----------------------------------------------------------

  const match =
    path.match(
      /^\/api\/(inspections|hazards|picas|incidents)(?:\/([^/]+))?$/
    );

  if (!match) {
    return error_(
      404,
      'Route not found'
    );
  }

  const entity =
    match[1];

  // Enforce the same basic-module boundary on the server; client-side navigation is not a security control.
  if (requiresRoleVerification_(user) && user.roleVerified !== true && ['inspections', 'hazards', 'picas'].indexOf(entity) === -1) {
    return error_(403, 'Jabatan belum diverifikasi. Akses sementara hanya untuk Inspeksi dan Hazard.');
  }
  const roles = user.roles || [];
  const isLimitedEmployee = roles.indexOf('Employee') >= 0 && !isAdminCGG_(user) && !isCompanyAdmin_(user);
  if (isLimitedEmployee && ['inspections', 'hazards', 'picas'].indexOf(entity) === -1) {
    return error_(403, 'Akun Employee hanya memiliki akses ke Inspeksi dan Hazard.');
  }

  // Reporting remains available to authenticated staff even while elevated roles await verification.
  // Privileged role verification still gates administrative modules in the frontend and account policy.

  const id =
    match[2] || '';
  // All authenticated company-scoped staff can read operational records in their company.

  // GET ALL
  if (
    method === 'GET' &&
    !id
  ) {
    const records = readAll_(entity);
    return success_(records.filter(function(record) {
      if (!isRecordVisibleToUser_(record, user)) return false;
      if (entity !== 'picas') return true;
      return canMonitorPicas_(user) || String(record.assignedToEmail || '').trim().toLowerCase() === String(user.email || '').trim().toLowerCase();
    }));
  }


  // GET ONE
  if (
    method === 'GET' &&
    id
  ) {
    const record = readOne_(entity, id);
    if (!record) return error_(404, 'Record not found');
    if (!isRecordVisibleToUser_(record, user)) return error_(403, 'Anda tidak memiliki akses ke data ini.');
    if (entity === 'picas') {
      if (!canMonitorPicas_(user) && String(record.assignedToEmail || '').trim().toLowerCase() !== String(user.email || '').trim().toLowerCase()) {
        return error_(403, 'PICA ini tidak ditugaskan kepada akun Anda.');
      }
    }
    return success_(record);
  }


  // CREATE
  if (
    method === 'POST' &&
    !id
  ) {
    // Employees may submit new operational records; edits remain restricted below.
    const scopedCreatePayload = applyRecordScope_(entity, params.payload || {}, user, true);
    if (entity === 'incidents') {
      // Reporter-controlled create payloads must never pre-populate investigator/reviewer/closer identities or satisfy the legacy package workflow.
      scopedCreatePayload.status = 'INVESTIGATING';
      scopedCreatePayload.correctiveActionWorkflowVersion = 'PER_ITEM_V1';
      scopedCreatePayload.smkpReportSubmitted = false;
      [
        'investigatorUserIds', 'investigatorEmails', 'investigatorUserId', 'investigatorEmail',
        'reviewedBy', 'reviewedAt', 'reviewedByUserId', 'reviewedByEmail', 'reviewedRole',
        'closedBy', 'closedAt', 'closedByUserId', 'closedByEmail', 'closedRole',
        'correctiveActionItems', 'correctiveActionPIC', 'correctiveActionPICEmail',
        'correctiveActionPICUserId', 'correctiveActionTargetDate', 'correctiveActionStatus',
        'correctiveActionEvidence', 'correctiveActionEffectivenessNotes',
        'correctiveActionVerifiedBy', 'correctiveActionVerifiedByUserId',
        'correctiveActionVerifiedByEmail', 'correctiveActionVerifiedAt', 'reviewNotes',
        'adminOverride'
      ].forEach(function(key) { delete scopedCreatePayload[key]; });
    }
    if (entity === 'inspections' || entity === 'hazards') {
      const photoFileId = String(scopedCreatePayload.photoFileId || '').trim();
      const photoUrl = String(scopedCreatePayload.photoUrl || '').trim();
      if (!photoFileId || !photoUrl) return error_(400, 'Lampiran foto lapangan wajib diunggah sebelum laporan dapat disimpan.');
      try {
        const photoFile = DriveApp.getFileById(photoFileId);
        const companyCode = String(scopedCreatePayload.companyCode || user.companyCode || 'CGG').trim().toUpperCase();
        const folderKey = 'HDOS_PHOTO_FOLDER_' + companyCode.replace(/[^A-Z0-9_-]/g, '_');
        const expectedFolderId = PropertiesService.getScriptProperties().getProperty(folderKey);
        let belongsToTenantFolder = false;
        const parents = photoFile.getParents();
        while (parents.hasNext()) {
          if (parents.next().getId() === expectedFolderId) belongsToTenantFolder = true;
        }
        if (!expectedFolderId || !belongsToTenantFolder || photoFile.getUrl() !== photoUrl || !String(photoFile.getMimeType() || '').match(/^image\/(jpeg|png|webp)$/i)) {
          return error_(403, 'Lampiran foto tidak valid atau bukan milik penyimpanan perusahaan akun ini.');
        }
      } catch (photoError) {
        return error_(400, 'Berkas foto tidak ditemukan di Google Drive. Unggah ulang foto sebelum menyimpan laporan.');
      }
    }
    if (entity === 'picas' && ['INSPECTION', 'HAZARD'].indexOf(String(scopedCreatePayload.source || '').toUpperCase()) >= 0) {
      const assignmentError = validateOperationalPicaAssignee_(scopedCreatePayload);
      if (assignmentError) return assignmentError;
    }
    return success_(createRecord_(entity, scopedCreatePayload, user));
  }


  // DELETE — admin-only and idempotent so a lost response can be safely replayed.
  if (method === 'DELETE' && id) {
    if (!isAdminCGG_(user) && !isCompanyAdmin_(user)) return error_(403, 'Penghapusan data operasional hanya dapat dilakukan Admin CGG atau Admin Perusahaan.');
    const deleteLock = LockService.getScriptLock();
    let deleted = false;
    deleteLock.waitLock(10000);
    try {
      const targetSheet = getSheet_(entity);
      const targetRow = findRecordRow_(targetSheet, id);
      // findRecordRow_ returns null for a missing ID. readOne_ throws 404,
      // which previously made the documented lost-response replay unreachable.
      // Keep DELETE idempotent without revealing whether an unknown ID exists.
      if (!targetRow) return success_({ id: id, deleted: true, alreadyDeleted: true });
      const existingRecord = parseRow_(targetSheet, targetRow);
      if (!isAdminCGG_(user) && !isRecordVisibleToUser_(existingRecord, user)) return error_(403, 'Anda tidak memiliki akses untuk menghapus data perusahaan lain.');
      if (targetRow) {
        targetSheet.deleteRow(targetRow);
        SpreadsheetApp.flush();
        deleted = true;
      }
    } finally {
      deleteLock.releaseLock();
    }
    if (deleted) logAudit_(user, 'OPERATIONAL_RECORD_DELETED', entity, id);
    return success_({ id: id, deleted: true, alreadyDeleted: !deleted });
  }

  // UPDATE
  if (
    method === 'PATCH' &&
    id
  ) {
    const requestedPayload = Object.assign({}, isObject_(params.payload) ? params.payload : {});
    const existingRecord = readOne_(entity, id);
    if (!existingRecord) return error_(404, 'Record not found');
    if (!isRecordVisibleToUser_(existingRecord, user)) return error_(403, 'Anda tidak memiliki akses untuk mengubah data ini.');
    try { assertTenantOwnershipUnchanged_(existingRecord, requestedPayload, user); } catch (ownershipError) { return error_(ownershipError.status || 403, ownershipError.message); }
    if (entity === 'picas') {
      const roles = user.roles || [];
      const canMonitorPicas = isAdminCGG_(user) || isCompanyAdmin_(user) || (user.roleVerified === true && roles.some(function(role) { return ['Foreman Safety', 'SPV HSE'].indexOf(role) >= 0; }));
      if (!canMonitorPicas && String(existingRecord.assignedToEmail || '').trim().toLowerCase() !== String(user.email || '').trim().toLowerCase()) {
        return error_(403, 'PICA ini tidak ditugaskan kepada akun Anda.');
      }
    }
    if (entity === 'picas') {
      const closureError = enforcePicaClosureRules_(existingRecord, requestedPayload, user);
      if (closureError) return closureError;
    }
    if (entity === 'incidents') {
      const roles = user.roles || [];
      const oldIncidentStatus = String(existingRecord.status || 'INVESTIGATING').toUpperCase();
      const nextIncidentStatus = String(requestedPayload.status || oldIncidentStatus).toUpperCase();
      const changedIncidentKeys = Object.keys(requestedPayload).filter(function(key) {
        return key !== 'updatedAt' && JSON.stringify(requestedPayload[key]) !== JSON.stringify(existingRecord[key]);
      });
      const isAdmin = isAdminCGG_(user);
      const isVerified = user.roleVerified === true;
      const isInvestigator = isVerified && roles.some(function(role) { return ['Foreman Safety', 'SPV HSE'].indexOf(role) >= 0; });
      const isReviewer = isVerified && roles.some(function(role) { return ['KTT', 'SPT', 'SPV'].indexOf(role) >= 0; });
      const isKTT = isVerified && roles.indexOf('KTT') >= 0;

      if (isCompanyAdmin_(user) && !isAdmin) return error_(403, 'Admin Perusahaan tidak dapat mengubah hasil investigasi atau keputusan insiden.');
      if (nextIncidentStatus === 'INVESTIGATING' && oldIncidentStatus === 'INVESTIGATING') {
        const allowedInvestigationFields = ['fiveWhyAnalysis', 'rootCause', 'correctiveActions', 'correctiveActionItems', 'correctiveActionPIC', 'correctiveActionPICEmail', 'correctiveActionTargetDate', 'timeline'];
        if (!isAdmin && !isInvestigator) return error_(403, 'Pembaruan investigasi hanya dapat dilakukan Foreman Safety atau SPV HSE terverifikasi.');
        if (changedIncidentKeys.some(function(key) { return allowedInvestigationFields.indexOf(key) === -1 && ['investigatorUserIds', 'investigatorEmails'].indexOf(key) === -1; })) return error_(403, 'Perubahan field investigasi tidak diizinkan.');
        const investigatorId = String(user.id || '').trim();
        const investigatorEmail = String(user.email || '').trim().toLowerCase();
        if (!investigatorId || !investigatorEmail) return error_(403, 'Identitas investigator tidak lengkap.');
        const investigatorIds = Array.isArray(existingRecord.investigatorUserIds) ? existingRecord.investigatorUserIds.map(function(value) { return String(value || '').trim(); }) : [];
        const investigatorEmails = Array.isArray(existingRecord.investigatorEmails) ? existingRecord.investigatorEmails.map(function(value) { return String(value || '').trim().toLowerCase(); }) : [];
        if (investigatorIds.indexOf(investigatorId) < 0) investigatorIds.push(investigatorId);
        if (investigatorEmails.indexOf(investigatorEmail) < 0) investigatorEmails.push(investigatorEmail);
        requestedPayload.investigatorUserIds = investigatorIds;
        requestedPayload.investigatorEmails = investigatorEmails;
      } else if (nextIncidentStatus === 'REVIEWED_KTT' && oldIncidentStatus === 'REVIEWED_KTT') {
        const isHseVerifier = isVerified && roles.some(function(role) { return ['Foreman Safety', 'SPV HSE'].indexOf(role) >= 0; });
        const oldItems = Array.isArray(existingRecord.correctiveActionItems) ? existingRecord.correctiveActionItems : [];
        const nextItems = Array.isArray(requestedPayload.correctiveActionItems) ? requestedPayload.correctiveActionItems : [];
        if (changedIncidentKeys.length === 1 && changedIncidentKeys[0] === 'correctiveActionItems') {
          const oldIds = oldItems.map(function(item) { return String(item && item.id || '').trim(); });
          const nextIds = nextItems.map(function(item) { return String(item && item.id || '').trim(); });
          const oldIdSet = new Set(oldIds);
          const nextIdSet = new Set(nextIds);
          if (oldIds.length !== nextIds.length || oldIdSet.size !== oldIds.length || nextIdSet.size !== nextIds.length || oldIds.some(function(itemId) { return !itemId || !nextIdSet.has(itemId); })) {
            return error_(400, 'Daftar ID tindakan koreksi tidak boleh ditambah, dihapus, digandakan, atau diganti setelah review.');
          }
          const oldById = {};
          oldItems.forEach(function(item) { oldById[String(item.id || '')] = item; });
          // The client may still hold the optimistic pre-review snapshot; restore server-assigned PIC IDs for every unchanged item before diffing.
          nextItems.forEach(function(item) {
            const previous = oldById[String(item.id || '')];
            if (previous && !String(item.picUserId || '').trim()) item.picUserId = String(previous.picUserId || '').trim();
          });
          const changedItems = nextItems.filter(function(item) { return JSON.stringify(item) !== JSON.stringify(oldById[String(item.id || '')]); });
          if (changedItems.length !== 1 || nextItems.length !== oldItems.length) return error_(400, 'Satu pembaruan hanya boleh mengubah satu item tindakan koreksi.');
          const changedItem = changedItems[0];
          const oldItem = oldById[String(changedItem.id || '')];
          if (!oldItem) return error_(403, 'Item tindakan koreksi tidak dikenal.');
          if (String(oldItem.verifiedAt || '').trim() || String(oldItem.verifiedByUserId || '').trim()) return error_(409, 'Item yang sudah diverifikasi tidak dapat diubah kembali; bukti dan persetujuannya terkunci.');
          // Restore the server-owned account ID when the optimistic local snapshot predates review assignment.
          if (!String(changedItem.picUserId || '').trim()) changedItem.picUserId = String(oldItem.picUserId || '').trim();
          const actorId = String(user.id || '').trim();
          const actorEmail = String(user.email || '').trim().toLowerCase();
          const isAssignedPIC = Boolean(String(oldItem.picUserId || '').trim() && String(oldItem.picUserId).trim() === actorId && String(oldItem.picEmail || '').trim().toLowerCase() === actorEmail);
          const immutableKeys = ['id', 'description', 'pic', 'picEmail', 'picUserId', 'targetDate'];
          if (immutableKeys.some(function(key) { return String(changedItem[key] || '') !== String(oldItem[key] || ''); })) return error_(403, 'Identitas dan penugasan item tindakan tidak dapat diubah setelah review.');
          if (isAssignedPIC) {
            if (String(oldItem.status || '') === 'COMPLETED' || String(oldItem.verifiedAt || '').trim()) return error_(409, 'Item yang sudah selesai tidak dapat diubah kembali oleh PIC.');
            if (Object.keys(changedItem).some(function(key) { return ['id', 'description', 'pic', 'picEmail', 'picUserId', 'targetDate', 'status', 'evidence', 'evidencePhotoUrl', 'evidencePhotoFileId', 'evidencePhotoFileName', 'evidencePhotoMimeType', 'effectivenessNotes', 'verifiedBy', 'verifiedByUserId', 'verifiedByEmail', 'verifiedAt'].indexOf(key) < 0; })) return error_(403, 'Field item tindakan tidak diizinkan.');
            if (String(changedItem.status || '') !== 'IN_PROGRESS' && String(changedItem.status || '') !== 'COMPLETED') return error_(400, 'PIC hanya dapat mengubah status item menjadi IN_PROGRESS atau COMPLETED.');
            if (changedItem.status === 'COMPLETED' && !String(changedItem.evidence || '').trim()) return error_(400, 'Bukti pelaksanaan wajib diisi sebelum item ditandai selesai.');
            const evidencePhotoFileId = String(changedItem.evidencePhotoFileId || '').trim();
            const evidencePhotoUrl = String(changedItem.evidencePhotoUrl || '').trim();
            if (Boolean(evidencePhotoFileId) !== Boolean(evidencePhotoUrl)) return error_(400, 'Referensi foto bukti harus memuat file ID dan URL.');
            if (evidencePhotoFileId) {
              try {
                const incidentCompanyCode = String(existingRecord.companyCode || existingRecord.contractorCode || existingRecord.ownerCompanyCode || '').trim().toUpperCase();
                const folderKey = 'HDOS_PHOTO_FOLDER_' + incidentCompanyCode.replace(/[^A-Z0-9_-]/g, '_');
                const expectedFolderId = PropertiesService.getScriptProperties().getProperty(folderKey);
                const evidenceFile = DriveApp.getFileById(evidencePhotoFileId);
                const parents = evidenceFile.getParents();
                let belongsToIncidentTenant = false;
                while (parents.hasNext()) if (parents.next().getId() === expectedFolderId) belongsToIncidentTenant = true;
                const evidenceMimeType = String(evidenceFile.getMimeType() || '').toLowerCase();
                if (!expectedFolderId || !belongsToIncidentTenant || evidenceFile.getUrl() !== evidencePhotoUrl || ['image/jpeg', 'image/png', 'image/webp'].indexOf(evidenceMimeType) < 0) return error_(403, 'Foto bukti tindakan tidak valid atau bukan milik folder perusahaan insiden.');
                changedItem.evidencePhotoFileName = String(evidenceFile.getName() || '').slice(0, 150);
                changedItem.evidencePhotoMimeType = evidenceMimeType;
              } catch (photoError) {
                return error_(400, 'Foto bukti tindakan tidak ditemukan atau tidak dapat diverifikasi di Google Drive.');
              }
            }
            if (String(oldItem.status || '') === 'IN_PROGRESS' && String(changedItem.status || '') === 'OPEN') return error_(409, 'Status item tidak boleh dikembalikan ke OPEN.');
            if (String(changedItem.effectivenessNotes || '') !== String(oldItem.effectivenessNotes || '') || String(changedItem.verifiedBy || '') !== String(oldItem.verifiedBy || '') || String(changedItem.verifiedByUserId || '') !== String(oldItem.verifiedByUserId || '') || String(changedItem.verifiedByEmail || '') !== String(oldItem.verifiedByEmail || '') || String(changedItem.verifiedAt || '') !== String(oldItem.verifiedAt || '')) return error_(403, 'PIC tidak dapat mengubah verifikasi efektivitas.');
          } else {
            if (Object.keys(changedItem).some(function(key) { return ['id', 'description', 'pic', 'picEmail', 'picUserId', 'targetDate', 'status', 'evidence', 'evidencePhotoUrl', 'evidencePhotoFileId', 'evidencePhotoFileName', 'evidencePhotoMimeType', 'effectivenessNotes', 'verifiedBy', 'verifiedByUserId', 'verifiedByEmail', 'verifiedAt'].indexOf(key) < 0; })) return error_(403, 'Field item tindakan tidak diizinkan.');
            if (!isHseVerifier) return error_(403, 'Verifikasi efektivitas tindakan koreksi hanya dapat dilakukan Foreman Safety/SPV HSE terverifikasi.');
            if (incidentActorHasInvestigationConflict_(existingRecord, user)) return error_(403, 'Investigator tidak boleh memverifikasi efektivitas tindakan koreksi pada insiden yang diinvestigasinya sendiri.');
            if (String(oldItem.verifiedAt || '').trim()) return error_(409, 'Efektivitas item ini sudah diverifikasi dan tidak dapat diubah.');
            if (String(oldItem.status || '') !== 'COMPLETED' || !String(oldItem.evidence || '').trim() || !String(changedItem.effectivenessNotes || '').trim()) return error_(400, 'Verifikasi item memerlukan status COMPLETED, bukti pelaksanaan, dan catatan efektivitas.');
            if (String(changedItem.status || '') !== String(oldItem.status || '') || String(changedItem.evidence || '') !== String(oldItem.evidence || '') || String(changedItem.evidencePhotoFileId || '') !== String(oldItem.evidencePhotoFileId || '') || String(changedItem.evidencePhotoUrl || '') !== String(oldItem.evidencePhotoUrl || '') || String(changedItem.evidencePhotoFileName || '') !== String(oldItem.evidencePhotoFileName || '') || String(changedItem.evidencePhotoMimeType || '') !== String(oldItem.evidencePhotoMimeType || '')) return error_(403, 'HSE hanya dapat mencatat verifikasi efektivitas item.');
            changedItem.verifiedBy = String(user.displayName || user.email || 'HSE');
            changedItem.verifiedByUserId = actorId;
            changedItem.verifiedByEmail = actorEmail;
            changedItem.verifiedAt = new Date().toISOString();
          }
          requestedPayload.correctiveActionItems = nextItems;
        } else if (changedIncidentKeys.length && changedIncidentKeys.every(function(key) { return ['correctiveActionPIC', 'correctiveActionPICEmail'].indexOf(key) >= 0; }) && oldItems.length === 0 && isAdmin && !String(existingRecord.correctiveActionPICUserId || '').trim() && String(existingRecord.correctiveActionStatus || '') !== 'COMPLETED' && !String(existingRecord.correctiveActionVerifiedAt || '').trim()) {
          const legacyPICName = String(requestedPayload.correctiveActionPIC || '').trim();
          const legacyPICEmail = String(requestedPayload.correctiveActionPICEmail || '').trim().toLowerCase();
          if (!legacyPICName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(legacyPICEmail)) return error_(400, 'Admin CGG harus mengisi nama dan email akun PIC legacy yang valid.');
          const legacyPICAccount = findUserByEmail_(legacyPICEmail);
          if (!legacyPICAccount || legacyPICAccount.status !== 'ACTIVE') return error_(400, 'Akun PIC legacy tidak ditemukan atau tidak aktif.');
          const incidentCompanyCode = String(existingRecord.companyCode || existingRecord.contractorCode || existingRecord.ownerCompanyCode || '').trim().toUpperCase();
          if (!incidentCompanyCode || String(legacyPICAccount.companyCode || '').trim().toUpperCase() !== incidentCompanyCode) return error_(403, 'Akun PIC legacy harus berasal dari perusahaan pemilik insiden.');
          const legacyPICUserId = String(legacyPICAccount.id || '').trim();
          if (!legacyPICUserId) return error_(409, 'Identitas akun PIC legacy tidak lengkap.');
          requestedPayload.correctiveActionPIC = String(legacyPICAccount.displayName || legacyPICName).trim();
          requestedPayload.correctiveActionPICEmail = String(legacyPICAccount.email || legacyPICEmail).trim().toLowerCase();
          requestedPayload.correctiveActionPICUserId = legacyPICUserId;
          requestedPayload.correctiveActionPICReconciledBy = String(user.displayName || user.email || 'Admin CGG');
          requestedPayload.correctiveActionPICReconciledByUserId = String(user.id || '').trim();
          requestedPayload.correctiveActionPICReconciledByEmail = String(user.email || '').trim().toLowerCase();
          requestedPayload.correctiveActionPICReconciledAt = new Date().toISOString();
        } else if (changedIncidentKeys.length && changedIncidentKeys.every(function(key) { return ['correctiveActionStatus', 'correctiveActionEvidence', 'correctiveActionEffectivenessNotes'].indexOf(key) >= 0; }) && oldItems.length === 0) {
          const assignedActionEmail = String(existingRecord.correctiveActionPICEmail || '').trim().toLowerCase();
          const actorEmail = String(user.email || '').trim().toLowerCase();
          const assignedActionUserId = String(existingRecord.correctiveActionPICUserId || '').trim();
          const isAssignedActionPIC = Boolean(assignedActionUserId && assignedActionUserId === String(user.id || '').trim() && assignedActionEmail && assignedActionEmail === actorEmail);
          if (isAssignedActionPIC) {
            if (String(existingRecord.correctiveActionStatus || '') === 'COMPLETED' || String(existingRecord.correctiveActionVerifiedAt || '').trim() || String(existingRecord.correctiveActionVerifiedByUserId || '').trim()) return error_(409, 'Tindakan legacy yang sudah selesai atau diverifikasi tidak dapat diubah kembali oleh PIC.');
            const actionStatus = String(requestedPayload.correctiveActionStatus || '');
            if (['IN_PROGRESS', 'COMPLETED'].indexOf(actionStatus) < 0) return error_(400, 'PIC hanya dapat mengubah status menjadi IN_PROGRESS atau COMPLETED.');
            if (actionStatus === 'COMPLETED' && !String(requestedPayload.correctiveActionEvidence || '').trim()) return error_(400, 'Bukti pelaksanaan wajib diisi sebelum tindakan ditandai selesai.');
          } else {
            if (!isHseVerifier || incidentActorHasInvestigationConflict_(existingRecord, user)) return error_(403, 'Verifikasi efektivitas hanya dapat dilakukan HSE independen.');
            if (String(existingRecord.correctiveActionVerifiedAt || '').trim() || String(existingRecord.correctiveActionVerifiedByUserId || '').trim()) return error_(409, 'Tindakan legacy sudah diverifikasi dan tidak dapat diverifikasi ulang.');
            if (String(existingRecord.correctiveActionStatus || '') !== 'COMPLETED' || !String(existingRecord.correctiveActionEvidence || '').trim() || !String(requestedPayload.correctiveActionEffectivenessNotes || '').trim()) return error_(400, 'Verifikasi efektivitas memerlukan status COMPLETED, bukti pelaksanaan, dan catatan efektivitas.');
            requestedPayload.correctiveActionVerifiedBy = String(user.displayName || user.email || 'HSE');
            requestedPayload.correctiveActionVerifiedByUserId = String(user.id || '').trim();
            requestedPayload.correctiveActionVerifiedByEmail = String(user.email || '').trim().toLowerCase();
            requestedPayload.correctiveActionVerifiedAt = new Date().toISOString();
          }
        } else {
          if (!isAdmin && !isReviewer) return error_(403, 'Catatan review hanya dapat diperbarui KTT/SPT/SPV terverifikasi.');
          if (changedIncidentKeys.some(function(key) { return ['reviewNotes'].indexOf(key) === -1; })) return error_(403, 'Reviewer hanya dapat memperbarui catatan review.');
        }
      } else if (nextIncidentStatus === 'REVIEWED_KTT') {
        if (!isAdmin && !isReviewer) return error_(403, 'Review insiden hanya dapat dilakukan KTT/SPT/SPV terverifikasi.');
        if (oldIncidentStatus !== 'INVESTIGATING') return error_(409, 'Insiden harus dalam status Investigating sebelum direview.');
        if (changedIncidentKeys.some(function(key) { return ['status', 'reviewNotes'].indexOf(key) === -1; })) return error_(403, 'Reviewer tidak dapat mengubah hasil investigasi.');
        const whys = Array.isArray(existingRecord.fiveWhyAnalysis) ? existingRecord.fiveWhyAnalysis : [];
        const rootCause = String(existingRecord.rootCause || '').trim();
        const actions = Array.isArray(existingRecord.correctiveActions) ? existingRecord.correctiveActions : [];
        if (whys.filter(function(item) { return String(item || '').trim(); }).length < 5 || !rootCause || !actions.some(function(item) { return String(item || '').trim(); })) {
          return error_(400, 'Review memerlukan lima tahapan Why, akar penyebab, dan tindakan koreksi yang lengkap.');
        }
        const actionItems = Array.isArray(existingRecord.correctiveActionItems) ? existingRecord.correctiveActionItems : [];
        if (existingRecord.correctiveActionWorkflowVersion === 'PER_ITEM_V1' && actionItems.length === 0) return error_(400, 'Insiden baru wajib memiliki minimal satu item tindakan koreksi dengan PIC dan target masing-masing.');
        if (actionItems.length) {
          if (actions.length !== actionItems.length || actionItems.some(function(item, index) { return String(actions[index] || '').trim() !== String(item.description || '').trim(); })) return error_(400, 'Daftar tindakan koreksi dan detail setiap item harus sama urutan dan jumlahnya.');
          if (actionItems.length > 100) return error_(400, 'Jumlah tindakan koreksi dalam satu insiden tidak boleh melebihi 100 item.');
          const incidentCompanyCode = String(existingRecord.companyCode || existingRecord.contractorCode || existingRecord.ownerCompanyCode || '').trim().toUpperCase();
          if (!incidentCompanyCode) return error_(403, 'Perusahaan pemilik insiden tidak dapat diverifikasi.');
          const assignedItems = [];
          const seenIds = {};
          for (var itemIndex = 0; itemIndex < actionItems.length; itemIndex++) {
            const item = actionItems[itemIndex] || {};
            const itemId = String(item.id || '').trim();
            const description = String(item.description || '').trim();
            const picEmail = String(item.picEmail || '').trim().toLowerCase();
            const targetDate = String(item.targetDate || '').trim();
            if (!itemId || seenIds[itemId] || !description || !String(item.pic || '').trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(picEmail) || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate) || !isValidISODateString_(targetDate)) return error_(400, 'Setiap item tindakan wajib memiliki uraian, PIC, email, dan target tanggal yang valid.');
            seenIds[itemId] = true;
            const picAccount = findUserByEmail_(picEmail);
            if (!picAccount || picAccount.status !== 'ACTIVE') return error_(400, 'Akun PIC untuk item tindakan tidak ditemukan atau tidak aktif: ' + picEmail);
            if (String(picAccount.companyCode || '').trim().toUpperCase() !== incidentCompanyCode) return error_(403, 'Setiap PIC tindakan harus berasal dari perusahaan pemilik insiden.');
            const picUserId = String(picAccount.id || '').trim();
            if (!picUserId) return error_(409, 'Identitas akun PIC tidak lengkap: ' + picEmail);
            const assignedItem = Object.assign({}, item, { pic: String(picAccount.displayName || item.pic).trim(), picEmail: String(picAccount.email || picEmail).trim().toLowerCase(), picUserId: picUserId, status: 'OPEN' });
            ['evidence', 'effectivenessNotes', 'verifiedBy', 'verifiedByUserId', 'verifiedByEmail', 'verifiedAt'].forEach(function(key) { delete assignedItem[key]; });
            assignedItems.push(assignedItem);
          }
          requestedPayload.correctiveActionItems = assignedItems;
        } else {
          const actionPIC = String(existingRecord.correctiveActionPIC || '').trim();
          const actionPICEmail = String(existingRecord.correctiveActionPICEmail || '').trim().toLowerCase();
          const actionTargetDate = String(existingRecord.correctiveActionTargetDate || '').trim();
          if (!actionPIC || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(actionPICEmail) || !/^\d{4}-\d{2}-\d{2}$/.test(actionTargetDate) || !isValidISODateString_(actionTargetDate)) return error_(400, 'Review memerlukan PIC tindakan koreksi, email PIC, dan target penyelesaian yang valid.');
          const assignedActionUser = findUserByEmail_(actionPICEmail);
          if (!assignedActionUser || assignedActionUser.status !== 'ACTIVE') return error_(400, 'Akun PIC tindakan koreksi tidak ditemukan atau tidak aktif.');
          if (!existingRecord.companyCode || String(assignedActionUser.companyCode || '').trim().toUpperCase() !== String(existingRecord.companyCode).trim().toUpperCase()) return error_(403, 'PIC tindakan koreksi harus berasal dari perusahaan yang sama dengan pemilik insiden.');
          requestedPayload.correctiveActionPIC = String(assignedActionUser.displayName || actionPIC).trim();
          requestedPayload.correctiveActionPICEmail = String(assignedActionUser.email || actionPICEmail).trim().toLowerCase();
          requestedPayload.correctiveActionPICUserId = String(assignedActionUser.id || '').trim();
          if (!requestedPayload.correctiveActionPICUserId) return error_(409, 'Identitas akun PIC tidak lengkap; PIC tidak dapat ditetapkan.');
        }
        if (!isAdmin) {
          const investigatorIds = Array.isArray(existingRecord.investigatorUserIds) ? existingRecord.investigatorUserIds : [];
          const investigatorEmails = Array.isArray(existingRecord.investigatorEmails) ? existingRecord.investigatorEmails : [];
          if (investigatorIds.length === 0 && investigatorEmails.length === 0) return error_(409, 'Identitas investigator belum tercatat. Simpan hasil investigasi terlebih dahulu sebelum review.');
          if (incidentActorHasInvestigationConflict_(existingRecord, user)) return error_(403, 'Investigator tidak boleh mereview insiden yang diinvestigasinya sendiri. Gunakan akun pejabat lain.');
        }
        const reviewerRole = roles.indexOf('KTT') >= 0 ? 'KTT' : roles.indexOf('SPT') >= 0 ? 'SPT' : 'SPV';
        requestedPayload.reviewedBy = String(user.displayName || user.email || 'KTT');
        requestedPayload.reviewedAt = new Date().toISOString();
        requestedPayload.reviewedByUserId = String(user.id || '').trim();
        requestedPayload.reviewedByEmail = String(user.email || '').trim().toLowerCase();
        requestedPayload.reviewedRole = isAdmin ? 'Admin CGG' : reviewerRole;
      } else if (nextIncidentStatus === 'CLOSED' && oldIncidentStatus === 'CLOSED') {
        if (!isAdmin && !isKTT) return error_(403, 'Penutupan insiden hanya dapat dilakukan KTT terverifikasi atau Admin CGG.');
        if (changedIncidentKeys.some(function(key) { return key !== 'status'; })) return error_(403, 'Insiden yang sudah ditutup tidak dapat diubah.');
      } else if (nextIncidentStatus === 'CLOSED') {
        if (!isAdmin && !isKTT) return error_(403, 'Penutupan insiden hanya dapat dilakukan KTT terverifikasi atau Admin CGG.');
        if (oldIncidentStatus !== 'REVIEWED_KTT') return error_(409, 'Insiden harus direview terlebih dahulu sebelum ditutup.');
        if (changedIncidentKeys.some(function(key) { return key !== 'status'; })) return error_(403, 'Penutupan insiden hanya dapat mengubah status; metadata review tidak boleh diubah.');
        const closureItems = Array.isArray(existingRecord.correctiveActionItems) ? existingRecord.correctiveActionItems : [];
        if (closureItems.length) {
          const allItemsVerified = closureItems.every(function(item) {
            return String(item.status || '') === 'COMPLETED' && String(item.evidence || '').trim() && String(item.effectivenessNotes || '').trim() && String(item.verifiedByUserId || '').trim() && String(item.verifiedAt || '').trim();
          });
          if (!allItemsVerified) return error_(409, 'Insiden belum dapat ditutup: seluruh item tindakan koreksi harus selesai, memiliki bukti, dan diverifikasi efektivitasnya oleh HSE.');
        } else if (String(existingRecord.correctiveActionStatus || '') !== 'COMPLETED' || !String(existingRecord.correctiveActionEvidence || '').trim() || !String(existingRecord.correctiveActionEffectivenessNotes || '').trim() || !existingRecord.correctiveActionVerifiedByUserId || !existingRecord.correctiveActionVerifiedAt) {
          return error_(409, 'Insiden belum dapat ditutup: tindakan koreksi harus selesai, bukti pelaksanaan tersedia, dan efektivitas telah diverifikasi HSE.');
        }
        if (!isAdmin) {
          if (!existingRecord.reviewedByUserId) return error_(409, 'Identitas reviewer belum tercatat. Review harus diverifikasi sebelum insiden ditutup.');
          if (incidentActorHasInvestigationConflict_(existingRecord, user)) return error_(403, 'Investigator tidak boleh menutup insiden yang diinvestigasinya sendiri. Gunakan akun KTT lain.');
        }
        requestedPayload.closedBy = String(user.displayName || user.email || 'KTT');
        requestedPayload.closedAt = new Date().toISOString();
        requestedPayload.closedByUserId = String(user.id || '').trim();
        requestedPayload.closedByEmail = String(user.email || '').trim().toLowerCase();
        requestedPayload.closedRole = isAdmin ? 'Admin CGG' : 'KTT';
      } else {
        return error_(400, 'Transisi status insiden tidak valid.');
      }
    }

    if (entity === 'picas') {
      const approvalStageError = enforcePicaApprovalStageRules_(existingRecord, requestedPayload, user);
      if (approvalStageError) return approvalStageError;
    }
    const isPrivilegedEditor = isAdminCGG_(user) || isCompanyAdmin_(user);
    // Company Admin may manage PICA details in its tenant, but cannot bypass the
    // operational approval chain or directly mark a PICA closed.
    if (entity === 'picas' && isCompanyAdmin_(user) && !isAdminCGG_(user)) {
      const oldStagesForCompanyAdmin = existingRecord.approvalStages || {};
      const requestedStagesForCompanyAdmin = requestedPayload.approvalStages || oldStagesForCompanyAdmin;
      if (Object.prototype.hasOwnProperty.call(requestedPayload, 'approvalStages') &&
          JSON.stringify(requestedStagesForCompanyAdmin) !== JSON.stringify(oldStagesForCompanyAdmin)) {
        return error_(403, 'Admin Perusahaan tidak dapat mengubah tahapan persetujuan PICA.');
      }
      const requestedStatusForCompanyAdmin = String(requestedPayload.status || existingRecord.status || '').toUpperCase();
      if (requestedStatusForCompanyAdmin === 'CLOSED') {
        return error_(403, 'Admin Perusahaan tidak dapat menutup PICA. Penutupan akhir hanya dapat dilakukan SPV HSE yang telah diverifikasi.');
      }
      if (['OPEN', 'PROGRESS', 'CLOSED'].indexOf(requestedStatusForCompanyAdmin) === -1) {
        return error_(403, 'Status PICA tidak valid.');
      }
    }
    if (!isPrivilegedEditor) {
      if (entity !== 'picas' && entity !== 'incidents') return error_(403, 'Data operasional yang sudah dikirim tidak dapat diedit atau dihapus.');
      if (entity === 'incidents') { /* Incident-specific role and state checks were applied above. */ }
      if (entity === 'picas') {
      const roles = user.roles || [];
      const email = String(user.email || '').trim().toLowerCase();
      const isAssignedPIC = Boolean(existingRecord.assignedToEmail && String(existingRecord.assignedToEmail).trim().toLowerCase() === email);
      const isHSEValidator = roles.some(function(role) { return ['Foreman Safety', 'SPV HSE'].indexOf(role) >= 0; }) && user.roleVerified === true;
      const oldStatus = String(existingRecord.status || 'OPEN').toUpperCase();
      const nextStatus = String(requestedPayload.status || oldStatus).toUpperCase();
      const approvalAuditFields = ['foremanApprovedByUserId', 'foremanApprovedByEmail', 'foremanApprovedBy', 'foremanApprovedAt', 'spvHseApprovedByUserId', 'spvHseApprovedByEmail', 'spvHseApprovedBy', 'spvHseApprovedAt'];
      const allowedKeys = nextStatus === 'CLOSED' || (nextStatus === 'PROGRESS' && oldStatus === 'WAITING_HSE')
        ? ['status', 'rejectionReason', 'hseValidatedBy', 'hseValidatedRole', 'hseValidatedByUserId', 'hseValidatedByEmail', 'hseValidatedAt', 'completionDate', 'adminOverride', 'updatedAt']
        : nextStatus === 'WAITING_HSE'
          ? ['status', 'correctiveAction', 'closureMethod', 'evidencePhotoUrl', 'evidencePhotoFileId', 'submittedAt', 'closeRequestedAt', 'rejectionReason', 'approvalStages', 'updatedAt'].concat(approvalAuditFields)
          : ['status', 'correctiveAction', 'evidencePhotoUrl', 'evidencePhotoFileId', 'updatedAt'];
      const changedKeys = Object.keys(requestedPayload).filter(function(key) {
        return JSON.stringify(requestedPayload[key]) !== JSON.stringify(existingRecord[key]);
      });
      if (changedKeys.some(function(key) { return allowedKeys.indexOf(key) === -1; })) return error_(403, 'Perubahan PICA tidak diizinkan untuk tahap akun ini.');
      // Approval-stage writes are a separate HSE action while the PICA remains
      // WAITING_HSE. The stage validator above enforces the verified role and
      // Foreman Safety -> SPV HSE order; do not mistake this for a PIC resubmission.
      const isApprovalStageUpdate = changedKeys.indexOf('approvalStages') >= 0 &&
        changedKeys.every(function(key) { return ['approvalStages', 'updatedAt'].concat(approvalAuditFields).indexOf(key) >= 0; });
      if (isApprovalStageUpdate) {
        if (!isHSEValidator) return error_(403, 'Persetujuan tahapan PICA hanya dapat dilakukan HSE terverifikasi.');
      } else if (nextStatus === 'WAITING_HSE' || (nextStatus === 'PROGRESS' && oldStatus !== 'WAITING_HSE')) {
        if (!isAssignedPIC) return error_(403, 'Hanya PIC yang ditugaskan dapat memperbarui tindak lanjut PICA.');
      } else if (nextStatus === 'CLOSED') {
        if (!isAdminCGG_(user) && !isHSEValidator) return error_(403, 'Penutupan PICA hanya dapat dilakukan SPV HSE terverifikasi atau Admin CGG.');
        if (isAdminCGG_(user) && oldStatus === 'CLOSED') return error_(409, 'PICA sudah berstatus CLOSED.');
      } else if (nextStatus === 'PROGRESS' && oldStatus === 'WAITING_HSE') {
        if (!isHSEValidator) return error_(403, 'Pengembalian PICA hanya dapat dilakukan Foreman Safety atau SPV HSE terverifikasi.');
      }
      }
    }
    const scopedPayload = (!isPrivilegedEditor && entity === 'picas')
      ? Object.assign({}, existingRecord, requestedPayload)
      : applyRecordScope_(entity, Object.assign({}, existingRecord, requestedPayload), user, false);
    // Organization ownership is immutable through normal record updates.
    ['companyCode', 'contractorCode', 'parentCompanyCode', 'subcontractorCode', 'subkonCode'].forEach(function(key) {
      if (Object.prototype.hasOwnProperty.call(existingRecord, key)) scopedPayload[key] = existingRecord[key];
      else delete scopedPayload[key];
    });
    let auditDetails = null;
    if (entity === 'incidents' && (
      String(scopedPayload.status || '') !== String(existingRecord.status || '') ||
      String(scopedPayload.correctiveActionStatus || '') !== String(existingRecord.correctiveActionStatus || '') ||
      String(scopedPayload.correctiveActionEvidence || '') !== String(existingRecord.correctiveActionEvidence || '') ||
      String(scopedPayload.correctiveActionVerifiedAt || '') !== String(existingRecord.correctiveActionVerifiedAt || '') ||
      JSON.stringify(scopedPayload.correctiveActionItems || []) !== JSON.stringify(existingRecord.correctiveActionItems || []) ||
      String(scopedPayload.correctiveActionPICUserId || '') !== String(existingRecord.correctiveActionPICUserId || '')
    )) {
      auditDetails = {
        statusFrom: existingRecord.status || '',
        statusTo: scopedPayload.status || '',
        reviewedBy: requestedPayload.reviewedBy || null,
        reviewedAt: requestedPayload.reviewedAt || null,
        reviewedByUserId: requestedPayload.reviewedByUserId || null,
        reviewedByEmail: requestedPayload.reviewedByEmail || null,
        reviewedRole: requestedPayload.reviewedRole || null,
        closedBy: requestedPayload.closedBy || null,
        closedAt: requestedPayload.closedAt || null,
        closedByUserId: requestedPayload.closedByUserId || null,
        closedByEmail: requestedPayload.closedByEmail || null,
        closedRole: requestedPayload.closedRole || null,
        reviewNotes: requestedPayload.reviewNotes || null,
        correctiveActionStatus: scopedPayload.correctiveActionStatus || null,
        correctiveActionPIC: scopedPayload.correctiveActionPIC || null,
        correctiveActionPICEmail: scopedPayload.correctiveActionPICEmail || null,
        correctiveActionPICUserId: scopedPayload.correctiveActionPICUserId || null,
        correctiveActionPICReconciledBy: scopedPayload.correctiveActionPICReconciledBy || null,
        correctiveActionPICReconciledByUserId: scopedPayload.correctiveActionPICReconciledByUserId || null,
        correctiveActionPICReconciledByEmail: scopedPayload.correctiveActionPICReconciledByEmail || null,
        correctiveActionPICReconciledAt: scopedPayload.correctiveActionPICReconciledAt || null,
        correctiveActionTargetDate: scopedPayload.correctiveActionTargetDate || null,
        correctiveActionEvidence: scopedPayload.correctiveActionEvidence || null,
        correctiveActionEffectivenessNotes: scopedPayload.correctiveActionEffectivenessNotes || null,
        correctiveActionVerifiedBy: scopedPayload.correctiveActionVerifiedBy || null,
        correctiveActionVerifiedByUserId: scopedPayload.correctiveActionVerifiedByUserId || null,
        correctiveActionVerifiedByEmail: scopedPayload.correctiveActionVerifiedByEmail || null,
        correctiveActionVerifiedAt: scopedPayload.correctiveActionVerifiedAt || null,
        correctiveActionItems: scopedPayload.correctiveActionItems || null
      };
    }
    if (entity === 'picas') {
      const oldStages = existingRecord.approvalStages || {};
      const nextStages = scopedPayload.approvalStages || oldStages;
      const stageChanges = {};
      ['foreman', 'spvHse', 'ktt'].forEach(function(stage) {
        if (nextStages[stage] !== oldStages[stage]) {
          stageChanges[stage] = { from: oldStages[stage] === true, to: nextStages[stage] === true };
        }
      });
      const oldStatus = String(existingRecord.status || '').toUpperCase();
      const nextStatus = String(scopedPayload.status || oldStatus).toUpperCase();
      if (Object.keys(stageChanges).length > 0 || oldStatus !== nextStatus) {
        auditDetails = {
          approvalStageChanges: stageChanges,
          foremanApprovedByUserId: scopedPayload.foremanApprovedByUserId || null,
          foremanApprovedByEmail: scopedPayload.foremanApprovedByEmail || null,
          foremanApprovedAt: scopedPayload.foremanApprovedAt || null,
          spvHseApprovedByUserId: scopedPayload.spvHseApprovedByUserId || null,
          spvHseApprovedByEmail: scopedPayload.spvHseApprovedByEmail || null,
          spvHseApprovedAt: scopedPayload.spvHseApprovedAt || null,
          statusFrom: oldStatus,
          statusTo: nextStatus,
          assignedToEmail: scopedPayload.assignedToEmail || existingRecord.assignedToEmail || null,
          hseValidatedBy: scopedPayload.hseValidatedBy || null,
          hseValidatedRole: scopedPayload.hseValidatedRole || null,
          hseValidatedByUserId: scopedPayload.hseValidatedByUserId || null,
          hseValidatedByEmail: scopedPayload.hseValidatedByEmail || null,
          hseValidatedAt: scopedPayload.hseValidatedAt || null,
          rejectionReason: scopedPayload.rejectionReason || null,
          submittedAt: scopedPayload.submittedAt || null,
          completionDate: scopedPayload.completionDate || null
        };
      }
    }
    const expectedPicaState = entity === 'picas' ? { status: existingRecord.status, approvalStages: existingRecord.approvalStages || {} } : null;
    // The client sends the updatedAt value it last read. Preserve it as an optimistic
    // concurrency token so an older full-record edit cannot overwrite newer server data.
    const expectedRecordUpdatedAt = Object.prototype.hasOwnProperty.call(requestedPayload, 'updatedAt')
      ? String(requestedPayload.updatedAt || '')
      : null;
    return success_(updateRecord_(entity, id, scopedPayload, user, auditDetails, expectedPicaState, expectedRecordUpdatedAt));
  }


  return error_(
    405,
    'Method not allowed'
  );
}


// ============================================================
// LOGIN
// ============================================================

function loginRateLimitKey_(email) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(email || '').trim().toLowerCase(),
    Utilities.Charset.UTF_8
  );
  return 'login-fail:' + Utilities.base64EncodeWebSafe(digest).replace(/=+$/g, '');
}

function reserveLoginAttempt_(email) {
  // Check and increment atomically. Separate check/increment calls allow
  // concurrent requests to all pass the threshold before any failure is counted.
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const cache = CacheService.getScriptCache();
    const key = loginRateLimitKey_(email);
    const attempts = Number(cache.get(key) || 0);
    if (attempts >= 10) return false;
    cache.put(key, String(attempts + 1), 300);
    return true;
  } finally {
    lock.releaseLock();
  }
}

function clearLoginFailures_(email) {
  CacheService.getScriptCache().remove(loginRateLimitKey_(email));
}

function login_(payload) {
  const input = isObject_(payload) ? payload : {};
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  if (!email || !password) return error_(400, 'Email dan password diperlukan');
  if (!reserveLoginAttempt_(email)) return error_(429, 'Terlalu banyak percobaan login. Coba kembali setelah 5 menit.');

  const user = findUserByEmail_(email);
  let validPassword = false;
  if (user && user.passwordHash && user.passwordSalt) {
    validPassword = constantTimeStringEquals_(passwordHash_(password, user.passwordSalt), user.passwordHash);
  } else if (user && user.password) {
    // Backward compatibility for existing accounts; migrate the row to a hash after successful login.
    validPassword = user.password === password;
    if (validPassword) migrateLegacyPassword_(user, password);
  }
  if (!user || !validPassword || user.status !== 'ACTIVE') {
    return error_(401, 'Email atau password salah atau akun tidak aktif');
  }
  clearLoginFailures_(email);
  return createSessionResponse_(user);
}

function register_(payload) {
  return error_(403, 'Pendaftaran mandiri dinonaktifkan. Akun hanya dapat dibuat oleh Admin CGG.');
}


/**
 * Verify a Google Identity Services ID token in one shared place.
 * Never log the credential itself. The tokeninfo endpoint validates the
 * signature with Google; HDOS additionally checks audience, email and expiry.
 */
function verifyGoogleIdToken_(credential, expectedClientId) {
  const token = String(credential || '').trim();
  const clientId = String(expectedClientId || '').trim();
  if (!token) {
    console.warn('[HDOS Google Auth C-1E-G] Credential kosong.');
    return { ok: false, status: 400, message: 'Kredensial Google diperlukan.' };
  }
  if (!clientId) {
    console.error('[HDOS Google Auth C-1E-G] Script Property GOOGLE_CLIENT_ID kosong.');
    return { ok: false, status: 503, message: 'Google OAuth belum dikonfigurasi oleh administrator.' };
  }

  let response;
  try {
    response = UrlFetchApp.fetch(
      'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token),
      { muteHttpExceptions: true, followRedirects: true }
    );
  } catch (err) {
    console.error('[HDOS Google Auth C-1E-G] UrlFetchApp gagal: ' + String(err && err.message || err));
    return { ok: false, status: 502, message: 'Tidak dapat menghubungi layanan verifikasi Google. Periksa otorisasi external request Apps Script.' };
  }

  const responseCode = response.getResponseCode();
  if (responseCode !== 200) {
    console.warn('[HDOS Google Auth C-1E-G] Token ditolak Google. HTTP ' + responseCode);
    return { ok: false, status: 401, message: 'Token Google tidak valid atau sudah kedaluwarsa. Silakan ulangi login Google.' };
  }

  let tokenInfo;
  try {
    tokenInfo = JSON.parse(response.getContentText() || '{}');
  } catch (err) {
    console.error('[HDOS Google Auth C-1E-G] Respons tokeninfo bukan JSON valid: ' + String(err && err.message || err));
    return { ok: false, status: 502, message: 'Respons verifikasi Google tidak dapat dibaca. Silakan coba kembali.' };
  }

  const expiry = Number(tokenInfo.exp || 0);
  const emailVerified = tokenInfo.email_verified === true || String(tokenInfo.email_verified || '').toLowerCase() === 'true';
  if (String(tokenInfo.aud || '') !== clientId) {
    console.warn('[HDOS Google Auth C-1E-G] Audience token tidak cocok dengan GOOGLE_CLIENT_ID.');
    return { ok: false, status: 401, message: 'Token Google berasal dari aplikasi yang berbeda. Periksa GOOGLE_CLIENT_ID.' };
  }
  if (!emailVerified || !tokenInfo.email || !tokenInfo.sub) {
    console.warn('[HDOS Google Auth C-1E-G] Klaim email_verified, email, atau sub tidak lengkap.');
    return { ok: false, status: 401, message: 'Identitas Google belum terverifikasi atau data akun tidak lengkap.' };
  }
  if (!Number.isFinite(expiry) || expiry <= Math.floor(Date.now() / 1000)) {
    console.warn('[HDOS Google Auth C-1E-G] Token kedaluwarsa atau klaim exp tidak valid.');
    return { ok: false, status: 401, message: 'Token Google sudah kedaluwarsa. Silakan ulangi login Google.' };
  }

  const email = String(tokenInfo.email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, status: 401, message: 'Alamat email pada akun Google tidak valid.' };
  }
  tokenInfo.email = email;
  return { ok: true, tokenInfo: tokenInfo };
}

function googleLogin_(payload) {
  const input = isObject_(payload) ? payload : {};
  const clientId = PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID');
  const verification = verifyGoogleIdToken_(input.credential, clientId);
  if (!verification.ok) return error_(verification.status, verification.message);
  const tokenInfo = verification.tokenInfo;

  let user = findUserByEmail_(tokenInfo.email);
  if (user && user.status === 'PENDING') return error_(403, 'Profil akun sudah diterima dan sedang menunggu persetujuan Admin CGG.');
  if (user && user.status !== 'ACTIVE') return error_(403, 'Akun tidak aktif. Hubungi administrator.');
  if (!user) return error_(403, 'Akun Google belum didaftarkan. Lengkapi profil untuk mengajukan akses HDOS.');
  if (user.googleSub && String(user.googleSub) !== String(tokenInfo.sub)) return error_(403, 'Akun Google tidak cocok dengan akun yang telah ditautkan. Hubungi Admin CGG.');
  setGoogleSubject_(user.id, String(tokenInfo.sub));
  return createSessionResponse_(user);
}

function isCggEmailAllowed_(email) {
  // HDOS accepts any valid, Google-verified email address. Company access
  // boundaries are enforced by companyCode, role, and server authorization,
  // not by restricting users to a corporate email domain.
  const normalizedEmail = String(email || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail);
}

function appendUniqueUser_(email, rowValues) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (findUserByEmail_(email)) return false;
    getSheet_('users').appendRow(rowValues);
    return true;
  } finally {
    lock.releaseLock();
  }
}

function isRequestedLevelAllowed_(level, companyCode, companyRole) {
  const cggLevels = ['KTT', 'PM', 'Superintendent', 'Supervisor', 'Foreman', 'Officer', 'Staff', 'Crew'];
  const externalLevels = ['PJO', 'Superintendent', 'Supervisor', 'Foreman', 'Staff', 'Crew'];
  const allowed = String(companyCode || '').trim().toUpperCase() === 'CGG' ? cggLevels : externalLevels;
  return allowed.indexOf(String(level || '').trim()) >= 0 &&
    (String(companyCode || '').trim().toUpperCase() === 'CGG' || ['Contractor', 'Subkon'].indexOf(String(companyRole || '')) >= 0);
}

function googleOnboard_(payload) {
  const input = isObject_(payload) ? payload : {};
  const credential = String(input.credential || '');
  const displayName = String(input.displayName || '').trim();
  const companyCode = String(input.companyCode || '').trim().toUpperCase();
  const position = String(input.position || '').trim();
  const department = String(input.department || '').trim();
  const section = String(input.section || '').trim();
  const requestedLevel = String(input.requestedLevel || '').trim();
  if (!credential) return error_(400, 'Kredensial Google diperlukan.');
  if (displayName.length < 2 || !companyCode || !department || !position || !requestedLevel) return error_(400, 'Nama lengkap, perusahaan, level jabatan, departemen, dan jabatan wajib diisi.');
  if (department.length > 80 || position.length > 100) return error_(400, 'Departemen maksimal 80 karakter dan jabatan maksimal 100 karakter.');
  if (!/^[A-Z0-9][A-Z0-9 .&_-]{1,39}$/.test(companyCode)) return error_(400, 'Kode/nama perusahaan tidak valid. Gunakan kode seperti CGG, SLS, atau VIP.');
  const clientId = PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID');
  const verification = verifyGoogleIdToken_(credential, clientId);
  if (!verification.ok) return error_(verification.status, verification.message);
  const tokenInfo = verification.tokenInfo;
  const email = String(tokenInfo.email).trim().toLowerCase();
  if (!isCggEmailAllowed_(email)) return error_(400, 'Alamat email Google tidak valid.');
  let parentCode = '';
  let registrationCompanyRole = 'CGG';
  if (companyCode === 'CGG') {
    // CGG personnel may register using their own verified Google/Gmail account.
    // Self-registration always receives only the Employee role and roleVerified=false.
    // Admin CGG must verify senior positions before elevated access is granted.
  } else {
    const company = findCompanyRegistry_(companyCode);
    if (!company || company.status !== 'ACTIVE') {
      return error_(400, 'Perusahaan belum terdaftar atau belum aktif pada master perusahaan HDOS. Hubungi Admin CGG untuk menambahkan perusahaan.');
    }
    const role = String(company.role || '').trim();
    registrationCompanyRole = role;
    if (['Contractor', 'Subkon'].indexOf(role) === -1) return error_(400, 'Kategori perusahaan pada master tidak valid.');
    parentCode = role === 'Subkon' ? String(company.parentCompanyCode || '').trim().toUpperCase() : '';
    if (role === 'Subkon') {
      const parent = findCompanyRegistry_(parentCode);
      if (!parent || parent.status !== 'ACTIVE' || String(parent.role || '') !== 'Contractor') {
        return error_(409, 'Master perusahaan Subkon belum memiliki Contractor induk aktif yang valid.');
      }
    }
  }
  if (!isRequestedLevelAllowed_(requestedLevel, companyCode, registrationCompanyRole)) return error_(400, 'Level jabatan tidak sesuai dengan kategori perusahaan. Pilih level yang tersedia untuk perusahaan tersebut.');
  // Self-registration activates an Employee account immediately. The job title is profile metadata only;
  // elevated application roles are assigned separately by Admin CGG, never inferred from free-text fields.
  const id = Utilities.getUuid();
  const userRow = [id, email, '', displayName, 'Employee', 'ACTIVE', '', '', String(tokenInfo.sub), companyCode, parentCode, position, department, section, false, requestedLevel];
  if (!appendUniqueUser_(email, userRow)) return error_(409, 'Email ini sudah terdaftar. Silakan masuk atau hubungi Admin CGG.');
  logAudit_({ id: 'SYSTEM', email: 'system@hdos.local', roles: ['SYSTEM'] }, 'GOOGLE_SELF_REGISTERED_ACTIVE_ACCOUNT', 'users', id, { targetEmail: email, role: 'Employee', requestedLevel: requestedLevel, position: position, department: department, companyCode: companyCode, parentCompanyCode: parentCode, status: 'ACTIVE', roleVerified: false });
  return success_({ pending: false, message: 'Akun berhasil dibuat dan langsung aktif. Akun CGG memiliki akses internal sesuai kebijakan perusahaan; akun kontraktor/subkon tetap terbatas pada akses lihat.' });
}

function listPublicCompanies_() {
  const sheet = getSheet_('companies');
  const rows = sheet.getDataRange().getValues();
  const companies = [];
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][6] || '').toUpperCase() !== 'ACTIVE') continue;
    companies.push({ code: String(rows[i][0] || '').trim().toUpperCase(), name: String(rows[i][1] || '').trim(), role: String(rows[i][2] || '').trim(), parentCompanyCode: String(rows[i][3] || '').trim().toUpperCase() });
  }
  companies.sort(function(a, b) {
    const roleOrder = (a.role === 'Contractor' ? 0 : 1) - (b.role === 'Contractor' ? 0 : 1);
    if (roleOrder !== 0) return roleOrder;
    if (a.role === 'Subkon' && b.role === 'Subkon' && a.parentCompanyCode !== b.parentCompanyCode) return a.parentCompanyCode.localeCompare(b.parentCompanyCode);
    return a.name.localeCompare(b.name, 'id');
  });
  return success_(companies);
}

function listCompanyRegistry_() {
  const sheet = getSheet_('companies');
  const rows = sheet.getDataRange().getValues();
  const companies = [];
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    if (!code) continue;
    companies.push({
      code: code,
      name: String(rows[i][1] || '').trim(),
      role: String(rows[i][2] || '').trim(),
      parentCompanyCode: String(rows[i][3] || '').trim().toUpperCase(),
      emailDomains: String(rows[i][4] || '').trim(),
      autoProvision: String(rows[i][5] || '').toUpperCase() === 'TRUE',
      status: String(rows[i][6] || 'INACTIVE').toUpperCase(),
      passportStatus: String(rows[i][7] || 'ACTIVE').toUpperCase(),
      picName: String(rows[i][8] || '').trim(),
      picContact: String(rows[i][9] || '').trim(),
      safetyPassportExpiry: String(rows[i][10] || '').trim()
    });
  }
  return success_(companies);
}


function normalizeContractorComplianceReport_(payload) {
  const input = isObject_(payload) ? payload : {};
  const period = String(input.period || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw httpError_(400, 'Periode laporan wajib menggunakan format YYYY-MM.');
  const numberFields = [
    'manpowerCount', 'equipmentCount', 'mcuEligibleCount',
    'mcuFitCount', 'inductionRequiredCount', 'inductionCompletedCount',
    'safeHours', 'ltiCount'
  ];
  const values = {};
  numberFields.forEach(function(field) {
    const value = Number(input[field]);
    if (!Number.isSafeInteger(value) || value < 0) throw httpError_(400, 'Nilai ' + field + ' wajib berupa bilangan bulat nol atau lebih.');
    values[field] = value;
  });
  if (values.mcuFitCount > values.mcuEligibleCount) throw httpError_(400, 'Jumlah MCU fit tidak boleh melebihi jumlah pekerja yang wajib MCU.');
  if (values.inductionCompletedCount > values.inductionRequiredCount) throw httpError_(400, 'Jumlah induksi selesai tidak boleh melebihi jumlah pekerja yang wajib induksi.');
  const remarks = String(input.remarks || '').trim();
  if (remarks.length > 1000) throw httpError_(400, 'Catatan laporan maksimal 1.000 karakter.');
  return Object.assign({ period: period, remarks: remarks }, values);
}

function canSubmitContractorComplianceReport_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) {
    return ['Company Admin', 'Contractor', 'Subkon', 'Contractor PIC'].indexOf(role) >= 0;
  });
}

function canReviewContractorComplianceReport_(user) {
  const roles = user && user.roles || [];
  return isAdminCGG_(user) || (
    user && user.roleVerified === true &&
    String(user.companyCode || '').trim().toUpperCase() === 'CGG' &&
    roles.some(function(role) { return ['Foreman Safety', 'SPV HSE'].indexOf(role) >= 0; })
  );
}

function canViewContractorComplianceReports_(user) {
  return isAdminCGG_(user) || canReviewContractorComplianceReport_(user) ||
    (user && user.roleVerified === true && String(user.companyCode || '').trim().toUpperCase() === 'CGG' && isOversightRole_(user)) ||
    canSubmitContractorComplianceReport_(user);
}

function createContractorComplianceReport_(payload, user) {
  if (!canSubmitContractorComplianceReport_(user)) return error_(403, 'Hanya Admin Perusahaan atau PIC kontraktor/subkon yang dapat mengirim laporan bulanan.');
  const companyCode = String(user.companyCode || '').trim().toUpperCase();
  if (!companyCode || companyCode === 'CGG') return error_(403, 'Laporan ini hanya untuk perusahaan Contractor dan Subkon yang terdaftar.');
  const company = findCompanyRegistry_(companyCode);
  if (!company || company.status !== 'ACTIVE') return error_(403, 'Perusahaan tidak aktif atau tidak terdaftar pada master HDOS.');

  let normalized;
  try { normalized = normalizeContractorComplianceReport_(payload); }
  catch (error) { return error_(error.status || 400, error.message || 'Data laporan tidak valid.'); }

  const sheet = getSheet_('contractor_reports');
  const lock = LockService.getScriptLock();
  let report;
  lock.waitLock(10000);
  try {
    const existing = readAll_('contractor_reports').find(function(item) {
      return String(item.companyCode || '').toUpperCase() === companyCode &&
        String(item.period || '') === normalized.period;
    });
    if (existing) {
      const sameSubmission = Object.keys(normalized).every(function(key) {
        return String(existing[key] == null ? '' : existing[key]) ===
          String(normalized[key] == null ? '' : normalized[key]);
      });
      // A retry after a lost HTTP response must acknowledge the exact report
      // already committed for this company/period, not strand the queue as 409.
      if (sameSubmission) return success_(existing);
      return error_(409, 'Laporan perusahaan untuk periode ini sudah ada dengan isi berbeda. Gunakan proses perbaikan jika statusnya dikembalikan.');
    }
    const now = new Date().toISOString();
    report = Object.assign({}, normalized, {
      id: Utilities.getUuid(),
      code: 'CPR-' + companyCode + '-' + normalized.period,
      companyCode: companyCode,
      parentCompanyCode: company.role === 'Subkon' ? String(company.parentCompanyCode || '').trim().toUpperCase() : '',
      status: 'SUBMITTED',
      submittedBy: String(user.email || ''),
      submittedAt: now,
      reviewNotes: '',
      reviewedBy: '',
      reviewedAt: '',
      createdAt: now,
      updatedAt: now
    });
    sheet.appendRow(buildEntityRow_('contractor_reports', report, ENTITY_SCHEMAS.contractor_reports));
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  logAudit_(user, 'SUBMIT', 'contractor_reports', report.id, { code: report.code, period: report.period, companyCode: companyCode });
  return success_(report);
}

function isSameContractorComplianceReportPayload_(existing, normalized) {
  return Object.keys(normalized || {}).every(function(key) {
    return String(existing && existing[key] == null ? '' : existing[key]) ===
      String(normalized[key] == null ? '' : normalized[key]);
  });
}

function updateContractorComplianceReport_(id, payload, user) {
  const sheet = getSheet_('contractor_reports');
  const lock = LockService.getScriptLock();
  let updated = null;
  let auditAction = '';
  lock.waitLock(10000);
  try {
    const rowNumber = findRecordRow_(sheet, id);
    if (!rowNumber) return error_(404, 'Laporan Contractor Passport tidak ditemukan.');
    const existing = parseRow_(sheet, rowNumber);
    const input = isObject_(payload) ? payload : {};
    if (!isRecordVisibleToUser_(existing, user)) return error_(403, 'Laporan ini berada di luar cakupan perusahaan akun Anda.');

    if (canReviewContractorComplianceReport_(user)) {
      const action = String(input.action || '').trim().toUpperCase();
      const reviewNotes = String(input.reviewNotes || '').trim();
      if (reviewNotes.length > 1000) return error_(400, 'Catatan review maksimal 1.000 karakter.');
      if (['VERIFY', 'RETURN'].indexOf(action) === -1) return error_(400, 'Aksi review harus VERIFY atau RETURN.');
      if (action === 'RETURN' && !reviewNotes) return error_(400, 'Alasan pengembalian wajib diisi.');
      const expectedStatus = action === 'VERIFY' ? 'VERIFIED' : 'RETURNED';
      if (String(existing.status || '') === expectedStatus &&
          String(existing.reviewedBy || '').toLowerCase() === String(user.email || '').toLowerCase() &&
          String(existing.reviewNotes || '') === reviewNotes) {
        // A lost review response is acknowledged without repeating the state change or audit event.
        return success_(existing);
      }
      if (String(existing.status || '') !== 'SUBMITTED') return error_(409, 'Hanya laporan berstatus SUBMITTED yang dapat direview.');
      updated = Object.assign({}, existing, {
        status: expectedStatus,
        reviewNotes: reviewNotes,
        reviewedBy: String(user.email || ''),
        reviewedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      auditAction = action === 'VERIFY' ? 'VERIFY' : 'RETURN';
    } else if (
      canSubmitContractorComplianceReport_(user) &&
      String(existing.companyCode || '').trim().toUpperCase() === String(user.companyCode || '').trim().toUpperCase()
    ) {
      let normalized;
      try { normalized = normalizeContractorComplianceReport_(input); }
      catch (error) { return error_(error.status || 400, error.message || 'Data laporan tidak valid.'); }
      if (normalized.period !== String(existing.period || '')) return error_(400, 'Periode laporan tidak dapat diubah saat perbaikan.');
      if (['SUBMITTED', 'VERIFIED'].indexOf(String(existing.status || '')) >= 0 &&
          String(existing.submittedBy || '').toLowerCase() === String(user.email || '').toLowerCase() &&
          isSameContractorComplianceReportPayload_(existing, normalized)) {
        // Resubmission may have been committed even if the original response was lost.
        return success_(existing);
      }
      if (String(existing.status || '') !== 'RETURNED') {
        return error_(409, 'Hanya laporan berstatus RETURNED yang dapat diperbaiki. Periksa apakah pengiriman sebelumnya sudah tersimpan.');
      }
      updated = Object.assign({}, existing, normalized, {
        status: 'SUBMITTED',
        submittedBy: String(user.email || ''),
        submittedAt: new Date().toISOString(),
        reviewNotes: '',
        reviewedBy: '',
        reviewedAt: '',
        updatedAt: new Date().toISOString()
      });
      auditAction = 'RESUBMIT';
    } else {
      return error_(403, 'Akun ini tidak memiliki hak untuk memperbarui laporan tersebut.');
    }

    sheet.getRange(rowNumber, 1, 1, ENTITY_SCHEMAS.contractor_reports.length)
      .setValues([buildEntityRow_('contractor_reports', updated, ENTITY_SCHEMAS.contractor_reports)]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  logAudit_(user, auditAction, 'contractor_reports', id, { code: updated.code, status: updated.status });
  return success_(updated);
}


function normalizeContractorFleetInput_(payload, existing) {
  const input = isObject_(payload) ? payload : {};
  const current = existing || {};
  const unitNumber = String(input.unitNumber !== undefined ? input.unitNumber : current.unitNumber || '').trim().toUpperCase();
  const unitType = String(input.unitType !== undefined ? input.unitType : current.unitType || '').trim();
  const brand = String(input.brand !== undefined ? input.brand : current.brand || '').trim();
  const model = String(input.model !== undefined ? input.model : current.model || '').trim();
  const ownershipType = String(input.ownershipType !== undefined ? input.ownershipType : current.ownershipType || 'OWNED').trim().toUpperCase();
  const p2hStatus = String(input.p2hStatus !== undefined ? input.p2hStatus : current.p2hStatus || 'NOT_CHECKED').trim().toUpperCase();
  const siaExpiry = String(input.siaExpiry !== undefined ? input.siaExpiry : current.siaExpiry || '').trim();
  const status = String(input.status !== undefined ? input.status : current.status || 'ACTIVE').trim().toUpperCase();
  const siaFileId = String(input.siaFileId !== undefined ? input.siaFileId : current.siaFileId || '').trim();
  const siaFileName = String(input.siaFileName !== undefined ? input.siaFileName : current.siaFileName || '').trim();
  const siaMimeType = String(input.siaMimeType !== undefined ? input.siaMimeType : current.siaMimeType || '').trim().toLowerCase();
  if (siaFileId && !/^[-_a-zA-Z0-9]{10,}$/.test(siaFileId)) throw httpError_(400, 'Referensi dokumen SIA tidak valid.');
  if (siaFileId && ['application/pdf', 'image/jpeg', 'image/png'].indexOf(siaMimeType) < 0) throw httpError_(400, 'Dokumen SIA harus PDF, JPG, atau PNG.');

  if (unitNumber.length < 2 || unitNumber.length > 50) throw httpError_(400, 'Nomor lambung/unit wajib 2–50 karakter.');
  if (unitType.length < 2 || unitType.length > 80) throw httpError_(400, 'Jenis unit wajib 2–80 karakter.');
  if (brand.length > 80 || model.length > 80) throw httpError_(400, 'Merek dan model maksimal 80 karakter.');
  if (['OWNED', 'RENTAL', 'LEASED'].indexOf(ownershipType) === -1) throw httpError_(400, 'Status kepemilikan unit tidak valid.');
  if (['READY', 'NOT_READY', 'NOT_CHECKED'].indexOf(p2hStatus) === -1) throw httpError_(400, 'Status P2H tidak valid.');
  if (siaExpiry && !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(siaExpiry)) throw httpError_(400, 'Tanggal SIA harus menggunakan format YYYY-MM-DD.');
  if (siaExpiry) {
    const expiryDate = new Date(siaExpiry + 'T00:00:00Z');
    if (Number.isNaN(expiryDate.getTime()) || expiryDate.toISOString().slice(0, 10) !== siaExpiry) {
      throw httpError_(400, 'Tanggal SIA bukan tanggal kalender yang valid.');
    }
  }
  if (['ACTIVE', 'INACTIVE'].indexOf(status) === -1) throw httpError_(400, 'Status unit tidak valid.');

  return {
    unitNumber: unitNumber,
    unitType: unitType,
    brand: brand,
    model: model,
    ownershipType: ownershipType,
    p2hStatus: p2hStatus,
    siaExpiry: siaExpiry,
    siaFileId: siaFileId,
    siaFileName: siaFileName,
    siaMimeType: siaMimeType,
    status: status
  };
}

function createContractorFleetUnit_(payload, user) {
  if (!canSubmitContractorComplianceReport_(user)) return error_(403, 'Hanya Admin Perusahaan atau PIC kontraktor/subkon yang dapat mendaftarkan unit.');
  const companyCode = String(user.companyCode || '').trim().toUpperCase();
  if (!companyCode || companyCode === 'CGG') return error_(403, 'Register fleet ini hanya untuk perusahaan Contractor dan Subkon.');
  const company = findCompanyRegistry_(companyCode);
  if (!company || company.status !== 'ACTIVE') return error_(403, 'Perusahaan tidak aktif atau tidak terdaftar pada master HDOS.');
  let normalized;
  try { normalized = normalizeContractorFleetInput_(payload); }
  catch (error) { return error_(error.status || 400, error.message || 'Data unit tidak valid.'); }

  const sheet = getSheet_('contractor_fleet');
  const lock = LockService.getScriptLock();
  let unit;
  lock.waitLock(10000);
  try {
    const duplicate = readAll_('contractor_fleet').some(function(item) {
      return String(item.companyCode || '').trim().toUpperCase() === companyCode &&
        String(item.unitNumber || '').trim().toUpperCase() === normalized.unitNumber;
    });
    if (duplicate) return error_(409, 'Nomor lambung/unit sudah terdaftar pada perusahaan ini.');
    const now = new Date().toISOString();
    unit = Object.assign({}, normalized, {
      id: Utilities.getUuid(),
      code: 'FLT-' + companyCode + '-' + normalized.unitNumber.replace(/[^A-Z0-9-]/g, '-'),
      companyCode: companyCode,
      parentCompanyCode: company.role === 'Subkon' ? String(company.parentCompanyCode || '').trim().toUpperCase() : '',
      p2hLastCheckedAt: normalized.p2hStatus === 'NOT_CHECKED' ? '' : now,
      p2hCheckedBy: normalized.p2hStatus === 'NOT_CHECKED' ? '' : String(user.email || ''),
      createdAt: now,
      updatedAt: now
    });
    sheet.appendRow(buildEntityRow_('contractor_fleet', unit, ENTITY_SCHEMAS.contractor_fleet));
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  logAudit_(user, 'CREATE', 'contractor_fleet', unit.id, { code: unit.code, unitNumber: unit.unitNumber, companyCode: companyCode });
  return success_(unit);
}

function updateContractorFleetUnit_(id, payload, user) {
  const sheet = getSheet_('contractor_fleet');
  const lock = LockService.getScriptLock();
  let updated = null;
  lock.waitLock(10000);
  try {
    const rowNumber = findRecordRow_(sheet, id);
    if (!rowNumber) return error_(404, 'Unit fleet tidak ditemukan.');
    const existing = parseRow_(sheet, rowNumber);
    if (!isRecordVisibleToUser_(existing, user)) return error_(403, 'Unit berada di luar cakupan perusahaan akun Anda.');
    const ownCompany = String(user.companyCode || '').trim().toUpperCase();
    if (!isAdminCGG_(user) && (!canSubmitContractorComplianceReport_(user) || ownCompany !== String(existing.companyCode || '').trim().toUpperCase())) {
      return error_(403, 'Akun ini tidak memiliki hak untuk mengubah register unit.');
    }
    let normalized;
    try { normalized = normalizeContractorFleetInput_(payload, existing); }
    catch (error) { return error_(error.status || 400, error.message || 'Data unit tidak valid.'); }
    const duplicate = readAll_('contractor_fleet').some(function(item) {
      return item.id !== id &&
        String(item.companyCode || '').trim().toUpperCase() === String(existing.companyCode || '').trim().toUpperCase() &&
        String(item.unitNumber || '').trim().toUpperCase() === normalized.unitNumber;
    });
    if (duplicate) return error_(409, 'Nomor lambung/unit sudah digunakan unit lain pada perusahaan ini.');
    const now = new Date().toISOString();
    const p2hChanged = normalized.p2hStatus !== String(existing.p2hStatus || 'NOT_CHECKED');
    updated = Object.assign({}, existing, normalized, {
      code: 'FLT-' + String(existing.companyCode || '').trim().toUpperCase() + '-' + normalized.unitNumber.replace(/[^A-Z0-9-]/g, '-'),
      updatedAt: now,
      ...(p2hChanged ? {
        p2hLastCheckedAt: normalized.p2hStatus === 'NOT_CHECKED' ? '' : now,
        p2hCheckedBy: normalized.p2hStatus === 'NOT_CHECKED' ? '' : String(user.email || '')
      } : {})
    });
    sheet.getRange(rowNumber, 1, 1, ENTITY_SCHEMAS.contractor_fleet.length)
      .setValues([buildEntityRow_('contractor_fleet', updated, ENTITY_SCHEMAS.contractor_fleet)]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  logAudit_(user, 'UPDATE', 'contractor_fleet', id, { code: updated.code, p2hStatus: updated.p2hStatus, status: updated.status });
  return success_(updated);
}


function contractorFleetUnitForOwner_(fleetId, user) {
  const unit = readOne_('contractor_fleet', fleetId);
  if (!unit) throw httpError_(404, 'Unit fleet tidak ditemukan.');
  const companyCode = String(user.companyCode || '').trim().toUpperCase();
  if (!isRecordVisibleToUser_(unit, user) || companyCode !== String(unit.companyCode || '').trim().toUpperCase()) throw httpError_(403, 'Dokumen hanya dapat dikelola oleh perusahaan pemilik unit.');
  return unit;
}

function isContractorSiaDriveFile_(file, companyCode) {
  try {
    const normalizedCompanyCode = String(companyCode || '').trim().toUpperCase();
    if (!file || !normalizedCompanyCode) return false;
    const folderKey = 'HDOS_SIA_FOLDER_' + normalizedCompanyCode.replace(/[^A-Z0-9_-]/g, '_');
    const expectedFolderId = String(PropertiesService.getScriptProperties().getProperty(folderKey) || '').trim();
    if (!expectedFolderId) return false;
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (String(parents.next().getId()) === expectedFolderId) return true;
    }
    return false;
  } catch (error) {
    // Fail closed: Drive metadata must prove tenant-folder ownership.
    return false;
  }
}

function uploadContractorSia_(fleetId, payload, user) {
  if (!canSubmitContractorComplianceReport_(user)) return error_(403, 'Hanya Admin Perusahaan atau PIC perusahaan pemilik unit yang dapat mengunggah SIA.');
  let unit;
  try { unit = contractorFleetUnitForOwner_(fleetId, user); } catch (error) { return error_(error.status || 400, error.message); }
  const input = isObject_(payload) ? payload : {};
  const mimeType = String(input.mimeType || '').toLowerCase();
  if (['application/pdf', 'image/jpeg', 'image/png'].indexOf(mimeType) < 0) return error_(400, 'Dokumen SIA harus PDF, JPG, atau PNG.');
  const base64 = String(input.fileBase64 || '');
  if (!base64 || base64.length > 14000000) return error_(400, 'Dokumen SIA wajib diisi dan maksimal 10 MB.');
  let bytes;
  try { bytes = Utilities.base64Decode(base64); } catch (error) { return error_(400, 'Isi berkas SIA tidak valid.'); }
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) return error_(400, 'Ukuran dokumen SIA maksimal 10 MB.');
  const sig = bytes.slice(0, 8).map(function(value) { return (Number(value) + 256) % 256; });
  const valid = mimeType === 'application/pdf' ? sig[0] === 0x25 && sig[1] === 0x50 && sig[2] === 0x44 && sig[3] === 0x46
    : mimeType === 'image/jpeg' ? sig[0] === 0xFF && sig[1] === 0xD8 && sig[2] === 0xFF
    : sig[0] === 0x89 && sig[1] === 0x50 && sig[2] === 0x4E && sig[3] === 0x47;
  if (!valid) return error_(400, 'Isi dokumen tidak sesuai dengan tipe berkas.');
  const companyCode = String(unit.companyCode || '').trim().toUpperCase();
  const safeName = String(input.fileName || 'SIA').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  const uploadKey = String(input.uploadKey || '').trim();
  if (uploadKey && !/^[a-zA-Z0-9_-]{8,160}$/.test(uploadKey)) return error_(400, 'Kunci unggah dokumen SIA tidak valid.');
  // Serialize idempotency lookup, Drive creation, and Spreadsheet commit. If
  // lookup/create happens outside this lock, two simultaneous retries can both
  // create a Drive file before either request records the result.
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  let updated;
  let oldFileId = '';
  let targetRow = 0;
  let previousRowValues = null;
  let file = null;
  let createdFile = false;
  let committed = false;
  let alreadyApplied = false;
  try {
    const props = PropertiesService.getScriptProperties();
    const folderKey = 'HDOS_SIA_FOLDER_' + companyCode.replace(/[^A-Z0-9_-]/g, '_');
    let folderId = props.getProperty(folderKey);
    const expectedFolderName = 'CGG HDOS SIA - ' + companyCode;
    const folder = folderId ? DriveApp.getFolderById(folderId) : DriveApp.createFolder(expectedFolderName);
    if (!folderId) props.setProperty(folderKey, folder.getId());
    const folderMarker = 'HDOS_SIA_TENANT:' + companyCode;
    if (String(folder.getName() || '') !== expectedFolderName) {
      return error_(403, 'Folder dokumen SIA tidak sesuai dengan perusahaan akun aktif.');
    }
    const currentFolderMarker = String(folder.getDescription() || '');
    if (currentFolderMarker && currentFolderMarker !== folderMarker) {
      return error_(403, 'Folder dokumen SIA telah ditandai untuk perusahaan lain.');
    }
    if (!currentFolderMarker) folder.setDescription(folderMarker);

    const contentDigest = Utilities.base64EncodeWebSafe(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)
    );
    const uploadMarkerPrefix = uploadKey ? 'HDOS_SIA_UPLOAD_KEY:' + uploadKey + ':FLEET:' + fleetId : '';
    const uploadMarker = uploadMarkerPrefix
      ? uploadMarkerPrefix + ':OWNER:' + companyCode + ':SHA256:' + contentDigest
      : '';
    if (uploadMarkerPrefix) {
      const existingFiles = folder.getFiles();
      while (existingFiles.hasNext()) {
        const candidate = existingFiles.next();
        const description = String(candidate.getDescription() || '');
        if (description !== uploadMarkerPrefix && description.indexOf(uploadMarkerPrefix + ':') !== 0) continue;
        if (candidate.getMimeType() !== mimeType) {
          return error_(409, 'Kunci unggah SIA sudah digunakan untuk tipe dokumen berbeda.');
        }
        const existingDigest = Utilities.base64EncodeWebSafe(
          Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, candidate.getBlob().getBytes())
        );
        if (existingDigest !== contentDigest) {
          return error_(409, 'Kunci unggah SIA sudah digunakan untuk isi dokumen berbeda.');
        }
        if (description !== uploadMarker && description !== uploadMarkerPrefix) {
          return error_(409, 'Kunci unggah SIA terikat pada pemilik atau isi dokumen berbeda.');
        }
        file = candidate;
        if (description !== uploadMarker) file.setDescription(uploadMarker);
        break;
      }
    }
    if (!file) {
      file = folder.createFile(Utilities.newBlob(bytes, mimeType, safeName));
      createdFile = true;
      if (uploadMarker) file.setDescription(uploadMarker);
    }

    const sheet = getSheet_('contractor_fleet');
    targetRow = findRecordRow_(sheet, fleetId);
    if (!targetRow) {
      if (createdFile) file.setTrashed(true);
      return error_(404, 'Unit fleet tidak ditemukan.');
    }
    const latest = parseRow_(sheet, targetRow);
    if (String(latest.companyCode || '').trim().toUpperCase() !== companyCode) {
      if (createdFile) file.setTrashed(true);
      return error_(403, 'Kepemilikan unit berubah. Unggah dokumen dibatalkan.');
    }

    // A retry after a successful but unacknowledged response is a no-op:
    // preserve the original updatedAt and do not rewrite the register row.
    if (!createdFile && latest.siaFileId === file.getId()) {
      updated = latest;
      committed = true;
      alreadyApplied = true;
    } else {
      previousRowValues = sheet.getRange(targetRow, 1, 1, ENTITY_SCHEMAS.contractor_fleet.length).getValues()[0];
      oldFileId = String(latest.siaFileId || '');
      updated = Object.assign({}, latest, { siaFileId: file.getId(), siaFileName: safeName, siaMimeType: mimeType, updatedAt: new Date().toISOString() });
      sheet.getRange(targetRow, 1, 1, ENTITY_SCHEMAS.contractor_fleet.length)
        .setValues([buildEntityRow_('contractor_fleet', updated, ENTITY_SCHEMAS.contractor_fleet)]);
      SpreadsheetApp.flush();
      committed = true;
    }
  } catch (writeError) {
    let rollbackError = null;
    if (previousRowValues && targetRow > 0) {
      try {
        const sheet = getSheet_('contractor_fleet');
        sheet.getRange(targetRow, 1, 1, ENTITY_SCHEMAS.contractor_fleet.length).setValues([previousRowValues]);
        SpreadsheetApp.flush();
      } catch (error) {
        rollbackError = error;
      }
    }
    if (createdFile && file) {
      try { file.setTrashed(true); } catch (cleanupError) {
        console.error('[HDOS SIA] Gagal membersihkan file baru setelah penulisan gagal.', cleanupError);
      }
    }
    if (rollbackError) {
      throw new Error('Penyimpanan SIA gagal dan pemulihan data fleet juga gagal. Perlu pemeriksaan administrator.', { cause: rollbackError });
    }
    throw writeError;
  } finally {
    lock.releaseLock();
  }

  // Replace the previous Drive file only after the new file reference is
  // committed to the fleet register. A cleanup failure must not undo success.
  if (committed && !alreadyApplied && oldFileId && file && oldFileId !== file.getId()) {
    try {
      const oldFile = DriveApp.getFileById(oldFileId);
      if (isContractorSiaDriveFile_(oldFile, companyCode)) {
        oldFile.setTrashed(true);
      } else {
        logAudit_(user, 'CONTRACTOR_SIA_OLD_FILE_CLEANUP_SKIPPED', 'contractor_fleet', fleetId, { reason: 'File lama tidak terbukti berada di folder SIA perusahaan.' });
      }
    } catch (cleanupError) {
      try {
        logAudit_(user, 'CONTRACTOR_SIA_OLD_FILE_CLEANUP_FAILED', 'contractor_fleet', fleetId, { oldFileId: oldFileId });
      } catch (auditError) {
        console.error('[HDOS SIA] Audit cleanup file lama gagal dicatat.', auditError);
      }
    }
  }
  try {
    if (!alreadyApplied) logAudit_(user, 'CONTRACTOR_SIA_UPLOADED', 'contractor_fleet', fleetId, { companyCode: companyCode, fileName: safeName, mimeType: mimeType, size: bytes.length });
  } catch (auditError) {
    // Do not report a committed upload as failed: clients may retry and create
    // duplicate Drive files if an audit-only write failure becomes an API error.
    console.error('[HDOS SIA] Upload tersimpan tetapi audit log gagal dicatat.', auditError);
  }
  return success_({ id: updated.id, siaFileName: updated.siaFileName, siaMimeType: updated.siaMimeType, updatedAt: updated.updatedAt });
}

function previewContractorSia_(fleetId, user) {
  const unit = readOne_('contractor_fleet', fleetId);
  if (!unit) return error_(404, 'Unit fleet tidak ditemukan.');
  if (!canViewContractorComplianceReports_(user) || !isRecordVisibleToUser_(unit, user)) return error_(403, 'Anda tidak memiliki akses ke dokumen SIA unit ini.');
  if (!unit.siaFileId) return error_(404, 'Dokumen SIA belum dilampirkan.');
  const file = DriveApp.getFileById(String(unit.siaFileId));
  if (!isContractorSiaDriveFile_(file, unit.companyCode)) return error_(403, 'Dokumen SIA tidak berada di folder penyimpanan perusahaan pemilik unit.');
  const blob = file.getBlob();
  logAudit_(user, 'CONTRACTOR_SIA_PREVIEWED', 'contractor_fleet', fleetId, { fileName: unit.siaFileName || file.getName() });
  return success_({ fileName: unit.siaFileName || file.getName(), mimeType: unit.siaMimeType || blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()) });
}

function isSameContractorP2HRequest_(existing, requested) {
  const oldRecord = existing || {};
  const next = requested || {};
  const oldHourMeter = oldRecord.hourMeter === undefined || oldRecord.hourMeter === null ? '' : String(oldRecord.hourMeter);
  const nextHourMeter = next.hourMeter === undefined || next.hourMeter === null ? '' : String(next.hourMeter);
  return String(oldRecord.fleetId || '') === String(next.fleetId || '') &&
    String(oldRecord.companyCode || '').trim().toUpperCase() === String(next.companyCode || '').trim().toUpperCase() &&
    String(oldRecord.inspectionDate || '') === String(next.inspectionDate || '') &&
    String(oldRecord.status || '').trim().toUpperCase() === String(next.status || '').trim().toUpperCase() &&
    oldHourMeter === nextHourMeter &&
    String(oldRecord.operatorName || '') === String(next.operatorName || '') &&
    String(oldRecord.findings || '') === String(next.findings || '') &&
    String(oldRecord.correctiveAction || '') === String(next.correctiveAction || '') &&
    String(oldRecord.photoFileId || '') === String(next.photoFileId || '') &&
    String(oldRecord.photoFileName || '') === String(next.photoFileName || '') &&
    String(oldRecord.photoMimeType || '').trim().toLowerCase() === String(next.photoMimeType || '').trim().toLowerCase();
}

function getContractorSiaEligibility_(unit, inspectionDate) {
  const current = unit || {};
  const date = String(inspectionDate || '').trim();
  const expiry = String(current.siaExpiry || '').trim();
  if (String(current.status || '').trim().toUpperCase() !== 'ACTIVE') {
    return { eligible: false, reason: 'Unit tidak aktif pada register fleet.' };
  }
  if (!String(current.siaFileId || '').trim()) {
    return { eligible: false, reason: 'Dokumen SIA unit belum dilampirkan.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
    return { eligible: false, reason: 'Masa berlaku SIA belum dicatat dengan benar.' };
  }
  const expiryDate = new Date(expiry + 'T00:00:00Z');
  if (Number.isNaN(expiryDate.getTime()) || expiryDate.toISOString().slice(0, 10) !== expiry) {
    return { eligible: false, reason: 'Tanggal masa berlaku SIA tidak valid.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { eligible: false, reason: 'Tanggal pemeriksaan P2H tidak valid.' };
  }
  const inspection = new Date(date + 'T00:00:00Z');
  if (Number.isNaN(inspection.getTime()) || inspection.toISOString().slice(0, 10) !== date) {
    return { eligible: false, reason: 'Tanggal pemeriksaan P2H tidak valid.' };
  }
  if (expiry < date) {
    return { eligible: false, reason: 'SIA telah kedaluwarsa pada tanggal pemeriksaan P2H.' };
  }
  return { eligible: true, reason: '' };
}

function createContractorP2HRecord_(fleetId, payload, user) {
  if (!canSubmitContractorComplianceReport_(user)) return error_(403, 'Hanya Admin Perusahaan atau PIC kontraktor/subkon yang dapat mencatat P2H.');
  const input = isObject_(payload) ? payload : {};
  const sheet = getSheet_('contractor_fleet');
  const historySheet = getSheet_('contractor_p2h_history');
  const lock = LockService.getScriptLock();
  let record = null;
  lock.waitLock(10000);
  try {
    const rowNumber = findRecordRow_(sheet, fleetId);
    if (!rowNumber) return error_(404, 'Unit fleet tidak ditemukan.');
    const unit = parseRow_(sheet, rowNumber);
    const companyCode = String(user.companyCode || '').trim().toUpperCase();
    if (!isRecordVisibleToUser_(unit, user) || (!isAdminCGG_(user) && companyCode !== String(unit.companyCode || '').trim().toUpperCase())) {
      return error_(403, 'Pencatatan P2H hanya dapat dilakukan oleh perusahaan pemilik unit.');
    }
    const requestId = String(input.requestId || '').trim();
    if (!/^[A-Za-z0-9_-]{16,80}$/.test(requestId)) return error_(400, 'ID permintaan P2H tidak valid. Silakan muat ulang formulir.');
    const inspectionDate = String(input.inspectionDate || '').trim();
    const status = String(input.status || '').trim().toUpperCase();
    const operatorName = String(input.operatorName || '').trim();
    const findings = String(input.findings || '').trim();
    const correctiveAction = String(input.correctiveAction || '').trim();
    const hourMeter = input.hourMeter === '' || input.hourMeter === null || input.hourMeter === undefined ? '' : Number(input.hourMeter);
    const parsedInspectionDate = new Date(inspectionDate + 'T00:00:00Z');
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(inspectionDate) || Number.isNaN(parsedInspectionDate.getTime()) || parsedInspectionDate.toISOString().slice(0,10) !== inspectionDate) return error_(400, 'Tanggal pemeriksaan P2H wajib valid dengan format YYYY-MM-DD.');
    if (['READY', 'NOT_READY'].indexOf(status) === -1) return error_(400, 'Status hasil P2H wajib dipilih.');
    if (status === 'READY') {
      const siaEligibility = getContractorSiaEligibility_(unit, inspectionDate);
      if (!siaEligibility.eligible) return error_(409, 'Unit belum memenuhi persyaratan laik operasi: ' + siaEligibility.reason + ' Catat hasil P2H Tidak laik operasi atau lengkapi data SIA terlebih dahulu.');
    }
    if (!operatorName || operatorName.length > 120) return error_(400, 'Nama operator wajib diisi maksimal 120 karakter.');
    if (findings.length > 2000 || correctiveAction.length > 2000) return error_(400, 'Temuan dan tindakan koreksi maksimal 2.000 karakter.');
    const photoFileId = String(input.photoFileId || '').trim();
    const photoMimeType = String(input.photoMimeType || '').toLowerCase();
    if (photoFileId && ['image/jpeg', 'image/png', 'image/webp'].indexOf(photoMimeType) < 0) return error_(400, 'Tipe bukti foto P2H tidak valid.');
    if (photoFileId && !/^[-_a-zA-Z0-9]{10,}$/.test(photoFileId)) return error_(400, 'Referensi bukti foto P2H tidak valid.');
    if (photoFileId) {
      try {
        const photoFolderId = PropertiesService.getScriptProperties().getProperty('HDOS_PHOTO_FOLDER_' + String(unit.companyCode || '').replace(/[^A-Z0-9_-]/g, '_'));
        const photoFile = DriveApp.getFileById(photoFileId);
        const parents = photoFile.getParents();
        let belongsToCompanyFolder = false;
        while (parents.hasNext()) if (parents.next().getId() === photoFolderId) belongsToCompanyFolder = true;
        if (!photoFolderId || !belongsToCompanyFolder) return error_(403, 'Bukti foto harus berasal dari folder foto perusahaan pemilik unit.');
      } catch (photoError) { return error_(400, 'Bukti foto P2H tidak dapat diverifikasi.'); }
    }
    if (hourMeter !== '' && (!Number.isFinite(hourMeter) || hourMeter < 0 || hourMeter > 100000000)) return error_(400, 'Hour meter harus berupa angka positif yang valid.');
    if (status === 'NOT_READY' && !correctiveAction) return error_(400, 'Tindakan pengendalian wajib dicatat untuk unit yang tidak laik operasi.');
    const normalizedPhotoFileName = String(input.photoFileName || '').slice(0, 180);
    const existingRequestRow = findRecordRow_(historySheet, requestId);
    if (existingRequestRow) {
      const existingRequest = parseRow_(historySheet, existingRequestRow);
      const sameRequest = isSameContractorP2HRequest_(existingRequest, {
        fleetId: fleetId, companyCode: unit.companyCode, inspectionDate: inspectionDate,
        status: status, hourMeter: hourMeter, operatorName: operatorName,
        findings: findings, correctiveAction: correctiveAction,
        photoFileId: photoFileId, photoFileName: normalizedPhotoFileName, photoMimeType: photoMimeType
      });
      if (!sameRequest) return error_(409, 'ID permintaan P2H sudah digunakan untuk data pemeriksaan yang berbeda. Pertahankan data pengiriman awal atau buat permintaan baru.');
      return success_(existingRequest);
    }
    const now = new Date().toISOString();
    record = {
      id: requestId, code: 'P2H-' + String(unit.unitNumber || '').replace(/[^A-Z0-9-]/gi, '-') + '-' + Utilities.getUuid().slice(0,8).toUpperCase(),
      fleetId: fleetId, companyCode: unit.companyCode, parentCompanyCode: unit.parentCompanyCode || '',
      unitNumber: unit.unitNumber, inspectionDate: inspectionDate, status: status,
      hourMeter: hourMeter, operatorName: operatorName, findings: findings,
      correctiveAction: correctiveAction, checkedBy: String(user.email || ''), photoFileId: photoFileId,
      photoFileName: normalizedPhotoFileName, photoMimeType: photoMimeType, createdAt: now
    };
    // Treat the append-only history row and fleet's latest P2H status as one
    // logical write. Preserve the previous fleet row and remove a partially
    // written history row if either spreadsheet operation fails.
    const historyRowNumber = historySheet.getLastRow() + 1;
    const originalFleetValues = sheet.getRange(rowNumber, 1, 1, ENTITY_SCHEMAS.contractor_fleet.length).getValues()[0];
    try {
      historySheet.getRange(historyRowNumber, 1, 1, ENTITY_SCHEMAS.contractor_p2h_history.length)
        .setValues([buildEntityRow_('contractor_p2h_history', record, ENTITY_SCHEMAS.contractor_p2h_history)]);
      const updated = Object.assign({}, unit, { p2hStatus: status, p2hLastCheckedAt: now, p2hCheckedBy: String(user.email || ''), updatedAt: now });
      sheet.getRange(rowNumber, 1, 1, ENTITY_SCHEMAS.contractor_fleet.length)
        .setValues([buildEntityRow_('contractor_fleet', updated, ENTITY_SCHEMAS.contractor_fleet)]);
      SpreadsheetApp.flush();
    } catch (writeError) {
      try {
        if (historySheet.getLastRow() >= historyRowNumber) historySheet.deleteRow(historyRowNumber);
        sheet.getRange(rowNumber, 1, 1, originalFleetValues.length).setValues([originalFleetValues]);
        SpreadsheetApp.flush();
      } catch (rollbackError) {
        throw httpError_(500, 'Pencatatan P2H mengalami kegagalan dan pemulihan otomatis tidak tuntas. Periksa riwayat P2H dan status unit sebelum mencoba kembali.');
      }
      throw httpError_(500, 'Pencatatan P2H gagal disimpan. Data awal telah dipulihkan; silakan coba kembali.');
    }
  } finally {
    lock.releaseLock();
  }
  try {
    logAudit_(user, 'CREATE', 'contractor_p2h_history', record.id, { fleetId: fleetId, unitNumber: record.unitNumber, status: record.status });
  } catch (auditError) {
    // The P2H history and fleet status have already been committed together.
    // Keep the successful response stable so a client retry cannot duplicate P2H.
    console.error('[HDOS P2H] Data P2H tersimpan tetapi audit log gagal dicatat.', auditError);
  }
  return success_(record);
}

function revokeCompanySessions_(companyCode) {
  const targetCode = String(companyCode || '').trim().toUpperCase();
  if (!targetCode) return 0;
  const properties = PropertiesService.getScriptProperties();
  const allProperties = properties.getProperties();
  const cache = CacheService.getScriptCache();
  let revokedCount = 0;
  Object.keys(allProperties).forEach(function(key) {
    if (key.indexOf('session:') !== 0) return;
    let session = null;
    try { session = JSON.parse(allProperties[key]); } catch (err) { session = null; }
    if (!session) return;
    const ownCode = String(session.companyCode || '').trim().toUpperCase();
    const parentCode = String(session.parentCompanyCode || '').trim().toUpperCase();
    if (ownCode === targetCode || parentCode === targetCode) {
      properties.deleteProperty(key);
      cache.remove(key);
      revokedCount += 1;
    }
  });
  return revokedCount;
}

function upsertCompanyRegistryCore_(payload, actor, auditOut) {
  const input = isObject_(payload) ? payload : {};
  const code = String(input.code || '').trim().toUpperCase();
  const name = String(input.name || '').trim();
  const role = String(input.role || '').trim();
  const parentCode = String(input.parentCompanyCode || '').trim().toUpperCase();
  const domains = String(input.emailDomains || '').trim().toLowerCase();
  const autoProvision = input.autoProvision === true || String(input.autoProvision || '').toUpperCase() === 'TRUE';
  const status = String(input.status || 'ACTIVE').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._-]{1,29}$/.test(code)) return error_(400, 'Kode perusahaan harus 2–30 karakter: huruf, angka, titik, garis bawah, atau tanda hubung.');
  if (code === 'CGG') return error_(400, 'Kode CGG dicadangkan untuk perusahaan pemilik aplikasi dan tidak boleh digunakan sebagai kode kontraktor/Subkon.');
  if (name.length < 2) return error_(400, 'Nama perusahaan minimal 2 karakter.');
  if (['Contractor', 'Subkon'].indexOf(role) === -1) return error_(400, 'Kategori perusahaan harus Contractor atau Subkon.');
  if (['ACTIVE', 'INACTIVE'].indexOf(status) === -1) return error_(400, 'Status perusahaan tidak valid.');
  if (role === 'Contractor' && parentCode) return error_(400, 'Contractor tidak boleh memiliki perusahaan induk.');
  if (role === 'Subkon') {
    if (!parentCode || parentCode === code) return error_(400, 'Subkon wajib memilih Contractor induk yang berbeda.');
    const parent = findCompanyRegistry_(parentCode);
    if (!parent || parent.status !== 'ACTIVE' || parent.role !== 'Contractor') return error_(400, 'Contractor induk tidak terdaftar atau tidak aktif.');
  }
  if (autoProvision && !domains) return error_(400, 'Domain email resmi wajib diisi sebelum aktivasi otomatis.');
  const domainList = domains.split(/[;,\s]+/).filter(Boolean);
  const publicDomains = ['gmail.com', 'yahoo.com', 'yahoo.co.id', 'outlook.com', 'hotmail.com', 'live.com', 'icloud.com'];
  if (autoProvision && domainList.some(function(domain) { return publicDomains.indexOf(domain) >= 0 || domain.indexOf('.') < 1; })) return error_(400, 'Domain email untuk aktivasi otomatis harus domain perusahaan yang terverifikasi, bukan email publik.');
  const sheet = getSheet_('companies');
  const rows = sheet.getDataRange().getValues();
  let rowNumber = -1;
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0] || '').trim().toUpperCase() === code) { rowNumber = i + 1; break; }
  const existingRow = rowNumber > 0 ? rows[rowNumber - 1] : [];
  const passportStatus = String(input.passportStatus || existingRow[7] || 'ACTIVE').trim().toUpperCase();
  if (['ACTIVE', 'WARNING', 'SUSPENDED'].indexOf(passportStatus) === -1) return error_(400, 'Status Safety Passport tidak valid.');
  const picName = Object.prototype.hasOwnProperty.call(input, 'picName') ? String(input.picName || '').trim() : String(existingRow[8] || '');
  const picContact = Object.prototype.hasOwnProperty.call(input, 'picContact') ? String(input.picContact || '').trim() : String(existingRow[9] || '');
  const safetyPassportExpiry = Object.prototype.hasOwnProperty.call(input, 'safetyPassportExpiry') ? String(input.safetyPassportExpiry || '').trim() : String(existingRow[10] || '');
  if (safetyPassportExpiry && !/^\d{4}-\d{2}-\d{2}$/.test(safetyPassportExpiry)) return error_(400, 'Tanggal masa berlaku Safety Passport harus YYYY-MM-DD.');
  const values = [code, name, role, role === 'Subkon' ? parentCode : '', domains, autoProvision ? 'TRUE' : 'FALSE', status, passportStatus, picName, picContact, safetyPassportExpiry];
  if (rowNumber > 0) sheet.getRange(rowNumber, 1, 1, values.length).setValues([values]);
  else sheet.appendRow(values);
  auditOut.push({
    action: rowNumber > 0 ? 'COMPANY_MASTER_UPDATED' : 'COMPANY_MASTER_CREATED',
    details: { companyName: name, role: role, parentCompanyCode: role === 'Subkon' ? parentCode : '', status: status }
  });
  return success_({ code: code, name: name, role: role, parentCompanyCode: role === 'Subkon' ? parentCode : '', emailDomains: domains, autoProvision: autoProvision, status: status });
}

function upsertCompanyRegistry_(payload, actor) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  const auditOut = [];
  let result;
  const input = isObject_(payload) ? payload : {};
  const code = String(input.code || '').trim().toUpperCase();
  try {
    result = upsertCompanyRegistryCore_(payload, actor, auditOut);
    SpreadsheetApp.flush();
    // Keep tenant changes and session revocation in the same critical section.
    // This prevents a concurrent reactivation from racing with stale-token revocation.
    if (result && result.success) revokeCompanySessions_(code);
  } finally {
    lock.releaseLock();
  }

  // logAudit_ takes the same script lock; append it after the company row is committed.
  if (result && result.success && auditOut.length) {
    const audit = auditOut[0];
    logAudit_(actor, audit.action, 'companies', code, audit.details);
  }
  return result;
}

function findCompanyRegistry_(companyCode) {
  const code = String(companyCode || '').trim().toUpperCase();
  if (!code) return null;
  const rows = getSheet_('companies').getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '').trim().toUpperCase() === code) {
      return { companyCode: code, companyName: String(rows[i][1] || '').trim(), role: String(rows[i][2] || '').trim(), parentCompanyCode: String(rows[i][3] || '').trim().toUpperCase(), emailDomains: String(rows[i][4] || ''), autoProvision: rows[i][5], status: String(rows[i][6] || '').toUpperCase() };
    }
  }
  return null;
}

function isUserCompanyActive_(user) {
  if (isAdminCGG_(user)) return true;
  const companyCode = String(user && user.companyCode || '').trim().toUpperCase();
  if (companyCode === 'CGG') return true;
  if (!companyCode) return false;

  const company = findCompanyRegistry_(companyCode);
  if (!company || company.status !== 'ACTIVE') return false;
  if (company.role === 'Contractor') return true;
  if (company.role !== 'Subkon') return false;

  const parentCode = String(company.parentCompanyCode || '').trim().toUpperCase();
  const userParentCode = String(user.parentCompanyCode || '').trim().toUpperCase();
  if (!parentCode || userParentCode !== parentCode) return false;
  const parent = findCompanyRegistry_(parentCode);
  return Boolean(parent && parent.status === 'ACTIVE' && parent.role === 'Contractor');
}

function isValidISODateString_(value) {
  const dateValue = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) return false;
  const parsed = new Date(dateValue + 'T00:00:00Z');
  return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateValue;
}

function incidentActorHasInvestigationConflict_(record, user) {
  const userId = String(user && user.id || '').trim();
  const userEmail = String(user && user.email || '').trim().toLowerCase();
  const investigatorIds = Array.isArray(record && record.investigatorUserIds) ? record.investigatorUserIds.map(function(value) { return String(value || '').trim(); }) : [];
  const investigatorEmails = Array.isArray(record && record.investigatorEmails) ? record.investigatorEmails.map(function(value) { return String(value || '').trim().toLowerCase(); }) : [];
  if (record && record.investigatorUserId) investigatorIds.push(String(record.investigatorUserId).trim());
  if (record && record.investigatorEmail) investigatorEmails.push(String(record.investigatorEmail).trim().toLowerCase());
  return Boolean((userId && investigatorIds.indexOf(userId) >= 0) || (userEmail && investigatorEmails.indexOf(userEmail) >= 0));
}

function enforcePicaApprovalStageRules_(existingRecord, requestedPayload, user) {
  const actorFields = [
    'foremanApprovedByUserId', 'foremanApprovedByEmail', 'foremanApprovedBy', 'foremanApprovedAt',
    'spvHseApprovedByUserId', 'spvHseApprovedByEmail', 'spvHseApprovedBy', 'spvHseApprovedAt'
  ];
  if (!Object.prototype.hasOwnProperty.call(requestedPayload, 'approvalStages')) {
    if (actorFields.some(function(field) {
      return Object.prototype.hasOwnProperty.call(requestedPayload, field) &&
        String(requestedPayload[field] || '') !== String(existingRecord && existingRecord[field] || '');
    })) return error_(403, 'Identitas pemberi persetujuan PICA hanya dapat ditetapkan server saat menyetujui tahapan.');
    return null;
  }
  const oldStages = existingRecord && existingRecord.approvalStages || {};
  const nextStages = requestedPayload.approvalStages;
  if (!isObject_(nextStages)) return error_(400, 'Data tahapan persetujuan PICA tidak valid.');
  const stageKeys = ['foreman', 'spvHse'];
  if (Object.keys(nextStages).some(function(stage) { return stageKeys.indexOf(stage) < 0; })) {
    return error_(400, 'Tahapan persetujuan PICA hanya mencakup Foreman Safety dan SPV HSE.');
  }
  const changedStages = stageKeys.filter(function(stage) {
    return nextStages[stage] !== undefined && nextStages[stage] !== (oldStages[stage] === true);
  });
  if (changedStages.length === 0) {
    if (actorFields.some(function(field) {
      return Object.prototype.hasOwnProperty.call(requestedPayload, field) &&
        String(requestedPayload[field] || '') !== String(existingRecord && existingRecord[field] || '');
    })) return error_(403, 'Identitas pemberi persetujuan PICA hanya dapat ditetapkan server saat menyetujui tahapan.');
    return null;
  }
  if (changedStages.length !== 1) return error_(403, 'Satu tahapan persetujuan PICA harus diproses dalam satu tindakan.');
  const stageKey = changedStages[0];
  if (nextStages[stageKey] !== true) return error_(403, 'Persetujuan PICA yang telah diberikan tidak dapat dibatalkan melalui pembaruan biasa.');

  const roles = user && user.roles || [];
  const requiredRole = stageKey === 'foreman' ? 'Foreman Safety' : 'SPV HSE';
  if (user.roleVerified !== true || roles.indexOf(requiredRole) < 0) {
    return error_(403, 'Tahapan ini hanya dapat disetujui oleh ' + requiredRole + ' yang telah diverifikasi.');
  }
  const actorId = String(user.id || '').trim();
  const actorEmail = String(user.email || '').trim().toLowerCase();
  if (!actorId || !actorEmail) return error_(403, 'Identitas akun pemberi persetujuan tidak lengkap.');
  if (String(existingRecord && existingRecord.status || '').trim().toUpperCase() !== 'WAITING_HSE') {
    return error_(409, 'Persetujuan PICA hanya dapat dilakukan setelah PIC mengajukan penyelesaian.');
  }
  const mergedStages = { foreman: oldStages.foreman === true, spvHse: oldStages.spvHse === true };
  if (!isPicaApprovalSequenceValid_(mergedStages, stageKey)) {
    return error_(409, 'Urutan persetujuan PICA harus Foreman Safety kemudian SPV HSE.');
  }
  const otherStageFields = stageKey === 'foreman' ? actorFields.slice(4) : actorFields.slice(0, 4);
  if (otherStageFields.some(function(field) {
    return Object.prototype.hasOwnProperty.call(requestedPayload, field) &&
      String(requestedPayload[field] || '') !== String(existingRecord && existingRecord[field] || '');
  })) return error_(403, 'Identitas persetujuan tahapan lain tidak boleh diubah oleh pemohon.');
  if (stageKey === 'spvHse') {
    const foremanId = String(existingRecord.foremanApprovedByUserId || '').trim();
    const foremanEmail = String(existingRecord.foremanApprovedByEmail || '').trim().toLowerCase();
    if (!foremanId || !foremanEmail) {
      return error_(409, 'Identitas persetujuan Foreman Safety belum tercatat. PICA lama harus diverifikasi oleh Admin CGG sebelum dilanjutkan.');
    }
    if (foremanId === actorId || foremanEmail === actorEmail) {
      return error_(403, 'Persetujuan Foreman Safety dan SPV HSE wajib dilakukan oleh dua akun yang berbeda.');
    }
  }
  const prefix = stageKey === 'foreman' ? 'foreman' : 'spvHse';
  requestedPayload[prefix + 'ApprovedByUserId'] = actorId;
  requestedPayload[prefix + 'ApprovedByEmail'] = actorEmail;
  requestedPayload[prefix + 'ApprovedBy'] = String(user.displayName || user.email || '');
  requestedPayload[prefix + 'ApprovedAt'] = new Date().toISOString();
  return null;
}
function isPicaApprovalSequenceValid_(stages, stageKey) {
  if (stageKey === 'spvHse') return stages.foreman === true;
    return stageKey === 'foreman';
}

function validateOperationalPicaAssignee_(payload) {
  const assignedEmail = String(payload && payload.assignedToEmail || '').trim().toLowerCase();
  if (!String(payload && payload.picDepartment || '').trim() || !String(payload && payload.picName || '').trim()) {
    return error_(400, 'PICA hasil Hazard/Inspeksi wajib memiliki departemen dan nama PIC.');
  }
  // Email akun PIC bersifat opsional. Jika tersedia, tetap validasi akun dan tenant-nya.
  if (assignedEmail) {
    const assignedUser = findUserByEmail_(assignedEmail);
    if (!assignedUser || assignedUser.status !== 'ACTIVE') return error_(400, 'Akun PIC tidak ditemukan atau tidak aktif.');
    if (String(assignedUser.companyCode || '').trim().toUpperCase() !== String(payload.companyCode || '').trim().toUpperCase()) {
      return error_(403, 'PIC harus berasal dari perusahaan yang sama dengan pemilik PICA.');
    }
  }
  return null;
}

function enforcePicaClosureRules_(existingRecord, requestedPayload, user) {
  const oldStatus = String(existingRecord && existingRecord.status || '').trim().toUpperCase();
  const nextStatus = String(requestedPayload.status || oldStatus).trim().toUpperCase();
  const roles = user.roles || [];
  const role = roles.indexOf('Foreman Safety') >= 0 ? 'Foreman Safety' : roles.indexOf('SPV HSE') >= 0 ? 'SPV HSE' : String(roles[0] || 'Employee');
  const email = String(user.email || '').trim().toLowerCase();
  const assignedEmail = String(existingRecord.assignedToEmail || '').trim().toLowerCase();
  const isAssignedPIC = Boolean(assignedEmail && assignedEmail === email);
  const isHSEValidator = roles.some(function(candidateRole) { return ['Foreman Safety', 'SPV HSE'].indexOf(candidateRole) >= 0; }) && user.roleVerified === true;
  const isAdmin = isAdminCGG_(user);
  const isFinalPicaCloser = isAdmin || (roles.indexOf('SPV HSE') >= 0 && user.roleVerified === true);

  if (oldStatus === 'CLOSED' && nextStatus !== 'CLOSED') return error_(403, 'PICA yang sudah ditutup tidak dapat dibuka kembali.');
  if (Object.prototype.hasOwnProperty.call(requestedPayload, 'completionDate') &&
      String(requestedPayload.completionDate || '') !== String(existingRecord.completionDate || '')) {
    return error_(403, 'Tanggal penyelesaian ditetapkan otomatis oleh server.');
  }

  if (nextStatus === 'WAITING_HSE' && oldStatus !== 'WAITING_HSE') {
    if (!isAssignedPIC) return error_(403, 'Hanya PIC yang ditugaskan dapat mengajukan penutupan PICA.');
    if (['OPEN', 'PROGRESS'].indexOf(oldStatus) === -1) return error_(409, 'Status PICA tidak dapat diajukan dari status saat ini.');
    if (!String(requestedPayload.correctiveAction || existingRecord.correctiveAction || '').trim()) return error_(400, 'Tindakan perbaikan wajib diisi.');
    if (String(existingRecord.source || '').trim().toUpperCase() === 'HAZARD' && !String(requestedPayload.closureMethod || existingRecord.closureMethod || '').trim()) return error_(400, 'Metode penutupan temuan Hazard wajib diisi sebelum diajukan ke HSE.');
    if (!String(requestedPayload.evidencePhotoUrl || existingRecord.evidencePhotoUrl || '').trim() || !String(requestedPayload.evidencePhotoFileId || existingRecord.evidencePhotoFileId || '').trim()) return error_(400, 'Foto bukti penyelesaian wajib diunggah ke Drive.');
    try {
      const evidenceFileId = String(requestedPayload.evidencePhotoFileId || existingRecord.evidencePhotoFileId || '').trim();
      const evidenceFile = DriveApp.getFileById(evidenceFileId);
      const companyCode = String(existingRecord.companyCode || user.companyCode || 'CGG').trim().toUpperCase();
      const folderKey = 'HDOS_PHOTO_FOLDER_' + companyCode.replace(/[^A-Z0-9_-]/g, '_');
      const expectedFolderId = PropertiesService.getScriptProperties().getProperty(folderKey);
      let belongsToTenantFolder = false;
      const parents = evidenceFile.getParents();
      while (parents.hasNext()) if (parents.next().getId() === expectedFolderId) belongsToTenantFolder = true;
      if (!expectedFolderId || !belongsToTenantFolder || evidenceFile.getUrl() !== String(requestedPayload.evidencePhotoUrl || existingRecord.evidencePhotoUrl || '') || !(new RegExp('^image/(jpeg|png|webp)$', 'i')).test(evidenceFile.getMimeType())) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
    } catch (evidenceError) {
      return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum mengajukan PICA.');
    }
    requestedPayload.submittedAt = new Date().toISOString();
    requestedPayload.closeRequestedAt = requestedPayload.submittedAt;
    requestedPayload.rejectionReason = '';
  }

  if (nextStatus === 'CLOSED' && oldStatus !== 'CLOSED') {
    if (!isFinalPicaCloser) return error_(403, 'Penutupan akhir PICA hanya dapat dilakukan SPV HSE yang telah diverifikasi.');
    // Admin CGG has an explicit emergency/administrative close override in the UI.
    // Keep the normal PIC -> WAITING_HSE -> two approvals path mandatory for SPV HSE,
    // but do not reject the documented Admin CGG direct-close workflow.
    if (!isAdmin && oldStatus !== 'WAITING_HSE') return error_(409, 'PICA belum diajukan PIC untuk validasi HSE.');
    if (isAdmin) {
      if (!['OPEN', 'PROGRESS', 'WAITING_HSE'].includes(oldStatus)) return error_(409, 'Status PICA tidak dapat ditutup langsung oleh Admin CGG.');
      if (!String(requestedPayload.correctiveAction || existingRecord.correctiveAction || '').trim()) return error_(400, 'Admin wajib mengisi tindakan perbaikan sebelum menutup PICA.');
      if (String(existingRecord.source || '').trim().toUpperCase() === 'HAZARD' && !String(requestedPayload.closureMethod || existingRecord.closureMethod || '').trim()) return error_(400, 'Admin wajib mengisi metode penutupan Hazard.');
      const evidenceFileId = String(requestedPayload.evidencePhotoFileId || existingRecord.evidencePhotoFileId || '').trim();
      const evidenceUrl = String(requestedPayload.evidencePhotoUrl || existingRecord.evidencePhotoUrl || '').trim();
      if (!evidenceFileId || !evidenceUrl) return error_(400, 'Admin wajib melampirkan foto bukti penyelesaian.');
      try {
        const evidenceFile = DriveApp.getFileById(evidenceFileId);
        const companyCode = String(existingRecord.companyCode || user.companyCode || 'CGG').trim().toUpperCase();
        const folderKey = 'HDOS_PHOTO_FOLDER_' + companyCode.replace(/[^A-Z0-9_-]/g, '_');
        const expectedFolderId = PropertiesService.getScriptProperties().getProperty(folderKey);
        let belongsToTenantFolder = false;
        const parents = evidenceFile.getParents();
        while (parents.hasNext()) if (parents.next().getId() === expectedFolderId) belongsToTenantFolder = true;
        if (!expectedFolderId || !belongsToTenantFolder || evidenceFile.getUrl() !== evidenceUrl || !(new RegExp('^image/(jpeg|png|webp)$', 'i')).test(evidenceFile.getMimeType())) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
      } catch (evidenceError) {
        return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum menutup PICA.');
      }
    }
    const approvalStages = existingRecord.approvalStages || {};
    if (!isAdmin && (approvalStages.foreman !== true || approvalStages.spvHse !== true)) {
      return error_(409, 'Penutupan PICA memerlukan persetujuan Foreman Safety dan SPV HSE secara berurutan.');
    }
    requestedPayload.hseValidatedBy = String(user.displayName || user.email || '');
    requestedPayload.hseValidatedRole = isAdmin ? 'Admin CGG' : 'SPV HSE';
    requestedPayload.hseValidatedByUserId = String(user.id || '').trim();
    requestedPayload.hseValidatedByEmail = String(user.email || '').trim().toLowerCase();
    requestedPayload.adminOverride = isAdmin;
    requestedPayload.hseValidatedAt = new Date().toISOString();
    requestedPayload.completionDate = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
  }

  if (nextStatus === 'PROGRESS' && oldStatus === 'WAITING_HSE') {
    const approvalStages = existingRecord.approvalStages || {};
    if (approvalStages.foreman === true || approvalStages.spvHse === true) {
      return error_(409, 'PICA tidak dapat dikembalikan setelah proses persetujuan dimulai.');
    }
    if (!isHSEValidator) return error_(403, 'Hanya Foreman Safety atau SPV HSE yang dapat mengembalikan PICA kepada PIC.');
    if (!String(requestedPayload.rejectionReason || '').trim()) return error_(400, 'Alasan pengembalian wajib diisi.');
  }

  if (nextStatus !== oldStatus && ['OPEN', 'PROGRESS', 'WAITING_HSE', 'CLOSED', 'OVERDUE'].indexOf(nextStatus) === -1) {
    return error_(400, 'Status PICA tidak valid.');
  }
  return null;
}

function createSessionResponse_(user) {
  if (!isUserCompanyActive_(user)) return error_(403, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const sessionUser = { id: user.id, email: user.email, displayName: user.displayName, roles: user.roles, status: user.status, companyCode: user.companyCode || '', parentCompanyCode: user.parentCompanyCode || '', position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || '' };
  const sessionRecord = Object.assign({}, sessionUser, {
    issuedAt: Date.now(),
    expiresAt: Date.now() + (CONFIG.SESSION_TTL * 1000)
  });
  PropertiesService.getScriptProperties().setProperty('session:' + token, JSON.stringify(sessionRecord));
  CacheService.getScriptCache().put('session:' + token, JSON.stringify(sessionRecord), CONFIG.SESSION_TTL);
  return success_({ token: token, user: publicUser_(sessionUser) });
}

function passwordHash_(password, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(password), Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes);
}

// Compare fixed-format password hashes without stopping at the first differing character.
// This reduces timing leakage during hash verification; it does not replace a slow password KDF.
function constantTimeStringEquals_(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  const maxLength = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;
  for (let i = 0; i < maxLength; i++) {
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return difference === 0;
}

function migrateLegacyPassword_(user, password) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(user.id)) {
      const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
      sheet.getRange(i + 1, 3).setValue('');
      sheet.getRange(i + 1, 7, 1, 2).setValues([[passwordHash_(password, salt), salt]]);
      user.password = '';
      user.passwordHash = passwordHash_(password, salt);
      user.passwordSalt = salt;
      break;
    }
  }
}

function setGoogleSubject_(userId, subject) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(userId)) { sheet.getRange(i + 1, 9).setValue(subject); return; }
}

function isAdminCGG_(user) {
  // KTT is a technical role, never an administrator role. Only explicit Admin CGG grants administration.
  return Boolean(user && user.roles && user.roles.indexOf('Admin CGG') !== -1);
}

function isCompanyAdmin_(user) {
  return Boolean(user && user.roles && user.roles.indexOf('Company Admin') !== -1);
}

function canPublishForms_(user) {
  return isAdminCGG_(user) || isCompanyAdmin_(user);
}

function canMonitorPicas_(user) {
  if (!user) return false;
  const roles = user.roles || [];
  return isAdminCGG_(user) || isCompanyAdmin_(user) ||
    (user.roleVerified === true && roles.some(function(role) {
      return ['Foreman Safety', 'SPV HSE'].indexOf(role) >= 0;
    }));
}

function isReadOnlyController_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function isCompanyScopedRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) >= 0; });
}

function canManageCompany_(actor, targetCompanyCode) {
  if (isAdminCGG_(actor)) return true;
  if (!isCompanyAdmin_(actor)) return false;
  const ownCode = String(actor.companyCode || '').trim().toUpperCase();
  const targetCode = String(targetCompanyCode || '').trim().toUpperCase();
  if (!ownCode || !targetCode) return false;
  if (ownCode === 'CGG' && targetCode === 'CGG') return true;
  const ownCompany = findCompanyRegistry_(ownCode);
  if (!ownCompany || ownCompany.status !== 'ACTIVE') return false;
  if (ownCode === targetCode) return true;
  const targetCompany = findCompanyRegistry_(targetCode);
  return Boolean(ownCompany.role === 'Contractor' && targetCompany && targetCompany.status === 'ACTIVE' && targetCompany.role === 'Subkon' && targetCompany.parentCompanyCode === ownCode);
}

function listPublicUsers_() {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  return rows.slice(1).filter(row => row[0]).map(row => ({
    id: String(row[0]), email: String(row[1] || ''), displayName: String(row[3] || ''),
    roles: [String(row[4] || 'Subkon')], status: String(row[5] || 'INACTIVE'),
    companyCode: String(row[9] || ''), parentCompanyCode: String(row[10] || ''),
    position: String(row[11] || ''), department: String(row[12] || ''), section: String(row[13] || ''), roleVerified: String(row[14] || '').toUpperCase() === 'TRUE' || row[14] === true, requestedLevel: String(row[15] || '')
  }));
}

function createManagedUser_(payload, actor) {
  const input = isObject_(payload) ? payload : {};
  const displayName = String(input.displayName || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const role = String(input.role || 'Employee');
  const companyCode = String(input.companyCode || actor.companyCode || '').trim().toUpperCase();
  const isCGG = isAdminCGG_(actor);
  const isCGGCompanyAdmin = isCompanyAdmin_(actor) && String(actor.companyCode || '').trim().toUpperCase() === 'CGG' && companyCode === 'CGG';
  const canManageCGGUsers = isCGG || isCGGCompanyAdmin;
  const isInternalCGG = companyCode === 'CGG' && canManageCGGUsers;
  const company = companyCode && !isInternalCGG ? findCompanyRegistry_(companyCode) : null;
  const parentCompanyCode = company && company.role === 'Subkon' ? company.parentCompanyCode : '';
  const companyAdminRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const seniorRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  if (displayName.length < 2) return error_(400, 'Nama karyawan minimal 2 karakter.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error_(400, 'Format email tidak valid.');
  if (password.length < 12) return error_(400, 'Password minimal 12 karakter.');
  if ((canManageCGGUsers && cggRoles.indexOf(role) === -1) || (!canManageCGGUsers && companyAdminRoles.indexOf(role) === -1)) return error_(403, 'Jenis akun tidak diizinkan untuk peran Anda. Admin hanya dapat mendaftarkan akun sesuai cakupan perusahaannya.');
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  if (findUserByEmail_(email)) return error_(409, 'Email sudah terdaftar.');
  if (isInternalCGG) {
    // Internal CGG personnel may use their verified Google/Gmail account.
    // Privileged access still requires server-side role verification.
  } else {
    if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan harus terdaftar aktif pada master perusahaan.');
    if (!isCGG && !canManageCompany_(actor, companyCode)) return error_(403, 'Admin Perusahaan hanya dapat membuat akun dalam cakupan perusahaan sendiri dan subkon yang terdaftar di bawahnya.');
    if ((role === 'Contractor' && company.role !== 'Contractor') || (role === 'Subkon' && company.role !== 'Subkon')) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
  }
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  // New elevated roles must be explicitly verified in the Admin CGG verification panel.
  const roleVerified = false;
  const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const user = { id: Utilities.getUuid(), email: email, password: '', displayName: displayName, roles: [role], status: 'ACTIVE', passwordSalt: salt, passwordHash: passwordHash_(password, salt), googleSub: '', companyCode: isInternalCGG ? 'CGG' : companyCode, parentCompanyCode: parentCompanyCode, position: String(input.position || role).trim(), department: String(input.department || '').trim(), section: String(input.section || '').trim(), roleVerified: roleVerified };
  const userRow = [user.id, user.email, '', user.displayName, role, 'ACTIVE', user.passwordHash, user.passwordSalt, '', user.companyCode, user.parentCompanyCode, user.position, user.department, user.section, roleVerified];
  if (!appendUniqueUser_(email, userRow)) return error_(409, 'Email sudah terdaftar.');
  logAudit_(actor, 'USER_CREATED_' + role.toUpperCase().replace(/ /g, '_'), 'users', user.id, { targetEmail: user.email, role: role, companyCode: user.companyCode, status: 'ACTIVE', roleVerified: roleVerified });
  return success_(publicUser_(user));
}


function revokeUserSessions_(userId) {
  const properties = PropertiesService.getScriptProperties();
  const allProperties = properties.getProperties();
  const cache = CacheService.getScriptCache();
  let revokedCount = 0;
  Object.keys(allProperties).forEach(function(key) {
    if (key.indexOf('session:') !== 0) return;
    let session = null;
    try { session = JSON.parse(allProperties[key]); } catch (err) { session = null; }
    if (session && String(session.id || '') === String(userId)) {
      properties.deleteProperty(key);
      cache.remove(key);
      revokedCount += 1;
    }
  });
  return revokedCount;
}

function isRoleAllowedForCompany_(role, companyCode, companyRole) {
  const code = String(companyCode || '').trim().toUpperCase();
  const assignedRole = String(role || '').trim();
  if (!code || !assignedRole) return false;
  if (assignedRole === 'Admin CGG') return false; // Bootstrap/admin promotion is a separate controlled process.
  if (code === 'CGG') {
    const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
    return cggRoles.indexOf(assignedRole) >= 0;
  }
  if (assignedRole === 'Company Admin') return false;
  if (assignedRole === 'Contractor') return companyRole === 'Contractor';
  if (assignedRole === 'Subkon') return companyRole === 'Subkon';
  const contractorRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  return (companyRole === 'Contractor' || companyRole === 'Subkon') && contractorRoles.indexOf(assignedRole) >= 0;
}

function updateUserAccessCore_(userId, payload, actor, auditOut) {
  const input = isObject_(payload) ? payload : {};
  const allowedRoles = ['Company Admin', 'Contractor', 'Subkon', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const role = input.role === undefined ? null : String(input.role);
  const status = input.status === undefined ? null : String(input.status).toUpperCase();
  const companyCode = input.companyCode === undefined ? null : String(input.companyCode || '').trim().toUpperCase();
  const parentCompanyCode = input.parentCompanyCode === undefined ? null : String(input.parentCompanyCode || '').trim().toUpperCase();
  const hasVerificationUpdate = Object.prototype.hasOwnProperty.call(input, 'roleVerified');
  if (!isAdminCGG_(actor) && hasVerificationUpdate) return error_(403, 'Hanya Admin CGG yang dapat memverifikasi jabatan.');
  if (hasVerificationUpdate && typeof input.roleVerified !== 'boolean') return error_(400, 'roleVerified harus berupa boolean.');
  if (role !== null && allowedRoles.indexOf(role) === -1) return error_(400, 'Jenis akun tidak valid.');
  if (!isAdminCGG_(actor) && (companyCode !== null || parentCompanyCode !== null)) return error_(403, 'Admin Perusahaan tidak dapat mengubah relasi perusahaan akun.');
  const companyAdminAssignableRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  if (!isAdminCGG_(actor) && role !== null && (!isCompanyAdmin_(actor) || companyAdminAssignableRoles.indexOf(role) === -1)) return error_(403, 'Admin Perusahaan hanya dapat menetapkan jabatan operasional dalam cakupan perusahaannya.');
  if (status !== null && ['ACTIVE', 'INACTIVE'].indexOf(status) === -1) return error_(400, 'Status akun tidak valid.');
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) !== String(userId)) continue;
    const previousRole = String(rows[i][4] || 'Employee');
    const previousStatus = String(rows[i][5] || 'ACTIVE');
    const previousCompanyCode = String(rows[i][9] || '').trim().toUpperCase();
    const previousRoleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    const nextRole = role || previousRole;
    const existingCompanyCode = previousCompanyCode;
    if (!isAdminCGG_(actor) && (!canManageCompany_(actor, existingCompanyCode) || String(rows[i][4] || '') === 'Company Admin')) return error_(403, 'Admin Perusahaan tidak dapat mengelola akun di luar cakupannya atau mengubah Admin Perusahaan.');
    const nextCompany = companyCode === null ? String(rows[i][9] || '') : companyCode;
    const nextParent = parentCompanyCode === null ? String(rows[i][10] || '') : parentCompanyCode;
    const nextCompanyRegistry = nextCompany === 'CGG' ? null : findCompanyRegistry_(nextCompany);
    const effectiveCompanyRole = nextCompany === 'CGG' ? 'CGG' : (nextCompanyRegistry && nextCompanyRegistry.role);
    const isExistingAdminAccount = nextRole === 'Admin CGG' && previousRole === 'Admin CGG' && isAdminCGG_(actor);
    if (!isExistingAdminAccount && !isRoleAllowedForCompany_(nextRole, nextCompany, effectiveCompanyRole)) {
      return error_(403, 'Jabatan tidak sesuai dengan kategori perusahaan. KTT/PM dan Admin Perusahaan hanya untuk CGG; PJO dan jabatan operasional mengikuti master Contractor/Subkon.');
    }
    if (role !== null || companyCode !== null || parentCompanyCode !== null) {
      if (nextCompany !== 'CGG') {
        if (!nextCompany) return error_(400, 'Kode perusahaan wajib untuk akun perusahaan.');
        const company = findCompanyRegistry_(nextCompany);
        if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan tidak terdaftar aktif pada master perusahaan.');
        if (['Contractor', 'Subkon'].indexOf(nextRole) >= 0 && company.role !== nextRole) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
        if (company.role === 'Subkon') {
          const parent = findCompanyRegistry_(company.parentCompanyCode);
          if (!parent || parent.status !== 'ACTIVE' || parent.role !== 'Contractor') return error_(400, 'Relasi Contractor induk pada master perusahaan tidak valid.');
        }
      } else if (!isAdminCGG_(actor)) {
        return error_(403, 'Hanya Admin CGG yang dapat menetapkan akun internal CGG.');
      }
    }
    const storedCompanyCode = nextRole === 'Admin CGG' ? '' : nextCompany;
    const nextCompanyRecord = storedCompanyCode && storedCompanyCode !== 'CGG' ? findCompanyRegistry_(storedCompanyCode) : null;
    const storedParentCode = nextRole === 'Admin CGG' ? '' : (nextCompanyRecord ? nextCompanyRecord.parentCompanyCode : '');
    let roleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    if (role !== null && role !== String(rows[i][4] || '')) roleVerified = false;
    if (hasVerificationUpdate) roleVerified = input.roleVerified;
    if (roleVerified && ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'].indexOf(nextRole) === -1) roleVerified = false;
    const position = input.position === undefined ? String(rows[i][11] || '') : String(input.position || '').trim();
    if (input.position !== undefined && !isAdminCGG_(actor) && !isCompanyAdmin_(actor)) return error_(403, 'Hanya Admin CGG atau Admin Perusahaan yang dapat menetapkan jabatan dalam cakupannya.');
    sheet.getRange(i + 1, 5).setValue(nextRole);
    if (status !== null) sheet.getRange(i + 1, 6).setValue(status);
    sheet.getRange(i + 1, 10, 1, 2).setValues([[storedCompanyCode, storedParentCode]]);
    sheet.getRange(i + 1, 12).setValue(position);
    sheet.getRange(i + 1, 15).setValue(roleVerified);
    auditOut.push({
      action: hasVerificationUpdate ? (roleVerified ? 'ROLE_VERIFIED' : 'ROLE_VERIFICATION_REVOKED') : 'USER_ACCESS_UPDATED',
      details: {
        roleFrom: previousRole,
        roleTo: nextRole,
        statusFrom: previousStatus,
        statusTo: status || previousStatus,
        companyCodeFrom: previousCompanyCode,
        companyCodeTo: storedCompanyCode,
        roleVerifiedFrom: previousRoleVerified,
        roleVerifiedTo: roleVerified,
        position: position
      }
    });
    return success_({ id: String(rows[i][0]), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [nextRole], status: status || String(rows[i][5] || 'ACTIVE'), companyCode: storedCompanyCode, parentCompanyCode: storedParentCode, position: position, department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: roleVerified });
  }
  return error_(404, 'Akun tidak ditemukan.');
}

function updateUserAccess_(userId, payload, actor) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  const auditOut = [];
  let result;
  try {
    result = updateUserAccessCore_(userId, payload, actor, auditOut);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  // Invalidate every previously issued token for this account after the
  // authoritative user row has been committed. A later reactivation must not
  // resurrect sessions issued before the access change.
  if (result && result.success) revokeUserSessions_(userId);

  // Audit logging acquires the same script lock, so it must run after the
  // user-row transaction releases its lock.
  if (result && result.success && auditOut.length) {
    const audit = auditOut[0];
    logAudit_(actor, audit.action, 'users', userId, audit.details);
  }
  return result;
}

function isOversightRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function getOversightCompanyCodes_() {
  const allowed = {};
  const sheet = getSheet_('companies');
  const rows = sheet.getDataRange().getValues();
  // Oversight scope follows every active Contractor in the approved master,
  // so onboarding a new contractor never requires a source-code change.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Contractor' && status === 'ACTIVE') allowed[code] = true;
  }
  // Include only active subcontracts whose registered parent is an active oversight root.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const parent = String(rows[i][3] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Subkon' && status === 'ACTIVE' && allowed[parent]) allowed[code] = true;
  }
  return allowed;
}

function isRecordVisibleToUser_(record, user) {
  if (!record) return false;
  if (isAdminCGG_(user)) return true;
  if (!isCompanyScopedRole_(user)) return false;
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  const recordCompany = String(record.companyCode || record.contractorCode || record.ownerCompanyCode || '').trim().toUpperCase();
  const recordSubkon = String(record.subcontractorCode || record.subkonCode || '').trim().toUpperCase();
  const recordParent = String(record.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) return false;
  const isCggOversight = isOversightRole_(user) && user.roleVerified === true && ownCompany === 'CGG';

  // Disabled or orphaned companies must lose access even if their user account remains active.
  if (!isCggOversight && ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') return false;
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor') return false;
    }
  }

  // Verified CGG oversight roles share one scope: all active Contractors and their active registered Subkon.
  if (isCggOversight) {
    const allowed = getOversightCompanyCodes_();
    return Boolean(allowed[recordCompany] || allowed[recordSubkon] || allowed[recordParent]);
  }
  // Unverified supervisory accounts behave like crew and remain within their own tenant.

  if (parentCompany) return recordCompany === ownCompany || recordSubkon === ownCompany;
  const ownRegistry = findCompanyRegistry_(ownCompany);
  if (ownRegistry && ownRegistry.role === 'Contractor') {
    return recordCompany === ownCompany || recordSubkon === ownCompany || recordParent === ownCompany;
  }
  return recordCompany === ownCompany || recordSubkon === ownCompany;
}

function requiresRoleVerification_(user) {
  const roles = user && user.roles || [];
  const elevatedRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  return roles.some(function(role) { return elevatedRoles.indexOf(role) !== -1; });
}

function assertVerifiedRole_(user, actionLabel) {
  if (requiresRoleVerification_(user) && user.roleVerified !== true) {
    throw httpError_(403, 'Jabatan belum diverifikasi. Akun hanya dapat menggunakan akses dasar sampai verifikasi disetujui.');
  }
}

function assertTenantOwnershipUnchanged_(existingRecord, requestedPayload, user) {
  if (isAdminCGG_(user)) return;
  const ownershipFields = ['companyCode', 'contractorCode', 'parentCompanyCode', 'subcontractorCode', 'subkonCode', 'ownerCompanyCode'];
  for (let index = 0; index < ownershipFields.length; index++) {
    const field = ownershipFields[index];
    if (!Object.prototype.hasOwnProperty.call(requestedPayload, field)) continue;
    const currentValue = String(existingRecord && existingRecord[field] || '').trim().toUpperCase();
    const requestedValue = String(requestedPayload[field] || '').trim().toUpperCase();
    if (currentValue !== requestedValue) {
      throw httpError_(403, 'Identitas kepemilikan perusahaan pada record tidak dapat diubah melalui proses edit.');
    }
  }
}

function applyRecordScope_(entity, record, user, creating) {
  const roles = user.roles || [];
  if (isAdminCGG_(user)) {
    // Admin CGG has a global administrative role, but new records still need
    // an explicit tenant owner so Drive uploads, PICA validation, and Sheets
    // indexes resolve consistently. Existing record ownership is preserved
    // on UPDATE because this branch only stamps tenant fields on CREATE.
    const adminRecord = Object.assign({}, record);
    if (creating) {
      adminRecord.companyCode = 'CGG';
      adminRecord.parentCompanyCode = '';
      delete adminRecord.contractorCode;
      delete adminRecord.subcontractorCode;
      delete adminRecord.subkonCode;
    }
    return adminRecord;
  }
  if (isReadOnlyController_(user) && user.roleVerified === true) throw httpError_(403, 'Akun pengawas KTT/SPT/SPV/PJO/SPV HSE/Foreman Safety bersifat baca-saja; gunakan alur persetujuan khusus jika tersedia.');
  // Resolve a privileged company role before considering a secondary Employee role.
  // This mirrors the route-level Employee restriction for multi-role accounts.
  const role = isCompanyAdmin_(user) ? 'Company Admin' : String(roles[0] || 'Employee');
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) throw httpError_(403, 'Akun belum dikaitkan ke perusahaan. Hubungi administrator perusahaan.');
  if (ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') throw httpError_(403, 'Perusahaan akun tidak aktif atau tidak terdaftar pada master perusahaan.');
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor' || String(user.parentCompanyCode || '').trim().toUpperCase() !== String(ownRegistry.parentCompanyCode || '').trim().toUpperCase()) {
        throw httpError_(403, 'Relasi perusahaan induk Subkon tidak aktif atau tidak valid.');
      }
    }
  }
  if (requiresRoleVerification_(user) && user.roleVerified !== true && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Jabatan belum diverifikasi. Akses sementara hanya untuk laporan Inspeksi dan Hazard.');
  if (!isCompanyAdmin_(user) && roles.indexOf('Employee') >= 0 && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Akun umum hanya dapat membuat laporan Inspeksi dan Hazard.');
  if (['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) === -1) throw httpError_(403, 'Akses penulisan data ditolak.');
  const next = Object.assign({}, record);
  if (creating) {
    const targetSubkon = String(next.subcontractorCode || next.subkonCode || '').trim().toUpperCase();
    if (parentCompany) {
      if (targetSubkon && targetSubkon !== ownCompany) throw httpError_(403, 'Subkon hanya dapat membuat data untuk perusahaannya sendiri.');
      next.subcontractorCode = ownCompany;
    } else if (targetSubkon) {
      const subkon = findCompanyRegistry_(targetSubkon);
      if (!subkon || subkon.role !== 'Subkon' || subkon.status !== 'ACTIVE' || subkon.parentCompanyCode !== ownCompany) throw httpError_(403, 'Data hanya dapat ditugaskan ke Subkon aktif yang terdaftar di bawah perusahaan ini.');
    }
    next.companyCode = ownCompany;
    next.contractorCode = parentCompany || ownCompany;
    next.parentCompanyCode = parentCompany;
    return next;
  }
  if (!isRecordVisibleToUser_(next, user)) throw httpError_(403, 'Anda tidak memiliki akses untuk mengubah data ini.');
  return next;
}

function findCompanyUser_(companyCode) {
  const rows = getSheet_('users').getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][9] || '').trim().toUpperCase() === String(companyCode).trim().toUpperCase() && String(rows[i][5] || '') === 'ACTIVE') {
      return { id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Subkon')], status: String(rows[i][5] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || '') };
    }
  }
  return null;
}

// ============================================================
// RESPONSE
// ============================================================

function success_(
  data
) {
  return {
    success:
      true,

    data:
      data,

    message:
      '',

    status:
      200,

    timestamp:
      new Date().toISOString()
  };
}


function error_(
  status,
  message
) {
  return {
    success:
      false,

    data:
      null,

    message:
      message instanceof
      Error
        ? String(
            message.message ||
              message
          )
        : String(
            message ||
              'HDOS request failed'
          ),

    status:
      Number(
        status ||
          500
      ),

    timestamp:
      new Date().toISOString()
  };
}


function respond_(
  body
) {
  return ContentService
    .createTextOutput(
      JSON.stringify(
        body
      )
    )
    .setMimeType(
      ContentService
        .MimeType
        .JSON
    );
}


// ============================================================
// REQUEST BODY
// ============================================================

function parseRequestBody_(
  e
) {
  if (
    !e ||
    !e.postData ||
    !e.postData.contents
  ) {
    return {};
  }

  try {
    const body =
      JSON.parse(
        e.postData.contents
      );

    return isObject_(
      body
    )
      ? body
      : {};
  } catch (err) {
    throw new Error(
      'Payload JSON tidak valid'
    );
  }
}


// ============================================================
// USER FUNCTIONS
// ============================================================

function findUserByEmail_(email) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || '').trim().toLowerCase() !== String(email).trim().toLowerCase()) continue;
    return {
      id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), password: String(rows[i][2] || ''),
      displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Employee')], status: String(rows[i][5] || 'INACTIVE'),
      passwordHash: String(rows[i][6] || ''), passwordSalt: String(rows[i][7] || ''), googleSub: String(rows[i][8] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || ''), position: String(rows[i][11] || ''), department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true, requestedLevel: String(rows[i][15] || '')
    };
  }
  return null;
}

function requireAuth_(token) {
  if (!token) throw httpError_(401, 'Unauthorized: Token required');
  const properties = PropertiesService.getScriptProperties();
  // Script Properties are the authoritative session registry. Do not fall
  // back to CacheService: a revoked persistent token must never be revived by
  // a stale cache entry.
  const raw = properties.getProperty('session:' + token);
  if (!raw) {
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Unauthorized: Session invalid. Silakan masuk kembali.');
  }
  let session;
  try {
    session = JSON.parse(raw);
  } catch (error) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Data sesi tidak valid. Silakan masuk kembali.');
  }
  const now = Date.now();
  if (!Number.isFinite(Number(session.expiresAt)) || Number(session.expiresAt) <= now) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Sesi telah kedaluwarsa. Silakan masuk kembali.');
  }
  const current = findUserByEmail_(session.email);
  // Bind every session to the immutable user ID captured at issuance. An email
  // address may be changed or reused; an old token must never authenticate a
  // different account that later receives the same email address.
  if (!current || !session.id || String(current.id) !== String(session.id) || current.status !== 'ACTIVE') {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Akun tidak aktif, berubah, atau tidak ditemukan. Silakan masuk kembali.');
  }
  if (!isUserCompanyActive_(current)) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  }
  // Always trust current role/status from the users sheet, not stale client session data.
  return { id: current.id, email: current.email, displayName: current.displayName, roles: current.roles, status: current.status, companyCode: current.companyCode || '', parentCompanyCode: current.parentCompanyCode || '', position: current.position || '', department: current.department || '', section: current.section || '', roleVerified: current.roleVerified === true };
}

function publicUser_(
  user
) {
  return {
    id:
      user.id,

    email:
      user.email,

    displayName:
      user.displayName,

    roles:
      user.roles,
    status:
      user.status,
    companyCode: user.companyCode || '',
    parentCompanyCode: user.parentCompanyCode || '',
    position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || ''
  };
}


// ============================================================
// SPREADSHEET FUNCTIONS
// ============================================================

function validateDatabaseSpreadsheet_(spreadsheet) {
  if (!spreadsheet) throw new Error('Spreadsheet database tidak tersedia untuk validasi.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const requiredHeaders = Object.assign({}, ENTITY_SCHEMAS, {
    users: ['id', 'email', 'password', 'displayName', 'role', 'status', 'passwordHash', 'passwordSalt', 'googleSub', 'companyCode', 'parentCompanyCode', 'position', 'department', 'section', 'roleVerified', 'requestedLevel'],
    companies: ['companyCode', 'companyName', 'role', 'parentCompanyCode', 'emailDomains', 'autoProvision', 'status', 'passportStatus', 'picName', 'picContact', 'safetyPassportExpiry']
  });
  const missingSheets = [];
  const invalidSheets = [];
  requiredSheets.forEach(function(name) {
    const sheet = spreadsheet.getSheetByName(name);
    if (!sheet) {
      missingSheets.push(name);
      return;
    }
    const expected = requiredHeaders[name] || [];
    if (expected.length === 0) {
      invalidSheets.push(name);
      return;
    }
    const lastColumn = sheet.getLastColumn();
    const headers = lastColumn > 0
      ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
          return String(value || '').trim();
        })
      : [];
    if (expected.some(function(header) { return headers.indexOf(header) < 0; })) {
      invalidSheets.push(name);
    }
  });
  return {
    valid: missingSheets.length === 0 && invalidSheets.length === 0,
    missingSheets: missingSheets,
    invalidSheets: invalidSheets
  };
}


/**
 * Canonicalize Spreadsheet cell values without losing type information.
 * Date values are compared by epoch; strings, numbers, and booleans remain distinct.
 */
function normalizeDatabaseCellForComparison_(value) {
  if (value instanceof Date) return 'date:' + value.getTime();
  if (value === null || value === undefined) return 'null:';
  return typeof value + ':' + String(value);
}

/**
 * Compare the full copied database snapshot with its source in bounded row chunks.
 * This verifies cell contents as well as sheet dimensions and headers, while avoiding
 * one oversized Spreadsheet read for large operational registers.
 */

/**
 * Verify a full Drive copy of a Spreadsheet without requiring HDOS schema
 * readiness. This is used for the mandatory pre-migration backup so that
 * legacy/missing sheets can be preserved before setup() changes anything.
 */
function compareAllSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const mismatches = [];
  const sourceSheets = sourceSpreadsheet.getSheets();
  const copySheets = copySpreadsheet.getSheets();
  const sourceNames = sourceSheets.map(function(sheet) { return sheet.getName(); }).sort();
  const copyNames = copySheets.map(function(sheet) { return sheet.getName(); }).sort();
  if (JSON.stringify(sourceNames) !== JSON.stringify(copyNames)) {
    return { valid: false, mismatches: ['Daftar nama sheet sumber dan salinan berbeda.'] };
  }
  const chunkSize = 500;
  sourceSheets.forEach(function(sourceSheet) {
    const name = sourceSheet.getName();
    const copySheet = copySpreadsheet.getSheetByName(name);
    const sourceRows = sourceSheet.getLastRow();
    const copyRows = copySheet.getLastRow();
    const sourceColumns = sourceSheet.getLastColumn();
    const copyColumns = copySheet.getLastColumn();
    if (sourceRows !== copyRows || sourceColumns !== copyColumns) {
      mismatches.push(name + ': dimensi sumber ' + sourceRows + 'x' + sourceColumns +
        ', salinan ' + copyRows + 'x' + copyColumns);
      return;
    }
    if (sourceRows === 0 || sourceColumns === 0) return;
    for (let startRow = 1; startRow <= sourceRows; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceRows - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceColumns).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyColumns).getValues();
      let different = false;
      for (let row = 0; row < rowCount && !different; row++) {
        for (let column = 0; column < sourceColumns; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            different = true;
            break;
          }
        }
      }
      if (different) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function compareDatabaseSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const mismatches = [];
  const chunkSize = 500;
  requiredSheets.forEach(function(name) {
    const sourceSheet = sourceSpreadsheet.getSheetByName(name);
    const copySheet = copySpreadsheet.getSheetByName(name);
    if (!sourceSheet || !copySheet) {
      mismatches.push(name + ': sheet tidak ditemukan');
      return;
    }
    const sourceLastRow = sourceSheet.getLastRow();
    const copyLastRow = copySheet.getLastRow();
    const sourceLastColumn = sourceSheet.getLastColumn();
    const copyLastColumn = copySheet.getLastColumn();
    if (sourceLastRow !== copyLastRow || sourceLastColumn !== copyLastColumn) {
      mismatches.push(name + ': dimensi sumber ' + sourceLastRow + 'x' + sourceLastColumn +
        ', salinan ' + copyLastRow + 'x' + copyLastColumn);
      return;
    }
    if (sourceLastRow === 0 || sourceLastColumn === 0) return;
    const sourceHeaders = sourceSheet.getRange(1, 1, 1, sourceLastColumn).getValues()[0];
    const copyHeaders = copySheet.getRange(1, 1, 1, copyLastColumn).getValues()[0];
    if (sourceHeaders.length !== copyHeaders.length || sourceHeaders.some(function(value, index) {
      return normalizeDatabaseCellForComparison_(value) !== normalizeDatabaseCellForComparison_(copyHeaders[index]);
    })) {
      mismatches.push(name + ': header berbeda');
      return;
    }

    for (let startRow = 2; startRow <= sourceLastRow; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceLastRow - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceLastColumn).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyLastColumn).getValues();
      let chunkMismatch = false;
      for (let row = 0; row < rowCount && !chunkMismatch; row++) {
        for (let column = 0; column < sourceLastColumn; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            chunkMismatch = true;
            break;
          }
        }
      }
      if (chunkMismatch) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function isAccessibleDatabaseBackupFile_(fileId, backupFolderId) {
  try {
    if (!fileId || !backupFolderId) return false;
    const file = DriveApp.getFileById(String(fileId));
    if (!file || file.getMimeType() !== MimeType.GOOGLE_SHEETS) return false;
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) return true;
    }
  } catch (error) {
    return false;
  }
  return false;
}

function hasRecentSuccessfulDatabaseBackup_(spreadsheet, maxAgeHours, backupFolderId) {
  const sheet = spreadsheet && spreadsheet.getSheetByName('backup_logs');
  if (!sheet) return false;
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const createdAtIndex = headers.indexOf('createdAt');
  const fileIdIndex = headers.indexOf('fileId');
  const statusIndex = headers.indexOf('status');
  if (createdAtIndex < 0 || fileIdIndex < 0 || statusIndex < 0) return false;

  const startRow = Math.max(2, lastRow - 29);
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, lastColumn).getValues();
  const now = Date.now();
  const cutoff = now - Math.max(1, Number(maxAgeHours) || 30) * 60 * 60 * 1000;
  return rows.some(function(row) {
    const timestamp = Date.parse(String(row[createdAtIndex] || ''));
    const fileId = String(row[fileIdIndex] || '').trim();
    return String(row[statusIndex] || '').trim().toUpperCase() === 'SUCCESS' &&
      Number.isFinite(timestamp) && timestamp >= cutoff && timestamp <= now + 5 * 60 * 1000 &&
      isAccessibleDatabaseBackupFile_(fileId, backupFolderId);
  });
}

function getHealthReadiness_() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  const googleOAuthConfigured = Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim());
  if (!spreadsheetId) return error_(503, 'Backend belum siap: Spreadsheet belum dikonfigurasi.');

  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } catch (error) {
    return error_(503, 'Backend belum siap: Spreadsheet tidak dapat diakses.');
  }

  const validation = validateDatabaseSpreadsheet_(spreadsheet);
  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  let backupFolderAccessible = false;
  if (backupFolderId) {
    try {
      const backupFolder = DriveApp.getFolderById(backupFolderId);
      backupFolderAccessible = Boolean(backupFolder && backupFolder.getId() === backupFolderId);
    } catch (backupFolderError) {
      backupFolderAccessible = false;
    }
  }
  let dailyBackupTriggerInstalled = false;
  try {
    dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (triggerError) {
    dailyBackupTriggerInstalled = false;
  }
  const recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  const backupReady = backupFolderAccessible && dailyBackupTriggerInstalled && recentSuccessfulBackup;
  const ready = validation.valid && googleOAuthConfigured && backupReady;
  return success_({
    status: ready ? 'ready' : 'not_ready',
    checks: {
      spreadsheetAccessible: true,
      schemaReady: validation.valid,
      googleOAuthConfigured: googleOAuthConfigured,
      backupFolderAccessible: backupFolderAccessible,
      dailyBackupTriggerInstalled: dailyBackupTriggerInstalled,
      recentSuccessfulBackup: recentSuccessfulBackup,
      backupReady: backupReady,
      missingSheetCount: validation.missingSheets.length,
      invalidSchemaSheetCount: validation.invalidSheets.length
    }
  });
}


/**
 * Read-only administrator diagnostic. Run manually from the Apps Script editor.
 * Reports missing sheet names and readiness flags without exposing IDs, tokens,
 * email domains, or changing the database.
 */

/**
 * One-time administrator workflow for a legacy/incomplete database.
 * Sequence: verified full snapshot -> non-destructive schema reconciliation
 * -> daily backup trigger -> verified post-migration backup -> readiness report.
 * Never clears operational records and never changes registration policy.
 */
function prepareBackendAfterVerifiedBackup() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  if (!spreadsheetId) throw new Error('Isi Script Property HDOS_SPREADSHEET_ID terlebih dahulu.');
  if (!String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()) {
    throw new Error('Isi Script Property GOOGLE_CLIENT_ID sebelum persiapan backend.');
  }

  // The backup routine creates a dedicated folder if none is configured and
  // verifies the entire copied spreadsheet before returning success.
  const preMigrationBackup = createDatabaseBackup();
  if (!preMigrationBackup || preMigrationBackup.success !== true) {
    throw new Error('Backup sebelum migrasi belum terverifikasi; setup dibatalkan.');
  }

  // setup() reconciles sheet/header schemas by field name and preserves
  // unknown columns. It does not clear operational rows or create demo users.
  setup();
  const triggerId = installDailyDatabaseBackupTrigger();

  // Readiness requires a recent successful backup of the post-migration schema.
  const postMigrationBackup = createDatabaseBackup();
  const diagnostic = diagnoseBackendSetup();
  return {
    success: true,
    preMigrationBackup: preMigrationBackup,
    postMigrationBackup: postMigrationBackup,
    dailyBackupTriggerId: triggerId,
    diagnostic: diagnostic,
    note: diagnostic.ready
      ? 'Backend siap menurut pemeriksaan konfigurasi; lanjutkan UAT akun dan modul.'
      : 'Migrasi schema dan backup selesai, tetapi readiness masih memerlukan konfigurasi administrator yang ditampilkan pada diagnostic.'
  };
}

function diagnoseBackendSetup() {
  const properties = PropertiesService.getScriptProperties();
  const report = {
    checkedAt: new Date().toISOString(),
    spreadsheetConfigured: Boolean(String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim()),
    googleOAuthConfigured: Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()),
    missingSheets: [],
    invalidSchemaSheets: [],
    backupFolderAccessible: false,
    dailyBackupTriggerInstalled: false,
    recentSuccessfulBackup: false
  };

  let spreadsheet = null;
  try {
    spreadsheet = getSpreadsheet_();
    const validation = validateDatabaseSpreadsheet_(spreadsheet);
    report.spreadsheetAccessible = true;
    report.missingSheets = validation.missingSheets;
    report.invalidSchemaSheets = validation.invalidSheets;
  } catch (error) {
    report.spreadsheetAccessible = false;
    report.spreadsheetError = String(error && error.message || error);
  }

  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  if (backupFolderId) {
    try {
      const folder = DriveApp.getFolderById(backupFolderId);
      report.backupFolderAccessible = Boolean(folder && folder.getId() === backupFolderId);
    } catch (error) {
      report.backupFolderAccessible = false;
    }
  }

  try {
    report.dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (error) {
    report.dailyBackupTriggerInstalled = false;
  }

  if (spreadsheet && backupFolderId) {
    report.recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  }

  report.backupReady = report.backupFolderAccessible &&
    report.dailyBackupTriggerInstalled && report.recentSuccessfulBackup;
  report.schemaReady = report.spreadsheetAccessible &&
    report.missingSheets.length === 0 && report.invalidSchemaSheets.length === 0;
  report.ready = report.schemaReady && report.googleOAuthConfigured && report.backupReady;

  Logger.log('HDOS BACKEND DIAGNOSTIC: ' + JSON.stringify(report, null, 2));
  return report;
}

function getSpreadsheet_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error('Script Property HDOS_SPREADSHEET_ID belum dikonfigurasi.');
  return SpreadsheetApp.openById(spreadsheetId);
}


function getSheet_(
  name
) {
  const spreadsheet = getSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet && ENTITY_SCHEMAS[name]) {
    sheet = spreadsheet.insertSheet(name);
    sheet.getRange(1, 1, 1, ENTITY_SCHEMAS[name].length).setValues([ENTITY_SCHEMAS[name]]);
    sheet.setFrozenRows(1);
  }
  if (!sheet) throw new Error('Sheet tidak ditemukan: ' + name);
  return sheet;
}


// ============================================================
// CRUD — READ ALL
// ============================================================

function readRecentAuditLogs_(limit) {
  const sheet = getSheet_('audit_logs');
  const lastRow = sheet.getLastRow();
  const columnCount = sheet.getLastColumn();
  if (lastRow < 2 || columnCount < 1) return [];
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 500));
  const startRow = Math.max(2, lastRow - safeLimit + 1);
  const values = sheet.getRange(startRow, 1, lastRow - startRow + 1, columnCount).getValues();
  return values.filter(function(row) {
    return row[0] !== '' && row[0] !== null && row[0] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  }).reverse();
}


function readAll_(
  entity
) {
  const sheet = getSheet_(entity);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return [];

  // Read the register in one Spreadsheet request. The former row-by-row
  // getRange calls scaled poorly and could time out as operational records grew.
  const values = sheet.getRange(1, 1, lastRow, columnCount).getValues();
  const headers = values[0].map(function(value) {
    return String(value || '').trim();
  });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');

  // Locate records by the header name, not by column A. Some existing HDOS
  // workbooks have a blank leading column, which otherwise hides every row.
  return values.slice(1).filter(function(row) {
    return row[idIndex] !== '' && row[idIndex] !== null && row[idIndex] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  });
}


// ============================================================
// CRUD — READ ONE
// ============================================================

function readOne_(
  entity,
  id
) {
  const sheet =
    getSheet_(
      entity
    );

  const rowNumber =
    findRecordRow_(
      sheet,
      id
    );

  if (!rowNumber) {
    throw httpError_(
      404,
      'Record not found'
    );
  }

  return parseRow_(
    sheet,
    rowNumber
  );
}


// ============================================================
// CRUD — CREATE
// ============================================================

function normalizeCreateValue_(value) {
  if (Array.isArray(value)) return value.map(normalizeCreateValue_);
  if (value && typeof value === 'object') {
    const normalized = {};
    Object.keys(value).sort().forEach(function(key) {
      normalized[key] = normalizeCreateValue_(value[key]);
    });
    return normalized;
  }
  return value;
}

function createPayloadFingerprint_(payload) {
  const canonical = JSON.stringify(normalizeCreateValue_(payload || {}));
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    canonical,
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(digest);
}

function isSameCreatePayload_(existing, payload) {
  // New records retain the original CREATE fingerprint. This remains stable
  // even after later UPDATE operations change the live operational fields.
  if (existing && existing._createFingerprint) {
    return existing._createFingerprint === createPayloadFingerprint_(payload);
  }

  // Backward compatibility for records created before fingerprints existed.
  return Object.keys(payload || {}).every(function(key) {
    return JSON.stringify(normalizeCreateValue_(existing[key])) ===
      JSON.stringify(normalizeCreateValue_(payload[key]));
  });
}

function getExistingRecordForCreate_(sheet, id, user, payload) {
  const rowNumber = findRecordRow_(sheet, id);
  if (!rowNumber) return null;
  const existing = parseRow_(sheet, rowNumber);
  if (!isAdminCGG_(user) && !isRecordVisibleToUser_(existing, user)) {
    throw httpError_(403, 'ID record sudah digunakan di luar cakupan perusahaan Anda.');
  }
  if (payload && !isSameCreatePayload_(existing, payload)) {
    throw httpError_(409, 'ID record sudah pernah digunakan untuk data yang berbeda. Periksa antrean dan buat laporan baru jika memang merupakan kejadian berbeda.');
  }
  return existing;
}

function createRecord_(
  entity,
  payload,
  user
) {
  const sheet =
    getSheet_(
      entity
    );

  const safePayload =
    isObject_(
      payload
    )
      ? payload
      : {};

  const now =
    new Date().toISOString();


  // ----------------------------------------------------------
  // PRESERVE LOCAL ID
  // ----------------------------------------------------------

  const id =
    typeof safePayload.id ===
      'string' &&
    safePayload.id.trim()
      ? safePayload.id.trim()
      : Utilities.getUuid();


  // ----------------------------------------------------------
  // IDEMPOTENCY
  // ----------------------------------------------------------

  const existing = getExistingRecordForCreate_(sheet, id, user, safePayload);
  if (existing) {
    // Complete the CREATE audit if the original request committed its record
    // but failed before the audit append/response completed.
    logAudit_(user, 'CREATE', entity, id, { code: existing.code }, 'CREATE:' + entity + ':' + id);
    return existing;
  }


  // ----------------------------------------------------------
  // TIMESTAMP
  // ----------------------------------------------------------

  const createdAt =
    typeof safePayload.createdAt ===
        'string' &&
      safePayload.createdAt
      ? safePayload.createdAt
      : now;

  const updatedAt =
    typeof safePayload.updatedAt ===
        'string' &&
      safePayload.updatedAt
      ? safePayload.updatedAt
      : now;


  // ----------------------------------------------------------
  // SCHEMA
  // ----------------------------------------------------------

  const headers =
    ENTITY_SCHEMAS[
      entity
    ];

  if (!headers) {
    throw new Error(
      'Schema entity tidak ditemukan: ' +
        entity
    );
  }


  // ----------------------------------------------------------
  // LOCK CONCURRENT CREATE
  // ----------------------------------------------------------

  const lock =
    LockService
      .getScriptLock();

  let item;

  lock.waitLock(
    10000
  );

  try {

    // Recheck after lock to prevent duplicate records and duplicate
    // human-readable codes when two devices create records concurrently.
    const duplicate = getExistingRecordForCreate_(sheet, id, user, safePayload);
    if (duplicate) return duplicate;

    // Allocate a monotonic per-entity/year sequence while holding the
    // Script Lock. The sequence is derived from existing codes, not row
    // positions, so deleting a trailing row cannot recycle an issued code.
    const suppliedCode = typeof safePayload.code === 'string' ? safePayload.code.trim() : '';
    const code = suppliedCode || buildEntityCode_(entity, sheet);
    if (isEntityCodeInUse_(sheet, code)) {
      throw httpError_(409, 'Nomor register ' + code + ' sudah digunakan. Muat ulang data dan coba kembali.');
    }

    // Canonical item is assembled inside the same critical section as
    // the duplicate check and append.
    item = Object.assign({}, safePayload, {
      id: id,
      _createFingerprint: createPayloadFingerprint_(safePayload),
      code: code,
      createdAt: createdAt,
      updatedAt: updatedAt,
      status: safePayload.status || 'OPEN'
    });

    sheet.appendRow(
      buildEntityRow_(
        entity,
        item,
        headers
      )
    );

    SpreadsheetApp.flush();

  } finally {
    lock.releaseLock();
  }


  // ----------------------------------------------------------
  // AUDIT
  // ----------------------------------------------------------

  logAudit_(
    user,
    'CREATE',
    entity,
    id,
    { code: item.code },
    'CREATE:' + entity + ':' + id
  );

  return item;
}


// ============================================================
// CRUD — UPDATE
// ============================================================

function isExpectedPicaStateCurrent_(current, expected) {
  if (!expected) return true;
  const currentStages = current && current.approvalStages || {};
  const expectedStages = expected.approvalStages || {};
  return String(current && current.status || '').toUpperCase() === String(expected.status || '').toUpperCase() &&
    ['foreman', 'spvHse', 'ktt'].every(function(stage) {
      return (currentStages[stage] === true) === (expectedStages[stage] === true);
    });
}

function isExpectedRecordVersionCurrent_(current, expectedUpdatedAt) {
  if (expectedUpdatedAt === null || expectedUpdatedAt === undefined || expectedUpdatedAt === '') return true;
  return String(current && current.updatedAt || '') === String(expectedUpdatedAt);
}

function areUpdateValuesEqual_(left, right) {
  if (left === right) return true;
  if (left === null || right === null || left === undefined || right === undefined) return left === right;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++) {
      if (!areUpdateValuesEqual_(left[index], right[index])) return false;
    }
    return true;
  }
  if (typeof left === 'object' || typeof right === 'object') {
    if (typeof left !== 'object' || typeof right !== 'object') return false;
    // Update payloads may intentionally contain partial nested objects
    // (for example riskMatrix or approvalStages, which the API merges).
    // Treat the payload as applied when every submitted nested key matches
    // the persisted record; unrelated server-side nested keys may remain.
    const expectedKeys = Object.keys(right);
    for (let index = 0; index < expectedKeys.length; index++) {
      const key = expectedKeys[index];
      if (!Object.prototype.hasOwnProperty.call(left, key) ||
          !areUpdateValuesEqual_(left[key], right[key])) return false;
    }
    return true;
  }
  return false;
}

function isUpdatePayloadAlreadyApplied_(current, payload) {
  if (!current || !isObject_(payload)) return false;
  const keys = Object.keys(payload).filter(function(key) {
    // updatedAt is deliberately changed by the server after each successful write.
    return key !== 'updatedAt';
  });
  if (keys.length === 0) return false;
  return keys.every(function(key) {
    return areUpdateValuesEqual_(current[key], payload[key]);
  });
}

function updateRecord_(
  entity,
  id,
  payload,
  user,
  auditDetails,
  expectedPicaState,
  expectedRecordUpdatedAt
) {
  const sheet = getSheet_(entity);
  const headers = ENTITY_SCHEMAS[entity];
  if (!headers) throw new Error('Schema entity tidak ditemukan: ' + entity);
  const safePayload = isObject_(payload) ? payload : {};
  const lock = LockService.getScriptLock();
  let item;
  let replayedUpdate = false;
  let linkedHazardUpdate = null;
  let linkedHazardRollback = null;

  lock.waitLock(10000);
  try {
    const rowNumber = findRecordRow_(sheet, id);
    if (!rowNumber) throw httpError_(404, 'Record not found');
    const old = parseRow_(sheet, rowNumber);

    const recordVersionCurrent = isExpectedRecordVersionCurrent_(old, expectedRecordUpdatedAt);
    replayedUpdate = !recordVersionCurrent && isUpdatePayloadAlreadyApplied_(old, safePayload);

    // A successful update may reach the Spreadsheet while its response is lost.
    // When the same queued payload is replayed against the newer version, accept
    // it as already applied instead of converting a successful write into 409.
    if (replayedUpdate) {
      item = old;
    } else {
      // Reject PICA writes validated against a stale approval state.
      if (entity === 'picas' && !isExpectedPicaStateCurrent_(old, expectedPicaState)) {
        throw httpError_(409, 'PICA telah diperbarui oleh pengguna lain. Muat ulang data sebelum melanjutkan persetujuan.');
      }

      // Reject stale edits for every operational entity, not only PICA approvals.
      if (!recordVersionCurrent) {
        throw httpError_(409, 'Data telah diperbarui oleh pengguna lain. Muat ulang data sebelum menyimpan perubahan.');
      }

      item = Object.assign({}, old, safePayload, {
        id: String(id),
        code: old.code,
        createdAt: old.createdAt,
        updatedAt: new Date().toISOString(),
        // The original CREATE fingerprint is server-owned immutable metadata.
        // Never accept a client-supplied replacement during a later UPDATE.
        _createFingerprint: old._createFingerprint
      });

      if (entity === 'hazards' && safePayload.riskMatrix && isObject_(safePayload.riskMatrix)) {
        item.riskMatrix = Object.assign({}, old.riskMatrix || {}, safePayload.riskMatrix);
      }

      if (entity === 'picas' && safePayload.approvalStages && isObject_(safePayload.approvalStages)) {
        item.approvalStages = Object.assign({}, old.approvalStages || {}, safePayload.approvalStages);
      }

      const oldPicaRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
      try {
        sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
          buildEntityRow_(entity, item, headers)
        ]);
        // A Hazard-origin PICA and its source Hazard form one logical closure.
        // Keep a rollback snapshot so a failed flush cannot leave only one side closed.
        if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
            String(old.status || '').toUpperCase() !== 'CLOSED') {
          linkedHazardRollback = {};
          linkedHazardUpdate = syncHazardClosedFromPica_(item, linkedHazardRollback);
        }
        SpreadsheetApp.flush();
      } catch (writeError) {
        let rollbackError = null;
        try {
          if (linkedHazardRollback && linkedHazardRollback.sheet && linkedHazardRollback.rowNumber &&
              linkedHazardRollback.previousRowValues) {
            linkedHazardRollback.sheet.getRange(
              linkedHazardRollback.rowNumber, 1, 1, linkedHazardRollback.previousRowValues.length
            ).setValues([linkedHazardRollback.previousRowValues]);
          }
          sheet.getRange(rowNumber, 1, 1, headers.length).setValues([oldPicaRowValues]);
          SpreadsheetApp.flush();
        } catch (errorDuringRollback) {
          rollbackError = errorDuringRollback;
        }
        if (rollbackError) {
          throw new Error('Penutupan PICA/Hazard gagal dan rollback tidak tuntas: ' +
            String(rollbackError && rollbackError.message || rollbackError) +
            '. Kesalahan awal: ' + String(writeError && writeError.message || writeError));
        }
        throw writeError;
      }
    }
  } finally {
    lock.releaseLock();
  }

  // Always attempt the same version-scoped audit event, including on replay.
  // If an earlier audit append failed, the retry completes it; if it succeeded,
  // deterministic event identity prevents a duplicate row.
  const updateAuditKey = 'UPDATE:' + entity + ':' + id + ':' + String(item.updatedAt || '');
  logAudit_(user, 'UPDATE', entity, id, auditDetails, updateAuditKey);
  if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
      String(item.source || '').trim().toUpperCase() === 'HAZARD') {
    const hazard = linkedHazardUpdate || findLinkedHazardForPica_(item);
    if (hazard) {
      logAudit_(user, 'AUTO_CLOSE_FROM_PICA', 'hazards', hazard.id, {
        hazardCode: hazard.code,
        sourcePicaCode: item.code,
        reason: 'PICA telah ditutup setelah persetujuan Foreman Safety dan SPV HSE.'
      }, 'AUTO_CLOSE_FROM_PICA:' + id + ':' + String(item.updatedAt || ''));
    }
  }
  return item;
}

/**
 * Closes the Hazard register record linked to a successfully closed Hazard-origin PICA.
 * Matching is tenant-scoped and performed while updateRecord_ holds the script lock.
 */
function findLinkedHazardForPica_(pica) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) return null;
  const sheet = getSheet_('hazards');
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() === sourceRefCode &&
        String(hazard.companyCode || '').trim().toUpperCase() === companyCode) return hazard;
  }
  return null;
}

function syncHazardClosedFromPica_(pica, rollbackContext) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) throw new Error('Referensi Hazard dan perusahaan pada PICA wajib tersedia untuk penutupan.');

  const sheet = getSheet_('hazards');
  const headers = ENTITY_SCHEMAS.hazards;
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() !== sourceRefCode ||
        String(hazard.companyCode || '').trim().toUpperCase() !== companyCode) continue;
    if (String(hazard.status || '').trim().toUpperCase() === 'CLOSED') return null;

    const previousRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
    if (rollbackContext) {
      rollbackContext.sheet = sheet;
      rollbackContext.rowNumber = rowNumber;
      rollbackContext.previousRowValues = previousRowValues;
    }
    const updated = Object.assign({}, hazard, {
      status: 'CLOSED',
      updatedAt: new Date().toISOString()
    });
    sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
      buildEntityRow_('hazards', updated, headers)
    ]);
    return updated;
  }
  throw new Error('Hazard sumber ' + sourceRefCode + ' tidak ditemukan pada perusahaan ' + companyCode + '; PICA tidak dapat ditutup.');
}

// ============================================================
// PARSE SHEET ROW
// ============================================================

function parseRowValues_(sheetName, headers, row) {
  const normalized = {};
  headers.forEach(function(header, index) {
    if (header !== 'payload') normalized[header] = row[index];
  });

  let payload = {};
  const payloadIndex = headers.indexOf('payload');
  if (payloadIndex >= 0) {
    try {
      payload = JSON.parse(String(row[payloadIndex] || '{}'));
    } catch (error) {
      payload = {};
    }
  }

  const result = Object.assign({}, payload, normalized);

  if (sheetName === 'hazards') {
    result.riskMatrix = {
      severity: Number(normalized.severity || (payload.riskMatrix && payload.riskMatrix.severity) || 0),
      likelihood: Number(normalized.likelihood || (payload.riskMatrix && payload.riskMatrix.likelihood) || 0),
      score: Number(normalized.riskScore || (payload.riskMatrix && payload.riskMatrix.score) || 0),
      level: String(normalized.riskLevel || (payload.riskMatrix && payload.riskMatrix.level) || '')
    };
  }

  if (sheetName === 'picas') {
    result.approvalStages = {
      foreman: Boolean(normalized.foremanApproval || (payload.approvalStages && payload.approvalStages.foreman)),
      spvHse: Boolean(normalized.spvHseApproval || (payload.approvalStages && payload.approvalStages.spvHse))
    };
  }

  return result;
}

function parseRow_(
  sheet,
  rowNumber
) {
  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return {};
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const row = sheet.getRange(rowNumber, 1, 1, columnCount).getValues()[0];
  return parseRowValues_(sheet.getName(), headers, row);
}


// ============================================================
// BUILD NORMALIZED SHEET ROW
// ============================================================

function buildEntityRow_(
  entity,
  item,
  headers
) {
  return headers.map(
    function(header) {

      // ------------------------------------------------------
      // CANONICAL JSON
      // ------------------------------------------------------

      if (
        header ===
          'payload'
      ) {
        return JSON.stringify(
          item
        );
      }


      // ------------------------------------------------------
      // HAZARD NESTED RISK MATRIX
      // ------------------------------------------------------

      if (
        entity ===
          'hazards' &&
        header ===
          'severity'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'severity'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'likelihood'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'likelihood'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskScore'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'score'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskLevel'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'level'
          ],
          ''
        );
      }


      // ------------------------------------------------------
      // HAZARD AI SUGGESTIONS
      // ------------------------------------------------------

      if (
        header ===
          'aiSuggestions'
      ) {
        const value =
          item.aiSuggestions;

        return Array.isArray(
          value
        )
          ? value.join(
              ' | '
            )
          : String(
              value || ''
            );
      }


      // ------------------------------------------------------
      // PICA NESTED APPROVAL
      // ------------------------------------------------------

      if (
        entity ===
          'picas' &&
        header ===
          'foremanApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'foreman'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'spvHseApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'spvHse'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'kttApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'ktt'
            ],
            false
          )
        );
      }


      // ------------------------------------------------------
      // NULL / UNDEFINED
      // ------------------------------------------------------

      const value =
        item[header];

      if (
        value ===
          undefined ||
        value ===
          null
      ) {
        return '';
      }


      // ------------------------------------------------------
      // ARRAY
      // ------------------------------------------------------

      if (
        Array.isArray(
          value
        )
      ) {
        return value.join(
          ' | '
        );
      }


      // ------------------------------------------------------
      // OBJECT
      // ------------------------------------------------------

      if (
        typeof value ===
          'object'
      ) {
        return JSON.stringify(
          value
        );
      }


      return value;
    }
  );
}


// ============================================================
// FIND RECORD BY ID
// ============================================================

function findRecordRow_(
  sheet,
  id
) {
  const lastRow =
    sheet.getLastRow();

  if (
    lastRow < 2
  ) {
    return null;
  }

  const lastColumn = sheet.getLastColumn();
  if (lastColumn < 1) return null;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const ids = sheet.getRange(2, idIndex + 1, lastRow - 1, 1).getValues();

  for (
    let i = 0;
    i < ids.length;
    i++
  ) {
    if (
      String(
        ids[i][0]
      ) ===
      String(id)
    ) {
      return i + 2;
    }
  }

  return null;
}


// ============================================================
// ENTITY CODE
// ============================================================

function getEntityCodePrefix_(entity) {
  const prefixMap = {
    inspections: 'INS',
    hazards: 'HAZ',
    picas: 'PICA',
    incidents: 'INC'
  };
  return prefixMap[entity] || String(entity || '').slice(0, 3).toUpperCase();
}

/**
 * Checks a human-readable code against the entity's code column.
 * Header lookup keeps this safe if columns are reordered or legacy columns exist.
 */
function isEntityCodeInUse_(sheet, code) {
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const codeIndex = headers.indexOf('code');
  if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const values = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
  const normalized = String(code || '').trim().toUpperCase();
  return values.some(function(row) {
    return String(row[0] || '').trim().toUpperCase() === normalized;
  });
}

/**
 * Generates the next numeric sequence for the current year.
 * Existing non-numeric legacy codes remain untouched and are not rewritten.
 */
function buildEntityCode_(entity, sheet) {
  const prefix = getEntityCodePrefix_(entity);
  const year = new Date().getFullYear();
  const expectedStart = prefix + '-' + year + '-';
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  let maxSequence = 0;
  const sequenceProperty = 'HDOS_CODE_SEQUENCE_' + String(entity || '').toUpperCase() + '_' + year;
  const properties = PropertiesService.getScriptProperties();
  const persistedSequence = Number(properties.getProperty(sequenceProperty) || 0);
  if (Number.isFinite(persistedSequence) && persistedSequence > 0) {
    maxSequence = Math.floor(persistedSequence);
  }

  if (lastRow >= 2 && lastColumn >= 1) {
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
      .map(function(value) { return String(value || '').trim(); });
    const codeIndex = headers.indexOf('code');
    if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
    const codes = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
    codes.forEach(function(row) {
      const existing = String(row[0] || '').trim();
      if (existing.indexOf(expectedStart) !== 0) return;
      const suffix = existing.slice(expectedStart.length);
      if (!/^\d+$/.test(suffix)) return;
      maxSequence = Math.max(maxSequence, Number(suffix));
    });
  }

  let candidate;
  do {
    maxSequence += 1;
    candidate = expectedStart + String(maxSequence).padStart(3, '0');
  } while (isEntityCodeInUse_(sheet, candidate));

  // Persist the high-water mark so a deleted trailing row cannot cause an
  // issued register number to be recycled by a later submission.
  properties.setProperty(sequenceProperty, String(maxSequence));
  return candidate;
}


// ============================================================
// AUDIT TRAIL
// ============================================================

function logAudit_(
  user,
  action,
  entity,
  recordId,
  details,
  idempotencyKey
) {
  const sheet = getSheet_('audit_logs');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // Deterministic event IDs make audit writes safely replayable after a
    // committed operational write whose audit append or HTTP response failed.
    const id = idempotencyKey
      ? 'AUDIT-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(
          Utilities.DigestAlgorithm.SHA_256,
          String(idempotencyKey),
          Utilities.Charset.UTF_8
        )).replace(/=+$/g, '').slice(0, 32)
      : Utilities.getUuid();
    if (idempotencyKey && findRecordRow_(sheet, id)) return;
    const now = new Date().toISOString();
    // Timestamp + UUID fragment prevents audit-code reuse if rows are
    // removed and remains unique under concurrent writes protected by this lock.
    const code = 'AUD-' + new Date().getFullYear() + '-' +
      Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Makassar', 'yyyyMMdd-HHmmss') +
      '-' + id.replace(/-/g, '').slice(0, 8).toUpperCase();
    const auditPayload = {
      action: action,
      entity: entity,
      recordId: recordId,
      userId: user.id,
      email: user.email,
      roles: user.roles || [],
      timestamp: now,
      details: details || {}
    };
    sheet.appendRow([
      id,
      code,
      JSON.stringify(auditPayload),
      'RECORDED',
      now,
      now
    ]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}


// ============================================================
// UTILITIES
// ============================================================

function getNestedValue_(
  object,
  path,
  fallback
) {
  let current =
    object;

  for (
    let i = 0;
    i < path.length;
    i++
  ) {
    if (
      current ===
        null ||
      current ===
        undefined
    ) {
      return fallback;
    }

    current =
      current[
        path[i]
      ];
  }

  return (
    current ===
        undefined ||
      current ===
        null
  )
    ? fallback
    : current;
}


function parseJSON_(
  text
) {
  try {
    return typeof text ===
      'string'
      ? JSON.parse(
          text
        )
      : (
          text || {}
        );
  } catch (err) {
    return {};
  }
}


function isObject_(
  value
) {
  return (
    value !==
      null &&
    typeof value ===
      'object' &&
    !Array.isArray(
      value
    )
  );
}


function httpError_(
  status,
  message
) {
  const err =
    new Error(
      message
    );

  err.status =
    Number(
      status
    );

  return err;
}


function getErrorStatus_(
  err
) {
  return (
    err &&
    Number(
      err.status
    )
  ) || 500;
}
/**
 * Run manually ONLY after making a Spreadsheet backup.
 * Clears operational/demo rows while preserving headers, users, and audit history.
 * This helper is intentionally not called by setup() or by web requests.
 */
function clearOperationalDataForCleanStart() {
  const confirmation = PropertiesService.getScriptProperties().getProperty('CONFIRM_CLEAN_START');
  if (confirmation !== 'DELETE_HDOS_OPERATIONAL_DATA') {
    throw new Error('Untuk mengonfirmasi penghapusan, set Script Property CONFIRM_CLEAN_START=DELETE_HDOS_OPERATIONAL_DATA setelah membuat backup.');
  }
  const ss = getSpreadsheet_();
  const sheetNames = ['inspections', 'hazards', 'picas', 'incidents', 'repository', 'form-definition', 'contractor', 'maps', 'photos', 'inspection-draft'];
  const result = [];
  sheetNames.forEach(function(name) {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    if (lastRow > 1 && lastColumn > 0) {
      sheet.getRange(2, 1, lastRow - 1, lastColumn).clearContent();
      result.push(name + ': ' + (lastRow - 1) + ' baris dihapus');
    } else {
      result.push(name + ': kosong');
    }
  });
  PropertiesService.getScriptProperties().deleteProperty('CONFIRM_CLEAN_START');
  Logger.log('Pembersihan data operasional selesai. Akun users dan audit_logs dipertahankan. ' + result.join(' | '));
  return result;
}


/**
 * Create a full Google Drive copy of the central HDOS Spreadsheet.
 * Run manually for an immediate backup, or install the daily trigger below.
 */
function createDatabaseBackup() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let logSheet = null;
  const backupId = Utilities.getUuid();
  const createdAt = new Date().toISOString();
  let fileName = '';
  try {
    const spreadsheet = getSpreadsheet_();
    const properties = PropertiesService.getScriptProperties();
    const configuredFolderId = properties.getProperty('HDOS_BACKUP_FOLDER_ID');
    let folder;
    if (configuredFolderId) {
      folder = DriveApp.getFolderById(configuredFolderId);
    } else {
      folder = DriveApp.createFolder('CGG HDOS Database Backups');
      properties.setProperty('HDOS_BACKUP_FOLDER_ID', folder.getId());
    }

    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    fileName = 'CGG_HDOS_DB_BACKUP_' + timestamp;
    logSheet = getSheet_('backup_logs');

    const backupFile = DriveApp.getFileById(spreadsheet.getId()).makeCopy(fileName, folder);
    // Confirm the Drive copy is readable before recording a successful backup.
    const verifiedBackup = DriveApp.getFileById(backupFile.getId());
    if (!verifiedBackup || verifiedBackup.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan backup tidak dapat diverifikasi sebagai Google Spreadsheet.');
    }
    // Verify that the copied spreadsheet opens and retains every required HDOS
    // sheet/header before logging the backup as successful.
    const backupSpreadsheet = SpreadsheetApp.openById(verifiedBackup.getId());
    // This is deliberately a pre-migration snapshot: do not require the live
    // database schema to be ready before allowing a backup. Compare every
    // existing source sheet and every populated cell so legacy/incomplete
    // schemas can still be safely backed up before setup() reconciles headers.
    const snapshotComparison = compareAllSpreadsheetSnapshots_(spreadsheet, backupSpreadsheet);
    if (!snapshotComparison.valid) throw new Error('Salinan backup berbeda dari sumber: ' + snapshotComparison.mismatches.join('; '));

    logSheet.appendRow([backupId, createdAt, verifiedBackup.getId(), verifiedBackup.getName(), 'SUCCESS', 'SCRIPT', 'Database Spreadsheet berhasil dicadangkan dan diverifikasi di Google Drive.']);
    SpreadsheetApp.flush();
    Logger.log('Backup HDOS berhasil dan terverifikasi: ' + verifiedBackup.getId());
    return { success: true, fileId: verifiedBackup.getId(), fileName: verifiedBackup.getName(), createdAt: createdAt };
  } catch (error) {
    if (!logSheet) {
      try { logSheet = getSheet_('backup_logs'); } catch (logSheetError) { /* preserve original backup error */ }
    }
    if (logSheet) {
      try {
        logSheet.appendRow([backupId, createdAt, '', fileName, 'FAILED', 'SCRIPT', String(error && error.message || error)]);
        SpreadsheetApp.flush();
      } catch (loggingError) {
        Logger.log('Gagal mencatat kegagalan backup: ' + String(loggingError && loggingError.message || loggingError));
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Create a non-destructive recovery copy from a verified HDOS backup.
 * This function never changes HDOS_SPREADSHEET_ID or overwrites the live database.
 * Run manually from the Apps Script editor as the authorized database owner.
 *
 * @param {string} backupFileId Google Drive ID returned by createDatabaseBackup().
 * @return {{success:boolean,fileId:string,fileName:string,url:string}}
 */
function createDatabaseRecoveryCopy(backupFileId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let recoveryFile = null;
  try {
    const sourceId = String(backupFileId || '').trim();
    if (!sourceId) throw new Error('ID file backup wajib diisi.');
    const properties = PropertiesService.getScriptProperties();
    const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
    if (!backupFolderId) throw new Error('Folder backup belum dikonfigurasi.');

    const sourceFile = DriveApp.getFileById(sourceId);
    if (sourceFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('File sumber bukan Google Spreadsheet.');
    }
    if (sourceFile.getName().indexOf('CGG_HDOS_DB_BACKUP_') !== 0) {
      throw new Error('File sumber bukan backup HDOS yang dikenali.');
    }
    const parents = sourceFile.getParents();
    let belongsToBackupFolder = false;
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) {
        belongsToBackupFolder = true;
        break;
      }
    }
    if (!belongsToBackupFolder) {
      throw new Error('File sumber tidak berada di folder backup HDOS yang dikonfigurasi.');
    }

    const folder = DriveApp.getFolderById(backupFolderId);
    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    const recoveryName = 'CGG_HDOS_RECOVERY_COPY_' + timestamp;
    recoveryFile = sourceFile.makeCopy(recoveryName, folder);
    if (recoveryFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan pemulihan bukan Google Spreadsheet.');
    }

    const recoveredSpreadsheet = SpreadsheetApp.openById(recoveryFile.getId());
    const recoveryValidation = validateDatabaseSpreadsheet_(recoveredSpreadsheet);
    if (!recoveryValidation.valid) {
      throw new Error('Validasi salinan pemulihan gagal. Sheet hilang: ' + recoveryValidation.missingSheets.join(', ') + '; skema tidak valid: ' + recoveryValidation.invalidSheets.join(', ') + '.');
    }
    const recoveryComparison = compareDatabaseSpreadsheetSnapshots_(SpreadsheetApp.openById(sourceId), recoveredSpreadsheet);
    if (!recoveryComparison.valid) throw new Error('Salinan pemulihan berbeda dari backup sumber: ' + recoveryComparison.mismatches.join('; '));

    const logSheet = getSheet_('backup_logs');
    logSheet.appendRow([Utilities.getUuid(), new Date().toISOString(), recoveryFile.getId(), recoveryName, 'RECOVERY_COPY_VERIFIED', 'SCRIPT', 'Salinan pemulihan diverifikasi; database aktif tidak diubah. Sumber backup: ' + sourceId]);
    SpreadsheetApp.flush();
    return {
      success: true,
      fileId: recoveryFile.getId(),
      fileName: recoveryName,
      url: 'https://docs.google.com/spreadsheets/d/' + recoveryFile.getId() + '/edit',
      liveDatabaseChanged: false
    };
  } catch (error) {
    if (recoveryFile) {
      try { recoveryFile.setTrashed(true); } catch (cleanupError) {
        Logger.log('Salinan pemulihan gagal divalidasi dan tidak dapat dipindahkan ke sampah: ' + recoveryFile.getId());
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Install or replace the daily 02:00 backup trigger.
 * The hour uses the Apps Script project's configured timezone.
 */
function installDailyDatabaseBackupTrigger() {
  const handler = 'createDatabaseBackup';
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === handler) ScriptApp.deleteTrigger(trigger);
  });
  const trigger = ScriptApp.newTrigger(handler).timeBased().everyDays(1).atHour(2).create();
  Logger.log('Backup harian HDOS terpasang pada pukul 02:00 timezone project. Trigger: ' + trigger.getUniqueId());
  return trigger.getUniqueId();
}

/**
 * Jalankan fungsi ini secara manual dari editor Apps Script satu kali
 * untuk memunculkan dialog otorisasi Google Drive bagi pemilik/deployer script.
 */
function authorizeRepositoryDriveAccess() {
  var folderName = 'CGG HDOS Repository';
  var folders = DriveApp.getFoldersByName(folderName);
  var props = PropertiesService.getScriptProperties();
  var configuredId = props.getProperty('HDOS_REPOSITORY_FOLDER_ID');
  if (configuredId) {
    var configuredFolder = DriveApp.getFolderById(configuredId);
    Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + configuredFolder.getId());
    return configuredFolder.getId();
  }
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
  props.setProperty('HDOS_REPOSITORY_FOLDER_ID', folder.getId());
  Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + folder.getId());
  return folder.getId();
}, 'i')).test(evidenceFile.getMimeType())) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
    } catch (evidenceError) {
      return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum mengajukan PICA.');
    }
    requestedPayload.submittedAt = new Date().toISOString();
    requestedPayload.closeRequestedAt = requestedPayload.submittedAt;
    requestedPayload.rejectionReason = '';
  }

  if (nextStatus === 'CLOSED' && oldStatus !== 'CLOSED') {
    if (!isFinalPicaCloser) return error_(403, 'Penutupan akhir PICA hanya dapat dilakukan SPV HSE yang telah diverifikasi.');
    // Admin CGG has an explicit emergency/administrative close override in the UI.
    // Keep the normal PIC -> WAITING_HSE -> two approvals path mandatory for SPV HSE,
    // but do not reject the documented Admin CGG direct-close workflow.
    if (!isAdmin && oldStatus !== 'WAITING_HSE') return error_(409, 'PICA belum diajukan PIC untuk validasi HSE.');
    if (isAdmin) {
      if (!['OPEN', 'PROGRESS', 'WAITING_HSE'].includes(oldStatus)) return error_(409, 'Status PICA tidak dapat ditutup langsung oleh Admin CGG.');
      if (!String(requestedPayload.correctiveAction || existingRecord.correctiveAction || '').trim()) return error_(400, 'Admin wajib mengisi tindakan perbaikan sebelum menutup PICA.');
      if (String(existingRecord.source || '').trim().toUpperCase() === 'HAZARD' && !String(requestedPayload.closureMethod || existingRecord.closureMethod || '').trim()) return error_(400, 'Admin wajib mengisi metode penutupan Hazard.');
      const evidenceFileId = String(requestedPayload.evidencePhotoFileId || existingRecord.evidencePhotoFileId || '').trim();
      const evidenceUrl = String(requestedPayload.evidencePhotoUrl || existingRecord.evidencePhotoUrl || '').trim();
      if (!evidenceFileId || !evidenceUrl) return error_(400, 'Admin wajib melampirkan foto bukti penyelesaian.');
      try {
        const evidenceFile = DriveApp.getFileById(evidenceFileId);
        const companyCode = String(existingRecord.companyCode || user.companyCode || 'CGG').trim().toUpperCase();
        const folderKey = 'HDOS_PHOTO_FOLDER_' + companyCode.replace(/[^A-Z0-9_-]/g, '_');
        const expectedFolderId = PropertiesService.getScriptProperties().getProperty(folderKey);
        let belongsToTenantFolder = false;
        const parents = evidenceFile.getParents();
        while (parents.hasNext()) if (parents.next().getId() === expectedFolderId) belongsToTenantFolder = true;
        if (!expectedFolderId || !belongsToTenantFolder || evidenceFile.getUrl() !== evidenceUrl || !/^image\\/(jpeg|png|webp)$/i.test(evidenceFile.getMimeType())) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
      } catch (evidenceError) {
        return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum menutup PICA.');
      }
    }
    const approvalStages = existingRecord.approvalStages || {};
    if (!isAdmin && (approvalStages.foreman !== true || approvalStages.spvHse !== true)) {
      return error_(409, 'Penutupan PICA memerlukan persetujuan Foreman Safety dan SPV HSE secara berurutan.');
    }
    requestedPayload.hseValidatedBy = String(user.displayName || user.email || '');
    requestedPayload.hseValidatedRole = isAdmin ? 'Admin CGG' : 'SPV HSE';
    requestedPayload.hseValidatedByUserId = String(user.id || '').trim();
    requestedPayload.hseValidatedByEmail = String(user.email || '').trim().toLowerCase();
    requestedPayload.adminOverride = isAdmin;
    requestedPayload.hseValidatedAt = new Date().toISOString();
    requestedPayload.completionDate = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
  }

  if (nextStatus === 'PROGRESS' && oldStatus === 'WAITING_HSE') {
    const approvalStages = existingRecord.approvalStages || {};
    if (approvalStages.foreman === true || approvalStages.spvHse === true) {
      return error_(409, 'PICA tidak dapat dikembalikan setelah proses persetujuan dimulai.');
    }
    if (!isHSEValidator) return error_(403, 'Hanya Foreman Safety atau SPV HSE yang dapat mengembalikan PICA kepada PIC.');
    if (!String(requestedPayload.rejectionReason || '').trim()) return error_(400, 'Alasan pengembalian wajib diisi.');
  }

  if (nextStatus !== oldStatus && ['OPEN', 'PROGRESS', 'WAITING_HSE', 'CLOSED', 'OVERDUE'].indexOf(nextStatus) === -1) {
    return error_(400, 'Status PICA tidak valid.');
  }
  return null;
}

function createSessionResponse_(user) {
  if (!isUserCompanyActive_(user)) return error_(403, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const sessionUser = { id: user.id, email: user.email, displayName: user.displayName, roles: user.roles, status: user.status, companyCode: user.companyCode || '', parentCompanyCode: user.parentCompanyCode || '', position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || '' };
  const sessionRecord = Object.assign({}, sessionUser, {
    issuedAt: Date.now(),
    expiresAt: Date.now() + (CONFIG.SESSION_TTL * 1000)
  });
  PropertiesService.getScriptProperties().setProperty('session:' + token, JSON.stringify(sessionRecord));
  CacheService.getScriptCache().put('session:' + token, JSON.stringify(sessionRecord), CONFIG.SESSION_TTL);
  return success_({ token: token, user: publicUser_(sessionUser) });
}

function passwordHash_(password, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(password), Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes);
}

// Compare fixed-format password hashes without stopping at the first differing character.
// This reduces timing leakage during hash verification; it does not replace a slow password KDF.
function constantTimeStringEquals_(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  const maxLength = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;
  for (let i = 0; i < maxLength; i++) {
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return difference === 0;
}

function migrateLegacyPassword_(user, password) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(user.id)) {
      const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
      sheet.getRange(i + 1, 3).setValue('');
      sheet.getRange(i + 1, 7, 1, 2).setValues([[passwordHash_(password, salt), salt]]);
      user.password = '';
      user.passwordHash = passwordHash_(password, salt);
      user.passwordSalt = salt;
      break;
    }
  }
}

function setGoogleSubject_(userId, subject) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(userId)) { sheet.getRange(i + 1, 9).setValue(subject); return; }
}

function isAdminCGG_(user) {
  // KTT is a technical role, never an administrator role. Only explicit Admin CGG grants administration.
  return Boolean(user && user.roles && user.roles.indexOf('Admin CGG') !== -1);
}

function isCompanyAdmin_(user) {
  return Boolean(user && user.roles && user.roles.indexOf('Company Admin') !== -1);
}

function canPublishForms_(user) {
  return isAdminCGG_(user) || isCompanyAdmin_(user);
}



function isReadOnlyController_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function isCompanyScopedRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) >= 0; });
}

function canManageCompany_(actor, targetCompanyCode) {
  if (isAdminCGG_(actor)) return true;
  if (!isCompanyAdmin_(actor)) return false;
  const ownCode = String(actor.companyCode || '').trim().toUpperCase();
  const targetCode = String(targetCompanyCode || '').trim().toUpperCase();
  if (!ownCode || !targetCode) return false;
  if (ownCode === 'CGG' && targetCode === 'CGG') return true;
  const ownCompany = findCompanyRegistry_(ownCode);
  if (!ownCompany || ownCompany.status !== 'ACTIVE') return false;
  if (ownCode === targetCode) return true;
  const targetCompany = findCompanyRegistry_(targetCode);
  return Boolean(ownCompany.role === 'Contractor' && targetCompany && targetCompany.status === 'ACTIVE' && targetCompany.role === 'Subkon' && targetCompany.parentCompanyCode === ownCode);
}

function listPublicUsers_() {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  return rows.slice(1).filter(row => row[0]).map(row => ({
    id: String(row[0]), email: String(row[1] || ''), displayName: String(row[3] || ''),
    roles: [String(row[4] || 'Subkon')], status: String(row[5] || 'INACTIVE'),
    companyCode: String(row[9] || ''), parentCompanyCode: String(row[10] || ''),
    position: String(row[11] || ''), department: String(row[12] || ''), section: String(row[13] || ''), roleVerified: String(row[14] || '').toUpperCase() === 'TRUE' || row[14] === true, requestedLevel: String(row[15] || '')
  }));
}

function createManagedUser_(payload, actor) {
  const input = isObject_(payload) ? payload : {};
  const displayName = String(input.displayName || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const role = String(input.role || 'Employee');
  const companyCode = String(input.companyCode || actor.companyCode || '').trim().toUpperCase();
  const isCGG = isAdminCGG_(actor);
  const isCGGCompanyAdmin = isCompanyAdmin_(actor) && String(actor.companyCode || '').trim().toUpperCase() === 'CGG' && companyCode === 'CGG';
  const canManageCGGUsers = isCGG || isCGGCompanyAdmin;
  const isInternalCGG = companyCode === 'CGG' && canManageCGGUsers;
  const company = companyCode && !isInternalCGG ? findCompanyRegistry_(companyCode) : null;
  const parentCompanyCode = company && company.role === 'Subkon' ? company.parentCompanyCode : '';
  const companyAdminRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const seniorRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  if (displayName.length < 2) return error_(400, 'Nama karyawan minimal 2 karakter.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error_(400, 'Format email tidak valid.');
  if (password.length < 12) return error_(400, 'Password minimal 12 karakter.');
  if ((canManageCGGUsers && cggRoles.indexOf(role) === -1) || (!canManageCGGUsers && companyAdminRoles.indexOf(role) === -1)) return error_(403, 'Jenis akun tidak diizinkan untuk peran Anda. Admin hanya dapat mendaftarkan akun sesuai cakupan perusahaannya.');
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  if (findUserByEmail_(email)) return error_(409, 'Email sudah terdaftar.');
  if (isInternalCGG) {
    // Internal CGG personnel may use their verified Google/Gmail account.
    // Privileged access still requires server-side role verification.
  } else {
    if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan harus terdaftar aktif pada master perusahaan.');
    if (!isCGG && !canManageCompany_(actor, companyCode)) return error_(403, 'Admin Perusahaan hanya dapat membuat akun dalam cakupan perusahaan sendiri dan subkon yang terdaftar di bawahnya.');
    if ((role === 'Contractor' && company.role !== 'Contractor') || (role === 'Subkon' && company.role !== 'Subkon')) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
  }
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  // New elevated roles must be explicitly verified in the Admin CGG verification panel.
  const roleVerified = false;
  const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const user = { id: Utilities.getUuid(), email: email, password: '', displayName: displayName, roles: [role], status: 'ACTIVE', passwordSalt: salt, passwordHash: passwordHash_(password, salt), googleSub: '', companyCode: isInternalCGG ? 'CGG' : companyCode, parentCompanyCode: parentCompanyCode, position: String(input.position || role).trim(), department: String(input.department || '').trim(), section: String(input.section || '').trim(), roleVerified: roleVerified };
  const userRow = [user.id, user.email, '', user.displayName, role, 'ACTIVE', user.passwordHash, user.passwordSalt, '', user.companyCode, user.parentCompanyCode, user.position, user.department, user.section, roleVerified];
  if (!appendUniqueUser_(email, userRow)) return error_(409, 'Email sudah terdaftar.');
  logAudit_(actor, 'USER_CREATED_' + role.toUpperCase().replace(/ /g, '_'), 'users', user.id, { targetEmail: user.email, role: role, companyCode: user.companyCode, status: 'ACTIVE', roleVerified: roleVerified });
  return success_(publicUser_(user));
}


function revokeUserSessions_(userId) {
  const properties = PropertiesService.getScriptProperties();
  const allProperties = properties.getProperties();
  const cache = CacheService.getScriptCache();
  let revokedCount = 0;
  Object.keys(allProperties).forEach(function(key) {
    if (key.indexOf('session:') !== 0) return;
    let session = null;
    try { session = JSON.parse(allProperties[key]); } catch (err) { session = null; }
    if (session && String(session.id || '') === String(userId)) {
      properties.deleteProperty(key);
      cache.remove(key);
      revokedCount += 1;
    }
  });
  return revokedCount;
}

function isRoleAllowedForCompany_(role, companyCode, companyRole) {
  const code = String(companyCode || '').trim().toUpperCase();
  const assignedRole = String(role || '').trim();
  if (!code || !assignedRole) return false;
  if (assignedRole === 'Admin CGG') return false; // Bootstrap/admin promotion is a separate controlled process.
  if (code === 'CGG') {
    const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
    return cggRoles.indexOf(assignedRole) >= 0;
  }
  if (assignedRole === 'Company Admin') return false;
  if (assignedRole === 'Contractor') return companyRole === 'Contractor';
  if (assignedRole === 'Subkon') return companyRole === 'Subkon';
  const contractorRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  return (companyRole === 'Contractor' || companyRole === 'Subkon') && contractorRoles.indexOf(assignedRole) >= 0;
}

function updateUserAccessCore_(userId, payload, actor, auditOut) {
  const input = isObject_(payload) ? payload : {};
  const allowedRoles = ['Company Admin', 'Contractor', 'Subkon', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const role = input.role === undefined ? null : String(input.role);
  const status = input.status === undefined ? null : String(input.status).toUpperCase();
  const companyCode = input.companyCode === undefined ? null : String(input.companyCode || '').trim().toUpperCase();
  const parentCompanyCode = input.parentCompanyCode === undefined ? null : String(input.parentCompanyCode || '').trim().toUpperCase();
  const hasVerificationUpdate = Object.prototype.hasOwnProperty.call(input, 'roleVerified');
  if (!isAdminCGG_(actor) && hasVerificationUpdate) return error_(403, 'Hanya Admin CGG yang dapat memverifikasi jabatan.');
  if (hasVerificationUpdate && typeof input.roleVerified !== 'boolean') return error_(400, 'roleVerified harus berupa boolean.');
  if (role !== null && allowedRoles.indexOf(role) === -1) return error_(400, 'Jenis akun tidak valid.');
  if (!isAdminCGG_(actor) && (companyCode !== null || parentCompanyCode !== null)) return error_(403, 'Admin Perusahaan tidak dapat mengubah relasi perusahaan akun.');
  const companyAdminAssignableRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  if (!isAdminCGG_(actor) && role !== null && (!isCompanyAdmin_(actor) || companyAdminAssignableRoles.indexOf(role) === -1)) return error_(403, 'Admin Perusahaan hanya dapat menetapkan jabatan operasional dalam cakupan perusahaannya.');
  if (status !== null && ['ACTIVE', 'INACTIVE'].indexOf(status) === -1) return error_(400, 'Status akun tidak valid.');
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) !== String(userId)) continue;
    const previousRole = String(rows[i][4] || 'Employee');
    const previousStatus = String(rows[i][5] || 'ACTIVE');
    const previousCompanyCode = String(rows[i][9] || '').trim().toUpperCase();
    const previousRoleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    const nextRole = role || previousRole;
    const existingCompanyCode = previousCompanyCode;
    if (!isAdminCGG_(actor) && (!canManageCompany_(actor, existingCompanyCode) || String(rows[i][4] || '') === 'Company Admin')) return error_(403, 'Admin Perusahaan tidak dapat mengelola akun di luar cakupannya atau mengubah Admin Perusahaan.');
    const nextCompany = companyCode === null ? String(rows[i][9] || '') : companyCode;
    const nextParent = parentCompanyCode === null ? String(rows[i][10] || '') : parentCompanyCode;
    const nextCompanyRegistry = nextCompany === 'CGG' ? null : findCompanyRegistry_(nextCompany);
    const effectiveCompanyRole = nextCompany === 'CGG' ? 'CGG' : (nextCompanyRegistry && nextCompanyRegistry.role);
    const isExistingAdminAccount = nextRole === 'Admin CGG' && previousRole === 'Admin CGG' && isAdminCGG_(actor);
    if (!isExistingAdminAccount && !isRoleAllowedForCompany_(nextRole, nextCompany, effectiveCompanyRole)) {
      return error_(403, 'Jabatan tidak sesuai dengan kategori perusahaan. KTT/PM dan Admin Perusahaan hanya untuk CGG; PJO dan jabatan operasional mengikuti master Contractor/Subkon.');
    }
    if (role !== null || companyCode !== null || parentCompanyCode !== null) {
      if (nextCompany !== 'CGG') {
        if (!nextCompany) return error_(400, 'Kode perusahaan wajib untuk akun perusahaan.');
        const company = findCompanyRegistry_(nextCompany);
        if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan tidak terdaftar aktif pada master perusahaan.');
        if (['Contractor', 'Subkon'].indexOf(nextRole) >= 0 && company.role !== nextRole) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
        if (company.role === 'Subkon') {
          const parent = findCompanyRegistry_(company.parentCompanyCode);
          if (!parent || parent.status !== 'ACTIVE' || parent.role !== 'Contractor') return error_(400, 'Relasi Contractor induk pada master perusahaan tidak valid.');
        }
      } else if (!isAdminCGG_(actor)) {
        return error_(403, 'Hanya Admin CGG yang dapat menetapkan akun internal CGG.');
      }
    }
    const storedCompanyCode = nextRole === 'Admin CGG' ? '' : nextCompany;
    const nextCompanyRecord = storedCompanyCode && storedCompanyCode !== 'CGG' ? findCompanyRegistry_(storedCompanyCode) : null;
    const storedParentCode = nextRole === 'Admin CGG' ? '' : (nextCompanyRecord ? nextCompanyRecord.parentCompanyCode : '');
    let roleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    if (role !== null && role !== String(rows[i][4] || '')) roleVerified = false;
    if (hasVerificationUpdate) roleVerified = input.roleVerified;
    if (roleVerified && ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'].indexOf(nextRole) === -1) roleVerified = false;
    const position = input.position === undefined ? String(rows[i][11] || '') : String(input.position || '').trim();
    if (input.position !== undefined && !isAdminCGG_(actor) && !isCompanyAdmin_(actor)) return error_(403, 'Hanya Admin CGG atau Admin Perusahaan yang dapat menetapkan jabatan dalam cakupannya.');
    sheet.getRange(i + 1, 5).setValue(nextRole);
    if (status !== null) sheet.getRange(i + 1, 6).setValue(status);
    sheet.getRange(i + 1, 10, 1, 2).setValues([[storedCompanyCode, storedParentCode]]);
    sheet.getRange(i + 1, 12).setValue(position);
    sheet.getRange(i + 1, 15).setValue(roleVerified);
    auditOut.push({
      action: hasVerificationUpdate ? (roleVerified ? 'ROLE_VERIFIED' : 'ROLE_VERIFICATION_REVOKED') : 'USER_ACCESS_UPDATED',
      details: {
        roleFrom: previousRole,
        roleTo: nextRole,
        statusFrom: previousStatus,
        statusTo: status || previousStatus,
        companyCodeFrom: previousCompanyCode,
        companyCodeTo: storedCompanyCode,
        roleVerifiedFrom: previousRoleVerified,
        roleVerifiedTo: roleVerified,
        position: position
      }
    });
    return success_({ id: String(rows[i][0]), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [nextRole], status: status || String(rows[i][5] || 'ACTIVE'), companyCode: storedCompanyCode, parentCompanyCode: storedParentCode, position: position, department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: roleVerified });
  }
  return error_(404, 'Akun tidak ditemukan.');
}

function updateUserAccess_(userId, payload, actor) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  const auditOut = [];
  let result;
  try {
    result = updateUserAccessCore_(userId, payload, actor, auditOut);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  // Invalidate every previously issued token for this account after the
  // authoritative user row has been committed. A later reactivation must not
  // resurrect sessions issued before the access change.
  if (result && result.success) revokeUserSessions_(userId);

  // Audit logging acquires the same script lock, so it must run after the
  // user-row transaction releases its lock.
  if (result && result.success && auditOut.length) {
    const audit = auditOut[0];
    logAudit_(actor, audit.action, 'users', userId, audit.details);
  }
  return result;
}

function isOversightRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function getOversightCompanyCodes_() {
  const allowed = {};
  const sheet = getSheet_('companies');
  const rows = sheet.getDataRange().getValues();
  // Oversight scope follows every active Contractor in the approved master,
  // so onboarding a new contractor never requires a source-code change.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Contractor' && status === 'ACTIVE') allowed[code] = true;
  }
  // Include only active subcontracts whose registered parent is an active oversight root.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const parent = String(rows[i][3] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Subkon' && status === 'ACTIVE' && allowed[parent]) allowed[code] = true;
  }
  return allowed;
}

function isRecordVisibleToUser_(record, user) {
  if (!record) return false;
  if (isAdminCGG_(user)) return true;
  if (!isCompanyScopedRole_(user)) return false;
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  const recordCompany = String(record.companyCode || record.contractorCode || record.ownerCompanyCode || '').trim().toUpperCase();
  const recordSubkon = String(record.subcontractorCode || record.subkonCode || '').trim().toUpperCase();
  const recordParent = String(record.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) return false;
  const isCggOversight = isOversightRole_(user) && user.roleVerified === true && ownCompany === 'CGG';

  // Disabled or orphaned companies must lose access even if their user account remains active.
  if (!isCggOversight && ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') return false;
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor') return false;
    }
  }

  // Verified CGG oversight roles share one scope: all active Contractors and their active registered Subkon.
  if (isCggOversight) {
    const allowed = getOversightCompanyCodes_();
    return Boolean(allowed[recordCompany] || allowed[recordSubkon] || allowed[recordParent]);
  }
  // Unverified supervisory accounts behave like crew and remain within their own tenant.

  if (parentCompany) return recordCompany === ownCompany || recordSubkon === ownCompany;
  const ownRegistry = findCompanyRegistry_(ownCompany);
  if (ownRegistry && ownRegistry.role === 'Contractor') {
    return recordCompany === ownCompany || recordSubkon === ownCompany || recordParent === ownCompany;
  }
  return recordCompany === ownCompany || recordSubkon === ownCompany;
}

function requiresRoleVerification_(user) {
  const roles = user && user.roles || [];
  const elevatedRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  return roles.some(function(role) { return elevatedRoles.indexOf(role) !== -1; });
}

function assertVerifiedRole_(user, actionLabel) {
  if (requiresRoleVerification_(user) && user.roleVerified !== true) {
    throw httpError_(403, 'Jabatan belum diverifikasi. Akun hanya dapat menggunakan akses dasar sampai verifikasi disetujui.');
  }
}

function assertTenantOwnershipUnchanged_(existingRecord, requestedPayload, user) {
  if (isAdminCGG_(user)) return;
  const ownershipFields = ['companyCode', 'contractorCode', 'parentCompanyCode', 'subcontractorCode', 'subkonCode', 'ownerCompanyCode'];
  for (let index = 0; index < ownershipFields.length; index++) {
    const field = ownershipFields[index];
    if (!Object.prototype.hasOwnProperty.call(requestedPayload, field)) continue;
    const currentValue = String(existingRecord && existingRecord[field] || '').trim().toUpperCase();
    const requestedValue = String(requestedPayload[field] || '').trim().toUpperCase();
    if (currentValue !== requestedValue) {
      throw httpError_(403, 'Identitas kepemilikan perusahaan pada record tidak dapat diubah melalui proses edit.');
    }
  }
}

function applyRecordScope_(entity, record, user, creating) {
  const roles = user.roles || [];
  if (isAdminCGG_(user)) {
    // Admin CGG has a global administrative role, but new records still need
    // an explicit tenant owner so Drive uploads, PICA validation, and Sheets
    // indexes resolve consistently. Existing record ownership is preserved
    // on UPDATE because this branch only stamps tenant fields on CREATE.
    const adminRecord = Object.assign({}, record);
    if (creating) {
      adminRecord.companyCode = 'CGG';
      adminRecord.parentCompanyCode = '';
      delete adminRecord.contractorCode;
      delete adminRecord.subcontractorCode;
      delete adminRecord.subkonCode;
    }
    return adminRecord;
  }
  if (isReadOnlyController_(user) && user.roleVerified === true) throw httpError_(403, 'Akun pengawas KTT/SPT/SPV/PJO/SPV HSE/Foreman Safety bersifat baca-saja; gunakan alur persetujuan khusus jika tersedia.');
  // Resolve a privileged company role before considering a secondary Employee role.
  // This mirrors the route-level Employee restriction for multi-role accounts.
  const role = isCompanyAdmin_(user) ? 'Company Admin' : String(roles[0] || 'Employee');
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) throw httpError_(403, 'Akun belum dikaitkan ke perusahaan. Hubungi administrator perusahaan.');
  if (ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') throw httpError_(403, 'Perusahaan akun tidak aktif atau tidak terdaftar pada master perusahaan.');
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor' || String(user.parentCompanyCode || '').trim().toUpperCase() !== String(ownRegistry.parentCompanyCode || '').trim().toUpperCase()) {
        throw httpError_(403, 'Relasi perusahaan induk Subkon tidak aktif atau tidak valid.');
      }
    }
  }
  if (requiresRoleVerification_(user) && user.roleVerified !== true && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Jabatan belum diverifikasi. Akses sementara hanya untuk laporan Inspeksi dan Hazard.');
  if (!isCompanyAdmin_(user) && roles.indexOf('Employee') >= 0 && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Akun umum hanya dapat membuat laporan Inspeksi dan Hazard.');
  if (['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) === -1) throw httpError_(403, 'Akses penulisan data ditolak.');
  const next = Object.assign({}, record);
  if (creating) {
    const targetSubkon = String(next.subcontractorCode || next.subkonCode || '').trim().toUpperCase();
    if (parentCompany) {
      if (targetSubkon && targetSubkon !== ownCompany) throw httpError_(403, 'Subkon hanya dapat membuat data untuk perusahaannya sendiri.');
      next.subcontractorCode = ownCompany;
    } else if (targetSubkon) {
      const subkon = findCompanyRegistry_(targetSubkon);
      if (!subkon || subkon.role !== 'Subkon' || subkon.status !== 'ACTIVE' || subkon.parentCompanyCode !== ownCompany) throw httpError_(403, 'Data hanya dapat ditugaskan ke Subkon aktif yang terdaftar di bawah perusahaan ini.');
    }
    next.companyCode = ownCompany;
    next.contractorCode = parentCompany || ownCompany;
    next.parentCompanyCode = parentCompany;
    return next;
  }
  if (!isRecordVisibleToUser_(next, user)) throw httpError_(403, 'Anda tidak memiliki akses untuk mengubah data ini.');
  return next;
}

function findCompanyUser_(companyCode) {
  const rows = getSheet_('users').getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][9] || '').trim().toUpperCase() === String(companyCode).trim().toUpperCase() && String(rows[i][5] || '') === 'ACTIVE') {
      return { id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Subkon')], status: String(rows[i][5] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || '') };
    }
  }
  return null;
}

// ============================================================
// RESPONSE
// ============================================================

function success_(
  data
) {
  return {
    success:
      true,

    data:
      data,

    message:
      '',

    status:
      200,

    timestamp:
      new Date().toISOString()
  };
}


function error_(
  status,
  message
) {
  return {
    success:
      false,

    data:
      null,

    message:
      message instanceof
      Error
        ? String(
            message.message ||
              message
          )
        : String(
            message ||
              'HDOS request failed'
          ),

    status:
      Number(
        status ||
          500
      ),

    timestamp:
      new Date().toISOString()
  };
}


function respond_(
  body
) {
  return ContentService
    .createTextOutput(
      JSON.stringify(
        body
      )
    )
    .setMimeType(
      ContentService
        .MimeType
        .JSON
    );
}


// ============================================================
// REQUEST BODY
// ============================================================

function parseRequestBody_(
  e
) {
  if (
    !e ||
    !e.postData ||
    !e.postData.contents
  ) {
    return {};
  }

  try {
    const body =
      JSON.parse(
        e.postData.contents
      );

    return isObject_(
      body
    )
      ? body
      : {};
  } catch (err) {
    throw new Error(
      'Payload JSON tidak valid'
    );
  }
}


// ============================================================
// USER FUNCTIONS
// ============================================================

function findUserByEmail_(email) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || '').trim().toLowerCase() !== String(email).trim().toLowerCase()) continue;
    return {
      id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), password: String(rows[i][2] || ''),
      displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Employee')], status: String(rows[i][5] || 'INACTIVE'),
      passwordHash: String(rows[i][6] || ''), passwordSalt: String(rows[i][7] || ''), googleSub: String(rows[i][8] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || ''), position: String(rows[i][11] || ''), department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true, requestedLevel: String(rows[i][15] || '')
    };
  }
  return null;
}

function requireAuth_(token) {
  if (!token) throw httpError_(401, 'Unauthorized: Token required');
  const properties = PropertiesService.getScriptProperties();
  // Script Properties are the authoritative session registry. Do not fall
  // back to CacheService: a revoked persistent token must never be revived by
  // a stale cache entry.
  const raw = properties.getProperty('session:' + token);
  if (!raw) {
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Unauthorized: Session invalid. Silakan masuk kembali.');
  }
  let session;
  try {
    session = JSON.parse(raw);
  } catch (error) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Data sesi tidak valid. Silakan masuk kembali.');
  }
  const now = Date.now();
  if (!Number.isFinite(Number(session.expiresAt)) || Number(session.expiresAt) <= now) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Sesi telah kedaluwarsa. Silakan masuk kembali.');
  }
  const current = findUserByEmail_(session.email);
  // Bind every session to the immutable user ID captured at issuance. An email
  // address may be changed or reused; an old token must never authenticate a
  // different account that later receives the same email address.
  if (!current || !session.id || String(current.id) !== String(session.id) || current.status !== 'ACTIVE') {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Akun tidak aktif, berubah, atau tidak ditemukan. Silakan masuk kembali.');
  }
  if (!isUserCompanyActive_(current)) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  }
  // Always trust current role/status from the users sheet, not stale client session data.
  return { id: current.id, email: current.email, displayName: current.displayName, roles: current.roles, status: current.status, companyCode: current.companyCode || '', parentCompanyCode: current.parentCompanyCode || '', position: current.position || '', department: current.department || '', section: current.section || '', roleVerified: current.roleVerified === true };
}

function publicUser_(
  user
) {
  return {
    id:
      user.id,

    email:
      user.email,

    displayName:
      user.displayName,

    roles:
      user.roles,
    status:
      user.status,
    companyCode: user.companyCode || '',
    parentCompanyCode: user.parentCompanyCode || '',
    position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || ''
  };
}


// ============================================================
// SPREADSHEET FUNCTIONS
// ============================================================

function validateDatabaseSpreadsheet_(spreadsheet) {
  if (!spreadsheet) throw new Error('Spreadsheet database tidak tersedia untuk validasi.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const requiredHeaders = Object.assign({}, ENTITY_SCHEMAS, {
    users: ['id', 'email', 'password', 'displayName', 'role', 'status', 'passwordHash', 'passwordSalt', 'googleSub', 'companyCode', 'parentCompanyCode', 'position', 'department', 'section', 'roleVerified', 'requestedLevel'],
    companies: ['companyCode', 'companyName', 'role', 'parentCompanyCode', 'emailDomains', 'autoProvision', 'status', 'passportStatus', 'picName', 'picContact', 'safetyPassportExpiry']
  });
  const missingSheets = [];
  const invalidSheets = [];
  requiredSheets.forEach(function(name) {
    const sheet = spreadsheet.getSheetByName(name);
    if (!sheet) {
      missingSheets.push(name);
      return;
    }
    const expected = requiredHeaders[name] || [];
    if (expected.length === 0) {
      invalidSheets.push(name);
      return;
    }
    const lastColumn = sheet.getLastColumn();
    const headers = lastColumn > 0
      ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
          return String(value || '').trim();
        })
      : [];
    if (expected.some(function(header) { return headers.indexOf(header) < 0; })) {
      invalidSheets.push(name);
    }
  });
  return {
    valid: missingSheets.length === 0 && invalidSheets.length === 0,
    missingSheets: missingSheets,
    invalidSheets: invalidSheets
  };
}


/**
 * Canonicalize Spreadsheet cell values without losing type information.
 * Date values are compared by epoch; strings, numbers, and booleans remain distinct.
 */
function normalizeDatabaseCellForComparison_(value) {
  if (value instanceof Date) return 'date:' + value.getTime();
  if (value === null || value === undefined) return 'null:';
  return typeof value + ':' + String(value);
}

/**
 * Compare the full copied database snapshot with its source in bounded row chunks.
 * This verifies cell contents as well as sheet dimensions and headers, while avoiding
 * one oversized Spreadsheet read for large operational registers.
 */

/**
 * Verify a full Drive copy of a Spreadsheet without requiring HDOS schema
 * readiness. This is used for the mandatory pre-migration backup so that
 * legacy/missing sheets can be preserved before setup() changes anything.
 */
function compareAllSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const mismatches = [];
  const sourceSheets = sourceSpreadsheet.getSheets();
  const copySheets = copySpreadsheet.getSheets();
  const sourceNames = sourceSheets.map(function(sheet) { return sheet.getName(); }).sort();
  const copyNames = copySheets.map(function(sheet) { return sheet.getName(); }).sort();
  if (JSON.stringify(sourceNames) !== JSON.stringify(copyNames)) {
    return { valid: false, mismatches: ['Daftar nama sheet sumber dan salinan berbeda.'] };
  }
  const chunkSize = 500;
  sourceSheets.forEach(function(sourceSheet) {
    const name = sourceSheet.getName();
    const copySheet = copySpreadsheet.getSheetByName(name);
    const sourceRows = sourceSheet.getLastRow();
    const copyRows = copySheet.getLastRow();
    const sourceColumns = sourceSheet.getLastColumn();
    const copyColumns = copySheet.getLastColumn();
    if (sourceRows !== copyRows || sourceColumns !== copyColumns) {
      mismatches.push(name + ': dimensi sumber ' + sourceRows + 'x' + sourceColumns +
        ', salinan ' + copyRows + 'x' + copyColumns);
      return;
    }
    if (sourceRows === 0 || sourceColumns === 0) return;
    for (let startRow = 1; startRow <= sourceRows; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceRows - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceColumns).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyColumns).getValues();
      let different = false;
      for (let row = 0; row < rowCount && !different; row++) {
        for (let column = 0; column < sourceColumns; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            different = true;
            break;
          }
        }
      }
      if (different) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function compareDatabaseSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const mismatches = [];
  const chunkSize = 500;
  requiredSheets.forEach(function(name) {
    const sourceSheet = sourceSpreadsheet.getSheetByName(name);
    const copySheet = copySpreadsheet.getSheetByName(name);
    if (!sourceSheet || !copySheet) {
      mismatches.push(name + ': sheet tidak ditemukan');
      return;
    }
    const sourceLastRow = sourceSheet.getLastRow();
    const copyLastRow = copySheet.getLastRow();
    const sourceLastColumn = sourceSheet.getLastColumn();
    const copyLastColumn = copySheet.getLastColumn();
    if (sourceLastRow !== copyLastRow || sourceLastColumn !== copyLastColumn) {
      mismatches.push(name + ': dimensi sumber ' + sourceLastRow + 'x' + sourceLastColumn +
        ', salinan ' + copyLastRow + 'x' + copyLastColumn);
      return;
    }
    if (sourceLastRow === 0 || sourceLastColumn === 0) return;
    const sourceHeaders = sourceSheet.getRange(1, 1, 1, sourceLastColumn).getValues()[0];
    const copyHeaders = copySheet.getRange(1, 1, 1, copyLastColumn).getValues()[0];
    if (sourceHeaders.length !== copyHeaders.length || sourceHeaders.some(function(value, index) {
      return normalizeDatabaseCellForComparison_(value) !== normalizeDatabaseCellForComparison_(copyHeaders[index]);
    })) {
      mismatches.push(name + ': header berbeda');
      return;
    }

    for (let startRow = 2; startRow <= sourceLastRow; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceLastRow - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceLastColumn).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyLastColumn).getValues();
      let chunkMismatch = false;
      for (let row = 0; row < rowCount && !chunkMismatch; row++) {
        for (let column = 0; column < sourceLastColumn; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            chunkMismatch = true;
            break;
          }
        }
      }
      if (chunkMismatch) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function isAccessibleDatabaseBackupFile_(fileId, backupFolderId) {
  try {
    if (!fileId || !backupFolderId) return false;
    const file = DriveApp.getFileById(String(fileId));
    if (!file || file.getMimeType() !== MimeType.GOOGLE_SHEETS) return false;
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) return true;
    }
  } catch (error) {
    return false;
  }
  return false;
}

function hasRecentSuccessfulDatabaseBackup_(spreadsheet, maxAgeHours, backupFolderId) {
  const sheet = spreadsheet && spreadsheet.getSheetByName('backup_logs');
  if (!sheet) return false;
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const createdAtIndex = headers.indexOf('createdAt');
  const fileIdIndex = headers.indexOf('fileId');
  const statusIndex = headers.indexOf('status');
  if (createdAtIndex < 0 || fileIdIndex < 0 || statusIndex < 0) return false;

  const startRow = Math.max(2, lastRow - 29);
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, lastColumn).getValues();
  const now = Date.now();
  const cutoff = now - Math.max(1, Number(maxAgeHours) || 30) * 60 * 60 * 1000;
  return rows.some(function(row) {
    const timestamp = Date.parse(String(row[createdAtIndex] || ''));
    const fileId = String(row[fileIdIndex] || '').trim();
    return String(row[statusIndex] || '').trim().toUpperCase() === 'SUCCESS' &&
      Number.isFinite(timestamp) && timestamp >= cutoff && timestamp <= now + 5 * 60 * 1000 &&
      isAccessibleDatabaseBackupFile_(fileId, backupFolderId);
  });
}

function getHealthReadiness_() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  const googleOAuthConfigured = Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim());
  if (!spreadsheetId) return error_(503, 'Backend belum siap: Spreadsheet belum dikonfigurasi.');

  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } catch (error) {
    return error_(503, 'Backend belum siap: Spreadsheet tidak dapat diakses.');
  }

  const validation = validateDatabaseSpreadsheet_(spreadsheet);
  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  let backupFolderAccessible = false;
  if (backupFolderId) {
    try {
      const backupFolder = DriveApp.getFolderById(backupFolderId);
      backupFolderAccessible = Boolean(backupFolder && backupFolder.getId() === backupFolderId);
    } catch (backupFolderError) {
      backupFolderAccessible = false;
    }
  }
  let dailyBackupTriggerInstalled = false;
  try {
    dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (triggerError) {
    dailyBackupTriggerInstalled = false;
  }
  const recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  const backupReady = backupFolderAccessible && dailyBackupTriggerInstalled && recentSuccessfulBackup;
  const ready = validation.valid && googleOAuthConfigured && backupReady;
  return success_({
    status: ready ? 'ready' : 'not_ready',
    checks: {
      spreadsheetAccessible: true,
      schemaReady: validation.valid,
      googleOAuthConfigured: googleOAuthConfigured,
      backupFolderAccessible: backupFolderAccessible,
      dailyBackupTriggerInstalled: dailyBackupTriggerInstalled,
      recentSuccessfulBackup: recentSuccessfulBackup,
      backupReady: backupReady,
      missingSheetCount: validation.missingSheets.length,
      invalidSchemaSheetCount: validation.invalidSheets.length
    }
  });
}


/**
 * Read-only administrator diagnostic. Run manually from the Apps Script editor.
 * Reports missing sheet names and readiness flags without exposing IDs, tokens,
 * email domains, or changing the database.
 */

/**
 * One-time administrator workflow for a legacy/incomplete database.
 * Sequence: verified full snapshot -> non-destructive schema reconciliation
 * -> daily backup trigger -> verified post-migration backup -> readiness report.
 * Never clears operational records and never changes registration policy.
 */
function prepareBackendAfterVerifiedBackup() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  if (!spreadsheetId) throw new Error('Isi Script Property HDOS_SPREADSHEET_ID terlebih dahulu.');
  if (!String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()) {
    throw new Error('Isi Script Property GOOGLE_CLIENT_ID sebelum persiapan backend.');
  }

  // The backup routine creates a dedicated folder if none is configured and
  // verifies the entire copied spreadsheet before returning success.
  const preMigrationBackup = createDatabaseBackup();
  if (!preMigrationBackup || preMigrationBackup.success !== true) {
    throw new Error('Backup sebelum migrasi belum terverifikasi; setup dibatalkan.');
  }

  // setup() reconciles sheet/header schemas by field name and preserves
  // unknown columns. It does not clear operational rows or create demo users.
  setup();
  const triggerId = installDailyDatabaseBackupTrigger();

  // Readiness requires a recent successful backup of the post-migration schema.
  const postMigrationBackup = createDatabaseBackup();
  const diagnostic = diagnoseBackendSetup();
  return {
    success: true,
    preMigrationBackup: preMigrationBackup,
    postMigrationBackup: postMigrationBackup,
    dailyBackupTriggerId: triggerId,
    diagnostic: diagnostic,
    note: diagnostic.ready
      ? 'Backend siap menurut pemeriksaan konfigurasi; lanjutkan UAT akun dan modul.'
      : 'Migrasi schema dan backup selesai, tetapi readiness masih memerlukan konfigurasi administrator yang ditampilkan pada diagnostic.'
  };
}

function diagnoseBackendSetup() {
  const properties = PropertiesService.getScriptProperties();
  const report = {
    checkedAt: new Date().toISOString(),
    spreadsheetConfigured: Boolean(String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim()),
    googleOAuthConfigured: Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()),
    missingSheets: [],
    invalidSchemaSheets: [],
    backupFolderAccessible: false,
    dailyBackupTriggerInstalled: false,
    recentSuccessfulBackup: false
  };

  let spreadsheet = null;
  try {
    spreadsheet = getSpreadsheet_();
    const validation = validateDatabaseSpreadsheet_(spreadsheet);
    report.spreadsheetAccessible = true;
    report.missingSheets = validation.missingSheets;
    report.invalidSchemaSheets = validation.invalidSheets;
  } catch (error) {
    report.spreadsheetAccessible = false;
    report.spreadsheetError = String(error && error.message || error);
  }

  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  if (backupFolderId) {
    try {
      const folder = DriveApp.getFolderById(backupFolderId);
      report.backupFolderAccessible = Boolean(folder && folder.getId() === backupFolderId);
    } catch (error) {
      report.backupFolderAccessible = false;
    }
  }

  try {
    report.dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (error) {
    report.dailyBackupTriggerInstalled = false;
  }

  if (spreadsheet && backupFolderId) {
    report.recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  }

  report.backupReady = report.backupFolderAccessible &&
    report.dailyBackupTriggerInstalled && report.recentSuccessfulBackup;
  report.schemaReady = report.spreadsheetAccessible &&
    report.missingSheets.length === 0 && report.invalidSchemaSheets.length === 0;
  report.ready = report.schemaReady && report.googleOAuthConfigured && report.backupReady;

  Logger.log('HDOS BACKEND DIAGNOSTIC: ' + JSON.stringify(report, null, 2));
  return report;
}

function getSpreadsheet_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error('Script Property HDOS_SPREADSHEET_ID belum dikonfigurasi.');
  return SpreadsheetApp.openById(spreadsheetId);
}


function getSheet_(
  name
) {
  const spreadsheet = getSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet && ENTITY_SCHEMAS[name]) {
    sheet = spreadsheet.insertSheet(name);
    sheet.getRange(1, 1, 1, ENTITY_SCHEMAS[name].length).setValues([ENTITY_SCHEMAS[name]]);
    sheet.setFrozenRows(1);
  }
  if (!sheet) throw new Error('Sheet tidak ditemukan: ' + name);
  return sheet;
}


// ============================================================
// CRUD — READ ALL
// ============================================================

function readRecentAuditLogs_(limit) {
  const sheet = getSheet_('audit_logs');
  const lastRow = sheet.getLastRow();
  const columnCount = sheet.getLastColumn();
  if (lastRow < 2 || columnCount < 1) return [];
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 500));
  const startRow = Math.max(2, lastRow - safeLimit + 1);
  const values = sheet.getRange(startRow, 1, lastRow - startRow + 1, columnCount).getValues();
  return values.filter(function(row) {
    return row[0] !== '' && row[0] !== null && row[0] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  }).reverse();
}


function readAll_(
  entity
) {
  const sheet = getSheet_(entity);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return [];

  // Read the register in one Spreadsheet request. The former row-by-row
  // getRange calls scaled poorly and could time out as operational records grew.
  const values = sheet.getRange(1, 1, lastRow, columnCount).getValues();
  const headers = values[0].map(function(value) {
    return String(value || '').trim();
  });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');

  // Locate records by the header name, not by column A. Some existing HDOS
  // workbooks have a blank leading column, which otherwise hides every row.
  return values.slice(1).filter(function(row) {
    return row[idIndex] !== '' && row[idIndex] !== null && row[idIndex] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  });
}


// ============================================================
// CRUD — READ ONE
// ============================================================

function readOne_(
  entity,
  id
) {
  const sheet =
    getSheet_(
      entity
    );

  const rowNumber =
    findRecordRow_(
      sheet,
      id
    );

  if (!rowNumber) {
    throw httpError_(
      404,
      'Record not found'
    );
  }

  return parseRow_(
    sheet,
    rowNumber
  );
}


// ============================================================
// CRUD — CREATE
// ============================================================

function normalizeCreateValue_(value) {
  if (Array.isArray(value)) return value.map(normalizeCreateValue_);
  if (value && typeof value === 'object') {
    const normalized = {};
    Object.keys(value).sort().forEach(function(key) {
      normalized[key] = normalizeCreateValue_(value[key]);
    });
    return normalized;
  }
  return value;
}

function createPayloadFingerprint_(payload) {
  const canonical = JSON.stringify(normalizeCreateValue_(payload || {}));
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    canonical,
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(digest);
}

function isSameCreatePayload_(existing, payload) {
  // New records retain the original CREATE fingerprint. This remains stable
  // even after later UPDATE operations change the live operational fields.
  if (existing && existing._createFingerprint) {
    return existing._createFingerprint === createPayloadFingerprint_(payload);
  }

  // Backward compatibility for records created before fingerprints existed.
  return Object.keys(payload || {}).every(function(key) {
    return JSON.stringify(normalizeCreateValue_(existing[key])) ===
      JSON.stringify(normalizeCreateValue_(payload[key]));
  });
}

function getExistingRecordForCreate_(sheet, id, user, payload) {
  const rowNumber = findRecordRow_(sheet, id);
  if (!rowNumber) return null;
  const existing = parseRow_(sheet, rowNumber);
  if (!isAdminCGG_(user) && !isRecordVisibleToUser_(existing, user)) {
    throw httpError_(403, 'ID record sudah digunakan di luar cakupan perusahaan Anda.');
  }
  if (payload && !isSameCreatePayload_(existing, payload)) {
    throw httpError_(409, 'ID record sudah pernah digunakan untuk data yang berbeda. Periksa antrean dan buat laporan baru jika memang merupakan kejadian berbeda.');
  }
  return existing;
}

function createRecord_(
  entity,
  payload,
  user
) {
  const sheet =
    getSheet_(
      entity
    );

  const safePayload =
    isObject_(
      payload
    )
      ? payload
      : {};

  const now =
    new Date().toISOString();


  // ----------------------------------------------------------
  // PRESERVE LOCAL ID
  // ----------------------------------------------------------

  const id =
    typeof safePayload.id ===
      'string' &&
    safePayload.id.trim()
      ? safePayload.id.trim()
      : Utilities.getUuid();


  // ----------------------------------------------------------
  // IDEMPOTENCY
  // ----------------------------------------------------------

  const existing = getExistingRecordForCreate_(sheet, id, user, safePayload);
  if (existing) {
    // Complete the CREATE audit if the original request committed its record
    // but failed before the audit append/response completed.
    logAudit_(user, 'CREATE', entity, id, { code: existing.code }, 'CREATE:' + entity + ':' + id);
    return existing;
  }


  // ----------------------------------------------------------
  // TIMESTAMP
  // ----------------------------------------------------------

  const createdAt =
    typeof safePayload.createdAt ===
        'string' &&
      safePayload.createdAt
      ? safePayload.createdAt
      : now;

  const updatedAt =
    typeof safePayload.updatedAt ===
        'string' &&
      safePayload.updatedAt
      ? safePayload.updatedAt
      : now;


  // ----------------------------------------------------------
  // SCHEMA
  // ----------------------------------------------------------

  const headers =
    ENTITY_SCHEMAS[
      entity
    ];

  if (!headers) {
    throw new Error(
      'Schema entity tidak ditemukan: ' +
        entity
    );
  }


  // ----------------------------------------------------------
  // LOCK CONCURRENT CREATE
  // ----------------------------------------------------------

  const lock =
    LockService
      .getScriptLock();

  let item;

  lock.waitLock(
    10000
  );

  try {

    // Recheck after lock to prevent duplicate records and duplicate
    // human-readable codes when two devices create records concurrently.
    const duplicate = getExistingRecordForCreate_(sheet, id, user, safePayload);
    if (duplicate) return duplicate;

    // Allocate a monotonic per-entity/year sequence while holding the
    // Script Lock. The sequence is derived from existing codes, not row
    // positions, so deleting a trailing row cannot recycle an issued code.
    const suppliedCode = typeof safePayload.code === 'string' ? safePayload.code.trim() : '';
    const code = suppliedCode || buildEntityCode_(entity, sheet);
    if (isEntityCodeInUse_(sheet, code)) {
      throw httpError_(409, 'Nomor register ' + code + ' sudah digunakan. Muat ulang data dan coba kembali.');
    }

    // Canonical item is assembled inside the same critical section as
    // the duplicate check and append.
    item = Object.assign({}, safePayload, {
      id: id,
      _createFingerprint: createPayloadFingerprint_(safePayload),
      code: code,
      createdAt: createdAt,
      updatedAt: updatedAt,
      status: safePayload.status || 'OPEN'
    });

    sheet.appendRow(
      buildEntityRow_(
        entity,
        item,
        headers
      )
    );

    SpreadsheetApp.flush();

  } finally {
    lock.releaseLock();
  }


  // ----------------------------------------------------------
  // AUDIT
  // ----------------------------------------------------------

  logAudit_(
    user,
    'CREATE',
    entity,
    id,
    { code: item.code },
    'CREATE:' + entity + ':' + id
  );

  return item;
}


// ============================================================
// CRUD — UPDATE
// ============================================================

function isExpectedPicaStateCurrent_(current, expected) {
  if (!expected) return true;
  const currentStages = current && current.approvalStages || {};
  const expectedStages = expected.approvalStages || {};
  return String(current && current.status || '').toUpperCase() === String(expected.status || '').toUpperCase() &&
    ['foreman', 'spvHse', 'ktt'].every(function(stage) {
      return (currentStages[stage] === true) === (expectedStages[stage] === true);
    });
}

function isExpectedRecordVersionCurrent_(current, expectedUpdatedAt) {
  if (expectedUpdatedAt === null || expectedUpdatedAt === undefined || expectedUpdatedAt === '') return true;
  return String(current && current.updatedAt || '') === String(expectedUpdatedAt);
}

function areUpdateValuesEqual_(left, right) {
  if (left === right) return true;
  if (left === null || right === null || left === undefined || right === undefined) return left === right;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++) {
      if (!areUpdateValuesEqual_(left[index], right[index])) return false;
    }
    return true;
  }
  if (typeof left === 'object' || typeof right === 'object') {
    if (typeof left !== 'object' || typeof right !== 'object') return false;
    // Update payloads may intentionally contain partial nested objects
    // (for example riskMatrix or approvalStages, which the API merges).
    // Treat the payload as applied when every submitted nested key matches
    // the persisted record; unrelated server-side nested keys may remain.
    const expectedKeys = Object.keys(right);
    for (let index = 0; index < expectedKeys.length; index++) {
      const key = expectedKeys[index];
      if (!Object.prototype.hasOwnProperty.call(left, key) ||
          !areUpdateValuesEqual_(left[key], right[key])) return false;
    }
    return true;
  }
  return false;
}

function isUpdatePayloadAlreadyApplied_(current, payload) {
  if (!current || !isObject_(payload)) return false;
  const keys = Object.keys(payload).filter(function(key) {
    // updatedAt is deliberately changed by the server after each successful write.
    return key !== 'updatedAt';
  });
  if (keys.length === 0) return false;
  return keys.every(function(key) {
    return areUpdateValuesEqual_(current[key], payload[key]);
  });
}

function updateRecord_(
  entity,
  id,
  payload,
  user,
  auditDetails,
  expectedPicaState,
  expectedRecordUpdatedAt
) {
  const sheet = getSheet_(entity);
  const headers = ENTITY_SCHEMAS[entity];
  if (!headers) throw new Error('Schema entity tidak ditemukan: ' + entity);
  const safePayload = isObject_(payload) ? payload : {};
  const lock = LockService.getScriptLock();
  let item;
  let replayedUpdate = false;
  let linkedHazardUpdate = null;
  let linkedHazardRollback = null;

  lock.waitLock(10000);
  try {
    const rowNumber = findRecordRow_(sheet, id);
    if (!rowNumber) throw httpError_(404, 'Record not found');
    const old = parseRow_(sheet, rowNumber);

    const recordVersionCurrent = isExpectedRecordVersionCurrent_(old, expectedRecordUpdatedAt);
    replayedUpdate = !recordVersionCurrent && isUpdatePayloadAlreadyApplied_(old, safePayload);

    // A successful update may reach the Spreadsheet while its response is lost.
    // When the same queued payload is replayed against the newer version, accept
    // it as already applied instead of converting a successful write into 409.
    if (replayedUpdate) {
      item = old;
    } else {
      // Reject PICA writes validated against a stale approval state.
      if (entity === 'picas' && !isExpectedPicaStateCurrent_(old, expectedPicaState)) {
        throw httpError_(409, 'PICA telah diperbarui oleh pengguna lain. Muat ulang data sebelum melanjutkan persetujuan.');
      }

      // Reject stale edits for every operational entity, not only PICA approvals.
      if (!recordVersionCurrent) {
        throw httpError_(409, 'Data telah diperbarui oleh pengguna lain. Muat ulang data sebelum menyimpan perubahan.');
      }

      item = Object.assign({}, old, safePayload, {
        id: String(id),
        code: old.code,
        createdAt: old.createdAt,
        updatedAt: new Date().toISOString(),
        // The original CREATE fingerprint is server-owned immutable metadata.
        // Never accept a client-supplied replacement during a later UPDATE.
        _createFingerprint: old._createFingerprint
      });

      if (entity === 'hazards' && safePayload.riskMatrix && isObject_(safePayload.riskMatrix)) {
        item.riskMatrix = Object.assign({}, old.riskMatrix || {}, safePayload.riskMatrix);
      }

      if (entity === 'picas' && safePayload.approvalStages && isObject_(safePayload.approvalStages)) {
        item.approvalStages = Object.assign({}, old.approvalStages || {}, safePayload.approvalStages);
      }

      const oldPicaRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
      try {
        sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
          buildEntityRow_(entity, item, headers)
        ]);
        // A Hazard-origin PICA and its source Hazard form one logical closure.
        // Keep a rollback snapshot so a failed flush cannot leave only one side closed.
        if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
            String(old.status || '').toUpperCase() !== 'CLOSED') {
          linkedHazardRollback = {};
          linkedHazardUpdate = syncHazardClosedFromPica_(item, linkedHazardRollback);
        }
        SpreadsheetApp.flush();
      } catch (writeError) {
        let rollbackError = null;
        try {
          if (linkedHazardRollback && linkedHazardRollback.sheet && linkedHazardRollback.rowNumber &&
              linkedHazardRollback.previousRowValues) {
            linkedHazardRollback.sheet.getRange(
              linkedHazardRollback.rowNumber, 1, 1, linkedHazardRollback.previousRowValues.length
            ).setValues([linkedHazardRollback.previousRowValues]);
          }
          sheet.getRange(rowNumber, 1, 1, headers.length).setValues([oldPicaRowValues]);
          SpreadsheetApp.flush();
        } catch (errorDuringRollback) {
          rollbackError = errorDuringRollback;
        }
        if (rollbackError) {
          throw new Error('Penutupan PICA/Hazard gagal dan rollback tidak tuntas: ' +
            String(rollbackError && rollbackError.message || rollbackError) +
            '. Kesalahan awal: ' + String(writeError && writeError.message || writeError));
        }
        throw writeError;
      }
    }
  } finally {
    lock.releaseLock();
  }

  // Always attempt the same version-scoped audit event, including on replay.
  // If an earlier audit append failed, the retry completes it; if it succeeded,
  // deterministic event identity prevents a duplicate row.
  const updateAuditKey = 'UPDATE:' + entity + ':' + id + ':' + String(item.updatedAt || '');
  logAudit_(user, 'UPDATE', entity, id, auditDetails, updateAuditKey);
  if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
      String(item.source || '').trim().toUpperCase() === 'HAZARD') {
    const hazard = linkedHazardUpdate || findLinkedHazardForPica_(item);
    if (hazard) {
      logAudit_(user, 'AUTO_CLOSE_FROM_PICA', 'hazards', hazard.id, {
        hazardCode: hazard.code,
        sourcePicaCode: item.code,
        reason: 'PICA telah ditutup setelah persetujuan Foreman Safety dan SPV HSE.'
      }, 'AUTO_CLOSE_FROM_PICA:' + id + ':' + String(item.updatedAt || ''));
    }
  }
  return item;
}

/**
 * Closes the Hazard register record linked to a successfully closed Hazard-origin PICA.
 * Matching is tenant-scoped and performed while updateRecord_ holds the script lock.
 */
function findLinkedHazardForPica_(pica) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) return null;
  const sheet = getSheet_('hazards');
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() === sourceRefCode &&
        String(hazard.companyCode || '').trim().toUpperCase() === companyCode) return hazard;
  }
  return null;
}

function syncHazardClosedFromPica_(pica, rollbackContext) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) throw new Error('Referensi Hazard dan perusahaan pada PICA wajib tersedia untuk penutupan.');

  const sheet = getSheet_('hazards');
  const headers = ENTITY_SCHEMAS.hazards;
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() !== sourceRefCode ||
        String(hazard.companyCode || '').trim().toUpperCase() !== companyCode) continue;
    if (String(hazard.status || '').trim().toUpperCase() === 'CLOSED') return null;

    const previousRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
    if (rollbackContext) {
      rollbackContext.sheet = sheet;
      rollbackContext.rowNumber = rowNumber;
      rollbackContext.previousRowValues = previousRowValues;
    }
    const updated = Object.assign({}, hazard, {
      status: 'CLOSED',
      updatedAt: new Date().toISOString()
    });
    sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
      buildEntityRow_('hazards', updated, headers)
    ]);
    return updated;
  }
  throw new Error('Hazard sumber ' + sourceRefCode + ' tidak ditemukan pada perusahaan ' + companyCode + '; PICA tidak dapat ditutup.');
}

// ============================================================
// PARSE SHEET ROW
// ============================================================

function parseRowValues_(sheetName, headers, row) {
  const normalized = {};
  headers.forEach(function(header, index) {
    if (header !== 'payload') normalized[header] = row[index];
  });

  let payload = {};
  const payloadIndex = headers.indexOf('payload');
  if (payloadIndex >= 0) {
    try {
      payload = JSON.parse(String(row[payloadIndex] || '{}'));
    } catch (error) {
      payload = {};
    }
  }

  const result = Object.assign({}, payload, normalized);

  if (sheetName === 'hazards') {
    result.riskMatrix = {
      severity: Number(normalized.severity || (payload.riskMatrix && payload.riskMatrix.severity) || 0),
      likelihood: Number(normalized.likelihood || (payload.riskMatrix && payload.riskMatrix.likelihood) || 0),
      score: Number(normalized.riskScore || (payload.riskMatrix && payload.riskMatrix.score) || 0),
      level: String(normalized.riskLevel || (payload.riskMatrix && payload.riskMatrix.level) || '')
    };
  }

  if (sheetName === 'picas') {
    result.approvalStages = {
      foreman: Boolean(normalized.foremanApproval || (payload.approvalStages && payload.approvalStages.foreman)),
      spvHse: Boolean(normalized.spvHseApproval || (payload.approvalStages && payload.approvalStages.spvHse))
    };
  }

  return result;
}

function parseRow_(
  sheet,
  rowNumber
) {
  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return {};
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const row = sheet.getRange(rowNumber, 1, 1, columnCount).getValues()[0];
  return parseRowValues_(sheet.getName(), headers, row);
}


// ============================================================
// BUILD NORMALIZED SHEET ROW
// ============================================================

function buildEntityRow_(
  entity,
  item,
  headers
) {
  return headers.map(
    function(header) {

      // ------------------------------------------------------
      // CANONICAL JSON
      // ------------------------------------------------------

      if (
        header ===
          'payload'
      ) {
        return JSON.stringify(
          item
        );
      }


      // ------------------------------------------------------
      // HAZARD NESTED RISK MATRIX
      // ------------------------------------------------------

      if (
        entity ===
          'hazards' &&
        header ===
          'severity'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'severity'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'likelihood'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'likelihood'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskScore'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'score'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskLevel'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'level'
          ],
          ''
        );
      }


      // ------------------------------------------------------
      // HAZARD AI SUGGESTIONS
      // ------------------------------------------------------

      if (
        header ===
          'aiSuggestions'
      ) {
        const value =
          item.aiSuggestions;

        return Array.isArray(
          value
        )
          ? value.join(
              ' | '
            )
          : String(
              value || ''
            );
      }


      // ------------------------------------------------------
      // PICA NESTED APPROVAL
      // ------------------------------------------------------

      if (
        entity ===
          'picas' &&
        header ===
          'foremanApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'foreman'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'spvHseApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'spvHse'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'kttApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'ktt'
            ],
            false
          )
        );
      }


      // ------------------------------------------------------
      // NULL / UNDEFINED
      // ------------------------------------------------------

      const value =
        item[header];

      if (
        value ===
          undefined ||
        value ===
          null
      ) {
        return '';
      }


      // ------------------------------------------------------
      // ARRAY
      // ------------------------------------------------------

      if (
        Array.isArray(
          value
        )
      ) {
        return value.join(
          ' | '
        );
      }


      // ------------------------------------------------------
      // OBJECT
      // ------------------------------------------------------

      if (
        typeof value ===
          'object'
      ) {
        return JSON.stringify(
          value
        );
      }


      return value;
    }
  );
}


// ============================================================
// FIND RECORD BY ID
// ============================================================

function findRecordRow_(
  sheet,
  id
) {
  const lastRow =
    sheet.getLastRow();

  if (
    lastRow < 2
  ) {
    return null;
  }

  const lastColumn = sheet.getLastColumn();
  if (lastColumn < 1) return null;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const ids = sheet.getRange(2, idIndex + 1, lastRow - 1, 1).getValues();

  for (
    let i = 0;
    i < ids.length;
    i++
  ) {
    if (
      String(
        ids[i][0]
      ) ===
      String(id)
    ) {
      return i + 2;
    }
  }

  return null;
}


// ============================================================
// ENTITY CODE
// ============================================================

function getEntityCodePrefix_(entity) {
  const prefixMap = {
    inspections: 'INS',
    hazards: 'HAZ',
    picas: 'PICA',
    incidents: 'INC'
  };
  return prefixMap[entity] || String(entity || '').slice(0, 3).toUpperCase();
}

/**
 * Checks a human-readable code against the entity's code column.
 * Header lookup keeps this safe if columns are reordered or legacy columns exist.
 */
function isEntityCodeInUse_(sheet, code) {
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const codeIndex = headers.indexOf('code');
  if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const values = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
  const normalized = String(code || '').trim().toUpperCase();
  return values.some(function(row) {
    return String(row[0] || '').trim().toUpperCase() === normalized;
  });
}

/**
 * Generates the next numeric sequence for the current year.
 * Existing non-numeric legacy codes remain untouched and are not rewritten.
 */
function buildEntityCode_(entity, sheet) {
  const prefix = getEntityCodePrefix_(entity);
  const year = new Date().getFullYear();
  const expectedStart = prefix + '-' + year + '-';
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  let maxSequence = 0;
  const sequenceProperty = 'HDOS_CODE_SEQUENCE_' + String(entity || '').toUpperCase() + '_' + year;
  const properties = PropertiesService.getScriptProperties();
  const persistedSequence = Number(properties.getProperty(sequenceProperty) || 0);
  if (Number.isFinite(persistedSequence) && persistedSequence > 0) {
    maxSequence = Math.floor(persistedSequence);
  }

  if (lastRow >= 2 && lastColumn >= 1) {
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
      .map(function(value) { return String(value || '').trim(); });
    const codeIndex = headers.indexOf('code');
    if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
    const codes = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
    codes.forEach(function(row) {
      const existing = String(row[0] || '').trim();
      if (existing.indexOf(expectedStart) !== 0) return;
      const suffix = existing.slice(expectedStart.length);
      if (!/^\d+$/.test(suffix)) return;
      maxSequence = Math.max(maxSequence, Number(suffix));
    });
  }

  let candidate;
  do {
    maxSequence += 1;
    candidate = expectedStart + String(maxSequence).padStart(3, '0');
  } while (isEntityCodeInUse_(sheet, candidate));

  // Persist the high-water mark so a deleted trailing row cannot cause an
  // issued register number to be recycled by a later submission.
  properties.setProperty(sequenceProperty, String(maxSequence));
  return candidate;
}


// ============================================================
// AUDIT TRAIL
// ============================================================

function logAudit_(
  user,
  action,
  entity,
  recordId,
  details,
  idempotencyKey
) {
  const sheet = getSheet_('audit_logs');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // Deterministic event IDs make audit writes safely replayable after a
    // committed operational write whose audit append or HTTP response failed.
    const id = idempotencyKey
      ? 'AUDIT-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(
          Utilities.DigestAlgorithm.SHA_256,
          String(idempotencyKey),
          Utilities.Charset.UTF_8
        )).replace(/=+$/g, '').slice(0, 32)
      : Utilities.getUuid();
    if (idempotencyKey && findRecordRow_(sheet, id)) return;
    const now = new Date().toISOString();
    // Timestamp + UUID fragment prevents audit-code reuse if rows are
    // removed and remains unique under concurrent writes protected by this lock.
    const code = 'AUD-' + new Date().getFullYear() + '-' +
      Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Makassar', 'yyyyMMdd-HHmmss') +
      '-' + id.replace(/-/g, '').slice(0, 8).toUpperCase();
    const auditPayload = {
      action: action,
      entity: entity,
      recordId: recordId,
      userId: user.id,
      email: user.email,
      roles: user.roles || [],
      timestamp: now,
      details: details || {}
    };
    sheet.appendRow([
      id,
      code,
      JSON.stringify(auditPayload),
      'RECORDED',
      now,
      now
    ]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}


// ============================================================
// UTILITIES
// ============================================================

function getNestedValue_(
  object,
  path,
  fallback
) {
  let current =
    object;

  for (
    let i = 0;
    i < path.length;
    i++
  ) {
    if (
      current ===
        null ||
      current ===
        undefined
    ) {
      return fallback;
    }

    current =
      current[
        path[i]
      ];
  }

  return (
    current ===
        undefined ||
      current ===
        null
  )
    ? fallback
    : current;
}


function parseJSON_(
  text
) {
  try {
    return typeof text ===
      'string'
      ? JSON.parse(
          text
        )
      : (
          text || {}
        );
  } catch (err) {
    return {};
  }
}


function isObject_(
  value
) {
  return (
    value !==
      null &&
    typeof value ===
      'object' &&
    !Array.isArray(
      value
    )
  );
}


function httpError_(
  status,
  message
) {
  const err =
    new Error(
      message
    );

  err.status =
    Number(
      status
    );

  return err;
}


function getErrorStatus_(
  err
) {
  return (
    err &&
    Number(
      err.status
    )
  ) || 500;
}
/**
 * Run manually ONLY after making a Spreadsheet backup.
 * Clears operational/demo rows while preserving headers, users, and audit history.
 * This helper is intentionally not called by setup() or by web requests.
 */
function clearOperationalDataForCleanStart() {
  const confirmation = PropertiesService.getScriptProperties().getProperty('CONFIRM_CLEAN_START');
  if (confirmation !== 'DELETE_HDOS_OPERATIONAL_DATA') {
    throw new Error('Untuk mengonfirmasi penghapusan, set Script Property CONFIRM_CLEAN_START=DELETE_HDOS_OPERATIONAL_DATA setelah membuat backup.');
  }
  const ss = getSpreadsheet_();
  const sheetNames = ['inspections', 'hazards', 'picas', 'incidents', 'repository', 'form-definition', 'contractor', 'maps', 'photos', 'inspection-draft'];
  const result = [];
  sheetNames.forEach(function(name) {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    if (lastRow > 1 && lastColumn > 0) {
      sheet.getRange(2, 1, lastRow - 1, lastColumn).clearContent();
      result.push(name + ': ' + (lastRow - 1) + ' baris dihapus');
    } else {
      result.push(name + ': kosong');
    }
  });
  PropertiesService.getScriptProperties().deleteProperty('CONFIRM_CLEAN_START');
  Logger.log('Pembersihan data operasional selesai. Akun users dan audit_logs dipertahankan. ' + result.join(' | '));
  return result;
}


/**
 * Create a full Google Drive copy of the central HDOS Spreadsheet.
 * Run manually for an immediate backup, or install the daily trigger below.
 */
function createDatabaseBackup() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let logSheet = null;
  const backupId = Utilities.getUuid();
  const createdAt = new Date().toISOString();
  let fileName = '';
  try {
    const spreadsheet = getSpreadsheet_();
    const properties = PropertiesService.getScriptProperties();
    const configuredFolderId = properties.getProperty('HDOS_BACKUP_FOLDER_ID');
    let folder;
    if (configuredFolderId) {
      folder = DriveApp.getFolderById(configuredFolderId);
    } else {
      folder = DriveApp.createFolder('CGG HDOS Database Backups');
      properties.setProperty('HDOS_BACKUP_FOLDER_ID', folder.getId());
    }

    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    fileName = 'CGG_HDOS_DB_BACKUP_' + timestamp;
    logSheet = getSheet_('backup_logs');

    const backupFile = DriveApp.getFileById(spreadsheet.getId()).makeCopy(fileName, folder);
    // Confirm the Drive copy is readable before recording a successful backup.
    const verifiedBackup = DriveApp.getFileById(backupFile.getId());
    if (!verifiedBackup || verifiedBackup.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan backup tidak dapat diverifikasi sebagai Google Spreadsheet.');
    }
    // Verify that the copied spreadsheet opens and retains every required HDOS
    // sheet/header before logging the backup as successful.
    const backupSpreadsheet = SpreadsheetApp.openById(verifiedBackup.getId());
    // This is deliberately a pre-migration snapshot: do not require the live
    // database schema to be ready before allowing a backup. Compare every
    // existing source sheet and every populated cell so legacy/incomplete
    // schemas can still be safely backed up before setup() reconciles headers.
    const snapshotComparison = compareAllSpreadsheetSnapshots_(spreadsheet, backupSpreadsheet);
    if (!snapshotComparison.valid) throw new Error('Salinan backup berbeda dari sumber: ' + snapshotComparison.mismatches.join('; '));

    logSheet.appendRow([backupId, createdAt, verifiedBackup.getId(), verifiedBackup.getName(), 'SUCCESS', 'SCRIPT', 'Database Spreadsheet berhasil dicadangkan dan diverifikasi di Google Drive.']);
    SpreadsheetApp.flush();
    Logger.log('Backup HDOS berhasil dan terverifikasi: ' + verifiedBackup.getId());
    return { success: true, fileId: verifiedBackup.getId(), fileName: verifiedBackup.getName(), createdAt: createdAt };
  } catch (error) {
    if (!logSheet) {
      try { logSheet = getSheet_('backup_logs'); } catch (logSheetError) { /* preserve original backup error */ }
    }
    if (logSheet) {
      try {
        logSheet.appendRow([backupId, createdAt, '', fileName, 'FAILED', 'SCRIPT', String(error && error.message || error)]);
        SpreadsheetApp.flush();
      } catch (loggingError) {
        Logger.log('Gagal mencatat kegagalan backup: ' + String(loggingError && loggingError.message || loggingError));
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Create a non-destructive recovery copy from a verified HDOS backup.
 * This function never changes HDOS_SPREADSHEET_ID or overwrites the live database.
 * Run manually from the Apps Script editor as the authorized database owner.
 *
 * @param {string} backupFileId Google Drive ID returned by createDatabaseBackup().
 * @return {{success:boolean,fileId:string,fileName:string,url:string}}
 */
function createDatabaseRecoveryCopy(backupFileId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let recoveryFile = null;
  try {
    const sourceId = String(backupFileId || '').trim();
    if (!sourceId) throw new Error('ID file backup wajib diisi.');
    const properties = PropertiesService.getScriptProperties();
    const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
    if (!backupFolderId) throw new Error('Folder backup belum dikonfigurasi.');

    const sourceFile = DriveApp.getFileById(sourceId);
    if (sourceFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('File sumber bukan Google Spreadsheet.');
    }
    if (sourceFile.getName().indexOf('CGG_HDOS_DB_BACKUP_') !== 0) {
      throw new Error('File sumber bukan backup HDOS yang dikenali.');
    }
    const parents = sourceFile.getParents();
    let belongsToBackupFolder = false;
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) {
        belongsToBackupFolder = true;
        break;
      }
    }
    if (!belongsToBackupFolder) {
      throw new Error('File sumber tidak berada di folder backup HDOS yang dikonfigurasi.');
    }

    const folder = DriveApp.getFolderById(backupFolderId);
    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    const recoveryName = 'CGG_HDOS_RECOVERY_COPY_' + timestamp;
    recoveryFile = sourceFile.makeCopy(recoveryName, folder);
    if (recoveryFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan pemulihan bukan Google Spreadsheet.');
    }

    const recoveredSpreadsheet = SpreadsheetApp.openById(recoveryFile.getId());
    const recoveryValidation = validateDatabaseSpreadsheet_(recoveredSpreadsheet);
    if (!recoveryValidation.valid) {
      throw new Error('Validasi salinan pemulihan gagal. Sheet hilang: ' + recoveryValidation.missingSheets.join(', ') + '; skema tidak valid: ' + recoveryValidation.invalidSheets.join(', ') + '.');
    }
    const recoveryComparison = compareDatabaseSpreadsheetSnapshots_(SpreadsheetApp.openById(sourceId), recoveredSpreadsheet);
    if (!recoveryComparison.valid) throw new Error('Salinan pemulihan berbeda dari backup sumber: ' + recoveryComparison.mismatches.join('; '));

    const logSheet = getSheet_('backup_logs');
    logSheet.appendRow([Utilities.getUuid(), new Date().toISOString(), recoveryFile.getId(), recoveryName, 'RECOVERY_COPY_VERIFIED', 'SCRIPT', 'Salinan pemulihan diverifikasi; database aktif tidak diubah. Sumber backup: ' + sourceId]);
    SpreadsheetApp.flush();
    return {
      success: true,
      fileId: recoveryFile.getId(),
      fileName: recoveryName,
      url: 'https://docs.google.com/spreadsheets/d/' + recoveryFile.getId() + '/edit',
      liveDatabaseChanged: false
    };
  } catch (error) {
    if (recoveryFile) {
      try { recoveryFile.setTrashed(true); } catch (cleanupError) {
        Logger.log('Salinan pemulihan gagal divalidasi dan tidak dapat dipindahkan ke sampah: ' + recoveryFile.getId());
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Install or replace the daily 02:00 backup trigger.
 * The hour uses the Apps Script project's configured timezone.
 */
function installDailyDatabaseBackupTrigger() {
  const handler = 'createDatabaseBackup';
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === handler) ScriptApp.deleteTrigger(trigger);
  });
  const trigger = ScriptApp.newTrigger(handler).timeBased().everyDays(1).atHour(2).create();
  Logger.log('Backup harian HDOS terpasang pada pukul 02:00 timezone project. Trigger: ' + trigger.getUniqueId());
  return trigger.getUniqueId();
}

/**
 * Jalankan fungsi ini secara manual dari editor Apps Script satu kali
 * untuk memunculkan dialog otorisasi Google Drive bagi pemilik/deployer script.
 */
function authorizeRepositoryDriveAccess() {
  var folderName = 'CGG HDOS Repository';
  var folders = DriveApp.getFoldersByName(folderName);
  var props = PropertiesService.getScriptProperties();
  var configuredId = props.getProperty('HDOS_REPOSITORY_FOLDER_ID');
  if (configuredId) {
    var configuredFolder = DriveApp.getFolderById(configuredId);
    Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + configuredFolder.getId());
    return configuredFolder.getId();
  }
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
  props.setProperty('HDOS_REPOSITORY_FOLDER_ID', folder.getId());
  Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + folder.getId());
  return folder.getId();
}, 'i')).test(evidenceFile.getMimeType()) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
    } catch (evidenceError) {
      return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum mengajukan PICA.');
    }
    requestedPayload.submittedAt = new Date().toISOString();
    requestedPayload.closeRequestedAt = requestedPayload.submittedAt;
    requestedPayload.rejectionReason = '';
  }

  if (nextStatus === 'CLOSED' && oldStatus !== 'CLOSED') {
    if (!isFinalPicaCloser) return error_(403, 'Penutupan akhir PICA hanya dapat dilakukan SPV HSE yang telah diverifikasi.');
    // Admin CGG has an explicit emergency/administrative close override in the UI.
    // Keep the normal PIC -> WAITING_HSE -> two approvals path mandatory for SPV HSE,
    // but do not reject the documented Admin CGG direct-close workflow.
    if (!isAdmin && oldStatus !== 'WAITING_HSE') return error_(409, 'PICA belum diajukan PIC untuk validasi HSE.');
    if (isAdmin) {
      if (!['OPEN', 'PROGRESS', 'WAITING_HSE'].includes(oldStatus)) return error_(409, 'Status PICA tidak dapat ditutup langsung oleh Admin CGG.');
      if (!String(requestedPayload.correctiveAction || existingRecord.correctiveAction || '').trim()) return error_(400, 'Admin wajib mengisi tindakan perbaikan sebelum menutup PICA.');
      if (String(existingRecord.source || '').trim().toUpperCase() === 'HAZARD' && !String(requestedPayload.closureMethod || existingRecord.closureMethod || '').trim()) return error_(400, 'Admin wajib mengisi metode penutupan Hazard.');
      const evidenceFileId = String(requestedPayload.evidencePhotoFileId || existingRecord.evidencePhotoFileId || '').trim();
      const evidenceUrl = String(requestedPayload.evidencePhotoUrl || existingRecord.evidencePhotoUrl || '').trim();
      if (!evidenceFileId || !evidenceUrl) return error_(400, 'Admin wajib melampirkan foto bukti penyelesaian.');
      try {
        const evidenceFile = DriveApp.getFileById(evidenceFileId);
        const companyCode = String(existingRecord.companyCode || user.companyCode || 'CGG').trim().toUpperCase();
        const folderKey = 'HDOS_PHOTO_FOLDER_' + companyCode.replace(/[^A-Z0-9_-]/g, '_');
        const expectedFolderId = PropertiesService.getScriptProperties().getProperty(folderKey);
        let belongsToTenantFolder = false;
        const parents = evidenceFile.getParents();
        while (parents.hasNext()) if (parents.next().getId() === expectedFolderId) belongsToTenantFolder = true;
        if (!expectedFolderId || !belongsToTenantFolder || evidenceFile.getUrl() !== evidenceUrl || (new RegExp('^image/(jpeg|png|webp)$', 'i')).test(evidenceFile.getMimeType())) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
      } catch (evidenceError) {
        return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum menutup PICA.');
      }
    }
    const approvalStages = existingRecord.approvalStages || {};
    if (!isAdmin && (approvalStages.foreman !== true || approvalStages.spvHse !== true)) {
      return error_(409, 'Penutupan PICA memerlukan persetujuan Foreman Safety dan SPV HSE secara berurutan.');
    }
    requestedPayload.hseValidatedBy = String(user.displayName || user.email || '');
    requestedPayload.hseValidatedRole = isAdmin ? 'Admin CGG' : 'SPV HSE';
    requestedPayload.hseValidatedByUserId = String(user.id || '').trim();
    requestedPayload.hseValidatedByEmail = String(user.email || '').trim().toLowerCase();
    requestedPayload.adminOverride = isAdmin;
    requestedPayload.hseValidatedAt = new Date().toISOString();
    requestedPayload.completionDate = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
  }

  if (nextStatus === 'PROGRESS' && oldStatus === 'WAITING_HSE') {
    const approvalStages = existingRecord.approvalStages || {};
    if (approvalStages.foreman === true || approvalStages.spvHse === true) {
      return error_(409, 'PICA tidak dapat dikembalikan setelah proses persetujuan dimulai.');
    }
    if (!isHSEValidator) return error_(403, 'Hanya Foreman Safety atau SPV HSE yang dapat mengembalikan PICA kepada PIC.');
    if (!String(requestedPayload.rejectionReason || '').trim()) return error_(400, 'Alasan pengembalian wajib diisi.');
  }

  if (nextStatus !== oldStatus && ['OPEN', 'PROGRESS', 'WAITING_HSE', 'CLOSED', 'OVERDUE'].indexOf(nextStatus) === -1) {
    return error_(400, 'Status PICA tidak valid.');
  }
  return null;
}

function createSessionResponse_(user) {
  if (!isUserCompanyActive_(user)) return error_(403, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const sessionUser = { id: user.id, email: user.email, displayName: user.displayName, roles: user.roles, status: user.status, companyCode: user.companyCode || '', parentCompanyCode: user.parentCompanyCode || '', position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || '' };
  const sessionRecord = Object.assign({}, sessionUser, {
    issuedAt: Date.now(),
    expiresAt: Date.now() + (CONFIG.SESSION_TTL * 1000)
  });
  PropertiesService.getScriptProperties().setProperty('session:' + token, JSON.stringify(sessionRecord));
  CacheService.getScriptCache().put('session:' + token, JSON.stringify(sessionRecord), CONFIG.SESSION_TTL);
  return success_({ token: token, user: publicUser_(sessionUser) });
}

function passwordHash_(password, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(password), Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes);
}

// Compare fixed-format password hashes without stopping at the first differing character.
// This reduces timing leakage during hash verification; it does not replace a slow password KDF.
function constantTimeStringEquals_(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  const maxLength = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;
  for (let i = 0; i < maxLength; i++) {
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return difference === 0;
}

function migrateLegacyPassword_(user, password) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(user.id)) {
      const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
      sheet.getRange(i + 1, 3).setValue('');
      sheet.getRange(i + 1, 7, 1, 2).setValues([[passwordHash_(password, salt), salt]]);
      user.password = '';
      user.passwordHash = passwordHash_(password, salt);
      user.passwordSalt = salt;
      break;
    }
  }
}

function setGoogleSubject_(userId, subject) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(userId)) { sheet.getRange(i + 1, 9).setValue(subject); return; }
}

function isAdminCGG_(user) {
  // KTT is a technical role, never an administrator role. Only explicit Admin CGG grants administration.
  return Boolean(user && user.roles && user.roles.indexOf('Admin CGG') !== -1);
}

function isCompanyAdmin_(user) {
  return Boolean(user && user.roles && user.roles.indexOf('Company Admin') !== -1);
}

function canPublishForms_(user) {
  return isAdminCGG_(user) || isCompanyAdmin_(user);
}

function canMonitorPicas_(user) {
  if (!user) return false;
  const roles = user.roles || [];
  return isAdminCGG_(user) || isCompanyAdmin_(user) ||
    (user.roleVerified === true && roles.some(function(role) {
      return ['Foreman Safety', 'SPV HSE'].indexOf(role) >= 0;
    }));
}

function isReadOnlyController_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function isCompanyScopedRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) >= 0; });
}

function canManageCompany_(actor, targetCompanyCode) {
  if (isAdminCGG_(actor)) return true;
  if (!isCompanyAdmin_(actor)) return false;
  const ownCode = String(actor.companyCode || '').trim().toUpperCase();
  const targetCode = String(targetCompanyCode || '').trim().toUpperCase();
  if (!ownCode || !targetCode) return false;
  if (ownCode === 'CGG' && targetCode === 'CGG') return true;
  const ownCompany = findCompanyRegistry_(ownCode);
  if (!ownCompany || ownCompany.status !== 'ACTIVE') return false;
  if (ownCode === targetCode) return true;
  const targetCompany = findCompanyRegistry_(targetCode);
  return Boolean(ownCompany.role === 'Contractor' && targetCompany && targetCompany.status === 'ACTIVE' && targetCompany.role === 'Subkon' && targetCompany.parentCompanyCode === ownCode);
}

function listPublicUsers_() {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  return rows.slice(1).filter(row => row[0]).map(row => ({
    id: String(row[0]), email: String(row[1] || ''), displayName: String(row[3] || ''),
    roles: [String(row[4] || 'Subkon')], status: String(row[5] || 'INACTIVE'),
    companyCode: String(row[9] || ''), parentCompanyCode: String(row[10] || ''),
    position: String(row[11] || ''), department: String(row[12] || ''), section: String(row[13] || ''), roleVerified: String(row[14] || '').toUpperCase() === 'TRUE' || row[14] === true, requestedLevel: String(row[15] || '')
  }));
}

function createManagedUser_(payload, actor) {
  const input = isObject_(payload) ? payload : {};
  const displayName = String(input.displayName || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const role = String(input.role || 'Employee');
  const companyCode = String(input.companyCode || actor.companyCode || '').trim().toUpperCase();
  const isCGG = isAdminCGG_(actor);
  const isCGGCompanyAdmin = isCompanyAdmin_(actor) && String(actor.companyCode || '').trim().toUpperCase() === 'CGG' && companyCode === 'CGG';
  const canManageCGGUsers = isCGG || isCGGCompanyAdmin;
  const isInternalCGG = companyCode === 'CGG' && canManageCGGUsers;
  const company = companyCode && !isInternalCGG ? findCompanyRegistry_(companyCode) : null;
  const parentCompanyCode = company && company.role === 'Subkon' ? company.parentCompanyCode : '';
  const companyAdminRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const seniorRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  if (displayName.length < 2) return error_(400, 'Nama karyawan minimal 2 karakter.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error_(400, 'Format email tidak valid.');
  if (password.length < 12) return error_(400, 'Password minimal 12 karakter.');
  if ((canManageCGGUsers && cggRoles.indexOf(role) === -1) || (!canManageCGGUsers && companyAdminRoles.indexOf(role) === -1)) return error_(403, 'Jenis akun tidak diizinkan untuk peran Anda. Admin hanya dapat mendaftarkan akun sesuai cakupan perusahaannya.');
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  if (findUserByEmail_(email)) return error_(409, 'Email sudah terdaftar.');
  if (isInternalCGG) {
    // Internal CGG personnel may use their verified Google/Gmail account.
    // Privileged access still requires server-side role verification.
  } else {
    if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan harus terdaftar aktif pada master perusahaan.');
    if (!isCGG && !canManageCompany_(actor, companyCode)) return error_(403, 'Admin Perusahaan hanya dapat membuat akun dalam cakupan perusahaan sendiri dan subkon yang terdaftar di bawahnya.');
    if ((role === 'Contractor' && company.role !== 'Contractor') || (role === 'Subkon' && company.role !== 'Subkon')) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
  }
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  // New elevated roles must be explicitly verified in the Admin CGG verification panel.
  const roleVerified = false;
  const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const user = { id: Utilities.getUuid(), email: email, password: '', displayName: displayName, roles: [role], status: 'ACTIVE', passwordSalt: salt, passwordHash: passwordHash_(password, salt), googleSub: '', companyCode: isInternalCGG ? 'CGG' : companyCode, parentCompanyCode: parentCompanyCode, position: String(input.position || role).trim(), department: String(input.department || '').trim(), section: String(input.section || '').trim(), roleVerified: roleVerified };
  const userRow = [user.id, user.email, '', user.displayName, role, 'ACTIVE', user.passwordHash, user.passwordSalt, '', user.companyCode, user.parentCompanyCode, user.position, user.department, user.section, roleVerified];
  if (!appendUniqueUser_(email, userRow)) return error_(409, 'Email sudah terdaftar.');
  logAudit_(actor, 'USER_CREATED_' + role.toUpperCase().replace(/ /g, '_'), 'users', user.id, { targetEmail: user.email, role: role, companyCode: user.companyCode, status: 'ACTIVE', roleVerified: roleVerified });
  return success_(publicUser_(user));
}


function revokeUserSessions_(userId) {
  const properties = PropertiesService.getScriptProperties();
  const allProperties = properties.getProperties();
  const cache = CacheService.getScriptCache();
  let revokedCount = 0;
  Object.keys(allProperties).forEach(function(key) {
    if (key.indexOf('session:') !== 0) return;
    let session = null;
    try { session = JSON.parse(allProperties[key]); } catch (err) { session = null; }
    if (session && String(session.id || '') === String(userId)) {
      properties.deleteProperty(key);
      cache.remove(key);
      revokedCount += 1;
    }
  });
  return revokedCount;
}

function isRoleAllowedForCompany_(role, companyCode, companyRole) {
  const code = String(companyCode || '').trim().toUpperCase();
  const assignedRole = String(role || '').trim();
  if (!code || !assignedRole) return false;
  if (assignedRole === 'Admin CGG') return false; // Bootstrap/admin promotion is a separate controlled process.
  if (code === 'CGG') {
    const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
    return cggRoles.indexOf(assignedRole) >= 0;
  }
  if (assignedRole === 'Company Admin') return false;
  if (assignedRole === 'Contractor') return companyRole === 'Contractor';
  if (assignedRole === 'Subkon') return companyRole === 'Subkon';
  const contractorRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  return (companyRole === 'Contractor' || companyRole === 'Subkon') && contractorRoles.indexOf(assignedRole) >= 0;
}

function updateUserAccessCore_(userId, payload, actor, auditOut) {
  const input = isObject_(payload) ? payload : {};
  const allowedRoles = ['Company Admin', 'Contractor', 'Subkon', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const role = input.role === undefined ? null : String(input.role);
  const status = input.status === undefined ? null : String(input.status).toUpperCase();
  const companyCode = input.companyCode === undefined ? null : String(input.companyCode || '').trim().toUpperCase();
  const parentCompanyCode = input.parentCompanyCode === undefined ? null : String(input.parentCompanyCode || '').trim().toUpperCase();
  const hasVerificationUpdate = Object.prototype.hasOwnProperty.call(input, 'roleVerified');
  if (!isAdminCGG_(actor) && hasVerificationUpdate) return error_(403, 'Hanya Admin CGG yang dapat memverifikasi jabatan.');
  if (hasVerificationUpdate && typeof input.roleVerified !== 'boolean') return error_(400, 'roleVerified harus berupa boolean.');
  if (role !== null && allowedRoles.indexOf(role) === -1) return error_(400, 'Jenis akun tidak valid.');
  if (!isAdminCGG_(actor) && (companyCode !== null || parentCompanyCode !== null)) return error_(403, 'Admin Perusahaan tidak dapat mengubah relasi perusahaan akun.');
  const companyAdminAssignableRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  if (!isAdminCGG_(actor) && role !== null && (!isCompanyAdmin_(actor) || companyAdminAssignableRoles.indexOf(role) === -1)) return error_(403, 'Admin Perusahaan hanya dapat menetapkan jabatan operasional dalam cakupan perusahaannya.');
  if (status !== null && ['ACTIVE', 'INACTIVE'].indexOf(status) === -1) return error_(400, 'Status akun tidak valid.');
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) !== String(userId)) continue;
    const previousRole = String(rows[i][4] || 'Employee');
    const previousStatus = String(rows[i][5] || 'ACTIVE');
    const previousCompanyCode = String(rows[i][9] || '').trim().toUpperCase();
    const previousRoleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    const nextRole = role || previousRole;
    const existingCompanyCode = previousCompanyCode;
    if (!isAdminCGG_(actor) && (!canManageCompany_(actor, existingCompanyCode) || String(rows[i][4] || '') === 'Company Admin')) return error_(403, 'Admin Perusahaan tidak dapat mengelola akun di luar cakupannya atau mengubah Admin Perusahaan.');
    const nextCompany = companyCode === null ? String(rows[i][9] || '') : companyCode;
    const nextParent = parentCompanyCode === null ? String(rows[i][10] || '') : parentCompanyCode;
    const nextCompanyRegistry = nextCompany === 'CGG' ? null : findCompanyRegistry_(nextCompany);
    const effectiveCompanyRole = nextCompany === 'CGG' ? 'CGG' : (nextCompanyRegistry && nextCompanyRegistry.role);
    const isExistingAdminAccount = nextRole === 'Admin CGG' && previousRole === 'Admin CGG' && isAdminCGG_(actor);
    if (!isExistingAdminAccount && !isRoleAllowedForCompany_(nextRole, nextCompany, effectiveCompanyRole)) {
      return error_(403, 'Jabatan tidak sesuai dengan kategori perusahaan. KTT/PM dan Admin Perusahaan hanya untuk CGG; PJO dan jabatan operasional mengikuti master Contractor/Subkon.');
    }
    if (role !== null || companyCode !== null || parentCompanyCode !== null) {
      if (nextCompany !== 'CGG') {
        if (!nextCompany) return error_(400, 'Kode perusahaan wajib untuk akun perusahaan.');
        const company = findCompanyRegistry_(nextCompany);
        if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan tidak terdaftar aktif pada master perusahaan.');
        if (['Contractor', 'Subkon'].indexOf(nextRole) >= 0 && company.role !== nextRole) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
        if (company.role === 'Subkon') {
          const parent = findCompanyRegistry_(company.parentCompanyCode);
          if (!parent || parent.status !== 'ACTIVE' || parent.role !== 'Contractor') return error_(400, 'Relasi Contractor induk pada master perusahaan tidak valid.');
        }
      } else if (!isAdminCGG_(actor)) {
        return error_(403, 'Hanya Admin CGG yang dapat menetapkan akun internal CGG.');
      }
    }
    const storedCompanyCode = nextRole === 'Admin CGG' ? '' : nextCompany;
    const nextCompanyRecord = storedCompanyCode && storedCompanyCode !== 'CGG' ? findCompanyRegistry_(storedCompanyCode) : null;
    const storedParentCode = nextRole === 'Admin CGG' ? '' : (nextCompanyRecord ? nextCompanyRecord.parentCompanyCode : '');
    let roleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    if (role !== null && role !== String(rows[i][4] || '')) roleVerified = false;
    if (hasVerificationUpdate) roleVerified = input.roleVerified;
    if (roleVerified && ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'].indexOf(nextRole) === -1) roleVerified = false;
    const position = input.position === undefined ? String(rows[i][11] || '') : String(input.position || '').trim();
    if (input.position !== undefined && !isAdminCGG_(actor) && !isCompanyAdmin_(actor)) return error_(403, 'Hanya Admin CGG atau Admin Perusahaan yang dapat menetapkan jabatan dalam cakupannya.');
    sheet.getRange(i + 1, 5).setValue(nextRole);
    if (status !== null) sheet.getRange(i + 1, 6).setValue(status);
    sheet.getRange(i + 1, 10, 1, 2).setValues([[storedCompanyCode, storedParentCode]]);
    sheet.getRange(i + 1, 12).setValue(position);
    sheet.getRange(i + 1, 15).setValue(roleVerified);
    auditOut.push({
      action: hasVerificationUpdate ? (roleVerified ? 'ROLE_VERIFIED' : 'ROLE_VERIFICATION_REVOKED') : 'USER_ACCESS_UPDATED',
      details: {
        roleFrom: previousRole,
        roleTo: nextRole,
        statusFrom: previousStatus,
        statusTo: status || previousStatus,
        companyCodeFrom: previousCompanyCode,
        companyCodeTo: storedCompanyCode,
        roleVerifiedFrom: previousRoleVerified,
        roleVerifiedTo: roleVerified,
        position: position
      }
    });
    return success_({ id: String(rows[i][0]), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [nextRole], status: status || String(rows[i][5] || 'ACTIVE'), companyCode: storedCompanyCode, parentCompanyCode: storedParentCode, position: position, department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: roleVerified });
  }
  return error_(404, 'Akun tidak ditemukan.');
}

function updateUserAccess_(userId, payload, actor) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  const auditOut = [];
  let result;
  try {
    result = updateUserAccessCore_(userId, payload, actor, auditOut);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  // Invalidate every previously issued token for this account after the
  // authoritative user row has been committed. A later reactivation must not
  // resurrect sessions issued before the access change.
  if (result && result.success) revokeUserSessions_(userId);

  // Audit logging acquires the same script lock, so it must run after the
  // user-row transaction releases its lock.
  if (result && result.success && auditOut.length) {
    const audit = auditOut[0];
    logAudit_(actor, audit.action, 'users', userId, audit.details);
  }
  return result;
}

function isOversightRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function getOversightCompanyCodes_() {
  const allowed = {};
  const sheet = getSheet_('companies');
  const rows = sheet.getDataRange().getValues();
  // Oversight scope follows every active Contractor in the approved master,
  // so onboarding a new contractor never requires a source-code change.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Contractor' && status === 'ACTIVE') allowed[code] = true;
  }
  // Include only active subcontracts whose registered parent is an active oversight root.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const parent = String(rows[i][3] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Subkon' && status === 'ACTIVE' && allowed[parent]) allowed[code] = true;
  }
  return allowed;
}

function isRecordVisibleToUser_(record, user) {
  if (!record) return false;
  if (isAdminCGG_(user)) return true;
  if (!isCompanyScopedRole_(user)) return false;
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  const recordCompany = String(record.companyCode || record.contractorCode || record.ownerCompanyCode || '').trim().toUpperCase();
  const recordSubkon = String(record.subcontractorCode || record.subkonCode || '').trim().toUpperCase();
  const recordParent = String(record.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) return false;
  const isCggOversight = isOversightRole_(user) && user.roleVerified === true && ownCompany === 'CGG';

  // Disabled or orphaned companies must lose access even if their user account remains active.
  if (!isCggOversight && ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') return false;
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor') return false;
    }
  }

  // Verified CGG oversight roles share one scope: all active Contractors and their active registered Subkon.
  if (isCggOversight) {
    const allowed = getOversightCompanyCodes_();
    return Boolean(allowed[recordCompany] || allowed[recordSubkon] || allowed[recordParent]);
  }
  // Unverified supervisory accounts behave like crew and remain within their own tenant.

  if (parentCompany) return recordCompany === ownCompany || recordSubkon === ownCompany;
  const ownRegistry = findCompanyRegistry_(ownCompany);
  if (ownRegistry && ownRegistry.role === 'Contractor') {
    return recordCompany === ownCompany || recordSubkon === ownCompany || recordParent === ownCompany;
  }
  return recordCompany === ownCompany || recordSubkon === ownCompany;
}

function requiresRoleVerification_(user) {
  const roles = user && user.roles || [];
  const elevatedRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  return roles.some(function(role) { return elevatedRoles.indexOf(role) !== -1; });
}

function assertVerifiedRole_(user, actionLabel) {
  if (requiresRoleVerification_(user) && user.roleVerified !== true) {
    throw httpError_(403, 'Jabatan belum diverifikasi. Akun hanya dapat menggunakan akses dasar sampai verifikasi disetujui.');
  }
}

function assertTenantOwnershipUnchanged_(existingRecord, requestedPayload, user) {
  if (isAdminCGG_(user)) return;
  const ownershipFields = ['companyCode', 'contractorCode', 'parentCompanyCode', 'subcontractorCode', 'subkonCode', 'ownerCompanyCode'];
  for (let index = 0; index < ownershipFields.length; index++) {
    const field = ownershipFields[index];
    if (!Object.prototype.hasOwnProperty.call(requestedPayload, field)) continue;
    const currentValue = String(existingRecord && existingRecord[field] || '').trim().toUpperCase();
    const requestedValue = String(requestedPayload[field] || '').trim().toUpperCase();
    if (currentValue !== requestedValue) {
      throw httpError_(403, 'Identitas kepemilikan perusahaan pada record tidak dapat diubah melalui proses edit.');
    }
  }
}

function applyRecordScope_(entity, record, user, creating) {
  const roles = user.roles || [];
  if (isAdminCGG_(user)) {
    // Admin CGG has a global administrative role, but new records still need
    // an explicit tenant owner so Drive uploads, PICA validation, and Sheets
    // indexes resolve consistently. Existing record ownership is preserved
    // on UPDATE because this branch only stamps tenant fields on CREATE.
    const adminRecord = Object.assign({}, record);
    if (creating) {
      adminRecord.companyCode = 'CGG';
      adminRecord.parentCompanyCode = '';
      delete adminRecord.contractorCode;
      delete adminRecord.subcontractorCode;
      delete adminRecord.subkonCode;
    }
    return adminRecord;
  }
  if (isReadOnlyController_(user) && user.roleVerified === true) throw httpError_(403, 'Akun pengawas KTT/SPT/SPV/PJO/SPV HSE/Foreman Safety bersifat baca-saja; gunakan alur persetujuan khusus jika tersedia.');
  // Resolve a privileged company role before considering a secondary Employee role.
  // This mirrors the route-level Employee restriction for multi-role accounts.
  const role = isCompanyAdmin_(user) ? 'Company Admin' : String(roles[0] || 'Employee');
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) throw httpError_(403, 'Akun belum dikaitkan ke perusahaan. Hubungi administrator perusahaan.');
  if (ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') throw httpError_(403, 'Perusahaan akun tidak aktif atau tidak terdaftar pada master perusahaan.');
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor' || String(user.parentCompanyCode || '').trim().toUpperCase() !== String(ownRegistry.parentCompanyCode || '').trim().toUpperCase()) {
        throw httpError_(403, 'Relasi perusahaan induk Subkon tidak aktif atau tidak valid.');
      }
    }
  }
  if (requiresRoleVerification_(user) && user.roleVerified !== true && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Jabatan belum diverifikasi. Akses sementara hanya untuk laporan Inspeksi dan Hazard.');
  if (!isCompanyAdmin_(user) && roles.indexOf('Employee') >= 0 && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Akun umum hanya dapat membuat laporan Inspeksi dan Hazard.');
  if (['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) === -1) throw httpError_(403, 'Akses penulisan data ditolak.');
  const next = Object.assign({}, record);
  if (creating) {
    const targetSubkon = String(next.subcontractorCode || next.subkonCode || '').trim().toUpperCase();
    if (parentCompany) {
      if (targetSubkon && targetSubkon !== ownCompany) throw httpError_(403, 'Subkon hanya dapat membuat data untuk perusahaannya sendiri.');
      next.subcontractorCode = ownCompany;
    } else if (targetSubkon) {
      const subkon = findCompanyRegistry_(targetSubkon);
      if (!subkon || subkon.role !== 'Subkon' || subkon.status !== 'ACTIVE' || subkon.parentCompanyCode !== ownCompany) throw httpError_(403, 'Data hanya dapat ditugaskan ke Subkon aktif yang terdaftar di bawah perusahaan ini.');
    }
    next.companyCode = ownCompany;
    next.contractorCode = parentCompany || ownCompany;
    next.parentCompanyCode = parentCompany;
    return next;
  }
  if (!isRecordVisibleToUser_(next, user)) throw httpError_(403, 'Anda tidak memiliki akses untuk mengubah data ini.');
  return next;
}

function findCompanyUser_(companyCode) {
  const rows = getSheet_('users').getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][9] || '').trim().toUpperCase() === String(companyCode).trim().toUpperCase() && String(rows[i][5] || '') === 'ACTIVE') {
      return { id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Subkon')], status: String(rows[i][5] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || '') };
    }
  }
  return null;
}

// ============================================================
// RESPONSE
// ============================================================

function success_(
  data
) {
  return {
    success:
      true,

    data:
      data,

    message:
      '',

    status:
      200,

    timestamp:
      new Date().toISOString()
  };
}


function error_(
  status,
  message
) {
  return {
    success:
      false,

    data:
      null,

    message:
      message instanceof
      Error
        ? String(
            message.message ||
              message
          )
        : String(
            message ||
              'HDOS request failed'
          ),

    status:
      Number(
        status ||
          500
      ),

    timestamp:
      new Date().toISOString()
  };
}


function respond_(
  body
) {
  return ContentService
    .createTextOutput(
      JSON.stringify(
        body
      )
    )
    .setMimeType(
      ContentService
        .MimeType
        .JSON
    );
}


// ============================================================
// REQUEST BODY
// ============================================================

function parseRequestBody_(
  e
) {
  if (
    !e ||
    !e.postData ||
    !e.postData.contents
  ) {
    return {};
  }

  try {
    const body =
      JSON.parse(
        e.postData.contents
      );

    return isObject_(
      body
    )
      ? body
      : {};
  } catch (err) {
    throw new Error(
      'Payload JSON tidak valid'
    );
  }
}


// ============================================================
// USER FUNCTIONS
// ============================================================

function findUserByEmail_(email) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || '').trim().toLowerCase() !== String(email).trim().toLowerCase()) continue;
    return {
      id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), password: String(rows[i][2] || ''),
      displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Employee')], status: String(rows[i][5] || 'INACTIVE'),
      passwordHash: String(rows[i][6] || ''), passwordSalt: String(rows[i][7] || ''), googleSub: String(rows[i][8] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || ''), position: String(rows[i][11] || ''), department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true, requestedLevel: String(rows[i][15] || '')
    };
  }
  return null;
}

function requireAuth_(token) {
  if (!token) throw httpError_(401, 'Unauthorized: Token required');
  const properties = PropertiesService.getScriptProperties();
  // Script Properties are the authoritative session registry. Do not fall
  // back to CacheService: a revoked persistent token must never be revived by
  // a stale cache entry.
  const raw = properties.getProperty('session:' + token);
  if (!raw) {
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Unauthorized: Session invalid. Silakan masuk kembali.');
  }
  let session;
  try {
    session = JSON.parse(raw);
  } catch (error) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Data sesi tidak valid. Silakan masuk kembali.');
  }
  const now = Date.now();
  if (!Number.isFinite(Number(session.expiresAt)) || Number(session.expiresAt) <= now) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Sesi telah kedaluwarsa. Silakan masuk kembali.');
  }
  const current = findUserByEmail_(session.email);
  // Bind every session to the immutable user ID captured at issuance. An email
  // address may be changed or reused; an old token must never authenticate a
  // different account that later receives the same email address.
  if (!current || !session.id || String(current.id) !== String(session.id) || current.status !== 'ACTIVE') {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Akun tidak aktif, berubah, atau tidak ditemukan. Silakan masuk kembali.');
  }
  if (!isUserCompanyActive_(current)) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  }
  // Always trust current role/status from the users sheet, not stale client session data.
  return { id: current.id, email: current.email, displayName: current.displayName, roles: current.roles, status: current.status, companyCode: current.companyCode || '', parentCompanyCode: current.parentCompanyCode || '', position: current.position || '', department: current.department || '', section: current.section || '', roleVerified: current.roleVerified === true };
}

function publicUser_(
  user
) {
  return {
    id:
      user.id,

    email:
      user.email,

    displayName:
      user.displayName,

    roles:
      user.roles,
    status:
      user.status,
    companyCode: user.companyCode || '',
    parentCompanyCode: user.parentCompanyCode || '',
    position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || ''
  };
}


// ============================================================
// SPREADSHEET FUNCTIONS
// ============================================================

function validateDatabaseSpreadsheet_(spreadsheet) {
  if (!spreadsheet) throw new Error('Spreadsheet database tidak tersedia untuk validasi.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const requiredHeaders = Object.assign({}, ENTITY_SCHEMAS, {
    users: ['id', 'email', 'password', 'displayName', 'role', 'status', 'passwordHash', 'passwordSalt', 'googleSub', 'companyCode', 'parentCompanyCode', 'position', 'department', 'section', 'roleVerified', 'requestedLevel'],
    companies: ['companyCode', 'companyName', 'role', 'parentCompanyCode', 'emailDomains', 'autoProvision', 'status', 'passportStatus', 'picName', 'picContact', 'safetyPassportExpiry']
  });
  const missingSheets = [];
  const invalidSheets = [];
  requiredSheets.forEach(function(name) {
    const sheet = spreadsheet.getSheetByName(name);
    if (!sheet) {
      missingSheets.push(name);
      return;
    }
    const expected = requiredHeaders[name] || [];
    if (expected.length === 0) {
      invalidSheets.push(name);
      return;
    }
    const lastColumn = sheet.getLastColumn();
    const headers = lastColumn > 0
      ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
          return String(value || '').trim();
        })
      : [];
    if (expected.some(function(header) { return headers.indexOf(header) < 0; })) {
      invalidSheets.push(name);
    }
  });
  return {
    valid: missingSheets.length === 0 && invalidSheets.length === 0,
    missingSheets: missingSheets,
    invalidSheets: invalidSheets
  };
}


/**
 * Canonicalize Spreadsheet cell values without losing type information.
 * Date values are compared by epoch; strings, numbers, and booleans remain distinct.
 */
function normalizeDatabaseCellForComparison_(value) {
  if (value instanceof Date) return 'date:' + value.getTime();
  if (value === null || value === undefined) return 'null:';
  return typeof value + ':' + String(value);
}

/**
 * Compare the full copied database snapshot with its source in bounded row chunks.
 * This verifies cell contents as well as sheet dimensions and headers, while avoiding
 * one oversized Spreadsheet read for large operational registers.
 */

/**
 * Verify a full Drive copy of a Spreadsheet without requiring HDOS schema
 * readiness. This is used for the mandatory pre-migration backup so that
 * legacy/missing sheets can be preserved before setup() changes anything.
 */
function compareAllSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const mismatches = [];
  const sourceSheets = sourceSpreadsheet.getSheets();
  const copySheets = copySpreadsheet.getSheets();
  const sourceNames = sourceSheets.map(function(sheet) { return sheet.getName(); }).sort();
  const copyNames = copySheets.map(function(sheet) { return sheet.getName(); }).sort();
  if (JSON.stringify(sourceNames) !== JSON.stringify(copyNames)) {
    return { valid: false, mismatches: ['Daftar nama sheet sumber dan salinan berbeda.'] };
  }
  const chunkSize = 500;
  sourceSheets.forEach(function(sourceSheet) {
    const name = sourceSheet.getName();
    const copySheet = copySpreadsheet.getSheetByName(name);
    const sourceRows = sourceSheet.getLastRow();
    const copyRows = copySheet.getLastRow();
    const sourceColumns = sourceSheet.getLastColumn();
    const copyColumns = copySheet.getLastColumn();
    if (sourceRows !== copyRows || sourceColumns !== copyColumns) {
      mismatches.push(name + ': dimensi sumber ' + sourceRows + 'x' + sourceColumns +
        ', salinan ' + copyRows + 'x' + copyColumns);
      return;
    }
    if (sourceRows === 0 || sourceColumns === 0) return;
    for (let startRow = 1; startRow <= sourceRows; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceRows - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceColumns).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyColumns).getValues();
      let different = false;
      for (let row = 0; row < rowCount && !different; row++) {
        for (let column = 0; column < sourceColumns; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            different = true;
            break;
          }
        }
      }
      if (different) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function compareDatabaseSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const mismatches = [];
  const chunkSize = 500;
  requiredSheets.forEach(function(name) {
    const sourceSheet = sourceSpreadsheet.getSheetByName(name);
    const copySheet = copySpreadsheet.getSheetByName(name);
    if (!sourceSheet || !copySheet) {
      mismatches.push(name + ': sheet tidak ditemukan');
      return;
    }
    const sourceLastRow = sourceSheet.getLastRow();
    const copyLastRow = copySheet.getLastRow();
    const sourceLastColumn = sourceSheet.getLastColumn();
    const copyLastColumn = copySheet.getLastColumn();
    if (sourceLastRow !== copyLastRow || sourceLastColumn !== copyLastColumn) {
      mismatches.push(name + ': dimensi sumber ' + sourceLastRow + 'x' + sourceLastColumn +
        ', salinan ' + copyLastRow + 'x' + copyLastColumn);
      return;
    }
    if (sourceLastRow === 0 || sourceLastColumn === 0) return;
    const sourceHeaders = sourceSheet.getRange(1, 1, 1, sourceLastColumn).getValues()[0];
    const copyHeaders = copySheet.getRange(1, 1, 1, copyLastColumn).getValues()[0];
    if (sourceHeaders.length !== copyHeaders.length || sourceHeaders.some(function(value, index) {
      return normalizeDatabaseCellForComparison_(value) !== normalizeDatabaseCellForComparison_(copyHeaders[index]);
    })) {
      mismatches.push(name + ': header berbeda');
      return;
    }

    for (let startRow = 2; startRow <= sourceLastRow; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceLastRow - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceLastColumn).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyLastColumn).getValues();
      let chunkMismatch = false;
      for (let row = 0; row < rowCount && !chunkMismatch; row++) {
        for (let column = 0; column < sourceLastColumn; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            chunkMismatch = true;
            break;
          }
        }
      }
      if (chunkMismatch) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function isAccessibleDatabaseBackupFile_(fileId, backupFolderId) {
  try {
    if (!fileId || !backupFolderId) return false;
    const file = DriveApp.getFileById(String(fileId));
    if (!file || file.getMimeType() !== MimeType.GOOGLE_SHEETS) return false;
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) return true;
    }
  } catch (error) {
    return false;
  }
  return false;
}

function hasRecentSuccessfulDatabaseBackup_(spreadsheet, maxAgeHours, backupFolderId) {
  const sheet = spreadsheet && spreadsheet.getSheetByName('backup_logs');
  if (!sheet) return false;
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const createdAtIndex = headers.indexOf('createdAt');
  const fileIdIndex = headers.indexOf('fileId');
  const statusIndex = headers.indexOf('status');
  if (createdAtIndex < 0 || fileIdIndex < 0 || statusIndex < 0) return false;

  const startRow = Math.max(2, lastRow - 29);
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, lastColumn).getValues();
  const now = Date.now();
  const cutoff = now - Math.max(1, Number(maxAgeHours) || 30) * 60 * 60 * 1000;
  return rows.some(function(row) {
    const timestamp = Date.parse(String(row[createdAtIndex] || ''));
    const fileId = String(row[fileIdIndex] || '').trim();
    return String(row[statusIndex] || '').trim().toUpperCase() === 'SUCCESS' &&
      Number.isFinite(timestamp) && timestamp >= cutoff && timestamp <= now + 5 * 60 * 1000 &&
      isAccessibleDatabaseBackupFile_(fileId, backupFolderId);
  });
}

function getHealthReadiness_() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  const googleOAuthConfigured = Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim());
  if (!spreadsheetId) return error_(503, 'Backend belum siap: Spreadsheet belum dikonfigurasi.');

  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } catch (error) {
    return error_(503, 'Backend belum siap: Spreadsheet tidak dapat diakses.');
  }

  const validation = validateDatabaseSpreadsheet_(spreadsheet);
  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  let backupFolderAccessible = false;
  if (backupFolderId) {
    try {
      const backupFolder = DriveApp.getFolderById(backupFolderId);
      backupFolderAccessible = Boolean(backupFolder && backupFolder.getId() === backupFolderId);
    } catch (backupFolderError) {
      backupFolderAccessible = false;
    }
  }
  let dailyBackupTriggerInstalled = false;
  try {
    dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (triggerError) {
    dailyBackupTriggerInstalled = false;
  }
  const recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  const backupReady = backupFolderAccessible && dailyBackupTriggerInstalled && recentSuccessfulBackup;
  const ready = validation.valid && googleOAuthConfigured && backupReady;
  return success_({
    status: ready ? 'ready' : 'not_ready',
    checks: {
      spreadsheetAccessible: true,
      schemaReady: validation.valid,
      googleOAuthConfigured: googleOAuthConfigured,
      backupFolderAccessible: backupFolderAccessible,
      dailyBackupTriggerInstalled: dailyBackupTriggerInstalled,
      recentSuccessfulBackup: recentSuccessfulBackup,
      backupReady: backupReady,
      missingSheetCount: validation.missingSheets.length,
      invalidSchemaSheetCount: validation.invalidSheets.length
    }
  });
}


/**
 * Read-only administrator diagnostic. Run manually from the Apps Script editor.
 * Reports missing sheet names and readiness flags without exposing IDs, tokens,
 * email domains, or changing the database.
 */

/**
 * One-time administrator workflow for a legacy/incomplete database.
 * Sequence: verified full snapshot -> non-destructive schema reconciliation
 * -> daily backup trigger -> verified post-migration backup -> readiness report.
 * Never clears operational records and never changes registration policy.
 */
function prepareBackendAfterVerifiedBackup() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  if (!spreadsheetId) throw new Error('Isi Script Property HDOS_SPREADSHEET_ID terlebih dahulu.');
  if (!String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()) {
    throw new Error('Isi Script Property GOOGLE_CLIENT_ID sebelum persiapan backend.');
  }

  // The backup routine creates a dedicated folder if none is configured and
  // verifies the entire copied spreadsheet before returning success.
  const preMigrationBackup = createDatabaseBackup();
  if (!preMigrationBackup || preMigrationBackup.success !== true) {
    throw new Error('Backup sebelum migrasi belum terverifikasi; setup dibatalkan.');
  }

  // setup() reconciles sheet/header schemas by field name and preserves
  // unknown columns. It does not clear operational rows or create demo users.
  setup();
  const triggerId = installDailyDatabaseBackupTrigger();

  // Readiness requires a recent successful backup of the post-migration schema.
  const postMigrationBackup = createDatabaseBackup();
  const diagnostic = diagnoseBackendSetup();
  return {
    success: true,
    preMigrationBackup: preMigrationBackup,
    postMigrationBackup: postMigrationBackup,
    dailyBackupTriggerId: triggerId,
    diagnostic: diagnostic,
    note: diagnostic.ready
      ? 'Backend siap menurut pemeriksaan konfigurasi; lanjutkan UAT akun dan modul.'
      : 'Migrasi schema dan backup selesai, tetapi readiness masih memerlukan konfigurasi administrator yang ditampilkan pada diagnostic.'
  };
}

function diagnoseBackendSetup() {
  const properties = PropertiesService.getScriptProperties();
  const report = {
    checkedAt: new Date().toISOString(),
    spreadsheetConfigured: Boolean(String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim()),
    googleOAuthConfigured: Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()),
    missingSheets: [],
    invalidSchemaSheets: [],
    backupFolderAccessible: false,
    dailyBackupTriggerInstalled: false,
    recentSuccessfulBackup: false
  };

  let spreadsheet = null;
  try {
    spreadsheet = getSpreadsheet_();
    const validation = validateDatabaseSpreadsheet_(spreadsheet);
    report.spreadsheetAccessible = true;
    report.missingSheets = validation.missingSheets;
    report.invalidSchemaSheets = validation.invalidSheets;
  } catch (error) {
    report.spreadsheetAccessible = false;
    report.spreadsheetError = String(error && error.message || error);
  }

  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  if (backupFolderId) {
    try {
      const folder = DriveApp.getFolderById(backupFolderId);
      report.backupFolderAccessible = Boolean(folder && folder.getId() === backupFolderId);
    } catch (error) {
      report.backupFolderAccessible = false;
    }
  }

  try {
    report.dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (error) {
    report.dailyBackupTriggerInstalled = false;
  }

  if (spreadsheet && backupFolderId) {
    report.recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  }

  report.backupReady = report.backupFolderAccessible &&
    report.dailyBackupTriggerInstalled && report.recentSuccessfulBackup;
  report.schemaReady = report.spreadsheetAccessible &&
    report.missingSheets.length === 0 && report.invalidSchemaSheets.length === 0;
  report.ready = report.schemaReady && report.googleOAuthConfigured && report.backupReady;

  Logger.log('HDOS BACKEND DIAGNOSTIC: ' + JSON.stringify(report, null, 2));
  return report;
}

function getSpreadsheet_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error('Script Property HDOS_SPREADSHEET_ID belum dikonfigurasi.');
  return SpreadsheetApp.openById(spreadsheetId);
}


function getSheet_(
  name
) {
  const spreadsheet = getSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet && ENTITY_SCHEMAS[name]) {
    sheet = spreadsheet.insertSheet(name);
    sheet.getRange(1, 1, 1, ENTITY_SCHEMAS[name].length).setValues([ENTITY_SCHEMAS[name]]);
    sheet.setFrozenRows(1);
  }
  if (!sheet) throw new Error('Sheet tidak ditemukan: ' + name);
  return sheet;
}


// ============================================================
// CRUD — READ ALL
// ============================================================

function readRecentAuditLogs_(limit) {
  const sheet = getSheet_('audit_logs');
  const lastRow = sheet.getLastRow();
  const columnCount = sheet.getLastColumn();
  if (lastRow < 2 || columnCount < 1) return [];
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 500));
  const startRow = Math.max(2, lastRow - safeLimit + 1);
  const values = sheet.getRange(startRow, 1, lastRow - startRow + 1, columnCount).getValues();
  return values.filter(function(row) {
    return row[0] !== '' && row[0] !== null && row[0] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  }).reverse();
}


function readAll_(
  entity
) {
  const sheet = getSheet_(entity);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return [];

  // Read the register in one Spreadsheet request. The former row-by-row
  // getRange calls scaled poorly and could time out as operational records grew.
  const values = sheet.getRange(1, 1, lastRow, columnCount).getValues();
  const headers = values[0].map(function(value) {
    return String(value || '').trim();
  });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');

  // Locate records by the header name, not by column A. Some existing HDOS
  // workbooks have a blank leading column, which otherwise hides every row.
  return values.slice(1).filter(function(row) {
    return row[idIndex] !== '' && row[idIndex] !== null && row[idIndex] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  });
}


// ============================================================
// CRUD — READ ONE
// ============================================================

function readOne_(
  entity,
  id
) {
  const sheet =
    getSheet_(
      entity
    );

  const rowNumber =
    findRecordRow_(
      sheet,
      id
    );

  if (!rowNumber) {
    throw httpError_(
      404,
      'Record not found'
    );
  }

  return parseRow_(
    sheet,
    rowNumber
  );
}


// ============================================================
// CRUD — CREATE
// ============================================================

function normalizeCreateValue_(value) {
  if (Array.isArray(value)) return value.map(normalizeCreateValue_);
  if (value && typeof value === 'object') {
    const normalized = {};
    Object.keys(value).sort().forEach(function(key) {
      normalized[key] = normalizeCreateValue_(value[key]);
    });
    return normalized;
  }
  return value;
}

function createPayloadFingerprint_(payload) {
  const canonical = JSON.stringify(normalizeCreateValue_(payload || {}));
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    canonical,
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(digest);
}

function isSameCreatePayload_(existing, payload) {
  // New records retain the original CREATE fingerprint. This remains stable
  // even after later UPDATE operations change the live operational fields.
  if (existing && existing._createFingerprint) {
    return existing._createFingerprint === createPayloadFingerprint_(payload);
  }

  // Backward compatibility for records created before fingerprints existed.
  return Object.keys(payload || {}).every(function(key) {
    return JSON.stringify(normalizeCreateValue_(existing[key])) ===
      JSON.stringify(normalizeCreateValue_(payload[key]));
  });
}

function getExistingRecordForCreate_(sheet, id, user, payload) {
  const rowNumber = findRecordRow_(sheet, id);
  if (!rowNumber) return null;
  const existing = parseRow_(sheet, rowNumber);
  if (!isAdminCGG_(user) && !isRecordVisibleToUser_(existing, user)) {
    throw httpError_(403, 'ID record sudah digunakan di luar cakupan perusahaan Anda.');
  }
  if (payload && !isSameCreatePayload_(existing, payload)) {
    throw httpError_(409, 'ID record sudah pernah digunakan untuk data yang berbeda. Periksa antrean dan buat laporan baru jika memang merupakan kejadian berbeda.');
  }
  return existing;
}

function createRecord_(
  entity,
  payload,
  user
) {
  const sheet =
    getSheet_(
      entity
    );

  const safePayload =
    isObject_(
      payload
    )
      ? payload
      : {};

  const now =
    new Date().toISOString();


  // ----------------------------------------------------------
  // PRESERVE LOCAL ID
  // ----------------------------------------------------------

  const id =
    typeof safePayload.id ===
      'string' &&
    safePayload.id.trim()
      ? safePayload.id.trim()
      : Utilities.getUuid();


  // ----------------------------------------------------------
  // IDEMPOTENCY
  // ----------------------------------------------------------

  const existing = getExistingRecordForCreate_(sheet, id, user, safePayload);
  if (existing) {
    // Complete the CREATE audit if the original request committed its record
    // but failed before the audit append/response completed.
    logAudit_(user, 'CREATE', entity, id, { code: existing.code }, 'CREATE:' + entity + ':' + id);
    return existing;
  }


  // ----------------------------------------------------------
  // TIMESTAMP
  // ----------------------------------------------------------

  const createdAt =
    typeof safePayload.createdAt ===
        'string' &&
      safePayload.createdAt
      ? safePayload.createdAt
      : now;

  const updatedAt =
    typeof safePayload.updatedAt ===
        'string' &&
      safePayload.updatedAt
      ? safePayload.updatedAt
      : now;


  // ----------------------------------------------------------
  // SCHEMA
  // ----------------------------------------------------------

  const headers =
    ENTITY_SCHEMAS[
      entity
    ];

  if (!headers) {
    throw new Error(
      'Schema entity tidak ditemukan: ' +
        entity
    );
  }


  // ----------------------------------------------------------
  // LOCK CONCURRENT CREATE
  // ----------------------------------------------------------

  const lock =
    LockService
      .getScriptLock();

  let item;

  lock.waitLock(
    10000
  );

  try {

    // Recheck after lock to prevent duplicate records and duplicate
    // human-readable codes when two devices create records concurrently.
    const duplicate = getExistingRecordForCreate_(sheet, id, user, safePayload);
    if (duplicate) return duplicate;

    // Allocate a monotonic per-entity/year sequence while holding the
    // Script Lock. The sequence is derived from existing codes, not row
    // positions, so deleting a trailing row cannot recycle an issued code.
    const suppliedCode = typeof safePayload.code === 'string' ? safePayload.code.trim() : '';
    const code = suppliedCode || buildEntityCode_(entity, sheet);
    if (isEntityCodeInUse_(sheet, code)) {
      throw httpError_(409, 'Nomor register ' + code + ' sudah digunakan. Muat ulang data dan coba kembali.');
    }

    // Canonical item is assembled inside the same critical section as
    // the duplicate check and append.
    item = Object.assign({}, safePayload, {
      id: id,
      _createFingerprint: createPayloadFingerprint_(safePayload),
      code: code,
      createdAt: createdAt,
      updatedAt: updatedAt,
      status: safePayload.status || 'OPEN'
    });

    sheet.appendRow(
      buildEntityRow_(
        entity,
        item,
        headers
      )
    );

    SpreadsheetApp.flush();

  } finally {
    lock.releaseLock();
  }


  // ----------------------------------------------------------
  // AUDIT
  // ----------------------------------------------------------

  logAudit_(
    user,
    'CREATE',
    entity,
    id,
    { code: item.code },
    'CREATE:' + entity + ':' + id
  );

  return item;
}


// ============================================================
// CRUD — UPDATE
// ============================================================

function isExpectedPicaStateCurrent_(current, expected) {
  if (!expected) return true;
  const currentStages = current && current.approvalStages || {};
  const expectedStages = expected.approvalStages || {};
  return String(current && current.status || '').toUpperCase() === String(expected.status || '').toUpperCase() &&
    ['foreman', 'spvHse', 'ktt'].every(function(stage) {
      return (currentStages[stage] === true) === (expectedStages[stage] === true);
    });
}

function isExpectedRecordVersionCurrent_(current, expectedUpdatedAt) {
  if (expectedUpdatedAt === null || expectedUpdatedAt === undefined || expectedUpdatedAt === '') return true;
  return String(current && current.updatedAt || '') === String(expectedUpdatedAt);
}

function areUpdateValuesEqual_(left, right) {
  if (left === right) return true;
  if (left === null || right === null || left === undefined || right === undefined) return left === right;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++) {
      if (!areUpdateValuesEqual_(left[index], right[index])) return false;
    }
    return true;
  }
  if (typeof left === 'object' || typeof right === 'object') {
    if (typeof left !== 'object' || typeof right !== 'object') return false;
    // Update payloads may intentionally contain partial nested objects
    // (for example riskMatrix or approvalStages, which the API merges).
    // Treat the payload as applied when every submitted nested key matches
    // the persisted record; unrelated server-side nested keys may remain.
    const expectedKeys = Object.keys(right);
    for (let index = 0; index < expectedKeys.length; index++) {
      const key = expectedKeys[index];
      if (!Object.prototype.hasOwnProperty.call(left, key) ||
          !areUpdateValuesEqual_(left[key], right[key])) return false;
    }
    return true;
  }
  return false;
}

function isUpdatePayloadAlreadyApplied_(current, payload) {
  if (!current || !isObject_(payload)) return false;
  const keys = Object.keys(payload).filter(function(key) {
    // updatedAt is deliberately changed by the server after each successful write.
    return key !== 'updatedAt';
  });
  if (keys.length === 0) return false;
  return keys.every(function(key) {
    return areUpdateValuesEqual_(current[key], payload[key]);
  });
}

function updateRecord_(
  entity,
  id,
  payload,
  user,
  auditDetails,
  expectedPicaState,
  expectedRecordUpdatedAt
) {
  const sheet = getSheet_(entity);
  const headers = ENTITY_SCHEMAS[entity];
  if (!headers) throw new Error('Schema entity tidak ditemukan: ' + entity);
  const safePayload = isObject_(payload) ? payload : {};
  const lock = LockService.getScriptLock();
  let item;
  let replayedUpdate = false;
  let linkedHazardUpdate = null;
  let linkedHazardRollback = null;

  lock.waitLock(10000);
  try {
    const rowNumber = findRecordRow_(sheet, id);
    if (!rowNumber) throw httpError_(404, 'Record not found');
    const old = parseRow_(sheet, rowNumber);

    const recordVersionCurrent = isExpectedRecordVersionCurrent_(old, expectedRecordUpdatedAt);
    replayedUpdate = !recordVersionCurrent && isUpdatePayloadAlreadyApplied_(old, safePayload);

    // A successful update may reach the Spreadsheet while its response is lost.
    // When the same queued payload is replayed against the newer version, accept
    // it as already applied instead of converting a successful write into 409.
    if (replayedUpdate) {
      item = old;
    } else {
      // Reject PICA writes validated against a stale approval state.
      if (entity === 'picas' && !isExpectedPicaStateCurrent_(old, expectedPicaState)) {
        throw httpError_(409, 'PICA telah diperbarui oleh pengguna lain. Muat ulang data sebelum melanjutkan persetujuan.');
      }

      // Reject stale edits for every operational entity, not only PICA approvals.
      if (!recordVersionCurrent) {
        throw httpError_(409, 'Data telah diperbarui oleh pengguna lain. Muat ulang data sebelum menyimpan perubahan.');
      }

      item = Object.assign({}, old, safePayload, {
        id: String(id),
        code: old.code,
        createdAt: old.createdAt,
        updatedAt: new Date().toISOString(),
        // The original CREATE fingerprint is server-owned immutable metadata.
        // Never accept a client-supplied replacement during a later UPDATE.
        _createFingerprint: old._createFingerprint
      });

      if (entity === 'hazards' && safePayload.riskMatrix && isObject_(safePayload.riskMatrix)) {
        item.riskMatrix = Object.assign({}, old.riskMatrix || {}, safePayload.riskMatrix);
      }

      if (entity === 'picas' && safePayload.approvalStages && isObject_(safePayload.approvalStages)) {
        item.approvalStages = Object.assign({}, old.approvalStages || {}, safePayload.approvalStages);
      }

      const oldPicaRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
      try {
        sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
          buildEntityRow_(entity, item, headers)
        ]);
        // A Hazard-origin PICA and its source Hazard form one logical closure.
        // Keep a rollback snapshot so a failed flush cannot leave only one side closed.
        if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
            String(old.status || '').toUpperCase() !== 'CLOSED') {
          linkedHazardRollback = {};
          linkedHazardUpdate = syncHazardClosedFromPica_(item, linkedHazardRollback);
        }
        SpreadsheetApp.flush();
      } catch (writeError) {
        let rollbackError = null;
        try {
          if (linkedHazardRollback && linkedHazardRollback.sheet && linkedHazardRollback.rowNumber &&
              linkedHazardRollback.previousRowValues) {
            linkedHazardRollback.sheet.getRange(
              linkedHazardRollback.rowNumber, 1, 1, linkedHazardRollback.previousRowValues.length
            ).setValues([linkedHazardRollback.previousRowValues]);
          }
          sheet.getRange(rowNumber, 1, 1, headers.length).setValues([oldPicaRowValues]);
          SpreadsheetApp.flush();
        } catch (errorDuringRollback) {
          rollbackError = errorDuringRollback;
        }
        if (rollbackError) {
          throw new Error('Penutupan PICA/Hazard gagal dan rollback tidak tuntas: ' +
            String(rollbackError && rollbackError.message || rollbackError) +
            '. Kesalahan awal: ' + String(writeError && writeError.message || writeError));
        }
        throw writeError;
      }
    }
  } finally {
    lock.releaseLock();
  }

  // Always attempt the same version-scoped audit event, including on replay.
  // If an earlier audit append failed, the retry completes it; if it succeeded,
  // deterministic event identity prevents a duplicate row.
  const updateAuditKey = 'UPDATE:' + entity + ':' + id + ':' + String(item.updatedAt || '');
  logAudit_(user, 'UPDATE', entity, id, auditDetails, updateAuditKey);
  if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
      String(item.source || '').trim().toUpperCase() === 'HAZARD') {
    const hazard = linkedHazardUpdate || findLinkedHazardForPica_(item);
    if (hazard) {
      logAudit_(user, 'AUTO_CLOSE_FROM_PICA', 'hazards', hazard.id, {
        hazardCode: hazard.code,
        sourcePicaCode: item.code,
        reason: 'PICA telah ditutup setelah persetujuan Foreman Safety dan SPV HSE.'
      }, 'AUTO_CLOSE_FROM_PICA:' + id + ':' + String(item.updatedAt || ''));
    }
  }
  return item;
}

/**
 * Closes the Hazard register record linked to a successfully closed Hazard-origin PICA.
 * Matching is tenant-scoped and performed while updateRecord_ holds the script lock.
 */
function findLinkedHazardForPica_(pica) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) return null;
  const sheet = getSheet_('hazards');
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() === sourceRefCode &&
        String(hazard.companyCode || '').trim().toUpperCase() === companyCode) return hazard;
  }
  return null;
}

function syncHazardClosedFromPica_(pica, rollbackContext) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) throw new Error('Referensi Hazard dan perusahaan pada PICA wajib tersedia untuk penutupan.');

  const sheet = getSheet_('hazards');
  const headers = ENTITY_SCHEMAS.hazards;
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() !== sourceRefCode ||
        String(hazard.companyCode || '').trim().toUpperCase() !== companyCode) continue;
    if (String(hazard.status || '').trim().toUpperCase() === 'CLOSED') return null;

    const previousRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
    if (rollbackContext) {
      rollbackContext.sheet = sheet;
      rollbackContext.rowNumber = rowNumber;
      rollbackContext.previousRowValues = previousRowValues;
    }
    const updated = Object.assign({}, hazard, {
      status: 'CLOSED',
      updatedAt: new Date().toISOString()
    });
    sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
      buildEntityRow_('hazards', updated, headers)
    ]);
    return updated;
  }
  throw new Error('Hazard sumber ' + sourceRefCode + ' tidak ditemukan pada perusahaan ' + companyCode + '; PICA tidak dapat ditutup.');
}

// ============================================================
// PARSE SHEET ROW
// ============================================================

function parseRowValues_(sheetName, headers, row) {
  const normalized = {};
  headers.forEach(function(header, index) {
    if (header !== 'payload') normalized[header] = row[index];
  });

  let payload = {};
  const payloadIndex = headers.indexOf('payload');
  if (payloadIndex >= 0) {
    try {
      payload = JSON.parse(String(row[payloadIndex] || '{}'));
    } catch (error) {
      payload = {};
    }
  }

  const result = Object.assign({}, payload, normalized);

  if (sheetName === 'hazards') {
    result.riskMatrix = {
      severity: Number(normalized.severity || (payload.riskMatrix && payload.riskMatrix.severity) || 0),
      likelihood: Number(normalized.likelihood || (payload.riskMatrix && payload.riskMatrix.likelihood) || 0),
      score: Number(normalized.riskScore || (payload.riskMatrix && payload.riskMatrix.score) || 0),
      level: String(normalized.riskLevel || (payload.riskMatrix && payload.riskMatrix.level) || '')
    };
  }

  if (sheetName === 'picas') {
    result.approvalStages = {
      foreman: Boolean(normalized.foremanApproval || (payload.approvalStages && payload.approvalStages.foreman)),
      spvHse: Boolean(normalized.spvHseApproval || (payload.approvalStages && payload.approvalStages.spvHse))
    };
  }

  return result;
}

function parseRow_(
  sheet,
  rowNumber
) {
  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return {};
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const row = sheet.getRange(rowNumber, 1, 1, columnCount).getValues()[0];
  return parseRowValues_(sheet.getName(), headers, row);
}


// ============================================================
// BUILD NORMALIZED SHEET ROW
// ============================================================

function buildEntityRow_(
  entity,
  item,
  headers
) {
  return headers.map(
    function(header) {

      // ------------------------------------------------------
      // CANONICAL JSON
      // ------------------------------------------------------

      if (
        header ===
          'payload'
      ) {
        return JSON.stringify(
          item
        );
      }


      // ------------------------------------------------------
      // HAZARD NESTED RISK MATRIX
      // ------------------------------------------------------

      if (
        entity ===
          'hazards' &&
        header ===
          'severity'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'severity'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'likelihood'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'likelihood'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskScore'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'score'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskLevel'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'level'
          ],
          ''
        );
      }


      // ------------------------------------------------------
      // HAZARD AI SUGGESTIONS
      // ------------------------------------------------------

      if (
        header ===
          'aiSuggestions'
      ) {
        const value =
          item.aiSuggestions;

        return Array.isArray(
          value
        )
          ? value.join(
              ' | '
            )
          : String(
              value || ''
            );
      }


      // ------------------------------------------------------
      // PICA NESTED APPROVAL
      // ------------------------------------------------------

      if (
        entity ===
          'picas' &&
        header ===
          'foremanApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'foreman'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'spvHseApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'spvHse'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'kttApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'ktt'
            ],
            false
          )
        );
      }


      // ------------------------------------------------------
      // NULL / UNDEFINED
      // ------------------------------------------------------

      const value =
        item[header];

      if (
        value ===
          undefined ||
        value ===
          null
      ) {
        return '';
      }


      // ------------------------------------------------------
      // ARRAY
      // ------------------------------------------------------

      if (
        Array.isArray(
          value
        )
      ) {
        return value.join(
          ' | '
        );
      }


      // ------------------------------------------------------
      // OBJECT
      // ------------------------------------------------------

      if (
        typeof value ===
          'object'
      ) {
        return JSON.stringify(
          value
        );
      }


      return value;
    }
  );
}


// ============================================================
// FIND RECORD BY ID
// ============================================================

function findRecordRow_(
  sheet,
  id
) {
  const lastRow =
    sheet.getLastRow();

  if (
    lastRow < 2
  ) {
    return null;
  }

  const lastColumn = sheet.getLastColumn();
  if (lastColumn < 1) return null;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const ids = sheet.getRange(2, idIndex + 1, lastRow - 1, 1).getValues();

  for (
    let i = 0;
    i < ids.length;
    i++
  ) {
    if (
      String(
        ids[i][0]
      ) ===
      String(id)
    ) {
      return i + 2;
    }
  }

  return null;
}


// ============================================================
// ENTITY CODE
// ============================================================

function getEntityCodePrefix_(entity) {
  const prefixMap = {
    inspections: 'INS',
    hazards: 'HAZ',
    picas: 'PICA',
    incidents: 'INC'
  };
  return prefixMap[entity] || String(entity || '').slice(0, 3).toUpperCase();
}

/**
 * Checks a human-readable code against the entity's code column.
 * Header lookup keeps this safe if columns are reordered or legacy columns exist.
 */
function isEntityCodeInUse_(sheet, code) {
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const codeIndex = headers.indexOf('code');
  if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const values = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
  const normalized = String(code || '').trim().toUpperCase();
  return values.some(function(row) {
    return String(row[0] || '').trim().toUpperCase() === normalized;
  });
}

/**
 * Generates the next numeric sequence for the current year.
 * Existing non-numeric legacy codes remain untouched and are not rewritten.
 */
function buildEntityCode_(entity, sheet) {
  const prefix = getEntityCodePrefix_(entity);
  const year = new Date().getFullYear();
  const expectedStart = prefix + '-' + year + '-';
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  let maxSequence = 0;
  const sequenceProperty = 'HDOS_CODE_SEQUENCE_' + String(entity || '').toUpperCase() + '_' + year;
  const properties = PropertiesService.getScriptProperties();
  const persistedSequence = Number(properties.getProperty(sequenceProperty) || 0);
  if (Number.isFinite(persistedSequence) && persistedSequence > 0) {
    maxSequence = Math.floor(persistedSequence);
  }

  if (lastRow >= 2 && lastColumn >= 1) {
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
      .map(function(value) { return String(value || '').trim(); });
    const codeIndex = headers.indexOf('code');
    if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
    const codes = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
    codes.forEach(function(row) {
      const existing = String(row[0] || '').trim();
      if (existing.indexOf(expectedStart) !== 0) return;
      const suffix = existing.slice(expectedStart.length);
      if (!/^\d+$/.test(suffix)) return;
      maxSequence = Math.max(maxSequence, Number(suffix));
    });
  }

  let candidate;
  do {
    maxSequence += 1;
    candidate = expectedStart + String(maxSequence).padStart(3, '0');
  } while (isEntityCodeInUse_(sheet, candidate));

  // Persist the high-water mark so a deleted trailing row cannot cause an
  // issued register number to be recycled by a later submission.
  properties.setProperty(sequenceProperty, String(maxSequence));
  return candidate;
}


// ============================================================
// AUDIT TRAIL
// ============================================================

function logAudit_(
  user,
  action,
  entity,
  recordId,
  details,
  idempotencyKey
) {
  const sheet = getSheet_('audit_logs');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // Deterministic event IDs make audit writes safely replayable after a
    // committed operational write whose audit append or HTTP response failed.
    const id = idempotencyKey
      ? 'AUDIT-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(
          Utilities.DigestAlgorithm.SHA_256,
          String(idempotencyKey),
          Utilities.Charset.UTF_8
        )).replace(/=+$/g, '').slice(0, 32)
      : Utilities.getUuid();
    if (idempotencyKey && findRecordRow_(sheet, id)) return;
    const now = new Date().toISOString();
    // Timestamp + UUID fragment prevents audit-code reuse if rows are
    // removed and remains unique under concurrent writes protected by this lock.
    const code = 'AUD-' + new Date().getFullYear() + '-' +
      Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Makassar', 'yyyyMMdd-HHmmss') +
      '-' + id.replace(/-/g, '').slice(0, 8).toUpperCase();
    const auditPayload = {
      action: action,
      entity: entity,
      recordId: recordId,
      userId: user.id,
      email: user.email,
      roles: user.roles || [],
      timestamp: now,
      details: details || {}
    };
    sheet.appendRow([
      id,
      code,
      JSON.stringify(auditPayload),
      'RECORDED',
      now,
      now
    ]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}


// ============================================================
// UTILITIES
// ============================================================

function getNestedValue_(
  object,
  path,
  fallback
) {
  let current =
    object;

  for (
    let i = 0;
    i < path.length;
    i++
  ) {
    if (
      current ===
        null ||
      current ===
        undefined
    ) {
      return fallback;
    }

    current =
      current[
        path[i]
      ];
  }

  return (
    current ===
        undefined ||
      current ===
        null
  )
    ? fallback
    : current;
}


function parseJSON_(
  text
) {
  try {
    return typeof text ===
      'string'
      ? JSON.parse(
          text
        )
      : (
          text || {}
        );
  } catch (err) {
    return {};
  }
}


function isObject_(
  value
) {
  return (
    value !==
      null &&
    typeof value ===
      'object' &&
    !Array.isArray(
      value
    )
  );
}


function httpError_(
  status,
  message
) {
  const err =
    new Error(
      message
    );

  err.status =
    Number(
      status
    );

  return err;
}


function getErrorStatus_(
  err
) {
  return (
    err &&
    Number(
      err.status
    )
  ) || 500;
}
/**
 * Run manually ONLY after making a Spreadsheet backup.
 * Clears operational/demo rows while preserving headers, users, and audit history.
 * This helper is intentionally not called by setup() or by web requests.
 */
function clearOperationalDataForCleanStart() {
  const confirmation = PropertiesService.getScriptProperties().getProperty('CONFIRM_CLEAN_START');
  if (confirmation !== 'DELETE_HDOS_OPERATIONAL_DATA') {
    throw new Error('Untuk mengonfirmasi penghapusan, set Script Property CONFIRM_CLEAN_START=DELETE_HDOS_OPERATIONAL_DATA setelah membuat backup.');
  }
  const ss = getSpreadsheet_();
  const sheetNames = ['inspections', 'hazards', 'picas', 'incidents', 'repository', 'form-definition', 'contractor', 'maps', 'photos', 'inspection-draft'];
  const result = [];
  sheetNames.forEach(function(name) {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    if (lastRow > 1 && lastColumn > 0) {
      sheet.getRange(2, 1, lastRow - 1, lastColumn).clearContent();
      result.push(name + ': ' + (lastRow - 1) + ' baris dihapus');
    } else {
      result.push(name + ': kosong');
    }
  });
  PropertiesService.getScriptProperties().deleteProperty('CONFIRM_CLEAN_START');
  Logger.log('Pembersihan data operasional selesai. Akun users dan audit_logs dipertahankan. ' + result.join(' | '));
  return result;
}


/**
 * Create a full Google Drive copy of the central HDOS Spreadsheet.
 * Run manually for an immediate backup, or install the daily trigger below.
 */
function createDatabaseBackup() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let logSheet = null;
  const backupId = Utilities.getUuid();
  const createdAt = new Date().toISOString();
  let fileName = '';
  try {
    const spreadsheet = getSpreadsheet_();
    const properties = PropertiesService.getScriptProperties();
    const configuredFolderId = properties.getProperty('HDOS_BACKUP_FOLDER_ID');
    let folder;
    if (configuredFolderId) {
      folder = DriveApp.getFolderById(configuredFolderId);
    } else {
      folder = DriveApp.createFolder('CGG HDOS Database Backups');
      properties.setProperty('HDOS_BACKUP_FOLDER_ID', folder.getId());
    }

    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    fileName = 'CGG_HDOS_DB_BACKUP_' + timestamp;
    logSheet = getSheet_('backup_logs');

    const backupFile = DriveApp.getFileById(spreadsheet.getId()).makeCopy(fileName, folder);
    // Confirm the Drive copy is readable before recording a successful backup.
    const verifiedBackup = DriveApp.getFileById(backupFile.getId());
    if (!verifiedBackup || verifiedBackup.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan backup tidak dapat diverifikasi sebagai Google Spreadsheet.');
    }
    // Verify that the copied spreadsheet opens and retains every required HDOS
    // sheet/header before logging the backup as successful.
    const backupSpreadsheet = SpreadsheetApp.openById(verifiedBackup.getId());
    // This is deliberately a pre-migration snapshot: do not require the live
    // database schema to be ready before allowing a backup. Compare every
    // existing source sheet and every populated cell so legacy/incomplete
    // schemas can still be safely backed up before setup() reconciles headers.
    const snapshotComparison = compareAllSpreadsheetSnapshots_(spreadsheet, backupSpreadsheet);
    if (!snapshotComparison.valid) throw new Error('Salinan backup berbeda dari sumber: ' + snapshotComparison.mismatches.join('; '));

    logSheet.appendRow([backupId, createdAt, verifiedBackup.getId(), verifiedBackup.getName(), 'SUCCESS', 'SCRIPT', 'Database Spreadsheet berhasil dicadangkan dan diverifikasi di Google Drive.']);
    SpreadsheetApp.flush();
    Logger.log('Backup HDOS berhasil dan terverifikasi: ' + verifiedBackup.getId());
    return { success: true, fileId: verifiedBackup.getId(), fileName: verifiedBackup.getName(), createdAt: createdAt };
  } catch (error) {
    if (!logSheet) {
      try { logSheet = getSheet_('backup_logs'); } catch (logSheetError) { /* preserve original backup error */ }
    }
    if (logSheet) {
      try {
        logSheet.appendRow([backupId, createdAt, '', fileName, 'FAILED', 'SCRIPT', String(error && error.message || error)]);
        SpreadsheetApp.flush();
      } catch (loggingError) {
        Logger.log('Gagal mencatat kegagalan backup: ' + String(loggingError && loggingError.message || loggingError));
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Create a non-destructive recovery copy from a verified HDOS backup.
 * This function never changes HDOS_SPREADSHEET_ID or overwrites the live database.
 * Run manually from the Apps Script editor as the authorized database owner.
 *
 * @param {string} backupFileId Google Drive ID returned by createDatabaseBackup().
 * @return {{success:boolean,fileId:string,fileName:string,url:string}}
 */
function createDatabaseRecoveryCopy(backupFileId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let recoveryFile = null;
  try {
    const sourceId = String(backupFileId || '').trim();
    if (!sourceId) throw new Error('ID file backup wajib diisi.');
    const properties = PropertiesService.getScriptProperties();
    const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
    if (!backupFolderId) throw new Error('Folder backup belum dikonfigurasi.');

    const sourceFile = DriveApp.getFileById(sourceId);
    if (sourceFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('File sumber bukan Google Spreadsheet.');
    }
    if (sourceFile.getName().indexOf('CGG_HDOS_DB_BACKUP_') !== 0) {
      throw new Error('File sumber bukan backup HDOS yang dikenali.');
    }
    const parents = sourceFile.getParents();
    let belongsToBackupFolder = false;
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) {
        belongsToBackupFolder = true;
        break;
      }
    }
    if (!belongsToBackupFolder) {
      throw new Error('File sumber tidak berada di folder backup HDOS yang dikonfigurasi.');
    }

    const folder = DriveApp.getFolderById(backupFolderId);
    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    const recoveryName = 'CGG_HDOS_RECOVERY_COPY_' + timestamp;
    recoveryFile = sourceFile.makeCopy(recoveryName, folder);
    if (recoveryFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan pemulihan bukan Google Spreadsheet.');
    }

    const recoveredSpreadsheet = SpreadsheetApp.openById(recoveryFile.getId());
    const recoveryValidation = validateDatabaseSpreadsheet_(recoveredSpreadsheet);
    if (!recoveryValidation.valid) {
      throw new Error('Validasi salinan pemulihan gagal. Sheet hilang: ' + recoveryValidation.missingSheets.join(', ') + '; skema tidak valid: ' + recoveryValidation.invalidSheets.join(', ') + '.');
    }
    const recoveryComparison = compareDatabaseSpreadsheetSnapshots_(SpreadsheetApp.openById(sourceId), recoveredSpreadsheet);
    if (!recoveryComparison.valid) throw new Error('Salinan pemulihan berbeda dari backup sumber: ' + recoveryComparison.mismatches.join('; '));

    const logSheet = getSheet_('backup_logs');
    logSheet.appendRow([Utilities.getUuid(), new Date().toISOString(), recoveryFile.getId(), recoveryName, 'RECOVERY_COPY_VERIFIED', 'SCRIPT', 'Salinan pemulihan diverifikasi; database aktif tidak diubah. Sumber backup: ' + sourceId]);
    SpreadsheetApp.flush();
    return {
      success: true,
      fileId: recoveryFile.getId(),
      fileName: recoveryName,
      url: 'https://docs.google.com/spreadsheets/d/' + recoveryFile.getId() + '/edit',
      liveDatabaseChanged: false
    };
  } catch (error) {
    if (recoveryFile) {
      try { recoveryFile.setTrashed(true); } catch (cleanupError) {
        Logger.log('Salinan pemulihan gagal divalidasi dan tidak dapat dipindahkan ke sampah: ' + recoveryFile.getId());
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Install or replace the daily 02:00 backup trigger.
 * The hour uses the Apps Script project's configured timezone.
 */
function installDailyDatabaseBackupTrigger() {
  const handler = 'createDatabaseBackup';
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === handler) ScriptApp.deleteTrigger(trigger);
  });
  const trigger = ScriptApp.newTrigger(handler).timeBased().everyDays(1).atHour(2).create();
  Logger.log('Backup harian HDOS terpasang pada pukul 02:00 timezone project. Trigger: ' + trigger.getUniqueId());
  return trigger.getUniqueId();
}

/**
 * Jalankan fungsi ini secara manual dari editor Apps Script satu kali
 * untuk memunculkan dialog otorisasi Google Drive bagi pemilik/deployer script.
 */
function authorizeRepositoryDriveAccess() {
  var folderName = 'CGG HDOS Repository';
  var folders = DriveApp.getFoldersByName(folderName);
  var props = PropertiesService.getScriptProperties();
  var configuredId = props.getProperty('HDOS_REPOSITORY_FOLDER_ID');
  if (configuredId) {
    var configuredFolder = DriveApp.getFolderById(configuredId);
    Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + configuredFolder.getId());
    return configuredFolder.getId();
  }
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
  props.setProperty('HDOS_REPOSITORY_FOLDER_ID', folder.getId());
  Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + folder.getId());
  return folder.getId();
}, 'i')).test(evidenceFile.getMimeType())) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
    } catch (evidenceError) {
      return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum mengajukan PICA.');
    }
    requestedPayload.submittedAt = new Date().toISOString();
    requestedPayload.closeRequestedAt = requestedPayload.submittedAt;
    requestedPayload.rejectionReason = '';
  }

  if (nextStatus === 'CLOSED' && oldStatus !== 'CLOSED') {
    if (!isFinalPicaCloser) return error_(403, 'Penutupan akhir PICA hanya dapat dilakukan SPV HSE yang telah diverifikasi.');
    // Admin CGG has an explicit emergency/administrative close override in the UI.
    // Keep the normal PIC -> WAITING_HSE -> two approvals path mandatory for SPV HSE,
    // but do not reject the documented Admin CGG direct-close workflow.
    if (!isAdmin && oldStatus !== 'WAITING_HSE') return error_(409, 'PICA belum diajukan PIC untuk validasi HSE.');
    if (isAdmin) {
      if (!['OPEN', 'PROGRESS', 'WAITING_HSE'].includes(oldStatus)) return error_(409, 'Status PICA tidak dapat ditutup langsung oleh Admin CGG.');
      if (!String(requestedPayload.correctiveAction || existingRecord.correctiveAction || '').trim()) return error_(400, 'Admin wajib mengisi tindakan perbaikan sebelum menutup PICA.');
      if (String(existingRecord.source || '').trim().toUpperCase() === 'HAZARD' && !String(requestedPayload.closureMethod || existingRecord.closureMethod || '').trim()) return error_(400, 'Admin wajib mengisi metode penutupan Hazard.');
      const evidenceFileId = String(requestedPayload.evidencePhotoFileId || existingRecord.evidencePhotoFileId || '').trim();
      const evidenceUrl = String(requestedPayload.evidencePhotoUrl || existingRecord.evidencePhotoUrl || '').trim();
      if (!evidenceFileId || !evidenceUrl) return error_(400, 'Admin wajib melampirkan foto bukti penyelesaian.');
      try {
        const evidenceFile = DriveApp.getFileById(evidenceFileId);
        const companyCode = String(existingRecord.companyCode || user.companyCode || 'CGG').trim().toUpperCase();
        const folderKey = 'HDOS_PHOTO_FOLDER_' + companyCode.replace(/[^A-Z0-9_-]/g, '_');
        const expectedFolderId = PropertiesService.getScriptProperties().getProperty(folderKey);
        let belongsToTenantFolder = false;
        const parents = evidenceFile.getParents();
        while (parents.hasNext()) if (parents.next().getId() === expectedFolderId) belongsToTenantFolder = true;
        if (!expectedFolderId || !belongsToTenantFolder || evidenceFile.getUrl() !== evidenceUrl || !/^image\\/(jpeg|png|webp)$/i.test(evidenceFile.getMimeType())) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
      } catch (evidenceError) {
        return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum menutup PICA.');
      }
    }
    const approvalStages = existingRecord.approvalStages || {};
    if (!isAdmin && (approvalStages.foreman !== true || approvalStages.spvHse !== true)) {
      return error_(409, 'Penutupan PICA memerlukan persetujuan Foreman Safety dan SPV HSE secara berurutan.');
    }
    requestedPayload.hseValidatedBy = String(user.displayName || user.email || '');
    requestedPayload.hseValidatedRole = isAdmin ? 'Admin CGG' : 'SPV HSE';
    requestedPayload.hseValidatedByUserId = String(user.id || '').trim();
    requestedPayload.hseValidatedByEmail = String(user.email || '').trim().toLowerCase();
    requestedPayload.adminOverride = isAdmin;
    requestedPayload.hseValidatedAt = new Date().toISOString();
    requestedPayload.completionDate = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
  }

  if (nextStatus === 'PROGRESS' && oldStatus === 'WAITING_HSE') {
    const approvalStages = existingRecord.approvalStages || {};
    if (approvalStages.foreman === true || approvalStages.spvHse === true) {
      return error_(409, 'PICA tidak dapat dikembalikan setelah proses persetujuan dimulai.');
    }
    if (!isHSEValidator) return error_(403, 'Hanya Foreman Safety atau SPV HSE yang dapat mengembalikan PICA kepada PIC.');
    if (!String(requestedPayload.rejectionReason || '').trim()) return error_(400, 'Alasan pengembalian wajib diisi.');
  }

  if (nextStatus !== oldStatus && ['OPEN', 'PROGRESS', 'WAITING_HSE', 'CLOSED', 'OVERDUE'].indexOf(nextStatus) === -1) {
    return error_(400, 'Status PICA tidak valid.');
  }
  return null;
}

function createSessionResponse_(user) {
  if (!isUserCompanyActive_(user)) return error_(403, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const sessionUser = { id: user.id, email: user.email, displayName: user.displayName, roles: user.roles, status: user.status, companyCode: user.companyCode || '', parentCompanyCode: user.parentCompanyCode || '', position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || '' };
  const sessionRecord = Object.assign({}, sessionUser, {
    issuedAt: Date.now(),
    expiresAt: Date.now() + (CONFIG.SESSION_TTL * 1000)
  });
  PropertiesService.getScriptProperties().setProperty('session:' + token, JSON.stringify(sessionRecord));
  CacheService.getScriptCache().put('session:' + token, JSON.stringify(sessionRecord), CONFIG.SESSION_TTL);
  return success_({ token: token, user: publicUser_(sessionUser) });
}

function passwordHash_(password, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(password), Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes);
}

// Compare fixed-format password hashes without stopping at the first differing character.
// This reduces timing leakage during hash verification; it does not replace a slow password KDF.
function constantTimeStringEquals_(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  const maxLength = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;
  for (let i = 0; i < maxLength; i++) {
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return difference === 0;
}

function migrateLegacyPassword_(user, password) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(user.id)) {
      const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
      sheet.getRange(i + 1, 3).setValue('');
      sheet.getRange(i + 1, 7, 1, 2).setValues([[passwordHash_(password, salt), salt]]);
      user.password = '';
      user.passwordHash = passwordHash_(password, salt);
      user.passwordSalt = salt;
      break;
    }
  }
}

function setGoogleSubject_(userId, subject) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(userId)) { sheet.getRange(i + 1, 9).setValue(subject); return; }
}

function isAdminCGG_(user) {
  // KTT is a technical role, never an administrator role. Only explicit Admin CGG grants administration.
  return Boolean(user && user.roles && user.roles.indexOf('Admin CGG') !== -1);
}

function isCompanyAdmin_(user) {
  return Boolean(user && user.roles && user.roles.indexOf('Company Admin') !== -1);
}

function canPublishForms_(user) {
  return isAdminCGG_(user) || isCompanyAdmin_(user);
}

function canMonitorPicas_(user) {
  if (!user) return false;
  const roles = user.roles || [];
  return isAdminCGG_(user) || isCompanyAdmin_(user) ||
    (user.roleVerified === true && roles.some(function(role) {
      return ['Foreman Safety', 'SPV HSE'].indexOf(role) >= 0;
    }));
}

function isReadOnlyController_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function isCompanyScopedRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) >= 0; });
}

function canManageCompany_(actor, targetCompanyCode) {
  if (isAdminCGG_(actor)) return true;
  if (!isCompanyAdmin_(actor)) return false;
  const ownCode = String(actor.companyCode || '').trim().toUpperCase();
  const targetCode = String(targetCompanyCode || '').trim().toUpperCase();
  if (!ownCode || !targetCode) return false;
  if (ownCode === 'CGG' && targetCode === 'CGG') return true;
  const ownCompany = findCompanyRegistry_(ownCode);
  if (!ownCompany || ownCompany.status !== 'ACTIVE') return false;
  if (ownCode === targetCode) return true;
  const targetCompany = findCompanyRegistry_(targetCode);
  return Boolean(ownCompany.role === 'Contractor' && targetCompany && targetCompany.status === 'ACTIVE' && targetCompany.role === 'Subkon' && targetCompany.parentCompanyCode === ownCode);
}

function listPublicUsers_() {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  return rows.slice(1).filter(row => row[0]).map(row => ({
    id: String(row[0]), email: String(row[1] || ''), displayName: String(row[3] || ''),
    roles: [String(row[4] || 'Subkon')], status: String(row[5] || 'INACTIVE'),
    companyCode: String(row[9] || ''), parentCompanyCode: String(row[10] || ''),
    position: String(row[11] || ''), department: String(row[12] || ''), section: String(row[13] || ''), roleVerified: String(row[14] || '').toUpperCase() === 'TRUE' || row[14] === true, requestedLevel: String(row[15] || '')
  }));
}

function createManagedUser_(payload, actor) {
  const input = isObject_(payload) ? payload : {};
  const displayName = String(input.displayName || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const role = String(input.role || 'Employee');
  const companyCode = String(input.companyCode || actor.companyCode || '').trim().toUpperCase();
  const isCGG = isAdminCGG_(actor);
  const isCGGCompanyAdmin = isCompanyAdmin_(actor) && String(actor.companyCode || '').trim().toUpperCase() === 'CGG' && companyCode === 'CGG';
  const canManageCGGUsers = isCGG || isCGGCompanyAdmin;
  const isInternalCGG = companyCode === 'CGG' && canManageCGGUsers;
  const company = companyCode && !isInternalCGG ? findCompanyRegistry_(companyCode) : null;
  const parentCompanyCode = company && company.role === 'Subkon' ? company.parentCompanyCode : '';
  const companyAdminRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const seniorRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  if (displayName.length < 2) return error_(400, 'Nama karyawan minimal 2 karakter.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error_(400, 'Format email tidak valid.');
  if (password.length < 12) return error_(400, 'Password minimal 12 karakter.');
  if ((canManageCGGUsers && cggRoles.indexOf(role) === -1) || (!canManageCGGUsers && companyAdminRoles.indexOf(role) === -1)) return error_(403, 'Jenis akun tidak diizinkan untuk peran Anda. Admin hanya dapat mendaftarkan akun sesuai cakupan perusahaannya.');
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  if (findUserByEmail_(email)) return error_(409, 'Email sudah terdaftar.');
  if (isInternalCGG) {
    // Internal CGG personnel may use their verified Google/Gmail account.
    // Privileged access still requires server-side role verification.
  } else {
    if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan harus terdaftar aktif pada master perusahaan.');
    if (!isCGG && !canManageCompany_(actor, companyCode)) return error_(403, 'Admin Perusahaan hanya dapat membuat akun dalam cakupan perusahaan sendiri dan subkon yang terdaftar di bawahnya.');
    if ((role === 'Contractor' && company.role !== 'Contractor') || (role === 'Subkon' && company.role !== 'Subkon')) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
  }
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  // New elevated roles must be explicitly verified in the Admin CGG verification panel.
  const roleVerified = false;
  const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const user = { id: Utilities.getUuid(), email: email, password: '', displayName: displayName, roles: [role], status: 'ACTIVE', passwordSalt: salt, passwordHash: passwordHash_(password, salt), googleSub: '', companyCode: isInternalCGG ? 'CGG' : companyCode, parentCompanyCode: parentCompanyCode, position: String(input.position || role).trim(), department: String(input.department || '').trim(), section: String(input.section || '').trim(), roleVerified: roleVerified };
  const userRow = [user.id, user.email, '', user.displayName, role, 'ACTIVE', user.passwordHash, user.passwordSalt, '', user.companyCode, user.parentCompanyCode, user.position, user.department, user.section, roleVerified];
  if (!appendUniqueUser_(email, userRow)) return error_(409, 'Email sudah terdaftar.');
  logAudit_(actor, 'USER_CREATED_' + role.toUpperCase().replace(/ /g, '_'), 'users', user.id, { targetEmail: user.email, role: role, companyCode: user.companyCode, status: 'ACTIVE', roleVerified: roleVerified });
  return success_(publicUser_(user));
}


function revokeUserSessions_(userId) {
  const properties = PropertiesService.getScriptProperties();
  const allProperties = properties.getProperties();
  const cache = CacheService.getScriptCache();
  let revokedCount = 0;
  Object.keys(allProperties).forEach(function(key) {
    if (key.indexOf('session:') !== 0) return;
    let session = null;
    try { session = JSON.parse(allProperties[key]); } catch (err) { session = null; }
    if (session && String(session.id || '') === String(userId)) {
      properties.deleteProperty(key);
      cache.remove(key);
      revokedCount += 1;
    }
  });
  return revokedCount;
}

function isRoleAllowedForCompany_(role, companyCode, companyRole) {
  const code = String(companyCode || '').trim().toUpperCase();
  const assignedRole = String(role || '').trim();
  if (!code || !assignedRole) return false;
  if (assignedRole === 'Admin CGG') return false; // Bootstrap/admin promotion is a separate controlled process.
  if (code === 'CGG') {
    const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
    return cggRoles.indexOf(assignedRole) >= 0;
  }
  if (assignedRole === 'Company Admin') return false;
  if (assignedRole === 'Contractor') return companyRole === 'Contractor';
  if (assignedRole === 'Subkon') return companyRole === 'Subkon';
  const contractorRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  return (companyRole === 'Contractor' || companyRole === 'Subkon') && contractorRoles.indexOf(assignedRole) >= 0;
}

function updateUserAccessCore_(userId, payload, actor, auditOut) {
  const input = isObject_(payload) ? payload : {};
  const allowedRoles = ['Company Admin', 'Contractor', 'Subkon', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const role = input.role === undefined ? null : String(input.role);
  const status = input.status === undefined ? null : String(input.status).toUpperCase();
  const companyCode = input.companyCode === undefined ? null : String(input.companyCode || '').trim().toUpperCase();
  const parentCompanyCode = input.parentCompanyCode === undefined ? null : String(input.parentCompanyCode || '').trim().toUpperCase();
  const hasVerificationUpdate = Object.prototype.hasOwnProperty.call(input, 'roleVerified');
  if (!isAdminCGG_(actor) && hasVerificationUpdate) return error_(403, 'Hanya Admin CGG yang dapat memverifikasi jabatan.');
  if (hasVerificationUpdate && typeof input.roleVerified !== 'boolean') return error_(400, 'roleVerified harus berupa boolean.');
  if (role !== null && allowedRoles.indexOf(role) === -1) return error_(400, 'Jenis akun tidak valid.');
  if (!isAdminCGG_(actor) && (companyCode !== null || parentCompanyCode !== null)) return error_(403, 'Admin Perusahaan tidak dapat mengubah relasi perusahaan akun.');
  const companyAdminAssignableRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  if (!isAdminCGG_(actor) && role !== null && (!isCompanyAdmin_(actor) || companyAdminAssignableRoles.indexOf(role) === -1)) return error_(403, 'Admin Perusahaan hanya dapat menetapkan jabatan operasional dalam cakupan perusahaannya.');
  if (status !== null && ['ACTIVE', 'INACTIVE'].indexOf(status) === -1) return error_(400, 'Status akun tidak valid.');
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) !== String(userId)) continue;
    const previousRole = String(rows[i][4] || 'Employee');
    const previousStatus = String(rows[i][5] || 'ACTIVE');
    const previousCompanyCode = String(rows[i][9] || '').trim().toUpperCase();
    const previousRoleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    const nextRole = role || previousRole;
    const existingCompanyCode = previousCompanyCode;
    if (!isAdminCGG_(actor) && (!canManageCompany_(actor, existingCompanyCode) || String(rows[i][4] || '') === 'Company Admin')) return error_(403, 'Admin Perusahaan tidak dapat mengelola akun di luar cakupannya atau mengubah Admin Perusahaan.');
    const nextCompany = companyCode === null ? String(rows[i][9] || '') : companyCode;
    const nextParent = parentCompanyCode === null ? String(rows[i][10] || '') : parentCompanyCode;
    const nextCompanyRegistry = nextCompany === 'CGG' ? null : findCompanyRegistry_(nextCompany);
    const effectiveCompanyRole = nextCompany === 'CGG' ? 'CGG' : (nextCompanyRegistry && nextCompanyRegistry.role);
    const isExistingAdminAccount = nextRole === 'Admin CGG' && previousRole === 'Admin CGG' && isAdminCGG_(actor);
    if (!isExistingAdminAccount && !isRoleAllowedForCompany_(nextRole, nextCompany, effectiveCompanyRole)) {
      return error_(403, 'Jabatan tidak sesuai dengan kategori perusahaan. KTT/PM dan Admin Perusahaan hanya untuk CGG; PJO dan jabatan operasional mengikuti master Contractor/Subkon.');
    }
    if (role !== null || companyCode !== null || parentCompanyCode !== null) {
      if (nextCompany !== 'CGG') {
        if (!nextCompany) return error_(400, 'Kode perusahaan wajib untuk akun perusahaan.');
        const company = findCompanyRegistry_(nextCompany);
        if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan tidak terdaftar aktif pada master perusahaan.');
        if (['Contractor', 'Subkon'].indexOf(nextRole) >= 0 && company.role !== nextRole) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
        if (company.role === 'Subkon') {
          const parent = findCompanyRegistry_(company.parentCompanyCode);
          if (!parent || parent.status !== 'ACTIVE' || parent.role !== 'Contractor') return error_(400, 'Relasi Contractor induk pada master perusahaan tidak valid.');
        }
      } else if (!isAdminCGG_(actor)) {
        return error_(403, 'Hanya Admin CGG yang dapat menetapkan akun internal CGG.');
      }
    }
    const storedCompanyCode = nextRole === 'Admin CGG' ? '' : nextCompany;
    const nextCompanyRecord = storedCompanyCode && storedCompanyCode !== 'CGG' ? findCompanyRegistry_(storedCompanyCode) : null;
    const storedParentCode = nextRole === 'Admin CGG' ? '' : (nextCompanyRecord ? nextCompanyRecord.parentCompanyCode : '');
    let roleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    if (role !== null && role !== String(rows[i][4] || '')) roleVerified = false;
    if (hasVerificationUpdate) roleVerified = input.roleVerified;
    if (roleVerified && ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'].indexOf(nextRole) === -1) roleVerified = false;
    const position = input.position === undefined ? String(rows[i][11] || '') : String(input.position || '').trim();
    if (input.position !== undefined && !isAdminCGG_(actor) && !isCompanyAdmin_(actor)) return error_(403, 'Hanya Admin CGG atau Admin Perusahaan yang dapat menetapkan jabatan dalam cakupannya.');
    sheet.getRange(i + 1, 5).setValue(nextRole);
    if (status !== null) sheet.getRange(i + 1, 6).setValue(status);
    sheet.getRange(i + 1, 10, 1, 2).setValues([[storedCompanyCode, storedParentCode]]);
    sheet.getRange(i + 1, 12).setValue(position);
    sheet.getRange(i + 1, 15).setValue(roleVerified);
    auditOut.push({
      action: hasVerificationUpdate ? (roleVerified ? 'ROLE_VERIFIED' : 'ROLE_VERIFICATION_REVOKED') : 'USER_ACCESS_UPDATED',
      details: {
        roleFrom: previousRole,
        roleTo: nextRole,
        statusFrom: previousStatus,
        statusTo: status || previousStatus,
        companyCodeFrom: previousCompanyCode,
        companyCodeTo: storedCompanyCode,
        roleVerifiedFrom: previousRoleVerified,
        roleVerifiedTo: roleVerified,
        position: position
      }
    });
    return success_({ id: String(rows[i][0]), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [nextRole], status: status || String(rows[i][5] || 'ACTIVE'), companyCode: storedCompanyCode, parentCompanyCode: storedParentCode, position: position, department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: roleVerified });
  }
  return error_(404, 'Akun tidak ditemukan.');
}

function updateUserAccess_(userId, payload, actor) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  const auditOut = [];
  let result;
  try {
    result = updateUserAccessCore_(userId, payload, actor, auditOut);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  // Invalidate every previously issued token for this account after the
  // authoritative user row has been committed. A later reactivation must not
  // resurrect sessions issued before the access change.
  if (result && result.success) revokeUserSessions_(userId);

  // Audit logging acquires the same script lock, so it must run after the
  // user-row transaction releases its lock.
  if (result && result.success && auditOut.length) {
    const audit = auditOut[0];
    logAudit_(actor, audit.action, 'users', userId, audit.details);
  }
  return result;
}

function isOversightRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function getOversightCompanyCodes_() {
  const allowed = {};
  const sheet = getSheet_('companies');
  const rows = sheet.getDataRange().getValues();
  // Oversight scope follows every active Contractor in the approved master,
  // so onboarding a new contractor never requires a source-code change.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Contractor' && status === 'ACTIVE') allowed[code] = true;
  }
  // Include only active subcontracts whose registered parent is an active oversight root.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const parent = String(rows[i][3] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Subkon' && status === 'ACTIVE' && allowed[parent]) allowed[code] = true;
  }
  return allowed;
}

function isRecordVisibleToUser_(record, user) {
  if (!record) return false;
  if (isAdminCGG_(user)) return true;
  if (!isCompanyScopedRole_(user)) return false;
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  const recordCompany = String(record.companyCode || record.contractorCode || record.ownerCompanyCode || '').trim().toUpperCase();
  const recordSubkon = String(record.subcontractorCode || record.subkonCode || '').trim().toUpperCase();
  const recordParent = String(record.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) return false;
  const isCggOversight = isOversightRole_(user) && user.roleVerified === true && ownCompany === 'CGG';

  // Disabled or orphaned companies must lose access even if their user account remains active.
  if (!isCggOversight && ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') return false;
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor') return false;
    }
  }

  // Verified CGG oversight roles share one scope: all active Contractors and their active registered Subkon.
  if (isCggOversight) {
    const allowed = getOversightCompanyCodes_();
    return Boolean(allowed[recordCompany] || allowed[recordSubkon] || allowed[recordParent]);
  }
  // Unverified supervisory accounts behave like crew and remain within their own tenant.

  if (parentCompany) return recordCompany === ownCompany || recordSubkon === ownCompany;
  const ownRegistry = findCompanyRegistry_(ownCompany);
  if (ownRegistry && ownRegistry.role === 'Contractor') {
    return recordCompany === ownCompany || recordSubkon === ownCompany || recordParent === ownCompany;
  }
  return recordCompany === ownCompany || recordSubkon === ownCompany;
}

function requiresRoleVerification_(user) {
  const roles = user && user.roles || [];
  const elevatedRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  return roles.some(function(role) { return elevatedRoles.indexOf(role) !== -1; });
}

function assertVerifiedRole_(user, actionLabel) {
  if (requiresRoleVerification_(user) && user.roleVerified !== true) {
    throw httpError_(403, 'Jabatan belum diverifikasi. Akun hanya dapat menggunakan akses dasar sampai verifikasi disetujui.');
  }
}

function assertTenantOwnershipUnchanged_(existingRecord, requestedPayload, user) {
  if (isAdminCGG_(user)) return;
  const ownershipFields = ['companyCode', 'contractorCode', 'parentCompanyCode', 'subcontractorCode', 'subkonCode', 'ownerCompanyCode'];
  for (let index = 0; index < ownershipFields.length; index++) {
    const field = ownershipFields[index];
    if (!Object.prototype.hasOwnProperty.call(requestedPayload, field)) continue;
    const currentValue = String(existingRecord && existingRecord[field] || '').trim().toUpperCase();
    const requestedValue = String(requestedPayload[field] || '').trim().toUpperCase();
    if (currentValue !== requestedValue) {
      throw httpError_(403, 'Identitas kepemilikan perusahaan pada record tidak dapat diubah melalui proses edit.');
    }
  }
}

function applyRecordScope_(entity, record, user, creating) {
  const roles = user.roles || [];
  if (isAdminCGG_(user)) {
    // Admin CGG has a global administrative role, but new records still need
    // an explicit tenant owner so Drive uploads, PICA validation, and Sheets
    // indexes resolve consistently. Existing record ownership is preserved
    // on UPDATE because this branch only stamps tenant fields on CREATE.
    const adminRecord = Object.assign({}, record);
    if (creating) {
      adminRecord.companyCode = 'CGG';
      adminRecord.parentCompanyCode = '';
      delete adminRecord.contractorCode;
      delete adminRecord.subcontractorCode;
      delete adminRecord.subkonCode;
    }
    return adminRecord;
  }
  if (isReadOnlyController_(user) && user.roleVerified === true) throw httpError_(403, 'Akun pengawas KTT/SPT/SPV/PJO/SPV HSE/Foreman Safety bersifat baca-saja; gunakan alur persetujuan khusus jika tersedia.');
  // Resolve a privileged company role before considering a secondary Employee role.
  // This mirrors the route-level Employee restriction for multi-role accounts.
  const role = isCompanyAdmin_(user) ? 'Company Admin' : String(roles[0] || 'Employee');
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) throw httpError_(403, 'Akun belum dikaitkan ke perusahaan. Hubungi administrator perusahaan.');
  if (ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') throw httpError_(403, 'Perusahaan akun tidak aktif atau tidak terdaftar pada master perusahaan.');
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor' || String(user.parentCompanyCode || '').trim().toUpperCase() !== String(ownRegistry.parentCompanyCode || '').trim().toUpperCase()) {
        throw httpError_(403, 'Relasi perusahaan induk Subkon tidak aktif atau tidak valid.');
      }
    }
  }
  if (requiresRoleVerification_(user) && user.roleVerified !== true && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Jabatan belum diverifikasi. Akses sementara hanya untuk laporan Inspeksi dan Hazard.');
  if (!isCompanyAdmin_(user) && roles.indexOf('Employee') >= 0 && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Akun umum hanya dapat membuat laporan Inspeksi dan Hazard.');
  if (['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) === -1) throw httpError_(403, 'Akses penulisan data ditolak.');
  const next = Object.assign({}, record);
  if (creating) {
    const targetSubkon = String(next.subcontractorCode || next.subkonCode || '').trim().toUpperCase();
    if (parentCompany) {
      if (targetSubkon && targetSubkon !== ownCompany) throw httpError_(403, 'Subkon hanya dapat membuat data untuk perusahaannya sendiri.');
      next.subcontractorCode = ownCompany;
    } else if (targetSubkon) {
      const subkon = findCompanyRegistry_(targetSubkon);
      if (!subkon || subkon.role !== 'Subkon' || subkon.status !== 'ACTIVE' || subkon.parentCompanyCode !== ownCompany) throw httpError_(403, 'Data hanya dapat ditugaskan ke Subkon aktif yang terdaftar di bawah perusahaan ini.');
    }
    next.companyCode = ownCompany;
    next.contractorCode = parentCompany || ownCompany;
    next.parentCompanyCode = parentCompany;
    return next;
  }
  if (!isRecordVisibleToUser_(next, user)) throw httpError_(403, 'Anda tidak memiliki akses untuk mengubah data ini.');
  return next;
}

function findCompanyUser_(companyCode) {
  const rows = getSheet_('users').getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][9] || '').trim().toUpperCase() === String(companyCode).trim().toUpperCase() && String(rows[i][5] || '') === 'ACTIVE') {
      return { id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Subkon')], status: String(rows[i][5] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || '') };
    }
  }
  return null;
}

// ============================================================
// RESPONSE
// ============================================================

function success_(
  data
) {
  return {
    success:
      true,

    data:
      data,

    message:
      '',

    status:
      200,

    timestamp:
      new Date().toISOString()
  };
}


function error_(
  status,
  message
) {
  return {
    success:
      false,

    data:
      null,

    message:
      message instanceof
      Error
        ? String(
            message.message ||
              message
          )
        : String(
            message ||
              'HDOS request failed'
          ),

    status:
      Number(
        status ||
          500
      ),

    timestamp:
      new Date().toISOString()
  };
}


function respond_(
  body
) {
  return ContentService
    .createTextOutput(
      JSON.stringify(
        body
      )
    )
    .setMimeType(
      ContentService
        .MimeType
        .JSON
    );
}


// ============================================================
// REQUEST BODY
// ============================================================

function parseRequestBody_(
  e
) {
  if (
    !e ||
    !e.postData ||
    !e.postData.contents
  ) {
    return {};
  }

  try {
    const body =
      JSON.parse(
        e.postData.contents
      );

    return isObject_(
      body
    )
      ? body
      : {};
  } catch (err) {
    throw new Error(
      'Payload JSON tidak valid'
    );
  }
}


// ============================================================
// USER FUNCTIONS
// ============================================================

function findUserByEmail_(email) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || '').trim().toLowerCase() !== String(email).trim().toLowerCase()) continue;
    return {
      id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), password: String(rows[i][2] || ''),
      displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Employee')], status: String(rows[i][5] || 'INACTIVE'),
      passwordHash: String(rows[i][6] || ''), passwordSalt: String(rows[i][7] || ''), googleSub: String(rows[i][8] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || ''), position: String(rows[i][11] || ''), department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true, requestedLevel: String(rows[i][15] || '')
    };
  }
  return null;
}

function requireAuth_(token) {
  if (!token) throw httpError_(401, 'Unauthorized: Token required');
  const properties = PropertiesService.getScriptProperties();
  // Script Properties are the authoritative session registry. Do not fall
  // back to CacheService: a revoked persistent token must never be revived by
  // a stale cache entry.
  const raw = properties.getProperty('session:' + token);
  if (!raw) {
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Unauthorized: Session invalid. Silakan masuk kembali.');
  }
  let session;
  try {
    session = JSON.parse(raw);
  } catch (error) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Data sesi tidak valid. Silakan masuk kembali.');
  }
  const now = Date.now();
  if (!Number.isFinite(Number(session.expiresAt)) || Number(session.expiresAt) <= now) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Sesi telah kedaluwarsa. Silakan masuk kembali.');
  }
  const current = findUserByEmail_(session.email);
  // Bind every session to the immutable user ID captured at issuance. An email
  // address may be changed or reused; an old token must never authenticate a
  // different account that later receives the same email address.
  if (!current || !session.id || String(current.id) !== String(session.id) || current.status !== 'ACTIVE') {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Akun tidak aktif, berubah, atau tidak ditemukan. Silakan masuk kembali.');
  }
  if (!isUserCompanyActive_(current)) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  }
  // Always trust current role/status from the users sheet, not stale client session data.
  return { id: current.id, email: current.email, displayName: current.displayName, roles: current.roles, status: current.status, companyCode: current.companyCode || '', parentCompanyCode: current.parentCompanyCode || '', position: current.position || '', department: current.department || '', section: current.section || '', roleVerified: current.roleVerified === true };
}

function publicUser_(
  user
) {
  return {
    id:
      user.id,

    email:
      user.email,

    displayName:
      user.displayName,

    roles:
      user.roles,
    status:
      user.status,
    companyCode: user.companyCode || '',
    parentCompanyCode: user.parentCompanyCode || '',
    position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || ''
  };
}


// ============================================================
// SPREADSHEET FUNCTIONS
// ============================================================

function validateDatabaseSpreadsheet_(spreadsheet) {
  if (!spreadsheet) throw new Error('Spreadsheet database tidak tersedia untuk validasi.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const requiredHeaders = Object.assign({}, ENTITY_SCHEMAS, {
    users: ['id', 'email', 'password', 'displayName', 'role', 'status', 'passwordHash', 'passwordSalt', 'googleSub', 'companyCode', 'parentCompanyCode', 'position', 'department', 'section', 'roleVerified', 'requestedLevel'],
    companies: ['companyCode', 'companyName', 'role', 'parentCompanyCode', 'emailDomains', 'autoProvision', 'status', 'passportStatus', 'picName', 'picContact', 'safetyPassportExpiry']
  });
  const missingSheets = [];
  const invalidSheets = [];
  requiredSheets.forEach(function(name) {
    const sheet = spreadsheet.getSheetByName(name);
    if (!sheet) {
      missingSheets.push(name);
      return;
    }
    const expected = requiredHeaders[name] || [];
    if (expected.length === 0) {
      invalidSheets.push(name);
      return;
    }
    const lastColumn = sheet.getLastColumn();
    const headers = lastColumn > 0
      ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
          return String(value || '').trim();
        })
      : [];
    if (expected.some(function(header) { return headers.indexOf(header) < 0; })) {
      invalidSheets.push(name);
    }
  });
  return {
    valid: missingSheets.length === 0 && invalidSheets.length === 0,
    missingSheets: missingSheets,
    invalidSheets: invalidSheets
  };
}


/**
 * Canonicalize Spreadsheet cell values without losing type information.
 * Date values are compared by epoch; strings, numbers, and booleans remain distinct.
 */
function normalizeDatabaseCellForComparison_(value) {
  if (value instanceof Date) return 'date:' + value.getTime();
  if (value === null || value === undefined) return 'null:';
  return typeof value + ':' + String(value);
}

/**
 * Compare the full copied database snapshot with its source in bounded row chunks.
 * This verifies cell contents as well as sheet dimensions and headers, while avoiding
 * one oversized Spreadsheet read for large operational registers.
 */

/**
 * Verify a full Drive copy of a Spreadsheet without requiring HDOS schema
 * readiness. This is used for the mandatory pre-migration backup so that
 * legacy/missing sheets can be preserved before setup() changes anything.
 */
function compareAllSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const mismatches = [];
  const sourceSheets = sourceSpreadsheet.getSheets();
  const copySheets = copySpreadsheet.getSheets();
  const sourceNames = sourceSheets.map(function(sheet) { return sheet.getName(); }).sort();
  const copyNames = copySheets.map(function(sheet) { return sheet.getName(); }).sort();
  if (JSON.stringify(sourceNames) !== JSON.stringify(copyNames)) {
    return { valid: false, mismatches: ['Daftar nama sheet sumber dan salinan berbeda.'] };
  }
  const chunkSize = 500;
  sourceSheets.forEach(function(sourceSheet) {
    const name = sourceSheet.getName();
    const copySheet = copySpreadsheet.getSheetByName(name);
    const sourceRows = sourceSheet.getLastRow();
    const copyRows = copySheet.getLastRow();
    const sourceColumns = sourceSheet.getLastColumn();
    const copyColumns = copySheet.getLastColumn();
    if (sourceRows !== copyRows || sourceColumns !== copyColumns) {
      mismatches.push(name + ': dimensi sumber ' + sourceRows + 'x' + sourceColumns +
        ', salinan ' + copyRows + 'x' + copyColumns);
      return;
    }
    if (sourceRows === 0 || sourceColumns === 0) return;
    for (let startRow = 1; startRow <= sourceRows; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceRows - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceColumns).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyColumns).getValues();
      let different = false;
      for (let row = 0; row < rowCount && !different; row++) {
        for (let column = 0; column < sourceColumns; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            different = true;
            break;
          }
        }
      }
      if (different) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function compareDatabaseSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const mismatches = [];
  const chunkSize = 500;
  requiredSheets.forEach(function(name) {
    const sourceSheet = sourceSpreadsheet.getSheetByName(name);
    const copySheet = copySpreadsheet.getSheetByName(name);
    if (!sourceSheet || !copySheet) {
      mismatches.push(name + ': sheet tidak ditemukan');
      return;
    }
    const sourceLastRow = sourceSheet.getLastRow();
    const copyLastRow = copySheet.getLastRow();
    const sourceLastColumn = sourceSheet.getLastColumn();
    const copyLastColumn = copySheet.getLastColumn();
    if (sourceLastRow !== copyLastRow || sourceLastColumn !== copyLastColumn) {
      mismatches.push(name + ': dimensi sumber ' + sourceLastRow + 'x' + sourceLastColumn +
        ', salinan ' + copyLastRow + 'x' + copyLastColumn);
      return;
    }
    if (sourceLastRow === 0 || sourceLastColumn === 0) return;
    const sourceHeaders = sourceSheet.getRange(1, 1, 1, sourceLastColumn).getValues()[0];
    const copyHeaders = copySheet.getRange(1, 1, 1, copyLastColumn).getValues()[0];
    if (sourceHeaders.length !== copyHeaders.length || sourceHeaders.some(function(value, index) {
      return normalizeDatabaseCellForComparison_(value) !== normalizeDatabaseCellForComparison_(copyHeaders[index]);
    })) {
      mismatches.push(name + ': header berbeda');
      return;
    }

    for (let startRow = 2; startRow <= sourceLastRow; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceLastRow - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceLastColumn).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyLastColumn).getValues();
      let chunkMismatch = false;
      for (let row = 0; row < rowCount && !chunkMismatch; row++) {
        for (let column = 0; column < sourceLastColumn; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            chunkMismatch = true;
            break;
          }
        }
      }
      if (chunkMismatch) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function isAccessibleDatabaseBackupFile_(fileId, backupFolderId) {
  try {
    if (!fileId || !backupFolderId) return false;
    const file = DriveApp.getFileById(String(fileId));
    if (!file || file.getMimeType() !== MimeType.GOOGLE_SHEETS) return false;
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) return true;
    }
  } catch (error) {
    return false;
  }
  return false;
}

function hasRecentSuccessfulDatabaseBackup_(spreadsheet, maxAgeHours, backupFolderId) {
  const sheet = spreadsheet && spreadsheet.getSheetByName('backup_logs');
  if (!sheet) return false;
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const createdAtIndex = headers.indexOf('createdAt');
  const fileIdIndex = headers.indexOf('fileId');
  const statusIndex = headers.indexOf('status');
  if (createdAtIndex < 0 || fileIdIndex < 0 || statusIndex < 0) return false;

  const startRow = Math.max(2, lastRow - 29);
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, lastColumn).getValues();
  const now = Date.now();
  const cutoff = now - Math.max(1, Number(maxAgeHours) || 30) * 60 * 60 * 1000;
  return rows.some(function(row) {
    const timestamp = Date.parse(String(row[createdAtIndex] || ''));
    const fileId = String(row[fileIdIndex] || '').trim();
    return String(row[statusIndex] || '').trim().toUpperCase() === 'SUCCESS' &&
      Number.isFinite(timestamp) && timestamp >= cutoff && timestamp <= now + 5 * 60 * 1000 &&
      isAccessibleDatabaseBackupFile_(fileId, backupFolderId);
  });
}

function getHealthReadiness_() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  const googleOAuthConfigured = Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim());
  if (!spreadsheetId) return error_(503, 'Backend belum siap: Spreadsheet belum dikonfigurasi.');

  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } catch (error) {
    return error_(503, 'Backend belum siap: Spreadsheet tidak dapat diakses.');
  }

  const validation = validateDatabaseSpreadsheet_(spreadsheet);
  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  let backupFolderAccessible = false;
  if (backupFolderId) {
    try {
      const backupFolder = DriveApp.getFolderById(backupFolderId);
      backupFolderAccessible = Boolean(backupFolder && backupFolder.getId() === backupFolderId);
    } catch (backupFolderError) {
      backupFolderAccessible = false;
    }
  }
  let dailyBackupTriggerInstalled = false;
  try {
    dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (triggerError) {
    dailyBackupTriggerInstalled = false;
  }
  const recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  const backupReady = backupFolderAccessible && dailyBackupTriggerInstalled && recentSuccessfulBackup;
  const ready = validation.valid && googleOAuthConfigured && backupReady;
  return success_({
    status: ready ? 'ready' : 'not_ready',
    checks: {
      spreadsheetAccessible: true,
      schemaReady: validation.valid,
      googleOAuthConfigured: googleOAuthConfigured,
      backupFolderAccessible: backupFolderAccessible,
      dailyBackupTriggerInstalled: dailyBackupTriggerInstalled,
      recentSuccessfulBackup: recentSuccessfulBackup,
      backupReady: backupReady,
      missingSheetCount: validation.missingSheets.length,
      invalidSchemaSheetCount: validation.invalidSheets.length
    }
  });
}


/**
 * Read-only administrator diagnostic. Run manually from the Apps Script editor.
 * Reports missing sheet names and readiness flags without exposing IDs, tokens,
 * email domains, or changing the database.
 */

/**
 * One-time administrator workflow for a legacy/incomplete database.
 * Sequence: verified full snapshot -> non-destructive schema reconciliation
 * -> daily backup trigger -> verified post-migration backup -> readiness report.
 * Never clears operational records and never changes registration policy.
 */
function prepareBackendAfterVerifiedBackup() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  if (!spreadsheetId) throw new Error('Isi Script Property HDOS_SPREADSHEET_ID terlebih dahulu.');
  if (!String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()) {
    throw new Error('Isi Script Property GOOGLE_CLIENT_ID sebelum persiapan backend.');
  }

  // The backup routine creates a dedicated folder if none is configured and
  // verifies the entire copied spreadsheet before returning success.
  const preMigrationBackup = createDatabaseBackup();
  if (!preMigrationBackup || preMigrationBackup.success !== true) {
    throw new Error('Backup sebelum migrasi belum terverifikasi; setup dibatalkan.');
  }

  // setup() reconciles sheet/header schemas by field name and preserves
  // unknown columns. It does not clear operational rows or create demo users.
  setup();
  const triggerId = installDailyDatabaseBackupTrigger();

  // Readiness requires a recent successful backup of the post-migration schema.
  const postMigrationBackup = createDatabaseBackup();
  const diagnostic = diagnoseBackendSetup();
  return {
    success: true,
    preMigrationBackup: preMigrationBackup,
    postMigrationBackup: postMigrationBackup,
    dailyBackupTriggerId: triggerId,
    diagnostic: diagnostic,
    note: diagnostic.ready
      ? 'Backend siap menurut pemeriksaan konfigurasi; lanjutkan UAT akun dan modul.'
      : 'Migrasi schema dan backup selesai, tetapi readiness masih memerlukan konfigurasi administrator yang ditampilkan pada diagnostic.'
  };
}

function diagnoseBackendSetup() {
  const properties = PropertiesService.getScriptProperties();
  const report = {
    checkedAt: new Date().toISOString(),
    spreadsheetConfigured: Boolean(String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim()),
    googleOAuthConfigured: Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()),
    missingSheets: [],
    invalidSchemaSheets: [],
    backupFolderAccessible: false,
    dailyBackupTriggerInstalled: false,
    recentSuccessfulBackup: false
  };

  let spreadsheet = null;
  try {
    spreadsheet = getSpreadsheet_();
    const validation = validateDatabaseSpreadsheet_(spreadsheet);
    report.spreadsheetAccessible = true;
    report.missingSheets = validation.missingSheets;
    report.invalidSchemaSheets = validation.invalidSheets;
  } catch (error) {
    report.spreadsheetAccessible = false;
    report.spreadsheetError = String(error && error.message || error);
  }

  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  if (backupFolderId) {
    try {
      const folder = DriveApp.getFolderById(backupFolderId);
      report.backupFolderAccessible = Boolean(folder && folder.getId() === backupFolderId);
    } catch (error) {
      report.backupFolderAccessible = false;
    }
  }

  try {
    report.dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (error) {
    report.dailyBackupTriggerInstalled = false;
  }

  if (spreadsheet && backupFolderId) {
    report.recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  }

  report.backupReady = report.backupFolderAccessible &&
    report.dailyBackupTriggerInstalled && report.recentSuccessfulBackup;
  report.schemaReady = report.spreadsheetAccessible &&
    report.missingSheets.length === 0 && report.invalidSchemaSheets.length === 0;
  report.ready = report.schemaReady && report.googleOAuthConfigured && report.backupReady;

  Logger.log('HDOS BACKEND DIAGNOSTIC: ' + JSON.stringify(report, null, 2));
  return report;
}

function getSpreadsheet_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error('Script Property HDOS_SPREADSHEET_ID belum dikonfigurasi.');
  return SpreadsheetApp.openById(spreadsheetId);
}


function getSheet_(
  name
) {
  const spreadsheet = getSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet && ENTITY_SCHEMAS[name]) {
    sheet = spreadsheet.insertSheet(name);
    sheet.getRange(1, 1, 1, ENTITY_SCHEMAS[name].length).setValues([ENTITY_SCHEMAS[name]]);
    sheet.setFrozenRows(1);
  }
  if (!sheet) throw new Error('Sheet tidak ditemukan: ' + name);
  return sheet;
}


// ============================================================
// CRUD — READ ALL
// ============================================================

function readRecentAuditLogs_(limit) {
  const sheet = getSheet_('audit_logs');
  const lastRow = sheet.getLastRow();
  const columnCount = sheet.getLastColumn();
  if (lastRow < 2 || columnCount < 1) return [];
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 500));
  const startRow = Math.max(2, lastRow - safeLimit + 1);
  const values = sheet.getRange(startRow, 1, lastRow - startRow + 1, columnCount).getValues();
  return values.filter(function(row) {
    return row[0] !== '' && row[0] !== null && row[0] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  }).reverse();
}


function readAll_(
  entity
) {
  const sheet = getSheet_(entity);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return [];

  // Read the register in one Spreadsheet request. The former row-by-row
  // getRange calls scaled poorly and could time out as operational records grew.
  const values = sheet.getRange(1, 1, lastRow, columnCount).getValues();
  const headers = values[0].map(function(value) {
    return String(value || '').trim();
  });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');

  // Locate records by the header name, not by column A. Some existing HDOS
  // workbooks have a blank leading column, which otherwise hides every row.
  return values.slice(1).filter(function(row) {
    return row[idIndex] !== '' && row[idIndex] !== null && row[idIndex] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  });
}


// ============================================================
// CRUD — READ ONE
// ============================================================

function readOne_(
  entity,
  id
) {
  const sheet =
    getSheet_(
      entity
    );

  const rowNumber =
    findRecordRow_(
      sheet,
      id
    );

  if (!rowNumber) {
    throw httpError_(
      404,
      'Record not found'
    );
  }

  return parseRow_(
    sheet,
    rowNumber
  );
}


// ============================================================
// CRUD — CREATE
// ============================================================

function normalizeCreateValue_(value) {
  if (Array.isArray(value)) return value.map(normalizeCreateValue_);
  if (value && typeof value === 'object') {
    const normalized = {};
    Object.keys(value).sort().forEach(function(key) {
      normalized[key] = normalizeCreateValue_(value[key]);
    });
    return normalized;
  }
  return value;
}

function createPayloadFingerprint_(payload) {
  const canonical = JSON.stringify(normalizeCreateValue_(payload || {}));
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    canonical,
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(digest);
}

function isSameCreatePayload_(existing, payload) {
  // New records retain the original CREATE fingerprint. This remains stable
  // even after later UPDATE operations change the live operational fields.
  if (existing && existing._createFingerprint) {
    return existing._createFingerprint === createPayloadFingerprint_(payload);
  }

  // Backward compatibility for records created before fingerprints existed.
  return Object.keys(payload || {}).every(function(key) {
    return JSON.stringify(normalizeCreateValue_(existing[key])) ===
      JSON.stringify(normalizeCreateValue_(payload[key]));
  });
}

function getExistingRecordForCreate_(sheet, id, user, payload) {
  const rowNumber = findRecordRow_(sheet, id);
  if (!rowNumber) return null;
  const existing = parseRow_(sheet, rowNumber);
  if (!isAdminCGG_(user) && !isRecordVisibleToUser_(existing, user)) {
    throw httpError_(403, 'ID record sudah digunakan di luar cakupan perusahaan Anda.');
  }
  if (payload && !isSameCreatePayload_(existing, payload)) {
    throw httpError_(409, 'ID record sudah pernah digunakan untuk data yang berbeda. Periksa antrean dan buat laporan baru jika memang merupakan kejadian berbeda.');
  }
  return existing;
}

function createRecord_(
  entity,
  payload,
  user
) {
  const sheet =
    getSheet_(
      entity
    );

  const safePayload =
    isObject_(
      payload
    )
      ? payload
      : {};

  const now =
    new Date().toISOString();


  // ----------------------------------------------------------
  // PRESERVE LOCAL ID
  // ----------------------------------------------------------

  const id =
    typeof safePayload.id ===
      'string' &&
    safePayload.id.trim()
      ? safePayload.id.trim()
      : Utilities.getUuid();


  // ----------------------------------------------------------
  // IDEMPOTENCY
  // ----------------------------------------------------------

  const existing = getExistingRecordForCreate_(sheet, id, user, safePayload);
  if (existing) {
    // Complete the CREATE audit if the original request committed its record
    // but failed before the audit append/response completed.
    logAudit_(user, 'CREATE', entity, id, { code: existing.code }, 'CREATE:' + entity + ':' + id);
    return existing;
  }


  // ----------------------------------------------------------
  // TIMESTAMP
  // ----------------------------------------------------------

  const createdAt =
    typeof safePayload.createdAt ===
        'string' &&
      safePayload.createdAt
      ? safePayload.createdAt
      : now;

  const updatedAt =
    typeof safePayload.updatedAt ===
        'string' &&
      safePayload.updatedAt
      ? safePayload.updatedAt
      : now;


  // ----------------------------------------------------------
  // SCHEMA
  // ----------------------------------------------------------

  const headers =
    ENTITY_SCHEMAS[
      entity
    ];

  if (!headers) {
    throw new Error(
      'Schema entity tidak ditemukan: ' +
        entity
    );
  }


  // ----------------------------------------------------------
  // LOCK CONCURRENT CREATE
  // ----------------------------------------------------------

  const lock =
    LockService
      .getScriptLock();

  let item;

  lock.waitLock(
    10000
  );

  try {

    // Recheck after lock to prevent duplicate records and duplicate
    // human-readable codes when two devices create records concurrently.
    const duplicate = getExistingRecordForCreate_(sheet, id, user, safePayload);
    if (duplicate) return duplicate;

    // Allocate a monotonic per-entity/year sequence while holding the
    // Script Lock. The sequence is derived from existing codes, not row
    // positions, so deleting a trailing row cannot recycle an issued code.
    const suppliedCode = typeof safePayload.code === 'string' ? safePayload.code.trim() : '';
    const code = suppliedCode || buildEntityCode_(entity, sheet);
    if (isEntityCodeInUse_(sheet, code)) {
      throw httpError_(409, 'Nomor register ' + code + ' sudah digunakan. Muat ulang data dan coba kembali.');
    }

    // Canonical item is assembled inside the same critical section as
    // the duplicate check and append.
    item = Object.assign({}, safePayload, {
      id: id,
      _createFingerprint: createPayloadFingerprint_(safePayload),
      code: code,
      createdAt: createdAt,
      updatedAt: updatedAt,
      status: safePayload.status || 'OPEN'
    });

    sheet.appendRow(
      buildEntityRow_(
        entity,
        item,
        headers
      )
    );

    SpreadsheetApp.flush();

  } finally {
    lock.releaseLock();
  }


  // ----------------------------------------------------------
  // AUDIT
  // ----------------------------------------------------------

  logAudit_(
    user,
    'CREATE',
    entity,
    id,
    { code: item.code },
    'CREATE:' + entity + ':' + id
  );

  return item;
}


// ============================================================
// CRUD — UPDATE
// ============================================================

function isExpectedPicaStateCurrent_(current, expected) {
  if (!expected) return true;
  const currentStages = current && current.approvalStages || {};
  const expectedStages = expected.approvalStages || {};
  return String(current && current.status || '').toUpperCase() === String(expected.status || '').toUpperCase() &&
    ['foreman', 'spvHse', 'ktt'].every(function(stage) {
      return (currentStages[stage] === true) === (expectedStages[stage] === true);
    });
}

function isExpectedRecordVersionCurrent_(current, expectedUpdatedAt) {
  if (expectedUpdatedAt === null || expectedUpdatedAt === undefined || expectedUpdatedAt === '') return true;
  return String(current && current.updatedAt || '') === String(expectedUpdatedAt);
}

function areUpdateValuesEqual_(left, right) {
  if (left === right) return true;
  if (left === null || right === null || left === undefined || right === undefined) return left === right;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++) {
      if (!areUpdateValuesEqual_(left[index], right[index])) return false;
    }
    return true;
  }
  if (typeof left === 'object' || typeof right === 'object') {
    if (typeof left !== 'object' || typeof right !== 'object') return false;
    // Update payloads may intentionally contain partial nested objects
    // (for example riskMatrix or approvalStages, which the API merges).
    // Treat the payload as applied when every submitted nested key matches
    // the persisted record; unrelated server-side nested keys may remain.
    const expectedKeys = Object.keys(right);
    for (let index = 0; index < expectedKeys.length; index++) {
      const key = expectedKeys[index];
      if (!Object.prototype.hasOwnProperty.call(left, key) ||
          !areUpdateValuesEqual_(left[key], right[key])) return false;
    }
    return true;
  }
  return false;
}

function isUpdatePayloadAlreadyApplied_(current, payload) {
  if (!current || !isObject_(payload)) return false;
  const keys = Object.keys(payload).filter(function(key) {
    // updatedAt is deliberately changed by the server after each successful write.
    return key !== 'updatedAt';
  });
  if (keys.length === 0) return false;
  return keys.every(function(key) {
    return areUpdateValuesEqual_(current[key], payload[key]);
  });
}

function updateRecord_(
  entity,
  id,
  payload,
  user,
  auditDetails,
  expectedPicaState,
  expectedRecordUpdatedAt
) {
  const sheet = getSheet_(entity);
  const headers = ENTITY_SCHEMAS[entity];
  if (!headers) throw new Error('Schema entity tidak ditemukan: ' + entity);
  const safePayload = isObject_(payload) ? payload : {};
  const lock = LockService.getScriptLock();
  let item;
  let replayedUpdate = false;
  let linkedHazardUpdate = null;
  let linkedHazardRollback = null;

  lock.waitLock(10000);
  try {
    const rowNumber = findRecordRow_(sheet, id);
    if (!rowNumber) throw httpError_(404, 'Record not found');
    const old = parseRow_(sheet, rowNumber);

    const recordVersionCurrent = isExpectedRecordVersionCurrent_(old, expectedRecordUpdatedAt);
    replayedUpdate = !recordVersionCurrent && isUpdatePayloadAlreadyApplied_(old, safePayload);

    // A successful update may reach the Spreadsheet while its response is lost.
    // When the same queued payload is replayed against the newer version, accept
    // it as already applied instead of converting a successful write into 409.
    if (replayedUpdate) {
      item = old;
    } else {
      // Reject PICA writes validated against a stale approval state.
      if (entity === 'picas' && !isExpectedPicaStateCurrent_(old, expectedPicaState)) {
        throw httpError_(409, 'PICA telah diperbarui oleh pengguna lain. Muat ulang data sebelum melanjutkan persetujuan.');
      }

      // Reject stale edits for every operational entity, not only PICA approvals.
      if (!recordVersionCurrent) {
        throw httpError_(409, 'Data telah diperbarui oleh pengguna lain. Muat ulang data sebelum menyimpan perubahan.');
      }

      item = Object.assign({}, old, safePayload, {
        id: String(id),
        code: old.code,
        createdAt: old.createdAt,
        updatedAt: new Date().toISOString(),
        // The original CREATE fingerprint is server-owned immutable metadata.
        // Never accept a client-supplied replacement during a later UPDATE.
        _createFingerprint: old._createFingerprint
      });

      if (entity === 'hazards' && safePayload.riskMatrix && isObject_(safePayload.riskMatrix)) {
        item.riskMatrix = Object.assign({}, old.riskMatrix || {}, safePayload.riskMatrix);
      }

      if (entity === 'picas' && safePayload.approvalStages && isObject_(safePayload.approvalStages)) {
        item.approvalStages = Object.assign({}, old.approvalStages || {}, safePayload.approvalStages);
      }

      const oldPicaRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
      try {
        sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
          buildEntityRow_(entity, item, headers)
        ]);
        // A Hazard-origin PICA and its source Hazard form one logical closure.
        // Keep a rollback snapshot so a failed flush cannot leave only one side closed.
        if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
            String(old.status || '').toUpperCase() !== 'CLOSED') {
          linkedHazardRollback = {};
          linkedHazardUpdate = syncHazardClosedFromPica_(item, linkedHazardRollback);
        }
        SpreadsheetApp.flush();
      } catch (writeError) {
        let rollbackError = null;
        try {
          if (linkedHazardRollback && linkedHazardRollback.sheet && linkedHazardRollback.rowNumber &&
              linkedHazardRollback.previousRowValues) {
            linkedHazardRollback.sheet.getRange(
              linkedHazardRollback.rowNumber, 1, 1, linkedHazardRollback.previousRowValues.length
            ).setValues([linkedHazardRollback.previousRowValues]);
          }
          sheet.getRange(rowNumber, 1, 1, headers.length).setValues([oldPicaRowValues]);
          SpreadsheetApp.flush();
        } catch (errorDuringRollback) {
          rollbackError = errorDuringRollback;
        }
        if (rollbackError) {
          throw new Error('Penutupan PICA/Hazard gagal dan rollback tidak tuntas: ' +
            String(rollbackError && rollbackError.message || rollbackError) +
            '. Kesalahan awal: ' + String(writeError && writeError.message || writeError));
        }
        throw writeError;
      }
    }
  } finally {
    lock.releaseLock();
  }

  // Always attempt the same version-scoped audit event, including on replay.
  // If an earlier audit append failed, the retry completes it; if it succeeded,
  // deterministic event identity prevents a duplicate row.
  const updateAuditKey = 'UPDATE:' + entity + ':' + id + ':' + String(item.updatedAt || '');
  logAudit_(user, 'UPDATE', entity, id, auditDetails, updateAuditKey);
  if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
      String(item.source || '').trim().toUpperCase() === 'HAZARD') {
    const hazard = linkedHazardUpdate || findLinkedHazardForPica_(item);
    if (hazard) {
      logAudit_(user, 'AUTO_CLOSE_FROM_PICA', 'hazards', hazard.id, {
        hazardCode: hazard.code,
        sourcePicaCode: item.code,
        reason: 'PICA telah ditutup setelah persetujuan Foreman Safety dan SPV HSE.'
      }, 'AUTO_CLOSE_FROM_PICA:' + id + ':' + String(item.updatedAt || ''));
    }
  }
  return item;
}

/**
 * Closes the Hazard register record linked to a successfully closed Hazard-origin PICA.
 * Matching is tenant-scoped and performed while updateRecord_ holds the script lock.
 */
function findLinkedHazardForPica_(pica) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) return null;
  const sheet = getSheet_('hazards');
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() === sourceRefCode &&
        String(hazard.companyCode || '').trim().toUpperCase() === companyCode) return hazard;
  }
  return null;
}

function syncHazardClosedFromPica_(pica, rollbackContext) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) throw new Error('Referensi Hazard dan perusahaan pada PICA wajib tersedia untuk penutupan.');

  const sheet = getSheet_('hazards');
  const headers = ENTITY_SCHEMAS.hazards;
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() !== sourceRefCode ||
        String(hazard.companyCode || '').trim().toUpperCase() !== companyCode) continue;
    if (String(hazard.status || '').trim().toUpperCase() === 'CLOSED') return null;

    const previousRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
    if (rollbackContext) {
      rollbackContext.sheet = sheet;
      rollbackContext.rowNumber = rowNumber;
      rollbackContext.previousRowValues = previousRowValues;
    }
    const updated = Object.assign({}, hazard, {
      status: 'CLOSED',
      updatedAt: new Date().toISOString()
    });
    sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
      buildEntityRow_('hazards', updated, headers)
    ]);
    return updated;
  }
  throw new Error('Hazard sumber ' + sourceRefCode + ' tidak ditemukan pada perusahaan ' + companyCode + '; PICA tidak dapat ditutup.');
}

// ============================================================
// PARSE SHEET ROW
// ============================================================

function parseRowValues_(sheetName, headers, row) {
  const normalized = {};
  headers.forEach(function(header, index) {
    if (header !== 'payload') normalized[header] = row[index];
  });

  let payload = {};
  const payloadIndex = headers.indexOf('payload');
  if (payloadIndex >= 0) {
    try {
      payload = JSON.parse(String(row[payloadIndex] || '{}'));
    } catch (error) {
      payload = {};
    }
  }

  const result = Object.assign({}, payload, normalized);

  if (sheetName === 'hazards') {
    result.riskMatrix = {
      severity: Number(normalized.severity || (payload.riskMatrix && payload.riskMatrix.severity) || 0),
      likelihood: Number(normalized.likelihood || (payload.riskMatrix && payload.riskMatrix.likelihood) || 0),
      score: Number(normalized.riskScore || (payload.riskMatrix && payload.riskMatrix.score) || 0),
      level: String(normalized.riskLevel || (payload.riskMatrix && payload.riskMatrix.level) || '')
    };
  }

  if (sheetName === 'picas') {
    result.approvalStages = {
      foreman: Boolean(normalized.foremanApproval || (payload.approvalStages && payload.approvalStages.foreman)),
      spvHse: Boolean(normalized.spvHseApproval || (payload.approvalStages && payload.approvalStages.spvHse))
    };
  }

  return result;
}

function parseRow_(
  sheet,
  rowNumber
) {
  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return {};
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const row = sheet.getRange(rowNumber, 1, 1, columnCount).getValues()[0];
  return parseRowValues_(sheet.getName(), headers, row);
}


// ============================================================
// BUILD NORMALIZED SHEET ROW
// ============================================================

function buildEntityRow_(
  entity,
  item,
  headers
) {
  return headers.map(
    function(header) {

      // ------------------------------------------------------
      // CANONICAL JSON
      // ------------------------------------------------------

      if (
        header ===
          'payload'
      ) {
        return JSON.stringify(
          item
        );
      }


      // ------------------------------------------------------
      // HAZARD NESTED RISK MATRIX
      // ------------------------------------------------------

      if (
        entity ===
          'hazards' &&
        header ===
          'severity'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'severity'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'likelihood'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'likelihood'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskScore'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'score'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskLevel'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'level'
          ],
          ''
        );
      }


      // ------------------------------------------------------
      // HAZARD AI SUGGESTIONS
      // ------------------------------------------------------

      if (
        header ===
          'aiSuggestions'
      ) {
        const value =
          item.aiSuggestions;

        return Array.isArray(
          value
        )
          ? value.join(
              ' | '
            )
          : String(
              value || ''
            );
      }


      // ------------------------------------------------------
      // PICA NESTED APPROVAL
      // ------------------------------------------------------

      if (
        entity ===
          'picas' &&
        header ===
          'foremanApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'foreman'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'spvHseApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'spvHse'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'kttApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'ktt'
            ],
            false
          )
        );
      }


      // ------------------------------------------------------
      // NULL / UNDEFINED
      // ------------------------------------------------------

      const value =
        item[header];

      if (
        value ===
          undefined ||
        value ===
          null
      ) {
        return '';
      }


      // ------------------------------------------------------
      // ARRAY
      // ------------------------------------------------------

      if (
        Array.isArray(
          value
        )
      ) {
        return value.join(
          ' | '
        );
      }


      // ------------------------------------------------------
      // OBJECT
      // ------------------------------------------------------

      if (
        typeof value ===
          'object'
      ) {
        return JSON.stringify(
          value
        );
      }


      return value;
    }
  );
}


// ============================================================
// FIND RECORD BY ID
// ============================================================

function findRecordRow_(
  sheet,
  id
) {
  const lastRow =
    sheet.getLastRow();

  if (
    lastRow < 2
  ) {
    return null;
  }

  const lastColumn = sheet.getLastColumn();
  if (lastColumn < 1) return null;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const ids = sheet.getRange(2, idIndex + 1, lastRow - 1, 1).getValues();

  for (
    let i = 0;
    i < ids.length;
    i++
  ) {
    if (
      String(
        ids[i][0]
      ) ===
      String(id)
    ) {
      return i + 2;
    }
  }

  return null;
}


// ============================================================
// ENTITY CODE
// ============================================================

function getEntityCodePrefix_(entity) {
  const prefixMap = {
    inspections: 'INS',
    hazards: 'HAZ',
    picas: 'PICA',
    incidents: 'INC'
  };
  return prefixMap[entity] || String(entity || '').slice(0, 3).toUpperCase();
}

/**
 * Checks a human-readable code against the entity's code column.
 * Header lookup keeps this safe if columns are reordered or legacy columns exist.
 */
function isEntityCodeInUse_(sheet, code) {
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const codeIndex = headers.indexOf('code');
  if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const values = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
  const normalized = String(code || '').trim().toUpperCase();
  return values.some(function(row) {
    return String(row[0] || '').trim().toUpperCase() === normalized;
  });
}

/**
 * Generates the next numeric sequence for the current year.
 * Existing non-numeric legacy codes remain untouched and are not rewritten.
 */
function buildEntityCode_(entity, sheet) {
  const prefix = getEntityCodePrefix_(entity);
  const year = new Date().getFullYear();
  const expectedStart = prefix + '-' + year + '-';
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  let maxSequence = 0;
  const sequenceProperty = 'HDOS_CODE_SEQUENCE_' + String(entity || '').toUpperCase() + '_' + year;
  const properties = PropertiesService.getScriptProperties();
  const persistedSequence = Number(properties.getProperty(sequenceProperty) || 0);
  if (Number.isFinite(persistedSequence) && persistedSequence > 0) {
    maxSequence = Math.floor(persistedSequence);
  }

  if (lastRow >= 2 && lastColumn >= 1) {
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
      .map(function(value) { return String(value || '').trim(); });
    const codeIndex = headers.indexOf('code');
    if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
    const codes = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
    codes.forEach(function(row) {
      const existing = String(row[0] || '').trim();
      if (existing.indexOf(expectedStart) !== 0) return;
      const suffix = existing.slice(expectedStart.length);
      if (!/^\d+$/.test(suffix)) return;
      maxSequence = Math.max(maxSequence, Number(suffix));
    });
  }

  let candidate;
  do {
    maxSequence += 1;
    candidate = expectedStart + String(maxSequence).padStart(3, '0');
  } while (isEntityCodeInUse_(sheet, candidate));

  // Persist the high-water mark so a deleted trailing row cannot cause an
  // issued register number to be recycled by a later submission.
  properties.setProperty(sequenceProperty, String(maxSequence));
  return candidate;
}


// ============================================================
// AUDIT TRAIL
// ============================================================

function logAudit_(
  user,
  action,
  entity,
  recordId,
  details,
  idempotencyKey
) {
  const sheet = getSheet_('audit_logs');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // Deterministic event IDs make audit writes safely replayable after a
    // committed operational write whose audit append or HTTP response failed.
    const id = idempotencyKey
      ? 'AUDIT-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(
          Utilities.DigestAlgorithm.SHA_256,
          String(idempotencyKey),
          Utilities.Charset.UTF_8
        )).replace(/=+$/g, '').slice(0, 32)
      : Utilities.getUuid();
    if (idempotencyKey && findRecordRow_(sheet, id)) return;
    const now = new Date().toISOString();
    // Timestamp + UUID fragment prevents audit-code reuse if rows are
    // removed and remains unique under concurrent writes protected by this lock.
    const code = 'AUD-' + new Date().getFullYear() + '-' +
      Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Makassar', 'yyyyMMdd-HHmmss') +
      '-' + id.replace(/-/g, '').slice(0, 8).toUpperCase();
    const auditPayload = {
      action: action,
      entity: entity,
      recordId: recordId,
      userId: user.id,
      email: user.email,
      roles: user.roles || [],
      timestamp: now,
      details: details || {}
    };
    sheet.appendRow([
      id,
      code,
      JSON.stringify(auditPayload),
      'RECORDED',
      now,
      now
    ]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}


// ============================================================
// UTILITIES
// ============================================================

function getNestedValue_(
  object,
  path,
  fallback
) {
  let current =
    object;

  for (
    let i = 0;
    i < path.length;
    i++
  ) {
    if (
      current ===
        null ||
      current ===
        undefined
    ) {
      return fallback;
    }

    current =
      current[
        path[i]
      ];
  }

  return (
    current ===
        undefined ||
      current ===
        null
  )
    ? fallback
    : current;
}


function parseJSON_(
  text
) {
  try {
    return typeof text ===
      'string'
      ? JSON.parse(
          text
        )
      : (
          text || {}
        );
  } catch (err) {
    return {};
  }
}


function isObject_(
  value
) {
  return (
    value !==
      null &&
    typeof value ===
      'object' &&
    !Array.isArray(
      value
    )
  );
}


function httpError_(
  status,
  message
) {
  const err =
    new Error(
      message
    );

  err.status =
    Number(
      status
    );

  return err;
}


function getErrorStatus_(
  err
) {
  return (
    err &&
    Number(
      err.status
    )
  ) || 500;
}
/**
 * Run manually ONLY after making a Spreadsheet backup.
 * Clears operational/demo rows while preserving headers, users, and audit history.
 * This helper is intentionally not called by setup() or by web requests.
 */
function clearOperationalDataForCleanStart() {
  const confirmation = PropertiesService.getScriptProperties().getProperty('CONFIRM_CLEAN_START');
  if (confirmation !== 'DELETE_HDOS_OPERATIONAL_DATA') {
    throw new Error('Untuk mengonfirmasi penghapusan, set Script Property CONFIRM_CLEAN_START=DELETE_HDOS_OPERATIONAL_DATA setelah membuat backup.');
  }
  const ss = getSpreadsheet_();
  const sheetNames = ['inspections', 'hazards', 'picas', 'incidents', 'repository', 'form-definition', 'contractor', 'maps', 'photos', 'inspection-draft'];
  const result = [];
  sheetNames.forEach(function(name) {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    if (lastRow > 1 && lastColumn > 0) {
      sheet.getRange(2, 1, lastRow - 1, lastColumn).clearContent();
      result.push(name + ': ' + (lastRow - 1) + ' baris dihapus');
    } else {
      result.push(name + ': kosong');
    }
  });
  PropertiesService.getScriptProperties().deleteProperty('CONFIRM_CLEAN_START');
  Logger.log('Pembersihan data operasional selesai. Akun users dan audit_logs dipertahankan. ' + result.join(' | '));
  return result;
}


/**
 * Create a full Google Drive copy of the central HDOS Spreadsheet.
 * Run manually for an immediate backup, or install the daily trigger below.
 */
function createDatabaseBackup() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let logSheet = null;
  const backupId = Utilities.getUuid();
  const createdAt = new Date().toISOString();
  let fileName = '';
  try {
    const spreadsheet = getSpreadsheet_();
    const properties = PropertiesService.getScriptProperties();
    const configuredFolderId = properties.getProperty('HDOS_BACKUP_FOLDER_ID');
    let folder;
    if (configuredFolderId) {
      folder = DriveApp.getFolderById(configuredFolderId);
    } else {
      folder = DriveApp.createFolder('CGG HDOS Database Backups');
      properties.setProperty('HDOS_BACKUP_FOLDER_ID', folder.getId());
    }

    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    fileName = 'CGG_HDOS_DB_BACKUP_' + timestamp;
    logSheet = getSheet_('backup_logs');

    const backupFile = DriveApp.getFileById(spreadsheet.getId()).makeCopy(fileName, folder);
    // Confirm the Drive copy is readable before recording a successful backup.
    const verifiedBackup = DriveApp.getFileById(backupFile.getId());
    if (!verifiedBackup || verifiedBackup.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan backup tidak dapat diverifikasi sebagai Google Spreadsheet.');
    }
    // Verify that the copied spreadsheet opens and retains every required HDOS
    // sheet/header before logging the backup as successful.
    const backupSpreadsheet = SpreadsheetApp.openById(verifiedBackup.getId());
    // This is deliberately a pre-migration snapshot: do not require the live
    // database schema to be ready before allowing a backup. Compare every
    // existing source sheet and every populated cell so legacy/incomplete
    // schemas can still be safely backed up before setup() reconciles headers.
    const snapshotComparison = compareAllSpreadsheetSnapshots_(spreadsheet, backupSpreadsheet);
    if (!snapshotComparison.valid) throw new Error('Salinan backup berbeda dari sumber: ' + snapshotComparison.mismatches.join('; '));

    logSheet.appendRow([backupId, createdAt, verifiedBackup.getId(), verifiedBackup.getName(), 'SUCCESS', 'SCRIPT', 'Database Spreadsheet berhasil dicadangkan dan diverifikasi di Google Drive.']);
    SpreadsheetApp.flush();
    Logger.log('Backup HDOS berhasil dan terverifikasi: ' + verifiedBackup.getId());
    return { success: true, fileId: verifiedBackup.getId(), fileName: verifiedBackup.getName(), createdAt: createdAt };
  } catch (error) {
    if (!logSheet) {
      try { logSheet = getSheet_('backup_logs'); } catch (logSheetError) { /* preserve original backup error */ }
    }
    if (logSheet) {
      try {
        logSheet.appendRow([backupId, createdAt, '', fileName, 'FAILED', 'SCRIPT', String(error && error.message || error)]);
        SpreadsheetApp.flush();
      } catch (loggingError) {
        Logger.log('Gagal mencatat kegagalan backup: ' + String(loggingError && loggingError.message || loggingError));
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Create a non-destructive recovery copy from a verified HDOS backup.
 * This function never changes HDOS_SPREADSHEET_ID or overwrites the live database.
 * Run manually from the Apps Script editor as the authorized database owner.
 *
 * @param {string} backupFileId Google Drive ID returned by createDatabaseBackup().
 * @return {{success:boolean,fileId:string,fileName:string,url:string}}
 */
function createDatabaseRecoveryCopy(backupFileId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let recoveryFile = null;
  try {
    const sourceId = String(backupFileId || '').trim();
    if (!sourceId) throw new Error('ID file backup wajib diisi.');
    const properties = PropertiesService.getScriptProperties();
    const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
    if (!backupFolderId) throw new Error('Folder backup belum dikonfigurasi.');

    const sourceFile = DriveApp.getFileById(sourceId);
    if (sourceFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('File sumber bukan Google Spreadsheet.');
    }
    if (sourceFile.getName().indexOf('CGG_HDOS_DB_BACKUP_') !== 0) {
      throw new Error('File sumber bukan backup HDOS yang dikenali.');
    }
    const parents = sourceFile.getParents();
    let belongsToBackupFolder = false;
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) {
        belongsToBackupFolder = true;
        break;
      }
    }
    if (!belongsToBackupFolder) {
      throw new Error('File sumber tidak berada di folder backup HDOS yang dikonfigurasi.');
    }

    const folder = DriveApp.getFolderById(backupFolderId);
    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    const recoveryName = 'CGG_HDOS_RECOVERY_COPY_' + timestamp;
    recoveryFile = sourceFile.makeCopy(recoveryName, folder);
    if (recoveryFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan pemulihan bukan Google Spreadsheet.');
    }

    const recoveredSpreadsheet = SpreadsheetApp.openById(recoveryFile.getId());
    const recoveryValidation = validateDatabaseSpreadsheet_(recoveredSpreadsheet);
    if (!recoveryValidation.valid) {
      throw new Error('Validasi salinan pemulihan gagal. Sheet hilang: ' + recoveryValidation.missingSheets.join(', ') + '; skema tidak valid: ' + recoveryValidation.invalidSheets.join(', ') + '.');
    }
    const recoveryComparison = compareDatabaseSpreadsheetSnapshots_(SpreadsheetApp.openById(sourceId), recoveredSpreadsheet);
    if (!recoveryComparison.valid) throw new Error('Salinan pemulihan berbeda dari backup sumber: ' + recoveryComparison.mismatches.join('; '));

    const logSheet = getSheet_('backup_logs');
    logSheet.appendRow([Utilities.getUuid(), new Date().toISOString(), recoveryFile.getId(), recoveryName, 'RECOVERY_COPY_VERIFIED', 'SCRIPT', 'Salinan pemulihan diverifikasi; database aktif tidak diubah. Sumber backup: ' + sourceId]);
    SpreadsheetApp.flush();
    return {
      success: true,
      fileId: recoveryFile.getId(),
      fileName: recoveryName,
      url: 'https://docs.google.com/spreadsheets/d/' + recoveryFile.getId() + '/edit',
      liveDatabaseChanged: false
    };
  } catch (error) {
    if (recoveryFile) {
      try { recoveryFile.setTrashed(true); } catch (cleanupError) {
        Logger.log('Salinan pemulihan gagal divalidasi dan tidak dapat dipindahkan ke sampah: ' + recoveryFile.getId());
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Install or replace the daily 02:00 backup trigger.
 * The hour uses the Apps Script project's configured timezone.
 */
function installDailyDatabaseBackupTrigger() {
  const handler = 'createDatabaseBackup';
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === handler) ScriptApp.deleteTrigger(trigger);
  });
  const trigger = ScriptApp.newTrigger(handler).timeBased().everyDays(1).atHour(2).create();
  Logger.log('Backup harian HDOS terpasang pada pukul 02:00 timezone project. Trigger: ' + trigger.getUniqueId());
  return trigger.getUniqueId();
}

/**
 * Jalankan fungsi ini secara manual dari editor Apps Script satu kali
 * untuk memunculkan dialog otorisasi Google Drive bagi pemilik/deployer script.
 */
function authorizeRepositoryDriveAccess() {
  var folderName = 'CGG HDOS Repository';
  var folders = DriveApp.getFoldersByName(folderName);
  var props = PropertiesService.getScriptProperties();
  var configuredId = props.getProperty('HDOS_REPOSITORY_FOLDER_ID');
  if (configuredId) {
    var configuredFolder = DriveApp.getFolderById(configuredId);
    Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + configuredFolder.getId());
    return configuredFolder.getId();
  }
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
  props.setProperty('HDOS_REPOSITORY_FOLDER_ID', folder.getId());
  Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + folder.getId());
  return folder.getId();
}, 'i')).test(evidenceFile.getMimeType())) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
      } catch (evidenceError) {
        return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum menutup PICA.');
      }
    }
    const approvalStages = existingRecord.approvalStages || {};
    if (!isAdmin && (approvalStages.foreman !== true || approvalStages.spvHse !== true)) {
      return error_(409, 'Penutupan PICA memerlukan persetujuan Foreman Safety dan SPV HSE secara berurutan.');
    }
    requestedPayload.hseValidatedBy = String(user.displayName || user.email || '');
    requestedPayload.hseValidatedRole = isAdmin ? 'Admin CGG' : 'SPV HSE';
    requestedPayload.hseValidatedByUserId = String(user.id || '').trim();
    requestedPayload.hseValidatedByEmail = String(user.email || '').trim().toLowerCase();
    requestedPayload.adminOverride = isAdmin;
    requestedPayload.hseValidatedAt = new Date().toISOString();
    requestedPayload.completionDate = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
  }

  if (nextStatus === 'PROGRESS' && oldStatus === 'WAITING_HSE') {
    const approvalStages = existingRecord.approvalStages || {};
    if (approvalStages.foreman === true || approvalStages.spvHse === true) {
      return error_(409, 'PICA tidak dapat dikembalikan setelah proses persetujuan dimulai.');
    }
    if (!isHSEValidator) return error_(403, 'Hanya Foreman Safety atau SPV HSE yang dapat mengembalikan PICA kepada PIC.');
    if (!String(requestedPayload.rejectionReason || '').trim()) return error_(400, 'Alasan pengembalian wajib diisi.');
  }

  if (nextStatus !== oldStatus && ['OPEN', 'PROGRESS', 'WAITING_HSE', 'CLOSED', 'OVERDUE'].indexOf(nextStatus) === -1) {
    return error_(400, 'Status PICA tidak valid.');
  }
  return null;
}

function createSessionResponse_(user) {
  if (!isUserCompanyActive_(user)) return error_(403, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const sessionUser = { id: user.id, email: user.email, displayName: user.displayName, roles: user.roles, status: user.status, companyCode: user.companyCode || '', parentCompanyCode: user.parentCompanyCode || '', position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || '' };
  const sessionRecord = Object.assign({}, sessionUser, {
    issuedAt: Date.now(),
    expiresAt: Date.now() + (CONFIG.SESSION_TTL * 1000)
  });
  PropertiesService.getScriptProperties().setProperty('session:' + token, JSON.stringify(sessionRecord));
  CacheService.getScriptCache().put('session:' + token, JSON.stringify(sessionRecord), CONFIG.SESSION_TTL);
  return success_({ token: token, user: publicUser_(sessionUser) });
}

function passwordHash_(password, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(password), Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes);
}

// Compare fixed-format password hashes without stopping at the first differing character.
// This reduces timing leakage during hash verification; it does not replace a slow password KDF.
function constantTimeStringEquals_(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  const maxLength = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;
  for (let i = 0; i < maxLength; i++) {
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return difference === 0;
}

function migrateLegacyPassword_(user, password) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(user.id)) {
      const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
      sheet.getRange(i + 1, 3).setValue('');
      sheet.getRange(i + 1, 7, 1, 2).setValues([[passwordHash_(password, salt), salt]]);
      user.password = '';
      user.passwordHash = passwordHash_(password, salt);
      user.passwordSalt = salt;
      break;
    }
  }
}

function setGoogleSubject_(userId, subject) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(userId)) { sheet.getRange(i + 1, 9).setValue(subject); return; }
}

function isAdminCGG_(user) {
  // KTT is a technical role, never an administrator role. Only explicit Admin CGG grants administration.
  return Boolean(user && user.roles && user.roles.indexOf('Admin CGG') !== -1);
}

function isCompanyAdmin_(user) {
  return Boolean(user && user.roles && user.roles.indexOf('Company Admin') !== -1);
}

function canPublishForms_(user) {
  return isAdminCGG_(user) || isCompanyAdmin_(user);
}

function canMonitorPicas_(user) {
  if (!user) return false;
  const roles = user.roles || [];
  return isAdminCGG_(user) || isCompanyAdmin_(user) ||
    (user.roleVerified === true && roles.some(function(role) {
      return ['Foreman Safety', 'SPV HSE'].indexOf(role) >= 0;
    }));
}

function isReadOnlyController_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function isCompanyScopedRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) >= 0; });
}

function canManageCompany_(actor, targetCompanyCode) {
  if (isAdminCGG_(actor)) return true;
  if (!isCompanyAdmin_(actor)) return false;
  const ownCode = String(actor.companyCode || '').trim().toUpperCase();
  const targetCode = String(targetCompanyCode || '').trim().toUpperCase();
  if (!ownCode || !targetCode) return false;
  if (ownCode === 'CGG' && targetCode === 'CGG') return true;
  const ownCompany = findCompanyRegistry_(ownCode);
  if (!ownCompany || ownCompany.status !== 'ACTIVE') return false;
  if (ownCode === targetCode) return true;
  const targetCompany = findCompanyRegistry_(targetCode);
  return Boolean(ownCompany.role === 'Contractor' && targetCompany && targetCompany.status === 'ACTIVE' && targetCompany.role === 'Subkon' && targetCompany.parentCompanyCode === ownCode);
}

function listPublicUsers_() {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  return rows.slice(1).filter(row => row[0]).map(row => ({
    id: String(row[0]), email: String(row[1] || ''), displayName: String(row[3] || ''),
    roles: [String(row[4] || 'Subkon')], status: String(row[5] || 'INACTIVE'),
    companyCode: String(row[9] || ''), parentCompanyCode: String(row[10] || ''),
    position: String(row[11] || ''), department: String(row[12] || ''), section: String(row[13] || ''), roleVerified: String(row[14] || '').toUpperCase() === 'TRUE' || row[14] === true, requestedLevel: String(row[15] || '')
  }));
}

function createManagedUser_(payload, actor) {
  const input = isObject_(payload) ? payload : {};
  const displayName = String(input.displayName || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const role = String(input.role || 'Employee');
  const companyCode = String(input.companyCode || actor.companyCode || '').trim().toUpperCase();
  const isCGG = isAdminCGG_(actor);
  const isCGGCompanyAdmin = isCompanyAdmin_(actor) && String(actor.companyCode || '').trim().toUpperCase() === 'CGG' && companyCode === 'CGG';
  const canManageCGGUsers = isCGG || isCGGCompanyAdmin;
  const isInternalCGG = companyCode === 'CGG' && canManageCGGUsers;
  const company = companyCode && !isInternalCGG ? findCompanyRegistry_(companyCode) : null;
  const parentCompanyCode = company && company.role === 'Subkon' ? company.parentCompanyCode : '';
  const companyAdminRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const seniorRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  if (displayName.length < 2) return error_(400, 'Nama karyawan minimal 2 karakter.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error_(400, 'Format email tidak valid.');
  if (password.length < 12) return error_(400, 'Password minimal 12 karakter.');
  if ((canManageCGGUsers && cggRoles.indexOf(role) === -1) || (!canManageCGGUsers && companyAdminRoles.indexOf(role) === -1)) return error_(403, 'Jenis akun tidak diizinkan untuk peran Anda. Admin hanya dapat mendaftarkan akun sesuai cakupan perusahaannya.');
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  if (findUserByEmail_(email)) return error_(409, 'Email sudah terdaftar.');
  if (isInternalCGG) {
    // Internal CGG personnel may use their verified Google/Gmail account.
    // Privileged access still requires server-side role verification.
  } else {
    if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan harus terdaftar aktif pada master perusahaan.');
    if (!isCGG && !canManageCompany_(actor, companyCode)) return error_(403, 'Admin Perusahaan hanya dapat membuat akun dalam cakupan perusahaan sendiri dan subkon yang terdaftar di bawahnya.');
    if ((role === 'Contractor' && company.role !== 'Contractor') || (role === 'Subkon' && company.role !== 'Subkon')) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
  }
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  // New elevated roles must be explicitly verified in the Admin CGG verification panel.
  const roleVerified = false;
  const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const user = { id: Utilities.getUuid(), email: email, password: '', displayName: displayName, roles: [role], status: 'ACTIVE', passwordSalt: salt, passwordHash: passwordHash_(password, salt), googleSub: '', companyCode: isInternalCGG ? 'CGG' : companyCode, parentCompanyCode: parentCompanyCode, position: String(input.position || role).trim(), department: String(input.department || '').trim(), section: String(input.section || '').trim(), roleVerified: roleVerified };
  const userRow = [user.id, user.email, '', user.displayName, role, 'ACTIVE', user.passwordHash, user.passwordSalt, '', user.companyCode, user.parentCompanyCode, user.position, user.department, user.section, roleVerified];
  if (!appendUniqueUser_(email, userRow)) return error_(409, 'Email sudah terdaftar.');
  logAudit_(actor, 'USER_CREATED_' + role.toUpperCase().replace(/ /g, '_'), 'users', user.id, { targetEmail: user.email, role: role, companyCode: user.companyCode, status: 'ACTIVE', roleVerified: roleVerified });
  return success_(publicUser_(user));
}


function revokeUserSessions_(userId) {
  const properties = PropertiesService.getScriptProperties();
  const allProperties = properties.getProperties();
  const cache = CacheService.getScriptCache();
  let revokedCount = 0;
  Object.keys(allProperties).forEach(function(key) {
    if (key.indexOf('session:') !== 0) return;
    let session = null;
    try { session = JSON.parse(allProperties[key]); } catch (err) { session = null; }
    if (session && String(session.id || '') === String(userId)) {
      properties.deleteProperty(key);
      cache.remove(key);
      revokedCount += 1;
    }
  });
  return revokedCount;
}

function isRoleAllowedForCompany_(role, companyCode, companyRole) {
  const code = String(companyCode || '').trim().toUpperCase();
  const assignedRole = String(role || '').trim();
  if (!code || !assignedRole) return false;
  if (assignedRole === 'Admin CGG') return false; // Bootstrap/admin promotion is a separate controlled process.
  if (code === 'CGG') {
    const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
    return cggRoles.indexOf(assignedRole) >= 0;
  }
  if (assignedRole === 'Company Admin') return false;
  if (assignedRole === 'Contractor') return companyRole === 'Contractor';
  if (assignedRole === 'Subkon') return companyRole === 'Subkon';
  const contractorRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  return (companyRole === 'Contractor' || companyRole === 'Subkon') && contractorRoles.indexOf(assignedRole) >= 0;
}

function updateUserAccessCore_(userId, payload, actor, auditOut) {
  const input = isObject_(payload) ? payload : {};
  const allowedRoles = ['Company Admin', 'Contractor', 'Subkon', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const role = input.role === undefined ? null : String(input.role);
  const status = input.status === undefined ? null : String(input.status).toUpperCase();
  const companyCode = input.companyCode === undefined ? null : String(input.companyCode || '').trim().toUpperCase();
  const parentCompanyCode = input.parentCompanyCode === undefined ? null : String(input.parentCompanyCode || '').trim().toUpperCase();
  const hasVerificationUpdate = Object.prototype.hasOwnProperty.call(input, 'roleVerified');
  if (!isAdminCGG_(actor) && hasVerificationUpdate) return error_(403, 'Hanya Admin CGG yang dapat memverifikasi jabatan.');
  if (hasVerificationUpdate && typeof input.roleVerified !== 'boolean') return error_(400, 'roleVerified harus berupa boolean.');
  if (role !== null && allowedRoles.indexOf(role) === -1) return error_(400, 'Jenis akun tidak valid.');
  if (!isAdminCGG_(actor) && (companyCode !== null || parentCompanyCode !== null)) return error_(403, 'Admin Perusahaan tidak dapat mengubah relasi perusahaan akun.');
  const companyAdminAssignableRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  if (!isAdminCGG_(actor) && role !== null && (!isCompanyAdmin_(actor) || companyAdminAssignableRoles.indexOf(role) === -1)) return error_(403, 'Admin Perusahaan hanya dapat menetapkan jabatan operasional dalam cakupan perusahaannya.');
  if (status !== null && ['ACTIVE', 'INACTIVE'].indexOf(status) === -1) return error_(400, 'Status akun tidak valid.');
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) !== String(userId)) continue;
    const previousRole = String(rows[i][4] || 'Employee');
    const previousStatus = String(rows[i][5] || 'ACTIVE');
    const previousCompanyCode = String(rows[i][9] || '').trim().toUpperCase();
    const previousRoleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    const nextRole = role || previousRole;
    const existingCompanyCode = previousCompanyCode;
    if (!isAdminCGG_(actor) && (!canManageCompany_(actor, existingCompanyCode) || String(rows[i][4] || '') === 'Company Admin')) return error_(403, 'Admin Perusahaan tidak dapat mengelola akun di luar cakupannya atau mengubah Admin Perusahaan.');
    const nextCompany = companyCode === null ? String(rows[i][9] || '') : companyCode;
    const nextParent = parentCompanyCode === null ? String(rows[i][10] || '') : parentCompanyCode;
    const nextCompanyRegistry = nextCompany === 'CGG' ? null : findCompanyRegistry_(nextCompany);
    const effectiveCompanyRole = nextCompany === 'CGG' ? 'CGG' : (nextCompanyRegistry && nextCompanyRegistry.role);
    const isExistingAdminAccount = nextRole === 'Admin CGG' && previousRole === 'Admin CGG' && isAdminCGG_(actor);
    if (!isExistingAdminAccount && !isRoleAllowedForCompany_(nextRole, nextCompany, effectiveCompanyRole)) {
      return error_(403, 'Jabatan tidak sesuai dengan kategori perusahaan. KTT/PM dan Admin Perusahaan hanya untuk CGG; PJO dan jabatan operasional mengikuti master Contractor/Subkon.');
    }
    if (role !== null || companyCode !== null || parentCompanyCode !== null) {
      if (nextCompany !== 'CGG') {
        if (!nextCompany) return error_(400, 'Kode perusahaan wajib untuk akun perusahaan.');
        const company = findCompanyRegistry_(nextCompany);
        if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan tidak terdaftar aktif pada master perusahaan.');
        if (['Contractor', 'Subkon'].indexOf(nextRole) >= 0 && company.role !== nextRole) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
        if (company.role === 'Subkon') {
          const parent = findCompanyRegistry_(company.parentCompanyCode);
          if (!parent || parent.status !== 'ACTIVE' || parent.role !== 'Contractor') return error_(400, 'Relasi Contractor induk pada master perusahaan tidak valid.');
        }
      } else if (!isAdminCGG_(actor)) {
        return error_(403, 'Hanya Admin CGG yang dapat menetapkan akun internal CGG.');
      }
    }
    const storedCompanyCode = nextRole === 'Admin CGG' ? '' : nextCompany;
    const nextCompanyRecord = storedCompanyCode && storedCompanyCode !== 'CGG' ? findCompanyRegistry_(storedCompanyCode) : null;
    const storedParentCode = nextRole === 'Admin CGG' ? '' : (nextCompanyRecord ? nextCompanyRecord.parentCompanyCode : '');
    let roleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    if (role !== null && role !== String(rows[i][4] || '')) roleVerified = false;
    if (hasVerificationUpdate) roleVerified = input.roleVerified;
    if (roleVerified && ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'].indexOf(nextRole) === -1) roleVerified = false;
    const position = input.position === undefined ? String(rows[i][11] || '') : String(input.position || '').trim();
    if (input.position !== undefined && !isAdminCGG_(actor) && !isCompanyAdmin_(actor)) return error_(403, 'Hanya Admin CGG atau Admin Perusahaan yang dapat menetapkan jabatan dalam cakupannya.');
    sheet.getRange(i + 1, 5).setValue(nextRole);
    if (status !== null) sheet.getRange(i + 1, 6).setValue(status);
    sheet.getRange(i + 1, 10, 1, 2).setValues([[storedCompanyCode, storedParentCode]]);
    sheet.getRange(i + 1, 12).setValue(position);
    sheet.getRange(i + 1, 15).setValue(roleVerified);
    auditOut.push({
      action: hasVerificationUpdate ? (roleVerified ? 'ROLE_VERIFIED' : 'ROLE_VERIFICATION_REVOKED') : 'USER_ACCESS_UPDATED',
      details: {
        roleFrom: previousRole,
        roleTo: nextRole,
        statusFrom: previousStatus,
        statusTo: status || previousStatus,
        companyCodeFrom: previousCompanyCode,
        companyCodeTo: storedCompanyCode,
        roleVerifiedFrom: previousRoleVerified,
        roleVerifiedTo: roleVerified,
        position: position
      }
    });
    return success_({ id: String(rows[i][0]), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [nextRole], status: status || String(rows[i][5] || 'ACTIVE'), companyCode: storedCompanyCode, parentCompanyCode: storedParentCode, position: position, department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: roleVerified });
  }
  return error_(404, 'Akun tidak ditemukan.');
}

function updateUserAccess_(userId, payload, actor) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  const auditOut = [];
  let result;
  try {
    result = updateUserAccessCore_(userId, payload, actor, auditOut);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  // Invalidate every previously issued token for this account after the
  // authoritative user row has been committed. A later reactivation must not
  // resurrect sessions issued before the access change.
  if (result && result.success) revokeUserSessions_(userId);

  // Audit logging acquires the same script lock, so it must run after the
  // user-row transaction releases its lock.
  if (result && result.success && auditOut.length) {
    const audit = auditOut[0];
    logAudit_(actor, audit.action, 'users', userId, audit.details);
  }
  return result;
}

function isOversightRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function getOversightCompanyCodes_() {
  const allowed = {};
  const sheet = getSheet_('companies');
  const rows = sheet.getDataRange().getValues();
  // Oversight scope follows every active Contractor in the approved master,
  // so onboarding a new contractor never requires a source-code change.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Contractor' && status === 'ACTIVE') allowed[code] = true;
  }
  // Include only active subcontracts whose registered parent is an active oversight root.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const parent = String(rows[i][3] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Subkon' && status === 'ACTIVE' && allowed[parent]) allowed[code] = true;
  }
  return allowed;
}

function isRecordVisibleToUser_(record, user) {
  if (!record) return false;
  if (isAdminCGG_(user)) return true;
  if (!isCompanyScopedRole_(user)) return false;
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  const recordCompany = String(record.companyCode || record.contractorCode || record.ownerCompanyCode || '').trim().toUpperCase();
  const recordSubkon = String(record.subcontractorCode || record.subkonCode || '').trim().toUpperCase();
  const recordParent = String(record.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) return false;
  const isCggOversight = isOversightRole_(user) && user.roleVerified === true && ownCompany === 'CGG';

  // Disabled or orphaned companies must lose access even if their user account remains active.
  if (!isCggOversight && ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') return false;
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor') return false;
    }
  }

  // Verified CGG oversight roles share one scope: all active Contractors and their active registered Subkon.
  if (isCggOversight) {
    const allowed = getOversightCompanyCodes_();
    return Boolean(allowed[recordCompany] || allowed[recordSubkon] || allowed[recordParent]);
  }
  // Unverified supervisory accounts behave like crew and remain within their own tenant.

  if (parentCompany) return recordCompany === ownCompany || recordSubkon === ownCompany;
  const ownRegistry = findCompanyRegistry_(ownCompany);
  if (ownRegistry && ownRegistry.role === 'Contractor') {
    return recordCompany === ownCompany || recordSubkon === ownCompany || recordParent === ownCompany;
  }
  return recordCompany === ownCompany || recordSubkon === ownCompany;
}

function requiresRoleVerification_(user) {
  const roles = user && user.roles || [];
  const elevatedRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  return roles.some(function(role) { return elevatedRoles.indexOf(role) !== -1; });
}

function assertVerifiedRole_(user, actionLabel) {
  if (requiresRoleVerification_(user) && user.roleVerified !== true) {
    throw httpError_(403, 'Jabatan belum diverifikasi. Akun hanya dapat menggunakan akses dasar sampai verifikasi disetujui.');
  }
}

function assertTenantOwnershipUnchanged_(existingRecord, requestedPayload, user) {
  if (isAdminCGG_(user)) return;
  const ownershipFields = ['companyCode', 'contractorCode', 'parentCompanyCode', 'subcontractorCode', 'subkonCode', 'ownerCompanyCode'];
  for (let index = 0; index < ownershipFields.length; index++) {
    const field = ownershipFields[index];
    if (!Object.prototype.hasOwnProperty.call(requestedPayload, field)) continue;
    const currentValue = String(existingRecord && existingRecord[field] || '').trim().toUpperCase();
    const requestedValue = String(requestedPayload[field] || '').trim().toUpperCase();
    if (currentValue !== requestedValue) {
      throw httpError_(403, 'Identitas kepemilikan perusahaan pada record tidak dapat diubah melalui proses edit.');
    }
  }
}

function applyRecordScope_(entity, record, user, creating) {
  const roles = user.roles || [];
  if (isAdminCGG_(user)) {
    // Admin CGG has a global administrative role, but new records still need
    // an explicit tenant owner so Drive uploads, PICA validation, and Sheets
    // indexes resolve consistently. Existing record ownership is preserved
    // on UPDATE because this branch only stamps tenant fields on CREATE.
    const adminRecord = Object.assign({}, record);
    if (creating) {
      adminRecord.companyCode = 'CGG';
      adminRecord.parentCompanyCode = '';
      delete adminRecord.contractorCode;
      delete adminRecord.subcontractorCode;
      delete adminRecord.subkonCode;
    }
    return adminRecord;
  }
  if (isReadOnlyController_(user) && user.roleVerified === true) throw httpError_(403, 'Akun pengawas KTT/SPT/SPV/PJO/SPV HSE/Foreman Safety bersifat baca-saja; gunakan alur persetujuan khusus jika tersedia.');
  // Resolve a privileged company role before considering a secondary Employee role.
  // This mirrors the route-level Employee restriction for multi-role accounts.
  const role = isCompanyAdmin_(user) ? 'Company Admin' : String(roles[0] || 'Employee');
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) throw httpError_(403, 'Akun belum dikaitkan ke perusahaan. Hubungi administrator perusahaan.');
  if (ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') throw httpError_(403, 'Perusahaan akun tidak aktif atau tidak terdaftar pada master perusahaan.');
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor' || String(user.parentCompanyCode || '').trim().toUpperCase() !== String(ownRegistry.parentCompanyCode || '').trim().toUpperCase()) {
        throw httpError_(403, 'Relasi perusahaan induk Subkon tidak aktif atau tidak valid.');
      }
    }
  }
  if (requiresRoleVerification_(user) && user.roleVerified !== true && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Jabatan belum diverifikasi. Akses sementara hanya untuk laporan Inspeksi dan Hazard.');
  if (!isCompanyAdmin_(user) && roles.indexOf('Employee') >= 0 && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Akun umum hanya dapat membuat laporan Inspeksi dan Hazard.');
  if (['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) === -1) throw httpError_(403, 'Akses penulisan data ditolak.');
  const next = Object.assign({}, record);
  if (creating) {
    const targetSubkon = String(next.subcontractorCode || next.subkonCode || '').trim().toUpperCase();
    if (parentCompany) {
      if (targetSubkon && targetSubkon !== ownCompany) throw httpError_(403, 'Subkon hanya dapat membuat data untuk perusahaannya sendiri.');
      next.subcontractorCode = ownCompany;
    } else if (targetSubkon) {
      const subkon = findCompanyRegistry_(targetSubkon);
      if (!subkon || subkon.role !== 'Subkon' || subkon.status !== 'ACTIVE' || subkon.parentCompanyCode !== ownCompany) throw httpError_(403, 'Data hanya dapat ditugaskan ke Subkon aktif yang terdaftar di bawah perusahaan ini.');
    }
    next.companyCode = ownCompany;
    next.contractorCode = parentCompany || ownCompany;
    next.parentCompanyCode = parentCompany;
    return next;
  }
  if (!isRecordVisibleToUser_(next, user)) throw httpError_(403, 'Anda tidak memiliki akses untuk mengubah data ini.');
  return next;
}

function findCompanyUser_(companyCode) {
  const rows = getSheet_('users').getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][9] || '').trim().toUpperCase() === String(companyCode).trim().toUpperCase() && String(rows[i][5] || '') === 'ACTIVE') {
      return { id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Subkon')], status: String(rows[i][5] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || '') };
    }
  }
  return null;
}

// ============================================================
// RESPONSE
// ============================================================

function success_(
  data
) {
  return {
    success:
      true,

    data:
      data,

    message:
      '',

    status:
      200,

    timestamp:
      new Date().toISOString()
  };
}


function error_(
  status,
  message
) {
  return {
    success:
      false,

    data:
      null,

    message:
      message instanceof
      Error
        ? String(
            message.message ||
              message
          )
        : String(
            message ||
              'HDOS request failed'
          ),

    status:
      Number(
        status ||
          500
      ),

    timestamp:
      new Date().toISOString()
  };
}


function respond_(
  body
) {
  return ContentService
    .createTextOutput(
      JSON.stringify(
        body
      )
    )
    .setMimeType(
      ContentService
        .MimeType
        .JSON
    );
}


// ============================================================
// REQUEST BODY
// ============================================================

function parseRequestBody_(
  e
) {
  if (
    !e ||
    !e.postData ||
    !e.postData.contents
  ) {
    return {};
  }

  try {
    const body =
      JSON.parse(
        e.postData.contents
      );

    return isObject_(
      body
    )
      ? body
      : {};
  } catch (err) {
    throw new Error(
      'Payload JSON tidak valid'
    );
  }
}


// ============================================================
// USER FUNCTIONS
// ============================================================

function findUserByEmail_(email) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || '').trim().toLowerCase() !== String(email).trim().toLowerCase()) continue;
    return {
      id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), password: String(rows[i][2] || ''),
      displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Employee')], status: String(rows[i][5] || 'INACTIVE'),
      passwordHash: String(rows[i][6] || ''), passwordSalt: String(rows[i][7] || ''), googleSub: String(rows[i][8] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || ''), position: String(rows[i][11] || ''), department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true, requestedLevel: String(rows[i][15] || '')
    };
  }
  return null;
}

function requireAuth_(token) {
  if (!token) throw httpError_(401, 'Unauthorized: Token required');
  const properties = PropertiesService.getScriptProperties();
  // Script Properties are the authoritative session registry. Do not fall
  // back to CacheService: a revoked persistent token must never be revived by
  // a stale cache entry.
  const raw = properties.getProperty('session:' + token);
  if (!raw) {
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Unauthorized: Session invalid. Silakan masuk kembali.');
  }
  let session;
  try {
    session = JSON.parse(raw);
  } catch (error) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Data sesi tidak valid. Silakan masuk kembali.');
  }
  const now = Date.now();
  if (!Number.isFinite(Number(session.expiresAt)) || Number(session.expiresAt) <= now) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Sesi telah kedaluwarsa. Silakan masuk kembali.');
  }
  const current = findUserByEmail_(session.email);
  // Bind every session to the immutable user ID captured at issuance. An email
  // address may be changed or reused; an old token must never authenticate a
  // different account that later receives the same email address.
  if (!current || !session.id || String(current.id) !== String(session.id) || current.status !== 'ACTIVE') {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Akun tidak aktif, berubah, atau tidak ditemukan. Silakan masuk kembali.');
  }
  if (!isUserCompanyActive_(current)) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  }
  // Always trust current role/status from the users sheet, not stale client session data.
  return { id: current.id, email: current.email, displayName: current.displayName, roles: current.roles, status: current.status, companyCode: current.companyCode || '', parentCompanyCode: current.parentCompanyCode || '', position: current.position || '', department: current.department || '', section: current.section || '', roleVerified: current.roleVerified === true };
}

function publicUser_(
  user
) {
  return {
    id:
      user.id,

    email:
      user.email,

    displayName:
      user.displayName,

    roles:
      user.roles,
    status:
      user.status,
    companyCode: user.companyCode || '',
    parentCompanyCode: user.parentCompanyCode || '',
    position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || ''
  };
}


// ============================================================
// SPREADSHEET FUNCTIONS
// ============================================================

function validateDatabaseSpreadsheet_(spreadsheet) {
  if (!spreadsheet) throw new Error('Spreadsheet database tidak tersedia untuk validasi.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const requiredHeaders = Object.assign({}, ENTITY_SCHEMAS, {
    users: ['id', 'email', 'password', 'displayName', 'role', 'status', 'passwordHash', 'passwordSalt', 'googleSub', 'companyCode', 'parentCompanyCode', 'position', 'department', 'section', 'roleVerified', 'requestedLevel'],
    companies: ['companyCode', 'companyName', 'role', 'parentCompanyCode', 'emailDomains', 'autoProvision', 'status', 'passportStatus', 'picName', 'picContact', 'safetyPassportExpiry']
  });
  const missingSheets = [];
  const invalidSheets = [];
  requiredSheets.forEach(function(name) {
    const sheet = spreadsheet.getSheetByName(name);
    if (!sheet) {
      missingSheets.push(name);
      return;
    }
    const expected = requiredHeaders[name] || [];
    if (expected.length === 0) {
      invalidSheets.push(name);
      return;
    }
    const lastColumn = sheet.getLastColumn();
    const headers = lastColumn > 0
      ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
          return String(value || '').trim();
        })
      : [];
    if (expected.some(function(header) { return headers.indexOf(header) < 0; })) {
      invalidSheets.push(name);
    }
  });
  return {
    valid: missingSheets.length === 0 && invalidSheets.length === 0,
    missingSheets: missingSheets,
    invalidSheets: invalidSheets
  };
}


/**
 * Canonicalize Spreadsheet cell values without losing type information.
 * Date values are compared by epoch; strings, numbers, and booleans remain distinct.
 */
function normalizeDatabaseCellForComparison_(value) {
  if (value instanceof Date) return 'date:' + value.getTime();
  if (value === null || value === undefined) return 'null:';
  return typeof value + ':' + String(value);
}

/**
 * Compare the full copied database snapshot with its source in bounded row chunks.
 * This verifies cell contents as well as sheet dimensions and headers, while avoiding
 * one oversized Spreadsheet read for large operational registers.
 */

/**
 * Verify a full Drive copy of a Spreadsheet without requiring HDOS schema
 * readiness. This is used for the mandatory pre-migration backup so that
 * legacy/missing sheets can be preserved before setup() changes anything.
 */
function compareAllSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const mismatches = [];
  const sourceSheets = sourceSpreadsheet.getSheets();
  const copySheets = copySpreadsheet.getSheets();
  const sourceNames = sourceSheets.map(function(sheet) { return sheet.getName(); }).sort();
  const copyNames = copySheets.map(function(sheet) { return sheet.getName(); }).sort();
  if (JSON.stringify(sourceNames) !== JSON.stringify(copyNames)) {
    return { valid: false, mismatches: ['Daftar nama sheet sumber dan salinan berbeda.'] };
  }
  const chunkSize = 500;
  sourceSheets.forEach(function(sourceSheet) {
    const name = sourceSheet.getName();
    const copySheet = copySpreadsheet.getSheetByName(name);
    const sourceRows = sourceSheet.getLastRow();
    const copyRows = copySheet.getLastRow();
    const sourceColumns = sourceSheet.getLastColumn();
    const copyColumns = copySheet.getLastColumn();
    if (sourceRows !== copyRows || sourceColumns !== copyColumns) {
      mismatches.push(name + ': dimensi sumber ' + sourceRows + 'x' + sourceColumns +
        ', salinan ' + copyRows + 'x' + copyColumns);
      return;
    }
    if (sourceRows === 0 || sourceColumns === 0) return;
    for (let startRow = 1; startRow <= sourceRows; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceRows - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceColumns).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyColumns).getValues();
      let different = false;
      for (let row = 0; row < rowCount && !different; row++) {
        for (let column = 0; column < sourceColumns; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            different = true;
            break;
          }
        }
      }
      if (different) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function compareDatabaseSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const mismatches = [];
  const chunkSize = 500;
  requiredSheets.forEach(function(name) {
    const sourceSheet = sourceSpreadsheet.getSheetByName(name);
    const copySheet = copySpreadsheet.getSheetByName(name);
    if (!sourceSheet || !copySheet) {
      mismatches.push(name + ': sheet tidak ditemukan');
      return;
    }
    const sourceLastRow = sourceSheet.getLastRow();
    const copyLastRow = copySheet.getLastRow();
    const sourceLastColumn = sourceSheet.getLastColumn();
    const copyLastColumn = copySheet.getLastColumn();
    if (sourceLastRow !== copyLastRow || sourceLastColumn !== copyLastColumn) {
      mismatches.push(name + ': dimensi sumber ' + sourceLastRow + 'x' + sourceLastColumn +
        ', salinan ' + copyLastRow + 'x' + copyLastColumn);
      return;
    }
    if (sourceLastRow === 0 || sourceLastColumn === 0) return;
    const sourceHeaders = sourceSheet.getRange(1, 1, 1, sourceLastColumn).getValues()[0];
    const copyHeaders = copySheet.getRange(1, 1, 1, copyLastColumn).getValues()[0];
    if (sourceHeaders.length !== copyHeaders.length || sourceHeaders.some(function(value, index) {
      return normalizeDatabaseCellForComparison_(value) !== normalizeDatabaseCellForComparison_(copyHeaders[index]);
    })) {
      mismatches.push(name + ': header berbeda');
      return;
    }

    for (let startRow = 2; startRow <= sourceLastRow; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceLastRow - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceLastColumn).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyLastColumn).getValues();
      let chunkMismatch = false;
      for (let row = 0; row < rowCount && !chunkMismatch; row++) {
        for (let column = 0; column < sourceLastColumn; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            chunkMismatch = true;
            break;
          }
        }
      }
      if (chunkMismatch) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function isAccessibleDatabaseBackupFile_(fileId, backupFolderId) {
  try {
    if (!fileId || !backupFolderId) return false;
    const file = DriveApp.getFileById(String(fileId));
    if (!file || file.getMimeType() !== MimeType.GOOGLE_SHEETS) return false;
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) return true;
    }
  } catch (error) {
    return false;
  }
  return false;
}

function hasRecentSuccessfulDatabaseBackup_(spreadsheet, maxAgeHours, backupFolderId) {
  const sheet = spreadsheet && spreadsheet.getSheetByName('backup_logs');
  if (!sheet) return false;
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const createdAtIndex = headers.indexOf('createdAt');
  const fileIdIndex = headers.indexOf('fileId');
  const statusIndex = headers.indexOf('status');
  if (createdAtIndex < 0 || fileIdIndex < 0 || statusIndex < 0) return false;

  const startRow = Math.max(2, lastRow - 29);
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, lastColumn).getValues();
  const now = Date.now();
  const cutoff = now - Math.max(1, Number(maxAgeHours) || 30) * 60 * 60 * 1000;
  return rows.some(function(row) {
    const timestamp = Date.parse(String(row[createdAtIndex] || ''));
    const fileId = String(row[fileIdIndex] || '').trim();
    return String(row[statusIndex] || '').trim().toUpperCase() === 'SUCCESS' &&
      Number.isFinite(timestamp) && timestamp >= cutoff && timestamp <= now + 5 * 60 * 1000 &&
      isAccessibleDatabaseBackupFile_(fileId, backupFolderId);
  });
}

function getHealthReadiness_() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  const googleOAuthConfigured = Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim());
  if (!spreadsheetId) return error_(503, 'Backend belum siap: Spreadsheet belum dikonfigurasi.');

  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } catch (error) {
    return error_(503, 'Backend belum siap: Spreadsheet tidak dapat diakses.');
  }

  const validation = validateDatabaseSpreadsheet_(spreadsheet);
  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  let backupFolderAccessible = false;
  if (backupFolderId) {
    try {
      const backupFolder = DriveApp.getFolderById(backupFolderId);
      backupFolderAccessible = Boolean(backupFolder && backupFolder.getId() === backupFolderId);
    } catch (backupFolderError) {
      backupFolderAccessible = false;
    }
  }
  let dailyBackupTriggerInstalled = false;
  try {
    dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (triggerError) {
    dailyBackupTriggerInstalled = false;
  }
  const recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  const backupReady = backupFolderAccessible && dailyBackupTriggerInstalled && recentSuccessfulBackup;
  const ready = validation.valid && googleOAuthConfigured && backupReady;
  return success_({
    status: ready ? 'ready' : 'not_ready',
    checks: {
      spreadsheetAccessible: true,
      schemaReady: validation.valid,
      googleOAuthConfigured: googleOAuthConfigured,
      backupFolderAccessible: backupFolderAccessible,
      dailyBackupTriggerInstalled: dailyBackupTriggerInstalled,
      recentSuccessfulBackup: recentSuccessfulBackup,
      backupReady: backupReady,
      missingSheetCount: validation.missingSheets.length,
      invalidSchemaSheetCount: validation.invalidSheets.length
    }
  });
}


/**
 * Read-only administrator diagnostic. Run manually from the Apps Script editor.
 * Reports missing sheet names and readiness flags without exposing IDs, tokens,
 * email domains, or changing the database.
 */

/**
 * One-time administrator workflow for a legacy/incomplete database.
 * Sequence: verified full snapshot -> non-destructive schema reconciliation
 * -> daily backup trigger -> verified post-migration backup -> readiness report.
 * Never clears operational records and never changes registration policy.
 */
function prepareBackendAfterVerifiedBackup() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  if (!spreadsheetId) throw new Error('Isi Script Property HDOS_SPREADSHEET_ID terlebih dahulu.');
  if (!String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()) {
    throw new Error('Isi Script Property GOOGLE_CLIENT_ID sebelum persiapan backend.');
  }

  // The backup routine creates a dedicated folder if none is configured and
  // verifies the entire copied spreadsheet before returning success.
  const preMigrationBackup = createDatabaseBackup();
  if (!preMigrationBackup || preMigrationBackup.success !== true) {
    throw new Error('Backup sebelum migrasi belum terverifikasi; setup dibatalkan.');
  }

  // setup() reconciles sheet/header schemas by field name and preserves
  // unknown columns. It does not clear operational rows or create demo users.
  setup();
  const triggerId = installDailyDatabaseBackupTrigger();

  // Readiness requires a recent successful backup of the post-migration schema.
  const postMigrationBackup = createDatabaseBackup();
  const diagnostic = diagnoseBackendSetup();
  return {
    success: true,
    preMigrationBackup: preMigrationBackup,
    postMigrationBackup: postMigrationBackup,
    dailyBackupTriggerId: triggerId,
    diagnostic: diagnostic,
    note: diagnostic.ready
      ? 'Backend siap menurut pemeriksaan konfigurasi; lanjutkan UAT akun dan modul.'
      : 'Migrasi schema dan backup selesai, tetapi readiness masih memerlukan konfigurasi administrator yang ditampilkan pada diagnostic.'
  };
}

function diagnoseBackendSetup() {
  const properties = PropertiesService.getScriptProperties();
  const report = {
    checkedAt: new Date().toISOString(),
    spreadsheetConfigured: Boolean(String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim()),
    googleOAuthConfigured: Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()),
    missingSheets: [],
    invalidSchemaSheets: [],
    backupFolderAccessible: false,
    dailyBackupTriggerInstalled: false,
    recentSuccessfulBackup: false
  };

  let spreadsheet = null;
  try {
    spreadsheet = getSpreadsheet_();
    const validation = validateDatabaseSpreadsheet_(spreadsheet);
    report.spreadsheetAccessible = true;
    report.missingSheets = validation.missingSheets;
    report.invalidSchemaSheets = validation.invalidSheets;
  } catch (error) {
    report.spreadsheetAccessible = false;
    report.spreadsheetError = String(error && error.message || error);
  }

  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  if (backupFolderId) {
    try {
      const folder = DriveApp.getFolderById(backupFolderId);
      report.backupFolderAccessible = Boolean(folder && folder.getId() === backupFolderId);
    } catch (error) {
      report.backupFolderAccessible = false;
    }
  }

  try {
    report.dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (error) {
    report.dailyBackupTriggerInstalled = false;
  }

  if (spreadsheet && backupFolderId) {
    report.recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  }

  report.backupReady = report.backupFolderAccessible &&
    report.dailyBackupTriggerInstalled && report.recentSuccessfulBackup;
  report.schemaReady = report.spreadsheetAccessible &&
    report.missingSheets.length === 0 && report.invalidSchemaSheets.length === 0;
  report.ready = report.schemaReady && report.googleOAuthConfigured && report.backupReady;

  Logger.log('HDOS BACKEND DIAGNOSTIC: ' + JSON.stringify(report, null, 2));
  return report;
}

function getSpreadsheet_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error('Script Property HDOS_SPREADSHEET_ID belum dikonfigurasi.');
  return SpreadsheetApp.openById(spreadsheetId);
}


function getSheet_(
  name
) {
  const spreadsheet = getSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet && ENTITY_SCHEMAS[name]) {
    sheet = spreadsheet.insertSheet(name);
    sheet.getRange(1, 1, 1, ENTITY_SCHEMAS[name].length).setValues([ENTITY_SCHEMAS[name]]);
    sheet.setFrozenRows(1);
  }
  if (!sheet) throw new Error('Sheet tidak ditemukan: ' + name);
  return sheet;
}


// ============================================================
// CRUD — READ ALL
// ============================================================

function readRecentAuditLogs_(limit) {
  const sheet = getSheet_('audit_logs');
  const lastRow = sheet.getLastRow();
  const columnCount = sheet.getLastColumn();
  if (lastRow < 2 || columnCount < 1) return [];
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 500));
  const startRow = Math.max(2, lastRow - safeLimit + 1);
  const values = sheet.getRange(startRow, 1, lastRow - startRow + 1, columnCount).getValues();
  return values.filter(function(row) {
    return row[0] !== '' && row[0] !== null && row[0] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  }).reverse();
}


function readAll_(
  entity
) {
  const sheet = getSheet_(entity);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return [];

  // Read the register in one Spreadsheet request. The former row-by-row
  // getRange calls scaled poorly and could time out as operational records grew.
  const values = sheet.getRange(1, 1, lastRow, columnCount).getValues();
  const headers = values[0].map(function(value) {
    return String(value || '').trim();
  });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');

  // Locate records by the header name, not by column A. Some existing HDOS
  // workbooks have a blank leading column, which otherwise hides every row.
  return values.slice(1).filter(function(row) {
    return row[idIndex] !== '' && row[idIndex] !== null && row[idIndex] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  });
}


// ============================================================
// CRUD — READ ONE
// ============================================================

function readOne_(
  entity,
  id
) {
  const sheet =
    getSheet_(
      entity
    );

  const rowNumber =
    findRecordRow_(
      sheet,
      id
    );

  if (!rowNumber) {
    throw httpError_(
      404,
      'Record not found'
    );
  }

  return parseRow_(
    sheet,
    rowNumber
  );
}


// ============================================================
// CRUD — CREATE
// ============================================================

function normalizeCreateValue_(value) {
  if (Array.isArray(value)) return value.map(normalizeCreateValue_);
  if (value && typeof value === 'object') {
    const normalized = {};
    Object.keys(value).sort().forEach(function(key) {
      normalized[key] = normalizeCreateValue_(value[key]);
    });
    return normalized;
  }
  return value;
}

function createPayloadFingerprint_(payload) {
  const canonical = JSON.stringify(normalizeCreateValue_(payload || {}));
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    canonical,
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(digest);
}

function isSameCreatePayload_(existing, payload) {
  // New records retain the original CREATE fingerprint. This remains stable
  // even after later UPDATE operations change the live operational fields.
  if (existing && existing._createFingerprint) {
    return existing._createFingerprint === createPayloadFingerprint_(payload);
  }

  // Backward compatibility for records created before fingerprints existed.
  return Object.keys(payload || {}).every(function(key) {
    return JSON.stringify(normalizeCreateValue_(existing[key])) ===
      JSON.stringify(normalizeCreateValue_(payload[key]));
  });
}

function getExistingRecordForCreate_(sheet, id, user, payload) {
  const rowNumber = findRecordRow_(sheet, id);
  if (!rowNumber) return null;
  const existing = parseRow_(sheet, rowNumber);
  if (!isAdminCGG_(user) && !isRecordVisibleToUser_(existing, user)) {
    throw httpError_(403, 'ID record sudah digunakan di luar cakupan perusahaan Anda.');
  }
  if (payload && !isSameCreatePayload_(existing, payload)) {
    throw httpError_(409, 'ID record sudah pernah digunakan untuk data yang berbeda. Periksa antrean dan buat laporan baru jika memang merupakan kejadian berbeda.');
  }
  return existing;
}

function createRecord_(
  entity,
  payload,
  user
) {
  const sheet =
    getSheet_(
      entity
    );

  const safePayload =
    isObject_(
      payload
    )
      ? payload
      : {};

  const now =
    new Date().toISOString();


  // ----------------------------------------------------------
  // PRESERVE LOCAL ID
  // ----------------------------------------------------------

  const id =
    typeof safePayload.id ===
      'string' &&
    safePayload.id.trim()
      ? safePayload.id.trim()
      : Utilities.getUuid();


  // ----------------------------------------------------------
  // IDEMPOTENCY
  // ----------------------------------------------------------

  const existing = getExistingRecordForCreate_(sheet, id, user, safePayload);
  if (existing) {
    // Complete the CREATE audit if the original request committed its record
    // but failed before the audit append/response completed.
    logAudit_(user, 'CREATE', entity, id, { code: existing.code }, 'CREATE:' + entity + ':' + id);
    return existing;
  }


  // ----------------------------------------------------------
  // TIMESTAMP
  // ----------------------------------------------------------

  const createdAt =
    typeof safePayload.createdAt ===
        'string' &&
      safePayload.createdAt
      ? safePayload.createdAt
      : now;

  const updatedAt =
    typeof safePayload.updatedAt ===
        'string' &&
      safePayload.updatedAt
      ? safePayload.updatedAt
      : now;


  // ----------------------------------------------------------
  // SCHEMA
  // ----------------------------------------------------------

  const headers =
    ENTITY_SCHEMAS[
      entity
    ];

  if (!headers) {
    throw new Error(
      'Schema entity tidak ditemukan: ' +
        entity
    );
  }


  // ----------------------------------------------------------
  // LOCK CONCURRENT CREATE
  // ----------------------------------------------------------

  const lock =
    LockService
      .getScriptLock();

  let item;

  lock.waitLock(
    10000
  );

  try {

    // Recheck after lock to prevent duplicate records and duplicate
    // human-readable codes when two devices create records concurrently.
    const duplicate = getExistingRecordForCreate_(sheet, id, user, safePayload);
    if (duplicate) return duplicate;

    // Allocate a monotonic per-entity/year sequence while holding the
    // Script Lock. The sequence is derived from existing codes, not row
    // positions, so deleting a trailing row cannot recycle an issued code.
    const suppliedCode = typeof safePayload.code === 'string' ? safePayload.code.trim() : '';
    const code = suppliedCode || buildEntityCode_(entity, sheet);
    if (isEntityCodeInUse_(sheet, code)) {
      throw httpError_(409, 'Nomor register ' + code + ' sudah digunakan. Muat ulang data dan coba kembali.');
    }

    // Canonical item is assembled inside the same critical section as
    // the duplicate check and append.
    item = Object.assign({}, safePayload, {
      id: id,
      _createFingerprint: createPayloadFingerprint_(safePayload),
      code: code,
      createdAt: createdAt,
      updatedAt: updatedAt,
      status: safePayload.status || 'OPEN'
    });

    sheet.appendRow(
      buildEntityRow_(
        entity,
        item,
        headers
      )
    );

    SpreadsheetApp.flush();

  } finally {
    lock.releaseLock();
  }


  // ----------------------------------------------------------
  // AUDIT
  // ----------------------------------------------------------

  logAudit_(
    user,
    'CREATE',
    entity,
    id,
    { code: item.code },
    'CREATE:' + entity + ':' + id
  );

  return item;
}


// ============================================================
// CRUD — UPDATE
// ============================================================

function isExpectedPicaStateCurrent_(current, expected) {
  if (!expected) return true;
  const currentStages = current && current.approvalStages || {};
  const expectedStages = expected.approvalStages || {};
  return String(current && current.status || '').toUpperCase() === String(expected.status || '').toUpperCase() &&
    ['foreman', 'spvHse', 'ktt'].every(function(stage) {
      return (currentStages[stage] === true) === (expectedStages[stage] === true);
    });
}

function isExpectedRecordVersionCurrent_(current, expectedUpdatedAt) {
  if (expectedUpdatedAt === null || expectedUpdatedAt === undefined || expectedUpdatedAt === '') return true;
  return String(current && current.updatedAt || '') === String(expectedUpdatedAt);
}

function areUpdateValuesEqual_(left, right) {
  if (left === right) return true;
  if (left === null || right === null || left === undefined || right === undefined) return left === right;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++) {
      if (!areUpdateValuesEqual_(left[index], right[index])) return false;
    }
    return true;
  }
  if (typeof left === 'object' || typeof right === 'object') {
    if (typeof left !== 'object' || typeof right !== 'object') return false;
    // Update payloads may intentionally contain partial nested objects
    // (for example riskMatrix or approvalStages, which the API merges).
    // Treat the payload as applied when every submitted nested key matches
    // the persisted record; unrelated server-side nested keys may remain.
    const expectedKeys = Object.keys(right);
    for (let index = 0; index < expectedKeys.length; index++) {
      const key = expectedKeys[index];
      if (!Object.prototype.hasOwnProperty.call(left, key) ||
          !areUpdateValuesEqual_(left[key], right[key])) return false;
    }
    return true;
  }
  return false;
}

function isUpdatePayloadAlreadyApplied_(current, payload) {
  if (!current || !isObject_(payload)) return false;
  const keys = Object.keys(payload).filter(function(key) {
    // updatedAt is deliberately changed by the server after each successful write.
    return key !== 'updatedAt';
  });
  if (keys.length === 0) return false;
  return keys.every(function(key) {
    return areUpdateValuesEqual_(current[key], payload[key]);
  });
}

function updateRecord_(
  entity,
  id,
  payload,
  user,
  auditDetails,
  expectedPicaState,
  expectedRecordUpdatedAt
) {
  const sheet = getSheet_(entity);
  const headers = ENTITY_SCHEMAS[entity];
  if (!headers) throw new Error('Schema entity tidak ditemukan: ' + entity);
  const safePayload = isObject_(payload) ? payload : {};
  const lock = LockService.getScriptLock();
  let item;
  let replayedUpdate = false;
  let linkedHazardUpdate = null;
  let linkedHazardRollback = null;

  lock.waitLock(10000);
  try {
    const rowNumber = findRecordRow_(sheet, id);
    if (!rowNumber) throw httpError_(404, 'Record not found');
    const old = parseRow_(sheet, rowNumber);

    const recordVersionCurrent = isExpectedRecordVersionCurrent_(old, expectedRecordUpdatedAt);
    replayedUpdate = !recordVersionCurrent && isUpdatePayloadAlreadyApplied_(old, safePayload);

    // A successful update may reach the Spreadsheet while its response is lost.
    // When the same queued payload is replayed against the newer version, accept
    // it as already applied instead of converting a successful write into 409.
    if (replayedUpdate) {
      item = old;
    } else {
      // Reject PICA writes validated against a stale approval state.
      if (entity === 'picas' && !isExpectedPicaStateCurrent_(old, expectedPicaState)) {
        throw httpError_(409, 'PICA telah diperbarui oleh pengguna lain. Muat ulang data sebelum melanjutkan persetujuan.');
      }

      // Reject stale edits for every operational entity, not only PICA approvals.
      if (!recordVersionCurrent) {
        throw httpError_(409, 'Data telah diperbarui oleh pengguna lain. Muat ulang data sebelum menyimpan perubahan.');
      }

      item = Object.assign({}, old, safePayload, {
        id: String(id),
        code: old.code,
        createdAt: old.createdAt,
        updatedAt: new Date().toISOString(),
        // The original CREATE fingerprint is server-owned immutable metadata.
        // Never accept a client-supplied replacement during a later UPDATE.
        _createFingerprint: old._createFingerprint
      });

      if (entity === 'hazards' && safePayload.riskMatrix && isObject_(safePayload.riskMatrix)) {
        item.riskMatrix = Object.assign({}, old.riskMatrix || {}, safePayload.riskMatrix);
      }

      if (entity === 'picas' && safePayload.approvalStages && isObject_(safePayload.approvalStages)) {
        item.approvalStages = Object.assign({}, old.approvalStages || {}, safePayload.approvalStages);
      }

      const oldPicaRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
      try {
        sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
          buildEntityRow_(entity, item, headers)
        ]);
        // A Hazard-origin PICA and its source Hazard form one logical closure.
        // Keep a rollback snapshot so a failed flush cannot leave only one side closed.
        if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
            String(old.status || '').toUpperCase() !== 'CLOSED') {
          linkedHazardRollback = {};
          linkedHazardUpdate = syncHazardClosedFromPica_(item, linkedHazardRollback);
        }
        SpreadsheetApp.flush();
      } catch (writeError) {
        let rollbackError = null;
        try {
          if (linkedHazardRollback && linkedHazardRollback.sheet && linkedHazardRollback.rowNumber &&
              linkedHazardRollback.previousRowValues) {
            linkedHazardRollback.sheet.getRange(
              linkedHazardRollback.rowNumber, 1, 1, linkedHazardRollback.previousRowValues.length
            ).setValues([linkedHazardRollback.previousRowValues]);
          }
          sheet.getRange(rowNumber, 1, 1, headers.length).setValues([oldPicaRowValues]);
          SpreadsheetApp.flush();
        } catch (errorDuringRollback) {
          rollbackError = errorDuringRollback;
        }
        if (rollbackError) {
          throw new Error('Penutupan PICA/Hazard gagal dan rollback tidak tuntas: ' +
            String(rollbackError && rollbackError.message || rollbackError) +
            '. Kesalahan awal: ' + String(writeError && writeError.message || writeError));
        }
        throw writeError;
      }
    }
  } finally {
    lock.releaseLock();
  }

  // Always attempt the same version-scoped audit event, including on replay.
  // If an earlier audit append failed, the retry completes it; if it succeeded,
  // deterministic event identity prevents a duplicate row.
  const updateAuditKey = 'UPDATE:' + entity + ':' + id + ':' + String(item.updatedAt || '');
  logAudit_(user, 'UPDATE', entity, id, auditDetails, updateAuditKey);
  if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
      String(item.source || '').trim().toUpperCase() === 'HAZARD') {
    const hazard = linkedHazardUpdate || findLinkedHazardForPica_(item);
    if (hazard) {
      logAudit_(user, 'AUTO_CLOSE_FROM_PICA', 'hazards', hazard.id, {
        hazardCode: hazard.code,
        sourcePicaCode: item.code,
        reason: 'PICA telah ditutup setelah persetujuan Foreman Safety dan SPV HSE.'
      }, 'AUTO_CLOSE_FROM_PICA:' + id + ':' + String(item.updatedAt || ''));
    }
  }
  return item;
}

/**
 * Closes the Hazard register record linked to a successfully closed Hazard-origin PICA.
 * Matching is tenant-scoped and performed while updateRecord_ holds the script lock.
 */
function findLinkedHazardForPica_(pica) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) return null;
  const sheet = getSheet_('hazards');
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() === sourceRefCode &&
        String(hazard.companyCode || '').trim().toUpperCase() === companyCode) return hazard;
  }
  return null;
}

function syncHazardClosedFromPica_(pica, rollbackContext) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) throw new Error('Referensi Hazard dan perusahaan pada PICA wajib tersedia untuk penutupan.');

  const sheet = getSheet_('hazards');
  const headers = ENTITY_SCHEMAS.hazards;
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() !== sourceRefCode ||
        String(hazard.companyCode || '').trim().toUpperCase() !== companyCode) continue;
    if (String(hazard.status || '').trim().toUpperCase() === 'CLOSED') return null;

    const previousRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
    if (rollbackContext) {
      rollbackContext.sheet = sheet;
      rollbackContext.rowNumber = rowNumber;
      rollbackContext.previousRowValues = previousRowValues;
    }
    const updated = Object.assign({}, hazard, {
      status: 'CLOSED',
      updatedAt: new Date().toISOString()
    });
    sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
      buildEntityRow_('hazards', updated, headers)
    ]);
    return updated;
  }
  throw new Error('Hazard sumber ' + sourceRefCode + ' tidak ditemukan pada perusahaan ' + companyCode + '; PICA tidak dapat ditutup.');
}

// ============================================================
// PARSE SHEET ROW
// ============================================================

function parseRowValues_(sheetName, headers, row) {
  const normalized = {};
  headers.forEach(function(header, index) {
    if (header !== 'payload') normalized[header] = row[index];
  });

  let payload = {};
  const payloadIndex = headers.indexOf('payload');
  if (payloadIndex >= 0) {
    try {
      payload = JSON.parse(String(row[payloadIndex] || '{}'));
    } catch (error) {
      payload = {};
    }
  }

  const result = Object.assign({}, payload, normalized);

  if (sheetName === 'hazards') {
    result.riskMatrix = {
      severity: Number(normalized.severity || (payload.riskMatrix && payload.riskMatrix.severity) || 0),
      likelihood: Number(normalized.likelihood || (payload.riskMatrix && payload.riskMatrix.likelihood) || 0),
      score: Number(normalized.riskScore || (payload.riskMatrix && payload.riskMatrix.score) || 0),
      level: String(normalized.riskLevel || (payload.riskMatrix && payload.riskMatrix.level) || '')
    };
  }

  if (sheetName === 'picas') {
    result.approvalStages = {
      foreman: Boolean(normalized.foremanApproval || (payload.approvalStages && payload.approvalStages.foreman)),
      spvHse: Boolean(normalized.spvHseApproval || (payload.approvalStages && payload.approvalStages.spvHse))
    };
  }

  return result;
}

function parseRow_(
  sheet,
  rowNumber
) {
  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return {};
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const row = sheet.getRange(rowNumber, 1, 1, columnCount).getValues()[0];
  return parseRowValues_(sheet.getName(), headers, row);
}


// ============================================================
// BUILD NORMALIZED SHEET ROW
// ============================================================

function buildEntityRow_(
  entity,
  item,
  headers
) {
  return headers.map(
    function(header) {

      // ------------------------------------------------------
      // CANONICAL JSON
      // ------------------------------------------------------

      if (
        header ===
          'payload'
      ) {
        return JSON.stringify(
          item
        );
      }


      // ------------------------------------------------------
      // HAZARD NESTED RISK MATRIX
      // ------------------------------------------------------

      if (
        entity ===
          'hazards' &&
        header ===
          'severity'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'severity'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'likelihood'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'likelihood'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskScore'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'score'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskLevel'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'level'
          ],
          ''
        );
      }


      // ------------------------------------------------------
      // HAZARD AI SUGGESTIONS
      // ------------------------------------------------------

      if (
        header ===
          'aiSuggestions'
      ) {
        const value =
          item.aiSuggestions;

        return Array.isArray(
          value
        )
          ? value.join(
              ' | '
            )
          : String(
              value || ''
            );
      }


      // ------------------------------------------------------
      // PICA NESTED APPROVAL
      // ------------------------------------------------------

      if (
        entity ===
          'picas' &&
        header ===
          'foremanApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'foreman'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'spvHseApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'spvHse'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'kttApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'ktt'
            ],
            false
          )
        );
      }


      // ------------------------------------------------------
      // NULL / UNDEFINED
      // ------------------------------------------------------

      const value =
        item[header];

      if (
        value ===
          undefined ||
        value ===
          null
      ) {
        return '';
      }


      // ------------------------------------------------------
      // ARRAY
      // ------------------------------------------------------

      if (
        Array.isArray(
          value
        )
      ) {
        return value.join(
          ' | '
        );
      }


      // ------------------------------------------------------
      // OBJECT
      // ------------------------------------------------------

      if (
        typeof value ===
          'object'
      ) {
        return JSON.stringify(
          value
        );
      }


      return value;
    }
  );
}


// ============================================================
// FIND RECORD BY ID
// ============================================================

function findRecordRow_(
  sheet,
  id
) {
  const lastRow =
    sheet.getLastRow();

  if (
    lastRow < 2
  ) {
    return null;
  }

  const lastColumn = sheet.getLastColumn();
  if (lastColumn < 1) return null;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const ids = sheet.getRange(2, idIndex + 1, lastRow - 1, 1).getValues();

  for (
    let i = 0;
    i < ids.length;
    i++
  ) {
    if (
      String(
        ids[i][0]
      ) ===
      String(id)
    ) {
      return i + 2;
    }
  }

  return null;
}


// ============================================================
// ENTITY CODE
// ============================================================

function getEntityCodePrefix_(entity) {
  const prefixMap = {
    inspections: 'INS',
    hazards: 'HAZ',
    picas: 'PICA',
    incidents: 'INC'
  };
  return prefixMap[entity] || String(entity || '').slice(0, 3).toUpperCase();
}

/**
 * Checks a human-readable code against the entity's code column.
 * Header lookup keeps this safe if columns are reordered or legacy columns exist.
 */
function isEntityCodeInUse_(sheet, code) {
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const codeIndex = headers.indexOf('code');
  if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const values = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
  const normalized = String(code || '').trim().toUpperCase();
  return values.some(function(row) {
    return String(row[0] || '').trim().toUpperCase() === normalized;
  });
}

/**
 * Generates the next numeric sequence for the current year.
 * Existing non-numeric legacy codes remain untouched and are not rewritten.
 */
function buildEntityCode_(entity, sheet) {
  const prefix = getEntityCodePrefix_(entity);
  const year = new Date().getFullYear();
  const expectedStart = prefix + '-' + year + '-';
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  let maxSequence = 0;
  const sequenceProperty = 'HDOS_CODE_SEQUENCE_' + String(entity || '').toUpperCase() + '_' + year;
  const properties = PropertiesService.getScriptProperties();
  const persistedSequence = Number(properties.getProperty(sequenceProperty) || 0);
  if (Number.isFinite(persistedSequence) && persistedSequence > 0) {
    maxSequence = Math.floor(persistedSequence);
  }

  if (lastRow >= 2 && lastColumn >= 1) {
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
      .map(function(value) { return String(value || '').trim(); });
    const codeIndex = headers.indexOf('code');
    if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
    const codes = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
    codes.forEach(function(row) {
      const existing = String(row[0] || '').trim();
      if (existing.indexOf(expectedStart) !== 0) return;
      const suffix = existing.slice(expectedStart.length);
      if (!/^\d+$/.test(suffix)) return;
      maxSequence = Math.max(maxSequence, Number(suffix));
    });
  }

  let candidate;
  do {
    maxSequence += 1;
    candidate = expectedStart + String(maxSequence).padStart(3, '0');
  } while (isEntityCodeInUse_(sheet, candidate));

  // Persist the high-water mark so a deleted trailing row cannot cause an
  // issued register number to be recycled by a later submission.
  properties.setProperty(sequenceProperty, String(maxSequence));
  return candidate;
}


// ============================================================
// AUDIT TRAIL
// ============================================================

function logAudit_(
  user,
  action,
  entity,
  recordId,
  details,
  idempotencyKey
) {
  const sheet = getSheet_('audit_logs');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // Deterministic event IDs make audit writes safely replayable after a
    // committed operational write whose audit append or HTTP response failed.
    const id = idempotencyKey
      ? 'AUDIT-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(
          Utilities.DigestAlgorithm.SHA_256,
          String(idempotencyKey),
          Utilities.Charset.UTF_8
        )).replace(/=+$/g, '').slice(0, 32)
      : Utilities.getUuid();
    if (idempotencyKey && findRecordRow_(sheet, id)) return;
    const now = new Date().toISOString();
    // Timestamp + UUID fragment prevents audit-code reuse if rows are
    // removed and remains unique under concurrent writes protected by this lock.
    const code = 'AUD-' + new Date().getFullYear() + '-' +
      Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Makassar', 'yyyyMMdd-HHmmss') +
      '-' + id.replace(/-/g, '').slice(0, 8).toUpperCase();
    const auditPayload = {
      action: action,
      entity: entity,
      recordId: recordId,
      userId: user.id,
      email: user.email,
      roles: user.roles || [],
      timestamp: now,
      details: details || {}
    };
    sheet.appendRow([
      id,
      code,
      JSON.stringify(auditPayload),
      'RECORDED',
      now,
      now
    ]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}


// ============================================================
// UTILITIES
// ============================================================

function getNestedValue_(
  object,
  path,
  fallback
) {
  let current =
    object;

  for (
    let i = 0;
    i < path.length;
    i++
  ) {
    if (
      current ===
        null ||
      current ===
        undefined
    ) {
      return fallback;
    }

    current =
      current[
        path[i]
      ];
  }

  return (
    current ===
        undefined ||
      current ===
        null
  )
    ? fallback
    : current;
}


function parseJSON_(
  text
) {
  try {
    return typeof text ===
      'string'
      ? JSON.parse(
          text
        )
      : (
          text || {}
        );
  } catch (err) {
    return {};
  }
}


function isObject_(
  value
) {
  return (
    value !==
      null &&
    typeof value ===
      'object' &&
    !Array.isArray(
      value
    )
  );
}


function httpError_(
  status,
  message
) {
  const err =
    new Error(
      message
    );

  err.status =
    Number(
      status
    );

  return err;
}


function getErrorStatus_(
  err
) {
  return (
    err &&
    Number(
      err.status
    )
  ) || 500;
}
/**
 * Run manually ONLY after making a Spreadsheet backup.
 * Clears operational/demo rows while preserving headers, users, and audit history.
 * This helper is intentionally not called by setup() or by web requests.
 */
function clearOperationalDataForCleanStart() {
  const confirmation = PropertiesService.getScriptProperties().getProperty('CONFIRM_CLEAN_START');
  if (confirmation !== 'DELETE_HDOS_OPERATIONAL_DATA') {
    throw new Error('Untuk mengonfirmasi penghapusan, set Script Property CONFIRM_CLEAN_START=DELETE_HDOS_OPERATIONAL_DATA setelah membuat backup.');
  }
  const ss = getSpreadsheet_();
  const sheetNames = ['inspections', 'hazards', 'picas', 'incidents', 'repository', 'form-definition', 'contractor', 'maps', 'photos', 'inspection-draft'];
  const result = [];
  sheetNames.forEach(function(name) {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    if (lastRow > 1 && lastColumn > 0) {
      sheet.getRange(2, 1, lastRow - 1, lastColumn).clearContent();
      result.push(name + ': ' + (lastRow - 1) + ' baris dihapus');
    } else {
      result.push(name + ': kosong');
    }
  });
  PropertiesService.getScriptProperties().deleteProperty('CONFIRM_CLEAN_START');
  Logger.log('Pembersihan data operasional selesai. Akun users dan audit_logs dipertahankan. ' + result.join(' | '));
  return result;
}


/**
 * Create a full Google Drive copy of the central HDOS Spreadsheet.
 * Run manually for an immediate backup, or install the daily trigger below.
 */
function createDatabaseBackup() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let logSheet = null;
  const backupId = Utilities.getUuid();
  const createdAt = new Date().toISOString();
  let fileName = '';
  try {
    const spreadsheet = getSpreadsheet_();
    const properties = PropertiesService.getScriptProperties();
    const configuredFolderId = properties.getProperty('HDOS_BACKUP_FOLDER_ID');
    let folder;
    if (configuredFolderId) {
      folder = DriveApp.getFolderById(configuredFolderId);
    } else {
      folder = DriveApp.createFolder('CGG HDOS Database Backups');
      properties.setProperty('HDOS_BACKUP_FOLDER_ID', folder.getId());
    }

    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    fileName = 'CGG_HDOS_DB_BACKUP_' + timestamp;
    logSheet = getSheet_('backup_logs');

    const backupFile = DriveApp.getFileById(spreadsheet.getId()).makeCopy(fileName, folder);
    // Confirm the Drive copy is readable before recording a successful backup.
    const verifiedBackup = DriveApp.getFileById(backupFile.getId());
    if (!verifiedBackup || verifiedBackup.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan backup tidak dapat diverifikasi sebagai Google Spreadsheet.');
    }
    // Verify that the copied spreadsheet opens and retains every required HDOS
    // sheet/header before logging the backup as successful.
    const backupSpreadsheet = SpreadsheetApp.openById(verifiedBackup.getId());
    // This is deliberately a pre-migration snapshot: do not require the live
    // database schema to be ready before allowing a backup. Compare every
    // existing source sheet and every populated cell so legacy/incomplete
    // schemas can still be safely backed up before setup() reconciles headers.
    const snapshotComparison = compareAllSpreadsheetSnapshots_(spreadsheet, backupSpreadsheet);
    if (!snapshotComparison.valid) throw new Error('Salinan backup berbeda dari sumber: ' + snapshotComparison.mismatches.join('; '));

    logSheet.appendRow([backupId, createdAt, verifiedBackup.getId(), verifiedBackup.getName(), 'SUCCESS', 'SCRIPT', 'Database Spreadsheet berhasil dicadangkan dan diverifikasi di Google Drive.']);
    SpreadsheetApp.flush();
    Logger.log('Backup HDOS berhasil dan terverifikasi: ' + verifiedBackup.getId());
    return { success: true, fileId: verifiedBackup.getId(), fileName: verifiedBackup.getName(), createdAt: createdAt };
  } catch (error) {
    if (!logSheet) {
      try { logSheet = getSheet_('backup_logs'); } catch (logSheetError) { /* preserve original backup error */ }
    }
    if (logSheet) {
      try {
        logSheet.appendRow([backupId, createdAt, '', fileName, 'FAILED', 'SCRIPT', String(error && error.message || error)]);
        SpreadsheetApp.flush();
      } catch (loggingError) {
        Logger.log('Gagal mencatat kegagalan backup: ' + String(loggingError && loggingError.message || loggingError));
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Create a non-destructive recovery copy from a verified HDOS backup.
 * This function never changes HDOS_SPREADSHEET_ID or overwrites the live database.
 * Run manually from the Apps Script editor as the authorized database owner.
 *
 * @param {string} backupFileId Google Drive ID returned by createDatabaseBackup().
 * @return {{success:boolean,fileId:string,fileName:string,url:string}}
 */
function createDatabaseRecoveryCopy(backupFileId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let recoveryFile = null;
  try {
    const sourceId = String(backupFileId || '').trim();
    if (!sourceId) throw new Error('ID file backup wajib diisi.');
    const properties = PropertiesService.getScriptProperties();
    const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
    if (!backupFolderId) throw new Error('Folder backup belum dikonfigurasi.');

    const sourceFile = DriveApp.getFileById(sourceId);
    if (sourceFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('File sumber bukan Google Spreadsheet.');
    }
    if (sourceFile.getName().indexOf('CGG_HDOS_DB_BACKUP_') !== 0) {
      throw new Error('File sumber bukan backup HDOS yang dikenali.');
    }
    const parents = sourceFile.getParents();
    let belongsToBackupFolder = false;
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) {
        belongsToBackupFolder = true;
        break;
      }
    }
    if (!belongsToBackupFolder) {
      throw new Error('File sumber tidak berada di folder backup HDOS yang dikonfigurasi.');
    }

    const folder = DriveApp.getFolderById(backupFolderId);
    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    const recoveryName = 'CGG_HDOS_RECOVERY_COPY_' + timestamp;
    recoveryFile = sourceFile.makeCopy(recoveryName, folder);
    if (recoveryFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan pemulihan bukan Google Spreadsheet.');
    }

    const recoveredSpreadsheet = SpreadsheetApp.openById(recoveryFile.getId());
    const recoveryValidation = validateDatabaseSpreadsheet_(recoveredSpreadsheet);
    if (!recoveryValidation.valid) {
      throw new Error('Validasi salinan pemulihan gagal. Sheet hilang: ' + recoveryValidation.missingSheets.join(', ') + '; skema tidak valid: ' + recoveryValidation.invalidSheets.join(', ') + '.');
    }
    const recoveryComparison = compareDatabaseSpreadsheetSnapshots_(SpreadsheetApp.openById(sourceId), recoveredSpreadsheet);
    if (!recoveryComparison.valid) throw new Error('Salinan pemulihan berbeda dari backup sumber: ' + recoveryComparison.mismatches.join('; '));

    const logSheet = getSheet_('backup_logs');
    logSheet.appendRow([Utilities.getUuid(), new Date().toISOString(), recoveryFile.getId(), recoveryName, 'RECOVERY_COPY_VERIFIED', 'SCRIPT', 'Salinan pemulihan diverifikasi; database aktif tidak diubah. Sumber backup: ' + sourceId]);
    SpreadsheetApp.flush();
    return {
      success: true,
      fileId: recoveryFile.getId(),
      fileName: recoveryName,
      url: 'https://docs.google.com/spreadsheets/d/' + recoveryFile.getId() + '/edit',
      liveDatabaseChanged: false
    };
  } catch (error) {
    if (recoveryFile) {
      try { recoveryFile.setTrashed(true); } catch (cleanupError) {
        Logger.log('Salinan pemulihan gagal divalidasi dan tidak dapat dipindahkan ke sampah: ' + recoveryFile.getId());
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Install or replace the daily 02:00 backup trigger.
 * The hour uses the Apps Script project's configured timezone.
 */
function installDailyDatabaseBackupTrigger() {
  const handler = 'createDatabaseBackup';
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === handler) ScriptApp.deleteTrigger(trigger);
  });
  const trigger = ScriptApp.newTrigger(handler).timeBased().everyDays(1).atHour(2).create();
  Logger.log('Backup harian HDOS terpasang pada pukul 02:00 timezone project. Trigger: ' + trigger.getUniqueId());
  return trigger.getUniqueId();
}

/**
 * Jalankan fungsi ini secara manual dari editor Apps Script satu kali
 * untuk memunculkan dialog otorisasi Google Drive bagi pemilik/deployer script.
 */
function authorizeRepositoryDriveAccess() {
  var folderName = 'CGG HDOS Repository';
  var folders = DriveApp.getFoldersByName(folderName);
  var props = PropertiesService.getScriptProperties();
  var configuredId = props.getProperty('HDOS_REPOSITORY_FOLDER_ID');
  if (configuredId) {
    var configuredFolder = DriveApp.getFolderById(configuredId);
    Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + configuredFolder.getId());
    return configuredFolder.getId();
  }
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
  props.setProperty('HDOS_REPOSITORY_FOLDER_ID', folder.getId());
  Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + folder.getId());
  return folder.getId();
}, 'i')).test(evidenceFile.getMimeType())) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
    } catch (evidenceError) {
      return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum mengajukan PICA.');
    }
    requestedPayload.submittedAt = new Date().toISOString();
    requestedPayload.closeRequestedAt = requestedPayload.submittedAt;
    requestedPayload.rejectionReason = '';
  }

  if (nextStatus === 'CLOSED' && oldStatus !== 'CLOSED') {
    if (!isFinalPicaCloser) return error_(403, 'Penutupan akhir PICA hanya dapat dilakukan SPV HSE yang telah diverifikasi.');
    // Admin CGG has an explicit emergency/administrative close override in the UI.
    // Keep the normal PIC -> WAITING_HSE -> two approvals path mandatory for SPV HSE,
    // but do not reject the documented Admin CGG direct-close workflow.
    if (!isAdmin && oldStatus !== 'WAITING_HSE') return error_(409, 'PICA belum diajukan PIC untuk validasi HSE.');
    if (isAdmin) {
      if (!['OPEN', 'PROGRESS', 'WAITING_HSE'].includes(oldStatus)) return error_(409, 'Status PICA tidak dapat ditutup langsung oleh Admin CGG.');
      if (!String(requestedPayload.correctiveAction || existingRecord.correctiveAction || '').trim()) return error_(400, 'Admin wajib mengisi tindakan perbaikan sebelum menutup PICA.');
      if (String(existingRecord.source || '').trim().toUpperCase() === 'HAZARD' && !String(requestedPayload.closureMethod || existingRecord.closureMethod || '').trim()) return error_(400, 'Admin wajib mengisi metode penutupan Hazard.');
      const evidenceFileId = String(requestedPayload.evidencePhotoFileId || existingRecord.evidencePhotoFileId || '').trim();
      const evidenceUrl = String(requestedPayload.evidencePhotoUrl || existingRecord.evidencePhotoUrl || '').trim();
      if (!evidenceFileId || !evidenceUrl) return error_(400, 'Admin wajib melampirkan foto bukti penyelesaian.');
      try {
        const evidenceFile = DriveApp.getFileById(evidenceFileId);
        const companyCode = String(existingRecord.companyCode || user.companyCode || 'CGG').trim().toUpperCase();
        const folderKey = 'HDOS_PHOTO_FOLDER_' + companyCode.replace(/[^A-Z0-9_-]/g, '_');
        const expectedFolderId = PropertiesService.getScriptProperties().getProperty(folderKey);
        let belongsToTenantFolder = false;
        const parents = evidenceFile.getParents();
        while (parents.hasNext()) if (parents.next().getId() === expectedFolderId) belongsToTenantFolder = true;
        if (!expectedFolderId || !belongsToTenantFolder || evidenceFile.getUrl() !== evidenceUrl || !/^image\\/(jpeg|png|webp)$/i.test(evidenceFile.getMimeType())) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
      } catch (evidenceError) {
        return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum menutup PICA.');
      }
    }
    const approvalStages = existingRecord.approvalStages || {};
    if (!isAdmin && (approvalStages.foreman !== true || approvalStages.spvHse !== true)) {
      return error_(409, 'Penutupan PICA memerlukan persetujuan Foreman Safety dan SPV HSE secara berurutan.');
    }
    requestedPayload.hseValidatedBy = String(user.displayName || user.email || '');
    requestedPayload.hseValidatedRole = isAdmin ? 'Admin CGG' : 'SPV HSE';
    requestedPayload.hseValidatedByUserId = String(user.id || '').trim();
    requestedPayload.hseValidatedByEmail = String(user.email || '').trim().toLowerCase();
    requestedPayload.adminOverride = isAdmin;
    requestedPayload.hseValidatedAt = new Date().toISOString();
    requestedPayload.completionDate = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
  }

  if (nextStatus === 'PROGRESS' && oldStatus === 'WAITING_HSE') {
    const approvalStages = existingRecord.approvalStages || {};
    if (approvalStages.foreman === true || approvalStages.spvHse === true) {
      return error_(409, 'PICA tidak dapat dikembalikan setelah proses persetujuan dimulai.');
    }
    if (!isHSEValidator) return error_(403, 'Hanya Foreman Safety atau SPV HSE yang dapat mengembalikan PICA kepada PIC.');
    if (!String(requestedPayload.rejectionReason || '').trim()) return error_(400, 'Alasan pengembalian wajib diisi.');
  }

  if (nextStatus !== oldStatus && ['OPEN', 'PROGRESS', 'WAITING_HSE', 'CLOSED', 'OVERDUE'].indexOf(nextStatus) === -1) {
    return error_(400, 'Status PICA tidak valid.');
  }
  return null;
}

function createSessionResponse_(user) {
  if (!isUserCompanyActive_(user)) return error_(403, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const sessionUser = { id: user.id, email: user.email, displayName: user.displayName, roles: user.roles, status: user.status, companyCode: user.companyCode || '', parentCompanyCode: user.parentCompanyCode || '', position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || '' };
  const sessionRecord = Object.assign({}, sessionUser, {
    issuedAt: Date.now(),
    expiresAt: Date.now() + (CONFIG.SESSION_TTL * 1000)
  });
  PropertiesService.getScriptProperties().setProperty('session:' + token, JSON.stringify(sessionRecord));
  CacheService.getScriptCache().put('session:' + token, JSON.stringify(sessionRecord), CONFIG.SESSION_TTL);
  return success_({ token: token, user: publicUser_(sessionUser) });
}

function passwordHash_(password, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(password), Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes);
}

// Compare fixed-format password hashes without stopping at the first differing character.
// This reduces timing leakage during hash verification; it does not replace a slow password KDF.
function constantTimeStringEquals_(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  const maxLength = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;
  for (let i = 0; i < maxLength; i++) {
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return difference === 0;
}

function migrateLegacyPassword_(user, password) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(user.id)) {
      const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
      sheet.getRange(i + 1, 3).setValue('');
      sheet.getRange(i + 1, 7, 1, 2).setValues([[passwordHash_(password, salt), salt]]);
      user.password = '';
      user.passwordHash = passwordHash_(password, salt);
      user.passwordSalt = salt;
      break;
    }
  }
}

function setGoogleSubject_(userId, subject) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(userId)) { sheet.getRange(i + 1, 9).setValue(subject); return; }
}

function isAdminCGG_(user) {
  // KTT is a technical role, never an administrator role. Only explicit Admin CGG grants administration.
  return Boolean(user && user.roles && user.roles.indexOf('Admin CGG') !== -1);
}

function isCompanyAdmin_(user) {
  return Boolean(user && user.roles && user.roles.indexOf('Company Admin') !== -1);
}

function canPublishForms_(user) {
  return isAdminCGG_(user) || isCompanyAdmin_(user);
}

function canMonitorPicas_(user) {
  if (!user) return false;
  const roles = user.roles || [];
  return isAdminCGG_(user) || isCompanyAdmin_(user) ||
    (user.roleVerified === true && roles.some(function(role) {
      return ['Foreman Safety', 'SPV HSE'].indexOf(role) >= 0;
    }));
}

function isReadOnlyController_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function isCompanyScopedRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) >= 0; });
}

function canManageCompany_(actor, targetCompanyCode) {
  if (isAdminCGG_(actor)) return true;
  if (!isCompanyAdmin_(actor)) return false;
  const ownCode = String(actor.companyCode || '').trim().toUpperCase();
  const targetCode = String(targetCompanyCode || '').trim().toUpperCase();
  if (!ownCode || !targetCode) return false;
  if (ownCode === 'CGG' && targetCode === 'CGG') return true;
  const ownCompany = findCompanyRegistry_(ownCode);
  if (!ownCompany || ownCompany.status !== 'ACTIVE') return false;
  if (ownCode === targetCode) return true;
  const targetCompany = findCompanyRegistry_(targetCode);
  return Boolean(ownCompany.role === 'Contractor' && targetCompany && targetCompany.status === 'ACTIVE' && targetCompany.role === 'Subkon' && targetCompany.parentCompanyCode === ownCode);
}

function listPublicUsers_() {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  return rows.slice(1).filter(row => row[0]).map(row => ({
    id: String(row[0]), email: String(row[1] || ''), displayName: String(row[3] || ''),
    roles: [String(row[4] || 'Subkon')], status: String(row[5] || 'INACTIVE'),
    companyCode: String(row[9] || ''), parentCompanyCode: String(row[10] || ''),
    position: String(row[11] || ''), department: String(row[12] || ''), section: String(row[13] || ''), roleVerified: String(row[14] || '').toUpperCase() === 'TRUE' || row[14] === true, requestedLevel: String(row[15] || '')
  }));
}

function createManagedUser_(payload, actor) {
  const input = isObject_(payload) ? payload : {};
  const displayName = String(input.displayName || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const role = String(input.role || 'Employee');
  const companyCode = String(input.companyCode || actor.companyCode || '').trim().toUpperCase();
  const isCGG = isAdminCGG_(actor);
  const isCGGCompanyAdmin = isCompanyAdmin_(actor) && String(actor.companyCode || '').trim().toUpperCase() === 'CGG' && companyCode === 'CGG';
  const canManageCGGUsers = isCGG || isCGGCompanyAdmin;
  const isInternalCGG = companyCode === 'CGG' && canManageCGGUsers;
  const company = companyCode && !isInternalCGG ? findCompanyRegistry_(companyCode) : null;
  const parentCompanyCode = company && company.role === 'Subkon' ? company.parentCompanyCode : '';
  const companyAdminRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const seniorRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  if (displayName.length < 2) return error_(400, 'Nama karyawan minimal 2 karakter.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error_(400, 'Format email tidak valid.');
  if (password.length < 12) return error_(400, 'Password minimal 12 karakter.');
  if ((canManageCGGUsers && cggRoles.indexOf(role) === -1) || (!canManageCGGUsers && companyAdminRoles.indexOf(role) === -1)) return error_(403, 'Jenis akun tidak diizinkan untuk peran Anda. Admin hanya dapat mendaftarkan akun sesuai cakupan perusahaannya.');
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  if (findUserByEmail_(email)) return error_(409, 'Email sudah terdaftar.');
  if (isInternalCGG) {
    // Internal CGG personnel may use their verified Google/Gmail account.
    // Privileged access still requires server-side role verification.
  } else {
    if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan harus terdaftar aktif pada master perusahaan.');
    if (!isCGG && !canManageCompany_(actor, companyCode)) return error_(403, 'Admin Perusahaan hanya dapat membuat akun dalam cakupan perusahaan sendiri dan subkon yang terdaftar di bawahnya.');
    if ((role === 'Contractor' && company.role !== 'Contractor') || (role === 'Subkon' && company.role !== 'Subkon')) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
  }
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  // New elevated roles must be explicitly verified in the Admin CGG verification panel.
  const roleVerified = false;
  const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const user = { id: Utilities.getUuid(), email: email, password: '', displayName: displayName, roles: [role], status: 'ACTIVE', passwordSalt: salt, passwordHash: passwordHash_(password, salt), googleSub: '', companyCode: isInternalCGG ? 'CGG' : companyCode, parentCompanyCode: parentCompanyCode, position: String(input.position || role).trim(), department: String(input.department || '').trim(), section: String(input.section || '').trim(), roleVerified: roleVerified };
  const userRow = [user.id, user.email, '', user.displayName, role, 'ACTIVE', user.passwordHash, user.passwordSalt, '', user.companyCode, user.parentCompanyCode, user.position, user.department, user.section, roleVerified];
  if (!appendUniqueUser_(email, userRow)) return error_(409, 'Email sudah terdaftar.');
  logAudit_(actor, 'USER_CREATED_' + role.toUpperCase().replace(/ /g, '_'), 'users', user.id, { targetEmail: user.email, role: role, companyCode: user.companyCode, status: 'ACTIVE', roleVerified: roleVerified });
  return success_(publicUser_(user));
}


function revokeUserSessions_(userId) {
  const properties = PropertiesService.getScriptProperties();
  const allProperties = properties.getProperties();
  const cache = CacheService.getScriptCache();
  let revokedCount = 0;
  Object.keys(allProperties).forEach(function(key) {
    if (key.indexOf('session:') !== 0) return;
    let session = null;
    try { session = JSON.parse(allProperties[key]); } catch (err) { session = null; }
    if (session && String(session.id || '') === String(userId)) {
      properties.deleteProperty(key);
      cache.remove(key);
      revokedCount += 1;
    }
  });
  return revokedCount;
}

function isRoleAllowedForCompany_(role, companyCode, companyRole) {
  const code = String(companyCode || '').trim().toUpperCase();
  const assignedRole = String(role || '').trim();
  if (!code || !assignedRole) return false;
  if (assignedRole === 'Admin CGG') return false; // Bootstrap/admin promotion is a separate controlled process.
  if (code === 'CGG') {
    const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
    return cggRoles.indexOf(assignedRole) >= 0;
  }
  if (assignedRole === 'Company Admin') return false;
  if (assignedRole === 'Contractor') return companyRole === 'Contractor';
  if (assignedRole === 'Subkon') return companyRole === 'Subkon';
  const contractorRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  return (companyRole === 'Contractor' || companyRole === 'Subkon') && contractorRoles.indexOf(assignedRole) >= 0;
}

function updateUserAccessCore_(userId, payload, actor, auditOut) {
  const input = isObject_(payload) ? payload : {};
  const allowedRoles = ['Company Admin', 'Contractor', 'Subkon', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const role = input.role === undefined ? null : String(input.role);
  const status = input.status === undefined ? null : String(input.status).toUpperCase();
  const companyCode = input.companyCode === undefined ? null : String(input.companyCode || '').trim().toUpperCase();
  const parentCompanyCode = input.parentCompanyCode === undefined ? null : String(input.parentCompanyCode || '').trim().toUpperCase();
  const hasVerificationUpdate = Object.prototype.hasOwnProperty.call(input, 'roleVerified');
  if (!isAdminCGG_(actor) && hasVerificationUpdate) return error_(403, 'Hanya Admin CGG yang dapat memverifikasi jabatan.');
  if (hasVerificationUpdate && typeof input.roleVerified !== 'boolean') return error_(400, 'roleVerified harus berupa boolean.');
  if (role !== null && allowedRoles.indexOf(role) === -1) return error_(400, 'Jenis akun tidak valid.');
  if (!isAdminCGG_(actor) && (companyCode !== null || parentCompanyCode !== null)) return error_(403, 'Admin Perusahaan tidak dapat mengubah relasi perusahaan akun.');
  const companyAdminAssignableRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  if (!isAdminCGG_(actor) && role !== null && (!isCompanyAdmin_(actor) || companyAdminAssignableRoles.indexOf(role) === -1)) return error_(403, 'Admin Perusahaan hanya dapat menetapkan jabatan operasional dalam cakupan perusahaannya.');
  if (status !== null && ['ACTIVE', 'INACTIVE'].indexOf(status) === -1) return error_(400, 'Status akun tidak valid.');
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) !== String(userId)) continue;
    const previousRole = String(rows[i][4] || 'Employee');
    const previousStatus = String(rows[i][5] || 'ACTIVE');
    const previousCompanyCode = String(rows[i][9] || '').trim().toUpperCase();
    const previousRoleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    const nextRole = role || previousRole;
    const existingCompanyCode = previousCompanyCode;
    if (!isAdminCGG_(actor) && (!canManageCompany_(actor, existingCompanyCode) || String(rows[i][4] || '') === 'Company Admin')) return error_(403, 'Admin Perusahaan tidak dapat mengelola akun di luar cakupannya atau mengubah Admin Perusahaan.');
    const nextCompany = companyCode === null ? String(rows[i][9] || '') : companyCode;
    const nextParent = parentCompanyCode === null ? String(rows[i][10] || '') : parentCompanyCode;
    const nextCompanyRegistry = nextCompany === 'CGG' ? null : findCompanyRegistry_(nextCompany);
    const effectiveCompanyRole = nextCompany === 'CGG' ? 'CGG' : (nextCompanyRegistry && nextCompanyRegistry.role);
    const isExistingAdminAccount = nextRole === 'Admin CGG' && previousRole === 'Admin CGG' && isAdminCGG_(actor);
    if (!isExistingAdminAccount && !isRoleAllowedForCompany_(nextRole, nextCompany, effectiveCompanyRole)) {
      return error_(403, 'Jabatan tidak sesuai dengan kategori perusahaan. KTT/PM dan Admin Perusahaan hanya untuk CGG; PJO dan jabatan operasional mengikuti master Contractor/Subkon.');
    }
    if (role !== null || companyCode !== null || parentCompanyCode !== null) {
      if (nextCompany !== 'CGG') {
        if (!nextCompany) return error_(400, 'Kode perusahaan wajib untuk akun perusahaan.');
        const company = findCompanyRegistry_(nextCompany);
        if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan tidak terdaftar aktif pada master perusahaan.');
        if (['Contractor', 'Subkon'].indexOf(nextRole) >= 0 && company.role !== nextRole) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
        if (company.role === 'Subkon') {
          const parent = findCompanyRegistry_(company.parentCompanyCode);
          if (!parent || parent.status !== 'ACTIVE' || parent.role !== 'Contractor') return error_(400, 'Relasi Contractor induk pada master perusahaan tidak valid.');
        }
      } else if (!isAdminCGG_(actor)) {
        return error_(403, 'Hanya Admin CGG yang dapat menetapkan akun internal CGG.');
      }
    }
    const storedCompanyCode = nextRole === 'Admin CGG' ? '' : nextCompany;
    const nextCompanyRecord = storedCompanyCode && storedCompanyCode !== 'CGG' ? findCompanyRegistry_(storedCompanyCode) : null;
    const storedParentCode = nextRole === 'Admin CGG' ? '' : (nextCompanyRecord ? nextCompanyRecord.parentCompanyCode : '');
    let roleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    if (role !== null && role !== String(rows[i][4] || '')) roleVerified = false;
    if (hasVerificationUpdate) roleVerified = input.roleVerified;
    if (roleVerified && ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'].indexOf(nextRole) === -1) roleVerified = false;
    const position = input.position === undefined ? String(rows[i][11] || '') : String(input.position || '').trim();
    if (input.position !== undefined && !isAdminCGG_(actor) && !isCompanyAdmin_(actor)) return error_(403, 'Hanya Admin CGG atau Admin Perusahaan yang dapat menetapkan jabatan dalam cakupannya.');
    sheet.getRange(i + 1, 5).setValue(nextRole);
    if (status !== null) sheet.getRange(i + 1, 6).setValue(status);
    sheet.getRange(i + 1, 10, 1, 2).setValues([[storedCompanyCode, storedParentCode]]);
    sheet.getRange(i + 1, 12).setValue(position);
    sheet.getRange(i + 1, 15).setValue(roleVerified);
    auditOut.push({
      action: hasVerificationUpdate ? (roleVerified ? 'ROLE_VERIFIED' : 'ROLE_VERIFICATION_REVOKED') : 'USER_ACCESS_UPDATED',
      details: {
        roleFrom: previousRole,
        roleTo: nextRole,
        statusFrom: previousStatus,
        statusTo: status || previousStatus,
        companyCodeFrom: previousCompanyCode,
        companyCodeTo: storedCompanyCode,
        roleVerifiedFrom: previousRoleVerified,
        roleVerifiedTo: roleVerified,
        position: position
      }
    });
    return success_({ id: String(rows[i][0]), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [nextRole], status: status || String(rows[i][5] || 'ACTIVE'), companyCode: storedCompanyCode, parentCompanyCode: storedParentCode, position: position, department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: roleVerified });
  }
  return error_(404, 'Akun tidak ditemukan.');
}

function updateUserAccess_(userId, payload, actor) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  const auditOut = [];
  let result;
  try {
    result = updateUserAccessCore_(userId, payload, actor, auditOut);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  // Invalidate every previously issued token for this account after the
  // authoritative user row has been committed. A later reactivation must not
  // resurrect sessions issued before the access change.
  if (result && result.success) revokeUserSessions_(userId);

  // Audit logging acquires the same script lock, so it must run after the
  // user-row transaction releases its lock.
  if (result && result.success && auditOut.length) {
    const audit = auditOut[0];
    logAudit_(actor, audit.action, 'users', userId, audit.details);
  }
  return result;
}

function isOversightRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function getOversightCompanyCodes_() {
  const allowed = {};
  const sheet = getSheet_('companies');
  const rows = sheet.getDataRange().getValues();
  // Oversight scope follows every active Contractor in the approved master,
  // so onboarding a new contractor never requires a source-code change.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Contractor' && status === 'ACTIVE') allowed[code] = true;
  }
  // Include only active subcontracts whose registered parent is an active oversight root.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const parent = String(rows[i][3] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Subkon' && status === 'ACTIVE' && allowed[parent]) allowed[code] = true;
  }
  return allowed;
}

function isRecordVisibleToUser_(record, user) {
  if (!record) return false;
  if (isAdminCGG_(user)) return true;
  if (!isCompanyScopedRole_(user)) return false;
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  const recordCompany = String(record.companyCode || record.contractorCode || record.ownerCompanyCode || '').trim().toUpperCase();
  const recordSubkon = String(record.subcontractorCode || record.subkonCode || '').trim().toUpperCase();
  const recordParent = String(record.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) return false;
  const isCggOversight = isOversightRole_(user) && user.roleVerified === true && ownCompany === 'CGG';

  // Disabled or orphaned companies must lose access even if their user account remains active.
  if (!isCggOversight && ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') return false;
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor') return false;
    }
  }

  // Verified CGG oversight roles share one scope: all active Contractors and their active registered Subkon.
  if (isCggOversight) {
    const allowed = getOversightCompanyCodes_();
    return Boolean(allowed[recordCompany] || allowed[recordSubkon] || allowed[recordParent]);
  }
  // Unverified supervisory accounts behave like crew and remain within their own tenant.

  if (parentCompany) return recordCompany === ownCompany || recordSubkon === ownCompany;
  const ownRegistry = findCompanyRegistry_(ownCompany);
  if (ownRegistry && ownRegistry.role === 'Contractor') {
    return recordCompany === ownCompany || recordSubkon === ownCompany || recordParent === ownCompany;
  }
  return recordCompany === ownCompany || recordSubkon === ownCompany;
}

function requiresRoleVerification_(user) {
  const roles = user && user.roles || [];
  const elevatedRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  return roles.some(function(role) { return elevatedRoles.indexOf(role) !== -1; });
}

function assertVerifiedRole_(user, actionLabel) {
  if (requiresRoleVerification_(user) && user.roleVerified !== true) {
    throw httpError_(403, 'Jabatan belum diverifikasi. Akun hanya dapat menggunakan akses dasar sampai verifikasi disetujui.');
  }
}

function assertTenantOwnershipUnchanged_(existingRecord, requestedPayload, user) {
  if (isAdminCGG_(user)) return;
  const ownershipFields = ['companyCode', 'contractorCode', 'parentCompanyCode', 'subcontractorCode', 'subkonCode', 'ownerCompanyCode'];
  for (let index = 0; index < ownershipFields.length; index++) {
    const field = ownershipFields[index];
    if (!Object.prototype.hasOwnProperty.call(requestedPayload, field)) continue;
    const currentValue = String(existingRecord && existingRecord[field] || '').trim().toUpperCase();
    const requestedValue = String(requestedPayload[field] || '').trim().toUpperCase();
    if (currentValue !== requestedValue) {
      throw httpError_(403, 'Identitas kepemilikan perusahaan pada record tidak dapat diubah melalui proses edit.');
    }
  }
}

function applyRecordScope_(entity, record, user, creating) {
  const roles = user.roles || [];
  if (isAdminCGG_(user)) {
    // Admin CGG has a global administrative role, but new records still need
    // an explicit tenant owner so Drive uploads, PICA validation, and Sheets
    // indexes resolve consistently. Existing record ownership is preserved
    // on UPDATE because this branch only stamps tenant fields on CREATE.
    const adminRecord = Object.assign({}, record);
    if (creating) {
      adminRecord.companyCode = 'CGG';
      adminRecord.parentCompanyCode = '';
      delete adminRecord.contractorCode;
      delete adminRecord.subcontractorCode;
      delete adminRecord.subkonCode;
    }
    return adminRecord;
  }
  if (isReadOnlyController_(user) && user.roleVerified === true) throw httpError_(403, 'Akun pengawas KTT/SPT/SPV/PJO/SPV HSE/Foreman Safety bersifat baca-saja; gunakan alur persetujuan khusus jika tersedia.');
  // Resolve a privileged company role before considering a secondary Employee role.
  // This mirrors the route-level Employee restriction for multi-role accounts.
  const role = isCompanyAdmin_(user) ? 'Company Admin' : String(roles[0] || 'Employee');
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) throw httpError_(403, 'Akun belum dikaitkan ke perusahaan. Hubungi administrator perusahaan.');
  if (ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') throw httpError_(403, 'Perusahaan akun tidak aktif atau tidak terdaftar pada master perusahaan.');
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor' || String(user.parentCompanyCode || '').trim().toUpperCase() !== String(ownRegistry.parentCompanyCode || '').trim().toUpperCase()) {
        throw httpError_(403, 'Relasi perusahaan induk Subkon tidak aktif atau tidak valid.');
      }
    }
  }
  if (requiresRoleVerification_(user) && user.roleVerified !== true && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Jabatan belum diverifikasi. Akses sementara hanya untuk laporan Inspeksi dan Hazard.');
  if (!isCompanyAdmin_(user) && roles.indexOf('Employee') >= 0 && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Akun umum hanya dapat membuat laporan Inspeksi dan Hazard.');
  if (['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) === -1) throw httpError_(403, 'Akses penulisan data ditolak.');
  const next = Object.assign({}, record);
  if (creating) {
    const targetSubkon = String(next.subcontractorCode || next.subkonCode || '').trim().toUpperCase();
    if (parentCompany) {
      if (targetSubkon && targetSubkon !== ownCompany) throw httpError_(403, 'Subkon hanya dapat membuat data untuk perusahaannya sendiri.');
      next.subcontractorCode = ownCompany;
    } else if (targetSubkon) {
      const subkon = findCompanyRegistry_(targetSubkon);
      if (!subkon || subkon.role !== 'Subkon' || subkon.status !== 'ACTIVE' || subkon.parentCompanyCode !== ownCompany) throw httpError_(403, 'Data hanya dapat ditugaskan ke Subkon aktif yang terdaftar di bawah perusahaan ini.');
    }
    next.companyCode = ownCompany;
    next.contractorCode = parentCompany || ownCompany;
    next.parentCompanyCode = parentCompany;
    return next;
  }
  if (!isRecordVisibleToUser_(next, user)) throw httpError_(403, 'Anda tidak memiliki akses untuk mengubah data ini.');
  return next;
}

function findCompanyUser_(companyCode) {
  const rows = getSheet_('users').getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][9] || '').trim().toUpperCase() === String(companyCode).trim().toUpperCase() && String(rows[i][5] || '') === 'ACTIVE') {
      return { id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Subkon')], status: String(rows[i][5] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || '') };
    }
  }
  return null;
}

// ============================================================
// RESPONSE
// ============================================================

function success_(
  data
) {
  return {
    success:
      true,

    data:
      data,

    message:
      '',

    status:
      200,

    timestamp:
      new Date().toISOString()
  };
}


function error_(
  status,
  message
) {
  return {
    success:
      false,

    data:
      null,

    message:
      message instanceof
      Error
        ? String(
            message.message ||
              message
          )
        : String(
            message ||
              'HDOS request failed'
          ),

    status:
      Number(
        status ||
          500
      ),

    timestamp:
      new Date().toISOString()
  };
}


function respond_(
  body
) {
  return ContentService
    .createTextOutput(
      JSON.stringify(
        body
      )
    )
    .setMimeType(
      ContentService
        .MimeType
        .JSON
    );
}


// ============================================================
// REQUEST BODY
// ============================================================

function parseRequestBody_(
  e
) {
  if (
    !e ||
    !e.postData ||
    !e.postData.contents
  ) {
    return {};
  }

  try {
    const body =
      JSON.parse(
        e.postData.contents
      );

    return isObject_(
      body
    )
      ? body
      : {};
  } catch (err) {
    throw new Error(
      'Payload JSON tidak valid'
    );
  }
}


// ============================================================
// USER FUNCTIONS
// ============================================================

function findUserByEmail_(email) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || '').trim().toLowerCase() !== String(email).trim().toLowerCase()) continue;
    return {
      id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), password: String(rows[i][2] || ''),
      displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Employee')], status: String(rows[i][5] || 'INACTIVE'),
      passwordHash: String(rows[i][6] || ''), passwordSalt: String(rows[i][7] || ''), googleSub: String(rows[i][8] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || ''), position: String(rows[i][11] || ''), department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true, requestedLevel: String(rows[i][15] || '')
    };
  }
  return null;
}

function requireAuth_(token) {
  if (!token) throw httpError_(401, 'Unauthorized: Token required');
  const properties = PropertiesService.getScriptProperties();
  // Script Properties are the authoritative session registry. Do not fall
  // back to CacheService: a revoked persistent token must never be revived by
  // a stale cache entry.
  const raw = properties.getProperty('session:' + token);
  if (!raw) {
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Unauthorized: Session invalid. Silakan masuk kembali.');
  }
  let session;
  try {
    session = JSON.parse(raw);
  } catch (error) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Data sesi tidak valid. Silakan masuk kembali.');
  }
  const now = Date.now();
  if (!Number.isFinite(Number(session.expiresAt)) || Number(session.expiresAt) <= now) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Sesi telah kedaluwarsa. Silakan masuk kembali.');
  }
  const current = findUserByEmail_(session.email);
  // Bind every session to the immutable user ID captured at issuance. An email
  // address may be changed or reused; an old token must never authenticate a
  // different account that later receives the same email address.
  if (!current || !session.id || String(current.id) !== String(session.id) || current.status !== 'ACTIVE') {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Akun tidak aktif, berubah, atau tidak ditemukan. Silakan masuk kembali.');
  }
  if (!isUserCompanyActive_(current)) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  }
  // Always trust current role/status from the users sheet, not stale client session data.
  return { id: current.id, email: current.email, displayName: current.displayName, roles: current.roles, status: current.status, companyCode: current.companyCode || '', parentCompanyCode: current.parentCompanyCode || '', position: current.position || '', department: current.department || '', section: current.section || '', roleVerified: current.roleVerified === true };
}

function publicUser_(
  user
) {
  return {
    id:
      user.id,

    email:
      user.email,

    displayName:
      user.displayName,

    roles:
      user.roles,
    status:
      user.status,
    companyCode: user.companyCode || '',
    parentCompanyCode: user.parentCompanyCode || '',
    position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || ''
  };
}


// ============================================================
// SPREADSHEET FUNCTIONS
// ============================================================

function validateDatabaseSpreadsheet_(spreadsheet) {
  if (!spreadsheet) throw new Error('Spreadsheet database tidak tersedia untuk validasi.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const requiredHeaders = Object.assign({}, ENTITY_SCHEMAS, {
    users: ['id', 'email', 'password', 'displayName', 'role', 'status', 'passwordHash', 'passwordSalt', 'googleSub', 'companyCode', 'parentCompanyCode', 'position', 'department', 'section', 'roleVerified', 'requestedLevel'],
    companies: ['companyCode', 'companyName', 'role', 'parentCompanyCode', 'emailDomains', 'autoProvision', 'status', 'passportStatus', 'picName', 'picContact', 'safetyPassportExpiry']
  });
  const missingSheets = [];
  const invalidSheets = [];
  requiredSheets.forEach(function(name) {
    const sheet = spreadsheet.getSheetByName(name);
    if (!sheet) {
      missingSheets.push(name);
      return;
    }
    const expected = requiredHeaders[name] || [];
    if (expected.length === 0) {
      invalidSheets.push(name);
      return;
    }
    const lastColumn = sheet.getLastColumn();
    const headers = lastColumn > 0
      ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
          return String(value || '').trim();
        })
      : [];
    if (expected.some(function(header) { return headers.indexOf(header) < 0; })) {
      invalidSheets.push(name);
    }
  });
  return {
    valid: missingSheets.length === 0 && invalidSheets.length === 0,
    missingSheets: missingSheets,
    invalidSheets: invalidSheets
  };
}


/**
 * Canonicalize Spreadsheet cell values without losing type information.
 * Date values are compared by epoch; strings, numbers, and booleans remain distinct.
 */
function normalizeDatabaseCellForComparison_(value) {
  if (value instanceof Date) return 'date:' + value.getTime();
  if (value === null || value === undefined) return 'null:';
  return typeof value + ':' + String(value);
}

/**
 * Compare the full copied database snapshot with its source in bounded row chunks.
 * This verifies cell contents as well as sheet dimensions and headers, while avoiding
 * one oversized Spreadsheet read for large operational registers.
 */

/**
 * Verify a full Drive copy of a Spreadsheet without requiring HDOS schema
 * readiness. This is used for the mandatory pre-migration backup so that
 * legacy/missing sheets can be preserved before setup() changes anything.
 */
function compareAllSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const mismatches = [];
  const sourceSheets = sourceSpreadsheet.getSheets();
  const copySheets = copySpreadsheet.getSheets();
  const sourceNames = sourceSheets.map(function(sheet) { return sheet.getName(); }).sort();
  const copyNames = copySheets.map(function(sheet) { return sheet.getName(); }).sort();
  if (JSON.stringify(sourceNames) !== JSON.stringify(copyNames)) {
    return { valid: false, mismatches: ['Daftar nama sheet sumber dan salinan berbeda.'] };
  }
  const chunkSize = 500;
  sourceSheets.forEach(function(sourceSheet) {
    const name = sourceSheet.getName();
    const copySheet = copySpreadsheet.getSheetByName(name);
    const sourceRows = sourceSheet.getLastRow();
    const copyRows = copySheet.getLastRow();
    const sourceColumns = sourceSheet.getLastColumn();
    const copyColumns = copySheet.getLastColumn();
    if (sourceRows !== copyRows || sourceColumns !== copyColumns) {
      mismatches.push(name + ': dimensi sumber ' + sourceRows + 'x' + sourceColumns +
        ', salinan ' + copyRows + 'x' + copyColumns);
      return;
    }
    if (sourceRows === 0 || sourceColumns === 0) return;
    for (let startRow = 1; startRow <= sourceRows; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceRows - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceColumns).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyColumns).getValues();
      let different = false;
      for (let row = 0; row < rowCount && !different; row++) {
        for (let column = 0; column < sourceColumns; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            different = true;
            break;
          }
        }
      }
      if (different) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function compareDatabaseSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const mismatches = [];
  const chunkSize = 500;
  requiredSheets.forEach(function(name) {
    const sourceSheet = sourceSpreadsheet.getSheetByName(name);
    const copySheet = copySpreadsheet.getSheetByName(name);
    if (!sourceSheet || !copySheet) {
      mismatches.push(name + ': sheet tidak ditemukan');
      return;
    }
    const sourceLastRow = sourceSheet.getLastRow();
    const copyLastRow = copySheet.getLastRow();
    const sourceLastColumn = sourceSheet.getLastColumn();
    const copyLastColumn = copySheet.getLastColumn();
    if (sourceLastRow !== copyLastRow || sourceLastColumn !== copyLastColumn) {
      mismatches.push(name + ': dimensi sumber ' + sourceLastRow + 'x' + sourceLastColumn +
        ', salinan ' + copyLastRow + 'x' + copyLastColumn);
      return;
    }
    if (sourceLastRow === 0 || sourceLastColumn === 0) return;
    const sourceHeaders = sourceSheet.getRange(1, 1, 1, sourceLastColumn).getValues()[0];
    const copyHeaders = copySheet.getRange(1, 1, 1, copyLastColumn).getValues()[0];
    if (sourceHeaders.length !== copyHeaders.length || sourceHeaders.some(function(value, index) {
      return normalizeDatabaseCellForComparison_(value) !== normalizeDatabaseCellForComparison_(copyHeaders[index]);
    })) {
      mismatches.push(name + ': header berbeda');
      return;
    }

    for (let startRow = 2; startRow <= sourceLastRow; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceLastRow - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceLastColumn).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyLastColumn).getValues();
      let chunkMismatch = false;
      for (let row = 0; row < rowCount && !chunkMismatch; row++) {
        for (let column = 0; column < sourceLastColumn; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            chunkMismatch = true;
            break;
          }
        }
      }
      if (chunkMismatch) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function isAccessibleDatabaseBackupFile_(fileId, backupFolderId) {
  try {
    if (!fileId || !backupFolderId) return false;
    const file = DriveApp.getFileById(String(fileId));
    if (!file || file.getMimeType() !== MimeType.GOOGLE_SHEETS) return false;
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) return true;
    }
  } catch (error) {
    return false;
  }
  return false;
}

function hasRecentSuccessfulDatabaseBackup_(spreadsheet, maxAgeHours, backupFolderId) {
  const sheet = spreadsheet && spreadsheet.getSheetByName('backup_logs');
  if (!sheet) return false;
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const createdAtIndex = headers.indexOf('createdAt');
  const fileIdIndex = headers.indexOf('fileId');
  const statusIndex = headers.indexOf('status');
  if (createdAtIndex < 0 || fileIdIndex < 0 || statusIndex < 0) return false;

  const startRow = Math.max(2, lastRow - 29);
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, lastColumn).getValues();
  const now = Date.now();
  const cutoff = now - Math.max(1, Number(maxAgeHours) || 30) * 60 * 60 * 1000;
  return rows.some(function(row) {
    const timestamp = Date.parse(String(row[createdAtIndex] || ''));
    const fileId = String(row[fileIdIndex] || '').trim();
    return String(row[statusIndex] || '').trim().toUpperCase() === 'SUCCESS' &&
      Number.isFinite(timestamp) && timestamp >= cutoff && timestamp <= now + 5 * 60 * 1000 &&
      isAccessibleDatabaseBackupFile_(fileId, backupFolderId);
  });
}

function getHealthReadiness_() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  const googleOAuthConfigured = Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim());
  if (!spreadsheetId) return error_(503, 'Backend belum siap: Spreadsheet belum dikonfigurasi.');

  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } catch (error) {
    return error_(503, 'Backend belum siap: Spreadsheet tidak dapat diakses.');
  }

  const validation = validateDatabaseSpreadsheet_(spreadsheet);
  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  let backupFolderAccessible = false;
  if (backupFolderId) {
    try {
      const backupFolder = DriveApp.getFolderById(backupFolderId);
      backupFolderAccessible = Boolean(backupFolder && backupFolder.getId() === backupFolderId);
    } catch (backupFolderError) {
      backupFolderAccessible = false;
    }
  }
  let dailyBackupTriggerInstalled = false;
  try {
    dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (triggerError) {
    dailyBackupTriggerInstalled = false;
  }
  const recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  const backupReady = backupFolderAccessible && dailyBackupTriggerInstalled && recentSuccessfulBackup;
  const ready = validation.valid && googleOAuthConfigured && backupReady;
  return success_({
    status: ready ? 'ready' : 'not_ready',
    checks: {
      spreadsheetAccessible: true,
      schemaReady: validation.valid,
      googleOAuthConfigured: googleOAuthConfigured,
      backupFolderAccessible: backupFolderAccessible,
      dailyBackupTriggerInstalled: dailyBackupTriggerInstalled,
      recentSuccessfulBackup: recentSuccessfulBackup,
      backupReady: backupReady,
      missingSheetCount: validation.missingSheets.length,
      invalidSchemaSheetCount: validation.invalidSheets.length
    }
  });
}


/**
 * Read-only administrator diagnostic. Run manually from the Apps Script editor.
 * Reports missing sheet names and readiness flags without exposing IDs, tokens,
 * email domains, or changing the database.
 */

/**
 * One-time administrator workflow for a legacy/incomplete database.
 * Sequence: verified full snapshot -> non-destructive schema reconciliation
 * -> daily backup trigger -> verified post-migration backup -> readiness report.
 * Never clears operational records and never changes registration policy.
 */
function prepareBackendAfterVerifiedBackup() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  if (!spreadsheetId) throw new Error('Isi Script Property HDOS_SPREADSHEET_ID terlebih dahulu.');
  if (!String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()) {
    throw new Error('Isi Script Property GOOGLE_CLIENT_ID sebelum persiapan backend.');
  }

  // The backup routine creates a dedicated folder if none is configured and
  // verifies the entire copied spreadsheet before returning success.
  const preMigrationBackup = createDatabaseBackup();
  if (!preMigrationBackup || preMigrationBackup.success !== true) {
    throw new Error('Backup sebelum migrasi belum terverifikasi; setup dibatalkan.');
  }

  // setup() reconciles sheet/header schemas by field name and preserves
  // unknown columns. It does not clear operational rows or create demo users.
  setup();
  const triggerId = installDailyDatabaseBackupTrigger();

  // Readiness requires a recent successful backup of the post-migration schema.
  const postMigrationBackup = createDatabaseBackup();
  const diagnostic = diagnoseBackendSetup();
  return {
    success: true,
    preMigrationBackup: preMigrationBackup,
    postMigrationBackup: postMigrationBackup,
    dailyBackupTriggerId: triggerId,
    diagnostic: diagnostic,
    note: diagnostic.ready
      ? 'Backend siap menurut pemeriksaan konfigurasi; lanjutkan UAT akun dan modul.'
      : 'Migrasi schema dan backup selesai, tetapi readiness masih memerlukan konfigurasi administrator yang ditampilkan pada diagnostic.'
  };
}

function diagnoseBackendSetup() {
  const properties = PropertiesService.getScriptProperties();
  const report = {
    checkedAt: new Date().toISOString(),
    spreadsheetConfigured: Boolean(String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim()),
    googleOAuthConfigured: Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()),
    missingSheets: [],
    invalidSchemaSheets: [],
    backupFolderAccessible: false,
    dailyBackupTriggerInstalled: false,
    recentSuccessfulBackup: false
  };

  let spreadsheet = null;
  try {
    spreadsheet = getSpreadsheet_();
    const validation = validateDatabaseSpreadsheet_(spreadsheet);
    report.spreadsheetAccessible = true;
    report.missingSheets = validation.missingSheets;
    report.invalidSchemaSheets = validation.invalidSheets;
  } catch (error) {
    report.spreadsheetAccessible = false;
    report.spreadsheetError = String(error && error.message || error);
  }

  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  if (backupFolderId) {
    try {
      const folder = DriveApp.getFolderById(backupFolderId);
      report.backupFolderAccessible = Boolean(folder && folder.getId() === backupFolderId);
    } catch (error) {
      report.backupFolderAccessible = false;
    }
  }

  try {
    report.dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (error) {
    report.dailyBackupTriggerInstalled = false;
  }

  if (spreadsheet && backupFolderId) {
    report.recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  }

  report.backupReady = report.backupFolderAccessible &&
    report.dailyBackupTriggerInstalled && report.recentSuccessfulBackup;
  report.schemaReady = report.spreadsheetAccessible &&
    report.missingSheets.length === 0 && report.invalidSchemaSheets.length === 0;
  report.ready = report.schemaReady && report.googleOAuthConfigured && report.backupReady;

  Logger.log('HDOS BACKEND DIAGNOSTIC: ' + JSON.stringify(report, null, 2));
  return report;
}

function getSpreadsheet_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error('Script Property HDOS_SPREADSHEET_ID belum dikonfigurasi.');
  return SpreadsheetApp.openById(spreadsheetId);
}


function getSheet_(
  name
) {
  const spreadsheet = getSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet && ENTITY_SCHEMAS[name]) {
    sheet = spreadsheet.insertSheet(name);
    sheet.getRange(1, 1, 1, ENTITY_SCHEMAS[name].length).setValues([ENTITY_SCHEMAS[name]]);
    sheet.setFrozenRows(1);
  }
  if (!sheet) throw new Error('Sheet tidak ditemukan: ' + name);
  return sheet;
}


// ============================================================
// CRUD — READ ALL
// ============================================================

function readRecentAuditLogs_(limit) {
  const sheet = getSheet_('audit_logs');
  const lastRow = sheet.getLastRow();
  const columnCount = sheet.getLastColumn();
  if (lastRow < 2 || columnCount < 1) return [];
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 500));
  const startRow = Math.max(2, lastRow - safeLimit + 1);
  const values = sheet.getRange(startRow, 1, lastRow - startRow + 1, columnCount).getValues();
  return values.filter(function(row) {
    return row[0] !== '' && row[0] !== null && row[0] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  }).reverse();
}


function readAll_(
  entity
) {
  const sheet = getSheet_(entity);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return [];

  // Read the register in one Spreadsheet request. The former row-by-row
  // getRange calls scaled poorly and could time out as operational records grew.
  const values = sheet.getRange(1, 1, lastRow, columnCount).getValues();
  const headers = values[0].map(function(value) {
    return String(value || '').trim();
  });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');

  // Locate records by the header name, not by column A. Some existing HDOS
  // workbooks have a blank leading column, which otherwise hides every row.
  return values.slice(1).filter(function(row) {
    return row[idIndex] !== '' && row[idIndex] !== null && row[idIndex] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  });
}


// ============================================================
// CRUD — READ ONE
// ============================================================

function readOne_(
  entity,
  id
) {
  const sheet =
    getSheet_(
      entity
    );

  const rowNumber =
    findRecordRow_(
      sheet,
      id
    );

  if (!rowNumber) {
    throw httpError_(
      404,
      'Record not found'
    );
  }

  return parseRow_(
    sheet,
    rowNumber
  );
}


// ============================================================
// CRUD — CREATE
// ============================================================

function normalizeCreateValue_(value) {
  if (Array.isArray(value)) return value.map(normalizeCreateValue_);
  if (value && typeof value === 'object') {
    const normalized = {};
    Object.keys(value).sort().forEach(function(key) {
      normalized[key] = normalizeCreateValue_(value[key]);
    });
    return normalized;
  }
  return value;
}

function createPayloadFingerprint_(payload) {
  const canonical = JSON.stringify(normalizeCreateValue_(payload || {}));
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    canonical,
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(digest);
}

function isSameCreatePayload_(existing, payload) {
  // New records retain the original CREATE fingerprint. This remains stable
  // even after later UPDATE operations change the live operational fields.
  if (existing && existing._createFingerprint) {
    return existing._createFingerprint === createPayloadFingerprint_(payload);
  }

  // Backward compatibility for records created before fingerprints existed.
  return Object.keys(payload || {}).every(function(key) {
    return JSON.stringify(normalizeCreateValue_(existing[key])) ===
      JSON.stringify(normalizeCreateValue_(payload[key]));
  });
}

function getExistingRecordForCreate_(sheet, id, user, payload) {
  const rowNumber = findRecordRow_(sheet, id);
  if (!rowNumber) return null;
  const existing = parseRow_(sheet, rowNumber);
  if (!isAdminCGG_(user) && !isRecordVisibleToUser_(existing, user)) {
    throw httpError_(403, 'ID record sudah digunakan di luar cakupan perusahaan Anda.');
  }
  if (payload && !isSameCreatePayload_(existing, payload)) {
    throw httpError_(409, 'ID record sudah pernah digunakan untuk data yang berbeda. Periksa antrean dan buat laporan baru jika memang merupakan kejadian berbeda.');
  }
  return existing;
}

function createRecord_(
  entity,
  payload,
  user
) {
  const sheet =
    getSheet_(
      entity
    );

  const safePayload =
    isObject_(
      payload
    )
      ? payload
      : {};

  const now =
    new Date().toISOString();


  // ----------------------------------------------------------
  // PRESERVE LOCAL ID
  // ----------------------------------------------------------

  const id =
    typeof safePayload.id ===
      'string' &&
    safePayload.id.trim()
      ? safePayload.id.trim()
      : Utilities.getUuid();


  // ----------------------------------------------------------
  // IDEMPOTENCY
  // ----------------------------------------------------------

  const existing = getExistingRecordForCreate_(sheet, id, user, safePayload);
  if (existing) {
    // Complete the CREATE audit if the original request committed its record
    // but failed before the audit append/response completed.
    logAudit_(user, 'CREATE', entity, id, { code: existing.code }, 'CREATE:' + entity + ':' + id);
    return existing;
  }


  // ----------------------------------------------------------
  // TIMESTAMP
  // ----------------------------------------------------------

  const createdAt =
    typeof safePayload.createdAt ===
        'string' &&
      safePayload.createdAt
      ? safePayload.createdAt
      : now;

  const updatedAt =
    typeof safePayload.updatedAt ===
        'string' &&
      safePayload.updatedAt
      ? safePayload.updatedAt
      : now;


  // ----------------------------------------------------------
  // SCHEMA
  // ----------------------------------------------------------

  const headers =
    ENTITY_SCHEMAS[
      entity
    ];

  if (!headers) {
    throw new Error(
      'Schema entity tidak ditemukan: ' +
        entity
    );
  }


  // ----------------------------------------------------------
  // LOCK CONCURRENT CREATE
  // ----------------------------------------------------------

  const lock =
    LockService
      .getScriptLock();

  let item;

  lock.waitLock(
    10000
  );

  try {

    // Recheck after lock to prevent duplicate records and duplicate
    // human-readable codes when two devices create records concurrently.
    const duplicate = getExistingRecordForCreate_(sheet, id, user, safePayload);
    if (duplicate) return duplicate;

    // Allocate a monotonic per-entity/year sequence while holding the
    // Script Lock. The sequence is derived from existing codes, not row
    // positions, so deleting a trailing row cannot recycle an issued code.
    const suppliedCode = typeof safePayload.code === 'string' ? safePayload.code.trim() : '';
    const code = suppliedCode || buildEntityCode_(entity, sheet);
    if (isEntityCodeInUse_(sheet, code)) {
      throw httpError_(409, 'Nomor register ' + code + ' sudah digunakan. Muat ulang data dan coba kembali.');
    }

    // Canonical item is assembled inside the same critical section as
    // the duplicate check and append.
    item = Object.assign({}, safePayload, {
      id: id,
      _createFingerprint: createPayloadFingerprint_(safePayload),
      code: code,
      createdAt: createdAt,
      updatedAt: updatedAt,
      status: safePayload.status || 'OPEN'
    });

    sheet.appendRow(
      buildEntityRow_(
        entity,
        item,
        headers
      )
    );

    SpreadsheetApp.flush();

  } finally {
    lock.releaseLock();
  }


  // ----------------------------------------------------------
  // AUDIT
  // ----------------------------------------------------------

  logAudit_(
    user,
    'CREATE',
    entity,
    id,
    { code: item.code },
    'CREATE:' + entity + ':' + id
  );

  return item;
}


// ============================================================
// CRUD — UPDATE
// ============================================================

function isExpectedPicaStateCurrent_(current, expected) {
  if (!expected) return true;
  const currentStages = current && current.approvalStages || {};
  const expectedStages = expected.approvalStages || {};
  return String(current && current.status || '').toUpperCase() === String(expected.status || '').toUpperCase() &&
    ['foreman', 'spvHse', 'ktt'].every(function(stage) {
      return (currentStages[stage] === true) === (expectedStages[stage] === true);
    });
}

function isExpectedRecordVersionCurrent_(current, expectedUpdatedAt) {
  if (expectedUpdatedAt === null || expectedUpdatedAt === undefined || expectedUpdatedAt === '') return true;
  return String(current && current.updatedAt || '') === String(expectedUpdatedAt);
}

function areUpdateValuesEqual_(left, right) {
  if (left === right) return true;
  if (left === null || right === null || left === undefined || right === undefined) return left === right;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++) {
      if (!areUpdateValuesEqual_(left[index], right[index])) return false;
    }
    return true;
  }
  if (typeof left === 'object' || typeof right === 'object') {
    if (typeof left !== 'object' || typeof right !== 'object') return false;
    // Update payloads may intentionally contain partial nested objects
    // (for example riskMatrix or approvalStages, which the API merges).
    // Treat the payload as applied when every submitted nested key matches
    // the persisted record; unrelated server-side nested keys may remain.
    const expectedKeys = Object.keys(right);
    for (let index = 0; index < expectedKeys.length; index++) {
      const key = expectedKeys[index];
      if (!Object.prototype.hasOwnProperty.call(left, key) ||
          !areUpdateValuesEqual_(left[key], right[key])) return false;
    }
    return true;
  }
  return false;
}

function isUpdatePayloadAlreadyApplied_(current, payload) {
  if (!current || !isObject_(payload)) return false;
  const keys = Object.keys(payload).filter(function(key) {
    // updatedAt is deliberately changed by the server after each successful write.
    return key !== 'updatedAt';
  });
  if (keys.length === 0) return false;
  return keys.every(function(key) {
    return areUpdateValuesEqual_(current[key], payload[key]);
  });
}

function updateRecord_(
  entity,
  id,
  payload,
  user,
  auditDetails,
  expectedPicaState,
  expectedRecordUpdatedAt
) {
  const sheet = getSheet_(entity);
  const headers = ENTITY_SCHEMAS[entity];
  if (!headers) throw new Error('Schema entity tidak ditemukan: ' + entity);
  const safePayload = isObject_(payload) ? payload : {};
  const lock = LockService.getScriptLock();
  let item;
  let replayedUpdate = false;
  let linkedHazardUpdate = null;
  let linkedHazardRollback = null;

  lock.waitLock(10000);
  try {
    const rowNumber = findRecordRow_(sheet, id);
    if (!rowNumber) throw httpError_(404, 'Record not found');
    const old = parseRow_(sheet, rowNumber);

    const recordVersionCurrent = isExpectedRecordVersionCurrent_(old, expectedRecordUpdatedAt);
    replayedUpdate = !recordVersionCurrent && isUpdatePayloadAlreadyApplied_(old, safePayload);

    // A successful update may reach the Spreadsheet while its response is lost.
    // When the same queued payload is replayed against the newer version, accept
    // it as already applied instead of converting a successful write into 409.
    if (replayedUpdate) {
      item = old;
    } else {
      // Reject PICA writes validated against a stale approval state.
      if (entity === 'picas' && !isExpectedPicaStateCurrent_(old, expectedPicaState)) {
        throw httpError_(409, 'PICA telah diperbarui oleh pengguna lain. Muat ulang data sebelum melanjutkan persetujuan.');
      }

      // Reject stale edits for every operational entity, not only PICA approvals.
      if (!recordVersionCurrent) {
        throw httpError_(409, 'Data telah diperbarui oleh pengguna lain. Muat ulang data sebelum menyimpan perubahan.');
      }

      item = Object.assign({}, old, safePayload, {
        id: String(id),
        code: old.code,
        createdAt: old.createdAt,
        updatedAt: new Date().toISOString(),
        // The original CREATE fingerprint is server-owned immutable metadata.
        // Never accept a client-supplied replacement during a later UPDATE.
        _createFingerprint: old._createFingerprint
      });

      if (entity === 'hazards' && safePayload.riskMatrix && isObject_(safePayload.riskMatrix)) {
        item.riskMatrix = Object.assign({}, old.riskMatrix || {}, safePayload.riskMatrix);
      }

      if (entity === 'picas' && safePayload.approvalStages && isObject_(safePayload.approvalStages)) {
        item.approvalStages = Object.assign({}, old.approvalStages || {}, safePayload.approvalStages);
      }

      const oldPicaRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
      try {
        sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
          buildEntityRow_(entity, item, headers)
        ]);
        // A Hazard-origin PICA and its source Hazard form one logical closure.
        // Keep a rollback snapshot so a failed flush cannot leave only one side closed.
        if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
            String(old.status || '').toUpperCase() !== 'CLOSED') {
          linkedHazardRollback = {};
          linkedHazardUpdate = syncHazardClosedFromPica_(item, linkedHazardRollback);
        }
        SpreadsheetApp.flush();
      } catch (writeError) {
        let rollbackError = null;
        try {
          if (linkedHazardRollback && linkedHazardRollback.sheet && linkedHazardRollback.rowNumber &&
              linkedHazardRollback.previousRowValues) {
            linkedHazardRollback.sheet.getRange(
              linkedHazardRollback.rowNumber, 1, 1, linkedHazardRollback.previousRowValues.length
            ).setValues([linkedHazardRollback.previousRowValues]);
          }
          sheet.getRange(rowNumber, 1, 1, headers.length).setValues([oldPicaRowValues]);
          SpreadsheetApp.flush();
        } catch (errorDuringRollback) {
          rollbackError = errorDuringRollback;
        }
        if (rollbackError) {
          throw new Error('Penutupan PICA/Hazard gagal dan rollback tidak tuntas: ' +
            String(rollbackError && rollbackError.message || rollbackError) +
            '. Kesalahan awal: ' + String(writeError && writeError.message || writeError));
        }
        throw writeError;
      }
    }
  } finally {
    lock.releaseLock();
  }

  // Always attempt the same version-scoped audit event, including on replay.
  // If an earlier audit append failed, the retry completes it; if it succeeded,
  // deterministic event identity prevents a duplicate row.
  const updateAuditKey = 'UPDATE:' + entity + ':' + id + ':' + String(item.updatedAt || '');
  logAudit_(user, 'UPDATE', entity, id, auditDetails, updateAuditKey);
  if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
      String(item.source || '').trim().toUpperCase() === 'HAZARD') {
    const hazard = linkedHazardUpdate || findLinkedHazardForPica_(item);
    if (hazard) {
      logAudit_(user, 'AUTO_CLOSE_FROM_PICA', 'hazards', hazard.id, {
        hazardCode: hazard.code,
        sourcePicaCode: item.code,
        reason: 'PICA telah ditutup setelah persetujuan Foreman Safety dan SPV HSE.'
      }, 'AUTO_CLOSE_FROM_PICA:' + id + ':' + String(item.updatedAt || ''));
    }
  }
  return item;
}

/**
 * Closes the Hazard register record linked to a successfully closed Hazard-origin PICA.
 * Matching is tenant-scoped and performed while updateRecord_ holds the script lock.
 */
function findLinkedHazardForPica_(pica) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) return null;
  const sheet = getSheet_('hazards');
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() === sourceRefCode &&
        String(hazard.companyCode || '').trim().toUpperCase() === companyCode) return hazard;
  }
  return null;
}

function syncHazardClosedFromPica_(pica, rollbackContext) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) throw new Error('Referensi Hazard dan perusahaan pada PICA wajib tersedia untuk penutupan.');

  const sheet = getSheet_('hazards');
  const headers = ENTITY_SCHEMAS.hazards;
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() !== sourceRefCode ||
        String(hazard.companyCode || '').trim().toUpperCase() !== companyCode) continue;
    if (String(hazard.status || '').trim().toUpperCase() === 'CLOSED') return null;

    const previousRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
    if (rollbackContext) {
      rollbackContext.sheet = sheet;
      rollbackContext.rowNumber = rowNumber;
      rollbackContext.previousRowValues = previousRowValues;
    }
    const updated = Object.assign({}, hazard, {
      status: 'CLOSED',
      updatedAt: new Date().toISOString()
    });
    sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
      buildEntityRow_('hazards', updated, headers)
    ]);
    return updated;
  }
  throw new Error('Hazard sumber ' + sourceRefCode + ' tidak ditemukan pada perusahaan ' + companyCode + '; PICA tidak dapat ditutup.');
}

// ============================================================
// PARSE SHEET ROW
// ============================================================

function parseRowValues_(sheetName, headers, row) {
  const normalized = {};
  headers.forEach(function(header, index) {
    if (header !== 'payload') normalized[header] = row[index];
  });

  let payload = {};
  const payloadIndex = headers.indexOf('payload');
  if (payloadIndex >= 0) {
    try {
      payload = JSON.parse(String(row[payloadIndex] || '{}'));
    } catch (error) {
      payload = {};
    }
  }

  const result = Object.assign({}, payload, normalized);

  if (sheetName === 'hazards') {
    result.riskMatrix = {
      severity: Number(normalized.severity || (payload.riskMatrix && payload.riskMatrix.severity) || 0),
      likelihood: Number(normalized.likelihood || (payload.riskMatrix && payload.riskMatrix.likelihood) || 0),
      score: Number(normalized.riskScore || (payload.riskMatrix && payload.riskMatrix.score) || 0),
      level: String(normalized.riskLevel || (payload.riskMatrix && payload.riskMatrix.level) || '')
    };
  }

  if (sheetName === 'picas') {
    result.approvalStages = {
      foreman: Boolean(normalized.foremanApproval || (payload.approvalStages && payload.approvalStages.foreman)),
      spvHse: Boolean(normalized.spvHseApproval || (payload.approvalStages && payload.approvalStages.spvHse))
    };
  }

  return result;
}

function parseRow_(
  sheet,
  rowNumber
) {
  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return {};
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const row = sheet.getRange(rowNumber, 1, 1, columnCount).getValues()[0];
  return parseRowValues_(sheet.getName(), headers, row);
}


// ============================================================
// BUILD NORMALIZED SHEET ROW
// ============================================================

function buildEntityRow_(
  entity,
  item,
  headers
) {
  return headers.map(
    function(header) {

      // ------------------------------------------------------
      // CANONICAL JSON
      // ------------------------------------------------------

      if (
        header ===
          'payload'
      ) {
        return JSON.stringify(
          item
        );
      }


      // ------------------------------------------------------
      // HAZARD NESTED RISK MATRIX
      // ------------------------------------------------------

      if (
        entity ===
          'hazards' &&
        header ===
          'severity'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'severity'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'likelihood'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'likelihood'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskScore'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'score'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskLevel'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'level'
          ],
          ''
        );
      }


      // ------------------------------------------------------
      // HAZARD AI SUGGESTIONS
      // ------------------------------------------------------

      if (
        header ===
          'aiSuggestions'
      ) {
        const value =
          item.aiSuggestions;

        return Array.isArray(
          value
        )
          ? value.join(
              ' | '
            )
          : String(
              value || ''
            );
      }


      // ------------------------------------------------------
      // PICA NESTED APPROVAL
      // ------------------------------------------------------

      if (
        entity ===
          'picas' &&
        header ===
          'foremanApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'foreman'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'spvHseApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'spvHse'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'kttApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'ktt'
            ],
            false
          )
        );
      }


      // ------------------------------------------------------
      // NULL / UNDEFINED
      // ------------------------------------------------------

      const value =
        item[header];

      if (
        value ===
          undefined ||
        value ===
          null
      ) {
        return '';
      }


      // ------------------------------------------------------
      // ARRAY
      // ------------------------------------------------------

      if (
        Array.isArray(
          value
        )
      ) {
        return value.join(
          ' | '
        );
      }


      // ------------------------------------------------------
      // OBJECT
      // ------------------------------------------------------

      if (
        typeof value ===
          'object'
      ) {
        return JSON.stringify(
          value
        );
      }


      return value;
    }
  );
}


// ============================================================
// FIND RECORD BY ID
// ============================================================

function findRecordRow_(
  sheet,
  id
) {
  const lastRow =
    sheet.getLastRow();

  if (
    lastRow < 2
  ) {
    return null;
  }

  const lastColumn = sheet.getLastColumn();
  if (lastColumn < 1) return null;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const ids = sheet.getRange(2, idIndex + 1, lastRow - 1, 1).getValues();

  for (
    let i = 0;
    i < ids.length;
    i++
  ) {
    if (
      String(
        ids[i][0]
      ) ===
      String(id)
    ) {
      return i + 2;
    }
  }

  return null;
}


// ============================================================
// ENTITY CODE
// ============================================================

function getEntityCodePrefix_(entity) {
  const prefixMap = {
    inspections: 'INS',
    hazards: 'HAZ',
    picas: 'PICA',
    incidents: 'INC'
  };
  return prefixMap[entity] || String(entity || '').slice(0, 3).toUpperCase();
}

/**
 * Checks a human-readable code against the entity's code column.
 * Header lookup keeps this safe if columns are reordered or legacy columns exist.
 */
function isEntityCodeInUse_(sheet, code) {
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const codeIndex = headers.indexOf('code');
  if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const values = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
  const normalized = String(code || '').trim().toUpperCase();
  return values.some(function(row) {
    return String(row[0] || '').trim().toUpperCase() === normalized;
  });
}

/**
 * Generates the next numeric sequence for the current year.
 * Existing non-numeric legacy codes remain untouched and are not rewritten.
 */
function buildEntityCode_(entity, sheet) {
  const prefix = getEntityCodePrefix_(entity);
  const year = new Date().getFullYear();
  const expectedStart = prefix + '-' + year + '-';
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  let maxSequence = 0;
  const sequenceProperty = 'HDOS_CODE_SEQUENCE_' + String(entity || '').toUpperCase() + '_' + year;
  const properties = PropertiesService.getScriptProperties();
  const persistedSequence = Number(properties.getProperty(sequenceProperty) || 0);
  if (Number.isFinite(persistedSequence) && persistedSequence > 0) {
    maxSequence = Math.floor(persistedSequence);
  }

  if (lastRow >= 2 && lastColumn >= 1) {
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
      .map(function(value) { return String(value || '').trim(); });
    const codeIndex = headers.indexOf('code');
    if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
    const codes = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
    codes.forEach(function(row) {
      const existing = String(row[0] || '').trim();
      if (existing.indexOf(expectedStart) !== 0) return;
      const suffix = existing.slice(expectedStart.length);
      if (!/^\d+$/.test(suffix)) return;
      maxSequence = Math.max(maxSequence, Number(suffix));
    });
  }

  let candidate;
  do {
    maxSequence += 1;
    candidate = expectedStart + String(maxSequence).padStart(3, '0');
  } while (isEntityCodeInUse_(sheet, candidate));

  // Persist the high-water mark so a deleted trailing row cannot cause an
  // issued register number to be recycled by a later submission.
  properties.setProperty(sequenceProperty, String(maxSequence));
  return candidate;
}


// ============================================================
// AUDIT TRAIL
// ============================================================

function logAudit_(
  user,
  action,
  entity,
  recordId,
  details,
  idempotencyKey
) {
  const sheet = getSheet_('audit_logs');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // Deterministic event IDs make audit writes safely replayable after a
    // committed operational write whose audit append or HTTP response failed.
    const id = idempotencyKey
      ? 'AUDIT-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(
          Utilities.DigestAlgorithm.SHA_256,
          String(idempotencyKey),
          Utilities.Charset.UTF_8
        )).replace(/=+$/g, '').slice(0, 32)
      : Utilities.getUuid();
    if (idempotencyKey && findRecordRow_(sheet, id)) return;
    const now = new Date().toISOString();
    // Timestamp + UUID fragment prevents audit-code reuse if rows are
    // removed and remains unique under concurrent writes protected by this lock.
    const code = 'AUD-' + new Date().getFullYear() + '-' +
      Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Makassar', 'yyyyMMdd-HHmmss') +
      '-' + id.replace(/-/g, '').slice(0, 8).toUpperCase();
    const auditPayload = {
      action: action,
      entity: entity,
      recordId: recordId,
      userId: user.id,
      email: user.email,
      roles: user.roles || [],
      timestamp: now,
      details: details || {}
    };
    sheet.appendRow([
      id,
      code,
      JSON.stringify(auditPayload),
      'RECORDED',
      now,
      now
    ]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}


// ============================================================
// UTILITIES
// ============================================================

function getNestedValue_(
  object,
  path,
  fallback
) {
  let current =
    object;

  for (
    let i = 0;
    i < path.length;
    i++
  ) {
    if (
      current ===
        null ||
      current ===
        undefined
    ) {
      return fallback;
    }

    current =
      current[
        path[i]
      ];
  }

  return (
    current ===
        undefined ||
      current ===
        null
  )
    ? fallback
    : current;
}


function parseJSON_(
  text
) {
  try {
    return typeof text ===
      'string'
      ? JSON.parse(
          text
        )
      : (
          text || {}
        );
  } catch (err) {
    return {};
  }
}


function isObject_(
  value
) {
  return (
    value !==
      null &&
    typeof value ===
      'object' &&
    !Array.isArray(
      value
    )
  );
}


function httpError_(
  status,
  message
) {
  const err =
    new Error(
      message
    );

  err.status =
    Number(
      status
    );

  return err;
}


function getErrorStatus_(
  err
) {
  return (
    err &&
    Number(
      err.status
    )
  ) || 500;
}
/**
 * Run manually ONLY after making a Spreadsheet backup.
 * Clears operational/demo rows while preserving headers, users, and audit history.
 * This helper is intentionally not called by setup() or by web requests.
 */
function clearOperationalDataForCleanStart() {
  const confirmation = PropertiesService.getScriptProperties().getProperty('CONFIRM_CLEAN_START');
  if (confirmation !== 'DELETE_HDOS_OPERATIONAL_DATA') {
    throw new Error('Untuk mengonfirmasi penghapusan, set Script Property CONFIRM_CLEAN_START=DELETE_HDOS_OPERATIONAL_DATA setelah membuat backup.');
  }
  const ss = getSpreadsheet_();
  const sheetNames = ['inspections', 'hazards', 'picas', 'incidents', 'repository', 'form-definition', 'contractor', 'maps', 'photos', 'inspection-draft'];
  const result = [];
  sheetNames.forEach(function(name) {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    if (lastRow > 1 && lastColumn > 0) {
      sheet.getRange(2, 1, lastRow - 1, lastColumn).clearContent();
      result.push(name + ': ' + (lastRow - 1) + ' baris dihapus');
    } else {
      result.push(name + ': kosong');
    }
  });
  PropertiesService.getScriptProperties().deleteProperty('CONFIRM_CLEAN_START');
  Logger.log('Pembersihan data operasional selesai. Akun users dan audit_logs dipertahankan. ' + result.join(' | '));
  return result;
}


/**
 * Create a full Google Drive copy of the central HDOS Spreadsheet.
 * Run manually for an immediate backup, or install the daily trigger below.
 */
function createDatabaseBackup() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let logSheet = null;
  const backupId = Utilities.getUuid();
  const createdAt = new Date().toISOString();
  let fileName = '';
  try {
    const spreadsheet = getSpreadsheet_();
    const properties = PropertiesService.getScriptProperties();
    const configuredFolderId = properties.getProperty('HDOS_BACKUP_FOLDER_ID');
    let folder;
    if (configuredFolderId) {
      folder = DriveApp.getFolderById(configuredFolderId);
    } else {
      folder = DriveApp.createFolder('CGG HDOS Database Backups');
      properties.setProperty('HDOS_BACKUP_FOLDER_ID', folder.getId());
    }

    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    fileName = 'CGG_HDOS_DB_BACKUP_' + timestamp;
    logSheet = getSheet_('backup_logs');

    const backupFile = DriveApp.getFileById(spreadsheet.getId()).makeCopy(fileName, folder);
    // Confirm the Drive copy is readable before recording a successful backup.
    const verifiedBackup = DriveApp.getFileById(backupFile.getId());
    if (!verifiedBackup || verifiedBackup.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan backup tidak dapat diverifikasi sebagai Google Spreadsheet.');
    }
    // Verify that the copied spreadsheet opens and retains every required HDOS
    // sheet/header before logging the backup as successful.
    const backupSpreadsheet = SpreadsheetApp.openById(verifiedBackup.getId());
    // This is deliberately a pre-migration snapshot: do not require the live
    // database schema to be ready before allowing a backup. Compare every
    // existing source sheet and every populated cell so legacy/incomplete
    // schemas can still be safely backed up before setup() reconciles headers.
    const snapshotComparison = compareAllSpreadsheetSnapshots_(spreadsheet, backupSpreadsheet);
    if (!snapshotComparison.valid) throw new Error('Salinan backup berbeda dari sumber: ' + snapshotComparison.mismatches.join('; '));

    logSheet.appendRow([backupId, createdAt, verifiedBackup.getId(), verifiedBackup.getName(), 'SUCCESS', 'SCRIPT', 'Database Spreadsheet berhasil dicadangkan dan diverifikasi di Google Drive.']);
    SpreadsheetApp.flush();
    Logger.log('Backup HDOS berhasil dan terverifikasi: ' + verifiedBackup.getId());
    return { success: true, fileId: verifiedBackup.getId(), fileName: verifiedBackup.getName(), createdAt: createdAt };
  } catch (error) {
    if (!logSheet) {
      try { logSheet = getSheet_('backup_logs'); } catch (logSheetError) { /* preserve original backup error */ }
    }
    if (logSheet) {
      try {
        logSheet.appendRow([backupId, createdAt, '', fileName, 'FAILED', 'SCRIPT', String(error && error.message || error)]);
        SpreadsheetApp.flush();
      } catch (loggingError) {
        Logger.log('Gagal mencatat kegagalan backup: ' + String(loggingError && loggingError.message || loggingError));
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Create a non-destructive recovery copy from a verified HDOS backup.
 * This function never changes HDOS_SPREADSHEET_ID or overwrites the live database.
 * Run manually from the Apps Script editor as the authorized database owner.
 *
 * @param {string} backupFileId Google Drive ID returned by createDatabaseBackup().
 * @return {{success:boolean,fileId:string,fileName:string,url:string}}
 */
function createDatabaseRecoveryCopy(backupFileId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let recoveryFile = null;
  try {
    const sourceId = String(backupFileId || '').trim();
    if (!sourceId) throw new Error('ID file backup wajib diisi.');
    const properties = PropertiesService.getScriptProperties();
    const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
    if (!backupFolderId) throw new Error('Folder backup belum dikonfigurasi.');

    const sourceFile = DriveApp.getFileById(sourceId);
    if (sourceFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('File sumber bukan Google Spreadsheet.');
    }
    if (sourceFile.getName().indexOf('CGG_HDOS_DB_BACKUP_') !== 0) {
      throw new Error('File sumber bukan backup HDOS yang dikenali.');
    }
    const parents = sourceFile.getParents();
    let belongsToBackupFolder = false;
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) {
        belongsToBackupFolder = true;
        break;
      }
    }
    if (!belongsToBackupFolder) {
      throw new Error('File sumber tidak berada di folder backup HDOS yang dikonfigurasi.');
    }

    const folder = DriveApp.getFolderById(backupFolderId);
    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    const recoveryName = 'CGG_HDOS_RECOVERY_COPY_' + timestamp;
    recoveryFile = sourceFile.makeCopy(recoveryName, folder);
    if (recoveryFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan pemulihan bukan Google Spreadsheet.');
    }

    const recoveredSpreadsheet = SpreadsheetApp.openById(recoveryFile.getId());
    const recoveryValidation = validateDatabaseSpreadsheet_(recoveredSpreadsheet);
    if (!recoveryValidation.valid) {
      throw new Error('Validasi salinan pemulihan gagal. Sheet hilang: ' + recoveryValidation.missingSheets.join(', ') + '; skema tidak valid: ' + recoveryValidation.invalidSheets.join(', ') + '.');
    }
    const recoveryComparison = compareDatabaseSpreadsheetSnapshots_(SpreadsheetApp.openById(sourceId), recoveredSpreadsheet);
    if (!recoveryComparison.valid) throw new Error('Salinan pemulihan berbeda dari backup sumber: ' + recoveryComparison.mismatches.join('; '));

    const logSheet = getSheet_('backup_logs');
    logSheet.appendRow([Utilities.getUuid(), new Date().toISOString(), recoveryFile.getId(), recoveryName, 'RECOVERY_COPY_VERIFIED', 'SCRIPT', 'Salinan pemulihan diverifikasi; database aktif tidak diubah. Sumber backup: ' + sourceId]);
    SpreadsheetApp.flush();
    return {
      success: true,
      fileId: recoveryFile.getId(),
      fileName: recoveryName,
      url: 'https://docs.google.com/spreadsheets/d/' + recoveryFile.getId() + '/edit',
      liveDatabaseChanged: false
    };
  } catch (error) {
    if (recoveryFile) {
      try { recoveryFile.setTrashed(true); } catch (cleanupError) {
        Logger.log('Salinan pemulihan gagal divalidasi dan tidak dapat dipindahkan ke sampah: ' + recoveryFile.getId());
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Install or replace the daily 02:00 backup trigger.
 * The hour uses the Apps Script project's configured timezone.
 */
function installDailyDatabaseBackupTrigger() {
  const handler = 'createDatabaseBackup';
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === handler) ScriptApp.deleteTrigger(trigger);
  });
  const trigger = ScriptApp.newTrigger(handler).timeBased().everyDays(1).atHour(2).create();
  Logger.log('Backup harian HDOS terpasang pada pukul 02:00 timezone project. Trigger: ' + trigger.getUniqueId());
  return trigger.getUniqueId();
}

/**
 * Jalankan fungsi ini secara manual dari editor Apps Script satu kali
 * untuk memunculkan dialog otorisasi Google Drive bagi pemilik/deployer script.
 */
function authorizeRepositoryDriveAccess() {
  var folderName = 'CGG HDOS Repository';
  var folders = DriveApp.getFoldersByName(folderName);
  var props = PropertiesService.getScriptProperties();
  var configuredId = props.getProperty('HDOS_REPOSITORY_FOLDER_ID');
  if (configuredId) {
    var configuredFolder = DriveApp.getFolderById(configuredId);
    Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + configuredFolder.getId());
    return configuredFolder.getId();
  }
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
  props.setProperty('HDOS_REPOSITORY_FOLDER_ID', folder.getId());
  Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + folder.getId());
  return folder.getId();
}, 'i')).test(evidenceFile.getMimeType()) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
    } catch (evidenceError) {
      return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum mengajukan PICA.');
    }
    requestedPayload.submittedAt = new Date().toISOString();
    requestedPayload.closeRequestedAt = requestedPayload.submittedAt;
    requestedPayload.rejectionReason = '';
  }

  if (nextStatus === 'CLOSED' && oldStatus !== 'CLOSED') {
    if (!isFinalPicaCloser) return error_(403, 'Penutupan akhir PICA hanya dapat dilakukan SPV HSE yang telah diverifikasi.');
    // Admin CGG has an explicit emergency/administrative close override in the UI.
    // Keep the normal PIC -> WAITING_HSE -> two approvals path mandatory for SPV HSE,
    // but do not reject the documented Admin CGG direct-close workflow.
    if (!isAdmin && oldStatus !== 'WAITING_HSE') return error_(409, 'PICA belum diajukan PIC untuk validasi HSE.');
    if (isAdmin) {
      if (!['OPEN', 'PROGRESS', 'WAITING_HSE'].includes(oldStatus)) return error_(409, 'Status PICA tidak dapat ditutup langsung oleh Admin CGG.');
      if (!String(requestedPayload.correctiveAction || existingRecord.correctiveAction || '').trim()) return error_(400, 'Admin wajib mengisi tindakan perbaikan sebelum menutup PICA.');
      if (String(existingRecord.source || '').trim().toUpperCase() === 'HAZARD' && !String(requestedPayload.closureMethod || existingRecord.closureMethod || '').trim()) return error_(400, 'Admin wajib mengisi metode penutupan Hazard.');
      const evidenceFileId = String(requestedPayload.evidencePhotoFileId || existingRecord.evidencePhotoFileId || '').trim();
      const evidenceUrl = String(requestedPayload.evidencePhotoUrl || existingRecord.evidencePhotoUrl || '').trim();
      if (!evidenceFileId || !evidenceUrl) return error_(400, 'Admin wajib melampirkan foto bukti penyelesaian.');
      try {
        const evidenceFile = DriveApp.getFileById(evidenceFileId);
        const companyCode = String(existingRecord.companyCode || user.companyCode || 'CGG').trim().toUpperCase();
        const folderKey = 'HDOS_PHOTO_FOLDER_' + companyCode.replace(/[^A-Z0-9_-]/g, '_');
        const expectedFolderId = PropertiesService.getScriptProperties().getProperty(folderKey);
        let belongsToTenantFolder = false;
        const parents = evidenceFile.getParents();
        while (parents.hasNext()) if (parents.next().getId() === expectedFolderId) belongsToTenantFolder = true;
        if (!expectedFolderId || !belongsToTenantFolder || evidenceFile.getUrl() !== evidenceUrl || (new RegExp('^image/(jpeg|png|webp)$', 'i')).test(evidenceFile.getMimeType())) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
      } catch (evidenceError) {
        return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum menutup PICA.');
      }
    }
    const approvalStages = existingRecord.approvalStages || {};
    if (!isAdmin && (approvalStages.foreman !== true || approvalStages.spvHse !== true)) {
      return error_(409, 'Penutupan PICA memerlukan persetujuan Foreman Safety dan SPV HSE secara berurutan.');
    }
    requestedPayload.hseValidatedBy = String(user.displayName || user.email || '');
    requestedPayload.hseValidatedRole = isAdmin ? 'Admin CGG' : 'SPV HSE';
    requestedPayload.hseValidatedByUserId = String(user.id || '').trim();
    requestedPayload.hseValidatedByEmail = String(user.email || '').trim().toLowerCase();
    requestedPayload.adminOverride = isAdmin;
    requestedPayload.hseValidatedAt = new Date().toISOString();
    requestedPayload.completionDate = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
  }

  if (nextStatus === 'PROGRESS' && oldStatus === 'WAITING_HSE') {
    const approvalStages = existingRecord.approvalStages || {};
    if (approvalStages.foreman === true || approvalStages.spvHse === true) {
      return error_(409, 'PICA tidak dapat dikembalikan setelah proses persetujuan dimulai.');
    }
    if (!isHSEValidator) return error_(403, 'Hanya Foreman Safety atau SPV HSE yang dapat mengembalikan PICA kepada PIC.');
    if (!String(requestedPayload.rejectionReason || '').trim()) return error_(400, 'Alasan pengembalian wajib diisi.');
  }

  if (nextStatus !== oldStatus && ['OPEN', 'PROGRESS', 'WAITING_HSE', 'CLOSED', 'OVERDUE'].indexOf(nextStatus) === -1) {
    return error_(400, 'Status PICA tidak valid.');
  }
  return null;
}

function createSessionResponse_(user) {
  if (!isUserCompanyActive_(user)) return error_(403, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const sessionUser = { id: user.id, email: user.email, displayName: user.displayName, roles: user.roles, status: user.status, companyCode: user.companyCode || '', parentCompanyCode: user.parentCompanyCode || '', position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || '' };
  const sessionRecord = Object.assign({}, sessionUser, {
    issuedAt: Date.now(),
    expiresAt: Date.now() + (CONFIG.SESSION_TTL * 1000)
  });
  PropertiesService.getScriptProperties().setProperty('session:' + token, JSON.stringify(sessionRecord));
  CacheService.getScriptCache().put('session:' + token, JSON.stringify(sessionRecord), CONFIG.SESSION_TTL);
  return success_({ token: token, user: publicUser_(sessionUser) });
}

function passwordHash_(password, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(password), Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes);
}

// Compare fixed-format password hashes without stopping at the first differing character.
// This reduces timing leakage during hash verification; it does not replace a slow password KDF.
function constantTimeStringEquals_(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  const maxLength = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;
  for (let i = 0; i < maxLength; i++) {
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return difference === 0;
}

function migrateLegacyPassword_(user, password) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(user.id)) {
      const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
      sheet.getRange(i + 1, 3).setValue('');
      sheet.getRange(i + 1, 7, 1, 2).setValues([[passwordHash_(password, salt), salt]]);
      user.password = '';
      user.passwordHash = passwordHash_(password, salt);
      user.passwordSalt = salt;
      break;
    }
  }
}

function setGoogleSubject_(userId, subject) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(userId)) { sheet.getRange(i + 1, 9).setValue(subject); return; }
}

function isAdminCGG_(user) {
  // KTT is a technical role, never an administrator role. Only explicit Admin CGG grants administration.
  return Boolean(user && user.roles && user.roles.indexOf('Admin CGG') !== -1);
}

function isCompanyAdmin_(user) {
  return Boolean(user && user.roles && user.roles.indexOf('Company Admin') !== -1);
}

function canPublishForms_(user) {
  return isAdminCGG_(user) || isCompanyAdmin_(user);
}

function canMonitorPicas_(user) {
  if (!user) return false;
  const roles = user.roles || [];
  return isAdminCGG_(user) || isCompanyAdmin_(user) ||
    (user.roleVerified === true && roles.some(function(role) {
      return ['Foreman Safety', 'SPV HSE'].indexOf(role) >= 0;
    }));
}

function isReadOnlyController_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function isCompanyScopedRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) >= 0; });
}

function canManageCompany_(actor, targetCompanyCode) {
  if (isAdminCGG_(actor)) return true;
  if (!isCompanyAdmin_(actor)) return false;
  const ownCode = String(actor.companyCode || '').trim().toUpperCase();
  const targetCode = String(targetCompanyCode || '').trim().toUpperCase();
  if (!ownCode || !targetCode) return false;
  if (ownCode === 'CGG' && targetCode === 'CGG') return true;
  const ownCompany = findCompanyRegistry_(ownCode);
  if (!ownCompany || ownCompany.status !== 'ACTIVE') return false;
  if (ownCode === targetCode) return true;
  const targetCompany = findCompanyRegistry_(targetCode);
  return Boolean(ownCompany.role === 'Contractor' && targetCompany && targetCompany.status === 'ACTIVE' && targetCompany.role === 'Subkon' && targetCompany.parentCompanyCode === ownCode);
}

function listPublicUsers_() {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  return rows.slice(1).filter(row => row[0]).map(row => ({
    id: String(row[0]), email: String(row[1] || ''), displayName: String(row[3] || ''),
    roles: [String(row[4] || 'Subkon')], status: String(row[5] || 'INACTIVE'),
    companyCode: String(row[9] || ''), parentCompanyCode: String(row[10] || ''),
    position: String(row[11] || ''), department: String(row[12] || ''), section: String(row[13] || ''), roleVerified: String(row[14] || '').toUpperCase() === 'TRUE' || row[14] === true, requestedLevel: String(row[15] || '')
  }));
}

function createManagedUser_(payload, actor) {
  const input = isObject_(payload) ? payload : {};
  const displayName = String(input.displayName || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const role = String(input.role || 'Employee');
  const companyCode = String(input.companyCode || actor.companyCode || '').trim().toUpperCase();
  const isCGG = isAdminCGG_(actor);
  const isCGGCompanyAdmin = isCompanyAdmin_(actor) && String(actor.companyCode || '').trim().toUpperCase() === 'CGG' && companyCode === 'CGG';
  const canManageCGGUsers = isCGG || isCGGCompanyAdmin;
  const isInternalCGG = companyCode === 'CGG' && canManageCGGUsers;
  const company = companyCode && !isInternalCGG ? findCompanyRegistry_(companyCode) : null;
  const parentCompanyCode = company && company.role === 'Subkon' ? company.parentCompanyCode : '';
  const companyAdminRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const seniorRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  if (displayName.length < 2) return error_(400, 'Nama karyawan minimal 2 karakter.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error_(400, 'Format email tidak valid.');
  if (password.length < 12) return error_(400, 'Password minimal 12 karakter.');
  if ((canManageCGGUsers && cggRoles.indexOf(role) === -1) || (!canManageCGGUsers && companyAdminRoles.indexOf(role) === -1)) return error_(403, 'Jenis akun tidak diizinkan untuk peran Anda. Admin hanya dapat mendaftarkan akun sesuai cakupan perusahaannya.');
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  if (findUserByEmail_(email)) return error_(409, 'Email sudah terdaftar.');
  if (isInternalCGG) {
    // Internal CGG personnel may use their verified Google/Gmail account.
    // Privileged access still requires server-side role verification.
  } else {
    if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan harus terdaftar aktif pada master perusahaan.');
    if (!isCGG && !canManageCompany_(actor, companyCode)) return error_(403, 'Admin Perusahaan hanya dapat membuat akun dalam cakupan perusahaan sendiri dan subkon yang terdaftar di bawahnya.');
    if ((role === 'Contractor' && company.role !== 'Contractor') || (role === 'Subkon' && company.role !== 'Subkon')) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
  }
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  // New elevated roles must be explicitly verified in the Admin CGG verification panel.
  const roleVerified = false;
  const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const user = { id: Utilities.getUuid(), email: email, password: '', displayName: displayName, roles: [role], status: 'ACTIVE', passwordSalt: salt, passwordHash: passwordHash_(password, salt), googleSub: '', companyCode: isInternalCGG ? 'CGG' : companyCode, parentCompanyCode: parentCompanyCode, position: String(input.position || role).trim(), department: String(input.department || '').trim(), section: String(input.section || '').trim(), roleVerified: roleVerified };
  const userRow = [user.id, user.email, '', user.displayName, role, 'ACTIVE', user.passwordHash, user.passwordSalt, '', user.companyCode, user.parentCompanyCode, user.position, user.department, user.section, roleVerified];
  if (!appendUniqueUser_(email, userRow)) return error_(409, 'Email sudah terdaftar.');
  logAudit_(actor, 'USER_CREATED_' + role.toUpperCase().replace(/ /g, '_'), 'users', user.id, { targetEmail: user.email, role: role, companyCode: user.companyCode, status: 'ACTIVE', roleVerified: roleVerified });
  return success_(publicUser_(user));
}


function revokeUserSessions_(userId) {
  const properties = PropertiesService.getScriptProperties();
  const allProperties = properties.getProperties();
  const cache = CacheService.getScriptCache();
  let revokedCount = 0;
  Object.keys(allProperties).forEach(function(key) {
    if (key.indexOf('session:') !== 0) return;
    let session = null;
    try { session = JSON.parse(allProperties[key]); } catch (err) { session = null; }
    if (session && String(session.id || '') === String(userId)) {
      properties.deleteProperty(key);
      cache.remove(key);
      revokedCount += 1;
    }
  });
  return revokedCount;
}

function isRoleAllowedForCompany_(role, companyCode, companyRole) {
  const code = String(companyCode || '').trim().toUpperCase();
  const assignedRole = String(role || '').trim();
  if (!code || !assignedRole) return false;
  if (assignedRole === 'Admin CGG') return false; // Bootstrap/admin promotion is a separate controlled process.
  if (code === 'CGG') {
    const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
    return cggRoles.indexOf(assignedRole) >= 0;
  }
  if (assignedRole === 'Company Admin') return false;
  if (assignedRole === 'Contractor') return companyRole === 'Contractor';
  if (assignedRole === 'Subkon') return companyRole === 'Subkon';
  const contractorRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  return (companyRole === 'Contractor' || companyRole === 'Subkon') && contractorRoles.indexOf(assignedRole) >= 0;
}

function updateUserAccessCore_(userId, payload, actor, auditOut) {
  const input = isObject_(payload) ? payload : {};
  const allowedRoles = ['Company Admin', 'Contractor', 'Subkon', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const role = input.role === undefined ? null : String(input.role);
  const status = input.status === undefined ? null : String(input.status).toUpperCase();
  const companyCode = input.companyCode === undefined ? null : String(input.companyCode || '').trim().toUpperCase();
  const parentCompanyCode = input.parentCompanyCode === undefined ? null : String(input.parentCompanyCode || '').trim().toUpperCase();
  const hasVerificationUpdate = Object.prototype.hasOwnProperty.call(input, 'roleVerified');
  if (!isAdminCGG_(actor) && hasVerificationUpdate) return error_(403, 'Hanya Admin CGG yang dapat memverifikasi jabatan.');
  if (hasVerificationUpdate && typeof input.roleVerified !== 'boolean') return error_(400, 'roleVerified harus berupa boolean.');
  if (role !== null && allowedRoles.indexOf(role) === -1) return error_(400, 'Jenis akun tidak valid.');
  if (!isAdminCGG_(actor) && (companyCode !== null || parentCompanyCode !== null)) return error_(403, 'Admin Perusahaan tidak dapat mengubah relasi perusahaan akun.');
  const companyAdminAssignableRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  if (!isAdminCGG_(actor) && role !== null && (!isCompanyAdmin_(actor) || companyAdminAssignableRoles.indexOf(role) === -1)) return error_(403, 'Admin Perusahaan hanya dapat menetapkan jabatan operasional dalam cakupan perusahaannya.');
  if (status !== null && ['ACTIVE', 'INACTIVE'].indexOf(status) === -1) return error_(400, 'Status akun tidak valid.');
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) !== String(userId)) continue;
    const previousRole = String(rows[i][4] || 'Employee');
    const previousStatus = String(rows[i][5] || 'ACTIVE');
    const previousCompanyCode = String(rows[i][9] || '').trim().toUpperCase();
    const previousRoleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    const nextRole = role || previousRole;
    const existingCompanyCode = previousCompanyCode;
    if (!isAdminCGG_(actor) && (!canManageCompany_(actor, existingCompanyCode) || String(rows[i][4] || '') === 'Company Admin')) return error_(403, 'Admin Perusahaan tidak dapat mengelola akun di luar cakupannya atau mengubah Admin Perusahaan.');
    const nextCompany = companyCode === null ? String(rows[i][9] || '') : companyCode;
    const nextParent = parentCompanyCode === null ? String(rows[i][10] || '') : parentCompanyCode;
    const nextCompanyRegistry = nextCompany === 'CGG' ? null : findCompanyRegistry_(nextCompany);
    const effectiveCompanyRole = nextCompany === 'CGG' ? 'CGG' : (nextCompanyRegistry && nextCompanyRegistry.role);
    const isExistingAdminAccount = nextRole === 'Admin CGG' && previousRole === 'Admin CGG' && isAdminCGG_(actor);
    if (!isExistingAdminAccount && !isRoleAllowedForCompany_(nextRole, nextCompany, effectiveCompanyRole)) {
      return error_(403, 'Jabatan tidak sesuai dengan kategori perusahaan. KTT/PM dan Admin Perusahaan hanya untuk CGG; PJO dan jabatan operasional mengikuti master Contractor/Subkon.');
    }
    if (role !== null || companyCode !== null || parentCompanyCode !== null) {
      if (nextCompany !== 'CGG') {
        if (!nextCompany) return error_(400, 'Kode perusahaan wajib untuk akun perusahaan.');
        const company = findCompanyRegistry_(nextCompany);
        if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan tidak terdaftar aktif pada master perusahaan.');
        if (['Contractor', 'Subkon'].indexOf(nextRole) >= 0 && company.role !== nextRole) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
        if (company.role === 'Subkon') {
          const parent = findCompanyRegistry_(company.parentCompanyCode);
          if (!parent || parent.status !== 'ACTIVE' || parent.role !== 'Contractor') return error_(400, 'Relasi Contractor induk pada master perusahaan tidak valid.');
        }
      } else if (!isAdminCGG_(actor)) {
        return error_(403, 'Hanya Admin CGG yang dapat menetapkan akun internal CGG.');
      }
    }
    const storedCompanyCode = nextRole === 'Admin CGG' ? '' : nextCompany;
    const nextCompanyRecord = storedCompanyCode && storedCompanyCode !== 'CGG' ? findCompanyRegistry_(storedCompanyCode) : null;
    const storedParentCode = nextRole === 'Admin CGG' ? '' : (nextCompanyRecord ? nextCompanyRecord.parentCompanyCode : '');
    let roleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    if (role !== null && role !== String(rows[i][4] || '')) roleVerified = false;
    if (hasVerificationUpdate) roleVerified = input.roleVerified;
    if (roleVerified && ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'].indexOf(nextRole) === -1) roleVerified = false;
    const position = input.position === undefined ? String(rows[i][11] || '') : String(input.position || '').trim();
    if (input.position !== undefined && !isAdminCGG_(actor) && !isCompanyAdmin_(actor)) return error_(403, 'Hanya Admin CGG atau Admin Perusahaan yang dapat menetapkan jabatan dalam cakupannya.');
    sheet.getRange(i + 1, 5).setValue(nextRole);
    if (status !== null) sheet.getRange(i + 1, 6).setValue(status);
    sheet.getRange(i + 1, 10, 1, 2).setValues([[storedCompanyCode, storedParentCode]]);
    sheet.getRange(i + 1, 12).setValue(position);
    sheet.getRange(i + 1, 15).setValue(roleVerified);
    auditOut.push({
      action: hasVerificationUpdate ? (roleVerified ? 'ROLE_VERIFIED' : 'ROLE_VERIFICATION_REVOKED') : 'USER_ACCESS_UPDATED',
      details: {
        roleFrom: previousRole,
        roleTo: nextRole,
        statusFrom: previousStatus,
        statusTo: status || previousStatus,
        companyCodeFrom: previousCompanyCode,
        companyCodeTo: storedCompanyCode,
        roleVerifiedFrom: previousRoleVerified,
        roleVerifiedTo: roleVerified,
        position: position
      }
    });
    return success_({ id: String(rows[i][0]), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [nextRole], status: status || String(rows[i][5] || 'ACTIVE'), companyCode: storedCompanyCode, parentCompanyCode: storedParentCode, position: position, department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: roleVerified });
  }
  return error_(404, 'Akun tidak ditemukan.');
}

function updateUserAccess_(userId, payload, actor) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  const auditOut = [];
  let result;
  try {
    result = updateUserAccessCore_(userId, payload, actor, auditOut);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  // Invalidate every previously issued token for this account after the
  // authoritative user row has been committed. A later reactivation must not
  // resurrect sessions issued before the access change.
  if (result && result.success) revokeUserSessions_(userId);

  // Audit logging acquires the same script lock, so it must run after the
  // user-row transaction releases its lock.
  if (result && result.success && auditOut.length) {
    const audit = auditOut[0];
    logAudit_(actor, audit.action, 'users', userId, audit.details);
  }
  return result;
}

function isOversightRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function getOversightCompanyCodes_() {
  const allowed = {};
  const sheet = getSheet_('companies');
  const rows = sheet.getDataRange().getValues();
  // Oversight scope follows every active Contractor in the approved master,
  // so onboarding a new contractor never requires a source-code change.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Contractor' && status === 'ACTIVE') allowed[code] = true;
  }
  // Include only active subcontracts whose registered parent is an active oversight root.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const parent = String(rows[i][3] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Subkon' && status === 'ACTIVE' && allowed[parent]) allowed[code] = true;
  }
  return allowed;
}

function isRecordVisibleToUser_(record, user) {
  if (!record) return false;
  if (isAdminCGG_(user)) return true;
  if (!isCompanyScopedRole_(user)) return false;
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  const recordCompany = String(record.companyCode || record.contractorCode || record.ownerCompanyCode || '').trim().toUpperCase();
  const recordSubkon = String(record.subcontractorCode || record.subkonCode || '').trim().toUpperCase();
  const recordParent = String(record.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) return false;
  const isCggOversight = isOversightRole_(user) && user.roleVerified === true && ownCompany === 'CGG';

  // Disabled or orphaned companies must lose access even if their user account remains active.
  if (!isCggOversight && ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') return false;
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor') return false;
    }
  }

  // Verified CGG oversight roles share one scope: all active Contractors and their active registered Subkon.
  if (isCggOversight) {
    const allowed = getOversightCompanyCodes_();
    return Boolean(allowed[recordCompany] || allowed[recordSubkon] || allowed[recordParent]);
  }
  // Unverified supervisory accounts behave like crew and remain within their own tenant.

  if (parentCompany) return recordCompany === ownCompany || recordSubkon === ownCompany;
  const ownRegistry = findCompanyRegistry_(ownCompany);
  if (ownRegistry && ownRegistry.role === 'Contractor') {
    return recordCompany === ownCompany || recordSubkon === ownCompany || recordParent === ownCompany;
  }
  return recordCompany === ownCompany || recordSubkon === ownCompany;
}

function requiresRoleVerification_(user) {
  const roles = user && user.roles || [];
  const elevatedRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  return roles.some(function(role) { return elevatedRoles.indexOf(role) !== -1; });
}

function assertVerifiedRole_(user, actionLabel) {
  if (requiresRoleVerification_(user) && user.roleVerified !== true) {
    throw httpError_(403, 'Jabatan belum diverifikasi. Akun hanya dapat menggunakan akses dasar sampai verifikasi disetujui.');
  }
}

function assertTenantOwnershipUnchanged_(existingRecord, requestedPayload, user) {
  if (isAdminCGG_(user)) return;
  const ownershipFields = ['companyCode', 'contractorCode', 'parentCompanyCode', 'subcontractorCode', 'subkonCode', 'ownerCompanyCode'];
  for (let index = 0; index < ownershipFields.length; index++) {
    const field = ownershipFields[index];
    if (!Object.prototype.hasOwnProperty.call(requestedPayload, field)) continue;
    const currentValue = String(existingRecord && existingRecord[field] || '').trim().toUpperCase();
    const requestedValue = String(requestedPayload[field] || '').trim().toUpperCase();
    if (currentValue !== requestedValue) {
      throw httpError_(403, 'Identitas kepemilikan perusahaan pada record tidak dapat diubah melalui proses edit.');
    }
  }
}

function applyRecordScope_(entity, record, user, creating) {
  const roles = user.roles || [];
  if (isAdminCGG_(user)) {
    // Admin CGG has a global administrative role, but new records still need
    // an explicit tenant owner so Drive uploads, PICA validation, and Sheets
    // indexes resolve consistently. Existing record ownership is preserved
    // on UPDATE because this branch only stamps tenant fields on CREATE.
    const adminRecord = Object.assign({}, record);
    if (creating) {
      adminRecord.companyCode = 'CGG';
      adminRecord.parentCompanyCode = '';
      delete adminRecord.contractorCode;
      delete adminRecord.subcontractorCode;
      delete adminRecord.subkonCode;
    }
    return adminRecord;
  }
  if (isReadOnlyController_(user) && user.roleVerified === true) throw httpError_(403, 'Akun pengawas KTT/SPT/SPV/PJO/SPV HSE/Foreman Safety bersifat baca-saja; gunakan alur persetujuan khusus jika tersedia.');
  // Resolve a privileged company role before considering a secondary Employee role.
  // This mirrors the route-level Employee restriction for multi-role accounts.
  const role = isCompanyAdmin_(user) ? 'Company Admin' : String(roles[0] || 'Employee');
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) throw httpError_(403, 'Akun belum dikaitkan ke perusahaan. Hubungi administrator perusahaan.');
  if (ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') throw httpError_(403, 'Perusahaan akun tidak aktif atau tidak terdaftar pada master perusahaan.');
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor' || String(user.parentCompanyCode || '').trim().toUpperCase() !== String(ownRegistry.parentCompanyCode || '').trim().toUpperCase()) {
        throw httpError_(403, 'Relasi perusahaan induk Subkon tidak aktif atau tidak valid.');
      }
    }
  }
  if (requiresRoleVerification_(user) && user.roleVerified !== true && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Jabatan belum diverifikasi. Akses sementara hanya untuk laporan Inspeksi dan Hazard.');
  if (!isCompanyAdmin_(user) && roles.indexOf('Employee') >= 0 && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Akun umum hanya dapat membuat laporan Inspeksi dan Hazard.');
  if (['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) === -1) throw httpError_(403, 'Akses penulisan data ditolak.');
  const next = Object.assign({}, record);
  if (creating) {
    const targetSubkon = String(next.subcontractorCode || next.subkonCode || '').trim().toUpperCase();
    if (parentCompany) {
      if (targetSubkon && targetSubkon !== ownCompany) throw httpError_(403, 'Subkon hanya dapat membuat data untuk perusahaannya sendiri.');
      next.subcontractorCode = ownCompany;
    } else if (targetSubkon) {
      const subkon = findCompanyRegistry_(targetSubkon);
      if (!subkon || subkon.role !== 'Subkon' || subkon.status !== 'ACTIVE' || subkon.parentCompanyCode !== ownCompany) throw httpError_(403, 'Data hanya dapat ditugaskan ke Subkon aktif yang terdaftar di bawah perusahaan ini.');
    }
    next.companyCode = ownCompany;
    next.contractorCode = parentCompany || ownCompany;
    next.parentCompanyCode = parentCompany;
    return next;
  }
  if (!isRecordVisibleToUser_(next, user)) throw httpError_(403, 'Anda tidak memiliki akses untuk mengubah data ini.');
  return next;
}

function findCompanyUser_(companyCode) {
  const rows = getSheet_('users').getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][9] || '').trim().toUpperCase() === String(companyCode).trim().toUpperCase() && String(rows[i][5] || '') === 'ACTIVE') {
      return { id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Subkon')], status: String(rows[i][5] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || '') };
    }
  }
  return null;
}

// ============================================================
// RESPONSE
// ============================================================

function success_(
  data
) {
  return {
    success:
      true,

    data:
      data,

    message:
      '',

    status:
      200,

    timestamp:
      new Date().toISOString()
  };
}


function error_(
  status,
  message
) {
  return {
    success:
      false,

    data:
      null,

    message:
      message instanceof
      Error
        ? String(
            message.message ||
              message
          )
        : String(
            message ||
              'HDOS request failed'
          ),

    status:
      Number(
        status ||
          500
      ),

    timestamp:
      new Date().toISOString()
  };
}


function respond_(
  body
) {
  return ContentService
    .createTextOutput(
      JSON.stringify(
        body
      )
    )
    .setMimeType(
      ContentService
        .MimeType
        .JSON
    );
}


// ============================================================
// REQUEST BODY
// ============================================================

function parseRequestBody_(
  e
) {
  if (
    !e ||
    !e.postData ||
    !e.postData.contents
  ) {
    return {};
  }

  try {
    const body =
      JSON.parse(
        e.postData.contents
      );

    return isObject_(
      body
    )
      ? body
      : {};
  } catch (err) {
    throw new Error(
      'Payload JSON tidak valid'
    );
  }
}


// ============================================================
// USER FUNCTIONS
// ============================================================

function findUserByEmail_(email) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || '').trim().toLowerCase() !== String(email).trim().toLowerCase()) continue;
    return {
      id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), password: String(rows[i][2] || ''),
      displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Employee')], status: String(rows[i][5] || 'INACTIVE'),
      passwordHash: String(rows[i][6] || ''), passwordSalt: String(rows[i][7] || ''), googleSub: String(rows[i][8] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || ''), position: String(rows[i][11] || ''), department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true, requestedLevel: String(rows[i][15] || '')
    };
  }
  return null;
}

function requireAuth_(token) {
  if (!token) throw httpError_(401, 'Unauthorized: Token required');
  const properties = PropertiesService.getScriptProperties();
  // Script Properties are the authoritative session registry. Do not fall
  // back to CacheService: a revoked persistent token must never be revived by
  // a stale cache entry.
  const raw = properties.getProperty('session:' + token);
  if (!raw) {
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Unauthorized: Session invalid. Silakan masuk kembali.');
  }
  let session;
  try {
    session = JSON.parse(raw);
  } catch (error) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Data sesi tidak valid. Silakan masuk kembali.');
  }
  const now = Date.now();
  if (!Number.isFinite(Number(session.expiresAt)) || Number(session.expiresAt) <= now) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Sesi telah kedaluwarsa. Silakan masuk kembali.');
  }
  const current = findUserByEmail_(session.email);
  // Bind every session to the immutable user ID captured at issuance. An email
  // address may be changed or reused; an old token must never authenticate a
  // different account that later receives the same email address.
  if (!current || !session.id || String(current.id) !== String(session.id) || current.status !== 'ACTIVE') {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Akun tidak aktif, berubah, atau tidak ditemukan. Silakan masuk kembali.');
  }
  if (!isUserCompanyActive_(current)) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  }
  // Always trust current role/status from the users sheet, not stale client session data.
  return { id: current.id, email: current.email, displayName: current.displayName, roles: current.roles, status: current.status, companyCode: current.companyCode || '', parentCompanyCode: current.parentCompanyCode || '', position: current.position || '', department: current.department || '', section: current.section || '', roleVerified: current.roleVerified === true };
}

function publicUser_(
  user
) {
  return {
    id:
      user.id,

    email:
      user.email,

    displayName:
      user.displayName,

    roles:
      user.roles,
    status:
      user.status,
    companyCode: user.companyCode || '',
    parentCompanyCode: user.parentCompanyCode || '',
    position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || ''
  };
}


// ============================================================
// SPREADSHEET FUNCTIONS
// ============================================================

function validateDatabaseSpreadsheet_(spreadsheet) {
  if (!spreadsheet) throw new Error('Spreadsheet database tidak tersedia untuk validasi.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const requiredHeaders = Object.assign({}, ENTITY_SCHEMAS, {
    users: ['id', 'email', 'password', 'displayName', 'role', 'status', 'passwordHash', 'passwordSalt', 'googleSub', 'companyCode', 'parentCompanyCode', 'position', 'department', 'section', 'roleVerified', 'requestedLevel'],
    companies: ['companyCode', 'companyName', 'role', 'parentCompanyCode', 'emailDomains', 'autoProvision', 'status', 'passportStatus', 'picName', 'picContact', 'safetyPassportExpiry']
  });
  const missingSheets = [];
  const invalidSheets = [];
  requiredSheets.forEach(function(name) {
    const sheet = spreadsheet.getSheetByName(name);
    if (!sheet) {
      missingSheets.push(name);
      return;
    }
    const expected = requiredHeaders[name] || [];
    if (expected.length === 0) {
      invalidSheets.push(name);
      return;
    }
    const lastColumn = sheet.getLastColumn();
    const headers = lastColumn > 0
      ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
          return String(value || '').trim();
        })
      : [];
    if (expected.some(function(header) { return headers.indexOf(header) < 0; })) {
      invalidSheets.push(name);
    }
  });
  return {
    valid: missingSheets.length === 0 && invalidSheets.length === 0,
    missingSheets: missingSheets,
    invalidSheets: invalidSheets
  };
}


/**
 * Canonicalize Spreadsheet cell values without losing type information.
 * Date values are compared by epoch; strings, numbers, and booleans remain distinct.
 */
function normalizeDatabaseCellForComparison_(value) {
  if (value instanceof Date) return 'date:' + value.getTime();
  if (value === null || value === undefined) return 'null:';
  return typeof value + ':' + String(value);
}

/**
 * Compare the full copied database snapshot with its source in bounded row chunks.
 * This verifies cell contents as well as sheet dimensions and headers, while avoiding
 * one oversized Spreadsheet read for large operational registers.
 */

/**
 * Verify a full Drive copy of a Spreadsheet without requiring HDOS schema
 * readiness. This is used for the mandatory pre-migration backup so that
 * legacy/missing sheets can be preserved before setup() changes anything.
 */
function compareAllSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const mismatches = [];
  const sourceSheets = sourceSpreadsheet.getSheets();
  const copySheets = copySpreadsheet.getSheets();
  const sourceNames = sourceSheets.map(function(sheet) { return sheet.getName(); }).sort();
  const copyNames = copySheets.map(function(sheet) { return sheet.getName(); }).sort();
  if (JSON.stringify(sourceNames) !== JSON.stringify(copyNames)) {
    return { valid: false, mismatches: ['Daftar nama sheet sumber dan salinan berbeda.'] };
  }
  const chunkSize = 500;
  sourceSheets.forEach(function(sourceSheet) {
    const name = sourceSheet.getName();
    const copySheet = copySpreadsheet.getSheetByName(name);
    const sourceRows = sourceSheet.getLastRow();
    const copyRows = copySheet.getLastRow();
    const sourceColumns = sourceSheet.getLastColumn();
    const copyColumns = copySheet.getLastColumn();
    if (sourceRows !== copyRows || sourceColumns !== copyColumns) {
      mismatches.push(name + ': dimensi sumber ' + sourceRows + 'x' + sourceColumns +
        ', salinan ' + copyRows + 'x' + copyColumns);
      return;
    }
    if (sourceRows === 0 || sourceColumns === 0) return;
    for (let startRow = 1; startRow <= sourceRows; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceRows - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceColumns).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyColumns).getValues();
      let different = false;
      for (let row = 0; row < rowCount && !different; row++) {
        for (let column = 0; column < sourceColumns; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            different = true;
            break;
          }
        }
      }
      if (different) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function compareDatabaseSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const mismatches = [];
  const chunkSize = 500;
  requiredSheets.forEach(function(name) {
    const sourceSheet = sourceSpreadsheet.getSheetByName(name);
    const copySheet = copySpreadsheet.getSheetByName(name);
    if (!sourceSheet || !copySheet) {
      mismatches.push(name + ': sheet tidak ditemukan');
      return;
    }
    const sourceLastRow = sourceSheet.getLastRow();
    const copyLastRow = copySheet.getLastRow();
    const sourceLastColumn = sourceSheet.getLastColumn();
    const copyLastColumn = copySheet.getLastColumn();
    if (sourceLastRow !== copyLastRow || sourceLastColumn !== copyLastColumn) {
      mismatches.push(name + ': dimensi sumber ' + sourceLastRow + 'x' + sourceLastColumn +
        ', salinan ' + copyLastRow + 'x' + copyLastColumn);
      return;
    }
    if (sourceLastRow === 0 || sourceLastColumn === 0) return;
    const sourceHeaders = sourceSheet.getRange(1, 1, 1, sourceLastColumn).getValues()[0];
    const copyHeaders = copySheet.getRange(1, 1, 1, copyLastColumn).getValues()[0];
    if (sourceHeaders.length !== copyHeaders.length || sourceHeaders.some(function(value, index) {
      return normalizeDatabaseCellForComparison_(value) !== normalizeDatabaseCellForComparison_(copyHeaders[index]);
    })) {
      mismatches.push(name + ': header berbeda');
      return;
    }

    for (let startRow = 2; startRow <= sourceLastRow; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceLastRow - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceLastColumn).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyLastColumn).getValues();
      let chunkMismatch = false;
      for (let row = 0; row < rowCount && !chunkMismatch; row++) {
        for (let column = 0; column < sourceLastColumn; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            chunkMismatch = true;
            break;
          }
        }
      }
      if (chunkMismatch) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function isAccessibleDatabaseBackupFile_(fileId, backupFolderId) {
  try {
    if (!fileId || !backupFolderId) return false;
    const file = DriveApp.getFileById(String(fileId));
    if (!file || file.getMimeType() !== MimeType.GOOGLE_SHEETS) return false;
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) return true;
    }
  } catch (error) {
    return false;
  }
  return false;
}

function hasRecentSuccessfulDatabaseBackup_(spreadsheet, maxAgeHours, backupFolderId) {
  const sheet = spreadsheet && spreadsheet.getSheetByName('backup_logs');
  if (!sheet) return false;
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const createdAtIndex = headers.indexOf('createdAt');
  const fileIdIndex = headers.indexOf('fileId');
  const statusIndex = headers.indexOf('status');
  if (createdAtIndex < 0 || fileIdIndex < 0 || statusIndex < 0) return false;

  const startRow = Math.max(2, lastRow - 29);
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, lastColumn).getValues();
  const now = Date.now();
  const cutoff = now - Math.max(1, Number(maxAgeHours) || 30) * 60 * 60 * 1000;
  return rows.some(function(row) {
    const timestamp = Date.parse(String(row[createdAtIndex] || ''));
    const fileId = String(row[fileIdIndex] || '').trim();
    return String(row[statusIndex] || '').trim().toUpperCase() === 'SUCCESS' &&
      Number.isFinite(timestamp) && timestamp >= cutoff && timestamp <= now + 5 * 60 * 1000 &&
      isAccessibleDatabaseBackupFile_(fileId, backupFolderId);
  });
}

function getHealthReadiness_() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  const googleOAuthConfigured = Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim());
  if (!spreadsheetId) return error_(503, 'Backend belum siap: Spreadsheet belum dikonfigurasi.');

  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } catch (error) {
    return error_(503, 'Backend belum siap: Spreadsheet tidak dapat diakses.');
  }

  const validation = validateDatabaseSpreadsheet_(spreadsheet);
  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  let backupFolderAccessible = false;
  if (backupFolderId) {
    try {
      const backupFolder = DriveApp.getFolderById(backupFolderId);
      backupFolderAccessible = Boolean(backupFolder && backupFolder.getId() === backupFolderId);
    } catch (backupFolderError) {
      backupFolderAccessible = false;
    }
  }
  let dailyBackupTriggerInstalled = false;
  try {
    dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (triggerError) {
    dailyBackupTriggerInstalled = false;
  }
  const recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  const backupReady = backupFolderAccessible && dailyBackupTriggerInstalled && recentSuccessfulBackup;
  const ready = validation.valid && googleOAuthConfigured && backupReady;
  return success_({
    status: ready ? 'ready' : 'not_ready',
    checks: {
      spreadsheetAccessible: true,
      schemaReady: validation.valid,
      googleOAuthConfigured: googleOAuthConfigured,
      backupFolderAccessible: backupFolderAccessible,
      dailyBackupTriggerInstalled: dailyBackupTriggerInstalled,
      recentSuccessfulBackup: recentSuccessfulBackup,
      backupReady: backupReady,
      missingSheetCount: validation.missingSheets.length,
      invalidSchemaSheetCount: validation.invalidSheets.length
    }
  });
}


/**
 * Read-only administrator diagnostic. Run manually from the Apps Script editor.
 * Reports missing sheet names and readiness flags without exposing IDs, tokens,
 * email domains, or changing the database.
 */

/**
 * One-time administrator workflow for a legacy/incomplete database.
 * Sequence: verified full snapshot -> non-destructive schema reconciliation
 * -> daily backup trigger -> verified post-migration backup -> readiness report.
 * Never clears operational records and never changes registration policy.
 */
function prepareBackendAfterVerifiedBackup() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  if (!spreadsheetId) throw new Error('Isi Script Property HDOS_SPREADSHEET_ID terlebih dahulu.');
  if (!String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()) {
    throw new Error('Isi Script Property GOOGLE_CLIENT_ID sebelum persiapan backend.');
  }

  // The backup routine creates a dedicated folder if none is configured and
  // verifies the entire copied spreadsheet before returning success.
  const preMigrationBackup = createDatabaseBackup();
  if (!preMigrationBackup || preMigrationBackup.success !== true) {
    throw new Error('Backup sebelum migrasi belum terverifikasi; setup dibatalkan.');
  }

  // setup() reconciles sheet/header schemas by field name and preserves
  // unknown columns. It does not clear operational rows or create demo users.
  setup();
  const triggerId = installDailyDatabaseBackupTrigger();

  // Readiness requires a recent successful backup of the post-migration schema.
  const postMigrationBackup = createDatabaseBackup();
  const diagnostic = diagnoseBackendSetup();
  return {
    success: true,
    preMigrationBackup: preMigrationBackup,
    postMigrationBackup: postMigrationBackup,
    dailyBackupTriggerId: triggerId,
    diagnostic: diagnostic,
    note: diagnostic.ready
      ? 'Backend siap menurut pemeriksaan konfigurasi; lanjutkan UAT akun dan modul.'
      : 'Migrasi schema dan backup selesai, tetapi readiness masih memerlukan konfigurasi administrator yang ditampilkan pada diagnostic.'
  };
}

function diagnoseBackendSetup() {
  const properties = PropertiesService.getScriptProperties();
  const report = {
    checkedAt: new Date().toISOString(),
    spreadsheetConfigured: Boolean(String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim()),
    googleOAuthConfigured: Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()),
    missingSheets: [],
    invalidSchemaSheets: [],
    backupFolderAccessible: false,
    dailyBackupTriggerInstalled: false,
    recentSuccessfulBackup: false
  };

  let spreadsheet = null;
  try {
    spreadsheet = getSpreadsheet_();
    const validation = validateDatabaseSpreadsheet_(spreadsheet);
    report.spreadsheetAccessible = true;
    report.missingSheets = validation.missingSheets;
    report.invalidSchemaSheets = validation.invalidSheets;
  } catch (error) {
    report.spreadsheetAccessible = false;
    report.spreadsheetError = String(error && error.message || error);
  }

  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  if (backupFolderId) {
    try {
      const folder = DriveApp.getFolderById(backupFolderId);
      report.backupFolderAccessible = Boolean(folder && folder.getId() === backupFolderId);
    } catch (error) {
      report.backupFolderAccessible = false;
    }
  }

  try {
    report.dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (error) {
    report.dailyBackupTriggerInstalled = false;
  }

  if (spreadsheet && backupFolderId) {
    report.recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  }

  report.backupReady = report.backupFolderAccessible &&
    report.dailyBackupTriggerInstalled && report.recentSuccessfulBackup;
  report.schemaReady = report.spreadsheetAccessible &&
    report.missingSheets.length === 0 && report.invalidSchemaSheets.length === 0;
  report.ready = report.schemaReady && report.googleOAuthConfigured && report.backupReady;

  Logger.log('HDOS BACKEND DIAGNOSTIC: ' + JSON.stringify(report, null, 2));
  return report;
}

function getSpreadsheet_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error('Script Property HDOS_SPREADSHEET_ID belum dikonfigurasi.');
  return SpreadsheetApp.openById(spreadsheetId);
}


function getSheet_(
  name
) {
  const spreadsheet = getSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet && ENTITY_SCHEMAS[name]) {
    sheet = spreadsheet.insertSheet(name);
    sheet.getRange(1, 1, 1, ENTITY_SCHEMAS[name].length).setValues([ENTITY_SCHEMAS[name]]);
    sheet.setFrozenRows(1);
  }
  if (!sheet) throw new Error('Sheet tidak ditemukan: ' + name);
  return sheet;
}


// ============================================================
// CRUD — READ ALL
// ============================================================

function readRecentAuditLogs_(limit) {
  const sheet = getSheet_('audit_logs');
  const lastRow = sheet.getLastRow();
  const columnCount = sheet.getLastColumn();
  if (lastRow < 2 || columnCount < 1) return [];
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 500));
  const startRow = Math.max(2, lastRow - safeLimit + 1);
  const values = sheet.getRange(startRow, 1, lastRow - startRow + 1, columnCount).getValues();
  return values.filter(function(row) {
    return row[0] !== '' && row[0] !== null && row[0] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  }).reverse();
}


function readAll_(
  entity
) {
  const sheet = getSheet_(entity);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return [];

  // Read the register in one Spreadsheet request. The former row-by-row
  // getRange calls scaled poorly and could time out as operational records grew.
  const values = sheet.getRange(1, 1, lastRow, columnCount).getValues();
  const headers = values[0].map(function(value) {
    return String(value || '').trim();
  });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');

  // Locate records by the header name, not by column A. Some existing HDOS
  // workbooks have a blank leading column, which otherwise hides every row.
  return values.slice(1).filter(function(row) {
    return row[idIndex] !== '' && row[idIndex] !== null && row[idIndex] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  });
}


// ============================================================
// CRUD — READ ONE
// ============================================================

function readOne_(
  entity,
  id
) {
  const sheet =
    getSheet_(
      entity
    );

  const rowNumber =
    findRecordRow_(
      sheet,
      id
    );

  if (!rowNumber) {
    throw httpError_(
      404,
      'Record not found'
    );
  }

  return parseRow_(
    sheet,
    rowNumber
  );
}


// ============================================================
// CRUD — CREATE
// ============================================================

function normalizeCreateValue_(value) {
  if (Array.isArray(value)) return value.map(normalizeCreateValue_);
  if (value && typeof value === 'object') {
    const normalized = {};
    Object.keys(value).sort().forEach(function(key) {
      normalized[key] = normalizeCreateValue_(value[key]);
    });
    return normalized;
  }
  return value;
}

function createPayloadFingerprint_(payload) {
  const canonical = JSON.stringify(normalizeCreateValue_(payload || {}));
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    canonical,
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(digest);
}

function isSameCreatePayload_(existing, payload) {
  // New records retain the original CREATE fingerprint. This remains stable
  // even after later UPDATE operations change the live operational fields.
  if (existing && existing._createFingerprint) {
    return existing._createFingerprint === createPayloadFingerprint_(payload);
  }

  // Backward compatibility for records created before fingerprints existed.
  return Object.keys(payload || {}).every(function(key) {
    return JSON.stringify(normalizeCreateValue_(existing[key])) ===
      JSON.stringify(normalizeCreateValue_(payload[key]));
  });
}

function getExistingRecordForCreate_(sheet, id, user, payload) {
  const rowNumber = findRecordRow_(sheet, id);
  if (!rowNumber) return null;
  const existing = parseRow_(sheet, rowNumber);
  if (!isAdminCGG_(user) && !isRecordVisibleToUser_(existing, user)) {
    throw httpError_(403, 'ID record sudah digunakan di luar cakupan perusahaan Anda.');
  }
  if (payload && !isSameCreatePayload_(existing, payload)) {
    throw httpError_(409, 'ID record sudah pernah digunakan untuk data yang berbeda. Periksa antrean dan buat laporan baru jika memang merupakan kejadian berbeda.');
  }
  return existing;
}

function createRecord_(
  entity,
  payload,
  user
) {
  const sheet =
    getSheet_(
      entity
    );

  const safePayload =
    isObject_(
      payload
    )
      ? payload
      : {};

  const now =
    new Date().toISOString();


  // ----------------------------------------------------------
  // PRESERVE LOCAL ID
  // ----------------------------------------------------------

  const id =
    typeof safePayload.id ===
      'string' &&
    safePayload.id.trim()
      ? safePayload.id.trim()
      : Utilities.getUuid();


  // ----------------------------------------------------------
  // IDEMPOTENCY
  // ----------------------------------------------------------

  const existing = getExistingRecordForCreate_(sheet, id, user, safePayload);
  if (existing) {
    // Complete the CREATE audit if the original request committed its record
    // but failed before the audit append/response completed.
    logAudit_(user, 'CREATE', entity, id, { code: existing.code }, 'CREATE:' + entity + ':' + id);
    return existing;
  }


  // ----------------------------------------------------------
  // TIMESTAMP
  // ----------------------------------------------------------

  const createdAt =
    typeof safePayload.createdAt ===
        'string' &&
      safePayload.createdAt
      ? safePayload.createdAt
      : now;

  const updatedAt =
    typeof safePayload.updatedAt ===
        'string' &&
      safePayload.updatedAt
      ? safePayload.updatedAt
      : now;


  // ----------------------------------------------------------
  // SCHEMA
  // ----------------------------------------------------------

  const headers =
    ENTITY_SCHEMAS[
      entity
    ];

  if (!headers) {
    throw new Error(
      'Schema entity tidak ditemukan: ' +
        entity
    );
  }


  // ----------------------------------------------------------
  // LOCK CONCURRENT CREATE
  // ----------------------------------------------------------

  const lock =
    LockService
      .getScriptLock();

  let item;

  lock.waitLock(
    10000
  );

  try {

    // Recheck after lock to prevent duplicate records and duplicate
    // human-readable codes when two devices create records concurrently.
    const duplicate = getExistingRecordForCreate_(sheet, id, user, safePayload);
    if (duplicate) return duplicate;

    // Allocate a monotonic per-entity/year sequence while holding the
    // Script Lock. The sequence is derived from existing codes, not row
    // positions, so deleting a trailing row cannot recycle an issued code.
    const suppliedCode = typeof safePayload.code === 'string' ? safePayload.code.trim() : '';
    const code = suppliedCode || buildEntityCode_(entity, sheet);
    if (isEntityCodeInUse_(sheet, code)) {
      throw httpError_(409, 'Nomor register ' + code + ' sudah digunakan. Muat ulang data dan coba kembali.');
    }

    // Canonical item is assembled inside the same critical section as
    // the duplicate check and append.
    item = Object.assign({}, safePayload, {
      id: id,
      _createFingerprint: createPayloadFingerprint_(safePayload),
      code: code,
      createdAt: createdAt,
      updatedAt: updatedAt,
      status: safePayload.status || 'OPEN'
    });

    sheet.appendRow(
      buildEntityRow_(
        entity,
        item,
        headers
      )
    );

    SpreadsheetApp.flush();

  } finally {
    lock.releaseLock();
  }


  // ----------------------------------------------------------
  // AUDIT
  // ----------------------------------------------------------

  logAudit_(
    user,
    'CREATE',
    entity,
    id,
    { code: item.code },
    'CREATE:' + entity + ':' + id
  );

  return item;
}


// ============================================================
// CRUD — UPDATE
// ============================================================

function isExpectedPicaStateCurrent_(current, expected) {
  if (!expected) return true;
  const currentStages = current && current.approvalStages || {};
  const expectedStages = expected.approvalStages || {};
  return String(current && current.status || '').toUpperCase() === String(expected.status || '').toUpperCase() &&
    ['foreman', 'spvHse', 'ktt'].every(function(stage) {
      return (currentStages[stage] === true) === (expectedStages[stage] === true);
    });
}

function isExpectedRecordVersionCurrent_(current, expectedUpdatedAt) {
  if (expectedUpdatedAt === null || expectedUpdatedAt === undefined || expectedUpdatedAt === '') return true;
  return String(current && current.updatedAt || '') === String(expectedUpdatedAt);
}

function areUpdateValuesEqual_(left, right) {
  if (left === right) return true;
  if (left === null || right === null || left === undefined || right === undefined) return left === right;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++) {
      if (!areUpdateValuesEqual_(left[index], right[index])) return false;
    }
    return true;
  }
  if (typeof left === 'object' || typeof right === 'object') {
    if (typeof left !== 'object' || typeof right !== 'object') return false;
    // Update payloads may intentionally contain partial nested objects
    // (for example riskMatrix or approvalStages, which the API merges).
    // Treat the payload as applied when every submitted nested key matches
    // the persisted record; unrelated server-side nested keys may remain.
    const expectedKeys = Object.keys(right);
    for (let index = 0; index < expectedKeys.length; index++) {
      const key = expectedKeys[index];
      if (!Object.prototype.hasOwnProperty.call(left, key) ||
          !areUpdateValuesEqual_(left[key], right[key])) return false;
    }
    return true;
  }
  return false;
}

function isUpdatePayloadAlreadyApplied_(current, payload) {
  if (!current || !isObject_(payload)) return false;
  const keys = Object.keys(payload).filter(function(key) {
    // updatedAt is deliberately changed by the server after each successful write.
    return key !== 'updatedAt';
  });
  if (keys.length === 0) return false;
  return keys.every(function(key) {
    return areUpdateValuesEqual_(current[key], payload[key]);
  });
}

function updateRecord_(
  entity,
  id,
  payload,
  user,
  auditDetails,
  expectedPicaState,
  expectedRecordUpdatedAt
) {
  const sheet = getSheet_(entity);
  const headers = ENTITY_SCHEMAS[entity];
  if (!headers) throw new Error('Schema entity tidak ditemukan: ' + entity);
  const safePayload = isObject_(payload) ? payload : {};
  const lock = LockService.getScriptLock();
  let item;
  let replayedUpdate = false;
  let linkedHazardUpdate = null;
  let linkedHazardRollback = null;

  lock.waitLock(10000);
  try {
    const rowNumber = findRecordRow_(sheet, id);
    if (!rowNumber) throw httpError_(404, 'Record not found');
    const old = parseRow_(sheet, rowNumber);

    const recordVersionCurrent = isExpectedRecordVersionCurrent_(old, expectedRecordUpdatedAt);
    replayedUpdate = !recordVersionCurrent && isUpdatePayloadAlreadyApplied_(old, safePayload);

    // A successful update may reach the Spreadsheet while its response is lost.
    // When the same queued payload is replayed against the newer version, accept
    // it as already applied instead of converting a successful write into 409.
    if (replayedUpdate) {
      item = old;
    } else {
      // Reject PICA writes validated against a stale approval state.
      if (entity === 'picas' && !isExpectedPicaStateCurrent_(old, expectedPicaState)) {
        throw httpError_(409, 'PICA telah diperbarui oleh pengguna lain. Muat ulang data sebelum melanjutkan persetujuan.');
      }

      // Reject stale edits for every operational entity, not only PICA approvals.
      if (!recordVersionCurrent) {
        throw httpError_(409, 'Data telah diperbarui oleh pengguna lain. Muat ulang data sebelum menyimpan perubahan.');
      }

      item = Object.assign({}, old, safePayload, {
        id: String(id),
        code: old.code,
        createdAt: old.createdAt,
        updatedAt: new Date().toISOString(),
        // The original CREATE fingerprint is server-owned immutable metadata.
        // Never accept a client-supplied replacement during a later UPDATE.
        _createFingerprint: old._createFingerprint
      });

      if (entity === 'hazards' && safePayload.riskMatrix && isObject_(safePayload.riskMatrix)) {
        item.riskMatrix = Object.assign({}, old.riskMatrix || {}, safePayload.riskMatrix);
      }

      if (entity === 'picas' && safePayload.approvalStages && isObject_(safePayload.approvalStages)) {
        item.approvalStages = Object.assign({}, old.approvalStages || {}, safePayload.approvalStages);
      }

      const oldPicaRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
      try {
        sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
          buildEntityRow_(entity, item, headers)
        ]);
        // A Hazard-origin PICA and its source Hazard form one logical closure.
        // Keep a rollback snapshot so a failed flush cannot leave only one side closed.
        if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
            String(old.status || '').toUpperCase() !== 'CLOSED') {
          linkedHazardRollback = {};
          linkedHazardUpdate = syncHazardClosedFromPica_(item, linkedHazardRollback);
        }
        SpreadsheetApp.flush();
      } catch (writeError) {
        let rollbackError = null;
        try {
          if (linkedHazardRollback && linkedHazardRollback.sheet && linkedHazardRollback.rowNumber &&
              linkedHazardRollback.previousRowValues) {
            linkedHazardRollback.sheet.getRange(
              linkedHazardRollback.rowNumber, 1, 1, linkedHazardRollback.previousRowValues.length
            ).setValues([linkedHazardRollback.previousRowValues]);
          }
          sheet.getRange(rowNumber, 1, 1, headers.length).setValues([oldPicaRowValues]);
          SpreadsheetApp.flush();
        } catch (errorDuringRollback) {
          rollbackError = errorDuringRollback;
        }
        if (rollbackError) {
          throw new Error('Penutupan PICA/Hazard gagal dan rollback tidak tuntas: ' +
            String(rollbackError && rollbackError.message || rollbackError) +
            '. Kesalahan awal: ' + String(writeError && writeError.message || writeError));
        }
        throw writeError;
      }
    }
  } finally {
    lock.releaseLock();
  }

  // Always attempt the same version-scoped audit event, including on replay.
  // If an earlier audit append failed, the retry completes it; if it succeeded,
  // deterministic event identity prevents a duplicate row.
  const updateAuditKey = 'UPDATE:' + entity + ':' + id + ':' + String(item.updatedAt || '');
  logAudit_(user, 'UPDATE', entity, id, auditDetails, updateAuditKey);
  if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
      String(item.source || '').trim().toUpperCase() === 'HAZARD') {
    const hazard = linkedHazardUpdate || findLinkedHazardForPica_(item);
    if (hazard) {
      logAudit_(user, 'AUTO_CLOSE_FROM_PICA', 'hazards', hazard.id, {
        hazardCode: hazard.code,
        sourcePicaCode: item.code,
        reason: 'PICA telah ditutup setelah persetujuan Foreman Safety dan SPV HSE.'
      }, 'AUTO_CLOSE_FROM_PICA:' + id + ':' + String(item.updatedAt || ''));
    }
  }
  return item;
}

/**
 * Closes the Hazard register record linked to a successfully closed Hazard-origin PICA.
 * Matching is tenant-scoped and performed while updateRecord_ holds the script lock.
 */
function findLinkedHazardForPica_(pica) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) return null;
  const sheet = getSheet_('hazards');
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() === sourceRefCode &&
        String(hazard.companyCode || '').trim().toUpperCase() === companyCode) return hazard;
  }
  return null;
}

function syncHazardClosedFromPica_(pica, rollbackContext) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) throw new Error('Referensi Hazard dan perusahaan pada PICA wajib tersedia untuk penutupan.');

  const sheet = getSheet_('hazards');
  const headers = ENTITY_SCHEMAS.hazards;
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() !== sourceRefCode ||
        String(hazard.companyCode || '').trim().toUpperCase() !== companyCode) continue;
    if (String(hazard.status || '').trim().toUpperCase() === 'CLOSED') return null;

    const previousRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
    if (rollbackContext) {
      rollbackContext.sheet = sheet;
      rollbackContext.rowNumber = rowNumber;
      rollbackContext.previousRowValues = previousRowValues;
    }
    const updated = Object.assign({}, hazard, {
      status: 'CLOSED',
      updatedAt: new Date().toISOString()
    });
    sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
      buildEntityRow_('hazards', updated, headers)
    ]);
    return updated;
  }
  throw new Error('Hazard sumber ' + sourceRefCode + ' tidak ditemukan pada perusahaan ' + companyCode + '; PICA tidak dapat ditutup.');
}

// ============================================================
// PARSE SHEET ROW
// ============================================================

function parseRowValues_(sheetName, headers, row) {
  const normalized = {};
  headers.forEach(function(header, index) {
    if (header !== 'payload') normalized[header] = row[index];
  });

  let payload = {};
  const payloadIndex = headers.indexOf('payload');
  if (payloadIndex >= 0) {
    try {
      payload = JSON.parse(String(row[payloadIndex] || '{}'));
    } catch (error) {
      payload = {};
    }
  }

  const result = Object.assign({}, payload, normalized);

  if (sheetName === 'hazards') {
    result.riskMatrix = {
      severity: Number(normalized.severity || (payload.riskMatrix && payload.riskMatrix.severity) || 0),
      likelihood: Number(normalized.likelihood || (payload.riskMatrix && payload.riskMatrix.likelihood) || 0),
      score: Number(normalized.riskScore || (payload.riskMatrix && payload.riskMatrix.score) || 0),
      level: String(normalized.riskLevel || (payload.riskMatrix && payload.riskMatrix.level) || '')
    };
  }

  if (sheetName === 'picas') {
    result.approvalStages = {
      foreman: Boolean(normalized.foremanApproval || (payload.approvalStages && payload.approvalStages.foreman)),
      spvHse: Boolean(normalized.spvHseApproval || (payload.approvalStages && payload.approvalStages.spvHse))
    };
  }

  return result;
}

function parseRow_(
  sheet,
  rowNumber
) {
  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return {};
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const row = sheet.getRange(rowNumber, 1, 1, columnCount).getValues()[0];
  return parseRowValues_(sheet.getName(), headers, row);
}


// ============================================================
// BUILD NORMALIZED SHEET ROW
// ============================================================

function buildEntityRow_(
  entity,
  item,
  headers
) {
  return headers.map(
    function(header) {

      // ------------------------------------------------------
      // CANONICAL JSON
      // ------------------------------------------------------

      if (
        header ===
          'payload'
      ) {
        return JSON.stringify(
          item
        );
      }


      // ------------------------------------------------------
      // HAZARD NESTED RISK MATRIX
      // ------------------------------------------------------

      if (
        entity ===
          'hazards' &&
        header ===
          'severity'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'severity'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'likelihood'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'likelihood'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskScore'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'score'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskLevel'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'level'
          ],
          ''
        );
      }


      // ------------------------------------------------------
      // HAZARD AI SUGGESTIONS
      // ------------------------------------------------------

      if (
        header ===
          'aiSuggestions'
      ) {
        const value =
          item.aiSuggestions;

        return Array.isArray(
          value
        )
          ? value.join(
              ' | '
            )
          : String(
              value || ''
            );
      }


      // ------------------------------------------------------
      // PICA NESTED APPROVAL
      // ------------------------------------------------------

      if (
        entity ===
          'picas' &&
        header ===
          'foremanApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'foreman'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'spvHseApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'spvHse'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'kttApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'ktt'
            ],
            false
          )
        );
      }


      // ------------------------------------------------------
      // NULL / UNDEFINED
      // ------------------------------------------------------

      const value =
        item[header];

      if (
        value ===
          undefined ||
        value ===
          null
      ) {
        return '';
      }


      // ------------------------------------------------------
      // ARRAY
      // ------------------------------------------------------

      if (
        Array.isArray(
          value
        )
      ) {
        return value.join(
          ' | '
        );
      }


      // ------------------------------------------------------
      // OBJECT
      // ------------------------------------------------------

      if (
        typeof value ===
          'object'
      ) {
        return JSON.stringify(
          value
        );
      }


      return value;
    }
  );
}


// ============================================================
// FIND RECORD BY ID
// ============================================================

function findRecordRow_(
  sheet,
  id
) {
  const lastRow =
    sheet.getLastRow();

  if (
    lastRow < 2
  ) {
    return null;
  }

  const lastColumn = sheet.getLastColumn();
  if (lastColumn < 1) return null;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const ids = sheet.getRange(2, idIndex + 1, lastRow - 1, 1).getValues();

  for (
    let i = 0;
    i < ids.length;
    i++
  ) {
    if (
      String(
        ids[i][0]
      ) ===
      String(id)
    ) {
      return i + 2;
    }
  }

  return null;
}


// ============================================================
// ENTITY CODE
// ============================================================

function getEntityCodePrefix_(entity) {
  const prefixMap = {
    inspections: 'INS',
    hazards: 'HAZ',
    picas: 'PICA',
    incidents: 'INC'
  };
  return prefixMap[entity] || String(entity || '').slice(0, 3).toUpperCase();
}

/**
 * Checks a human-readable code against the entity's code column.
 * Header lookup keeps this safe if columns are reordered or legacy columns exist.
 */
function isEntityCodeInUse_(sheet, code) {
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const codeIndex = headers.indexOf('code');
  if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const values = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
  const normalized = String(code || '').trim().toUpperCase();
  return values.some(function(row) {
    return String(row[0] || '').trim().toUpperCase() === normalized;
  });
}

/**
 * Generates the next numeric sequence for the current year.
 * Existing non-numeric legacy codes remain untouched and are not rewritten.
 */
function buildEntityCode_(entity, sheet) {
  const prefix = getEntityCodePrefix_(entity);
  const year = new Date().getFullYear();
  const expectedStart = prefix + '-' + year + '-';
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  let maxSequence = 0;
  const sequenceProperty = 'HDOS_CODE_SEQUENCE_' + String(entity || '').toUpperCase() + '_' + year;
  const properties = PropertiesService.getScriptProperties();
  const persistedSequence = Number(properties.getProperty(sequenceProperty) || 0);
  if (Number.isFinite(persistedSequence) && persistedSequence > 0) {
    maxSequence = Math.floor(persistedSequence);
  }

  if (lastRow >= 2 && lastColumn >= 1) {
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
      .map(function(value) { return String(value || '').trim(); });
    const codeIndex = headers.indexOf('code');
    if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
    const codes = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
    codes.forEach(function(row) {
      const existing = String(row[0] || '').trim();
      if (existing.indexOf(expectedStart) !== 0) return;
      const suffix = existing.slice(expectedStart.length);
      if (!/^\d+$/.test(suffix)) return;
      maxSequence = Math.max(maxSequence, Number(suffix));
    });
  }

  let candidate;
  do {
    maxSequence += 1;
    candidate = expectedStart + String(maxSequence).padStart(3, '0');
  } while (isEntityCodeInUse_(sheet, candidate));

  // Persist the high-water mark so a deleted trailing row cannot cause an
  // issued register number to be recycled by a later submission.
  properties.setProperty(sequenceProperty, String(maxSequence));
  return candidate;
}


// ============================================================
// AUDIT TRAIL
// ============================================================

function logAudit_(
  user,
  action,
  entity,
  recordId,
  details,
  idempotencyKey
) {
  const sheet = getSheet_('audit_logs');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // Deterministic event IDs make audit writes safely replayable after a
    // committed operational write whose audit append or HTTP response failed.
    const id = idempotencyKey
      ? 'AUDIT-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(
          Utilities.DigestAlgorithm.SHA_256,
          String(idempotencyKey),
          Utilities.Charset.UTF_8
        )).replace(/=+$/g, '').slice(0, 32)
      : Utilities.getUuid();
    if (idempotencyKey && findRecordRow_(sheet, id)) return;
    const now = new Date().toISOString();
    // Timestamp + UUID fragment prevents audit-code reuse if rows are
    // removed and remains unique under concurrent writes protected by this lock.
    const code = 'AUD-' + new Date().getFullYear() + '-' +
      Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Makassar', 'yyyyMMdd-HHmmss') +
      '-' + id.replace(/-/g, '').slice(0, 8).toUpperCase();
    const auditPayload = {
      action: action,
      entity: entity,
      recordId: recordId,
      userId: user.id,
      email: user.email,
      roles: user.roles || [],
      timestamp: now,
      details: details || {}
    };
    sheet.appendRow([
      id,
      code,
      JSON.stringify(auditPayload),
      'RECORDED',
      now,
      now
    ]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}


// ============================================================
// UTILITIES
// ============================================================

function getNestedValue_(
  object,
  path,
  fallback
) {
  let current =
    object;

  for (
    let i = 0;
    i < path.length;
    i++
  ) {
    if (
      current ===
        null ||
      current ===
        undefined
    ) {
      return fallback;
    }

    current =
      current[
        path[i]
      ];
  }

  return (
    current ===
        undefined ||
      current ===
        null
  )
    ? fallback
    : current;
}


function parseJSON_(
  text
) {
  try {
    return typeof text ===
      'string'
      ? JSON.parse(
          text
        )
      : (
          text || {}
        );
  } catch (err) {
    return {};
  }
}


function isObject_(
  value
) {
  return (
    value !==
      null &&
    typeof value ===
      'object' &&
    !Array.isArray(
      value
    )
  );
}


function httpError_(
  status,
  message
) {
  const err =
    new Error(
      message
    );

  err.status =
    Number(
      status
    );

  return err;
}


function getErrorStatus_(
  err
) {
  return (
    err &&
    Number(
      err.status
    )
  ) || 500;
}
/**
 * Run manually ONLY after making a Spreadsheet backup.
 * Clears operational/demo rows while preserving headers, users, and audit history.
 * This helper is intentionally not called by setup() or by web requests.
 */
function clearOperationalDataForCleanStart() {
  const confirmation = PropertiesService.getScriptProperties().getProperty('CONFIRM_CLEAN_START');
  if (confirmation !== 'DELETE_HDOS_OPERATIONAL_DATA') {
    throw new Error('Untuk mengonfirmasi penghapusan, set Script Property CONFIRM_CLEAN_START=DELETE_HDOS_OPERATIONAL_DATA setelah membuat backup.');
  }
  const ss = getSpreadsheet_();
  const sheetNames = ['inspections', 'hazards', 'picas', 'incidents', 'repository', 'form-definition', 'contractor', 'maps', 'photos', 'inspection-draft'];
  const result = [];
  sheetNames.forEach(function(name) {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    if (lastRow > 1 && lastColumn > 0) {
      sheet.getRange(2, 1, lastRow - 1, lastColumn).clearContent();
      result.push(name + ': ' + (lastRow - 1) + ' baris dihapus');
    } else {
      result.push(name + ': kosong');
    }
  });
  PropertiesService.getScriptProperties().deleteProperty('CONFIRM_CLEAN_START');
  Logger.log('Pembersihan data operasional selesai. Akun users dan audit_logs dipertahankan. ' + result.join(' | '));
  return result;
}


/**
 * Create a full Google Drive copy of the central HDOS Spreadsheet.
 * Run manually for an immediate backup, or install the daily trigger below.
 */
function createDatabaseBackup() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let logSheet = null;
  const backupId = Utilities.getUuid();
  const createdAt = new Date().toISOString();
  let fileName = '';
  try {
    const spreadsheet = getSpreadsheet_();
    const properties = PropertiesService.getScriptProperties();
    const configuredFolderId = properties.getProperty('HDOS_BACKUP_FOLDER_ID');
    let folder;
    if (configuredFolderId) {
      folder = DriveApp.getFolderById(configuredFolderId);
    } else {
      folder = DriveApp.createFolder('CGG HDOS Database Backups');
      properties.setProperty('HDOS_BACKUP_FOLDER_ID', folder.getId());
    }

    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    fileName = 'CGG_HDOS_DB_BACKUP_' + timestamp;
    logSheet = getSheet_('backup_logs');

    const backupFile = DriveApp.getFileById(spreadsheet.getId()).makeCopy(fileName, folder);
    // Confirm the Drive copy is readable before recording a successful backup.
    const verifiedBackup = DriveApp.getFileById(backupFile.getId());
    if (!verifiedBackup || verifiedBackup.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan backup tidak dapat diverifikasi sebagai Google Spreadsheet.');
    }
    // Verify that the copied spreadsheet opens and retains every required HDOS
    // sheet/header before logging the backup as successful.
    const backupSpreadsheet = SpreadsheetApp.openById(verifiedBackup.getId());
    // This is deliberately a pre-migration snapshot: do not require the live
    // database schema to be ready before allowing a backup. Compare every
    // existing source sheet and every populated cell so legacy/incomplete
    // schemas can still be safely backed up before setup() reconciles headers.
    const snapshotComparison = compareAllSpreadsheetSnapshots_(spreadsheet, backupSpreadsheet);
    if (!snapshotComparison.valid) throw new Error('Salinan backup berbeda dari sumber: ' + snapshotComparison.mismatches.join('; '));

    logSheet.appendRow([backupId, createdAt, verifiedBackup.getId(), verifiedBackup.getName(), 'SUCCESS', 'SCRIPT', 'Database Spreadsheet berhasil dicadangkan dan diverifikasi di Google Drive.']);
    SpreadsheetApp.flush();
    Logger.log('Backup HDOS berhasil dan terverifikasi: ' + verifiedBackup.getId());
    return { success: true, fileId: verifiedBackup.getId(), fileName: verifiedBackup.getName(), createdAt: createdAt };
  } catch (error) {
    if (!logSheet) {
      try { logSheet = getSheet_('backup_logs'); } catch (logSheetError) { /* preserve original backup error */ }
    }
    if (logSheet) {
      try {
        logSheet.appendRow([backupId, createdAt, '', fileName, 'FAILED', 'SCRIPT', String(error && error.message || error)]);
        SpreadsheetApp.flush();
      } catch (loggingError) {
        Logger.log('Gagal mencatat kegagalan backup: ' + String(loggingError && loggingError.message || loggingError));
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Create a non-destructive recovery copy from a verified HDOS backup.
 * This function never changes HDOS_SPREADSHEET_ID or overwrites the live database.
 * Run manually from the Apps Script editor as the authorized database owner.
 *
 * @param {string} backupFileId Google Drive ID returned by createDatabaseBackup().
 * @return {{success:boolean,fileId:string,fileName:string,url:string}}
 */
function createDatabaseRecoveryCopy(backupFileId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let recoveryFile = null;
  try {
    const sourceId = String(backupFileId || '').trim();
    if (!sourceId) throw new Error('ID file backup wajib diisi.');
    const properties = PropertiesService.getScriptProperties();
    const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
    if (!backupFolderId) throw new Error('Folder backup belum dikonfigurasi.');

    const sourceFile = DriveApp.getFileById(sourceId);
    if (sourceFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('File sumber bukan Google Spreadsheet.');
    }
    if (sourceFile.getName().indexOf('CGG_HDOS_DB_BACKUP_') !== 0) {
      throw new Error('File sumber bukan backup HDOS yang dikenali.');
    }
    const parents = sourceFile.getParents();
    let belongsToBackupFolder = false;
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) {
        belongsToBackupFolder = true;
        break;
      }
    }
    if (!belongsToBackupFolder) {
      throw new Error('File sumber tidak berada di folder backup HDOS yang dikonfigurasi.');
    }

    const folder = DriveApp.getFolderById(backupFolderId);
    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    const recoveryName = 'CGG_HDOS_RECOVERY_COPY_' + timestamp;
    recoveryFile = sourceFile.makeCopy(recoveryName, folder);
    if (recoveryFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan pemulihan bukan Google Spreadsheet.');
    }

    const recoveredSpreadsheet = SpreadsheetApp.openById(recoveryFile.getId());
    const recoveryValidation = validateDatabaseSpreadsheet_(recoveredSpreadsheet);
    if (!recoveryValidation.valid) {
      throw new Error('Validasi salinan pemulihan gagal. Sheet hilang: ' + recoveryValidation.missingSheets.join(', ') + '; skema tidak valid: ' + recoveryValidation.invalidSheets.join(', ') + '.');
    }
    const recoveryComparison = compareDatabaseSpreadsheetSnapshots_(SpreadsheetApp.openById(sourceId), recoveredSpreadsheet);
    if (!recoveryComparison.valid) throw new Error('Salinan pemulihan berbeda dari backup sumber: ' + recoveryComparison.mismatches.join('; '));

    const logSheet = getSheet_('backup_logs');
    logSheet.appendRow([Utilities.getUuid(), new Date().toISOString(), recoveryFile.getId(), recoveryName, 'RECOVERY_COPY_VERIFIED', 'SCRIPT', 'Salinan pemulihan diverifikasi; database aktif tidak diubah. Sumber backup: ' + sourceId]);
    SpreadsheetApp.flush();
    return {
      success: true,
      fileId: recoveryFile.getId(),
      fileName: recoveryName,
      url: 'https://docs.google.com/spreadsheets/d/' + recoveryFile.getId() + '/edit',
      liveDatabaseChanged: false
    };
  } catch (error) {
    if (recoveryFile) {
      try { recoveryFile.setTrashed(true); } catch (cleanupError) {
        Logger.log('Salinan pemulihan gagal divalidasi dan tidak dapat dipindahkan ke sampah: ' + recoveryFile.getId());
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Install or replace the daily 02:00 backup trigger.
 * The hour uses the Apps Script project's configured timezone.
 */
function installDailyDatabaseBackupTrigger() {
  const handler = 'createDatabaseBackup';
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === handler) ScriptApp.deleteTrigger(trigger);
  });
  const trigger = ScriptApp.newTrigger(handler).timeBased().everyDays(1).atHour(2).create();
  Logger.log('Backup harian HDOS terpasang pada pukul 02:00 timezone project. Trigger: ' + trigger.getUniqueId());
  return trigger.getUniqueId();
}

/**
 * Jalankan fungsi ini secara manual dari editor Apps Script satu kali
 * untuk memunculkan dialog otorisasi Google Drive bagi pemilik/deployer script.
 */
function authorizeRepositoryDriveAccess() {
  var folderName = 'CGG HDOS Repository';
  var folders = DriveApp.getFoldersByName(folderName);
  var props = PropertiesService.getScriptProperties();
  var configuredId = props.getProperty('HDOS_REPOSITORY_FOLDER_ID');
  if (configuredId) {
    var configuredFolder = DriveApp.getFolderById(configuredId);
    Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + configuredFolder.getId());
    return configuredFolder.getId();
  }
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
  props.setProperty('HDOS_REPOSITORY_FOLDER_ID', folder.getId());
  Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + folder.getId());
  return folder.getId();
}, 'i')).test(evidenceFile.getMimeType())) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
    } catch (evidenceError) {
      return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum mengajukan PICA.');
    }
    requestedPayload.submittedAt = new Date().toISOString();
    requestedPayload.closeRequestedAt = requestedPayload.submittedAt;
    requestedPayload.rejectionReason = '';
  }

  if (nextStatus === 'CLOSED' && oldStatus !== 'CLOSED') {
    if (!isFinalPicaCloser) return error_(403, 'Penutupan akhir PICA hanya dapat dilakukan SPV HSE yang telah diverifikasi.');
    // Admin CGG has an explicit emergency/administrative close override in the UI.
    // Keep the normal PIC -> WAITING_HSE -> two approvals path mandatory for SPV HSE,
    // but do not reject the documented Admin CGG direct-close workflow.
    if (!isAdmin && oldStatus !== 'WAITING_HSE') return error_(409, 'PICA belum diajukan PIC untuk validasi HSE.');
    if (isAdmin) {
      if (!['OPEN', 'PROGRESS', 'WAITING_HSE'].includes(oldStatus)) return error_(409, 'Status PICA tidak dapat ditutup langsung oleh Admin CGG.');
      if (!String(requestedPayload.correctiveAction || existingRecord.correctiveAction || '').trim()) return error_(400, 'Admin wajib mengisi tindakan perbaikan sebelum menutup PICA.');
      if (String(existingRecord.source || '').trim().toUpperCase() === 'HAZARD' && !String(requestedPayload.closureMethod || existingRecord.closureMethod || '').trim()) return error_(400, 'Admin wajib mengisi metode penutupan Hazard.');
      const evidenceFileId = String(requestedPayload.evidencePhotoFileId || existingRecord.evidencePhotoFileId || '').trim();
      const evidenceUrl = String(requestedPayload.evidencePhotoUrl || existingRecord.evidencePhotoUrl || '').trim();
      if (!evidenceFileId || !evidenceUrl) return error_(400, 'Admin wajib melampirkan foto bukti penyelesaian.');
      try {
        const evidenceFile = DriveApp.getFileById(evidenceFileId);
        const companyCode = String(existingRecord.companyCode || user.companyCode || 'CGG').trim().toUpperCase();
        const folderKey = 'HDOS_PHOTO_FOLDER_' + companyCode.replace(/[^A-Z0-9_-]/g, '_');
        const expectedFolderId = PropertiesService.getScriptProperties().getProperty(folderKey);
        let belongsToTenantFolder = false;
        const parents = evidenceFile.getParents();
        while (parents.hasNext()) if (parents.next().getId() === expectedFolderId) belongsToTenantFolder = true;
        if (!expectedFolderId || !belongsToTenantFolder || evidenceFile.getUrl() !== evidenceUrl || !/^image\\/(jpeg|png|webp)$/i.test(evidenceFile.getMimeType())) return error_(403, 'Foto bukti tidak valid atau bukan milik penyimpanan perusahaan ini.');
      } catch (evidenceError) {
        return error_(400, 'Foto bukti tidak ditemukan di Google Drive. Unggah ulang sebelum menutup PICA.');
      }
    }
    const approvalStages = existingRecord.approvalStages || {};
    if (!isAdmin && (approvalStages.foreman !== true || approvalStages.spvHse !== true)) {
      return error_(409, 'Penutupan PICA memerlukan persetujuan Foreman Safety dan SPV HSE secara berurutan.');
    }
    requestedPayload.hseValidatedBy = String(user.displayName || user.email || '');
    requestedPayload.hseValidatedRole = isAdmin ? 'Admin CGG' : 'SPV HSE';
    requestedPayload.hseValidatedByUserId = String(user.id || '').trim();
    requestedPayload.hseValidatedByEmail = String(user.email || '').trim().toLowerCase();
    requestedPayload.adminOverride = isAdmin;
    requestedPayload.hseValidatedAt = new Date().toISOString();
    requestedPayload.completionDate = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
  }

  if (nextStatus === 'PROGRESS' && oldStatus === 'WAITING_HSE') {
    const approvalStages = existingRecord.approvalStages || {};
    if (approvalStages.foreman === true || approvalStages.spvHse === true) {
      return error_(409, 'PICA tidak dapat dikembalikan setelah proses persetujuan dimulai.');
    }
    if (!isHSEValidator) return error_(403, 'Hanya Foreman Safety atau SPV HSE yang dapat mengembalikan PICA kepada PIC.');
    if (!String(requestedPayload.rejectionReason || '').trim()) return error_(400, 'Alasan pengembalian wajib diisi.');
  }

  if (nextStatus !== oldStatus && ['OPEN', 'PROGRESS', 'WAITING_HSE', 'CLOSED', 'OVERDUE'].indexOf(nextStatus) === -1) {
    return error_(400, 'Status PICA tidak valid.');
  }
  return null;
}

function createSessionResponse_(user) {
  if (!isUserCompanyActive_(user)) return error_(403, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const sessionUser = { id: user.id, email: user.email, displayName: user.displayName, roles: user.roles, status: user.status, companyCode: user.companyCode || '', parentCompanyCode: user.parentCompanyCode || '', position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || '' };
  const sessionRecord = Object.assign({}, sessionUser, {
    issuedAt: Date.now(),
    expiresAt: Date.now() + (CONFIG.SESSION_TTL * 1000)
  });
  PropertiesService.getScriptProperties().setProperty('session:' + token, JSON.stringify(sessionRecord));
  CacheService.getScriptCache().put('session:' + token, JSON.stringify(sessionRecord), CONFIG.SESSION_TTL);
  return success_({ token: token, user: publicUser_(sessionUser) });
}

function passwordHash_(password, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(password), Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes);
}

// Compare fixed-format password hashes without stopping at the first differing character.
// This reduces timing leakage during hash verification; it does not replace a slow password KDF.
function constantTimeStringEquals_(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  const maxLength = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;
  for (let i = 0; i < maxLength; i++) {
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return difference === 0;
}

function migrateLegacyPassword_(user, password) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(user.id)) {
      const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
      sheet.getRange(i + 1, 3).setValue('');
      sheet.getRange(i + 1, 7, 1, 2).setValues([[passwordHash_(password, salt), salt]]);
      user.password = '';
      user.passwordHash = passwordHash_(password, salt);
      user.passwordSalt = salt;
      break;
    }
  }
}

function setGoogleSubject_(userId, subject) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(userId)) { sheet.getRange(i + 1, 9).setValue(subject); return; }
}

function isAdminCGG_(user) {
  // KTT is a technical role, never an administrator role. Only explicit Admin CGG grants administration.
  return Boolean(user && user.roles && user.roles.indexOf('Admin CGG') !== -1);
}

function isCompanyAdmin_(user) {
  return Boolean(user && user.roles && user.roles.indexOf('Company Admin') !== -1);
}

function canPublishForms_(user) {
  return isAdminCGG_(user) || isCompanyAdmin_(user);
}

function canMonitorPicas_(user) {
  if (!user) return false;
  const roles = user.roles || [];
  return isAdminCGG_(user) || isCompanyAdmin_(user) ||
    (user.roleVerified === true && roles.some(function(role) {
      return ['Foreman Safety', 'SPV HSE'].indexOf(role) >= 0;
    }));
}

function isReadOnlyController_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function isCompanyScopedRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) >= 0; });
}

function canManageCompany_(actor, targetCompanyCode) {
  if (isAdminCGG_(actor)) return true;
  if (!isCompanyAdmin_(actor)) return false;
  const ownCode = String(actor.companyCode || '').trim().toUpperCase();
  const targetCode = String(targetCompanyCode || '').trim().toUpperCase();
  if (!ownCode || !targetCode) return false;
  if (ownCode === 'CGG' && targetCode === 'CGG') return true;
  const ownCompany = findCompanyRegistry_(ownCode);
  if (!ownCompany || ownCompany.status !== 'ACTIVE') return false;
  if (ownCode === targetCode) return true;
  const targetCompany = findCompanyRegistry_(targetCode);
  return Boolean(ownCompany.role === 'Contractor' && targetCompany && targetCompany.status === 'ACTIVE' && targetCompany.role === 'Subkon' && targetCompany.parentCompanyCode === ownCode);
}

function listPublicUsers_() {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  return rows.slice(1).filter(row => row[0]).map(row => ({
    id: String(row[0]), email: String(row[1] || ''), displayName: String(row[3] || ''),
    roles: [String(row[4] || 'Subkon')], status: String(row[5] || 'INACTIVE'),
    companyCode: String(row[9] || ''), parentCompanyCode: String(row[10] || ''),
    position: String(row[11] || ''), department: String(row[12] || ''), section: String(row[13] || ''), roleVerified: String(row[14] || '').toUpperCase() === 'TRUE' || row[14] === true, requestedLevel: String(row[15] || '')
  }));
}

function createManagedUser_(payload, actor) {
  const input = isObject_(payload) ? payload : {};
  const displayName = String(input.displayName || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const role = String(input.role || 'Employee');
  const companyCode = String(input.companyCode || actor.companyCode || '').trim().toUpperCase();
  const isCGG = isAdminCGG_(actor);
  const isCGGCompanyAdmin = isCompanyAdmin_(actor) && String(actor.companyCode || '').trim().toUpperCase() === 'CGG' && companyCode === 'CGG';
  const canManageCGGUsers = isCGG || isCGGCompanyAdmin;
  const isInternalCGG = companyCode === 'CGG' && canManageCGGUsers;
  const company = companyCode && !isInternalCGG ? findCompanyRegistry_(companyCode) : null;
  const parentCompanyCode = company && company.role === 'Subkon' ? company.parentCompanyCode : '';
  const companyAdminRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const seniorRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  if (displayName.length < 2) return error_(400, 'Nama karyawan minimal 2 karakter.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error_(400, 'Format email tidak valid.');
  if (password.length < 12) return error_(400, 'Password minimal 12 karakter.');
  if ((canManageCGGUsers && cggRoles.indexOf(role) === -1) || (!canManageCGGUsers && companyAdminRoles.indexOf(role) === -1)) return error_(403, 'Jenis akun tidak diizinkan untuk peran Anda. Admin hanya dapat mendaftarkan akun sesuai cakupan perusahaannya.');
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  if (findUserByEmail_(email)) return error_(409, 'Email sudah terdaftar.');
  if (isInternalCGG) {
    // Internal CGG personnel may use their verified Google/Gmail account.
    // Privileged access still requires server-side role verification.
  } else {
    if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan harus terdaftar aktif pada master perusahaan.');
    if (!isCGG && !canManageCompany_(actor, companyCode)) return error_(403, 'Admin Perusahaan hanya dapat membuat akun dalam cakupan perusahaan sendiri dan subkon yang terdaftar di bawahnya.');
    if ((role === 'Contractor' && company.role !== 'Contractor') || (role === 'Subkon' && company.role !== 'Subkon')) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
  }
  if (role === 'Company Admin' && !isCGG) return error_(403, 'Hanya Admin CGG yang dapat menunjuk Admin Perusahaan.');
  // New elevated roles must be explicitly verified in the Admin CGG verification panel.
  const roleVerified = false;
  const salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const user = { id: Utilities.getUuid(), email: email, password: '', displayName: displayName, roles: [role], status: 'ACTIVE', passwordSalt: salt, passwordHash: passwordHash_(password, salt), googleSub: '', companyCode: isInternalCGG ? 'CGG' : companyCode, parentCompanyCode: parentCompanyCode, position: String(input.position || role).trim(), department: String(input.department || '').trim(), section: String(input.section || '').trim(), roleVerified: roleVerified };
  const userRow = [user.id, user.email, '', user.displayName, role, 'ACTIVE', user.passwordHash, user.passwordSalt, '', user.companyCode, user.parentCompanyCode, user.position, user.department, user.section, roleVerified];
  if (!appendUniqueUser_(email, userRow)) return error_(409, 'Email sudah terdaftar.');
  logAudit_(actor, 'USER_CREATED_' + role.toUpperCase().replace(/ /g, '_'), 'users', user.id, { targetEmail: user.email, role: role, companyCode: user.companyCode, status: 'ACTIVE', roleVerified: roleVerified });
  return success_(publicUser_(user));
}


function revokeUserSessions_(userId) {
  const properties = PropertiesService.getScriptProperties();
  const allProperties = properties.getProperties();
  const cache = CacheService.getScriptCache();
  let revokedCount = 0;
  Object.keys(allProperties).forEach(function(key) {
    if (key.indexOf('session:') !== 0) return;
    let session = null;
    try { session = JSON.parse(allProperties[key]); } catch (err) { session = null; }
    if (session && String(session.id || '') === String(userId)) {
      properties.deleteProperty(key);
      cache.remove(key);
      revokedCount += 1;
    }
  });
  return revokedCount;
}

function isRoleAllowedForCompany_(role, companyCode, companyRole) {
  const code = String(companyCode || '').trim().toUpperCase();
  const assignedRole = String(role || '').trim();
  if (!code || !assignedRole) return false;
  if (assignedRole === 'Admin CGG') return false; // Bootstrap/admin promotion is a separate controlled process.
  if (code === 'CGG') {
    const cggRoles = ['Company Admin', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
    return cggRoles.indexOf(assignedRole) >= 0;
  }
  if (assignedRole === 'Company Admin') return false;
  if (assignedRole === 'Contractor') return companyRole === 'Contractor';
  if (assignedRole === 'Subkon') return companyRole === 'Subkon';
  const contractorRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  return (companyRole === 'Contractor' || companyRole === 'Subkon') && contractorRoles.indexOf(assignedRole) >= 0;
}

function updateUserAccessCore_(userId, payload, actor, auditOut) {
  const input = isObject_(payload) ? payload : {};
  const allowedRoles = ['Company Admin', 'Contractor', 'Subkon', 'KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  const role = input.role === undefined ? null : String(input.role);
  const status = input.status === undefined ? null : String(input.status).toUpperCase();
  const companyCode = input.companyCode === undefined ? null : String(input.companyCode || '').trim().toUpperCase();
  const parentCompanyCode = input.parentCompanyCode === undefined ? null : String(input.parentCompanyCode || '').trim().toUpperCase();
  const hasVerificationUpdate = Object.prototype.hasOwnProperty.call(input, 'roleVerified');
  if (!isAdminCGG_(actor) && hasVerificationUpdate) return error_(403, 'Hanya Admin CGG yang dapat memverifikasi jabatan.');
  if (hasVerificationUpdate && typeof input.roleVerified !== 'boolean') return error_(400, 'roleVerified harus berupa boolean.');
  if (role !== null && allowedRoles.indexOf(role) === -1) return error_(400, 'Jenis akun tidak valid.');
  if (!isAdminCGG_(actor) && (companyCode !== null || parentCompanyCode !== null)) return error_(403, 'Admin Perusahaan tidak dapat mengubah relasi perusahaan akun.');
  const companyAdminAssignableRoles = ['PJO', 'SPV HSE', 'Foreman Safety', 'Superintendent', 'Supervisor', 'Foreman', 'Safety Officer', 'Paramedis', 'Contractor PIC', 'Employee'];
  if (!isAdminCGG_(actor) && role !== null && (!isCompanyAdmin_(actor) || companyAdminAssignableRoles.indexOf(role) === -1)) return error_(403, 'Admin Perusahaan hanya dapat menetapkan jabatan operasional dalam cakupan perusahaannya.');
  if (status !== null && ['ACTIVE', 'INACTIVE'].indexOf(status) === -1) return error_(400, 'Status akun tidak valid.');
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) !== String(userId)) continue;
    const previousRole = String(rows[i][4] || 'Employee');
    const previousStatus = String(rows[i][5] || 'ACTIVE');
    const previousCompanyCode = String(rows[i][9] || '').trim().toUpperCase();
    const previousRoleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    const nextRole = role || previousRole;
    const existingCompanyCode = previousCompanyCode;
    if (!isAdminCGG_(actor) && (!canManageCompany_(actor, existingCompanyCode) || String(rows[i][4] || '') === 'Company Admin')) return error_(403, 'Admin Perusahaan tidak dapat mengelola akun di luar cakupannya atau mengubah Admin Perusahaan.');
    const nextCompany = companyCode === null ? String(rows[i][9] || '') : companyCode;
    const nextParent = parentCompanyCode === null ? String(rows[i][10] || '') : parentCompanyCode;
    const nextCompanyRegistry = nextCompany === 'CGG' ? null : findCompanyRegistry_(nextCompany);
    const effectiveCompanyRole = nextCompany === 'CGG' ? 'CGG' : (nextCompanyRegistry && nextCompanyRegistry.role);
    const isExistingAdminAccount = nextRole === 'Admin CGG' && previousRole === 'Admin CGG' && isAdminCGG_(actor);
    if (!isExistingAdminAccount && !isRoleAllowedForCompany_(nextRole, nextCompany, effectiveCompanyRole)) {
      return error_(403, 'Jabatan tidak sesuai dengan kategori perusahaan. KTT/PM dan Admin Perusahaan hanya untuk CGG; PJO dan jabatan operasional mengikuti master Contractor/Subkon.');
    }
    if (role !== null || companyCode !== null || parentCompanyCode !== null) {
      if (nextCompany !== 'CGG') {
        if (!nextCompany) return error_(400, 'Kode perusahaan wajib untuk akun perusahaan.');
        const company = findCompanyRegistry_(nextCompany);
        if (!company || company.status !== 'ACTIVE') return error_(400, 'Perusahaan tidak terdaftar aktif pada master perusahaan.');
        if (['Contractor', 'Subkon'].indexOf(nextRole) >= 0 && company.role !== nextRole) return error_(400, 'Jenis akun Contractor/Subkon harus sesuai kategori master perusahaan.');
        if (company.role === 'Subkon') {
          const parent = findCompanyRegistry_(company.parentCompanyCode);
          if (!parent || parent.status !== 'ACTIVE' || parent.role !== 'Contractor') return error_(400, 'Relasi Contractor induk pada master perusahaan tidak valid.');
        }
      } else if (!isAdminCGG_(actor)) {
        return error_(403, 'Hanya Admin CGG yang dapat menetapkan akun internal CGG.');
      }
    }
    const storedCompanyCode = nextRole === 'Admin CGG' ? '' : nextCompany;
    const nextCompanyRecord = storedCompanyCode && storedCompanyCode !== 'CGG' ? findCompanyRegistry_(storedCompanyCode) : null;
    const storedParentCode = nextRole === 'Admin CGG' ? '' : (nextCompanyRecord ? nextCompanyRecord.parentCompanyCode : '');
    let roleVerified = String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true;
    if (role !== null && role !== String(rows[i][4] || '')) roleVerified = false;
    if (hasVerificationUpdate) roleVerified = input.roleVerified;
    if (roleVerified && ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'].indexOf(nextRole) === -1) roleVerified = false;
    const position = input.position === undefined ? String(rows[i][11] || '') : String(input.position || '').trim();
    if (input.position !== undefined && !isAdminCGG_(actor) && !isCompanyAdmin_(actor)) return error_(403, 'Hanya Admin CGG atau Admin Perusahaan yang dapat menetapkan jabatan dalam cakupannya.');
    sheet.getRange(i + 1, 5).setValue(nextRole);
    if (status !== null) sheet.getRange(i + 1, 6).setValue(status);
    sheet.getRange(i + 1, 10, 1, 2).setValues([[storedCompanyCode, storedParentCode]]);
    sheet.getRange(i + 1, 12).setValue(position);
    sheet.getRange(i + 1, 15).setValue(roleVerified);
    auditOut.push({
      action: hasVerificationUpdate ? (roleVerified ? 'ROLE_VERIFIED' : 'ROLE_VERIFICATION_REVOKED') : 'USER_ACCESS_UPDATED',
      details: {
        roleFrom: previousRole,
        roleTo: nextRole,
        statusFrom: previousStatus,
        statusTo: status || previousStatus,
        companyCodeFrom: previousCompanyCode,
        companyCodeTo: storedCompanyCode,
        roleVerifiedFrom: previousRoleVerified,
        roleVerifiedTo: roleVerified,
        position: position
      }
    });
    return success_({ id: String(rows[i][0]), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [nextRole], status: status || String(rows[i][5] || 'ACTIVE'), companyCode: storedCompanyCode, parentCompanyCode: storedParentCode, position: position, department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: roleVerified });
  }
  return error_(404, 'Akun tidak ditemukan.');
}

function updateUserAccess_(userId, payload, actor) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  const auditOut = [];
  let result;
  try {
    result = updateUserAccessCore_(userId, payload, actor, auditOut);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  // Invalidate every previously issued token for this account after the
  // authoritative user row has been committed. A later reactivation must not
  // resurrect sessions issued before the access change.
  if (result && result.success) revokeUserSessions_(userId);

  // Audit logging acquires the same script lock, so it must run after the
  // user-row transaction releases its lock.
  if (result && result.success && auditOut.length) {
    const audit = auditOut[0];
    logAudit_(actor, audit.action, 'users', userId, audit.details);
  }
  return result;
}

function isOversightRole_(user) {
  const roles = user && user.roles || [];
  return roles.some(function(role) { return ['KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'].indexOf(role) >= 0; });
}

function getOversightCompanyCodes_() {
  const allowed = {};
  const sheet = getSheet_('companies');
  const rows = sheet.getDataRange().getValues();
  // Oversight scope follows every active Contractor in the approved master,
  // so onboarding a new contractor never requires a source-code change.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Contractor' && status === 'ACTIVE') allowed[code] = true;
  }
  // Include only active subcontracts whose registered parent is an active oversight root.
  for (let i = 1; i < rows.length; i++) {
    const code = String(rows[i][0] || '').trim().toUpperCase();
    const parent = String(rows[i][3] || '').trim().toUpperCase();
    const role = String(rows[i][2] || '').trim();
    const status = String(rows[i][6] || '').trim().toUpperCase();
    if (code && role === 'Subkon' && status === 'ACTIVE' && allowed[parent]) allowed[code] = true;
  }
  return allowed;
}

function isRecordVisibleToUser_(record, user) {
  if (!record) return false;
  if (isAdminCGG_(user)) return true;
  if (!isCompanyScopedRole_(user)) return false;
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  const recordCompany = String(record.companyCode || record.contractorCode || record.ownerCompanyCode || '').trim().toUpperCase();
  const recordSubkon = String(record.subcontractorCode || record.subkonCode || '').trim().toUpperCase();
  const recordParent = String(record.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) return false;
  const isCggOversight = isOversightRole_(user) && user.roleVerified === true && ownCompany === 'CGG';

  // Disabled or orphaned companies must lose access even if their user account remains active.
  if (!isCggOversight && ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') return false;
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor') return false;
    }
  }

  // Verified CGG oversight roles share one scope: all active Contractors and their active registered Subkon.
  if (isCggOversight) {
    const allowed = getOversightCompanyCodes_();
    return Boolean(allowed[recordCompany] || allowed[recordSubkon] || allowed[recordParent]);
  }
  // Unverified supervisory accounts behave like crew and remain within their own tenant.

  if (parentCompany) return recordCompany === ownCompany || recordSubkon === ownCompany;
  const ownRegistry = findCompanyRegistry_(ownCompany);
  if (ownRegistry && ownRegistry.role === 'Contractor') {
    return recordCompany === ownCompany || recordSubkon === ownCompany || recordParent === ownCompany;
  }
  return recordCompany === ownCompany || recordSubkon === ownCompany;
}

function requiresRoleVerification_(user) {
  const roles = user && user.roles || [];
  const elevatedRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
  return roles.some(function(role) { return elevatedRoles.indexOf(role) !== -1; });
}

function assertVerifiedRole_(user, actionLabel) {
  if (requiresRoleVerification_(user) && user.roleVerified !== true) {
    throw httpError_(403, 'Jabatan belum diverifikasi. Akun hanya dapat menggunakan akses dasar sampai verifikasi disetujui.');
  }
}

function assertTenantOwnershipUnchanged_(existingRecord, requestedPayload, user) {
  if (isAdminCGG_(user)) return;
  const ownershipFields = ['companyCode', 'contractorCode', 'parentCompanyCode', 'subcontractorCode', 'subkonCode', 'ownerCompanyCode'];
  for (let index = 0; index < ownershipFields.length; index++) {
    const field = ownershipFields[index];
    if (!Object.prototype.hasOwnProperty.call(requestedPayload, field)) continue;
    const currentValue = String(existingRecord && existingRecord[field] || '').trim().toUpperCase();
    const requestedValue = String(requestedPayload[field] || '').trim().toUpperCase();
    if (currentValue !== requestedValue) {
      throw httpError_(403, 'Identitas kepemilikan perusahaan pada record tidak dapat diubah melalui proses edit.');
    }
  }
}

function applyRecordScope_(entity, record, user, creating) {
  const roles = user.roles || [];
  if (isAdminCGG_(user)) {
    // Admin CGG has a global administrative role, but new records still need
    // an explicit tenant owner so Drive uploads, PICA validation, and Sheets
    // indexes resolve consistently. Existing record ownership is preserved
    // on UPDATE because this branch only stamps tenant fields on CREATE.
    const adminRecord = Object.assign({}, record);
    if (creating) {
      adminRecord.companyCode = 'CGG';
      adminRecord.parentCompanyCode = '';
      delete adminRecord.contractorCode;
      delete adminRecord.subcontractorCode;
      delete adminRecord.subkonCode;
    }
    return adminRecord;
  }
  if (isReadOnlyController_(user) && user.roleVerified === true) throw httpError_(403, 'Akun pengawas KTT/SPT/SPV/PJO/SPV HSE/Foreman Safety bersifat baca-saja; gunakan alur persetujuan khusus jika tersedia.');
  // Resolve a privileged company role before considering a secondary Employee role.
  // This mirrors the route-level Employee restriction for multi-role accounts.
  const role = isCompanyAdmin_(user) ? 'Company Admin' : String(roles[0] || 'Employee');
  const ownCompany = String(user.companyCode || '').trim().toUpperCase();
  const parentCompany = String(user.parentCompanyCode || '').trim().toUpperCase();
  if (!ownCompany) throw httpError_(403, 'Akun belum dikaitkan ke perusahaan. Hubungi administrator perusahaan.');
  if (ownCompany !== 'CGG') {
    const ownRegistry = findCompanyRegistry_(ownCompany);
    if (!ownRegistry || ownRegistry.status !== 'ACTIVE') throw httpError_(403, 'Perusahaan akun tidak aktif atau tidak terdaftar pada master perusahaan.');
    if (ownRegistry.role === 'Subkon') {
      const parentRegistry = findCompanyRegistry_(ownRegistry.parentCompanyCode);
      if (!parentRegistry || parentRegistry.status !== 'ACTIVE' || parentRegistry.role !== 'Contractor' || String(user.parentCompanyCode || '').trim().toUpperCase() !== String(ownRegistry.parentCompanyCode || '').trim().toUpperCase()) {
        throw httpError_(403, 'Relasi perusahaan induk Subkon tidak aktif atau tidak valid.');
      }
    }
  }
  if (requiresRoleVerification_(user) && user.roleVerified !== true && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Jabatan belum diverifikasi. Akses sementara hanya untuk laporan Inspeksi dan Hazard.');
  if (!isCompanyAdmin_(user) && roles.indexOf('Employee') >= 0 && ['inspections', 'hazards'].indexOf(entity) === -1) throw httpError_(403, 'Akun umum hanya dapat membuat laporan Inspeksi dan Hazard.');
  if (['Company Admin', 'Contractor', 'Subkon', 'Employee', 'Crew', 'Foreman', 'Supervisor', 'Superintendent', 'KTT', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety', 'Safety Officer', 'Paramedis', 'Contractor PIC'].indexOf(role) === -1) throw httpError_(403, 'Akses penulisan data ditolak.');
  const next = Object.assign({}, record);
  if (creating) {
    const targetSubkon = String(next.subcontractorCode || next.subkonCode || '').trim().toUpperCase();
    if (parentCompany) {
      if (targetSubkon && targetSubkon !== ownCompany) throw httpError_(403, 'Subkon hanya dapat membuat data untuk perusahaannya sendiri.');
      next.subcontractorCode = ownCompany;
    } else if (targetSubkon) {
      const subkon = findCompanyRegistry_(targetSubkon);
      if (!subkon || subkon.role !== 'Subkon' || subkon.status !== 'ACTIVE' || subkon.parentCompanyCode !== ownCompany) throw httpError_(403, 'Data hanya dapat ditugaskan ke Subkon aktif yang terdaftar di bawah perusahaan ini.');
    }
    next.companyCode = ownCompany;
    next.contractorCode = parentCompany || ownCompany;
    next.parentCompanyCode = parentCompany;
    return next;
  }
  if (!isRecordVisibleToUser_(next, user)) throw httpError_(403, 'Anda tidak memiliki akses untuk mengubah data ini.');
  return next;
}

function findCompanyUser_(companyCode) {
  const rows = getSheet_('users').getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][9] || '').trim().toUpperCase() === String(companyCode).trim().toUpperCase() && String(rows[i][5] || '') === 'ACTIVE') {
      return { id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Subkon')], status: String(rows[i][5] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || '') };
    }
  }
  return null;
}

// ============================================================
// RESPONSE
// ============================================================

function success_(
  data
) {
  return {
    success:
      true,

    data:
      data,

    message:
      '',

    status:
      200,

    timestamp:
      new Date().toISOString()
  };
}


function error_(
  status,
  message
) {
  return {
    success:
      false,

    data:
      null,

    message:
      message instanceof
      Error
        ? String(
            message.message ||
              message
          )
        : String(
            message ||
              'HDOS request failed'
          ),

    status:
      Number(
        status ||
          500
      ),

    timestamp:
      new Date().toISOString()
  };
}


function respond_(
  body
) {
  return ContentService
    .createTextOutput(
      JSON.stringify(
        body
      )
    )
    .setMimeType(
      ContentService
        .MimeType
        .JSON
    );
}


// ============================================================
// REQUEST BODY
// ============================================================

function parseRequestBody_(
  e
) {
  if (
    !e ||
    !e.postData ||
    !e.postData.contents
  ) {
    return {};
  }

  try {
    const body =
      JSON.parse(
        e.postData.contents
      );

    return isObject_(
      body
    )
      ? body
      : {};
  } catch (err) {
    throw new Error(
      'Payload JSON tidak valid'
    );
  }
}


// ============================================================
// USER FUNCTIONS
// ============================================================

function findUserByEmail_(email) {
  const sheet = getSheet_('users');
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][1] || '').trim().toLowerCase() !== String(email).trim().toLowerCase()) continue;
    return {
      id: String(rows[i][0] || ''), email: String(rows[i][1] || ''), password: String(rows[i][2] || ''),
      displayName: String(rows[i][3] || ''), roles: [String(rows[i][4] || 'Employee')], status: String(rows[i][5] || 'INACTIVE'),
      passwordHash: String(rows[i][6] || ''), passwordSalt: String(rows[i][7] || ''), googleSub: String(rows[i][8] || ''), companyCode: String(rows[i][9] || ''), parentCompanyCode: String(rows[i][10] || ''), position: String(rows[i][11] || ''), department: String(rows[i][12] || ''), section: String(rows[i][13] || ''), roleVerified: String(rows[i][14] || '').toUpperCase() === 'TRUE' || rows[i][14] === true, requestedLevel: String(rows[i][15] || '')
    };
  }
  return null;
}

function requireAuth_(token) {
  if (!token) throw httpError_(401, 'Unauthorized: Token required');
  const properties = PropertiesService.getScriptProperties();
  // Script Properties are the authoritative session registry. Do not fall
  // back to CacheService: a revoked persistent token must never be revived by
  // a stale cache entry.
  const raw = properties.getProperty('session:' + token);
  if (!raw) {
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Unauthorized: Session invalid. Silakan masuk kembali.');
  }
  let session;
  try {
    session = JSON.parse(raw);
  } catch (error) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Data sesi tidak valid. Silakan masuk kembali.');
  }
  const now = Date.now();
  if (!Number.isFinite(Number(session.expiresAt)) || Number(session.expiresAt) <= now) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Sesi telah kedaluwarsa. Silakan masuk kembali.');
  }
  const current = findUserByEmail_(session.email);
  // Bind every session to the immutable user ID captured at issuance. An email
  // address may be changed or reused; an old token must never authenticate a
  // different account that later receives the same email address.
  if (!current || !session.id || String(current.id) !== String(session.id) || current.status !== 'ACTIVE') {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Akun tidak aktif, berubah, atau tidak ditemukan. Silakan masuk kembali.');
  }
  if (!isUserCompanyActive_(current)) {
    properties.deleteProperty('session:' + token);
    CacheService.getScriptCache().remove('session:' + token);
    throw httpError_(401, 'Perusahaan akun tidak aktif atau relasi Contractor induk tidak valid.');
  }
  // Always trust current role/status from the users sheet, not stale client session data.
  return { id: current.id, email: current.email, displayName: current.displayName, roles: current.roles, status: current.status, companyCode: current.companyCode || '', parentCompanyCode: current.parentCompanyCode || '', position: current.position || '', department: current.department || '', section: current.section || '', roleVerified: current.roleVerified === true };
}

function publicUser_(
  user
) {
  return {
    id:
      user.id,

    email:
      user.email,

    displayName:
      user.displayName,

    roles:
      user.roles,
    status:
      user.status,
    companyCode: user.companyCode || '',
    parentCompanyCode: user.parentCompanyCode || '',
    position: user.position || '', department: user.department || '', section: user.section || '', roleVerified: user.roleVerified === true, requestedLevel: user.requestedLevel || ''
  };
}


// ============================================================
// SPREADSHEET FUNCTIONS
// ============================================================

function validateDatabaseSpreadsheet_(spreadsheet) {
  if (!spreadsheet) throw new Error('Spreadsheet database tidak tersedia untuk validasi.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const requiredHeaders = Object.assign({}, ENTITY_SCHEMAS, {
    users: ['id', 'email', 'password', 'displayName', 'role', 'status', 'passwordHash', 'passwordSalt', 'googleSub', 'companyCode', 'parentCompanyCode', 'position', 'department', 'section', 'roleVerified', 'requestedLevel'],
    companies: ['companyCode', 'companyName', 'role', 'parentCompanyCode', 'emailDomains', 'autoProvision', 'status', 'passportStatus', 'picName', 'picContact', 'safetyPassportExpiry']
  });
  const missingSheets = [];
  const invalidSheets = [];
  requiredSheets.forEach(function(name) {
    const sheet = spreadsheet.getSheetByName(name);
    if (!sheet) {
      missingSheets.push(name);
      return;
    }
    const expected = requiredHeaders[name] || [];
    if (expected.length === 0) {
      invalidSheets.push(name);
      return;
    }
    const lastColumn = sheet.getLastColumn();
    const headers = lastColumn > 0
      ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
          return String(value || '').trim();
        })
      : [];
    if (expected.some(function(header) { return headers.indexOf(header) < 0; })) {
      invalidSheets.push(name);
    }
  });
  return {
    valid: missingSheets.length === 0 && invalidSheets.length === 0,
    missingSheets: missingSheets,
    invalidSheets: invalidSheets
  };
}


/**
 * Canonicalize Spreadsheet cell values without losing type information.
 * Date values are compared by epoch; strings, numbers, and booleans remain distinct.
 */
function normalizeDatabaseCellForComparison_(value) {
  if (value instanceof Date) return 'date:' + value.getTime();
  if (value === null || value === undefined) return 'null:';
  return typeof value + ':' + String(value);
}

/**
 * Compare the full copied database snapshot with its source in bounded row chunks.
 * This verifies cell contents as well as sheet dimensions and headers, while avoiding
 * one oversized Spreadsheet read for large operational registers.
 */

/**
 * Verify a full Drive copy of a Spreadsheet without requiring HDOS schema
 * readiness. This is used for the mandatory pre-migration backup so that
 * legacy/missing sheets can be preserved before setup() changes anything.
 */
function compareAllSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const mismatches = [];
  const sourceSheets = sourceSpreadsheet.getSheets();
  const copySheets = copySpreadsheet.getSheets();
  const sourceNames = sourceSheets.map(function(sheet) { return sheet.getName(); }).sort();
  const copyNames = copySheets.map(function(sheet) { return sheet.getName(); }).sort();
  if (JSON.stringify(sourceNames) !== JSON.stringify(copyNames)) {
    return { valid: false, mismatches: ['Daftar nama sheet sumber dan salinan berbeda.'] };
  }
  const chunkSize = 500;
  sourceSheets.forEach(function(sourceSheet) {
    const name = sourceSheet.getName();
    const copySheet = copySpreadsheet.getSheetByName(name);
    const sourceRows = sourceSheet.getLastRow();
    const copyRows = copySheet.getLastRow();
    const sourceColumns = sourceSheet.getLastColumn();
    const copyColumns = copySheet.getLastColumn();
    if (sourceRows !== copyRows || sourceColumns !== copyColumns) {
      mismatches.push(name + ': dimensi sumber ' + sourceRows + 'x' + sourceColumns +
        ', salinan ' + copyRows + 'x' + copyColumns);
      return;
    }
    if (sourceRows === 0 || sourceColumns === 0) return;
    for (let startRow = 1; startRow <= sourceRows; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceRows - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceColumns).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyColumns).getValues();
      let different = false;
      for (let row = 0; row < rowCount && !different; row++) {
        for (let column = 0; column < sourceColumns; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            different = true;
            break;
          }
        }
      }
      if (different) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function compareDatabaseSpreadsheetSnapshots_(sourceSpreadsheet, copySpreadsheet) {
  if (!sourceSpreadsheet || !copySpreadsheet) throw new Error('Spreadsheet sumber dan salinan wajib tersedia.');
  const requiredSheets = CONFIG.SHEETS.concat(['repository']);
  const mismatches = [];
  const chunkSize = 500;
  requiredSheets.forEach(function(name) {
    const sourceSheet = sourceSpreadsheet.getSheetByName(name);
    const copySheet = copySpreadsheet.getSheetByName(name);
    if (!sourceSheet || !copySheet) {
      mismatches.push(name + ': sheet tidak ditemukan');
      return;
    }
    const sourceLastRow = sourceSheet.getLastRow();
    const copyLastRow = copySheet.getLastRow();
    const sourceLastColumn = sourceSheet.getLastColumn();
    const copyLastColumn = copySheet.getLastColumn();
    if (sourceLastRow !== copyLastRow || sourceLastColumn !== copyLastColumn) {
      mismatches.push(name + ': dimensi sumber ' + sourceLastRow + 'x' + sourceLastColumn +
        ', salinan ' + copyLastRow + 'x' + copyLastColumn);
      return;
    }
    if (sourceLastRow === 0 || sourceLastColumn === 0) return;
    const sourceHeaders = sourceSheet.getRange(1, 1, 1, sourceLastColumn).getValues()[0];
    const copyHeaders = copySheet.getRange(1, 1, 1, copyLastColumn).getValues()[0];
    if (sourceHeaders.length !== copyHeaders.length || sourceHeaders.some(function(value, index) {
      return normalizeDatabaseCellForComparison_(value) !== normalizeDatabaseCellForComparison_(copyHeaders[index]);
    })) {
      mismatches.push(name + ': header berbeda');
      return;
    }

    for (let startRow = 2; startRow <= sourceLastRow; startRow += chunkSize) {
      const rowCount = Math.min(chunkSize, sourceLastRow - startRow + 1);
      const sourceValues = sourceSheet.getRange(startRow, 1, rowCount, sourceLastColumn).getValues();
      const copyValues = copySheet.getRange(startRow, 1, rowCount, copyLastColumn).getValues();
      let chunkMismatch = false;
      for (let row = 0; row < rowCount && !chunkMismatch; row++) {
        for (let column = 0; column < sourceLastColumn; column++) {
          if (normalizeDatabaseCellForComparison_(sourceValues[row][column]) !==
              normalizeDatabaseCellForComparison_(copyValues[row][column])) {
            chunkMismatch = true;
            break;
          }
        }
      }
      if (chunkMismatch) {
        mismatches.push(name + ': isi berbeda pada baris ' + startRow + '-' + (startRow + rowCount - 1));
        break;
      }
    }
  });
  return { valid: mismatches.length === 0, mismatches: mismatches };
}

function isAccessibleDatabaseBackupFile_(fileId, backupFolderId) {
  try {
    if (!fileId || !backupFolderId) return false;
    const file = DriveApp.getFileById(String(fileId));
    if (!file || file.getMimeType() !== MimeType.GOOGLE_SHEETS) return false;
    const parents = file.getParents();
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) return true;
    }
  } catch (error) {
    return false;
  }
  return false;
}

function hasRecentSuccessfulDatabaseBackup_(spreadsheet, maxAgeHours, backupFolderId) {
  const sheet = spreadsheet && spreadsheet.getSheetByName('backup_logs');
  if (!sheet) return false;
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const createdAtIndex = headers.indexOf('createdAt');
  const fileIdIndex = headers.indexOf('fileId');
  const statusIndex = headers.indexOf('status');
  if (createdAtIndex < 0 || fileIdIndex < 0 || statusIndex < 0) return false;

  const startRow = Math.max(2, lastRow - 29);
  const rows = sheet.getRange(startRow, 1, lastRow - startRow + 1, lastColumn).getValues();
  const now = Date.now();
  const cutoff = now - Math.max(1, Number(maxAgeHours) || 30) * 60 * 60 * 1000;
  return rows.some(function(row) {
    const timestamp = Date.parse(String(row[createdAtIndex] || ''));
    const fileId = String(row[fileIdIndex] || '').trim();
    return String(row[statusIndex] || '').trim().toUpperCase() === 'SUCCESS' &&
      Number.isFinite(timestamp) && timestamp >= cutoff && timestamp <= now + 5 * 60 * 1000 &&
      isAccessibleDatabaseBackupFile_(fileId, backupFolderId);
  });
}

function getHealthReadiness_() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  const googleOAuthConfigured = Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim());
  if (!spreadsheetId) return error_(503, 'Backend belum siap: Spreadsheet belum dikonfigurasi.');

  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } catch (error) {
    return error_(503, 'Backend belum siap: Spreadsheet tidak dapat diakses.');
  }

  const validation = validateDatabaseSpreadsheet_(spreadsheet);
  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  let backupFolderAccessible = false;
  if (backupFolderId) {
    try {
      const backupFolder = DriveApp.getFolderById(backupFolderId);
      backupFolderAccessible = Boolean(backupFolder && backupFolder.getId() === backupFolderId);
    } catch (backupFolderError) {
      backupFolderAccessible = false;
    }
  }
  let dailyBackupTriggerInstalled = false;
  try {
    dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (triggerError) {
    dailyBackupTriggerInstalled = false;
  }
  const recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  const backupReady = backupFolderAccessible && dailyBackupTriggerInstalled && recentSuccessfulBackup;
  const ready = validation.valid && googleOAuthConfigured && backupReady;
  return success_({
    status: ready ? 'ready' : 'not_ready',
    checks: {
      spreadsheetAccessible: true,
      schemaReady: validation.valid,
      googleOAuthConfigured: googleOAuthConfigured,
      backupFolderAccessible: backupFolderAccessible,
      dailyBackupTriggerInstalled: dailyBackupTriggerInstalled,
      recentSuccessfulBackup: recentSuccessfulBackup,
      backupReady: backupReady,
      missingSheetCount: validation.missingSheets.length,
      invalidSchemaSheetCount: validation.invalidSheets.length
    }
  });
}


/**
 * Read-only administrator diagnostic. Run manually from the Apps Script editor.
 * Reports missing sheet names and readiness flags without exposing IDs, tokens,
 * email domains, or changing the database.
 */

/**
 * One-time administrator workflow for a legacy/incomplete database.
 * Sequence: verified full snapshot -> non-destructive schema reconciliation
 * -> daily backup trigger -> verified post-migration backup -> readiness report.
 * Never clears operational records and never changes registration policy.
 */
function prepareBackendAfterVerifiedBackup() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim();
  if (!spreadsheetId) throw new Error('Isi Script Property HDOS_SPREADSHEET_ID terlebih dahulu.');
  if (!String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()) {
    throw new Error('Isi Script Property GOOGLE_CLIENT_ID sebelum persiapan backend.');
  }

  // The backup routine creates a dedicated folder if none is configured and
  // verifies the entire copied spreadsheet before returning success.
  const preMigrationBackup = createDatabaseBackup();
  if (!preMigrationBackup || preMigrationBackup.success !== true) {
    throw new Error('Backup sebelum migrasi belum terverifikasi; setup dibatalkan.');
  }

  // setup() reconciles sheet/header schemas by field name and preserves
  // unknown columns. It does not clear operational rows or create demo users.
  setup();
  const triggerId = installDailyDatabaseBackupTrigger();

  // Readiness requires a recent successful backup of the post-migration schema.
  const postMigrationBackup = createDatabaseBackup();
  const diagnostic = diagnoseBackendSetup();
  return {
    success: true,
    preMigrationBackup: preMigrationBackup,
    postMigrationBackup: postMigrationBackup,
    dailyBackupTriggerId: triggerId,
    diagnostic: diagnostic,
    note: diagnostic.ready
      ? 'Backend siap menurut pemeriksaan konfigurasi; lanjutkan UAT akun dan modul.'
      : 'Migrasi schema dan backup selesai, tetapi readiness masih memerlukan konfigurasi administrator yang ditampilkan pada diagnostic.'
  };
}

function diagnoseBackendSetup() {
  const properties = PropertiesService.getScriptProperties();
  const report = {
    checkedAt: new Date().toISOString(),
    spreadsheetConfigured: Boolean(String(properties.getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID || '').trim()),
    googleOAuthConfigured: Boolean(String(properties.getProperty('GOOGLE_CLIENT_ID') || '').trim()),
    missingSheets: [],
    invalidSchemaSheets: [],
    backupFolderAccessible: false,
    dailyBackupTriggerInstalled: false,
    recentSuccessfulBackup: false
  };

  let spreadsheet = null;
  try {
    spreadsheet = getSpreadsheet_();
    const validation = validateDatabaseSpreadsheet_(spreadsheet);
    report.spreadsheetAccessible = true;
    report.missingSheets = validation.missingSheets;
    report.invalidSchemaSheets = validation.invalidSheets;
  } catch (error) {
    report.spreadsheetAccessible = false;
    report.spreadsheetError = String(error && error.message || error);
  }

  const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
  if (backupFolderId) {
    try {
      const folder = DriveApp.getFolderById(backupFolderId);
      report.backupFolderAccessible = Boolean(folder && folder.getId() === backupFolderId);
    } catch (error) {
      report.backupFolderAccessible = false;
    }
  }

  try {
    report.dailyBackupTriggerInstalled = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'createDatabaseBackup';
    });
  } catch (error) {
    report.dailyBackupTriggerInstalled = false;
  }

  if (spreadsheet && backupFolderId) {
    report.recentSuccessfulBackup = hasRecentSuccessfulDatabaseBackup_(spreadsheet, 30, backupFolderId);
  }

  report.backupReady = report.backupFolderAccessible &&
    report.dailyBackupTriggerInstalled && report.recentSuccessfulBackup;
  report.schemaReady = report.spreadsheetAccessible &&
    report.missingSheets.length === 0 && report.invalidSchemaSheets.length === 0;
  report.ready = report.schemaReady && report.googleOAuthConfigured && report.backupReady;

  Logger.log('HDOS BACKEND DIAGNOSTIC: ' + JSON.stringify(report, null, 2));
  return report;
}

function getSpreadsheet_() {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty('HDOS_SPREADSHEET_ID') || CONFIG.SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error('Script Property HDOS_SPREADSHEET_ID belum dikonfigurasi.');
  return SpreadsheetApp.openById(spreadsheetId);
}


function getSheet_(
  name
) {
  const spreadsheet = getSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet && ENTITY_SCHEMAS[name]) {
    sheet = spreadsheet.insertSheet(name);
    sheet.getRange(1, 1, 1, ENTITY_SCHEMAS[name].length).setValues([ENTITY_SCHEMAS[name]]);
    sheet.setFrozenRows(1);
  }
  if (!sheet) throw new Error('Sheet tidak ditemukan: ' + name);
  return sheet;
}


// ============================================================
// CRUD — READ ALL
// ============================================================

function readRecentAuditLogs_(limit) {
  const sheet = getSheet_('audit_logs');
  const lastRow = sheet.getLastRow();
  const columnCount = sheet.getLastColumn();
  if (lastRow < 2 || columnCount < 1) return [];
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 500));
  const startRow = Math.max(2, lastRow - safeLimit + 1);
  const values = sheet.getRange(startRow, 1, lastRow - startRow + 1, columnCount).getValues();
  return values.filter(function(row) {
    return row[0] !== '' && row[0] !== null && row[0] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  }).reverse();
}


function readAll_(
  entity
) {
  const sheet = getSheet_(entity);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return [];

  // Read the register in one Spreadsheet request. The former row-by-row
  // getRange calls scaled poorly and could time out as operational records grew.
  const values = sheet.getRange(1, 1, lastRow, columnCount).getValues();
  const headers = values[0].map(function(value) {
    return String(value || '').trim();
  });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');

  // Locate records by the header name, not by column A. Some existing HDOS
  // workbooks have a blank leading column, which otherwise hides every row.
  return values.slice(1).filter(function(row) {
    return row[idIndex] !== '' && row[idIndex] !== null && row[idIndex] !== undefined;
  }).map(function(row) {
    return parseRowValues_(sheet.getName(), headers, row);
  });
}


// ============================================================
// CRUD — READ ONE
// ============================================================

function readOne_(
  entity,
  id
) {
  const sheet =
    getSheet_(
      entity
    );

  const rowNumber =
    findRecordRow_(
      sheet,
      id
    );

  if (!rowNumber) {
    throw httpError_(
      404,
      'Record not found'
    );
  }

  return parseRow_(
    sheet,
    rowNumber
  );
}


// ============================================================
// CRUD — CREATE
// ============================================================

function normalizeCreateValue_(value) {
  if (Array.isArray(value)) return value.map(normalizeCreateValue_);
  if (value && typeof value === 'object') {
    const normalized = {};
    Object.keys(value).sort().forEach(function(key) {
      normalized[key] = normalizeCreateValue_(value[key]);
    });
    return normalized;
  }
  return value;
}

function createPayloadFingerprint_(payload) {
  const canonical = JSON.stringify(normalizeCreateValue_(payload || {}));
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    canonical,
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(digest);
}

function isSameCreatePayload_(existing, payload) {
  // New records retain the original CREATE fingerprint. This remains stable
  // even after later UPDATE operations change the live operational fields.
  if (existing && existing._createFingerprint) {
    return existing._createFingerprint === createPayloadFingerprint_(payload);
  }

  // Backward compatibility for records created before fingerprints existed.
  return Object.keys(payload || {}).every(function(key) {
    return JSON.stringify(normalizeCreateValue_(existing[key])) ===
      JSON.stringify(normalizeCreateValue_(payload[key]));
  });
}

function getExistingRecordForCreate_(sheet, id, user, payload) {
  const rowNumber = findRecordRow_(sheet, id);
  if (!rowNumber) return null;
  const existing = parseRow_(sheet, rowNumber);
  if (!isAdminCGG_(user) && !isRecordVisibleToUser_(existing, user)) {
    throw httpError_(403, 'ID record sudah digunakan di luar cakupan perusahaan Anda.');
  }
  if (payload && !isSameCreatePayload_(existing, payload)) {
    throw httpError_(409, 'ID record sudah pernah digunakan untuk data yang berbeda. Periksa antrean dan buat laporan baru jika memang merupakan kejadian berbeda.');
  }
  return existing;
}

function createRecord_(
  entity,
  payload,
  user
) {
  const sheet =
    getSheet_(
      entity
    );

  const safePayload =
    isObject_(
      payload
    )
      ? payload
      : {};

  const now =
    new Date().toISOString();


  // ----------------------------------------------------------
  // PRESERVE LOCAL ID
  // ----------------------------------------------------------

  const id =
    typeof safePayload.id ===
      'string' &&
    safePayload.id.trim()
      ? safePayload.id.trim()
      : Utilities.getUuid();


  // ----------------------------------------------------------
  // IDEMPOTENCY
  // ----------------------------------------------------------

  const existing = getExistingRecordForCreate_(sheet, id, user, safePayload);
  if (existing) {
    // Complete the CREATE audit if the original request committed its record
    // but failed before the audit append/response completed.
    logAudit_(user, 'CREATE', entity, id, { code: existing.code }, 'CREATE:' + entity + ':' + id);
    return existing;
  }


  // ----------------------------------------------------------
  // TIMESTAMP
  // ----------------------------------------------------------

  const createdAt =
    typeof safePayload.createdAt ===
        'string' &&
      safePayload.createdAt
      ? safePayload.createdAt
      : now;

  const updatedAt =
    typeof safePayload.updatedAt ===
        'string' &&
      safePayload.updatedAt
      ? safePayload.updatedAt
      : now;


  // ----------------------------------------------------------
  // SCHEMA
  // ----------------------------------------------------------

  const headers =
    ENTITY_SCHEMAS[
      entity
    ];

  if (!headers) {
    throw new Error(
      'Schema entity tidak ditemukan: ' +
        entity
    );
  }


  // ----------------------------------------------------------
  // LOCK CONCURRENT CREATE
  // ----------------------------------------------------------

  const lock =
    LockService
      .getScriptLock();

  let item;

  lock.waitLock(
    10000
  );

  try {

    // Recheck after lock to prevent duplicate records and duplicate
    // human-readable codes when two devices create records concurrently.
    const duplicate = getExistingRecordForCreate_(sheet, id, user, safePayload);
    if (duplicate) return duplicate;

    // Allocate a monotonic per-entity/year sequence while holding the
    // Script Lock. The sequence is derived from existing codes, not row
    // positions, so deleting a trailing row cannot recycle an issued code.
    const suppliedCode = typeof safePayload.code === 'string' ? safePayload.code.trim() : '';
    const code = suppliedCode || buildEntityCode_(entity, sheet);
    if (isEntityCodeInUse_(sheet, code)) {
      throw httpError_(409, 'Nomor register ' + code + ' sudah digunakan. Muat ulang data dan coba kembali.');
    }

    // Canonical item is assembled inside the same critical section as
    // the duplicate check and append.
    item = Object.assign({}, safePayload, {
      id: id,
      _createFingerprint: createPayloadFingerprint_(safePayload),
      code: code,
      createdAt: createdAt,
      updatedAt: updatedAt,
      status: safePayload.status || 'OPEN'
    });

    sheet.appendRow(
      buildEntityRow_(
        entity,
        item,
        headers
      )
    );

    SpreadsheetApp.flush();

  } finally {
    lock.releaseLock();
  }


  // ----------------------------------------------------------
  // AUDIT
  // ----------------------------------------------------------

  logAudit_(
    user,
    'CREATE',
    entity,
    id,
    { code: item.code },
    'CREATE:' + entity + ':' + id
  );

  return item;
}


// ============================================================
// CRUD — UPDATE
// ============================================================

function isExpectedPicaStateCurrent_(current, expected) {
  if (!expected) return true;
  const currentStages = current && current.approvalStages || {};
  const expectedStages = expected.approvalStages || {};
  return String(current && current.status || '').toUpperCase() === String(expected.status || '').toUpperCase() &&
    ['foreman', 'spvHse', 'ktt'].every(function(stage) {
      return (currentStages[stage] === true) === (expectedStages[stage] === true);
    });
}

function isExpectedRecordVersionCurrent_(current, expectedUpdatedAt) {
  if (expectedUpdatedAt === null || expectedUpdatedAt === undefined || expectedUpdatedAt === '') return true;
  return String(current && current.updatedAt || '') === String(expectedUpdatedAt);
}

function areUpdateValuesEqual_(left, right) {
  if (left === right) return true;
  if (left === null || right === null || left === undefined || right === undefined) return left === right;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++) {
      if (!areUpdateValuesEqual_(left[index], right[index])) return false;
    }
    return true;
  }
  if (typeof left === 'object' || typeof right === 'object') {
    if (typeof left !== 'object' || typeof right !== 'object') return false;
    // Update payloads may intentionally contain partial nested objects
    // (for example riskMatrix or approvalStages, which the API merges).
    // Treat the payload as applied when every submitted nested key matches
    // the persisted record; unrelated server-side nested keys may remain.
    const expectedKeys = Object.keys(right);
    for (let index = 0; index < expectedKeys.length; index++) {
      const key = expectedKeys[index];
      if (!Object.prototype.hasOwnProperty.call(left, key) ||
          !areUpdateValuesEqual_(left[key], right[key])) return false;
    }
    return true;
  }
  return false;
}

function isUpdatePayloadAlreadyApplied_(current, payload) {
  if (!current || !isObject_(payload)) return false;
  const keys = Object.keys(payload).filter(function(key) {
    // updatedAt is deliberately changed by the server after each successful write.
    return key !== 'updatedAt';
  });
  if (keys.length === 0) return false;
  return keys.every(function(key) {
    return areUpdateValuesEqual_(current[key], payload[key]);
  });
}

function updateRecord_(
  entity,
  id,
  payload,
  user,
  auditDetails,
  expectedPicaState,
  expectedRecordUpdatedAt
) {
  const sheet = getSheet_(entity);
  const headers = ENTITY_SCHEMAS[entity];
  if (!headers) throw new Error('Schema entity tidak ditemukan: ' + entity);
  const safePayload = isObject_(payload) ? payload : {};
  const lock = LockService.getScriptLock();
  let item;
  let replayedUpdate = false;
  let linkedHazardUpdate = null;
  let linkedHazardRollback = null;

  lock.waitLock(10000);
  try {
    const rowNumber = findRecordRow_(sheet, id);
    if (!rowNumber) throw httpError_(404, 'Record not found');
    const old = parseRow_(sheet, rowNumber);

    const recordVersionCurrent = isExpectedRecordVersionCurrent_(old, expectedRecordUpdatedAt);
    replayedUpdate = !recordVersionCurrent && isUpdatePayloadAlreadyApplied_(old, safePayload);

    // A successful update may reach the Spreadsheet while its response is lost.
    // When the same queued payload is replayed against the newer version, accept
    // it as already applied instead of converting a successful write into 409.
    if (replayedUpdate) {
      item = old;
    } else {
      // Reject PICA writes validated against a stale approval state.
      if (entity === 'picas' && !isExpectedPicaStateCurrent_(old, expectedPicaState)) {
        throw httpError_(409, 'PICA telah diperbarui oleh pengguna lain. Muat ulang data sebelum melanjutkan persetujuan.');
      }

      // Reject stale edits for every operational entity, not only PICA approvals.
      if (!recordVersionCurrent) {
        throw httpError_(409, 'Data telah diperbarui oleh pengguna lain. Muat ulang data sebelum menyimpan perubahan.');
      }

      item = Object.assign({}, old, safePayload, {
        id: String(id),
        code: old.code,
        createdAt: old.createdAt,
        updatedAt: new Date().toISOString(),
        // The original CREATE fingerprint is server-owned immutable metadata.
        // Never accept a client-supplied replacement during a later UPDATE.
        _createFingerprint: old._createFingerprint
      });

      if (entity === 'hazards' && safePayload.riskMatrix && isObject_(safePayload.riskMatrix)) {
        item.riskMatrix = Object.assign({}, old.riskMatrix || {}, safePayload.riskMatrix);
      }

      if (entity === 'picas' && safePayload.approvalStages && isObject_(safePayload.approvalStages)) {
        item.approvalStages = Object.assign({}, old.approvalStages || {}, safePayload.approvalStages);
      }

      const oldPicaRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
      try {
        sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
          buildEntityRow_(entity, item, headers)
        ]);
        // A Hazard-origin PICA and its source Hazard form one logical closure.
        // Keep a rollback snapshot so a failed flush cannot leave only one side closed.
        if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
            String(old.status || '').toUpperCase() !== 'CLOSED') {
          linkedHazardRollback = {};
          linkedHazardUpdate = syncHazardClosedFromPica_(item, linkedHazardRollback);
        }
        SpreadsheetApp.flush();
      } catch (writeError) {
        let rollbackError = null;
        try {
          if (linkedHazardRollback && linkedHazardRollback.sheet && linkedHazardRollback.rowNumber &&
              linkedHazardRollback.previousRowValues) {
            linkedHazardRollback.sheet.getRange(
              linkedHazardRollback.rowNumber, 1, 1, linkedHazardRollback.previousRowValues.length
            ).setValues([linkedHazardRollback.previousRowValues]);
          }
          sheet.getRange(rowNumber, 1, 1, headers.length).setValues([oldPicaRowValues]);
          SpreadsheetApp.flush();
        } catch (errorDuringRollback) {
          rollbackError = errorDuringRollback;
        }
        if (rollbackError) {
          throw new Error('Penutupan PICA/Hazard gagal dan rollback tidak tuntas: ' +
            String(rollbackError && rollbackError.message || rollbackError) +
            '. Kesalahan awal: ' + String(writeError && writeError.message || writeError));
        }
        throw writeError;
      }
    }
  } finally {
    lock.releaseLock();
  }

  // Always attempt the same version-scoped audit event, including on replay.
  // If an earlier audit append failed, the retry completes it; if it succeeded,
  // deterministic event identity prevents a duplicate row.
  const updateAuditKey = 'UPDATE:' + entity + ':' + id + ':' + String(item.updatedAt || '');
  logAudit_(user, 'UPDATE', entity, id, auditDetails, updateAuditKey);
  if (entity === 'picas' && String(item.status || '').toUpperCase() === 'CLOSED' &&
      String(item.source || '').trim().toUpperCase() === 'HAZARD') {
    const hazard = linkedHazardUpdate || findLinkedHazardForPica_(item);
    if (hazard) {
      logAudit_(user, 'AUTO_CLOSE_FROM_PICA', 'hazards', hazard.id, {
        hazardCode: hazard.code,
        sourcePicaCode: item.code,
        reason: 'PICA telah ditutup setelah persetujuan Foreman Safety dan SPV HSE.'
      }, 'AUTO_CLOSE_FROM_PICA:' + id + ':' + String(item.updatedAt || ''));
    }
  }
  return item;
}

/**
 * Closes the Hazard register record linked to a successfully closed Hazard-origin PICA.
 * Matching is tenant-scoped and performed while updateRecord_ holds the script lock.
 */
function findLinkedHazardForPica_(pica) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) return null;
  const sheet = getSheet_('hazards');
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() === sourceRefCode &&
        String(hazard.companyCode || '').trim().toUpperCase() === companyCode) return hazard;
  }
  return null;
}

function syncHazardClosedFromPica_(pica, rollbackContext) {
  if (String(pica && pica.source || '').trim().toUpperCase() !== 'HAZARD') return null;
  const sourceRefCode = String(pica.sourceRefCode || '').trim();
  const companyCode = String(pica.companyCode || '').trim().toUpperCase();
  if (!sourceRefCode || !companyCode) throw new Error('Referensi Hazard dan perusahaan pada PICA wajib tersedia untuk penutupan.');

  const sheet = getSheet_('hazards');
  const headers = ENTITY_SCHEMAS.hazards;
  const lastRow = sheet.getLastRow();
  for (let rowNumber = 2; rowNumber <= lastRow; rowNumber++) {
    const hazard = parseRow_(sheet, rowNumber);
    if (String(hazard.code || '').trim() !== sourceRefCode ||
        String(hazard.companyCode || '').trim().toUpperCase() !== companyCode) continue;
    if (String(hazard.status || '').trim().toUpperCase() === 'CLOSED') return null;

    const previousRowValues = sheet.getRange(rowNumber, 1, 1, headers.length).getValues()[0];
    if (rollbackContext) {
      rollbackContext.sheet = sheet;
      rollbackContext.rowNumber = rowNumber;
      rollbackContext.previousRowValues = previousRowValues;
    }
    const updated = Object.assign({}, hazard, {
      status: 'CLOSED',
      updatedAt: new Date().toISOString()
    });
    sheet.getRange(rowNumber, 1, 1, headers.length).setValues([
      buildEntityRow_('hazards', updated, headers)
    ]);
    return updated;
  }
  throw new Error('Hazard sumber ' + sourceRefCode + ' tidak ditemukan pada perusahaan ' + companyCode + '; PICA tidak dapat ditutup.');
}

// ============================================================
// PARSE SHEET ROW
// ============================================================

function parseRowValues_(sheetName, headers, row) {
  const normalized = {};
  headers.forEach(function(header, index) {
    if (header !== 'payload') normalized[header] = row[index];
  });

  let payload = {};
  const payloadIndex = headers.indexOf('payload');
  if (payloadIndex >= 0) {
    try {
      payload = JSON.parse(String(row[payloadIndex] || '{}'));
    } catch (error) {
      payload = {};
    }
  }

  const result = Object.assign({}, payload, normalized);

  if (sheetName === 'hazards') {
    result.riskMatrix = {
      severity: Number(normalized.severity || (payload.riskMatrix && payload.riskMatrix.severity) || 0),
      likelihood: Number(normalized.likelihood || (payload.riskMatrix && payload.riskMatrix.likelihood) || 0),
      score: Number(normalized.riskScore || (payload.riskMatrix && payload.riskMatrix.score) || 0),
      level: String(normalized.riskLevel || (payload.riskMatrix && payload.riskMatrix.level) || '')
    };
  }

  if (sheetName === 'picas') {
    result.approvalStages = {
      foreman: Boolean(normalized.foremanApproval || (payload.approvalStages && payload.approvalStages.foreman)),
      spvHse: Boolean(normalized.spvHseApproval || (payload.approvalStages && payload.approvalStages.spvHse))
    };
  }

  return result;
}

function parseRow_(
  sheet,
  rowNumber
) {
  const columnCount = sheet.getLastColumn();
  if (columnCount < 1) return {};
  const headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0].map(function(value) {
    return String(value || '').trim();
  });
  const row = sheet.getRange(rowNumber, 1, 1, columnCount).getValues()[0];
  return parseRowValues_(sheet.getName(), headers, row);
}


// ============================================================
// BUILD NORMALIZED SHEET ROW
// ============================================================

function buildEntityRow_(
  entity,
  item,
  headers
) {
  return headers.map(
    function(header) {

      // ------------------------------------------------------
      // CANONICAL JSON
      // ------------------------------------------------------

      if (
        header ===
          'payload'
      ) {
        return JSON.stringify(
          item
        );
      }


      // ------------------------------------------------------
      // HAZARD NESTED RISK MATRIX
      // ------------------------------------------------------

      if (
        entity ===
          'hazards' &&
        header ===
          'severity'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'severity'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'likelihood'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'likelihood'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskScore'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'score'
          ],
          ''
        );
      }

      if (
        entity ===
          'hazards' &&
        header ===
          'riskLevel'
      ) {
        return getNestedValue_(
          item,
          [
            'riskMatrix',
            'level'
          ],
          ''
        );
      }


      // ------------------------------------------------------
      // HAZARD AI SUGGESTIONS
      // ------------------------------------------------------

      if (
        header ===
          'aiSuggestions'
      ) {
        const value =
          item.aiSuggestions;

        return Array.isArray(
          value
        )
          ? value.join(
              ' | '
            )
          : String(
              value || ''
            );
      }


      // ------------------------------------------------------
      // PICA NESTED APPROVAL
      // ------------------------------------------------------

      if (
        entity ===
          'picas' &&
        header ===
          'foremanApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'foreman'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'spvHseApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'spvHse'
            ],
            false
          )
        );
      }

      if (
        entity ===
          'picas' &&
        header ===
          'kttApproval'
      ) {
        return Boolean(
          getNestedValue_(
            item,
            [
              'approvalStages',
              'ktt'
            ],
            false
          )
        );
      }


      // ------------------------------------------------------
      // NULL / UNDEFINED
      // ------------------------------------------------------

      const value =
        item[header];

      if (
        value ===
          undefined ||
        value ===
          null
      ) {
        return '';
      }


      // ------------------------------------------------------
      // ARRAY
      // ------------------------------------------------------

      if (
        Array.isArray(
          value
        )
      ) {
        return value.join(
          ' | '
        );
      }


      // ------------------------------------------------------
      // OBJECT
      // ------------------------------------------------------

      if (
        typeof value ===
          'object'
      ) {
        return JSON.stringify(
          value
        );
      }


      return value;
    }
  );
}


// ============================================================
// FIND RECORD BY ID
// ============================================================

function findRecordRow_(
  sheet,
  id
) {
  const lastRow =
    sheet.getLastRow();

  if (
    lastRow < 2
  ) {
    return null;
  }

  const lastColumn = sheet.getLastColumn();
  if (lastColumn < 1) return null;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error('Kolom id tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const ids = sheet.getRange(2, idIndex + 1, lastRow - 1, 1).getValues();

  for (
    let i = 0;
    i < ids.length;
    i++
  ) {
    if (
      String(
        ids[i][0]
      ) ===
      String(id)
    ) {
      return i + 2;
    }
  }

  return null;
}


// ============================================================
// ENTITY CODE
// ============================================================

function getEntityCodePrefix_(entity) {
  const prefixMap = {
    inspections: 'INS',
    hazards: 'HAZ',
    picas: 'PICA',
    incidents: 'INC'
  };
  return prefixMap[entity] || String(entity || '').slice(0, 3).toUpperCase();
}

/**
 * Checks a human-readable code against the entity's code column.
 * Header lookup keeps this safe if columns are reordered or legacy columns exist.
 */
function isEntityCodeInUse_(sheet, code) {
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) return false;
  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const codeIndex = headers.indexOf('code');
  if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
  const values = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
  const normalized = String(code || '').trim().toUpperCase();
  return values.some(function(row) {
    return String(row[0] || '').trim().toUpperCase() === normalized;
  });
}

/**
 * Generates the next numeric sequence for the current year.
 * Existing non-numeric legacy codes remain untouched and are not rewritten.
 */
function buildEntityCode_(entity, sheet) {
  const prefix = getEntityCodePrefix_(entity);
  const year = new Date().getFullYear();
  const expectedStart = prefix + '-' + year + '-';
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  let maxSequence = 0;
  const sequenceProperty = 'HDOS_CODE_SEQUENCE_' + String(entity || '').toUpperCase() + '_' + year;
  const properties = PropertiesService.getScriptProperties();
  const persistedSequence = Number(properties.getProperty(sequenceProperty) || 0);
  if (Number.isFinite(persistedSequence) && persistedSequence > 0) {
    maxSequence = Math.floor(persistedSequence);
  }

  if (lastRow >= 2 && lastColumn >= 1) {
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0]
      .map(function(value) { return String(value || '').trim(); });
    const codeIndex = headers.indexOf('code');
    if (codeIndex < 0) throw new Error('Kolom code tidak ditemukan pada sheet ' + sheet.getName() + '.');
    const codes = sheet.getRange(2, codeIndex + 1, lastRow - 1, 1).getValues();
    codes.forEach(function(row) {
      const existing = String(row[0] || '').trim();
      if (existing.indexOf(expectedStart) !== 0) return;
      const suffix = existing.slice(expectedStart.length);
      if (!/^\d+$/.test(suffix)) return;
      maxSequence = Math.max(maxSequence, Number(suffix));
    });
  }

  let candidate;
  do {
    maxSequence += 1;
    candidate = expectedStart + String(maxSequence).padStart(3, '0');
  } while (isEntityCodeInUse_(sheet, candidate));

  // Persist the high-water mark so a deleted trailing row cannot cause an
  // issued register number to be recycled by a later submission.
  properties.setProperty(sequenceProperty, String(maxSequence));
  return candidate;
}


// ============================================================
// AUDIT TRAIL
// ============================================================

function logAudit_(
  user,
  action,
  entity,
  recordId,
  details,
  idempotencyKey
) {
  const sheet = getSheet_('audit_logs');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // Deterministic event IDs make audit writes safely replayable after a
    // committed operational write whose audit append or HTTP response failed.
    const id = idempotencyKey
      ? 'AUDIT-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(
          Utilities.DigestAlgorithm.SHA_256,
          String(idempotencyKey),
          Utilities.Charset.UTF_8
        )).replace(/=+$/g, '').slice(0, 32)
      : Utilities.getUuid();
    if (idempotencyKey && findRecordRow_(sheet, id)) return;
    const now = new Date().toISOString();
    // Timestamp + UUID fragment prevents audit-code reuse if rows are
    // removed and remains unique under concurrent writes protected by this lock.
    const code = 'AUD-' + new Date().getFullYear() + '-' +
      Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Makassar', 'yyyyMMdd-HHmmss') +
      '-' + id.replace(/-/g, '').slice(0, 8).toUpperCase();
    const auditPayload = {
      action: action,
      entity: entity,
      recordId: recordId,
      userId: user.id,
      email: user.email,
      roles: user.roles || [],
      timestamp: now,
      details: details || {}
    };
    sheet.appendRow([
      id,
      code,
      JSON.stringify(auditPayload),
      'RECORDED',
      now,
      now
    ]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}


// ============================================================
// UTILITIES
// ============================================================

function getNestedValue_(
  object,
  path,
  fallback
) {
  let current =
    object;

  for (
    let i = 0;
    i < path.length;
    i++
  ) {
    if (
      current ===
        null ||
      current ===
        undefined
    ) {
      return fallback;
    }

    current =
      current[
        path[i]
      ];
  }

  return (
    current ===
        undefined ||
      current ===
        null
  )
    ? fallback
    : current;
}


function parseJSON_(
  text
) {
  try {
    return typeof text ===
      'string'
      ? JSON.parse(
          text
        )
      : (
          text || {}
        );
  } catch (err) {
    return {};
  }
}


function isObject_(
  value
) {
  return (
    value !==
      null &&
    typeof value ===
      'object' &&
    !Array.isArray(
      value
    )
  );
}


function httpError_(
  status,
  message
) {
  const err =
    new Error(
      message
    );

  err.status =
    Number(
      status
    );

  return err;
}


function getErrorStatus_(
  err
) {
  return (
    err &&
    Number(
      err.status
    )
  ) || 500;
}
/**
 * Run manually ONLY after making a Spreadsheet backup.
 * Clears operational/demo rows while preserving headers, users, and audit history.
 * This helper is intentionally not called by setup() or by web requests.
 */
function clearOperationalDataForCleanStart() {
  const confirmation = PropertiesService.getScriptProperties().getProperty('CONFIRM_CLEAN_START');
  if (confirmation !== 'DELETE_HDOS_OPERATIONAL_DATA') {
    throw new Error('Untuk mengonfirmasi penghapusan, set Script Property CONFIRM_CLEAN_START=DELETE_HDOS_OPERATIONAL_DATA setelah membuat backup.');
  }
  const ss = getSpreadsheet_();
  const sheetNames = ['inspections', 'hazards', 'picas', 'incidents', 'repository', 'form-definition', 'contractor', 'maps', 'photos', 'inspection-draft'];
  const result = [];
  sheetNames.forEach(function(name) {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    if (lastRow > 1 && lastColumn > 0) {
      sheet.getRange(2, 1, lastRow - 1, lastColumn).clearContent();
      result.push(name + ': ' + (lastRow - 1) + ' baris dihapus');
    } else {
      result.push(name + ': kosong');
    }
  });
  PropertiesService.getScriptProperties().deleteProperty('CONFIRM_CLEAN_START');
  Logger.log('Pembersihan data operasional selesai. Akun users dan audit_logs dipertahankan. ' + result.join(' | '));
  return result;
}


/**
 * Create a full Google Drive copy of the central HDOS Spreadsheet.
 * Run manually for an immediate backup, or install the daily trigger below.
 */
function createDatabaseBackup() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let logSheet = null;
  const backupId = Utilities.getUuid();
  const createdAt = new Date().toISOString();
  let fileName = '';
  try {
    const spreadsheet = getSpreadsheet_();
    const properties = PropertiesService.getScriptProperties();
    const configuredFolderId = properties.getProperty('HDOS_BACKUP_FOLDER_ID');
    let folder;
    if (configuredFolderId) {
      folder = DriveApp.getFolderById(configuredFolderId);
    } else {
      folder = DriveApp.createFolder('CGG HDOS Database Backups');
      properties.setProperty('HDOS_BACKUP_FOLDER_ID', folder.getId());
    }

    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    fileName = 'CGG_HDOS_DB_BACKUP_' + timestamp;
    logSheet = getSheet_('backup_logs');

    const backupFile = DriveApp.getFileById(spreadsheet.getId()).makeCopy(fileName, folder);
    // Confirm the Drive copy is readable before recording a successful backup.
    const verifiedBackup = DriveApp.getFileById(backupFile.getId());
    if (!verifiedBackup || verifiedBackup.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan backup tidak dapat diverifikasi sebagai Google Spreadsheet.');
    }
    // Verify that the copied spreadsheet opens and retains every required HDOS
    // sheet/header before logging the backup as successful.
    const backupSpreadsheet = SpreadsheetApp.openById(verifiedBackup.getId());
    // This is deliberately a pre-migration snapshot: do not require the live
    // database schema to be ready before allowing a backup. Compare every
    // existing source sheet and every populated cell so legacy/incomplete
    // schemas can still be safely backed up before setup() reconciles headers.
    const snapshotComparison = compareAllSpreadsheetSnapshots_(spreadsheet, backupSpreadsheet);
    if (!snapshotComparison.valid) throw new Error('Salinan backup berbeda dari sumber: ' + snapshotComparison.mismatches.join('; '));

    logSheet.appendRow([backupId, createdAt, verifiedBackup.getId(), verifiedBackup.getName(), 'SUCCESS', 'SCRIPT', 'Database Spreadsheet berhasil dicadangkan dan diverifikasi di Google Drive.']);
    SpreadsheetApp.flush();
    Logger.log('Backup HDOS berhasil dan terverifikasi: ' + verifiedBackup.getId());
    return { success: true, fileId: verifiedBackup.getId(), fileName: verifiedBackup.getName(), createdAt: createdAt };
  } catch (error) {
    if (!logSheet) {
      try { logSheet = getSheet_('backup_logs'); } catch (logSheetError) { /* preserve original backup error */ }
    }
    if (logSheet) {
      try {
        logSheet.appendRow([backupId, createdAt, '', fileName, 'FAILED', 'SCRIPT', String(error && error.message || error)]);
        SpreadsheetApp.flush();
      } catch (loggingError) {
        Logger.log('Gagal mencatat kegagalan backup: ' + String(loggingError && loggingError.message || loggingError));
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Create a non-destructive recovery copy from a verified HDOS backup.
 * This function never changes HDOS_SPREADSHEET_ID or overwrites the live database.
 * Run manually from the Apps Script editor as the authorized database owner.
 *
 * @param {string} backupFileId Google Drive ID returned by createDatabaseBackup().
 * @return {{success:boolean,fileId:string,fileName:string,url:string}}
 */
function createDatabaseRecoveryCopy(backupFileId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let recoveryFile = null;
  try {
    const sourceId = String(backupFileId || '').trim();
    if (!sourceId) throw new Error('ID file backup wajib diisi.');
    const properties = PropertiesService.getScriptProperties();
    const backupFolderId = String(properties.getProperty('HDOS_BACKUP_FOLDER_ID') || '').trim();
    if (!backupFolderId) throw new Error('Folder backup belum dikonfigurasi.');

    const sourceFile = DriveApp.getFileById(sourceId);
    if (sourceFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('File sumber bukan Google Spreadsheet.');
    }
    if (sourceFile.getName().indexOf('CGG_HDOS_DB_BACKUP_') !== 0) {
      throw new Error('File sumber bukan backup HDOS yang dikenali.');
    }
    const parents = sourceFile.getParents();
    let belongsToBackupFolder = false;
    while (parents.hasNext()) {
      if (parents.next().getId() === backupFolderId) {
        belongsToBackupFolder = true;
        break;
      }
    }
    if (!belongsToBackupFolder) {
      throw new Error('File sumber tidak berada di folder backup HDOS yang dikonfigurasi.');
    }

    const folder = DriveApp.getFolderById(backupFolderId);
    const timeZone = Session.getScriptTimeZone() || 'Asia/Makassar';
    const timestamp = Utilities.formatDate(new Date(), timeZone, 'yyyyMMdd_HHmmss_SSS');
    const recoveryName = 'CGG_HDOS_RECOVERY_COPY_' + timestamp;
    recoveryFile = sourceFile.makeCopy(recoveryName, folder);
    if (recoveryFile.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('Salinan pemulihan bukan Google Spreadsheet.');
    }

    const recoveredSpreadsheet = SpreadsheetApp.openById(recoveryFile.getId());
    const recoveryValidation = validateDatabaseSpreadsheet_(recoveredSpreadsheet);
    if (!recoveryValidation.valid) {
      throw new Error('Validasi salinan pemulihan gagal. Sheet hilang: ' + recoveryValidation.missingSheets.join(', ') + '; skema tidak valid: ' + recoveryValidation.invalidSheets.join(', ') + '.');
    }
    const recoveryComparison = compareDatabaseSpreadsheetSnapshots_(SpreadsheetApp.openById(sourceId), recoveredSpreadsheet);
    if (!recoveryComparison.valid) throw new Error('Salinan pemulihan berbeda dari backup sumber: ' + recoveryComparison.mismatches.join('; '));

    const logSheet = getSheet_('backup_logs');
    logSheet.appendRow([Utilities.getUuid(), new Date().toISOString(), recoveryFile.getId(), recoveryName, 'RECOVERY_COPY_VERIFIED', 'SCRIPT', 'Salinan pemulihan diverifikasi; database aktif tidak diubah. Sumber backup: ' + sourceId]);
    SpreadsheetApp.flush();
    return {
      success: true,
      fileId: recoveryFile.getId(),
      fileName: recoveryName,
      url: 'https://docs.google.com/spreadsheets/d/' + recoveryFile.getId() + '/edit',
      liveDatabaseChanged: false
    };
  } catch (error) {
    if (recoveryFile) {
      try { recoveryFile.setTrashed(true); } catch (cleanupError) {
        Logger.log('Salinan pemulihan gagal divalidasi dan tidak dapat dipindahkan ke sampah: ' + recoveryFile.getId());
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Install or replace the daily 02:00 backup trigger.
 * The hour uses the Apps Script project's configured timezone.
 */
function installDailyDatabaseBackupTrigger() {
  const handler = 'createDatabaseBackup';
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === handler) ScriptApp.deleteTrigger(trigger);
  });
  const trigger = ScriptApp.newTrigger(handler).timeBased().everyDays(1).atHour(2).create();
  Logger.log('Backup harian HDOS terpasang pada pukul 02:00 timezone project. Trigger: ' + trigger.getUniqueId());
  return trigger.getUniqueId();
}

/**
 * Jalankan fungsi ini secara manual dari editor Apps Script satu kali
 * untuk memunculkan dialog otorisasi Google Drive bagi pemilik/deployer script.
 */
function authorizeRepositoryDriveAccess() {
  var folderName = 'CGG HDOS Repository';
  var folders = DriveApp.getFoldersByName(folderName);
  var props = PropertiesService.getScriptProperties();
  var configuredId = props.getProperty('HDOS_REPOSITORY_FOLDER_ID');
  if (configuredId) {
    var configuredFolder = DriveApp.getFolderById(configuredId);
    Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + configuredFolder.getId());
    return configuredFolder.getId();
  }
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
  props.setProperty('HDOS_REPOSITORY_FOLDER_ID', folder.getId());
  Logger.log('Otorisasi Drive berhasil. Folder Repository: ' + folder.getId());
  return folder.getId();
}