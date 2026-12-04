# HDOS Production UAT Checklist

Status: deployment URL received from operator; live runtime validation pending. Source-level CI and tests are separate from live Google Apps Script UAT.
Scope: live Google Apps Script Web App, central Google Spreadsheet, Google Drive photo/repository/backup folders, and representative user accounts.

> A green GitHub Actions workflow validates source code, automated tests, and the GitHub Pages build. It does not prove that the live Apps Script deployment, Spreadsheet permissions, Drive folders, OAuth configuration, or real user workflows are correct. Do not approve production until every critical test below has recorded evidence.

Last known live baseline (2026-11-21): `health/live` smoke check passed, but `health/ready` was not READY (2 missing sheets, 2 invalid schemas, CGG registration policy false, and backup folder/daily trigger/recent successful backup unavailable). No dedicated UAT account set was configured at that time. This is historical evidence only; re-run against the current deployment before sign-off.

## 1. Deployment and central database

- [ ] Run `npm run uat:live` using the supplied `/exec` deployment URL and dedicated UAT account(s); retain the sanitized `UAT_RESULT_JSON` output.
- [ ] Configure GitHub Actions secret `HDOS_UAT_ACCOUNTS_JSON` with dedicated test accounts for each required role; never use production operator credentials.
- [ ] Run the `Live GAS UAT` workflow manually; it must fail closed unless `health/ready=ready` and dedicated account checks are configured and successful.
- [ ] Confirm the live `health/live` version equals the deployed `gas/Code.gs` release identifier (`C-1E-E` at the current source revision).

- [ ] Confirm the deployed Apps Script version is the same source revision as the release commit in GitHub.
- [ ] Confirm the Web App deployment URL used by the frontend points to the intended Apps Script project.
- [ ] Confirm Script Properties: `HDOS_SPREADSHEET_ID`, `GOOGLE_CLIENT_ID`, `CGG_EMAIL_DOMAINS` or `CGG_ALLOWED_EMAILS`, `HDOS_BACKUP_FOLDER_ID`.
- [ ] Confirm the executing identity can read/write the central Spreadsheet and required Drive folders.
- [ ] Open `/api/health/ready`; require `status=ready`, all schema checks, OAuth/registration policy, backup folder, daily trigger, and recent successful backup.
- [ ] Confirm required sheets and headers exist; record missing/invalid schema counts as zero.
- [ ] Create one approved test record, verify its row and audit entry in the central Spreadsheet, then verify the API returns the same record.
- [ ] Confirm no production data is written to a test Spreadsheet and no test data is written to production.

## 2. Tenant isolation and role access

Use separate, real test accounts for CGG Admin, CGG KTT/SPT/SPV/Foreman Safety/SPV HSE, Contractor Admin/PIC, Subkon PIC, and Employee. Record the company code and verified role for each account.

- [ ] CGG Admin can access the authorized enterprise-wide operational scope and company master.
- [ ] Verified CGG oversight roles can read active Contractor/Subkon operational records only; they cannot write operational records unless a specific workflow grants it.
- [ ] Project Manager is limited to the backend-authorized scope; a frontend label must not grant cross-company data.
- [ ] Contractor account sees its own records and only its registered active Subkon records.
- [ ] Subkon account sees only its own tenant records, not parent Contractor or sibling Subkon records.
- [ ] Employee can submit only permitted operational reports and cannot access PICA monitoring, administrative writes, or another tenant's records.
- [ ] Multi-role Employee + Company Admin account is evaluated as Company Admin within its own company; Employee-only account remains restricted.
- [ ] Multi-role Employee + Admin CGG account retains CGG administration; no secondary role downgrades the primary privileged authority.
- [ ] Inactive/suspended company accounts and orphaned Subkon accounts cannot read or create operational records.
- [ ] Direct API GET-one, GET-all, PATCH, DELETE, and file-preview attempts across tenant boundaries return denied/not found as appropriate.
- [ ] Changing a user's company, role, or verification status revokes/refreshes existing sessions and does not reveal stale cached records.

