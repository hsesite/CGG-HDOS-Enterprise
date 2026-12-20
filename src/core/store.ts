import type { Inspection, Hazard, PICA, Incident, DocumentItem, ContractorPassport, MiningLocationGIS, AppWindow, WindowId, FormDefinition } from './types';
import { hdosDB } from './db';
import { hdosEvents } from './events';
import { hdosSync } from './sync';
import { hdosAuth } from './auth';
import { AuthState } from './auth-state';
import { hseApi } from './api';
import { useState, useEffect } from 'react';

function isLocalRecordVisible(
  record: Record<string, unknown>,
  user: ReturnType<typeof AuthState.getUser>,
  allowedCompanyCodes: ReadonlySet<string> = new Set<string>(),
): boolean {
  if (!user) return false;
  const roles = user.roles || [];
  if (roles.includes('Admin CGG')) return true;
  // Match the GAS contract: approved/effective SOPs are controlled shared references
  // and must survive the client-side tenant filter on every device and account.
  if (String(record.category || '').trim().toUpperCase() === 'SOP' &&
      ['APPROVED', 'EFFECTIVE'].includes(String(record.status || '').trim().toUpperCase())) return true;
  const isHSEWide = String(user.department || '').trim().toLowerCase() === 'hse' || (user.roleVerified === true && roles.some(role => ['Foreman Safety', 'SPV HSE'].includes(role)));
  if (!isHSEWide && (record.picDepartment !== undefined || record.department !== undefined)) {
    const userDepartment = String(user.department || '').trim().toLowerCase();
    const recordDepartment = String(record.picDepartment || record.department || '').trim().toLowerCase();
    if (!userDepartment || !recordDepartment || userDepartment !== recordDepartment) return false;
  }
  const own = getUserCompanyCode(user);
  if (!own) return false;
  const company = String(record.companyCode || record.contractorCode || record.ownerCompanyCode || '').trim().toUpperCase();
  const subkon = String(record.subcontractorCode || record.subkonCode || '').trim().toUpperCase();
  const parent = String(record.parentCompanyCode || '').trim().toUpperCase();

  // Match the backend's approved, active Contractor/Subkon scope. The master
  // is supplied by the central company register; never hard-code tenant IDs.
  const oversightRoles = ['KTT', 'SPT', 'SPV', 'PJO', 'SPV HSE', 'Foreman Safety'];
  if (own === 'CGG' && user.roleVerified === true && oversightRoles.some(role => roles.includes(role))) {
    return allowedCompanyCodes.has(company) ||
      allowedCompanyCodes.has(subkon) ||
      allowedCompanyCodes.has(parent);
  }

  // Unverified supervisory accounts use the same own-tenant cache scope as crew.
  if (user.parentCompanyCode) return company === own || subkon === own;
  return company === own || subkon === own || parent === own;
}

function getFormVisibilityRecord(
  form: FormDefinition,
  documents: DocumentItem[],
): Record<string, unknown> {
  const source = documents.find(document => document.id === form.sourceDocumentId);
  return {
    ...(source as unknown as Record<string, unknown> || {}),
    ...(form as unknown as Record<string, unknown>),
  };
}

function getUserCompanyCode(user: ReturnType<typeof AuthState.getUser>): string {
  return String(user?.companyCode || ((user?.roles || []).includes('Admin CGG') ? 'CGG' : '')).trim().toUpperCase();
}

function getCurrentTenantFields() {
  const user = AuthState.getUser();
  const companyCode = String(user?.companyCode || (user?.roles?.includes('Admin CGG') ? 'CGG' : '')).trim().toUpperCase();
  const parentCompanyCode = String(user?.parentCompanyCode || '').trim().toUpperCase();
  return {
    companyCode,
    department: String(user?.department || '').trim(),
    contractorCode: parentCompanyCode || companyCode,
    parentCompanyCode,
    ...(parentCompanyCode ? { subcontractorCode: companyCode } : {}),
  };
}
function createEntityId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(
    /[xy]/g,
    (char) => {
      const random = Math.random() * 16 | 0;
      const value =
        char === 'x'
          ? random
          : (random & 0x3) | 0x8;

      return value.toString(16);
    }
  );
}

// Operational master data starts empty. Populate it from Settings after verification.
const INITIAL_WINDOWS: AppWindow[] = [
  { id: 'dashboard', title: 'HDOS Dashboard', isOpen: true, isMinimized: false, isMaximized: false, zIndex: 10 },
  { id: 'inspection', title: 'Inspection Runtime', isOpen: false, isMinimized: false, isMaximized: false, zIndex: 5 },
  { id: 'hazard', title: 'Hazard Management', isOpen: false, isMinimized: false, isMaximized: false, zIndex: 5 },
  { id: 'pica', title: 'PICA Tracking', isOpen: false, isMinimized: false, isMaximized: false, zIndex: 5 },
  { id: 'incident', title: 'Incident Investigation', isOpen: false, isMinimized: false, isMaximized: false, zIndex: 5 },
  { id: 'repository', title: 'Document Control', isOpen: false, isMinimized: false, isMaximized: false, zIndex: 5 },
  { id: 'contractor', title: 'Contractor Passport', isOpen: false, isMinimized: false, isMaximized: false, zIndex: 5 },
  { id: 'hse-statistics', title: 'Data Operasional & Statistik HSE', isOpen: false, isMinimized: false, isMaximized: false, zIndex: 5 },
  { id: 'map', title: 'Mining GIS Map', isOpen: false, isMinimized: false, isMaximized: false, zIndex: 5 },
  { id: 'ai', title: 'AI Vision & Assistant', isOpen: false, isMinimized: false, isMaximized: false, zIndex: 5 },
  { id: 'sync', title: 'Offline Queue & Sync', isOpen: false, isMinimized: false, isMaximized: false, zIndex: 5 },
  { id: 'settings', title: 'Pengaturan & Master Data', isOpen: false, isMinimized: false, isMaximized: false, zIndex: 5 },
];

