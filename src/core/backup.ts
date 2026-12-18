import { hdosDB, STORES, type StoreName } from './db';
import { AuthState } from './auth-state';

const BACKUP_FORMAT = 'CGG-HDOS-BACKUP';
const BACKUP_VERSION = 1;
const MAX_BACKUP_BYTES = 100 * 1024 * 1024;

type BackupOwner = {
  userId: string;
  companyCode: string;
  parentCompanyCode: string;
  isAdminCGG?: boolean;
};

type BackupPayload = {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: string;
  owner: BackupOwner;
  stores: Partial<Record<Exclude<StoreName, 'config'>, unknown[]>>;
};

type BackupArchive = BackupPayload & { checksum: string };

function getOwner(): BackupOwner {
  const user = AuthState.getUser();
  if (!user?.id) throw new Error('Sesi pengguna tidak ditemukan. Silakan login kembali.');
  const isAdminCGG = (user.roles || []).includes('Admin CGG');
  const companyCode = String(user.companyCode || (isAdminCGG ? 'CGG' : '')).trim().toUpperCase();
  if (!companyCode) throw new Error('Identitas perusahaan akun tidak tersedia; backup dihentikan.');
  if (isAdminCGG && companyCode !== 'CGG') {
    throw new Error('Identitas perusahaan Admin CGG tidak konsisten. Backup dihentikan.');
  }
  return {
    userId: String(user.id),
    companyCode,
    parentCompanyCode: String(user.parentCompanyCode || '').trim().toUpperCase(),
    isAdminCGG,
  };
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return '{' + Object.keys(object).sort().map(key => JSON.stringify(key) + ':' + stableStringify(object[key])).join(',') + '}';
  }
  return JSON.stringify(value) ?? 'null';
}

async function checksum(payload: BackupPayload): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Browser tidak mendukung pemeriksaan integritas backup.');
  const bytes = new TextEncoder().encode(stableStringify(payload));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function recordUserMatches(record: unknown, owner: BackupOwner): boolean {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return true;
  const userId = (record as Record<string, unknown>).ownerUserId;
  return typeof userId !== 'string' || !userId.trim() || userId === owner.userId;
}

function recordTenantMatches(record: unknown, owner: BackupOwner): boolean {
  if (owner.isAdminCGG) return true;
  if (!record || typeof record !== 'object' || Array.isArray(record)) return true;
  const item = record as Record<string, unknown>;
  const company = String(item.companyCode || item.contractorCode || item.ownerCompanyCode || '').trim().toUpperCase();
  const subkon = String(item.subcontractorCode || item.subkonCode || '').trim().toUpperCase();
  const parent = String(item.parentCompanyCode || '').trim().toUpperCase();

  // A Subkon backup is strictly limited to its own operating company.
  // Its parentCompanyCode identifies the Contractor, not an additional tenant
  // whose records it may export. A Contractor root may include its registered
  // Subkon records through the parent/subkon fields.
  if (owner.parentCompanyCode) {
    return company === owner.companyCode || subkon === owner.companyCode;
  }
  return !company && !subkon && !parent
    ? true
    : company === owner.companyCode || subkon === owner.companyCode || parent === owner.companyCode;
}


async function encodeBinary(value: unknown): Promise<unknown> {
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    const bytes = new Uint8Array(await value.arrayBuffer());
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return { __hdosBackupBinary: 'blob', type: value.type, base64: btoa(binary) };
  }
  if (value instanceof ArrayBuffer) {
    const bytes = new Uint8Array(value);
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    return { __hdosBackupBinary: 'arraybuffer', base64: btoa(binary) };
  }
  if (Array.isArray(value)) return Promise.all(value.map(encodeBinary));
  if (value && typeof value === 'object') {
    const entries = await Promise.all(Object.entries(value as Record<string, unknown>).map(async ([key, item]) => [key, await encodeBinary(item)] as const));
    return Object.fromEntries(entries);
  }
  return value;
}

function decodeBinary(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeBinary);
  if (value && typeof value === 'object') {
    const item = value as Record<string, unknown>;
    if ((item.__hdosBackupBinary === 'blob' || item.__hdosBackupBinary === 'arraybuffer') && typeof item.base64 === 'string') {
      const binary = atob(item.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return item.__hdosBackupBinary === 'blob'
        ? new Blob([bytes], { type: String(item.type || 'application/octet-stream') })
        : bytes.buffer;
    }
    return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, decodeBinary(child)]));
  }
  return value;
}