## 3. Inspection and Hazard evidence

- [ ] Submit an Inspection with a valid photo while online; verify metadata and image are saved in the correct tenant Drive folder.
- [ ] Submit an Inspection while offline; verify the local record, Blob, and queue entry persist together.
- [ ] Reconnect; verify photo upload happens before record creation and the queue is acknowledged exactly once.
- [ ] Submit an Inspection with a FAIL finding; verify department, PIC name, active PIC email, and target date are mandatory.
- [ ] Submit a Hazard with photo and assigned PIC; verify generated PICA is assigned to the active PIC in the same tenant.
- [ ] Attempt missing, unsupported, oversized, or foreign-tenant photo evidence; require rejection.
- [ ] Repeat the same submit action rapidly; verify no duplicate record or duplicate upload is created.

## 4. PICA lifecycle

- [ ] Assigned PIC sees only PICA assigned to their account and can submit corrective action/evidence.
- [ ] Foreman Safety validates first; SPV HSE validates second; reversed or skipped stages are rejected.
- [ ] Normal final closure is performed by verified SPV HSE after Foreman Safety and SPV HSE approvals are complete.
- [ ] Admin CGG can close a PICA only after the assigned PIC submits it to `WAITING_HSE`, even when the normal approval stages are incomplete; verify `adminOverride`, actor, role, and timestamp are recorded in the audit trail.
- [ ] Company Admin and other non-authorized roles cannot use the Admin CGG override.
- [ ] Rejection/return requires a reason and returns the item to the assigned PIC.
- [ ] Closing a Hazard-origin PICA closes only its matching Hazard in the same tenant.
- [ ] Simulate a failed Spreadsheet flush in test environment; verify PICA and linked Hazard roll back together.
- [ ] Closed PICA leaves the active worklist but remains available in history/audit.

## 5. Incident workflow
- [ ] New incident creation ignores forged client-supplied investigator, reviewer, closer, PIC-account, and HSE-verification metadata; server marks the record PER_ITEM_V1 and initializes it in INVESTIGATING.
- [ ] Investigation cannot be reviewed until each corrective-action item has its own description, named PIC, valid PIC email, and target date.
- [ ] New PER_ITEM_V1 incidents cannot use legacy package-level PIC fields to bypass the requirement for at least one per-item action.
- [ ] Each corrective-action PIC account is ACTIVE, belongs to the incident tenant, and is stored on that item by immutable user ID.
- [ ] Assigned PIC can update only their own item to IN_PROGRESS / COMPLETED and submit evidence; they cannot change assignment or HSE verification metadata.
- [ ] Each item can attach an optional JPG/PNG/WEBP photo up to 5 MB; offline upload persists the Blob and queue entry, then uploads to the incident tenant's configured Drive photo folder.
- [ ] A lost upload/API response retries idempotently without creating duplicate Drive photos; local photo bytes are removed only after the incident update is acknowledged.
- [ ] Backend rejects a photo file ID/URL from another tenant folder, mismatched URL, unsupported MIME, or incomplete photo reference pair.
- [ ] HSE verification retains existing item photo metadata and cannot replace or remove the PIC's photo evidence.
- [ ] Impossible calendar dates (e.g. 31 February), mismatched action descriptions/item counts, duplicate item IDs, and more than 100 items are rejected.
- [ ] Verified independent Foreman Safety/SPV HSE can verify effectiveness one completed item at a time; verifier identity and timestamp are stamped per item.
- [ ] KTT/Admin CGG closure is rejected while any corrective-action item lacks completion evidence or independent HSE effectiveness verification.
- [ ] A PIC cannot alter any completed or HSE-verified item; HSE approval remains bound to the exact evidence snapshot.
- [ ] After review, only verified Foreman Safety/SPV HSE who did not investigate the same incident can verify a completed item.
- [ ] The original unique action-item ID set remains unchanged after review; API rejects add/delete/replace/duplicate attempts.
- [ ] Audit retains status transitions and item-level PIC, target date, text/photo evidence, effectiveness notes, verifier identity, and timestamp.
- [ ] Legacy incidents without per-item data remain on the legacy package-level compatibility path; newly investigated incidents use per-item tracking.
- [ ] Existing REVIEWED_KTT legacy incidents still show package-level PIC progress, evidence submission, and HSE effectiveness verification controls.
- [ ] If a legacy PIC has no immutable user ID, only Admin CGG can reconcile the PIC using an ACTIVE account from the incident's own tenant; server stamps and audits the reconciler identity/time.
- [ ] A reconciled legacy PIC can submit evidence only after server sync confirms the immutable user ID; cross-tenant or inactive accounts are rejected.