export class HDOSCentralStore {
  private assertMutationAllowed(action: 'location' | 'contractor' | 'document' | 'inspection' | 'hazard' | 'incident' | 'pica', updates?: Partial<PICA>): void {
    const role = hdosAuth.getCurrentRole();
    const user = AuthState.getUser();
    const roles = [...(user?.roles || []), role].map((candidate) => String(candidate || '').trim().toLocaleLowerCase('id-ID')).filter(Boolean);
    if (action === 'pica') {
      const allowedKeys = ['status', 'correctiveAction', 'closureMethod', 'evidencePhotoUrl', 'evidencePhotoFileId', 'submittedAt', 'closeRequestedAt', 'hseValidatedBy', 'hseValidatedRole', 'hseValidatedAt', 'completionDate', 'rejectionReason', 'approvalStages', 'updatedAt'];
      if (updates && Object.keys(updates).every((key) => allowedKeys.includes(key))) return;
      throw new Error('Perubahan PICA hanya dapat dilakukan oleh PIC yang ditugaskan atau HSE validator.');
    }

    const verificationRequiredRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'Superintendent', 'Supervisor', 'Foreman', 'SPV HSE', 'Foreman Safety', 'PJO'];
    const readOnlyControllerRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety'];
    if (roles.includes('admin cgg') || (action === 'document' && roles.includes('company admin'))) return;
    if (roles.includes('Employee') && !roles.includes('Admin CGG') && !roles.includes('Company Admin') && !['inspection', 'hazard'].includes(action)) {
      throw new Error('Akun umum hanya dapat membuat laporan Inspeksi dan Hazard.');
    }
    if (roles.some(candidate => verificationRequiredRoles.includes(candidate)) &&
        user?.roleVerified !== true && !['inspection', 'hazard'].includes(action)) {
      throw new Error('Jabatan belum diverifikasi. Akses sementara hanya untuk laporan Inspeksi dan Hazard.');
    }
    if (action !== 'incident' && user?.roleVerified === true && roles.some(candidate => readOnlyControllerRoles.includes(candidate))) {
      throw new Error('Akun pengawas bersifat baca-saja; gunakan alur persetujuan khusus jika tersedia.');
    }
  }

  public inspections: Inspection[] = [];
  public hazards: Hazard[] = [];
  public incidents: Incident[] = [];
  public picas: PICA[] = [];
  public documents: DocumentItem[] = [];
  public formDefinitions: FormDefinition[] = [];
  public contractors: ContractorPassport[] = [];
  public locations: MiningLocationGIS[] = [];
  public windows: AppWindow[] = INITIAL_WINDOWS;
  public focusedWindowId: WindowId = 'dashboard';
  public isMobileMode: boolean = false;
  public missionControlOpen: boolean = false;
  public safeHours: number = 0;
  public weather: { temp: number | null; humidity: number | null; wbgt: number | null; heatStressLevel: 'NORMAL' | 'MODERATE' | 'HIGH' | 'EXTREME' | null; rainMm: number | null; pitStatus: 'OPERATIONAL' | 'STANDBY_RAIN' | 'RESTRICTED' | null } = {
    temp: null, humidity: null, wbgt: null, heatStressLevel: null, rainMm: null, pitStatus: null,
  };
  public liveFeed: Array<{ id: string; time: string; category: string; text: string; level: string }> = [];
  public lastCloudRefreshAt: string | null = null;
  public cloudRefreshFailedSources: string[] = [];

  private listeners: Set<() => void> = new Set();
  // Monotonic generations prevent an older cloud snapshot from publishing after a newer refresh starts.
  private cloudMergeGeneration = new Map<'inspections' | 'hazards' | 'picas' | 'incidents', number>();
  // Prevent slower initialization from a previous account/session from publishing
  // its tenant snapshot after a newer login or logout has started.
  private initGeneration = 0;
  private maxZIndex: number = 20;

  private getAllowedCompanyCodes(): Set<string> {
    return new Set(this.contractors.flatMap(company => [
      String(company.code || '').trim().toUpperCase(),
      String(company.parentCompanyCode || '').trim().toUpperCase(),
    ]).filter(Boolean));
  }

  async init(): Promise<void> {
  const generation = ++this.initGeneration;
  const initialUser = AuthState.getUser();
  const initialOwnerKey = initialUser?.id
    ? `${String(initialUser.id)}::${getUserCompanyCode(initialUser)}`
    : '';
  const initialToken = hseApi.authToken;
  const isCurrentInitialization = (): boolean => {
    const activeUser = AuthState.getUser();
    const activeOwnerKey = activeUser?.id
      ? `${String(activeUser.id)}::${getUserCompanyCode(activeUser)}`
      : '';
    return generation === this.initGeneration &&
      activeOwnerKey === initialOwnerKey &&
      hseApi.authToken === initialToken;
  };
  try {
    // Never carry another account's freshness indicator or cached records across
    // a workspace switch while the new tenant snapshot is being assembled.
    this.lastCloudRefreshAt = null;
    this.cloudRefreshFailedSources = [];
    this.inspections = [];
    this.hazards = [];
    this.picas = [];
    this.incidents = [];
    this.documents = [];
    this.formDefinitions = [];
    this.contractors = [];
    this.locations = [];

    // Load the active account's durable queue before reconciling cloud snapshots.
    // This ensures pending offline writes are never overwritten by older server data.
    await hdosSync.init();
    if (!isCurrentInitialization()) return;

    // Preserve all operational offline data during application upgrades.
    // Only explicitly identified demo seed records are removed below.
    // These IndexedDB stores are independent. Read them together instead of
    // serializing seven round-trips before the workspace can render.
    const [
      storedInspections,
      storedHazards,
      storedPicas,
      storedIncidents,
      storedDocuments,
      storedContractors,
      storedLocations,
      storedFormDefinitions,
    ] = await Promise.all([
      hdosDB.getAll<Inspection>('inspection'),
      hdosDB.getAll<Hazard>('hazard'),
      hdosDB.getAll<PICA>('pica'),
      hdosDB.getAll<Incident>('incident'),
      hdosDB.getAll<DocumentItem>('repository'),
      hdosDB.getAll<ContractorPassport>('contractor'),
      hdosDB.getAll<MiningLocationGIS>('maps'),
      hdosDB.getAll<FormDefinition>('form-definition'),
    ]);
    if (!isCurrentInitialization()) return;

    this.inspections = storedInspections;
    this.hazards = storedHazards;
    this.picas = storedPicas;
    this.incidents = storedIncidents;

    // Repository persistence. Remove the known demo seed from older browser databases.
    // Real uploaded documents and their linked forms are preserved.
    const seededDemoDocument = storedDocuments.find((doc) => doc.id === 'doc_1');
    if (seededDemoDocument) {
      await Promise.all([
        hdosDB.delete('repository', seededDemoDocument.id),
        hdosDB.delete('photos', 'document-file-doc_1'),
      ]);
    }
    this.documents = storedDocuments.filter((doc) => doc.id !== 'doc_1');
    this.contractors = storedContractors;
    this.locations = storedLocations;
    const seededDemoForms = storedFormDefinitions.filter((form) => form.sourceDocumentId === 'doc_1');
    for (const form of seededDemoForms) {
      await hdosDB.delete('form-definition', form.id);
    }
    this.formDefinitions = storedFormDefinitions.filter((form) => form.sourceDocumentId !== 'doc_1');
    // IndexedDB is shared by browser profiles, not by HDOS accounts. Apply the
    // tenant boundary to cached data before exposing it to any module.
    const currentUser = AuthState.getUser();
    if (currentUser) {
      const ownCompanyCode = getUserCompanyCode(currentUser);
      const canSeeAllContractors = currentUser.roles?.includes('Admin CGG') || ownCompanyCode === 'CGG';
      this.contractors = this.contractors.filter(contractor =>
        canSeeAllContractors || String(contractor.code || '').trim().toUpperCase() === ownCompanyCode
      );
      // Reference masters must never hold the first screen hostage on a
      // variable mine-site connection. Use the tenant-filtered IndexedDB cache
      // immediately, then refresh both masters in the background.
      void Promise.allSettled([
        hseApi.listLocations(),
        hseApi.listCompanies(),
      ]).then(async ([locationsResult, companiesResult]) => {
        if (!isCurrentInitialization()) return;

        if (locationsResult.status === 'fulfilled') {
          this.locations = locationsResult.value;
          await Promise.all(locationsResult.value.map(location => hdosDB.put('maps', location)));
          if (!isCurrentInitialization()) return;
          this.notify();
        } else {
          console.warn('[HDOS Store] Master area pusat tidak tersedia; memakai cache lokal.', locationsResult.reason);
        }

        if (companiesResult.status === 'fulfilled') {
          await this.setContractorsFromCompanyMaster(companiesResult.value, isCurrentInitialization);
        } else {
          console.warn('[HDOS Store] Master kontraktor pusat tidak tersedia; memakai cache lokal.', companiesResult.reason);
        }
      }).catch(error => {
        console.warn('[HDOS Store] Pembaruan master data latar belakang gagal; cache lokal tetap digunakan.', error);
      });
    }
    const allowedCompanyCodes = this.getAllowedCompanyCodes();
    this.inspections = this.inspections.filter(record => isLocalRecordVisible(record as unknown as Record<string, unknown>, currentUser, allowedCompanyCodes));
    this.hazards = this.hazards.filter(record => isLocalRecordVisible(record as unknown as Record<string, unknown>, currentUser, allowedCompanyCodes));
    this.picas = this.picas.filter(record => isLocalRecordVisible(record as unknown as Record<string, unknown>, currentUser, allowedCompanyCodes));
    this.incidents = this.incidents.filter(record => isLocalRecordVisible(record as unknown as Record<string, unknown>, currentUser, allowedCompanyCodes));
    this.documents = this.documents.filter(record => isLocalRecordVisible(record as unknown as Record<string, unknown>, currentUser, allowedCompanyCodes));
    // Form definitions are tenant-scoped records in their own right.
    // Do not require a matching repository document here: standalone published
    // forms and forms whose source document is temporarily unavailable must
    // survive application startup and offline refreshes.
    this.formDefinitions = this.formDefinitions.filter(form =>
      isLocalRecordVisible(
        getFormVisibilityRecord(form, this.documents),
        currentUser,
        allowedCompanyCodes
      )
    );
    this.contractors = this.contractors.filter(record => {
      if (!currentUser) return false;
      if (currentUser.roles.includes('Admin CGG')) return true;

      // Verified CGG oversight roles need visibility across the registered
      // contractor and subcontractor master, not a hard-coded company list.
      const oversightRoles = ['KTT', 'SPT', 'SPV', 'Project Manager', 'SPV HSE', 'Foreman Safety', 'PJO'];
      if (getUserCompanyCode(currentUser) === 'CGG' && currentUser.roleVerified === true && oversightRoles.some(role => currentUser.roles.includes(role))) {
        return true;
      }

      // A contractor/company administrator can see its own company and its
      // registered subcontractors. A subcontractor account sees only itself.
      const ownCompanyCode = getUserCompanyCode(currentUser);
      if (!ownCompanyCode) return false;
      const recordCode = String(record.code || '').trim().toUpperCase();
      const parentCode = String(record.parentCompanyCode || '').trim().toUpperCase();
      return recordCode === ownCompanyCode || parentCode === ownCompanyCode;
    });

    if (!isCurrentInitialization()) return;
    if (currentUser && hseApi.isAuthenticated) {
      // Do not hold the first screen hostage while cloud snapshots are fetched
      // and reconciled. Publish the safe tenant-scoped local cache first, then
      // refresh cloud data in the background. The refresh routine independently
      // verifies the captured user and token before publishing.
      void this.refreshCloudData().catch(error => {
        console.warn('[HDOS Store] Background cloud refresh failed; local cache remains available.', error);
      });
    }

  } catch (err) {
    if (!isCurrentInitialization()) return;
    console.error('[HDOS Store] Gagal memuat data lokal secara lengkap', err);
    this.liveFeed.unshift({
      id: `storage-read-error-${Date.now()}`,
      time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
      category: 'SYSTEM',
      text: 'Peringatan: pembacaan penyimpanan lokal gagal. Data tidak ditampilkan sebagai data kosong; periksa koneksi/kapasitas penyimpanan browser dan muat ulang.',
      level: 'warning',
    });
  }

  this.notify();
}

  setCentralRepositoryDocuments(documents: DocumentItem[]): void {
    const user = AuthState.getUser();
    const allowedCompanyCodes = this.getAllowedCompanyCodes();
    // The API already applies tenant authorization, but keep a second boundary
    // before publishing its snapshot into the shared client store. Global
    // controlled documents remain readable by every authenticated tenant.
    this.documents = documents.filter(document => {
      const companyCode = String(document.companyCode || '').trim();
      const parentCompanyCode = String(document.parentCompanyCode || '').trim();
      const isGlobalDocument = !companyCode && !parentCompanyCode;
      return Boolean(user) && (isGlobalDocument || isLocalRecordVisible(
        document as unknown as Record<string, unknown>,
        user,
        allowedCompanyCodes
      ));
    });
    this.notify();
  }

  async mergeCloudOperationalRecords(entity: 'inspections' | 'hazards' | 'picas' | 'incidents', records: Array<Record<string, unknown>>): Promise<void> {
    const generation = (this.cloudMergeGeneration.get(entity) || 0) + 1;
    this.cloudMergeGeneration.set(entity, generation);
    const isCurrentMerge = (): boolean => this.cloudMergeGeneration.get(entity) === generation;
    const rows = records.filter((record) => record && typeof record.id === 'string' && record.id.trim());
    const currentUser = AuthState.getUser();
    const ownerKey = currentUser?.id
      ? `${String(currentUser.id)}::${getUserCompanyCode(currentUser)}`
      : '';
    const activeOwnerKey = (): string => {
      const activeUser = AuthState.getUser();
      return activeUser?.id
        ? `${String(activeUser.id)}::${getUserCompanyCode(activeUser)}`
        : '';
    };

    // A cloud response belongs to the identity that initiated it. Never use
    // another account's queue snapshot or publish stale results after a switch.
    if (!currentUser || !ownerKey || activeOwnerKey() !== ownerKey || !isCurrentMerge()) return;
    const queueOwner = hdosSync.getOwnerSnapshot();
    const queueMatchesOwner = Boolean(
      queueOwner &&
      queueOwner.userId === String(currentUser.id) &&
      queueOwner.companyCode === getUserCompanyCode(currentUser)
    );
    const queueEntity = {
      inspections: 'inspection',
      hazards: 'hazard',
      picas: 'pica',
      incidents: 'incident',
    }[entity];
    const pendingIds = new Set(
      (queueMatchesOwner ? hdosSync.getQueue() : [])
        .filter((item) => item.entity === queueEntity && (item.status === 'PENDING' || item.status === 'SYNCING'))
        .flatMap((item) => {
          const payload = item.payload;
          if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
            const id = (payload as Record<string, unknown>).id;
            return typeof id === 'string' && id.trim() ? [id] : [];
          }
          return [];
        })
    );

    // A successful cloud list is the authoritative snapshot for this user's
    // visible tenant scope. Keep local writes only while they are still queued;
    // otherwise deleted cloud records would reappear forever from IndexedDB.
    const mergeSnapshot = async <T extends { id: string }>(
      storeName: 'inspection' | 'hazard' | 'pica' | 'incident',
      current: T[],
    ): Promise<T[]> => {
      const visibleLocal = current.filter((record) =>
        isLocalRecordVisible(record as unknown as Record<string, unknown>, currentUser, this.getAllowedCompanyCodes())
      );
      const remote = rows.filter((record) =>
        isLocalRecordVisible(record, currentUser, this.getAllowedCompanyCodes())
      ) as unknown as T[];
      const remoteIds = new Set(remote.map((record) => record.id));
      const merged = new Map<string, T>(remote.map((record) => [record.id, record]));

      // Only actively retryable local writes (PENDING/SYNCING) may win over a server snapshot.
      // CONFLICT/RESOLVED items are quarantined history, not authoritative records; retaining
      // them here resurrects records that an administrator has removed from the central sheet.
      for (const local of visibleLocal) {
        if (pendingIds.has(local.id)) merged.set(local.id, local);
      }

      // Build a complete tenant-scoped delta first, then commit removals and
      // upserts in one IndexedDB transaction. A partial cloud refresh must not
      // leave the local cache half-deleted or half-updated.
      const staleIds = visibleLocal
        .filter(local => !remoteIds.has(local.id) && !pendingIds.has(local.id))
        .map(local => local.id);
      const snapshot = [...merged.values()];
      if (!isCurrentMerge() || activeOwnerKey() !== ownerKey) return [];
      await hdosDB.reconcileSnapshot(storeName, staleIds, snapshot);
      return snapshot;
    };

    let snapshot: unknown[];
    if (entity === 'inspections') {
      snapshot = await mergeSnapshot('inspection', this.inspections);
    } else if (entity === 'hazards') {
      snapshot = await mergeSnapshot('hazard', this.hazards);
    } else if (entity === 'picas') {
      snapshot = await mergeSnapshot('pica', this.picas);
    } else {
      snapshot = await mergeSnapshot('incident', this.incidents);
    }

    // IndexedDB writes above are tenant-filtered, but the in-memory store is
    // shared by the active workspace. Recheck identity immediately before publish.
    if (activeOwnerKey() !== ownerKey || !isCurrentMerge()) return;
    if (entity === 'inspections') this.inspections = snapshot as unknown as Inspection[];
    else if (entity === 'hazards') this.hazards = snapshot as unknown as Hazard[];
    else if (entity === 'picas') this.picas = snapshot as unknown as PICA[];
    else this.incidents = snapshot as unknown as Incident[];
    this.notify();
  }

  /**
   * Reconcile the active tenant's local workspace with the central GAS database.
   * Successful cloud snapshots are authoritative; unsynced local writes are
   * protected by the queue-aware merge routine above.
   */
  async refreshCloudData(): Promise<{ refreshed: string[]; failed: string[] }> {
    const user = AuthState.getUser();
    const token = hseApi.authToken;
    if (!user?.id || !token || !hseApi.isAuthenticated) return { refreshed: [], failed: ['session'] };
    const refreshed: string[] = [];
    const failed: string[] = [];
    const ownerKey = `${user.id}::${getUserCompanyCode(user)}`;
    const isSameSession = () => {
      const active = AuthState.getUser();
      return hseApi.authToken === token && active?.id === user.id &&
        `${active.id}::${getUserCompanyCode(active)}` === ownerKey;
    };

    const entities = ['inspections', 'hazards', 'picas', 'incidents'] as const;
    const results = await Promise.allSettled([
      ...entities.map(entity => hseApi.listOperationalRecords(entity)),
      hseApi.listRepository(),
      hseApi.listPublishedForms(),
    ]);
    if (!isSameSession()) return { refreshed, failed: ['session-changed'] };

    for (let index = 0; index < entities.length; index += 1) {
      const result = results[index];
      if (result.status !== 'fulfilled') {
        failed.push(entities[index]);
        console.warn(`[HDOS Store] Snapshot cloud ${entities[index]} belum tersedia; cache lokal dipertahankan.`, result.reason);
        continue;
      }
      if (!isSameSession()) return { refreshed, failed: ['session-changed'] };
      try {
        await this.mergeCloudOperationalRecords(entities[index], result.value);
        if (!isSameSession()) return { refreshed, failed: ['session-changed'] };
        refreshed.push(entities[index]);
      } catch (error) {
        failed.push(entities[index]);
        console.warn(`[HDOS Store] Rekonsiliasi snapshot ${entities[index]} gagal; cache lokal dipertahankan.`, error);
      }
    }

    const repositoryResult = results[4];
    if (repositoryResult.status === 'fulfilled' && isSameSession()) {
      const pendingRepositoryDeletes = new Set(
        hdosSync.getQueue()
          .filter(item => item.entity === 'repository' && item.action === 'DELETE' && item.status !== 'SYNCED')
          .map(item => {
            const payload = item.payload && typeof item.payload === 'object'
              ? item.payload as Record<string, unknown>
              : {};
            return String(payload.id || '').trim();
          })
          .filter(Boolean)
      );
      const remote = repositoryResult.value
        .filter((record): record is Record<string, unknown> & { id: string } =>
          Boolean(record && typeof record.id === 'string' && record.id.trim())
        )
        .filter(record => !pendingRepositoryDeletes.has(record.id))
        .filter(record => isLocalRecordVisible(record, user, this.getAllowedCompanyCodes())) as unknown as DocumentItem[];
      const remoteById = new Map(remote.map(document => [document.id, document]));
      const visibleLocalDocuments = this.documents.filter(document =>
        isLocalRecordVisible(document as unknown as Record<string, unknown>, user, this.getAllowedCompanyCodes())
      );
      const localOffline = visibleLocalDocuments.filter(document =>
        !remoteById.has(document.id) && document.cloudStored !== true
      );
      const merged = [...remote, ...localOffline];
      const remoteIds = new Set(remote.map(document => document.id));
      const staleCloudDocuments = visibleLocalDocuments.filter(document =>
        document.cloudStored === true && !remoteIds.has(document.id)
      );
      if (!isSameSession()) return { refreshed, failed: ['session-changed'] };
      try {
        await hdosDB.reconcileSnapshotBundle([
          { storeName: 'repository', deleteIds: staleCloudDocuments.map(document => document.id), records: remote },
          { storeName: 'photos', deleteIds: staleCloudDocuments.map(document => `document-file-${document.id}`), records: [] },
        ]);
      } catch (error) {
        failed.push('repository');
        console.warn('[HDOS Store] Rekonsiliasi repository gagal; cache sebelumnya dipertahankan.', error);
      }
      if (!isSameSession()) return { refreshed, failed: ['session-changed'] };
      if (!failed.includes('repository')) {
        this.documents = merged;
        // Published forms have their own tenant-scoped snapshot lifecycle.
        // Repository refresh must not prune standalone or other-tenant forms.
        refreshed.push('repository');
      }
    } else if (repositoryResult.status === 'rejected') {
      failed.push('repository');
      console.warn('[HDOS Store] Repository pusat belum tersedia; cache lokal dipertahankan.', repositoryResult.reason);
    }

    const formsResult = results[5];
    if (formsResult.status === 'rejected') {
      failed.push('forms');
      console.warn('[HDOS Store] Formulir terbit pusat belum tersedia; cache lokal dipertahankan.', formsResult.reason);
    } else if (!isSameSession()) {
      return { refreshed, failed: ['session-changed'] };
    } else {
      // The API already enforces tenant visibility. The form's own tenant
      // metadata is checked again by mergePublishedFormDefinitions; requiring
      // its source document in this possibly partial repository snapshot would
      // incorrectly discard valid standalone/offline forms.
      const availableForms = formsResult.value as unknown as FormDefinition[];
      try {
        await this.mergePublishedFormDefinitions(availableForms, isSameSession);
        if (!isSameSession()) return { refreshed, failed: ['session-changed'] };
        refreshed.push('forms');
      } catch (error) {
        failed.push('forms');
        console.warn('[HDOS Store] Rekonsiliasi formulir gagal; cache sebelumnya dipertahankan.', error);
      }
    }

    if (isSameSession()) {
      if (refreshed.length > 0) this.lastCloudRefreshAt = new Date().toISOString();
      this.cloudRefreshFailedSources = [...failed];
      this.notify();
    }
    return { refreshed, failed };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((l) => l());
  }

  openWindow(id: WindowId): void {
    this.maxZIndex += 1;

    // HDOS uses a single active workspace: switching modules closes the
    // previous module instead of leaving several full-screen windows stacked.
    this.windows = this.windows.map((w) =>
      w.id === id
        ? { ...w, isOpen: true, isMinimized: false, zIndex: this.maxZIndex }
        : { ...w, isOpen: false, isMinimized: false }
    );

    this.focusedWindowId = id;
    this.missionControlOpen = false;
    this.notify();
    hdosEvents.emit('window:opened', { id });
  }

  closeWindow(id: WindowId): void {
    this.windows = this.windows.map((w) => (w.id === id ? { ...w, isOpen: false } : w));
    const openWindows = this.windows.filter((w) => w.isOpen && !w.isMinimized);
    if (openWindows.length > 0) {
      const top = openWindows.sort((a, b) => b.zIndex - a.zIndex)[0];
      this.focusedWindowId = top.id;
    }
    this.notify();
    hdosEvents.emit('window:closed', { id });
  }

  minimizeWindow(id: WindowId): void {
    this.windows = this.windows.map((w) => (w.id === id ? { ...w, isMinimized: true } : w));
    const openWindows = this.windows.filter((w) => w.isOpen && !w.isMinimized);
    if (openWindows.length > 0) {
      const top = openWindows.sort((a, b) => b.zIndex - a.zIndex)[0];
      this.focusedWindowId = top.id;
    }
    this.notify();
  }

  toggleMaximizeWindow(id: WindowId): void {
    this.windows = this.windows.map((w) => (w.id === id ? { ...w, isMaximized: !w.isMaximized } : w));
    this.notify();
  }

  bringToFront(id: WindowId): void {
    this.maxZIndex += 1;

    // Mission Control and window focus use the same single-active-module rule.
    this.windows = this.windows.map((w) =>
      w.id === id
        ? { ...w, isOpen: true, isMinimized: false, zIndex: this.maxZIndex }
        : { ...w, isOpen: false, isMinimized: false }
    );

    this.focusedWindowId = id;
    this.missionControlOpen = false;
    this.notify();
  }

  toggleMissionControl(): void {
    this.missionControlOpen = !this.missionControlOpen;
    this.notify();
  }

  setMobileMode(isMobile: boolean): void {
    this.isMobileMode = isMobile;
    this.notify();
  }

  async addLocation(input: Omit<MiningLocationGIS, 'id' | 'activeHazards' | 'activeInspections' | 'safetyStatus'>): Promise<MiningLocationGIS> {
    this.assertMutationAllowed('location');
    const name = String(input.name || '').trim();
    if (name.length < 2) throw new Error('Nama area minimal 2 karakter.');
    const lat = Number(input.lat);
    const lng = Number(input.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error('Koordinat latitude dan longitude harus berupa angka yang valid.');
    if (lat < -90 || lat > 90) throw new Error('Latitude harus berada pada rentang -90 sampai 90 derajat.');
    if (lng < -180 || lng > 180) throw new Error('Longitude harus berada pada rentang -180 sampai 180 derajat.');
    const duplicate = this.locations.some(location =>
      location.name.trim().toLocaleLowerCase('id-ID') === name.toLocaleLowerCase('id-ID') &&
      location.zoneType === input.zoneType
    );
    if (duplicate) throw new Error('Area dengan nama dan kategori yang sama sudah terdaftar.');
    const location = await hseApi.createLocation({ ...input, name, utm: String(input.utm || '').trim(), description: String(input.description || '').trim(), lat, lng, id: createEntityId() });
    await hdosDB.put('maps', location);
    this.locations = [...this.locations.filter(item => item.id !== location.id), location];
    this.notify();
    return location;
  }

  async updateLocation(id: string, input: Omit<MiningLocationGIS, 'id' | 'activeHazards' | 'activeInspections' | 'safetyStatus'>): Promise<MiningLocationGIS> {
    this.assertMutationAllowed('location');
    const name = String(input.name || '').trim();
    if (name.length < 2) throw new Error('Nama area minimal 2 karakter.');
    const lat = Number(input.lat);
    const lng = Number(input.lng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) throw new Error('Koordinat latitude/longitude tidak valid.');
    if (this.locations.some(item => item.id !== id && item.name.trim().toLocaleLowerCase('id-ID') === name.toLocaleLowerCase('id-ID') && item.zoneType === input.zoneType)) throw new Error('Area dengan nama dan kategori yang sama sudah terdaftar.');
    const updated = await hseApi.updateLocation(id, { ...input, name, lat, lng, utm: String(input.utm || '').trim(), description: String(input.description || '').trim() });
    await hdosDB.put('maps', updated);
    this.locations = this.locations.map(item => item.id === id ? updated : item);
    this.notify();
    return updated;
  }

  async deleteLocation(id: string): Promise<void> {
    this.assertMutationAllowed('location');
    await hseApi.deleteLocation(id);
    await hdosDB.delete('maps', id);
    this.locations = this.locations.filter((item) => item.id !== id);
    this.notify();
  }

  async setContractorsFromCompanyMaster(
    companies: Array<{
      code: string; name: string; role: 'Contractor' | 'Subkon'; parentCompanyCode?: string; status: string;
      passportStatus?: 'ACTIVE' | 'WARNING' | 'SUSPENDED'; picName?: string;
      picContact?: string; safetyPassportExpiry?: string;
    }>,
    shouldPublish?: () => boolean,
  ): Promise<void> {
    const mapped: ContractorPassport[] = companies.map(company => ({
      id: company.code,
      code: company.code,
      companyName: company.name,
      companyRole: company.role,
      parentCompanyCode: company.parentCompanyCode || '',
      picName: company.picName || '',
      picContact: company.picContact || '',
      manpowerCount: 0,
      equipmentCount: 0,
      kpiSafetyScore: 0,
      safeHours: 0,
      activePicaCount: 0,
      mcuCompliancePercent: 0,
      inductionRatePercent: 0,
      status: company.status === 'INACTIVE' ? 'SUSPENDED' : (company.passportStatus || 'ACTIVE'),
      safetyPassportExpiry: company.safetyPassportExpiry || '',
    }));
    if (shouldPublish && !shouldPublish()) return;
    this.contractors = mapped;
    for (const contractor of mapped) {
      if (shouldPublish && !shouldPublish()) return;
      await hdosDB.put('contractor', contractor);
    }
    if (shouldPublish && !shouldPublish()) return;
    this.notify();
  }

  async addContractor(input: Omit<ContractorPassport, 'id' | 'manpowerCount' | 'equipmentCount' | 'kpiSafetyScore' | 'safeHours' | 'activePicaCount' | 'mcuCompliancePercent' | 'inductionRatePercent'>): Promise<ContractorPassport> {
    this.assertMutationAllowed('contractor');
    const contractor: ContractorPassport = { ...input, id: createEntityId(), manpowerCount: 0, equipmentCount: 0, kpiSafetyScore: 0, safeHours: 0, activePicaCount: 0, mcuCompliancePercent: 0, inductionRatePercent: 0 };
    await hdosDB.put('contractor', contractor);
    this.contractors = [...this.contractors, contractor];
    this.notify();
    return contractor;
  }

  async deleteContractor(id: string): Promise<void> {
    this.assertMutationAllowed('contractor');
    await hdosDB.delete('contractor', id);
    this.contractors = this.contractors.filter((item) => item.id !== id);
    this.notify();
  }

  async addDocument(
  input: Omit<DocumentItem, 'id' | 'docNumber' | 'revision'> & { docNumber?: string; revision?: number },
  localFile?: { blob: Blob; fileName: string; mimeType: string; size: number; ownerUserId: string; ownerCompanyCode: string },
): Promise<DocumentItem> {
   this.assertMutationAllowed('document');
  const sessionUser = AuthState.getUser();
  const sessionToken = hseApi.authToken;
  const sessionGeneration = this.initGeneration;
  const tenantFields = getCurrentTenantFields();
  const isCurrentSession = (): boolean => {
    const currentUser = AuthState.getUser();
    return this.initGeneration === sessionGeneration &&
      currentUser?.id === sessionUser?.id &&
      getUserCompanyCode(currentUser) === getUserCompanyCode(sessionUser) &&
      hseApi.authToken === sessionToken;
  };
  if (!sessionUser || !sessionToken || !isCurrentSession()) {
    throw new Error('Sesi akun tidak valid untuk menyimpan dokumen Repository.');
  }
  const categoryCode: Partial<Record<DocumentItem['category'], string>> = {
    SOP: 'SOP', JSA: 'JSA', WI: 'WI', IBPR: 'IBPR', Kebijakan: 'KEBIJAKAN',
    Form: 'FORM', Memo: 'MEMO', 'Work Permit': 'WP', Lainnya: 'DOC',
    Inspection: 'INS', Incident: 'INC', PICA: 'PICA', Contractor: 'CON',
  };

  const prefix = `CGG-HSE-${categoryCode[input.category] || 'DOC'}`;

  // Generate an internal fallback only when the user has not supplied the
  // official number printed on the controlled source document.
  const existingNumbers = this.documents
    .filter((doc) => doc.docNumber.startsWith(`${prefix}-`))
    .map((doc) => {
      const match = doc.docNumber.match(/-(\d+)$/);
      return match ? Number(match[1]) : 0;
    });
  const nextNumber = existingNumbers.length > 0 ? Math.max(...existingNumbers) + 1 : 1;
  const generatedNumber = `${prefix}-${String(nextNumber).padStart(3, '0')}`;
  const docNumber = input.docNumber?.trim() || generatedNumber;

  const newDocument: DocumentItem = {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `doc_${crypto.randomUUID()}`
        : `doc_${Date.now()}`,
    docNumber,
    revision: 1,
    ...input,
    ...tenantFields,
    ownerUserId: sessionUser.id,
    owner: sessionUser.displayName || input.owner,
  };

  // Persist repository metadata and its original binary together. A browser
  // interruption cannot leave a visible document without its source file.
  if (localFile) {
    await hdosDB.putBundle([
      { storeName: 'repository', item: newDocument },
      {
        storeName: 'photos',
        item: {
          id: `document-file-${newDocument.id}`,
          documentId: newDocument.id,
          ownerUserId: sessionUser.id,
          ownerCompanyCode: tenantFields.companyCode,
          blob: localFile.blob,
          fileName: localFile.fileName,
          mimeType: localFile.mimeType,
          size: localFile.size,
          uploadedAt: new Date().toISOString(),
        },
      },
    ]);
  } else {
    await hdosDB.put('repository', newDocument);
  }

  if (!isCurrentSession()) {
    throw new Error('Sesi akun berubah saat dokumen disimpan. Dokumen tidak dipublikasikan ke akun yang baru.');
  }
  this.documents = [newDocument, ...this.documents];

  this.notify();

  hdosEvents.emit('document:created', {
    documentId: newDocument.id,
    docNumber: newDocument.docNumber,
    title: newDocument.title,
    category: newDocument.category,
  });

  return newDocument;
}

  async updateDocument(
    documentId: string,
    updates: Partial<Omit<DocumentItem, 'id' | 'docNumber'>>
  ): Promise<DocumentItem> {
    this.assertMutationAllowed('document');
    const sessionUser = AuthState.getUser();
    const sessionToken = hseApi.authToken;
    const sessionGeneration = this.initGeneration;
    const isCurrentSession = (): boolean => {
      const currentUser = AuthState.getUser();
      return this.initGeneration === sessionGeneration &&
        currentUser?.id === sessionUser?.id &&
        getUserCompanyCode(currentUser) === getUserCompanyCode(sessionUser) &&
        hseApi.authToken === sessionToken;
    };
    if (!sessionUser || !sessionToken || !isCurrentSession()) {
      throw new Error('Sesi akun tidak valid untuk memperbarui dokumen Repository.');
    }
    // The cloud upload can complete while a background repository refresh replaces
    // the in-memory list. The just-uploaded document is still committed in IndexedDB;
    // recover it there before reporting a false "Dokumen tidak ditemukan" failure.
    const existing = this.documents.find((doc) => doc.id === documentId)
      || await hdosDB.getById<DocumentItem>('repository', documentId);
    if (!existing) {
      throw new Error('Dokumen tidak ditemukan di cache Repository maupun IndexedDB. Muat ulang Repository sebelum mengulang unggah.');
    }

    const immutableTenantFields: Pick<DocumentItem, 'companyCode' | 'parentCompanyCode' | 'ownerUserId'> = {
      companyCode: existing.companyCode,
      parentCompanyCode: existing.parentCompanyCode,
      ownerUserId: existing.ownerUserId,
    };
    const updated: DocumentItem = {
      ...existing,
      ...updates,
      ...immutableTenantFields,
      id: existing.id,
      docNumber: existing.docNumber,
    };

    await hdosDB.put('repository', updated);
    if (!isCurrentSession()) {
      throw new Error('Sesi akun berubah saat dokumen diperbarui. Perubahan tidak dipublikasikan ke akun yang baru.');
    }
    const alreadyInMemory = this.documents.some((doc) => doc.id === documentId);
    this.documents = alreadyInMemory
      ? this.documents.map((doc) => doc.id === documentId ? updated : doc)
      : [updated, ...this.documents];
    this.notify();
    hdosEvents.emit('document:updated', {
      documentId: updated.id,
      docNumber: updated.docNumber,
      title: updated.title,
      status: updated.status,
    });
    return updated;
  }

  async deleteDocument(documentId: string): Promise<void> {
    this.assertMutationAllowed('document');
    const sessionUser = AuthState.getUser();
    const sessionToken = hseApi.authToken;
    const sessionGeneration = this.initGeneration;
    const isCurrentSession = (): boolean => {
      const currentUser = AuthState.getUser();
      return this.initGeneration === sessionGeneration &&
        currentUser?.id === sessionUser?.id &&
        getUserCompanyCode(currentUser) === getUserCompanyCode(sessionUser) &&
        hseApi.authToken === sessionToken;
    };
    if (!sessionUser || !sessionToken || !isCurrentSession()) {
      throw new Error('Sesi akun tidak valid untuk menghapus dokumen Repository.');
    }
    const existing = this.documents.find((doc) => doc.id === documentId);
    if (!existing) throw new Error('Dokumen tidak ditemukan.');

    // Keep completed inspection records intact; only remove the repository entry
    // and its generated form definition. Inspection history remains available.
    const relatedForms = this.formDefinitions.filter((form) => form.sourceDocumentId === documentId);
    const deletes = [
      { storeName: 'repository' as const, id: documentId },
      { storeName: 'photos' as const, id: `document-file-${documentId}` },
      ...relatedForms.map(form => ({ storeName: 'form-definition' as const, id: form.id })),
    ];

    if (existing.cloudStored && hseApi.baseUrl && hseApi.isAuthenticated && hdosSync.getIsOnline()) {
      // The cloud must acknowledge Drive/metadata deletion before the local
      // cache is changed. A failed API request leaves every local item intact.
      await hseApi.deleteRepositoryDocument(documentId);
      if (!isCurrentSession()) {
        throw new Error('Sesi akun berubah saat penghapusan cloud berlangsung. Cache lokal tidak diubah; silakan sinkronkan ulang.');
      }
      await hdosDB.reconcileSnapshotBundle(
        [...new Set(deletes.map(entry => entry.storeName))].map(storeName => ({
          storeName,
          deleteIds: deletes.filter(entry => entry.storeName === storeName).map(entry => entry.id),
          records: [],
        }))
      );
    } else if (existing.cloudStored) {
      // Offline delete: enqueue the server operation and remove its local
      // repository/photo/form cache in the same durable transaction.
      await hdosSync.enqueueBatch([], [{
        action: 'DELETE',
        entity: 'repository',
        payload: { id: documentId },
        note: `Penghapusan dokumen Repository ${existing.docNumber}`,
      }], deletes);
      if (!isCurrentSession()) {
        throw new Error('Sesi akun berubah saat penghapusan offline berlangsung. Cache akun aktif tidak diubah.');
      }
    } else {
      // Local-only document removal also uses one atomic multi-store update.
      await hdosDB.reconcileSnapshotBundle(
        [...new Set(deletes.map(entry => entry.storeName))].map(storeName => ({
          storeName,
          deleteIds: deletes.filter(entry => entry.storeName === storeName).map(entry => entry.id),
          records: [],
        }))
      );
    }

    if (!isCurrentSession()) {
      throw new Error('Sesi akun berubah sebelum penghapusan dipublikasikan. Muat ulang Repository akun aktif.');
    }
    this.documents = this.documents.filter((doc) => doc.id !== documentId);
    this.formDefinitions = this.formDefinitions.filter((form) => form.sourceDocumentId !== documentId);
    this.notify();
    hdosEvents.emit('document:deleted', {
      documentId,
      docNumber: existing.docNumber,
      title: existing.title,
    });
  }

  async addFormDefinition(
  input: Omit<FormDefinition, 'id' | 'createdAt' | 'updatedAt'>
): Promise<FormDefinition> {
  const sessionUser = AuthState.getUser();
  const sessionToken = hseApi.authToken;
  const sessionGeneration = this.initGeneration;
  const isCurrentSession = (): boolean => {
    const currentUser = AuthState.getUser();
    return this.initGeneration === sessionGeneration &&
      currentUser?.id === sessionUser?.id &&
      getUserCompanyCode(currentUser) === getUserCompanyCode(sessionUser) &&
      hseApi.authToken === sessionToken;
  };
  if (!sessionUser || !isCurrentSession()) {
    throw new Error('Sesi akun tidak valid untuk membuat formulir Repository.');
  }
  // Form definitions are generated from an already registered repository document.
  // This is not a document-control edit: operational staff need to generate/use
  // the checklist from an approved source document without receiving repository
  // upload/edit/delete privileges.
  // A background sync may refresh the in-memory Repository list between
  // file upload and form generation. Resolve the source from IndexedDB as a
  // safe fallback; never create a form for an unknown source document.
  const sourceDocument = this.documents.find((doc) => doc.id === input.sourceDocumentId)
    || (input.sourceDocumentId
      ? await hdosDB.getById<DocumentItem>('repository', input.sourceDocumentId)
      : undefined);
  if (!sourceDocument) {
    throw new Error('Formulir tidak dapat dibuat karena dokumen sumber tidak ditemukan di cache Repository maupun IndexedDB. Muat ulang Repository lalu coba kembali.');
  }
  const now = new Date().toISOString();

  const sourceTenant = sourceDocument as unknown as Record<string, unknown>;
  const currentTenant = getCurrentTenantFields();
  const formTenantFields = {
    ...currentTenant,
    ...(sourceTenant.companyCode ? { companyCode: String(sourceTenant.companyCode).trim().toUpperCase() } : {}),
    ...(sourceTenant.contractorCode ? { contractorCode: String(sourceTenant.contractorCode).trim().toUpperCase() } : {}),
    ...(sourceTenant.parentCompanyCode ? { parentCompanyCode: String(sourceTenant.parentCompanyCode).trim().toUpperCase() } : {}),
    ...(sourceTenant.subcontractorCode ? { subcontractorCode: String(sourceTenant.subcontractorCode).trim().toUpperCase() } : {}),
    ...(sourceTenant.subkonCode ? { subkonCode: String(sourceTenant.subkonCode).trim().toUpperCase() } : {}),
    ...(sourceTenant.ownerCompanyCode ? { ownerCompanyCode: String(sourceTenant.ownerCompanyCode).trim().toUpperCase() } : {}),
  };
  const formDefinition: FormDefinition = {
    id:
      typeof crypto !== 'undefined' &&
      typeof crypto.randomUUID === 'function'
        ? `form_${crypto.randomUUID()}`
        : `form_${Date.now()}`,
    ...input,
    ...formTenantFields,
    createdAt: now,
    updatedAt: now,
  };

  await hdosDB.put('form-definition', formDefinition);
  if (!isCurrentSession()) {
    throw new Error('Sesi akun berubah saat formulir disimpan. Data tidak dipublikasikan ke akun yang baru.');
  }

  this.formDefinitions = [
    formDefinition,
    ...this.formDefinitions,
  ];

  this.notify();

  hdosEvents.emit('form-definition:created', {
    formId: formDefinition.id,
    sourceDocumentId: formDefinition.sourceDocumentId,
    title: formDefinition.title,
  });

  return formDefinition;
}
  async updateFormDefinition(
    formId: string,
    updates: Partial<Omit<FormDefinition, 'id' | 'createdAt'>>
  ): Promise<FormDefinition> {
    this.assertMutationAllowed('document');
    const sessionUser = AuthState.getUser();
    const sessionToken = hseApi.authToken;
    const sessionGeneration = this.initGeneration;
    const isCurrentSession = (): boolean => {
      const currentUser = AuthState.getUser();
      return this.initGeneration === sessionGeneration &&
        currentUser?.id === sessionUser?.id &&
        getUserCompanyCode(currentUser) === getUserCompanyCode(sessionUser) &&
        hseApi.authToken === sessionToken;
    };
    if (!sessionUser || !isCurrentSession()) {
      throw new Error('Sesi akun tidak valid untuk memperbarui formulir Repository.');
    }
    const existing = this.formDefinitions.find((form) => form.id === formId);
    if (!existing) {
      throw new Error('Formulir tidak ditemukan.');
    }

    const existingTenant = existing as unknown as Record<string, unknown>;
    const immutableTenantFields = {
      companyCode: existingTenant.companyCode,
      contractorCode: existingTenant.contractorCode,
      parentCompanyCode: existingTenant.parentCompanyCode,
      subcontractorCode: existingTenant.subcontractorCode,
      subkonCode: existingTenant.subkonCode,
      ownerCompanyCode: existingTenant.ownerCompanyCode,
    };
    const updated: FormDefinition = {
      ...existing,
      ...updates,
      ...immutableTenantFields,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };

    await hdosDB.put('form-definition', updated);
    if (!isCurrentSession()) {
      throw new Error('Sesi akun berubah saat formulir diperbarui. Data tidak dipublikasikan ke akun yang baru.');
    }
    this.formDefinitions = this.formDefinitions.map((form) =>
      form.id === formId ? updated : form
    );
    this.notify();
    hdosEvents.emit('form-definition:updated', {
      formId: updated.id,
      sourceDocumentId: updated.sourceDocumentId,
      title: updated.title,
      status: updated.status,
    });
    return updated;
  }

  getFormDefinitionByDocumentId(
  documentId: string
): FormDefinition | undefined {
  return this.formDefinitions.find(
    (form) => form.sourceDocumentId === documentId
  );
}

  async mergePublishedFormDefinitions(forms: FormDefinition[], shouldPublish?: () => boolean): Promise<void> {
    if (!Array.isArray(forms)) return;

    // A successful cloud response is an authoritative publication snapshot.
    // An empty array means every previously published form was withdrawn;
    // retaining the old IndexedDB entries would leave stale inspection forms usable.
    const publishedBySource = new Map<string, FormDefinition>();
    forms.forEach((form) => {
      if (!form || form.status !== 'PUBLISHED' || !Array.isArray(form.fields) || form.fields.length === 0) return;
      // A Repository source may only contribute one active inspection form.
      // Legacy/manual forms have no sourceDocumentId and remain distinct by ID.
      const sourceId = String(form.sourceDocumentId || '').trim();
      const key = sourceId ? `source:${sourceId}` : `form:${String(form.id || '').trim()}`;
      if (key === 'form:') return;
      const previous = publishedBySource.get(key);
      const previousUpdated = Date.parse(String(previous?.updatedAt || previous?.createdAt || '')) || 0;
      const currentUpdated = Date.parse(String(form.updatedAt || form.createdAt || '')) || 0;
      if (!previous || currentUpdated >= previousUpdated) publishedBySource.set(key, form);
    });
    const published = [...publishedBySource.values()];
    const user = AuthState.getUser();
    if (!user) return;
    const isVisibleToActiveTenant = (form: FormDefinition): boolean =>
      isLocalRecordVisible(
        getFormVisibilityRecord(form, this.documents),
        user,
        this.getAllowedCompanyCodes()
      );
    // Preserve cached forms belonging to other tenants in the shared browser
    // database; only the active tenant's visible snapshot may be reconciled.
    const previous = [...this.formDefinitions];
    const previousVisible = previous.filter(isVisibleToActiveTenant);
    const previousOtherTenants = previous.filter(form => !isVisibleToActiveTenant(form));
    if (shouldPublish && !shouldPublish()) return;
    const nextVisible: FormDefinition[] = [];

    for (const remote of published) {
      if (!isLocalRecordVisible(
        getFormVisibilityRecord(remote, this.documents),
        user,
        this.getAllowedCompanyCodes()
      )) continue;
      const local = previousVisible.find((form) =>
        form.id === remote.id || Boolean(remote.sourceDocumentId && form.sourceDocumentId === remote.sourceDocumentId)
      );
      const merged: FormDefinition = {
        ...(local || {}),
        ...remote,
        id: remote.id || local?.id || createEntityId(),
        createdAt: remote.createdAt || local?.createdAt || new Date().toISOString(),
        updatedAt: remote.updatedAt || local?.updatedAt || new Date().toISOString(),
      } as FormDefinition;
      nextVisible.push(merged);
    }

    const retainedIds = new Set(nextVisible.map((form) => form.id));
    const staleIds = previousVisible.filter(form => !retainedIds.has(form.id)).map(form => form.id);
    if (shouldPublish && !shouldPublish()) return;
    await hdosDB.reconcileSnapshot('form-definition', staleIds, nextVisible);
    if (shouldPublish && !shouldPublish()) return;

    this.formDefinitions = [...nextVisible, ...previousOtherTenants];
    this.notify();
  }

  async addInspection(inspection: Omit<Inspection, 'id' | 'code' | 'createdAt'>): Promise<Inspection> {
    this.assertMutationAllowed('inspection');
    const id = createEntityId();
    const code = `INS-${new Date().getFullYear()}-${id.slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const tenantFields = getCurrentTenantFields();
    const failedItems = inspection.items.filter((item) => item.result === 'FAIL');
    if (!inspection.localPhotoId && !(inspection.photoFileId && inspection.photoUrl)) {
      throw new Error('Foto bukti pemeriksaan wajib dilampirkan sebelum inspeksi disimpan.');
    }
    if (failedItems.length > 0 &&
        (!String(inspection.picaDepartment || '').trim() ||
         !String(inspection.picaPicName || '').trim() ||
         !String(inspection.picaTargetDate || '').trim())) {
      throw new Error('Temuan Tidak Sesuai wajib memiliki departemen, nama PIC, dan target penyelesaian.');
    }
    const createdPicas: PICA[] = [];

    for (const failedItem of failedItems) {
      const picaId = createEntityId();
      const picaCode = `PICA-${new Date().getFullYear()}-${picaId.slice(0, 8).toUpperCase()}`;
      const picaCreated: PICA = {
        ...tenantFields, id: picaId, code: picaCode, source: 'INSPECTION',
        sourceRefCode: code,
        findingDescription: `Temuan: ${failedItem.question}${failedItem.notes ? ` — ${failedItem.notes}` : ''}`,
        correctiveAction: `Penuhi standar ${failedItem.standardRef || 'sesuai dokumen sumber'} dan verifikasi ulang sebelum pekerjaan dilanjutkan.`,
        preventiveAction: 'Evaluasi akar penyebab dan perbarui pengendalian agar ketidaksesuaian tidak berulang.',
        picDepartment: String(inspection.picaDepartment || '').trim(),
        picName: String(inspection.picaPicName || '').trim(),
        assignedToEmail: String(inspection.picaPicEmail || '').trim().toLowerCase(),
        targetDate: String(inspection.picaTargetDate || '').trim(),
        status: 'OPEN', daysAging: 0,
        approvalStages: { foreman: false, spvHse: false }, createdAt: now,
      };
      failedItem.picaId = picaId;
      createdPicas.push(picaCreated);
    }

    const newInspection: Inspection = {
      ...inspection, ...tenantFields, id, code, createdAt: now,
      status: failedItems.length > 0 ? 'PICA_TRIGGERED' : 'COMPLETED',
    };
    const records = [
      ...createdPicas.map(item => ({ storeName: 'pica' as const, item })),
      { storeName: 'inspection' as const, item: newInspection },
    ];
    const queueItems = [
      ...createdPicas.map(item => ({ action: 'CREATE' as const, entity: 'pica' as const, payload: item, note: `PICA otomatis dari Inspection ${code}` })),
      { action: 'CREATE' as const, entity: 'inspection' as const, payload: newInspection, note: `Inspection ${code}` },
    ];
    await hdosSync.enqueueBatch(records, queueItems);

    this.picas = [...createdPicas].reverse().concat(this.picas);
    this.inspections.unshift(newInspection);
    createdPicas.forEach(pica => hdosEvents.emit('pica:created', pica));
    this.notify();
    hdosEvents.emit('inspection:created', newInspection);
    return newInspection;
  }

  async addHazard(
    hazard: Omit<Hazard, 'id' | 'code' | 'createdAt'>
  ): Promise<Hazard> {
    this.assertMutationAllowed('hazard');
    if (!String(hazard.picaDepartment || '').trim() || !String(hazard.picaPicName || '').trim()) {
      throw new Error('Departemen tujuan dan nama PIC wajib diisi sebelum Hazard disimpan.');
    }
    const year = new Date().getFullYear();
    const id = createEntityId();
    const code = `HAZ-${year}-${id.slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const targetDays: Record<Hazard['riskMatrix']['level'], number> = { LOW: 30, MEDIUM: 14, HIGH: 7, CRITICAL: 1 };
    const picaTarget = new Date();
    if (hazard.riskMatrix.level === 'CRITICAL') picaTarget.setTime(picaTarget.getTime() + 86400000);
    else picaTarget.setDate(picaTarget.getDate() + targetDays[hazard.riskMatrix.level]);
    const picaId = createEntityId();
    const picaCode = `PICA-${year}-${picaId.slice(0, 8).toUpperCase()}`;
    const tenantFields = getCurrentTenantFields();
    const picaCreated: PICA = {
      ...tenantFields, id: picaId, code: picaCode, source: 'HAZARD', sourceRefCode: code,
      findingDescription: `Temuan Hazard ${hazard.riskMatrix.level}: ${hazard.title}`,
      correctiveAction: hazard.actionTaken?.trim() ? hazard.actionTaken : 'Laksanakan tindakan pengendalian sesuai hasil penilaian risiko dan pastikan kondisi aman.',
      preventiveAction: 'Lakukan evaluasi penyebab, verifikasi efektivitas pengendalian, dan cegah terulangnya kondisi serupa.',
      picDepartment: String(hazard.picaDepartment || '').trim(),
      picName: String(hazard.picaPicName || '').trim(),
      assignedToEmail: String(hazard.picaPicEmail || '').trim().toLowerCase(),
      targetDate: picaTarget.toISOString().split('T')[0], status: 'OPEN', daysAging: 0,
      approvalStages: { foreman: false, spvHse: false }, createdAt: now,
    };
    const newHazard: Hazard = {
      ...hazard, ...tenantFields, id, code, createdAt: now, picaId, status: 'PICA_ISSUED',
    };
    await hdosSync.enqueueBatch(
      [{ storeName: 'pica', item: picaCreated }, { storeName: 'hazard', item: newHazard }],
      [
        { action: 'CREATE', entity: 'pica', payload: picaCreated, note: `PICA otomatis dari Hazard ${code}` },
        { action: 'CREATE', entity: 'hazard', payload: newHazard, note: `Hazard ${code}` },
      ]
    );

    this.picas.unshift(picaCreated);
    this.hazards.unshift(newHazard);
    const loc = this.locations.find((l) => l.name === hazard.location);
    if (loc) {
      loc.activeHazards += 1;
      if (hazard.riskMatrix.level === 'CRITICAL') loc.safetyStatus = 'ALERT';
      else if (hazard.riskMatrix.level === 'HIGH' && loc.safetyStatus === 'SAFE') loc.safetyStatus = 'WARNING';
    }
    this.notify();
    hdosEvents.emit('pica:created', picaCreated);
    hdosEvents.emit('hazard:created', newHazard);
    return newHazard;
  }
  async addIncident(incident: Omit<Incident, 'id' | 'code' | 'createdAt'>): Promise<Incident> {
    this.assertMutationAllowed('incident');
    const id = createEntityId();
    const code = `INC-${new Date().getFullYear()}-${id.slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const newInc: Incident = { ...incident, ...getCurrentTenantFields(), id, code, createdAt: now };

    await hdosSync.enqueueBatch(
      [{ storeName: 'incident', item: newInc }],
      [{ action: 'CREATE', entity: 'incident', payload: newInc, note: `Incident ${code}` }]
    );
    this.incidents.unshift(newInc);
    this.notify();
    hdosEvents.emit('incident:created', newInc);
    return newInc;
  }

  async updateIncident(id: string, updates: Partial<Incident>): Promise<Incident | null> {
    this.assertMutationAllowed('incident');
    const index = this.incidents.findIndex(incident => incident.id === id);
    if (index < 0) return null;

    const current = this.incidents[index];
    if (current.status === 'CLOSED') throw new Error('Insiden yang sudah ditutup tidak dapat diubah.');
    const user = AuthState.getUser();
    const roles = user?.roles || [];
    const isAdminCGG = roles.includes('Admin CGG');
    const isVerified = user?.roleVerified === true;
    const isInvestigator = isVerified && roles.some(role => ['Foreman Safety', 'SPV HSE'].includes(role));
    const isReviewer = isVerified && roles.some(role => ['KTT', 'SPT', 'SPV'].includes(role));
    const nextStatus = updates.status || current.status;

    const actorId = String(user?.id || '').trim();
    const actorEmail = String(user?.email || '').trim().toLowerCase();
    const investigatorIds = [...new Set([...(current.investigatorUserIds || []), ...(current.investigatorUserId ? [current.investigatorUserId] : [])].map(value => String(value || '').trim()).filter(Boolean))];
    const investigatorEmails = [...new Set([...(current.investigatorEmails || []), ...(current.investigatorEmail ? [current.investigatorEmail] : [])].map(value => String(value || '').trim().toLowerCase()).filter(Boolean))];
    const isInvestigatorConflict = Boolean((actorId && investigatorIds.includes(actorId)) || (actorEmail && investigatorEmails.includes(actorEmail)));

    if (updates.status === 'REVIEWED_KTT') {
      if (!isAdminCGG && !isReviewer) throw new Error('Review insiden hanya dapat dilakukan KTT/SPT/SPV yang telah diverifikasi.');
      if (current.status !== 'INVESTIGATING') throw new Error('Insiden harus dalam status Investigating sebelum direview.');
      const whys = updates.fiveWhyAnalysis || current.fiveWhyAnalysis;
      const rootCause = updates.rootCause ?? current.rootCause;
      const actions = updates.correctiveActions || current.correctiveActions;
      if (whys.filter(item => String(item || '').trim()).length < 5 || !String(rootCause || '').trim() || !actions.some(item => String(item || '').trim())) {
        throw new Error('Review memerlukan lima tahapan Why, akar penyebab, dan tindakan koreksi yang lengkap.');
      }
      const actionItems = updates.correctiveActionItems || current.correctiveActionItems || [];
      if (current.correctiveActionWorkflowVersion === 'PER_ITEM_V1' && actionItems.length === 0) throw new Error('Insiden baru wajib memiliki minimal satu item tindakan koreksi dengan PIC dan target masing-masing.');
      if (actionItems.length) {
        if (actionItems.length > 100 || actions.length !== actionItems.length || actionItems.some((item, index) => String(actions[index] || '').trim() !== String(item.description || '').trim())) throw new Error('Daftar tindakan koreksi dan detail setiap item harus sama urutan dan jumlahnya (maksimal 100 item).');
        const ids = new Set<string>();
        for (const item of actionItems) {
          if (!item.id || ids.has(item.id) || !String(item.description || '').trim() || !String(item.pic || '').trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(item.picEmail || '').trim()) || (!/^\d{4}-\d{2}-\d{2}$/.test(String(item.targetDate || '').trim()) || isNaN(new Date(String(item.targetDate || '').trim() + 'T00:00:00Z').getTime()) || new Date(String(item.targetDate || '').trim() + 'T00:00:00Z').toISOString().slice(0, 10) !== String(item.targetDate || '').trim())) {
            throw new Error('Setiap item tindakan wajib memiliki uraian, PIC, email PIC, dan target penyelesaian yang valid.');
          }
          ids.add(item.id);
        }
      } else {
        const actionPIC = String(updates.correctiveActionPIC ?? current.correctiveActionPIC ?? '').trim();
        const actionPICEmail = String(updates.correctiveActionPICEmail ?? current.correctiveActionPICEmail ?? '').trim().toLowerCase();
        const actionTargetDate = String(updates.correctiveActionTargetDate ?? current.correctiveActionTargetDate ?? '').trim();
        if (!actionPIC || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(actionPICEmail) || (!/^\d{4}-\d{2}-\d{2}$/.test(actionTargetDate) || isNaN(new Date(actionTargetDate + 'T00:00:00Z').getTime()) || new Date(actionTargetDate + 'T00:00:00Z').toISOString().slice(0, 10) !== actionTargetDate)) throw new Error('Review memerlukan PIC tindakan koreksi, email PIC aktif, dan target penyelesaian yang valid.');
      }
      if (!isAdminCGG && investigatorIds.length === 0 && investigatorEmails.length === 0) throw new Error('Identitas investigator belum tercatat. Simpan hasil investigasi terlebih dahulu sebelum review.');
      if (!isAdminCGG && isInvestigatorConflict) throw new Error('Investigator tidak boleh mereview insiden yang diinvestigasinya sendiri. Gunakan akun pejabat lain.');
    } else if (updates.status === 'CLOSED') {
      if (!isAdminCGG && !(isVerified && roles.includes('KTT'))) throw new Error('Penutupan insiden hanya dapat dilakukan KTT terverifikasi atau Admin CGG.');
      if (current.status !== 'REVIEWED_KTT') throw new Error('Insiden harus direview terlebih dahulu sebelum ditutup.');
      if (!isAdminCGG && !current.reviewedByUserId) throw new Error('Identitas reviewer belum tercatat. Review harus diverifikasi sebelum insiden ditutup.');
      const actionItems = current.correctiveActionItems || [];
      if (actionItems.length) {
        const allVerified = actionItems.every(item => item.status === 'COMPLETED' && String(item.evidence || '').trim() && String(item.effectivenessNotes || '').trim() && String(item.verifiedByUserId || '').trim() && String(item.verifiedAt || '').trim());
        if (!allVerified) throw new Error('Insiden belum dapat ditutup: seluruh item tindakan koreksi harus selesai, memiliki bukti, dan diverifikasi efektivitasnya oleh HSE.');
      } else if (current.correctiveActionStatus !== 'COMPLETED' || !String(current.correctiveActionEvidence || '').trim() || !String(current.correctiveActionEffectivenessNotes || '').trim() || !current.correctiveActionVerifiedByUserId || !current.correctiveActionVerifiedAt) {
        throw new Error('Insiden belum dapat ditutup: tindakan koreksi harus selesai, bukti pelaksanaan tersedia, dan efektivitas telah diverifikasi HSE.');
      }
      if (!isAdminCGG && isInvestigatorConflict) throw new Error('Investigator tidak boleh menutup insiden yang diinvestigasinya sendiri. Gunakan akun KTT lain.');
    } else if (current.status === 'REVIEWED_KTT' && nextStatus === 'REVIEWED_KTT') {
      const isHseVerifier = isVerified && roles.some(role => ['Foreman Safety', 'SPV HSE'].includes(role));
      const oldItems = current.correctiveActionItems || [];
      if (Object.prototype.hasOwnProperty.call(updates, 'correctiveActionItems')) {
        if (Object.keys(updates).length !== 1) throw new Error('Pembaruan item tindakan harus dikirim secara terpisah.');
        const nextItems = updates.correctiveActionItems || [];
        const oldIds = oldItems.map(item => String(item.id || '').trim());
        const nextIds = nextItems.map(item => String(item.id || '').trim());
        const oldIdSet = new Set(oldIds);
        const nextIdSet = new Set(nextIds);
        if (oldIds.length !== nextIds.length || oldIdSet.size !== oldIds.length || nextIdSet.size !== nextIds.length || oldIds.some(itemId => !itemId || !nextIdSet.has(itemId))) throw new Error('Daftar ID tindakan koreksi tidak boleh ditambah, dihapus, digandakan, atau diganti setelah review.');
        const oldById = new Map(oldItems.map(item => [item.id, item]));
        const changedItems = nextItems.filter(item => JSON.stringify(item) !== JSON.stringify(oldById.get(item.id)));
        if (changedItems.length !== 1 || nextItems.length !== oldItems.length) throw new Error('Satu pembaruan hanya boleh mengubah satu item tindakan koreksi.');
        const changedItem = changedItems[0];
        const oldItem = oldById.get(changedItem.id);
        if (!oldItem) throw new Error('Item tindakan koreksi tidak dikenal.');
        if (String(oldItem.verifiedAt || '').trim() || String(oldItem.verifiedByUserId || '').trim()) throw new Error('Item yang sudah diverifikasi tidak dapat diubah kembali; bukti dan persetujuannya terkunci.');
        if (['id', 'description', 'pic', 'picEmail', 'picUserId', 'targetDate'].some(key => String((changedItem as any)[key] || '') !== String((oldItem as any)[key] || ''))) throw new Error('Identitas dan penugasan item tidak dapat diubah setelah review.');
        const assignedPICId = String(oldItem.picUserId || '').trim();
        const isAssignedPIC = Boolean(assignedPICId ? assignedPICId === actorId && String(oldItem.picEmail || '').trim().toLowerCase() === actorEmail : actorEmail && String(oldItem.picEmail || '').trim().toLowerCase() === actorEmail);
        if (isAssignedPIC) {
          const allowedItemKeys = ['id', 'description', 'pic', 'picEmail', 'picUserId', 'targetDate', 'status', 'evidence', 'evidencePhotoUrl', 'evidencePhotoFileId', 'evidencePhotoFileName', 'evidencePhotoMimeType', 'localEvidencePhotoId', 'effectivenessNotes', 'verifiedBy', 'verifiedByUserId', 'verifiedByEmail', 'verifiedAt'];
          if (Object.keys(changedItem).some(key => !allowedItemKeys.includes(key))) throw new Error('Field item tindakan tidak diizinkan.');
          if (oldItem.status === 'COMPLETED' || String(oldItem.verifiedAt || '').trim()) throw new Error('Item yang sudah selesai tidak dapat diubah kembali oleh PIC.');
          if (!['IN_PROGRESS', 'COMPLETED'].includes(String(changedItem.status || ''))) throw new Error('PIC hanya dapat mengubah status item menjadi IN_PROGRESS atau COMPLETED.');
          if (changedItem.status === 'COMPLETED' && !String(changedItem.evidence || '').trim()) throw new Error('Bukti pelaksanaan wajib diisi sebelum item ditandai selesai.');
          if (oldItem.status === 'IN_PROGRESS' && changedItem.status === 'OPEN') throw new Error('Status item tidak boleh dikembalikan ke OPEN.');
          if (String(changedItem.effectivenessNotes || '') !== String(oldItem.effectivenessNotes || '') || String(changedItem.verifiedBy || '') !== String(oldItem.verifiedBy || '') || String(changedItem.verifiedByUserId || '') !== String(oldItem.verifiedByUserId || '') || String(changedItem.verifiedByEmail || '') !== String(oldItem.verifiedByEmail || '') || String(changedItem.verifiedAt || '') !== String(oldItem.verifiedAt || '')) throw new Error('PIC tidak dapat mengubah verifikasi efektivitas.');
        } else {
          const allowedItemKeys = ['id', 'description', 'pic', 'picEmail', 'picUserId', 'targetDate', 'status', 'evidence', 'evidencePhotoUrl', 'evidencePhotoFileId', 'evidencePhotoFileName', 'evidencePhotoMimeType', 'localEvidencePhotoId', 'effectivenessNotes', 'verifiedBy', 'verifiedByUserId', 'verifiedByEmail', 'verifiedAt'];
          if (Object.keys(changedItem).some(key => !allowedItemKeys.includes(key))) throw new Error('Field item tindakan tidak diizinkan.');
          if (!isHseVerifier || isInvestigatorConflict) throw new Error('Verifikasi efektivitas hanya dapat dilakukan HSE independen.');
          if (String(oldItem.verifiedAt || '').trim()) throw new Error('Efektivitas item ini sudah diverifikasi dan tidak dapat diubah.');
          if (oldItem.status !== 'COMPLETED' || !String(oldItem.evidence || '').trim() || !String(changedItem.effectivenessNotes || '').trim()) throw new Error('Verifikasi item memerlukan status COMPLETED, bukti, dan catatan efektivitas.');
          if (String(changedItem.localEvidencePhotoId || '') !== String(oldItem.localEvidencePhotoId || '') || changedItem.status !== oldItem.status || changedItem.evidence !== oldItem.evidence || String(changedItem.evidencePhotoFileId || '') !== String(oldItem.evidencePhotoFileId || '') || String(changedItem.evidencePhotoUrl || '') !== String(oldItem.evidencePhotoUrl || '') || String(changedItem.evidencePhotoFileName || '') !== String(oldItem.evidencePhotoFileName || '') || String(changedItem.evidencePhotoMimeType || '') !== String(oldItem.evidencePhotoMimeType || '')) throw new Error('HSE hanya dapat mencatat verifikasi efektivitas item.');
          changedItem.verifiedBy = user?.displayName || user?.email || 'HSE';
          changedItem.verifiedByUserId = actorId;
          changedItem.verifiedByEmail = actorEmail;
          changedItem.verifiedAt = new Date().toISOString();
        }
      } else if (oldItems.length === 0) {
        const updateKeys = Object.keys(updates);
        if (isAdminCGG && !String(current.correctiveActionPICUserId || '').trim() && current.correctiveActionStatus !== 'COMPLETED' && !String(current.correctiveActionVerifiedAt || '').trim() && updateKeys.length > 0 && updateKeys.every(key => ['correctiveActionPIC', 'correctiveActionPICEmail'].includes(key))) {
          const legacyPICName = String(updates.correctiveActionPIC || '').trim();
          const legacyPICEmail = String(updates.correctiveActionPICEmail || '').trim().toLowerCase();
          if (!legacyPICName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(legacyPICEmail)) throw new Error('Admin CGG harus mengisi nama dan email akun PIC legacy yang valid.');
        } else {
          const assignedActionPICId = String(current.correctiveActionPICUserId || '').trim();
          const isAssignedActionPIC = Boolean(assignedActionPICId && actorId === assignedActionPICId && actorEmail === String(current.correctiveActionPICEmail || '').trim().toLowerCase());
          if (isAssignedActionPIC) {
            if (current.correctiveActionStatus === 'COMPLETED' || String(current.correctiveActionVerifiedAt || '').trim() || String(current.correctiveActionVerifiedByUserId || '').trim()) throw new Error('Tindakan legacy yang sudah selesai atau diverifikasi tidak dapat diubah kembali oleh PIC.');
            if (Object.keys(updates).some(key => !['correctiveActionStatus', 'correctiveActionEvidence'].includes(key))) throw new Error('PIC hanya dapat memperbarui status dan bukti pelaksanaan.');
            if (!['IN_PROGRESS', 'COMPLETED'].includes(String(updates.correctiveActionStatus || ''))) throw new Error('Status PIC tidak valid.');
            if (updates.correctiveActionStatus === 'COMPLETED' && !String(updates.correctiveActionEvidence || '').trim()) throw new Error('Bukti pelaksanaan wajib diisi.');
          } else {
            if (!isHseVerifier || isInvestigatorConflict || Object.keys(updates).some(key => key !== 'correctiveActionEffectivenessNotes')) throw new Error('HSE independen diperlukan untuk verifikasi efektivitas.');
            if (String(current.correctiveActionVerifiedAt || '').trim() || String(current.correctiveActionVerifiedByUserId || '').trim()) throw new Error('Tindakan legacy sudah diverifikasi dan tidak dapat diverifikasi ulang.');
          if (current.correctiveActionStatus !== 'COMPLETED' || !String(current.correctiveActionEvidence || '').trim() || !String(updates.correctiveActionEffectivenessNotes || '').trim()) throw new Error('Verifikasi efektivitas memerlukan status COMPLETED, bukti, dan catatan.');
          }
        }
      } else throw new Error('Perubahan item tindakan koreksi tidak valid.');
    } else {
      if (!isAdminCGG && !isInvestigator) throw new Error('Pembaruan investigasi hanya dapat dilakukan Foreman Safety atau SPV HSE terverifikasi.');
      if (current.status !== 'INVESTIGATING' || nextStatus !== 'INVESTIGATING') throw new Error('Data investigasi hanya dapat diperbarui selama status Investigating.');
      const allowedKeys = ['fiveWhyAnalysis', 'rootCause', 'correctiveActions', 'correctiveActionItems', 'correctiveActionPIC', 'correctiveActionPICEmail', 'correctiveActionTargetDate', 'timeline'];
      if (Object.keys(updates).some(key => !allowedKeys.includes(key))) throw new Error('Field yang dikirim tidak diizinkan untuk pembaruan investigasi.');
      if (!isAdminCGG && (!actorId || !actorEmail)) throw new Error('Identitas investigator tidak lengkap.');
    }

    const persistedIncidents = await hdosDB.getAll<Incident>('incident');
    const persistedVersion = persistedIncidents.find(incident => incident.id === id)?.updatedAt;
    const serverPayload: Incident = { ...current, ...updates, updatedAt: persistedVersion || current.updatedAt };
    const updated: Incident = { ...serverPayload };
    if (current.status === 'INVESTIGATING' && nextStatus === 'INVESTIGATING') {
      if (!actorId || !actorEmail) throw new Error('Identitas investigator tidak lengkap.');
      updated.investigatorUserIds = investigatorIds.includes(actorId) ? investigatorIds : [...investigatorIds, actorId];
      updated.investigatorEmails = investigatorEmails.includes(actorEmail) ? investigatorEmails : [...investigatorEmails, actorEmail];
      serverPayload.investigatorUserIds = updated.investigatorUserIds;
      serverPayload.investigatorEmails = updated.investigatorEmails;
    }
    if (updates.status === 'REVIEWED_KTT') {
      updated.reviewedBy = user?.displayName || user?.email || 'Reviewer';
      updated.reviewedAt = new Date().toISOString();
      updated.reviewedByUserId = actorId;
      updated.reviewedByEmail = actorEmail;
      updated.reviewedRole = isAdminCGG ? 'Admin CGG' : roles.includes('KTT') ? 'KTT' : roles.includes('SPT') ? 'SPT' : 'SPV';
    }
    if (current.status === 'REVIEWED_KTT' && nextStatus === 'REVIEWED_KTT' && Object.prototype.hasOwnProperty.call(updates, 'correctiveActionEffectivenessNotes')) {
      updated.correctiveActionVerifiedBy = user?.displayName || user?.email || 'HSE';
      updated.correctiveActionVerifiedByUserId = actorId;
      updated.correctiveActionVerifiedByEmail = actorEmail;
      updated.correctiveActionVerifiedAt = new Date().toISOString();
    }
    if (updates.status === 'CLOSED') {
      updated.closedBy = user?.displayName || user?.email || 'KTT';
      updated.closedAt = new Date().toISOString();
      updated.closedByUserId = actorId;
      updated.closedByEmail = actorEmail;
      updated.closedRole = isAdminCGG ? 'Admin CGG' : 'KTT';
    }
    await hdosSync.enqueueBatch(
      [{ storeName: 'incident', item: updated }],
      [{ action: 'UPDATE', entity: 'incident', payload: serverPayload, note: `Pembaruan investigasi insiden ${updated.code}` }]
    );
    this.incidents[index] = updated;
    this.notify();
    hdosEvents.emit('incident:updated', updated);
    return updated;
  }

  async updatePICAStatus(id: string, updates: Partial<PICA>): Promise<PICA | null> {
    this.assertMutationAllowed('pica', updates);
    const index = this.picas.findIndex((p) => p.id === id);
    if (index === -1) return null;

    const current = this.picas[index];
    if (current.status === 'CLOSED') throw new Error('PICA sudah ditutup dan tidak dapat diubah.');
    const sessionUser = AuthState.getUser();
    const uiSessionUser = hdosAuth.getCurrentUser();
    const role = hdosAuth.getCurrentRole();
    const email = String(sessionUser?.email || uiSessionUser?.email || '').trim().toLowerCase();
    // The header/UI session and the central mutation store can refresh at different
    // times. Merge their role snapshots so the same authenticated Admin CGG account
    // does not see the admin action while the store silently applies PIC restrictions.
    const roles = [...new Set([...(sessionUser?.roles || []), ...(uiSessionUser?.role ? [uiSessionUser.role] : [])])];
    const isAssignedPIC = Boolean(current.assignedToEmail && current.assignedToEmail.toLowerCase() === email);
    const isAdminCGG = roles.includes('Admin CGG');
    const isHSEValidator = sessionUser?.roleVerified === true && roles.some(candidateRole => ['Foreman Safety', 'SPV HSE'].includes(candidateRole));
    const roleRank: Record<string, number> = { Foreman: 1, Supervisor: 2, Superintendent: 3, SPV: 4, SPT: 5, KTT: 6, 'Project Manager': 6 };
    const userDepartment = String(sessionUser?.department || '').trim().toLowerCase();
    const sameDepartment = Boolean(userDepartment && userDepartment === String(current.picDepartment || '').trim().toLowerCase());
    const isDepartmentForemanUp = sessionUser?.roleVerified === true && sameDepartment && roles.some(candidateRole => (roleRank[candidateRole] || 0) >= 1);
    const canReturnToPIC = sessionUser?.roleVerified === true && roles.some((candidateRole) => ['Foreman Safety', 'SPV HSE'].includes(candidateRole));
    const currentStages = current.approvalStages || { foreman: false, spvHse: false };
    if (updates.approvalStages) {
      if (Object.keys(updates).length !== 1 || current.status !== 'WAITING_HSE') throw new Error('Persetujuan hanya dapat diperbarui pada PICA yang menunggu validasi HSE.');
      const nextStages = updates.approvalStages;
      const stageKeys = ['foreman', 'spvHse'] as const;
      if (Object.keys(nextStages).some((key) => !stageKeys.includes(key as typeof stageKeys[number])) ||
          stageKeys.some((key) => typeof nextStages[key] !== 'boolean')) throw new Error('Tahapan persetujuan PICA tidak valid.');
      const changedStages = stageKeys.filter((key) => nextStages[key] !== currentStages[key]);
      if (changedStages.length !== 1 || currentStages[changedStages[0]] !== false || nextStages[changedStages[0]] !== true) {
        throw new Error('Satu permintaan hanya boleh menyetujui satu tahapan yang belum disetujui.');
      }
      const stage = changedStages[0];
      const requiredRole = stage === 'foreman' ? 'Foreman Safety' : 'SPV HSE';
      if (sessionUser?.roleVerified !== true || !(sessionUser.roles || []).includes(requiredRole)) {
        throw new Error(`Persetujuan tahap ${requiredRole} hanya dapat dilakukan oleh role terverifikasi.`);
      }
      if (stage === 'spvHse' && currentStages.foreman !== true) throw new Error('Persetujuan Foreman Safety harus diselesaikan terlebih dahulu.');
      if (!sessionUser?.id || !email) throw new Error('Identitas pemberi persetujuan PICA tidak lengkap.');
      if (stage === 'spvHse') {
        if (!current.foremanApprovedByUserId || !current.foremanApprovedByEmail) throw new Error('Identitas persetujuan Foreman Safety belum tercatat. PICA lama harus diverifikasi oleh Admin CGG.');
        if (current.foremanApprovedByUserId === sessionUser.id || current.foremanApprovedByEmail.toLowerCase() === email) throw new Error('Persetujuan Foreman Safety dan SPV HSE wajib dilakukan oleh dua akun yang berbeda.');
      }
    }
    const persistedPicas = await hdosDB.getAll<PICA>('pica');
    const persistedVersion = persistedPicas.find(pica => pica.id === id)?.updatedAt;
    const updated: PICA = { ...current, ...updates, updatedAt: persistedVersion || current.updatedAt, approvalStages: current.approvalStages || { foreman: false, spvHse: false } };
    if (updates.approvalStages) {
      const stage = updates.approvalStages.foreman !== currentStages.foreman ? 'foreman' : 'spvHse';
      const approvedAt = new Date().toISOString();
      if (stage === 'foreman') {
        updated.foremanApprovedByUserId = String(sessionUser?.id || '').trim();
        updated.foremanApprovedByEmail = email;
        updated.foremanApprovedBy = String(sessionUser?.displayName || email);
        updated.foremanApprovedAt = approvedAt;
      } else {
        updated.spvHseApprovedByUserId = String(sessionUser?.id || '').trim();
        updated.spvHseApprovedByEmail = email;
        updated.spvHseApprovedBy = String(sessionUser?.displayName || email);
        updated.spvHseApprovedAt = approvedAt;
      }
    }

    if (updates.status === 'WAITING_HSE') {
      if (!isAssignedPIC && !isDepartmentForemanUp) throw new Error('Pengajuan penyelesaian hanya dapat dilakukan PIC atau Foreman ke atas dari departemen PICA.');
      if (!String(updates.correctiveAction || current.correctiveAction || '').trim()) throw new Error('Tindakan perbaikan wajib diisi.');
      if (current.source === 'HAZARD' && !String(updates.closureMethod || current.closureMethod || '').trim()) throw new Error('Metode penutupan temuan Hazard wajib diisi sebelum diajukan ke HSE.');
      if (!String(updates.evidencePhotoUrl || current.evidencePhotoUrl || '').trim() || !String(updates.evidencePhotoFileId || current.evidencePhotoFileId || '').trim()) throw new Error('Foto bukti penyelesaian wajib diunggah ke Google Drive.');
      updated.status = 'WAITING_HSE';
      updated.submittedAt = new Date().toISOString();
      updated.closeRequestedAt = updated.submittedAt;
      updated.rejectionReason = '';
    } else if (updates.status === 'CLOSED') {
      if (!isAdminCGG && !isHSEValidator) throw new Error('Penutupan PICA hanya dapat dilakukan HSE terverifikasi atau Admin CGG.');
      if (!isAdminCGG && current.status !== 'WAITING_HSE') throw new Error('PICA belum diajukan untuk validasi HSE.');
      // Admin CGG is the system-wide override account: it may close any PICA
      // directly from OPEN/PROGRESS/WAITING_HSE without PIC assignment, staged
      // approvals, corrective-action fields, or evidence prerequisites.
      // Any supplied corrective action/evidence is retained in the record.
      updated.status = 'CLOSED';
      updated.completionDate = new Date().toISOString().split('T')[0];
      updated.hseValidatedBy = sessionUser?.displayName || email;
      updated.hseValidatedRole = isAdminCGG ? 'Admin CGG' : role;
      updated.adminOverride = isAdminCGG;
      updated.hseValidatedAt = new Date().toISOString();
    } else if (updates.status === 'PROGRESS') {
      if (current.status === 'WAITING_HSE') {
        if (!canReturnToPIC) throw new Error('Pengembalian PICA hanya dapat dilakukan Foreman Safety atau SPV HSE yang telah diverifikasi.');
        if (currentStages.foreman === true || currentStages.spvHse === true) throw new Error('PICA tidak dapat dikembalikan setelah proses persetujuan dimulai.');
        if (!String(updates.rejectionReason || '').trim()) throw new Error('Alasan pengembalian wajib diisi.');
      } else if ((!isAssignedPIC && !isDepartmentForemanUp) || !['OPEN', 'PROGRESS'].includes(current.status)) {
        throw new Error('Perubahan status hanya dapat dilakukan PIC atau Foreman ke atas dari departemen PICA.');
      }
      updated.status = 'PROGRESS';
    } else if (updates.status && updates.status !== current.status) {
      throw new Error('Status PICA tidak valid.');
    }

    // Mirror the server-side Hazard closure locally so the Register does not
    // remain stale while this device waits for the PICA UPDATE to synchronize.
    const linkedHazard = updates.status === 'CLOSED' && current.source === 'HAZARD'
      ? this.hazards.find(hazard =>
          hazard.code === current.sourceRefCode &&
          String(hazard.companyCode || '').trim().toUpperCase() === String(current.companyCode || '').trim().toUpperCase()
        )
      : undefined;
    const closedHazard: Hazard | undefined = linkedHazard
      ? { ...linkedHazard, status: 'CLOSED', updatedAt: new Date().toISOString() }
      : undefined;
    const records: Array<{ storeName: 'pica' | 'hazard'; item: PICA | Hazard }> = [
      { storeName: 'pica', item: updated },
      ...(closedHazard ? [{ storeName: 'hazard' as const, item: closedHazard }] : [])
    ];
    // completionDate is server-owned. Sending the optimistic local date back
    // makes GAS reject the entire PATCH as a forged completion timestamp.
    // Keep the existing server value in the request; GAS stamps the real close date.
    const syncPayload = updates.status === 'CLOSED'
      ? { ...updated, completionDate: current.completionDate || '' }
      : updated;
    await hdosSync.enqueueBatch(
      records,
      [{ action: 'UPDATE', entity: 'pica', payload: syncPayload, note: `Tindak lanjut PICA ${updated.code}` }]
    );
    this.picas[index] = updated;
    if (closedHazard) {
      const hazardIndex = this.hazards.findIndex(hazard => hazard.id === closedHazard.id);
      if (hazardIndex >= 0) this.hazards[hazardIndex] = closedHazard;
    }
    this.notify();
    hdosEvents.emit('pica:updated', updated);
    return updated;
  }}

export const hdosStore = new HDOSCentralStore();

export function useHDOSStore() {
  const [, setTick] = useState(0);

  useEffect(() => {
    return hdosStore.subscribe(() => setTick((t) => t + 1));
  }, []);

  return hdosStore;
}