export const hdosBackup = {
  async create(): Promise<{ blob: Blob; filename: string; records: number }> {
    const owner = getOwner();
    const stores: BackupPayload['stores'] = {};
    let records = 0;
    const includedStores = STORES.filter(storeName => storeName !== 'config');
    // Capture every local store in one IndexedDB readonly transaction. This
    // prevents a multi-module export from combining pre-write and post-write data.
    const localSnapshot = await hdosDB.getAllBundle(includedStores);

    for (const storeName of STORES) {
      // The config store may contain device/session configuration and is deliberately
      // excluded. Authentication credentials are never part of a portable backup.
      if (storeName === 'config') continue;
      const all = (localSnapshot[storeName] || []) as unknown[];
      const scoped = storeName === 'queue'
        ? all.filter(value => {
            if (!value || typeof value !== 'object') return false;
            const item = value as Record<string, unknown>;
            return item.ownerUserId === owner.userId && item.ownerCompanyCode === owner.companyCode;
          }).map(value => {
            const item = value as Record<string, unknown>;
            // A portable backup is a snapshot, not an instruction to replay
            // cloud mutations. Every exported queue item is quarantined so
            // restoring an old archive cannot silently duplicate CREATE/UPDATE/DELETE.
            return {
              ...item,
              status: 'CONFLICT',
              retryCount: Math.max(Number(item.retryCount) || 0, 99),
              syncStartedAt: undefined,
              error: 'Antrean dari backup ditahan. Periksa status database utama sebelum pemulihan manual; item tidak dikirim otomatis.',
            };
          })
        : storeName === 'photos'
          ? all.filter(value => {
              if (!value || typeof value !== 'object') return false;
              const photo = value as Record<string, unknown>;
              return photo.ownerUserId === owner.userId &&
                photo.ownerCompanyCode === owner.companyCode &&
                recordTenantMatches(value, owner);
            })
          : all.filter(value => recordUserMatches(value, owner) && recordTenantMatches(value, owner));
      stores[storeName as Exclude<StoreName, 'config'>] = await encodeBinary(scoped) as unknown[];
      records += scoped.length;
    }

    const payload: BackupPayload = {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: new Date().toISOString(),
      owner,
      stores,
    };
    const canonicalPayload = JSON.parse(JSON.stringify(payload)) as BackupPayload;
    const archive: BackupArchive = { ...canonicalPayload, checksum: await checksum(canonicalPayload) };
    const serialized = JSON.stringify(archive);
    const backupBlob = new Blob([serialized], { type: 'application/json' });
    if (backupBlob.size <= 0 || backupBlob.size > MAX_BACKUP_BYTES) {
      throw new Error('Backup melebihi batas 100 MB setelah lampiran dikodekan. Kurangi jumlah/ukuran foto atau ekspor data secara bertahap.');
    }
    const date = new Date().toISOString().replace(/[:.]/g, '-');
    return {
      blob: backupBlob,
      filename: `CGG_HDOS_BACKUP_${owner.companyCode}_${date}.json`,
      records,
    };
  },

  async restore(file: File): Promise<{ restored: number; skipped: number; createdAt: string }> {
    const owner = getOwner();
    if (file.size <= 0 || file.size > MAX_BACKUP_BYTES) {
      throw new Error('Ukuran file backup tidak valid atau melebihi batas 100 MB.');
    }
    let archive: BackupArchive;
    try {
      archive = JSON.parse(await file.text()) as BackupArchive;
    } catch {
      throw new Error('File backup bukan JSON yang valid atau file rusak.');
    }
    if (!archive || archive.format !== BACKUP_FORMAT || archive.version !== BACKUP_VERSION ||
        !archive.stores || typeof archive.stores !== 'object' || Array.isArray(archive.stores) ||
        !archive.owner || typeof archive.owner !== 'object' ||
        typeof archive.owner.userId !== 'string' || !archive.owner.userId.trim() ||
        typeof archive.owner.companyCode !== 'string' || !archive.owner.companyCode.trim() ||
        typeof archive.owner.parentCompanyCode !== 'string' ||
        (archive.owner.isAdminCGG !== undefined && typeof archive.owner.isAdminCGG !== 'boolean') ||
        typeof archive.createdAt !== 'string' || !Number.isFinite(Date.parse(archive.createdAt)) ||
        typeof archive.checksum !== 'string' || !/^[a-f0-9]{64}$/i.test(archive.checksum)) {
      throw new Error('Metadata backup tidak lengkap, format tidak dikenali, atau versi tidak didukung.');
    }
    const allowedStores = new Set<string>(STORES.filter(storeName => storeName !== 'config'));
    for (const key of Object.keys(archive.stores)) {
      if (!allowedStores.has(key as StoreName)) {
        throw new Error(`Backup memuat modul penyimpanan yang tidak dikenal: ${key}.`);
      }
    }
    if (archive.owner.userId !== owner.userId) {
      throw new Error('Backup dibuat oleh akun pengguna yang berbeda. Login dengan akun asal untuk memulihkan backup ini.');
    }
    if (archive.owner.companyCode !== owner.companyCode ||
        archive.owner.parentCompanyCode !== owner.parentCompanyCode ||
        (archive.owner.isAdminCGG === true && !owner.isAdminCGG)) {
      throw new Error('Backup berasal dari perusahaan atau cakupan kontraktor yang berbeda. Pemulihan dibatalkan.');
    }

    const payload: BackupPayload = {
      format: archive.format,
      version: archive.version,
      createdAt: archive.createdAt,
      owner: archive.owner,
      stores: archive.stores,
    };
    const expected = await checksum(payload);
    if (expected !== archive.checksum) throw new Error('Pemeriksaan integritas gagal. File backup mungkin berubah atau rusak.');

    const changes: Array<{ storeName: StoreName; records: Array<{ id: string }> }> = [];
    let restored = 0;
    let skipped = 0;

    for (const storeName of STORES) {
      if (storeName === 'config') continue;
      const raw = archive.stores[storeName as Exclude<StoreName, 'config'>];
      if (raw === undefined) continue;
      if (!Array.isArray(raw)) throw new Error(`Struktur data backup untuk ${storeName} tidak valid.`);

      const valid: Array<Record<string, unknown> & { id: string }> = [];
      const seenIds = new Set<string>();
      for (const encodedCandidate of raw) {
        const candidate = decodeBinary(encodedCandidate);
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate) ||
            typeof (candidate as Record<string, unknown>).id !== 'string' ||
            !(candidate as Record<string, unknown>).id) {
          skipped++;
          continue;
        }
        const decodedItem = candidate as Record<string, unknown> & { id: string };
        // Never replay writes merely because they were present in a portable
        // backup. This also protects older archives that encoded PENDING queue
        // entries before the quarantine rule was introduced.
        const item = storeName === 'queue'
          ? {
              ...decodedItem,
              status: 'CONFLICT',
              retryCount: Math.max(Number(decodedItem.retryCount) || 0, 99),
              syncStartedAt: undefined,
              error: 'Antrean dari backup ditahan. Cocokkan dengan database utama sebelum pemulihan manual; tidak dikirim otomatis.',
            } as Record<string, unknown> & { id: string }
          : decodedItem;
        if (storeName === 'photos') {
          const isSia = item.kind === 'contractor-sia';
          const allowedMimeTypes = isSia
            ? ['application/pdf', 'image/jpeg', 'image/png']
            : ['image/jpeg', 'image/png', 'image/webp'];
          const maxBytes = isSia ? 10 * 1024 * 1024 : 5 * 1024 * 1024;
          if (!(item.blob instanceof Blob) || typeof item.mimeType !== 'string' ||
              !allowedMimeTypes.includes(item.mimeType) || item.blob.type !== item.mimeType ||
              typeof item.size !== 'number' || !Number.isFinite(item.size) ||
              item.size <= 0 || item.size > maxBytes || item.blob.size !== item.size ||
              typeof item.fileName !== 'string' || !item.fileName.trim() ||
              typeof item.createdAt !== 'string' || !Number.isFinite(Date.parse(item.createdAt)) ||
              (isSia && (typeof item.fleetId !== 'string' || !item.fleetId.trim()))) {
            throw new Error(`Lampiran pada backup modul photos tidak valid atau tidak sesuai batas ukuran/format: ${item.id}.`);
          }
        }
        if (seenIds.has(item.id)) {
          throw new Error(`Backup memiliki ID duplikat pada modul ${storeName}: ${item.id}.`);
        }
        seenIds.add(item.id);
        if (!recordUserMatches(item, owner) || !recordTenantMatches(item, owner) ||
            (storeName === 'photos' &&
              (item.ownerUserId !== owner.userId || item.ownerCompanyCode !== owner.companyCode))) {
          skipped++;
          continue;
        }
        if (storeName === 'queue') {
          const allowedEntities = new Set([
            'inspection', 'hazard', 'incident', 'pica', 'repository',
            'contractor', 'contractor-report', 'contractor-sia',
          ]);
          const allowedActions = new Set(['CREATE', 'UPDATE', 'DELETE']);
          const allowedStatuses = new Set(['PENDING', 'SYNCING', 'SYNCED', 'CONFLICT', 'RESOLVED']);
          const queueTimestamp = Date.parse(String(item.timestamp || ''));
          if (!allowedEntities.has(String(item.entity)) ||
              !allowedActions.has(String(item.action)) ||
              !allowedStatuses.has(String(item.status)) ||
              !Number.isFinite(queueTimestamp) ||
              typeof item.retryCount !== 'number' || !Number.isInteger(item.retryCount) ||
              item.retryCount < 0 ||
              !item.payload || typeof item.payload !== 'object' || Array.isArray(item.payload) ||
              typeof (item.payload as Record<string, unknown>).id !== 'string' ||
              !String((item.payload as Record<string, unknown>).id || '').trim()) {
            throw new Error(`Struktur antrean backup tidak valid untuk item ${item.id}. Pemulihan dibatalkan agar antrean rusak tidak masuk ke proses sinkronisasi.`);
          }
          if (item.ownerUserId !== owner.userId || item.ownerCompanyCode !== owner.companyCode) {
            skipped++;
            continue;
          }
          if (item.status === 'SYNCING') {
            item.status = 'PENDING';
            delete item.syncStartedAt;
          }
        }
        valid.push(item);
      }
      if (valid.length) {
        changes.push({ storeName, records: valid });
        restored += valid.length;
      }
    }

    // Validate attachment dependencies before the first write. A restored
    // queue item that references a missing local Blob can never complete its
    // upload and would otherwise remain stuck as a misleading pending task.
    const restoredPhotos = new Map(
      (changes.find(change => change.storeName === 'photos')?.records || [])
        .map(record => [record.id, record as Record<string, unknown>]),
    );
    // Add-only restore keeps an existing local ID instead of replacing it.
    // Resolve queue dependencies against the record that will actually remain
    // after restore (existing record wins over an archive collision).
    const existingPhotos = await hdosDB.getAll<Record<string, unknown>>('photos');
    const effectivePhotos = new Map(restoredPhotos);
    for (const photo of existingPhotos) {
      if (typeof photo.id === 'string') effectivePhotos.set(photo.id, photo);
    }
    const restoredQueue = changes.find(change => change.storeName === 'queue')?.records || [];
    for (const queueRecord of restoredQueue) {
      const queueItem = queueRecord as Record<string, unknown> & { id: string };
      const payload = queueItem.payload;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) continue;
      const queuePayload = payload as Record<string, unknown>;

      if (typeof queuePayload.localPhotoId === 'string' && queuePayload.localPhotoId) {
        const photo = effectivePhotos.get(queuePayload.localPhotoId);
        if (!photo || photo.kind === 'contractor-sia' ||
            photo.ownerUserId !== owner.userId || photo.ownerCompanyCode !== owner.companyCode) {
          throw new Error(
            `Antrean ${queueItem.id} merujuk foto operasional ${queuePayload.localPhotoId} yang tidak tersedia, salah jenis, atau bukan milik akun aktif. Pemulihan dibatalkan.`,
          );
        }
      }

      if (typeof queuePayload.localDocumentId === 'string' && queuePayload.localDocumentId) {
        const document = effectivePhotos.get(queuePayload.localDocumentId);
        if (!document || document.kind !== 'contractor-sia' ||
            document.ownerUserId !== owner.userId || document.ownerCompanyCode !== owner.companyCode ||
            (typeof queuePayload.fleetId === 'string' && document.fleetId !== queuePayload.fleetId)) {
          throw new Error(
            `Antrean ${queueItem.id} merujuk dokumen SIA ${queuePayload.localDocumentId} yang tidak tersedia, bukan milik akun aktif, atau tidak cocok dengan unit. Pemulihan dibatalkan.`,
          );
        }
      }
    }

    // Blob evidence must be stored by IndexedDB. The localStorage fallback
    // cannot serialize Blob bytes and must never report a false successful restore.
    const hasBinaryAttachments = (changes.find(change => change.storeName === 'photos')?.records || [])
      .some(record => (record as Record<string, unknown>).blob instanceof Blob);
    if (hasBinaryAttachments && (typeof window === 'undefined' || !window.indexedDB)) {
      throw new Error('Perangkat tidak menyediakan IndexedDB. Backup berisi foto/dokumen sehingga pemulihan aman tidak dapat dilakukan pada perangkat ini.');
    }

    // Add-only restore: an ID collision is skipped, never overwritten. The
    // IndexedDB read/write transaction checks IDs and inserts all missing records
    // atomically across stores; existing local work remains untouched.
    const result = await hdosDB.insertSnapshotBundle(changes);
    restored = result.inserted;
    skipped += result.skipped;
    return { restored, skipped, createdAt: String(archive.createdAt || '') };
  },
};