- [ ] Eligible roles can submit an incident; ineligible and unverified elevated roles cannot.
- [ ] Verified Foreman Safety/SPV HSE can complete investigation fields through the Incident-specific local and backend authorization paths.
- [ ] Verified KTT/SPT/SPV can review only after mandatory investigation fields are present; unverified accounts are rejected.
- [ ] Admin CGG retains the explicitly authorized Incident review/closure authority without granting that authority to Company Admin.
- [ ] Reviewer role can review only after mandatory investigation fields are present.
- [ ] Only the authorized closer can close the incident.
- [ ] Every state transition records actor, role, timestamp, and audit event.
- [ ] Verify a second tenant cannot read or modify the incident.

## 6. Offline/online sync and conflict handling

- [ ] Create multiple records offline, including Inspection/Hazard photo and PICA updates; close/reopen the browser and verify queue persistence.
- [ ] Reconnect on a slow/unstable connection; verify retryable network/5xx/429 errors retry with backoff.
- [ ] Verify 4xx validation/permission errors are held for manual correction and are not retried indefinitely.
- [ ] Simulate a lost response after a cloud commit; replay must be idempotent and must not duplicate the record or audit event.
- [ ] Update the same record on two devices; stale version must enter CONFLICT and preserve both server snapshot and local payload.
- [ ] Resolve conflict; verify the revised payload is tenant-bound and dependent queue operations resume in order.
- [ ] Open two tabs and verify the same queue item is not concurrently replayed.
- [ ] Switch accounts/tenants during pending sync; verify old queue items never replay under the new identity.
- [ ] Confirm a failed local acknowledgement does not remove the queue item or local evidence.

## 7. Backup and recovery

- [ ] Create the first central Spreadsheet backup using `createDatabaseBackup()`.
- [ ] Verify backup file is a Google Spreadsheet in the configured Drive folder and has a SUCCESS row in `backup_logs`.
- [ ] Run `installDailyDatabaseBackupTrigger()`; verify exactly one daily trigger exists.
- [ ] Confirm readiness rejects missing, stale, failed, inaccessible, wrong-folder, or non-Spreadsheet backup files.
- [ ] Run `createDatabaseRecoveryCopy(backupFileId)` against a known backup; verify the isolated copy's required sheets, headers, dimensions, and cell contents.
- [ ] Do not replace the live database during this test. A production cutover requires a separate approved maintenance window and rollback plan.
- [ ] Export local device backup containing photos/queue; restore it on the same account/tenant and verify Blob evidence and queue references.
- [ ] Attempt restore using another account, another tenant, altered checksum, duplicate IDs, missing attachment references, or unsupported MIME; require rejection without partial writes.

## 8. Acceptance and evidence

For each test record: tester, account role/company, timestamp, expected result, actual result, screenshot or redacted evidence, API response/status, and pass/fail.

Release blockers:
- Any cross-tenant read/write or file access.
- Any unauthorized approval/closure.
- Any lost or duplicated operational record/photo during offline replay.
- Any backup marked successful when its copy cannot be opened or verified.
- Any failed restore that partially overwrites local data.
- Any critical API or PWA error preventing operational reporting.

Production approval requires all critical cases to pass, no unresolved critical/high defects, a verified recent central backup, a tested recovery copy, and sign-off from the authorized CGG operational/HSE owner.
