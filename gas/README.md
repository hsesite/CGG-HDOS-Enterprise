# Google Apps Script backend

`Code.gs` is the version-controlled source for the HDOS Google Apps Script Web App. It is separate from the React/GitHub Pages deployment: merging this file into `main` does **not** update an already-deployed Apps Script Web App.

## Required Script Properties

Configure these in **Apps Script → Project Settings → Script Properties** before deployment:

- `HDOS_SPREADSHEET_ID`: ID of the production or test Google Spreadsheet used by this deployment.
- `GOOGLE_CLIENT_ID`: OAuth Web Client ID used by Google Sign-In; must match the frontend `VITE_GOOGLE_CLIENT_ID`.
- `HDOS_REPOSITORY_FOLDER_ID`: optional Google Drive folder ID for controlled Repository documents. If absent, the script creates a folder on first upload/authorization.

All Google-verified email domains may register by selecting an active company; the initial role is `Employee`. Company access and role permissions are enforced server-side, not by email domain. Legacy `CGG_EMAIL_DOMAINS` and `CGG_ALLOWED_EMAILS` properties are not required and are not used by the current source.

Never commit Spreadsheet IDs, OAuth secrets, session tokens, passwords, or production data to this public repository. Use separate test and production Script Properties and spreadsheets.

## Database backup and recovery

- Jalankan `createDatabaseBackup()` secara manual satu kali untuk menguji otorisasi Drive; setelah berhasil, pasang jadwal dengan `installDailyDatabaseBackupTrigger()`.
- Pemulihan dilakukan secara non-destruktif melalui `createDatabaseRecoveryCopy(backupFileId)`. Fungsi ini hanya menerima file Google Spreadsheet bernama backup HDOS yang berada di folder backup terkonfigurasi, membuat salinan terpisah, lalu memvalidasi sheet dan header wajib.
- Salinan pemulihan yang gagal validasi akan dipindahkan ke sampah jika izin Drive memungkinkan. Keberhasilan dicatat pada `backup_logs` dengan status `RECOVERY_COPY_VERIFIED`.
- Fungsi pemulihan tidak mengubah `HDOS_SPREADSHEET_ID`, tidak menimpa database aktif, dan harus dijalankan manual oleh pemilik/deployer Apps Script. Setelah salinan tervalidasi, pemeriksaan isi data dan keputusan cutover tetap memerlukan persetujuan administrator.

## Health checks

- `GET /api/health/live` confirms the Apps Script Web App is responding.
- `GET /api/health/ready` confirms the configured Spreadsheet is accessible, every required sheet exists, and each sheet contains its mandatory header columns. It also checks that Google OAuth is configured and that the backup folder, daily trigger, and recent successful backup are ready.
- Schema validation is read-only: it checks required headers by name and allows additional legacy/custom columns. It does not expose sheet names, header values, or configuration secrets in the response; only aggregate missing-sheet and invalid-schema counts are returned.
- Readiness returns HTTP-style status 503 when the Spreadsheet is missing or inaccessible. A successful response with `status: "not_ready"` means one or more required sheets, required columns, or authentication settings still need setup.
- The readiness response exposes configuration status only; it never returns Spreadsheet IDs, OAuth Client IDs, or allowlisted email addresses.

## Deployment checklist

1. Back up the target Spreadsheet and Apps Script project.
2. Configure the Script Properties above, using a non-production spreadsheet for acceptance tests.
3. Replace the Apps Script project's `Code.gs` with this file.
4. Run `setup()` once and authorize requested Spreadsheet/Drive scopes. This creates `document_register` and `document_register_history` in addition to operational sheets.
5. Run `backfillDocumentAuditRegister()` first to reconcile existing Repository metadata into the canonical register and department tabs.
6. Run `importLegacyWorkbookRegistersToCanonical()` once to import historical rows from the existing workbook tabs into `document_register`. It does not edit or delete source rows; it skips duplicate number/title/revision records and records each import in `document_register_history`.
7. Review `document_register` rows marked `INCOMPLETE` or `PENDING_VERIFICATION`; legacy rows remain `INCOMPLETE` until their original files and approval evidence are linked and verified. Missing metadata is deliberately flagged rather than guessed.
7. Run `authorizeRepositoryDriveAccess()` if Repository upload/download is enabled.
8. Deploy as a **new version** of the Web App with the approved access policy.
9. Point the test frontend's `VITE_GAS_URL` to the deployed test Web App.
10. Run the role, tenant-scope, CRUD, Repository, Google Sign-In, and offline-sync acceptance tests before promoting the same source to production.
11. Verify the live Web App URL and version; GitHub Pages deployment alone does not deploy this backend.

## Authorization changes in this revision

- Elevated roles start with `roleVerified=false`; Admin CGG must explicitly verify them.
- `Superintendent`, `Supervisor`, and `Foreman` are accepted consistently by account creation and role update routes.
- PJO, SPV HSE, and Foreman Safety cannot create operational records; their permitted PICA approval/closure flow remains separate.
- Spreadsheet selection comes from the `HDOS_SPREADSHEET_ID` Script Property rather than a hardcoded production ID.

Run local authorization checks with `npm run test:gas`.


## Browser session storage

- Token API dan cache profil pengguna disimpan di `sessionStorage`, bukan `localStorage`, sehingga kredensial browser dibatasi pada sesi tab aktif.
- Masa berlaku otoritatif tetap diperiksa backend melalui registri sesi Script Properties dan `SESSION_TTL`; penyimpanan browser bukan pengganti validasi server.
- Setelah perubahan ini, pengguna perlu login kembali pada tab yang belum memiliki token sesi.
