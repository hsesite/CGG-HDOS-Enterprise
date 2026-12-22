import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FolderGit2,
  Plus,
  Search,
  Download,
  Shield,
  Upload,
  FileText,
  ClipboardList,
  Trash2,
  X,
  AlertCircle,
  CheckCircle,
} from 'lucide-react';
import { useHDOSStore } from '../../core/store';
import { DocumentItem, FormDefinition, DocumentLevel, DocumentControlMetadata } from '../../core/types';
import { hdosAuth } from '../../core/auth';
import { getCurrentUser as getSessionUser } from '../../core/auth-utils';
import { canDownloadDocuments } from '../../core/access-policy';
import { ApiError, hseApi, type ApiUser } from '../../core/api';
import { hdosDB } from '../../core/db';
import { extractDocumentText, extractChecklistItemsFromDocument, renderDocumentPreviewHtml } from '../../core/document-parser';

type StoredDocumentFile = {
  id: string;
  documentId?: string;
  /** Local binary cache is private to the account that uploaded it. */
  ownerUserId?: string;
  ownerCompanyCode?: string;
  blob?: Blob;
  file?: Blob;
  fileName?: string;
  mimeType?: string;
  size?: number;
  uploadedAt?: string;
  savedAt?: string;
};

const canUseLocalDocumentFile = (
  stored: StoredDocumentFile | null | undefined,
  doc: DocumentItem,
  user: ApiUser | null
): stored is StoredDocumentFile => Boolean(
  stored &&
  user?.id &&
  doc.ownerUserId &&
  (!stored.ownerUserId || stored.ownerUserId === user.id) &&
  doc.ownerUserId === user.id &&
  (!stored.ownerCompanyCode || String(stored.ownerCompanyCode).trim().toUpperCase() === String(user.companyCode || '').trim().toUpperCase()) &&
  String(doc.companyCode || '').trim().toUpperCase() === String(user.companyCode || '').trim().toUpperCase()
);


const canUseCachedRepositoryFile = (
  stored: StoredDocumentFile | null | undefined,
  doc: DocumentItem,
  user: ApiUser | null
): stored is StoredDocumentFile => Boolean(
  stored && user?.id && stored.documentId === doc.id &&
  stored.ownerUserId === user.id &&
  String(stored.ownerCompanyCode || '').trim().toUpperCase() === String(user.companyCode || '').trim().toUpperCase() &&
  String(doc.companyCode || '').trim().toUpperCase() === String(user.companyCode || '').trim().toUpperCase() &&
  (stored.blob || stored.file)
);

const base64ToBlob = (base64: string, mimeType: string): Blob => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
};

type RepositorySessionSnapshot = {
  token: string | null;
  userId: string;
  companyCode: string;
  parentCompanyCode: string;
};

const captureRepositorySession = (): RepositorySessionSnapshot => {
  const user = getSessionUser() as ApiUser | null;
  return {
    token: hseApi.authToken,
    userId: String(user?.id || ''),
    companyCode: String(user?.companyCode || '').trim().toUpperCase(),
    parentCompanyCode: String(user?.parentCompanyCode || '').trim().toUpperCase(),
  };
};

const isRepositorySessionCurrent = (snapshot: RepositorySessionSnapshot): boolean => {
  const user = getSessionUser() as ApiUser | null;
  return hseApi.authToken === snapshot.token &&
    String(user?.id || '') === snapshot.userId &&
    String(user?.companyCode || '').trim().toUpperCase() === snapshot.companyCode &&
    String(user?.parentCompanyCode || '').trim().toUpperCase() === snapshot.parentCompanyCode;
};

const assertRepositorySessionCurrent = (snapshot: RepositorySessionSnapshot): void => {
  if (!isRepositorySessionCurrent(snapshot)) {
    throw new Error('Sesi atau perusahaan aktif berubah saat dokumen diproses. Operasi dibatalkan; silakan ulangi dari akun aktif.');
  }
};

const fileToBase64 = (file: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error('Berkas gagal dibaca untuk sinkronisasi pusat.'));
  reader.onload = () => {
    const result = String(reader.result || '');
    const comma = result.indexOf(',');
    resolve(comma >= 0 ? result.slice(comma + 1) : result);
  };
  reader.readAsDataURL(file);
});

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const DOCUMENT_FILE_PREFIX = 'document-file-';
const getDocumentFileCacheId = (documentId: string, userId: string): string =>
  `${DOCUMENT_FILE_PREFIX}${encodeURIComponent(userId)}-${documentId}`;

const getFileType = (fileName: string): DocumentItem['fileType'] | null => {
  const extension = fileName.split('.').pop()?.toLowerCase();

  if (extension === 'pdf') return 'PDF';
  if (extension === 'docx') return 'DOCX';
  if (extension === 'xlsx') return 'XLSX';

  return null;
};

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const getErrorMessage = (error: unknown): string => {
  return error instanceof Error ? error.message : 'Terjadi kesalahan yang tidak diketahui.';
};

type DocumentRegisterPreview = {
  sourceDocumentNumber: string;
  revisionStatus: string;
  documentControl: DocumentControlMetadata;
};

const REGISTER_MISSING = '-';

const extractDocumentTitle = (text: string, fileName: string): string => {
  const lines = text.split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const titleLine = lines.slice(0, 30).find((line) =>
    line.length >= 6
    && line.length <= 180
    && /\b(form|sop|prosedur|instruksi kerja|checklist|pemeriksaan|inspeksi|manual mutu|kebijakan|work instruction|standard operating procedure)\b/i.test(line)
    && !/^(pt\.?\s|no\.?\s|nomor\s|page\s|halaman\s|departemen\s|jenis kendaraan)/i.test(line)
    && !/^(hal-hal yang diperiksa|kondisi aktual|tingkat risiko|kode bahaya|keterangan)$/i.test(line)
  );
  return titleLine || fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
};

const readRegisterValue = (text: string, patterns: RegExp[]): string => {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const captured = match ? match.slice(1).reverse().find((part) => Boolean(part?.trim())) : undefined;
    const value = captured?.replace(/\s+/g, ' ').trim();
    if (value) return value.replace(/[|;]+$/, '').trim() || REGISTER_MISSING;
  }
  return REGISTER_MISSING;
};

const parseDocumentRegister = (
  text: string,
  fileName: string,
  category: DocumentItem['category'],
  title: string
): DocumentRegisterPreview => {
  const normalized = text
    .replace(/\u00a0/g, ' ')
    .replace(/\r/g, '\n')
    // PDF text extraction may insert spaces around visual separators or return
    // typographic slash/dash characters. Canonicalize them before register matching.
    .replace(/[／⁄]/g, '/')
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/\s*([/._-])\s*/g, '$1');
  // Match the full register label (for example, "No Dok" or "Nomor Dokumen")
  // before capturing its value. The older expression could mistake the word
  // "Dok" in the label itself for the document number.
  const sourceDocumentNumber = readRegisterValue(normalized, [
    // Number in official headers/tables, including Word tables split across cells/newlines:
    // "No Dokumen : 047/Form-HSE-CGG/2026".
    /\b(?:nomor\s+dokumen|no\.?\s*dok(?:umen)?|document\s*(?:no\.?|number|id))\s*[\s:：=|]{0,24}([0-9]{1,4}\s*\/\s*[A-Z][A-Z0-9-]*(?:\s*\/\s*[A-Z0-9-]+)+)/i,
    // Common cover-page numbering: "No. 012/Form-CGG/2025".
    // Fallback: detect the formal number anywhere in extracted DOCX/PDF/XLSX text.
    // This handles files where Word splits the "No Dokumen" label and value into separate cells.
    /\b([0-9]{1,4}\s*\/\s*[A-Z][A-Z0-9-]*(?:\s*\/\s*[A-Z0-9-]+)+)\b/i,
    /\b(?:no\.?|nomor)\s+([0-9]{1,4}\s*\/\s*[A-Z][A-Z0-9-]*(?:\s*\/\s*[A-Z0-9-]+)+)/i,
    // Register labels such as "No Dok: CGG-HSE-SOP-001".
    /\b(?:nomor\s+dokumen|no\.?\s*dok(?:umen)?|document\s*(?:no\.?|number|id))\s*[:：=|]\s*([A-Z0-9][A-Z0-9./_-]{2,})/i,
    /\b(?:nomor\s+dokumen|no\.?\s*dok(?:umen)?|document\s*(?:no\.?|number|id))\s+([A-Z0-9][A-Z0-9./_-]{2,})/i,
    /\bnomor\s*[:：=|]\s*([A-Z0-9][A-Z0-9./_-]{2,})/i,
    /\bno\.?\s*[:：=|]\s*([A-Z0-9][A-Z0-9./_-]{2,})/i,
  ]).replace(/^(?:dok|dokumen|nomor|no|document|number)$/i, REGISTER_MISSING).replace(/\s*\/\s*/g, '/');
  const revisionMatch = normalized.match(/\b(?:rev(?:isi)?\.?|revisi)\s*[:：.]?\s*(?:ke[- ]?)?([0-9]{1,2})\b/i);
  const parsedRevision = revisionMatch && Number(revisionMatch[1]) >= 0 && Number(revisionMatch[1]) <= 4
    ? revisionMatch[1]
    : REGISTER_MISSING;
  const levelMatch = normalized.match(/\b(Level\s*[1-4])\s*[-:–]?\s*([^\n|]*)/i);
  const inferredLevel = inferDocumentLevel(category, title || fileName.replace(/\.[^.]+$/, ''));
  const documentLevel = levelMatch
    ? (levelMatch[1].toLowerCase().replace(/\s+/g, ' ') === 'level 1' ? 'Level 1 - Manual Mutu'
      : levelMatch[1].toLowerCase().replace(/\s+/g, ' ') === 'level 2' ? 'Level 2 - Prosedur'
        : levelMatch[1].toLowerCase().replace(/\s+/g, ' ') === 'level 3' ? 'Level 3 - Instruksi Kerja'
          : 'Level 4 - Record, Form, Attachment')
    : inferredLevel;
  const explicitDocumentType = readRegisterValue(normalized, [
    /(?:jenis\s+dokumen|document\s+type)\s*[:：]\s*([^\n]+)/i,
  ]);
  const documentControl: DocumentControlMetadata = {
    department: readRegisterValue(normalized, [/(?:departemen|department|dept\.?)\s*[:：]\s*([^\n]+)/i]),
    registerNo: REGISTER_MISSING,
    documentLevel,
    documentType: explicitDocumentType !== REGISTER_MISSING ? explicitDocumentType : inferDocumentType(category, title || fileName),
    sourceDocumentNumber,
    revisionStatus: parsedRevision,
    approvalDate: readRegisterValue(normalized, [/(?:tanggal\s+pengesahan|tanggal\s+persetujuan|approval\s+date|effective\s+date)\s*[:：]\s*([^\n]+)/i]),
    remarks: readRegisterValue(normalized, [/(?:keterangan|remarks)\s*[:：]\s*([^\n]+)/i]),
    weight: readRegisterValue(normalized, [/\bWEIGHT\s*[:：]?\s*([^\n]+)/i]),
    activeWeight: readRegisterValue(normalized, [/\bACT\s*WEIGHT\s*[:：]?\s*([^\n]+)/i]),
    softCopyFiling: readRegisterValue(normalized, [/(?:SOFT\s*COPY|FILING\s*SOFT\s*COPY)\s*[:：]?\s*([^\n]+)/i]),
    hardCopyFiling: readRegisterValue(normalized, [/(?:HARD\s*COPY|FILING\s*HARD\s*COPY)\s*[:：]?\s*([^\n]+)/i]),
    planDistribution: readRegisterValue(normalized, [/\bPLAN\s*MP\s*[:：]?\s*([^\n]+)/i]),
    actualDistribution: readRegisterValue(normalized, [/\bACTUAL\s*DISTRIBUSI\s*[:：]?\s*([^\n]+)/i]),
    distributedTo: readRegisterValue(normalized, [/(?:NAMA\s*MP\s*TERDISTRIBUSI|DISTRIBUTED\s*TO)\s*[:：]?\s*([^\n]+)/i]),
    user: readRegisterValue(normalized, [/\bUSER\s*[:：]\s*([^\n]+)/i]),
  };
  return { sourceDocumentNumber, revisionStatus: parsedRevision, documentControl };
};

const checklistSectionLabel = (section?: string): string => {
  switch (section) {
    case 'HD_CMT': return 'HD/CMT';
    case 'FUEL_LUBE': return 'Fuel Truck / Lube Truck';
    case 'WATER_TRUCK': return 'Water Truck';
    default: return 'Pemeriksaan Umum';
  }
};

const formatChecklistQuestion = (item: { question: string; section?: string }): string =>
  `[${checklistSectionLabel(item.section)}] ${item.question}`;

const inferDocumentLevel = (category: DocumentItem['category'], title: string): DocumentLevel => {
  const value = title.toLocaleLowerCase('id-ID');
  if (/manual mutu|kebijakan|policy|ruang lingkup perusahaan|kepemilikan aset|bispro|regulasi|tanggung jawab perusahaan/.test(value) || category === 'Kebijakan') {
    return 'Level 1 - Manual Mutu';
  }
  if (/instruksi kerja|\bwi\b|sertifikasi alat|sertifikasi sdm|job desc|job description|matriks kompetensi|matrix kompetensi|legal kontrak|standar kerja/.test(value) || category === 'WI') {
    return 'Level 3 - Instruksi Kerja';
  }
  if (/checklist|check list|rekaman|record|attachment|formulir|\bform\b|inspeksi|inspection|incident|insiden|pica|mom|minutes of meeting/.test(value) || ['Form', 'Inspection', 'Incident', 'PICA'].includes(category)) {
    return 'Level 4 - Record, Form, Attachment';
  }
  return 'Level 2 - Prosedur';
};

const inferDocumentType = (category: DocumentItem['category'], title: string): string => {
  const level = inferDocumentLevel(category, title);
  if (category === 'JSA') return 'Job Safety Analysis (JSA)';
  if (category === 'IBPR') return 'Identifikasi Bahaya, Penilaian Risiko, dan Pengendalian Risiko (IBPR)';
  if (category === 'Memo') return 'Memo';
  if (category === 'Work Permit') return 'Izin Kerja (Work Permit)';
  if (category === 'Lainnya') return 'Dokumen SMKP lainnya';
  if (category === 'Kebijakan') return 'Kebijakan';
  if (level === 'Level 1 - Manual Mutu') return 'Manual Mutu / Kebijakan';
  if (level === 'Level 2 - Prosedur') return 'Prosedur / SOP';
  if (level === 'Level 3 - Instruksi Kerja') return 'Instruksi Kerja / WI';
  return 'Record / Form / Attachment';
};


const MobileSafePdfPreview: React.FC<{ fileUrl: string; fileName: string }> = ({ fileUrl, fileName }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<any>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Render the PDF page into a canvas instead of relying on Android's
  // inconsistent Blob URL / iframe hand-off. Only one page is rendered at a
  // time to keep memory and CPU use bounded on low-spec phones.
  useEffect(() => {
    let cancelled = false;
    let pdfDocument: any = null;
    setLoading(true);
    setError('');
    setPageNumber(1);
    setPageCount(0);

    const loadPdf = async () => {
      try {
        const [pdfjsLib, pdfWorker, response] = await Promise.all([
          import('pdfjs-dist'),
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
          fetch(fileUrl),
        ]);
        if (!response.ok) throw new Error('File PDF tidak dapat dibaca dari penyimpanan perangkat.');
        pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker.default;
        const data = new Uint8Array(await response.arrayBuffer());
        const loadingTask = pdfjsLib.getDocument({ data });
        pdfDocument = await loadingTask.promise;
        if (cancelled) {
          await pdfDocument.destroy();
          return;
        }
        pdfRef.current = pdfDocument;
        setPageCount(pdfDocument.numPages);
        setLoading(false);
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : 'PDF gagal ditampilkan.');
          setLoading(false);
        }
      }
    };

    void loadPdf();
    return () => {
      cancelled = true;
      pdfRef.current = null;
      if (pdfDocument) void pdfDocument.destroy();
    };
  }, [fileUrl]);

  useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel: () => void } | null = null;
    const renderPage = async () => {
      const pdf = pdfRef.current;
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!pdf || !canvas || !container || !pageCount) return;
      setLoading(true);
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const availableWidth = Math.max(240, container.clientWidth - 24);
        const scale = Math.min(1.5, availableWidth / baseViewport.width);
        const viewport = page.getViewport({ scale });
        const outputScale = Math.min(window.devicePixelRatio || 1, 1.5);
        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas PDF tidak tersedia pada browser ini.');
        renderTask = page.render({
          canvasContext: context,
          viewport,
          transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
        });
        await (renderTask as any).promise;
        if (!cancelled) setLoading(false);
      } catch (cause) {
        if (!cancelled && (cause as any)?.name !== 'RenderingCancelledException') {
          setError(cause instanceof Error ? cause.message : 'Halaman PDF gagal dirender.');
          setLoading(false);
        }
      }
    };
    void renderPage();
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pageNumber, pageCount]);

  return (
    <div className="flex h-full min-h-64 min-w-0 flex-col overflow-hidden rounded-xl bg-[#202124]">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-3 py-2 text-xs text-neutral-200">
        <span className="min-w-0 truncate">{fileName}</span>
        <span className="shrink-0 text-neutral-400">{pageCount ? `${pageNumber} / ${pageCount}` : 'PDF'}</span>
      </div>
      <div ref={containerRef} className="relative min-h-0 flex-1 overflow-auto bg-[#303238] p-3">
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#202124]/80 text-sm text-neutral-200">
            Memuat halaman PDF...
          </div>
        )}
        {error ? (
          <div className="flex min-h-48 items-center justify-center p-4 text-center text-sm text-amber-200">{error}</div>
        ) : (
          <div className="flex min-w-full justify-center">
            <canvas ref={canvasRef} className="max-w-full bg-white shadow-lg" />
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 px-3 py-2">
        <button type="button" onClick={() => setPageNumber((page) => Math.max(1, page - 1))} disabled={pageNumber <= 1 || loading} className="rounded-lg border border-white/15 px-4 py-2 text-sm text-white disabled:opacity-40">Sebelumnya</button>
        <span className="text-xs text-neutral-400">{pageCount ? `Halaman ${pageNumber} dari ${pageCount}` : 'Menyiapkan dokumen'}</span>
        <button type="button" onClick={() => setPageNumber((page) => Math.min(pageCount, page + 1))} disabled={!pageCount || pageNumber >= pageCount || loading} className="rounded-lg border border-white/15 px-4 py-2 text-sm text-white disabled:opacity-40">Berikutnya</button>
      </div>
    </div>
  );
};

export const RepositoryModule: React.FC = () => {
  const store = useHDOSStore();
  const currentUser = hdosAuth.getCurrentUser();
  const sessionUser = getSessionUser() as ApiUser | null;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewRequestRef = useRef(0);

  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDoc, setSelectedDoc] = useState<DocumentItem | null>(null);
  const [mobileActionDoc, setMobileActionDoc] = useState<DocumentItem | null>(null);
  const [mobileDetailDoc, setMobileDetailDoc] = useState<DocumentItem | null>(null);
  const [modalNewDocOpen, setModalNewDocOpen] = useState(false);
  const [modalBulkUploadOpen, setModalBulkUploadOpen] = useState(false);
  const [bulkItems, setBulkItems] = useState<Array<{ id: string; file: File; title: string; category: DocumentItem['category']; number: string; preview: DocumentRegisterPreview; status: 'READY' | 'UPLOADING' | 'SUCCESS' | 'FAILED' | 'DUPLICATE'; message?: string }>>([]);
  const [bulkProcessing, setBulkProcessing] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DocumentItem['category']>('SOP');
  const [smkpElement, setSmkpElement] = useState('Elemen IV: Pengendalian Operasional');
  const [summary, setSummary] = useState('');
const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [registerPreview, setRegisterPreview] = useState<DocumentRegisterPreview | null>(null);
  const [officialDocumentNumber, setOfficialDocumentNumber] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [registerReadWarning, setRegisterReadWarning] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [previewingOriginal, setPreviewingOriginal] = useState(false);
  const [originalFileUrl, setOriginalFileUrl] = useState('');
  const [originalFileName, setOriginalFileName] = useState('');
  const [originalFileType, setOriginalFileType] = useState<DocumentItem['fileType'] | null>(null);
  const [originalFileHtml, setOriginalFileHtml] = useState('');
  const [originalFileError, setOriginalFileError] = useState('');
  const [originalFileLoading, setOriginalFileLoading] = useState(false);
  const [originalFileLoadingMessage, setOriginalFileLoadingMessage] = useState('Mengambil file dari penyimpanan pusat...');
  const [generatingForm, setGeneratingForm] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [reviewContentConfirmed, setReviewContentConfirmed] = useState(false);
  const [reviewReferencesConfirmed, setReviewReferencesConfirmed] = useState(false);
  const [reviewCriticalityConfirmed, setReviewCriticalityConfirmed] = useState(false);
  const [, setFormRefreshKey] = useState(0);

  const categories = ['ALL', 'SOP', 'JSA', 'WI', 'IBPR', 'Kebijakan', 'Form', 'Memo', 'Work Permit', 'Lainnya'];
  const selectedForm = selectedDoc
    ? store.getFormDefinitionByDocumentId(selectedDoc.id)
    : undefined;
  const duplicateRegisterDocument = registerPreview ? store.documents.find((doc) => {
    const incomingNumber = registerPreview.sourceDocumentNumber.trim().toLocaleLowerCase('id-ID');
    const existingNumber = (doc.documentControl?.sourceDocumentNumber || REGISTER_MISSING).trim().toLocaleLowerCase('id-ID');
    const incomingRevision = registerPreview.revisionStatus.trim();
    const existingRevision = (doc.documentControl?.revisionStatus || REGISTER_MISSING).trim();
    const sameDocument = incomingNumber !== REGISTER_MISSING && existingNumber !== REGISTER_MISSING
      ? incomingNumber === existingNumber
      : doc.title.trim().replace(/\\s+/g, ' ').toLocaleLowerCase('id-ID') === title.trim().replace(/\\s+/g, ' ').toLocaleLowerCase('id-ID');
    const sameRevision = incomingRevision !== REGISTER_MISSING && existingRevision !== REGISTER_MISSING
      ? incomingRevision === existingRevision
      : true;
    return sameDocument && sameRevision;
  }) : undefined;
  const repositoryRoles = [
    ...(sessionUser?.roles || []),
    String((sessionUser as any)?.role || ''),
    ...((currentUser as any)?.roles || []),
    String((currentUser as any)?.role || ''),
  ].map((role) => String(role || '').trim().toLocaleLowerCase('id-ID'));
  const isRepositoryAdmin = repositoryRoles.some((role) => ['admin cgg', 'company admin'].includes(role));
  const canDeleteSelectedDoc = Boolean(selectedDoc && isRepositoryAdmin);
  const isCGGAccount = canDownloadDocuments(sessionUser);
  const isBasicReadOnlyAccount = Boolean(sessionUser?.roles?.includes('Employee'));
  const isControlReadOnlyAccount = Boolean(sessionUser?.roles?.some((role) => ['KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety'].includes(role)));
  // Admin roles are normalized above so the same rule controls visibility and read-only bypass.
  const isReadOnlyAccount = !isRepositoryAdmin && (isBasicReadOnlyAccount || isControlReadOnlyAccount);
  const isCompanyScopedAccount = Boolean(sessionUser?.companyCode);

  // Central Repository: all users read the same metadata from GAS/Drive.
  useEffect(() => {
    let cancelled = false;
    const syncCentralRepository = async () => {
      if (!hseApi.baseUrl || !sessionUser) return;
      try {
        let remote = await hseApi.listRepository();
        const canMigrateLocal = [...(sessionUser.roles || []), String((sessionUser as any)?.role || '')].some(role => ['admin cgg', 'company admin'].includes(String(role || '').trim().toLocaleLowerCase('id-ID')));
        // One-time safe migration: copy local metadata/files to central storage only when ID is absent.
        if (canMigrateLocal) {
          const remoteIds = new Set(remote.map(item => String(item.id || '')));
          const localDocs = [...store.documents];
          for (const doc of localDocs) {
            if (remoteIds.has(doc.id)) continue;
            const stored = await hdosDB.getById<StoredDocumentFile>('photos', `${DOCUMENT_FILE_PREFIX}${doc.id}`);
            if (!canUseLocalDocumentFile(stored, doc, sessionUser)) continue;
            const blob = stored.blob || stored.file;
            if (!blob) continue;
            const fileBase64 = await fileToBase64(blob);
            await hseApi.uploadRepositoryDocument({
              ...doc,
              fileName: stored?.fileName || `${doc.docNumber}.${doc.fileType.toLowerCase()}`,
              mimeType: stored?.mimeType || blob.type || 'application/octet-stream',
              fileBase64,
            });
            remoteIds.add(doc.id);
          }
          remote = await hseApi.listRepository();
        }
        if (!cancelled && remote.length) {
          store.setCentralRepositoryDocuments(remote as unknown as DocumentItem[]);
        } else if (!cancelled && remote.length === 0 && !canMigrateLocal) {
          store.setCentralRepositoryDocuments([]);
        }
      } catch (error) {
        console.error('[RepositoryModule] Sinkronisasi repository pusat gagal:', error);
        if (!cancelled) setErrorMessage(`Repository pusat belum dapat dimuat: ${getErrorMessage(error)}`);
      }
    };
    void syncCentralRepository();
    return () => { cancelled = true; };
  }, [sessionUser?.id, sessionUser?.companyCode, sessionUser?.parentCompanyCode, sessionUser?.roles?.join(','), hseApi.authToken, hseApi.baseUrl, store.documents.length]);

  // Clear account-bound UI state immediately when the active tenant changes.
  // This prevents a previously selected document or its object URL from
  // remaining visible while the next tenant's Repository snapshot is loading.
  useEffect(() => {
    setSelectedDoc(null);
    setModalNewDocOpen(false);
    setSelectedFile(null);
    if (originalFileUrl) URL.revokeObjectURL(originalFileUrl);
    setOriginalFileUrl('');
    setOriginalFileName('');
    setOriginalFileHtml('');
    setOriginalFileType(null);
    setOriginalFileError('');
    setOriginalFileLoading(false);
    previewRequestRef.current += 1;
    setPreviewingOriginal(false);
    setRegisterPreview(null);
    setOfficialDocumentNumber('');
  }, [sessionUser?.id, sessionUser?.companyCode, sessionUser?.parentCompanyCode]);

  // Repair documents uploaded by the earlier flow: a PUBLISHED form means
  // the source document should also be EFFECTIVE in Repository.
  useEffect(() => {
    let cancelled = false;
    const reconcilePublishedDocuments = async () => {
      if (isReadOnlyAccount) return;
      for (const doc of store.documents) {
        const form = store.getFormDefinitionByDocumentId(doc.id);
        if (form?.status === 'PUBLISHED' && doc.status !== 'EFFECTIVE') {
          try {
            const updated = await store.updateDocument(doc.id, {
              status: 'EFFECTIVE',
              effectiveDate: form.effectiveDate || new Date().toISOString().slice(0, 10),
              summary: doc.summary === 'Dokumen menunggu pemeriksaan dan persetujuan.'
                ? 'Telah divalidasi KTT sebelum diunggah; formulir digital telah diterbitkan.'
                : doc.summary,
            });
            if (!cancelled && selectedDoc?.id === updated.id) setSelectedDoc(updated);
          } catch (error) {
            console.error('[RepositoryModule] Gagal menyelaraskan status dokumen terbit:', error);
          }
        }
      }
    };
    void reconcilePublishedDocuments();
    return () => { cancelled = true; };
  }, [store, store.documents, store.formDefinitions, selectedDoc?.id, isReadOnlyAccount]);

  const filteredDocs = store.documents.filter((doc) => {
    const roles = sessionUser?.roles || [];
    if (roles.includes('Admin CGG')) return true;
    const companyCode = String(sessionUser?.companyCode || '').trim().toUpperCase();
    const parentCompanyCode = String(sessionUser?.parentCompanyCode || '').trim().toUpperCase();
    if (!companyCode) return false;
    const docCompany = String(doc.companyCode || '').trim().toUpperCase();
    const docParent = String(doc.parentCompanyCode || '').trim().toUpperCase();
    const isGlobalDocument = !docCompany && !docParent;
    const isOversightAccount = sessionUser?.roleVerified === true && roles.some((role) => ['KTT', 'SPT', 'SPV', 'Project Manager', 'PJO', 'SPV HSE', 'Foreman Safety'].includes(role));
    if (isOversightAccount) {
      const allowedCompanyCodes = new Set(store.contractors.flatMap(company => [company.code, company.parentCompanyCode || '']).map(code => String(code).trim().toUpperCase()).filter(Boolean));
      return allowedCompanyCodes.has(docCompany) || allowedCompanyCodes.has(docParent);
    }
    if (isBasicReadOnlyAccount) {
      if (docCompany === companyCode) return true;
      return !parentCompanyCode && docParent === companyCode;
    }
    if (parentCompanyCode) return docCompany === companyCode;
    return docCompany === companyCode || docParent === companyCode;
  }).filter((doc) => {
    const matchCategory = activeCategory === 'ALL' || doc.category === activeCategory;
    const query = searchQuery.toLowerCase();
    const matchSearch =
      doc.title.toLowerCase().includes(query) ||
      doc.docNumber.toLowerCase().includes(query) ||
      doc.smkpElement.toLowerCase().includes(query);
    return matchCategory && matchSearch;
  });

  const resetMessages = () => {
    setErrorMessage('');
    setSuccessMessage('');
  };

  const handleFileChange = async (file: File | null) => {
    resetMessages();
    setRegisterPreview(null);
    setRegisterReadWarning('');

    if (!file) {
      setSelectedFile(null);
      setPreviewLoading(false);
      return;
    }

    const fileType = getFileType(file.name);
    if (!fileType) {
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setErrorMessage('Format tidak didukung. Pilih berkas PDF, DOCX, atau XLSX.');
      return;
    }

    if (file.size <= 0) {
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setErrorMessage('Berkas kosong tidak dapat diunggah.');
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setErrorMessage('Ukuran berkas melebihi batas 10 MB agar dapat disinkronkan ke penyimpanan pusat.');
      return;
    }

    setSelectedFile(file);
    const autoTitle = title.trim() || file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
    if (!title.trim()) setTitle(autoTitle);

    setPreviewLoading(true);
    try {
      const extracted = await extractDocumentText(file, file.name);
      const fileTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').replace(/^\s*\d+(?:\.\d+)*\s+/, '').replace(/^\s*\d{1,4}\s+SOP\s+HSE\s+CGG\s+\d{4}\s+/i, '').trim();
      const extractedTitle = extractDocumentTitle(extracted.text, file.name);
      const documentTitle = fileTitle.length >= 6 ? fileTitle : extractedTitle;
      setTitle(documentTitle);
      const preview = parseDocumentRegister(extracted.text, file.name, category, documentTitle);
      setOfficialDocumentNumber(preview.sourceDocumentNumber === REGISTER_MISSING ? '' : preview.sourceDocumentNumber);
      setRegisterPreview(preview);
    } catch (error) {
      // Keep the source file uploadable even when text extraction is unavailable
      // (for example, a scanned PDF without OCR); unavailable register cells use '-'.
      const fallbackPreview = parseDocumentRegister('', file.name, category, autoTitle);
      setRegisterPreview(fallbackPreview);
      setOfficialDocumentNumber(fallbackPreview.sourceDocumentNumber === REGISTER_MISSING ? '' : fallbackPreview.sourceDocumentNumber);
      setRegisterReadWarning(`Teks dokumen tidak dapat dibaca otomatis (${getErrorMessage(error)}). Kolom yang tidak terbaca ditampilkan sebagai '-'.`);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleCreateDoc = async (event: React.FormEvent<HTMLFormElement>) => {
    const sessionSnapshot = captureRepositorySession();
    event.preventDefault();
    resetMessages();

    if (!title.trim()) {
      setErrorMessage('Judul dokumen wajib diisi.');
      return;
    }

    if (!selectedFile) {
      setErrorMessage('Pilih berkas PDF, DOCX, atau XLSX terlebih dahulu.');
      return;
    }

    const fileType = getFileType(selectedFile.name);
    if (!fileType) {
      setErrorMessage('Format berkas tidak didukung.');
      return;
    }
    if (previewLoading || !registerPreview) {
      setErrorMessage('Tunggu sampai pembacaan otomatis semua kolom register selesai sebelum mengunggah.');
      return;
    }

    if (!officialDocumentNumber.trim() || officialDocumentNumber.trim() === REGISTER_MISSING) {
      setErrorMessage('Nomor dokumen resmi wajib diisi sesuai nomor pada cover/lembar pengesahan, contoh: 001/SOP-HSE-CGG/2025.');
      return;
    }

    if (duplicateRegisterDocument) {
      setErrorMessage(
        `Dokumen terdeteksi sudah terdaftar dengan nomor ${duplicateRegisterDocument.documentControl?.sourceDocumentNumber && duplicateRegisterDocument.documentControl.sourceDocumentNumber !== REGISTER_MISSING ? duplicateRegisterDocument.documentControl.sourceDocumentNumber : duplicateRegisterDocument.docNumber} dan revisi ${duplicateRegisterDocument.documentControl?.revisionStatus || REGISTER_MISSING}. Unggah dibatalkan. Jika ini revisi baru, pastikan nomor dokumen dan nomor revisi pada file sumber sudah terbaca benar.`
      );
      return;
    }

    setSubmitting(true);

    try {
      // Do not silently fall back to localStorage for binary files:
      // JSON serialization would not preserve the original file.
      const db = await hdosDB.init();
      assertRepositorySessionCurrent(sessionSnapshot);
      if (!db) {
        throw new Error('Penyimpanan IndexedDB tidak tersedia. Aktifkan dukungan penyimpanan browser lalu coba lagi.');
      }

      const newDoc = await store.addDocument({
        title: title.trim(),
        docNumber: officialDocumentNumber.trim().replace(/\s*\/\s*/g, '/'),
        category,
        owner: sessionUser?.displayName || currentUser?.name || 'Pengguna HDOS',
        companyCode: sessionUser?.companyCode || '',
        parentCompanyCode: sessionUser?.parentCompanyCode || '',
        ownerUserId: sessionUser?.id || '',
        status: 'EFFECTIVE',
        effectiveDate: new Date().toISOString().slice(0, 10),
        fileType,
        size: formatFileSize(selectedFile.size),
        downloadCount: 0,
        smkpElement: smkpElement.trim() || 'Belum ditentukan',
        summary: summary.trim() || 'Telah divalidasi KTT sebelum diunggah.',
        documentControl: { ...registerPreview.documentControl, sourceDocumentNumber: officialDocumentNumber.trim().replace(/\s*\/\s*/g, '/') },
      }, {
        blob: selectedFile,
        fileName: selectedFile.name,
        mimeType: selectedFile.type || 'application/octet-stream',
        size: selectedFile.size,
        ownerUserId: sessionUser?.id || '',
        ownerCompanyCode: String(sessionUser?.companyCode || '').trim().toUpperCase(),
      });
      assertRepositorySessionCurrent(sessionSnapshot);

      try {
        if (hseApi.baseUrl && sessionUser) {
          const fileBase64 = await fileToBase64(selectedFile);
          assertRepositorySessionCurrent(sessionSnapshot);
          const cloudDocument = await hseApi.uploadRepositoryDocument({
            ...newDoc,
            fileName: selectedFile.name,
            mimeType: selectedFile.type || 'application/octet-stream',
            fileBase64,
          });
          assertRepositorySessionCurrent(sessionSnapshot);
          // Keep the local index aligned with the authoritative Drive metadata.
          try {
            assertRepositorySessionCurrent(sessionSnapshot);
            await store.updateDocument(newDoc.id, {
              ...(cloudDocument as Partial<DocumentItem>),
              cloudStored: true,
            });
            assertRepositorySessionCurrent(sessionSnapshot);
          } catch (localIndexError) {
            // Avoid leaving an orphaned Drive object if the local metadata index
            // cannot be committed after the central upload has succeeded.
            try {
              assertRepositorySessionCurrent(sessionSnapshot);
              await hseApi.deleteRepositoryDocument(newDoc.id);
            }
            catch (cleanupError) {
              console.error('[RepositoryModule] Dokumen cloud perlu rekonsiliasi karena rollback Drive gagal:', cleanupError);
            }
            throw localIndexError;
          }
        }
      } catch (storageError) {
        // Roll back the repository record if the original binary could not be saved.
        // This prevents a document appearing available when its file is missing.
        try {
          assertRepositorySessionCurrent(sessionSnapshot);
          await store.deleteDocument(newDoc.id);
        } catch (rollbackError) {
          console.error(
            '[RepositoryModule] Gagal membatalkan metadata dokumen setelah penyimpanan berkas gagal:',
            rollbackError
          );
        }
        throw storageError;
      }

      assertRepositorySessionCurrent(sessionSnapshot);
      setSelectedDoc(newDoc);
      setModalNewDocOpen(false);

      // A document explicitly categorized as Form is also published as a
      // digital inspection form. Reference documents (SOP/JSA/WI/IBPR) remain
      // in Repository only and are never converted into inspection forms.
      const shouldCreateInspectionForm =
        String(newDoc.category || '').trim().toLowerCase() === 'form' ||
        /checklist|formulir|form inspeksi|form pemeriksaan/i.test(newDoc.title);
      let formCreated = false;
      if (shouldCreateInspectionForm) {
        formCreated = await handleGenerateForm(newDoc);
      }

      setTitle('');
      setSummary('');
      setRegisterPreview(null);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setSuccessMessage(
        shouldCreateInspectionForm
          ? formCreated
            ? `Dokumen ${newDoc.docNumber} tersimpan. Form digital telah diterbitkan dan sedang didistribusikan ke modul Inspeksi.`
            : `Dokumen ${newDoc.docNumber} tersimpan di Repository, tetapi form digital belum berhasil dibuat. Periksa pesan error lalu coba buat form dari detail dokumen.`
          : `Dokumen ${newDoc.docNumber} berhasil disimpan ke Central Repository.`
      );
      setOfficialDocumentNumber('');
    } catch (error) {
      if (!isRepositorySessionCurrent(sessionSnapshot)) return;
      console.error('[RepositoryModule] Gagal mengunggah dokumen:', error);
      setErrorMessage(`Dokumen gagal disimpan: ${getErrorMessage(error)}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkFileSelection = async (files: FileList | null) => {
    if (!files) return;
    resetMessages();
    const chosen = Array.from(files);
    if (chosen.length > 10) {
      setErrorMessage('Maksimal 10 file dalam satu batch. Kurangi pilihan lalu coba kembali.');
      return;
    }
    const prepared: typeof bulkItems = [];
    for (const file of chosen) {
      const fileType = getFileType(file.name);
      if (!fileType || file.size <= 0 || file.size > MAX_FILE_SIZE) {
        prepared.push({
          id: `bulk-${file.name}-${file.size}`, file,
          title: file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim(),
          category, number: '', preview: parseDocumentRegister('', file.name, category, file.name),
          status: 'FAILED', message: !fileType ? 'Format tidak didukung (PDF/DOCX/XLSX).' : file.size <= 0 ? 'File kosong.' : 'Ukuran melebihi 10 MB.',
        });
        continue;
      }
      try {
        const extracted = await extractDocumentText(file, file.name);
        const fallbackTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
        const parsedTitle = extractDocumentTitle(extracted.text, file.name);
        const nextTitle = fallbackTitle.length >= 6 ? fallbackTitle : parsedTitle;
        const preview = parseDocumentRegister(extracted.text, file.name, category, nextTitle);
        prepared.push({
          id: `bulk-${file.name}-${file.size}-${prepared.length}`, file, title: nextTitle,
          category, number: preview.sourceDocumentNumber === REGISTER_MISSING ? '' : preview.sourceDocumentNumber,
          preview, status: 'READY',
        });
      } catch (error) {
        const fallbackTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
        const preview = parseDocumentRegister('', file.name, category, fallbackTitle);
        prepared.push({
          id: `bulk-${file.name}-${file.size}-${prepared.length}`, file, title: fallbackTitle,
          category, number: preview.sourceDocumentNumber === REGISTER_MISSING ? '' : preview.sourceDocumentNumber,
          preview, status: 'READY', message: `Teks tidak terbaca otomatis: ${getErrorMessage(error)}. Periksa metadata sebelum menyimpan.`,
        });
      }
    }
    setBulkItems(prepared);
  };

  const handleBulkUpload = async () => {
    if (bulkProcessing) return;
    const sessionSnapshot = captureRepositorySession();
    const candidates = bulkItems.filter(item => item.status === 'READY');
    if (!candidates.length) {
      setErrorMessage('Tidak ada file berstatus siap untuk diproses.');
      return;
    }
    const invalid = candidates.find(item => !item.title.trim() || !item.number.trim() || item.number.trim() === REGISTER_MISSING);
    if (invalid) {
      setErrorMessage(`Lengkapi judul dan nomor dokumen resmi untuk file: ${invalid.file.name}`);
      return;
    }
    setBulkProcessing(true);
    setErrorMessage('');
    setSuccessMessage('');
    let succeeded = 0;
    let failed = 0;
    try {
      const db = await hdosDB.init();
      assertRepositorySessionCurrent(sessionSnapshot);
      if (!db) throw new Error('Penyimpanan IndexedDB tidak tersedia.');
      for (const item of candidates) {
        setBulkItems(current => current.map(row => row.id === item.id ? { ...row, status: 'UPLOADING', message: undefined } : row));
        try {
          assertRepositorySessionCurrent(sessionSnapshot);
          const normalizedNumber = item.number.trim().replace(/\s*\/\s*/g, '/');
          const revision = String(item.preview.revisionStatus || REGISTER_MISSING).trim();
          const duplicate = store.documents.some(doc => {
            const existingNumber = String(doc.documentControl?.sourceDocumentNumber || doc.docNumber || '').trim().toLocaleLowerCase('id-ID');
            const existingRevision = String(doc.documentControl?.revisionStatus || REGISTER_MISSING).trim();
            return existingNumber === normalizedNumber.toLocaleLowerCase('id-ID') && existingRevision === revision;
          });
          if (duplicate) {
            setBulkItems(current => current.map(row => row.id === item.id ? { ...row, status: 'DUPLICATE', message: `Nomor dan revisi ${normalizedNumber} / ${revision} sudah terdaftar.` } : row));
            failed++;
            continue;
          }
          const fileType = getFileType(item.file.name);
          if (!fileType) throw new Error('Format file tidak didukung.');
          const newDoc = await store.addDocument({
            title: item.title.trim(),
            docNumber: normalizedNumber,
            category: item.category,
            owner: sessionUser?.displayName || currentUser?.name || 'Pengguna HDOS',
            companyCode: sessionUser?.companyCode || '',
            parentCompanyCode: sessionUser?.parentCompanyCode || '',
            ownerUserId: sessionUser?.id || '',
            status: 'EFFECTIVE',
            effectiveDate: new Date().toISOString().slice(0, 10),
            fileType,
            size: formatFileSize(item.file.size),
            downloadCount: 0,
            smkpElement,
            summary: 'Terdaftar melalui Bulk Upload; metadata mengikuti hasil pembacaan dan verifikasi dokumen sumber.',
            documentControl: { ...item.preview.documentControl, sourceDocumentNumber: normalizedNumber },
          }, {
            blob: item.file, fileName: item.file.name,
            mimeType: item.file.type || 'application/octet-stream', size: item.file.size,
            ownerUserId: sessionUser?.id || '',
            ownerCompanyCode: String(sessionUser?.companyCode || '').trim().toUpperCase(),
          });
          try {
            if (hseApi.baseUrl && sessionUser) {
              const fileBase64 = await fileToBase64(item.file);
              assertRepositorySessionCurrent(sessionSnapshot);
              const cloudDocument = await hseApi.uploadRepositoryDocument({
                ...newDoc, fileName: item.file.name,
                mimeType: item.file.type || 'application/octet-stream', fileBase64,
              });
              assertRepositorySessionCurrent(sessionSnapshot);
              await store.updateDocument(newDoc.id, { ...(cloudDocument as Partial<DocumentItem>), cloudStored: true });
            }
          } catch (storageError) {
            try { await store.deleteDocument(newDoc.id); } catch (rollbackError) {
              console.error('[RepositoryModule] Rollback bulk upload gagal:', rollbackError);
            }
            throw storageError;
          }
          const shouldCreateInspectionForm = String(newDoc.category || '').trim().toLowerCase() === 'form' ||
            /checklist|formulir|form inspeksi|form pemeriksaan/i.test(newDoc.title);
          if (shouldCreateInspectionForm) await handleGenerateForm(newDoc);
          setBulkItems(current => current.map(row => row.id === item.id ? { ...row, status: 'SUCCESS', message: 'Tersimpan di Repository.' } : row));
          succeeded++;
        } catch (error) {
          failed++;
          setBulkItems(current => current.map(row => row.id === item.id ? { ...row, status: 'FAILED', message: getErrorMessage(error) } : row));
        }
      }
      assertRepositorySessionCurrent(sessionSnapshot);
      setSuccessMessage(`Bulk Upload selesai: ${succeeded} berhasil, ${failed} perlu diperiksa. File yang gagal tidak membatalkan file lain.`);
    } catch (error) {
      setErrorMessage(`Bulk Upload dihentikan: ${getErrorMessage(error)}`);
    } finally {
      setBulkProcessing(false);
    }
  };

  const closeOriginalPreview = () => {
    previewRequestRef.current += 1;
    if (originalFileUrl) URL.revokeObjectURL(originalFileUrl);
    setOriginalFileUrl('');
    setOriginalFileName('');
    setOriginalFileType(null);
    setOriginalFileHtml('');
    setOriginalFileError('');
    setOriginalFileLoading(false);
    setPreviewingOriginal(false);
  };

  const handlePreviewOriginal = async (doc: DocumentItem) => {
    const sessionSnapshot = captureRepositorySession();
    const requestId = ++previewRequestRef.current;
    // Show the preview shell immediately. Network retrieval and Office parsing
    // continue behind the loading state instead of leaving the user with no feedback.
    if (originalFileUrl) URL.revokeObjectURL(originalFileUrl);
    setOriginalFileError('');
    setOriginalFileUrl('');
    setOriginalFileName(`${doc.docNumber}.${doc.fileType.toLowerCase()}`);
    setOriginalFileHtml('');
    setOriginalFileType(doc.fileType);
    setOriginalFileLoading(true);
    setOriginalFileLoadingMessage(navigator.onLine
      ? 'Mengambil file dari penyimpanan pusat...'
      : 'Membuka salinan offline perangkat...');
    setPreviewingOriginal(true);
    try {
      let blob: Blob;
      let fileName = `${doc.docNumber}.${doc.fileType.toLowerCase()}`;
      if (hseApi.baseUrl && sessionUser && navigator.onLine) {
        // Server authorization and preview audit remain mandatory before local caching.
        const remote = await hseApi.previewRepositoryFile(doc.id);
        assertRepositorySessionCurrent(sessionSnapshot);
        if (previewRequestRef.current !== requestId) return;
        blob = base64ToBlob(remote.base64, remote.mimeType);
        fileName = remote.fileName || fileName;
        if (blob.size > 0 && blob.size <= MAX_FILE_SIZE) {
          try {
            await hdosDB.put('photos', {
              id: getDocumentFileCacheId(doc.id, sessionSnapshot.userId), documentId: doc.id,
              ownerUserId: sessionSnapshot.userId, ownerCompanyCode: sessionSnapshot.companyCode,
              blob, fileName, mimeType: remote.mimeType || blob.type || 'application/octet-stream',
              size: blob.size, savedAt: new Date().toISOString(),
            } satisfies StoredDocumentFile);
          } catch (cacheError) {
            console.warn('[RepositoryModule] Cache offline dokumen gagal; pratinjau online tetap dilanjutkan.', cacheError);
          }
        }
      } else {
        // Offline access is limited to a copy previously authorized for this exact account/company.
        const db = await hdosDB.init();
        assertRepositorySessionCurrent(sessionSnapshot);
        if (previewRequestRef.current !== requestId) return;
        if (!db) throw new Error('Penyimpanan offline browser tidak tersedia.');
        const storedFile = await hdosDB.getById<StoredDocumentFile>('photos', getDocumentFileCacheId(doc.id, sessionSnapshot.userId));
        assertRepositorySessionCurrent(sessionSnapshot);
        if (previewRequestRef.current !== requestId) return;
        if (!canUseCachedRepositoryFile(storedFile, doc, sessionUser)) {
          throw new Error('Dokumen ini belum tersimpan di perangkat. Buka sekali saat online agar dapat dibaca kembali tanpa internet.');
        }
        const rawFile = storedFile.blob || storedFile.file;
        if (!rawFile) throw new Error('Salinan offline dokumen tidak ditemukan.');
        blob = rawFile instanceof Blob ? rawFile : new Blob([rawFile as BlobPart], { type: storedFile.mimeType || 'application/octet-stream' });
        fileName = storedFile.fileName || fileName;
      }
      // Google Drive/GAS may return an empty or generic MIME type even when
      // the stored file is a PDF. Android's native PDF viewer can render that
      // Blob as a blank/black frame, so validate the PDF signature and normalize
      // the Blob MIME before creating the object URL.
      if (doc.fileType === 'PDF') {
        const headerBytes = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
        const headerText = new TextDecoder('latin1').decode(headerBytes);
        if (!headerText.includes('%PDF-')) {
          throw new Error('File yang diterima bukan data PDF yang valid. Periksa file sumber di Repository atau unggah ulang dokumen PDF tersebut.');
        }
        blob = new Blob([blob], { type: 'application/pdf' });
      }

      assertRepositorySessionCurrent(sessionSnapshot);
      if (previewRequestRef.current !== requestId) return;
      const objectUrl = URL.createObjectURL(blob);
      setOriginalFileName(fileName);
      setOriginalFileUrl(objectUrl);

      // DOCX is intentionally offered as the original file for Microsoft Word;
      // parsing it here was wasted work and delayed the visible preview window.
      if (doc.fileType === 'XLSX') {
        setOriginalFileLoadingMessage('Menyusun pratinjau Excel...');
        const html = await renderDocumentPreviewHtml(blob, fileName);
        assertRepositorySessionCurrent(sessionSnapshot);
        if (previewRequestRef.current !== requestId) return;
        setOriginalFileHtml(html);
      }
      setOriginalFileLoading(false);
    } catch (error) {
      if (isRepositorySessionCurrent(sessionSnapshot) && previewRequestRef.current === requestId) {
        setOriginalFileError(getErrorMessage(error));
        setOriginalFileLoading(false);
      }
    }
  };

  const handleDownloadDoc = async (doc: DocumentItem) => {
    resetMessages();
    setDownloading(true);

    try {
      if (!isCGGAccount) {
        throw new Error('Unduhan dokumen hanya tersedia untuk akun internal CGG.');
      }
      const downloadToken = hseApi.authToken;
      if (!downloadToken) {
        throw new Error('Sesi login tidak tersedia. Login ulang sebelum mengunduh dokumen.');
      }

      let blob: Blob | null = null;
      let fileName = `${doc.docNumber}.${doc.fileType.toLowerCase()}`;
      let allowLocalFallback = !hseApi.baseUrl;

      // Ask the server first so current authorization and the download audit
      // event are enforced for every online download.
      if (hseApi.baseUrl) {
        try {
          const remote = await hseApi.downloadRepositoryFile(doc.id, downloadToken);
          if (hseApi.authToken !== downloadToken) {
            throw new Error('Sesi akun berubah saat unduhan diproses. Silakan ulangi dengan akun aktif.');
          }
          blob = base64ToBlob(remote.base64, remote.mimeType);
          fileName = remote.fileName || fileName;
        } catch (error) {
          // Never turn an authorization denial into a successful local download.
          if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)) {
            throw error;
          }
          if (hseApi.authToken !== downloadToken) {
            throw new Error('Sesi akun berubah saat unduhan diproses. Silakan ulangi dengan akun aktif.');
          }
          allowLocalFallback = error instanceof ApiError && (error.status === 0 || error.status === 503);
          if (!allowLocalFallback) throw error;
        }
      }

      if (!blob && allowLocalFallback) {
        const db = await hdosDB.init();
        if (!db) {
          throw new Error('IndexedDB tidak tersedia pada browser ini.');
        }

        let storedFile = await hdosDB.getById<StoredDocumentFile>(
          'photos',
          `${DOCUMENT_FILE_PREFIX}${doc.id}`
        );
        if (!canUseLocalDocumentFile(storedFile, doc, sessionUser)) {
          const allFiles = await hdosDB.getAll<StoredDocumentFile>('photos');
          storedFile = allFiles.find((item) => item.documentId === doc.id && canUseLocalDocumentFile(item, doc, sessionUser) && Boolean(item.blob || item.file)) || null;
        }
        const rawFile = canUseLocalDocumentFile(storedFile, doc, sessionUser) ? (storedFile.blob || storedFile.file) : null;
        if (storedFile && rawFile && storedFile.documentId === doc.id && canUseLocalDocumentFile(storedFile, doc, sessionUser)) {
          blob = rawFile instanceof Blob ? rawFile : new Blob([rawFile as BlobPart], { type: storedFile.mimeType || doc.fileType });
          fileName = storedFile.fileName || fileName;
        }
      }

      if (!blob) {
        throw new Error('Berkas tidak tersedia di server maupun penyimpanan lokal offline.');
      }
      if (hseApi.authToken !== downloadToken) {
        throw new Error('Sesi akun berubah sebelum unduhan dimulai. Silakan ulangi dengan akun aktif.');
      }

      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);

      setSuccessMessage(`Unduhan ${doc.docNumber} dimulai.`);
    } catch (error) {
      console.error('[RepositoryModule] Gagal mengunduh dokumen:', error);
      setErrorMessage(getErrorMessage(error));
    } finally {
      setDownloading(false);
    }
  };

  const handleDeleteDocument = async (doc: DocumentItem) => {
    const sessionSnapshot = captureRepositorySession();
    try {
      console.info('[RepositoryModule] Tombol hapus diklik:', doc.id, doc.docNumber);
      const confirmed = window.confirm(
        `Hapus dokumen ${doc.docNumber} — ${doc.title}? Formulir digital terkait juga dihapus. Riwayat pemeriksaan yang sudah selesai tetap dipertahankan.`
      );
      if (!confirmed) return;
      if (!isRepositoryAdmin) {
        throw new Error('Penghapusan dokumen hanya dapat dilakukan oleh Admin CGG atau Admin Perusahaan.');
      }

      resetMessages();
      setDeleting(true);
      await store.deleteDocument(doc.id);
      assertRepositorySessionCurrent(sessionSnapshot);
      setSelectedDoc(store.documents.find((item) => item.id !== doc.id) || null);
      setSuccessMessage(`Dokumen ${doc.docNumber} berhasil dihapus.`);
    } catch (error) {
      console.error('[RepositoryModule] Penghapusan dokumen gagal:', error);
      if (isRepositorySessionCurrent(sessionSnapshot)) {
        setErrorMessage(`Dokumen gagal dihapus: ${getErrorMessage(error)}`);
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleGenerateForm = async (doc: DocumentItem): Promise<boolean> => {
    const sessionSnapshot = captureRepositorySession();
    resetMessages();
    setGeneratingForm(true);

    try {
      const existingForm = store.getFormDefinitionByDocumentId(doc.id);

      
      const db = await hdosDB.init();
      assertRepositorySessionCurrent(sessionSnapshot);
      if (!db) {
        throw new Error('IndexedDB tidak tersedia pada browser ini.');
      }

      let storedFile = await hdosDB.getById<StoredDocumentFile>(
        'photos',
        `${DOCUMENT_FILE_PREFIX}${doc.id}`
      );
      assertRepositorySessionCurrent(sessionSnapshot);

      // When online, fetch through the tenant-scoped preview endpoint.
      // Do not use the CGG-only download endpoint for form extraction: Contractor
      // and Subkon users are allowed to preview visible documents and generate forms.
      // Keep the fetched bytes in memory only; do not create another unscoped local copy.
      if (hseApi.baseUrl && sessionUser) {
        const remote = await hseApi.previewRepositoryFile(doc.id);
        assertRepositorySessionCurrent(sessionSnapshot);
        const blob = base64ToBlob(remote.base64, remote.mimeType);
        storedFile = {
          id: `${DOCUMENT_FILE_PREFIX}${doc.id}`,
          documentId: doc.id,
          ownerUserId: sessionUser?.id || '',
          ownerCompanyCode: String(sessionUser?.companyCode || '').trim().toUpperCase(),
          blob,
          fileName: remote.fileName || `${doc.docNumber}.${doc.fileType.toLowerCase()}`,
          mimeType: remote.mimeType || 'application/octet-stream',
          size: blob.size,
          uploadedAt: new Date().toISOString(),
        };
      }

      if ((!hseApi.baseUrl || !sessionUser) && !canUseLocalDocumentFile(storedFile, doc, sessionUser)) {
        throw new Error(
          'Berkas asli tidak ditemukan di penyimpanan lokal maupun Drive pusat. Periksa tautan berkas dokumen ini.'
        );
      }

      if (!storedFile || !(storedFile.blob || storedFile.file)) {
        throw new Error('Berkas asli tidak tersedia untuk membuat formulir.');
      }
      const sourceBlob = storedFile.blob ?? storedFile.file;
      if (!sourceBlob) {
        throw new Error('Berkas asli tidak tersedia untuk membuat formulir.');
      }
      // StoredDocumentFile defines both binary fields as Blob. The guard
      // above narrows sourceBlob to Blob, so avoid an unreachable conversion
      // branch that TypeScript correctly treats as undefined/never.
      const originalBlob: Blob = sourceBlob;

      const extracted = await extractDocumentText(
        originalBlob,
        storedFile.fileName ||
          `${doc.docNumber}.${doc.fileType.toLowerCase()}`
      );
      assertRepositorySessionCurrent(sessionSnapshot);

      const checklistItems = await extractChecklistItemsFromDocument(
        originalBlob,
        storedFile.fileName || `${doc.docNumber}.${doc.fileType.toLowerCase()}`,
        extracted.text
      );
      assertRepositorySessionCurrent(sessionSnapshot);

      if (checklistItems.length === 0) {
        throw new Error(
          `Teks berhasil dibaca (${extracted.sourceType}), tetapi tidak ditemukan kandidat checklist yang jelas. Silakan periksa dokumen atau buat checklist secara manual.`
        );
      }

      const parsed = {
        title: doc.title,
        category: doc.category,
        smkpElement: doc.smkpElement,
        checklistItems,
      };

      const fields = parsed.checklistItems.map((item, index) => ({
        id: `field_${index + 1}`,
        order: index + 1,
        label: formatChecklistQuestion(item),
        description: `Bagian: ${checklistSectionLabel(item.section)}. Kode bahaya: ${item.hazardCode || '—'}. Tingkat kritikalitas: ${item.criticality}. Referensi: ${item.standardRef}`,
        type: 'RADIO' as const,
        options: [
          { value: 'PASS', label: 'Sesuai' },
          { value: 'FAIL', label: 'Tidak Sesuai' },
          { value: 'NA', label: 'Tidak Berlaku' },
        ],
        validation: { required: true },
        createsFindingOnNegative: true,
        negativeValue: 'FAIL',
        metadata: {
          criticality: item.criticality,
          standardRef: item.standardRef,
          section: item.section || 'GENERAL',
          hazardCode: item.hazardCode || '',
          source: 'document-text-extraction',
          sourceType: extracted.sourceType,
          sourceDocumentName: storedFile.fileName,
          extractionMethod: 'client-side-text-parser',
        },
      }));

      const formInput: Omit<FormDefinition, 'id' | 'createdAt' | 'updatedAt'> = {
        sourceDocumentId: doc.id,
        formNumber: `${doc.docNumber}-FORM`,
        title: parsed.title || doc.title,
        category: parsed.category || doc.category,
        department: 'HSE',
        revision: String(doc.revision),
        effectiveDate: '',
        status: 'PUBLISHED',
        version: 1,
        fields,
        generatedByAI: false,
        aiConfidence: 0.35,
      };

      assertRepositorySessionCurrent(sessionSnapshot);
      if (existingForm) {
        const repairedForm = await store.updateFormDefinition(existingForm.id, {
          ...formInput,
          updatedAt: new Date().toISOString(),
          version: existingForm.version + 1,
        });
        assertRepositorySessionCurrent(sessionSnapshot);
        setFormRefreshKey((value) => value + 1);
        setSuccessMessage(
          `Formulir ${repairedForm.title} diperbarui dari tabel checklist dokumen sumber: ${fields.length} pertanyaan.`
        );
        return true;
      }

      const newForm = await store.addFormDefinition(formInput);
      assertRepositorySessionCurrent(sessionSnapshot);
      setFormRefreshKey((value) => value + 1);
      setSuccessMessage(
        `Formulir "${newForm.title}" langsung dibuat dan berstatus PUBLISHED dengan ${fields.length} pertanyaan dari tabel checklist dokumen sumber.`
      );
      return true;
    } catch (error) {
      if (!isRepositorySessionCurrent(sessionSnapshot)) return false;
      console.error('[RepositoryModule] Gagal membuat draft formulir:', error);
      setErrorMessage(`Formulir otomatis gagal dibuat: ${getErrorMessage(error)}`);
      return false;
    } finally {
      setGeneratingForm(false);
    }
  };

  // Automatically convert existing local Repository documents categorized as Form
  // into published Inspection forms when no form definition exists yet.
  // This repairs files uploaded before the automatic form-generation workflow.
  useEffect(() => {
    let cancelled = false;
    const createMissingInspectionForms = async () => {
      if (isBasicReadOnlyAccount || generatingForm || !store.documents.length) return;
      for (const doc of store.documents) {
        if (cancelled) return;
        const category = String(doc.category || '').trim().toLowerCase();
        if (category !== 'form' && !/checklist|formulir|form inspeksi|form pemeriksaan/i.test(doc.title)) continue;
        if (store.getFormDefinitionByDocumentId(doc.id)) continue;
        try {
          const db = await hdosDB.init();
          if (!db) return;
          const created = await handleGenerateForm(doc);
          if (created) {
            setSuccessMessage((current) => current || `Form inspeksi "${doc.title}" berhasil dibuat dan tersedia di modul Inspeksi.`);
          }
        } catch (error) {
          console.warn('[RepositoryModule] Form inspeksi otomatis belum dapat dibuat:', doc.title, error);
        }
      }
    };
    void createMissingInspectionForms();
    return () => { cancelled = true; };
  }, [store, store.documents, store.formDefinitions, isBasicReadOnlyAccount]);

  // Publish locally generated forms to the central GAS register so every
  // authorized account receives the same inspection template across browsers.
  useEffect(() => {
    let cancelled = false;
    const publishExistingForms = async () => {
      if (!hseApi.baseUrl || isBasicReadOnlyAccount || !sessionUser) return;
      for (const form of store.formDefinitions) {
        if (cancelled) return;
        if (form.status !== 'PUBLISHED' || !Array.isArray(form.fields) || form.fields.length === 0) continue;
        try {
          const sourceDoc = store.documents.find((doc) => doc.id === form.sourceDocumentId);
          await hseApi.publishFormDefinition({
            ...form,
            companyCode: sourceDoc?.companyCode || sessionUser.companyCode || 'CGG',
            parentCompanyCode: sourceDoc?.parentCompanyCode || sessionUser.parentCompanyCode || '',
          });
        } catch (error) {
          // Keep the local form available offline; show a warning in the console so
          // missing central distribution can be diagnosed without breaking Repository.
          console.warn('[RepositoryModule] Form belum berhasil didistribusikan ke pusat:', form.formNumber, error);
        }
      }
    };
    void publishExistingForms();
    return () => { cancelled = true; };
  }, [store, store.formDefinitions, store.documents, hseApi.baseUrl, isBasicReadOnlyAccount, sessionUser?.id]);

  // Repair already-published forms generated by the old line-based parser.
  // Re-read the source DOCX/XLSX/PDF and replace incomplete checklist fields
  // only when the extracted labels differ from the current published form.
  useEffect(() => {
    let cancelled = false;
    const repairExistingPublishedForms = async () => {
      if (isBasicReadOnlyAccount) return;
      const db = await hdosDB.init();
      if (!db) return;
      for (const form of store.formDefinitions) {
        if (cancelled || form.status !== 'PUBLISHED' || !form.sourceDocumentId) continue;
        const doc = store.documents.find((item) => item.id === form.sourceDocumentId);
        if (!doc || !['PDF', 'DOCX', 'XLSX', 'XLS'].includes(String(doc.fileType).toUpperCase())) continue;
        try {
          const storedFile = await hdosDB.getById<StoredDocumentFile>(
            'photos',
            `${DOCUMENT_FILE_PREFIX}${doc.id}`
          );
          let sourceBlob: Blob | undefined;
          let sourceFileName = storedFile?.fileName || `${doc.docNumber}.${String(doc.fileType).toLowerCase()}`;

          if (canUseLocalDocumentFile(storedFile, doc, sessionUser)) {
            const localFile = storedFile?.blob ?? storedFile?.file;
            if (localFile instanceof Blob) sourceBlob = localFile;
            else if (localFile) sourceBlob = new Blob([localFile as BlobPart], {
              type: storedFile?.mimeType || 'application/octet-stream',
            });
          }

          // A second browser may have the published form but not the original
          // file in its local cache. Use the same tenant-scoped preview route.
          if (!sourceBlob && hseApi.baseUrl && sessionUser) {
            const remote = await hseApi.previewRepositoryFile(doc.id);
            sourceBlob = base64ToBlob(remote.base64, remote.mimeType);
            sourceFileName = remote.fileName || sourceFileName;
          }
          if (!sourceBlob) continue;

          const extracted = await extractDocumentText(sourceBlob, sourceFileName);
          const items = await extractChecklistItemsFromDocument(sourceBlob, sourceFileName, extracted.text);
          if (!items.length) continue;
          const existingLabels = form.fields.map((field) => field.label.trim());
          const parsedLabels = items.map((item) => formatChecklistQuestion(item).trim());
          if (existingLabels.length === parsedLabels.length && existingLabels.every((label, index) => label === parsedLabels[index])) continue;

          const fields = items.map((item, index) => ({
            id: `field_${index + 1}`,
            order: index + 1,
            label: formatChecklistQuestion(item),
            description: `Bagian: ${checklistSectionLabel(item.section)}. Kode bahaya: ${item.hazardCode || '—'}. Tingkat kritikalitas: ${item.criticality}. Referensi: ${item.standardRef}`,
            type: 'RADIO' as const,
            options: [
              { value: 'PASS', label: 'Sesuai' },
              { value: 'FAIL', label: 'Tidak Sesuai' },
              { value: 'NA', label: 'Tidak Berlaku' },
            ],
            validation: { required: true },
            createsFindingOnNegative: true,
            negativeValue: 'FAIL',
            metadata: {
              criticality: item.criticality,
              standardRef: item.standardRef,
              section: item.section || 'GENERAL',
              hazardCode: item.hazardCode || '',
              source: 'document-structure-extraction',
              sourceType: extracted.sourceType,
              sourceDocumentName: sourceFileName,
              extractionMethod: 'numbered-table-row-parser',
            },
          }));
          if (!cancelled) {
            await store.updateFormDefinition(form.id, {
              fields,
              title: doc.title,
              version: form.version + 1,
              updatedAt: new Date().toISOString(),
            });
          }
        } catch (error) {
          console.error('[RepositoryModule] Gagal memperbaiki checklist formulir:', error);
        }
      }
    };
    void repairExistingPublishedForms();
    return () => { cancelled = true; };
  }, [store, store.formDefinitions, store.documents, isBasicReadOnlyAccount, isReadOnlyAccount, sessionUser?.id, hseApi.baseUrl]);

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <FolderGit2 className="w-5 h-5 text-[#A855F7]" />
            Repository &amp; SMKP Master Document Control
          </h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Repository dokumen terkendali, penyimpanan berkas, dan pembuatan draft checklist digital.
          </p>
        </div>

        {!isReadOnlyAccount && <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { resetMessages(); setBulkItems([]); setModalBulkUploadOpen(true); }}
            className="px-3.5 py-1.5 rounded-xl border border-sky-400/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-100 font-bold text-xs flex items-center gap-1.5">
            <Upload className="w-4 h-4" /><span>Bulk Upload (maks. 10)</span>
          </button>
          <button
            type="button"
            onClick={() => { resetMessages(); setModalNewDocOpen(true); }}
            className="px-3.5 py-1.5 rounded-xl bg-[#A855F7] hover:bg-purple-600 text-white font-bold text-xs flex items-center gap-1.5 shadow-lg transition-transform active:scale-95 cursor-pointer"
          >
            <Plus className="w-4 h-4" /><span>Tambah Dokumen Baru</span>
          </button>
        </div>}
      </div>

      {(errorMessage || successMessage) && (
        <div
          role="status"
          className={`rounded-xl border p-3 text-xs flex items-start gap-2 ${
            errorMessage
              ? 'bg-red-500/10 border-red-500/30 text-red-200'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
          }`}
        >
          {errorMessage ? (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{errorMessage || successMessage}</span>
          <button
            type="button"
            onClick={resetMessages}
            className="ml-auto text-current opacity-70 hover:opacity-100"
            aria-label="Tutup pesan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="hdos-category-scroll flex items-center gap-2 flex-nowrap overflow-x-auto pb-1 sm:pb-0">
          {categories.map((cat) => (
            <button
              type="button"
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={`shrink-0 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap leading-snug transition-colors cursor-pointer ${
                activeCategory === cat
                  ? 'bg-white text-black font-semibold shadow-sm'
                  : 'bg-white/5 text-neutral-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {cat === 'ALL' ? 'Semua Dokumen' : cat}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input
            type="text"
            placeholder="Cari kode atau judul dokumen..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#A855F7]"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 apple-glass-card p-5 rounded-2xl space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-white/10">
            <span className="text-xs font-bold uppercase tracking-wider text-neutral-300">
              Master Dokumen Terdaftar ({filteredDocs.length})
            </span>
            <span className="text-[10px] text-neutral-400 font-mono">Status: Terkendali</span>
          </div>

          <div className="space-y-2">
            {filteredDocs.length === 0 && (
              <div className="p-8 text-center text-xs text-neutral-400">
                Tidak ada dokumen yang sesuai dengan pencarian.
              </div>
            )}

            {filteredDocs.map((doc) => {
              const isSelected = selectedDoc?.id === doc.id;

              return (
                <div
                  key={doc.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (window.matchMedia('(max-width: 767px)').matches) {
                      setMobileActionDoc(doc);
                      return;
                    }
                    setSelectedDoc(doc);
                    setReviewContentConfirmed(false);
                    setReviewReferencesConfirmed(false);
                    setReviewCriticalityConfirmed(false);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      if (window.matchMedia('(max-width: 767px)').matches) {
                        setMobileActionDoc(doc);
                        return;
                      }
                      setSelectedDoc(doc);
                    }
                  }}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-purple-500/15 border-purple-500/40'
                      : 'bg-white/5 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 font-mono text-xs flex-wrap">
                        <span className="font-bold text-[#A855F7]">{doc.docNumber}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-neutral-300">
                          Rev {doc.revision}
                        </span>
                        <span className="text-[10px] text-neutral-400 font-sans">
                          {doc.fileType} · {doc.size}
                        </span>
                      </div>
                      <h4 className="text-xs font-bold text-white leading-snug">{doc.title}</h4>
                      <p className="text-[11px] text-neutral-400 line-clamp-1">{doc.summary}</p>
                    </div>

                    <span className={`px-2 py-0.5 rounded font-semibold text-[10px] shrink-0 ${
                      doc.status === 'EFFECTIVE'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-200'
                    }`}>
                      {doc.status}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[10px] text-neutral-400 font-mono border-t border-white/5 pt-2">
                    <span className="truncate">{doc.smkpElement}</span>
                    <span className="shrink-0">
                      {doc.effectiveDate ? `Efektif: ${doc.effectiveDate}` : 'Belum diberlakukan'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div>
          {selectedDoc ? (
            <div className="apple-glass-card p-5 rounded-2xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <span className="text-xs font-mono font-bold text-[#A855F7]">{selectedDoc.docNumber}</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/10 text-neutral-300">
                  Revisi {selectedDoc.revision}
                </span>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <h4 className="text-sm font-bold text-white leading-snug">{selectedDoc.title}</h4>
                  <div className="text-[11px] text-neutral-400 mt-1 font-mono">{selectedDoc.smkpElement}</div>
                </div>

                <div className="p-3 rounded-xl bg-black/40 border border-white/10 text-neutral-300 leading-relaxed text-[11px]">
                  {selectedDoc.summary}
                </div>

                <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3 space-y-2">
                  <h3 className="text-xs font-bold text-sky-200">Register SMKP Document Control</h3>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[10px]">
                    {([
                      ['Departemen', selectedDoc.documentControl?.department || '-'],
                      ['No', selectedDoc.documentControl?.registerNo || '-'],
                      ['Level Dokumen', selectedDoc.documentControl?.documentLevel || inferDocumentLevel(selectedDoc.category, selectedDoc.title)],
                      ['Jenis Dokumen', selectedDoc.documentControl?.documentType || inferDocumentType(selectedDoc.category, selectedDoc.title)],
                      ['Dokumen', selectedDoc.title || '-'],
                      ['Nomor', selectedDoc.documentControl?.sourceDocumentNumber || '-'],
                      ['Status Revisi', selectedDoc.documentControl?.revisionStatus || '-'],
                      ['Tanggal Pengesahan', selectedDoc.documentControl?.approvalDate || '-'],
                      ['Keterangan', selectedDoc.documentControl?.remarks || '-'],
                      ['WEIGHT', selectedDoc.documentControl?.weight || '-'],
                      ['ACT WEIGHT', selectedDoc.documentControl?.activeWeight || '-'],
                      ['Filling Soft Copy', selectedDoc.documentControl?.softCopyFiling || '-'],
                      ['Filling Hard Copy', selectedDoc.documentControl?.hardCopyFiling || '-'],
                      ['Plan MP', selectedDoc.documentControl?.planDistribution || '-'],
                      ['Actual Distribusi', selectedDoc.documentControl?.actualDistribution || '-'],
                      ['Nama MP Terdistribusi', selectedDoc.documentControl?.distributedTo || '-'],
                      ['User', selectedDoc.documentControl?.user || '-'],
                    ] as Array<[string, string]>).map(([label, value]) => (
                      <div key={label} className="min-w-0">
                        <p className="text-neutral-500">{label}</p>
                        <p className="text-neutral-100 break-words font-semibold">{value}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 text-[11px] text-neutral-400 font-mono border-t border-white/10 pt-3">
                  <div className="flex justify-between gap-3">
                    <span>Pemilik Dokumen:</span>
                    <strong className="text-white text-right">{selectedDoc.owner}</strong>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span>Status Dokumen:</span>
                    <strong className="text-white text-right">{selectedDoc.status}</strong>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span>Ukuran Berkas:</span>
                    <strong className="text-white text-right">{selectedDoc.size}</strong>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span>Total Unduhan:</span>
                    <strong className="text-white tabular-nums">{selectedDoc.downloadCount} kali</strong>
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-purple-500/10 border border-purple-500/20 text-[10px] text-purple-300 font-mono flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#A855F7] shrink-0" />
                  <span>Dokumen berstatus DRAFT/REVIEW harus ditinjau dan disetujui sebelum diberlakukan.</span>
                </div>

                {<button
                  type="button"
                  onClick={() => void handlePreviewOriginal(selectedDoc)}
                  className="w-full py-2 rounded-xl border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>Lihat File Asli (Popup)</span>
                </button>}

                {isCGGAccount && <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownloadDoc(selectedDoc)}
                  className="w-full py-2 rounded-xl bg-[#A855F7] hover:bg-purple-600 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg transition-transform active:scale-95 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{downloading ? 'Menyiapkan unduhan...' : `Unduh Dokumen (${selectedDoc.fileType})`}</span>
                </button>}

                {!isReadOnlyAccount && canDeleteSelectedDoc && (
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleDeleteDocument(selectedDoc)}
                    className="w-full py-2 rounded-xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 disabled:opacity-50 text-red-200 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{deleting ? 'Menghapus dokumen...' : 'Hapus Dokumen (Admin)'}</span>
                  </button>
                )}




              </div>
            </div>
          ) : (
            <div className="apple-glass-card p-8 rounded-2xl text-center text-neutral-400 text-xs">
              Pilih dokumen di sebelah kiri untuk melihat detail dan status revisi.
            </div>
          )}
        </div>
      </div>

      {mobileActionDoc && createPortal(
        <div
          className="fixed inset-0 z-[110] h-[100dvh] w-screen overflow-y-auto overscroll-contain flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Aksi dokumen SMKP"
          onClick={(event) => {
            if (event.target === event.currentTarget) setMobileActionDoc(null);
          }}
        >
          <div className="relative z-[111] w-full max-w-md max-h-[min(85dvh,720px)] overflow-y-auto overscroll-contain rounded-2xl border border-white/20 bg-[#171b21] p-4 shadow-2xl space-y-3" style={{ WebkitOverflowScrolling: 'touch' }}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#A855F7]">Dokumen SMKP</p>
                <h3 className="mt-1 text-sm font-bold text-white leading-snug">{mobileActionDoc.title}</h3>
                <p className="mt-1 text-[10px] text-neutral-400">{mobileActionDoc.docNumber} · Rev {mobileActionDoc.revision}</p>
              </div>
              <button type="button" onClick={() => setMobileActionDoc(null)} className="shrink-0 rounded-lg p-2 text-neutral-400 hover:bg-white/10 hover:text-white" aria-label="Tutup pilihan dokumen">
                <X className="w-5 h-5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                const doc = mobileActionDoc;
                setSelectedDoc(doc);
                setMobileActionDoc(null);
                void handlePreviewOriginal(doc);
              }}
              className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-left text-sm font-semibold text-sky-100"
            >
              <FileText className="h-5 w-5 shrink-0" />
              <span>Buka File Asli</span>
            </button>
            {isCGGAccount && (
              <button
                type="button"
                disabled={downloading}
                onClick={() => {
                  const doc = mobileActionDoc;
                  setSelectedDoc(doc);
                  setMobileActionDoc(null);
                  void handleDownloadDoc(doc);
                }}
                className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-purple-500/30 bg-purple-500/10 px-4 py-3 text-left text-sm font-semibold text-purple-100 disabled:opacity-50"
              >
                <Download className="h-5 w-5 shrink-0" />
                <span>{downloading ? 'Menyiapkan unduhan...' : 'Unduh Dokumen'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMobileDetailDoc(mobileActionDoc);
                setSelectedDoc(mobileActionDoc);
                setReviewContentConfirmed(false);
                setReviewReferencesConfirmed(false);
                setReviewCriticalityConfirmed(false);
                setMobileActionDoc(null);
              }}
              className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-left text-sm font-semibold text-neutral-200"
            >
              <ClipboardList className="h-5 w-5 shrink-0" />
              <span>Lihat Detail Dokumen</span>
            </button>
            <button type="button" onClick={() => setMobileActionDoc(null)} className="min-h-11 w-full rounded-xl border border-white/10 px-4 py-2 text-xs font-semibold text-neutral-400">
              Batal
            </button>
          </div>
        </div>,
        document.body
      )}

      {mobileDetailDoc && createPortal(
        <div className="fixed inset-0 z-[115] flex items-center justify-center bg-black/75 p-3" role="dialog" aria-modal="true" aria-label="Detail dokumen SMKP" onClick={(event) => { if (event.target === event.currentTarget) setMobileDetailDoc(null); }}>
          <div className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/15 bg-[#171b21] p-4 text-white shadow-2xl" style={{ WebkitOverflowScrolling: 'touch' }}>
            <div className="mb-3 flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#A855F7]">Detail Dokumen SMKP</p>
                <h3 className="mt-1 text-sm font-bold leading-snug">{mobileDetailDoc.title}</h3>
                <p className="mt-1 text-[11px] text-neutral-400">{mobileDetailDoc.docNumber} · Rev {mobileDetailDoc.revision}</p>
              </div>
              <button type="button" onClick={() => setMobileDetailDoc(null)} className="rounded-lg p-2 text-neutral-400" aria-label="Tutup detail dokumen"><X className="h-5 w-5"/></button>
            </div>
            <p className="mb-3 text-xs leading-relaxed text-neutral-300">{mobileDetailDoc.summary || 'Tidak ada ringkasan dokumen.'}</p>
            <div className="grid grid-cols-2 gap-3 text-[11px]">
              {([
                ['Departemen', mobileDetailDoc.documentControl?.department || '-'],
                ['Nomor Register', mobileDetailDoc.documentControl?.registerNo || '-'],
                ['Level Dokumen', mobileDetailDoc.documentControl?.documentLevel || inferDocumentLevel(mobileDetailDoc.category, mobileDetailDoc.title)],
                ['Jenis Dokumen', mobileDetailDoc.documentControl?.documentType || inferDocumentType(mobileDetailDoc.category, mobileDetailDoc.title)],
                ['Nomor Sumber', mobileDetailDoc.documentControl?.sourceDocumentNumber || '-'],
                ['Status Revisi', mobileDetailDoc.documentControl?.revisionStatus || '-'],
                ['Tanggal Pengesahan', mobileDetailDoc.documentControl?.approvalDate || '-'],
                ['Elemen SMKP', mobileDetailDoc.smkpElement || '-'],
                ['Pemilik Dokumen', mobileDetailDoc.owner || '-'],
                ['Status Dokumen', mobileDetailDoc.status || '-'],
                ['Ukuran Berkas', mobileDetailDoc.size || '-'],
                ['Total Unduhan', String(mobileDetailDoc.downloadCount ?? 0)],
                ['Keterangan', mobileDetailDoc.documentControl?.remarks || '-'],
                ['User', mobileDetailDoc.documentControl?.user || '-'],
              ] as Array<[string, string]>).map(([label, value]) => (
                <div key={label} className="min-w-0 rounded-lg border border-white/10 bg-white/5 p-2">
                  <p className="text-[9px] text-neutral-500">{label}</p>
                  <p className="mt-1 break-words font-semibold text-neutral-100">{value}</p>
                </div>
              ))}
            </div>
            <button type="button" onClick={() => setMobileDetailDoc(null)} className="mt-4 min-h-11 w-full rounded-xl border border-white/10 bg-white/5 text-xs font-semibold text-neutral-200">Tutup Detail</button>
          </div>
        </div>,
        document.body
      )}

      {createPortal((
        <div className={`hdos-original-file-preview fixed inset-0 z-[120] ${previewingOriginal ? "flex" : "hidden"} items-center justify-center p-2 sm:p-5 bg-black`} role="dialog" aria-modal="true" aria-hidden={!previewingOriginal} aria-label="Pratinjau file asli" style={{ isolation: "isolate" }}>
          <div className="w-full max-w-6xl h-[94vh] overflow-hidden rounded-2xl border border-white/15 bg-[#111418] shadow-2xl flex flex-col">
            <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-[#171b21]">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-[#A855F7] font-bold">SMKP Document Control · File asli</p>
                <h3 className="text-sm font-bold text-white truncate">{originalFileName || selectedDoc?.title || 'Memuat file...'}</h3>
                <p className="text-[10px] text-neutral-400">Berkas sumber yang diunggah, bukan formulir hasil ekstraksi</p>
              </div>
              <button type="button" onClick={closeOriginalPreview} className="shrink-0 px-3 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white">Tutup ✕</button>
            </div>
            <div className="min-h-0 flex-1 p-2 sm:p-4 overflow-auto">
              {originalFileError ? (
                <div className="h-full min-h-48 flex flex-col items-center justify-center gap-3 text-center">
                  <AlertCircle className="w-8 h-8 text-amber-300" />
                  <p className="text-sm text-amber-100">{originalFileError}</p>
                </div>
              ) : originalFileLoading ? (
                <div className="h-full min-h-48 flex flex-col items-center justify-center gap-3 text-sm text-neutral-300">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/15 border-t-[#A855F7]" />
                  <p>{originalFileLoadingMessage}</p>
                </div>
              ) : !originalFileUrl ? (
                <div className="h-full min-h-48 flex items-center justify-center text-sm text-neutral-300">Menyiapkan file asli...</div>
              ) : originalFileType === 'PDF' ? (
                <MobileSafePdfPreview fileUrl={originalFileUrl} fileName={originalFileName} />
              ) : originalFileType === 'DOCX' ? (
                <div className="h-full min-h-64 flex flex-col items-center justify-center gap-4 text-center px-5">
                  <FileText className="w-14 h-14 text-[#A855F7]" />
                  <div className="space-y-2 max-w-xl">
                    <p className="text-base font-bold text-white">Buka dokumen asli di Microsoft Word</p>
                    <p className="text-sm text-neutral-300">Pratinjau DOCX di browser dinonaktifkan agar isi dan tata letak tidak ditampilkan dalam bentuk hasil render yang berbeda. {!isCGGAccount ? 'Akun kontraktor hanya dapat melihat metadata dan pratinjau dokumen, tanpa izin mengunduh berkas.' : 'Unduh berkas asli di bawah, lalu buka berkas tersebut dengan Microsoft Word.'}</p>
                    <p className="text-xs text-neutral-400">Nama file: {originalFileName}</p>
                  </div>
                  {isCGGAccount && <button type="button" onClick={() => selectedDoc && void handleDownloadDoc(selectedDoc)} disabled={downloading} className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#A855F7] hover:bg-purple-600 disabled:opacity-50 text-white text-sm font-bold">
                    <Download className="w-4 h-4" />
                    {downloading ? 'Menyiapkan unduhan...' : 'Unduh File Asli untuk Microsoft Word'}
                  </button>}
                </div>
              ) : originalFileHtml ? (
                <div className="h-full overflow-auto rounded-lg bg-white text-neutral-900 p-5 sm:p-8">
                  <style>{`
                    .original-office-preview { font-family: Arial, sans-serif; font-size: 16px; line-height: 1.65; overflow-wrap: anywhere; }\n                    .original-office-preview pre { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; margin: 0; }
                    .original-office-preview h1,.original-office-preview h2,.original-office-preview h3 { font-weight: 700; margin: 1em 0 .5em; }
                    .original-office-preview p { margin: .5em 0; }
                    .original-office-preview table { border-collapse: collapse; width: 100%; margin: 1em 0; }
                    .original-office-preview th,.original-office-preview td { border: 1px solid #777; padding: 5px 7px; vertical-align: top; }
                    .original-office-preview img { max-width: 100%; height: auto; }
                  `}</style>
                  <div className="original-office-preview" dangerouslySetInnerHTML={{ __html: originalFileHtml }} />
                  <div className="mt-6 border-t pt-4 text-center">
                    {isCGGAccount && <button type="button" onClick={() => selectedDoc && void handleDownloadDoc(selectedDoc)} disabled={downloading} className="inline-flex px-4 py-2 rounded-lg bg-[#A855F7] hover:bg-purple-600 disabled:opacity-50 text-white text-xs font-bold">{downloading ? 'Menyiapkan unduhan...' : 'Unduh File Asli'}</button>}
                  </div>
                </div>
              ) : (
                <div className="h-full min-h-48 flex flex-col items-center justify-center gap-3 text-center">
                  <FileText className="w-10 h-10 text-[#A855F7]" />
                  <p className="text-sm text-neutral-300">Menyiapkan pratinjau file...</p>
                  {isCGGAccount && <button type="button" onClick={() => selectedDoc && void handleDownloadDoc(selectedDoc)} disabled={downloading} className="px-4 py-2 rounded-lg bg-[#A855F7] disabled:opacity-50 text-white text-xs font-bold">{downloading ? 'Menyiapkan unduhan...' : 'Unduh File Asli'}</button>}
                </div>
              )}
            </div>
          </div>
        </div>
      ), document.body)}

      {modalBulkUploadOpen && (
        <div className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-4">
          <div className="apple-glass p-4 sm:p-6 rounded-2xl border border-white/20 w-full max-w-5xl max-h-[92vh] overflow-y-auto space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div><h3 className="text-sm font-bold text-white flex items-center gap-2"><Upload className="w-4 h-4 text-sky-300"/>Bulk Upload Dokumen SMKP</h3>
                <p className="text-[10px] text-neutral-400 mt-1">Maksimal 10 file per batch · PDF, DOCX, XLSX · maksimal 10 MB per file</p></div>
              <button type="button" disabled={bulkProcessing} onClick={()=>setModalBulkUploadOpen(false)} className="text-neutral-400 hover:text-white disabled:opacity-40" aria-label="Tutup bulk upload"><X className="w-4 h-4"/></button>
            </div>
            <div className="rounded-xl border border-sky-400/20 bg-sky-500/5 p-3 space-y-2">
              <label className="block text-xs font-semibold text-white">Pilih hingga 10 dokumen sekaligus</label>
              <input type="file" multiple accept=".pdf,.docx,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                disabled={bulkProcessing} onChange={event=>{void handleBulkFileSelection(event.target.files); event.target.value='';}}
                className="block w-full text-xs text-neutral-300 file:mr-3 file:rounded-lg file:border-0 file:bg-sky-500/20 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-sky-100"/>
              <p className="text-[10px] text-neutral-400">Setiap file dibaca secara terpisah. Periksa judul, kategori, dan nomor resmi sebelum menyimpan. Status revisi dan metadata lain berasal dari dokumen sumber.</p>
            </div>
            {bulkItems.length > 0 && <div className="space-y-2">
              <div className="flex items-center justify-between"><h4 className="text-xs font-bold text-white">Daftar pemeriksaan ({bulkItems.length}/10)</h4><span className="text-[10px] text-neutral-400">Siap: {bulkItems.filter(x=>x.status==='READY').length} · Berhasil: {bulkItems.filter(x=>x.status==='SUCCESS').length} · Perlu review: {bulkItems.filter(x=>x.status==='FAILED'||x.status==='DUPLICATE').length}</span></div>
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full min-w-[760px] text-left text-[10px]">
                  <thead className="bg-white/5 text-neutral-400"><tr><th className="p-2">File</th><th className="p-2">Judul dokumen</th><th className="p-2">Kategori</th><th className="p-2">Nomor resmi</th><th className="p-2">Revisi terbaca</th><th className="p-2">Status</th></tr></thead>
                  <tbody>{bulkItems.map(item=><tr key={item.id} className="border-t border-white/10 align-top">
                    <td className="p-2 text-neutral-300 max-w-[150px] break-words">{item.file.name}<div className="text-neutral-500">{formatFileSize(item.file.size)}</div></td>
                    <td className="p-2"><input disabled={bulkProcessing||item.status!=='READY'} value={item.title} onChange={e=>setBulkItems(rows=>rows.map(row=>row.id===item.id?{...row,title:e.target.value}:row))} className="w-full min-w-[150px] rounded-md border border-white/15 bg-black/30 px-2 py-1 text-white"/></td>
                    <td className="p-2"><select disabled={bulkProcessing||item.status!=='READY'} value={item.category} onChange={e=>setBulkItems(rows=>rows.map(row=>row.id===item.id?{...row,category:e.target.value as DocumentItem['category']}:row))} className="rounded-md border border-white/15 bg-neutral-900 px-2 py-1 text-white">{['SOP','JSA','WI','IBPR','Kebijakan','Form','Memo','Work Permit','Lainnya'].map(value=><option key={value} value={value}>{value}</option>)}</select></td>
                    <td className="p-2"><input disabled={bulkProcessing||item.status!=='READY'} value={item.number} onChange={e=>setBulkItems(rows=>rows.map(row=>row.id===item.id?{...row,number:e.target.value}:row))} placeholder="Nomor dokumen" className="w-full min-w-[150px] rounded-md border border-white/15 bg-black/30 px-2 py-1 font-mono text-white"/></td>
                    <td className="p-2 text-neutral-300">{item.preview.revisionStatus || '-'}</td>
                    <td className="p-2"><span className={item.status==='SUCCESS'?'text-emerald-300':item.status==='DUPLICATE'||item.status==='FAILED'?'text-amber-300':item.status==='UPLOADING'?'text-sky-300':'text-neutral-300'}>{item.status==='READY'?'Siap':item.status==='UPLOADING'?'Mengunggah':item.status==='SUCCESS'?'Berhasil':item.status==='DUPLICATE'?'Duplikat':'Gagal'}</span>{item.message&&<p className="mt-1 max-w-[180px] text-neutral-400">{item.message}</p>}</td>
                  </tr>)}</tbody>
                </table>
              </div>
              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button type="button" disabled={bulkProcessing} onClick={()=>setBulkItems([])} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-neutral-300 disabled:opacity-40">Kosongkan antrean</button>
                <button type="button" disabled={bulkProcessing||!bulkItems.some(x=>x.status==='READY')} onClick={()=>void handleBulkUpload()} className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-40">{bulkProcessing?'Memproses batch...':`Validasi & Upload ${bulkItems.filter(x=>x.status==='READY').length} Dokumen`}</button>
              </div>
            </div>}
            <div className="rounded-lg border border-amber-400/20 bg-amber-500/5 p-2.5 text-[10px] text-amber-100">Dokumen dengan nomor dan revisi yang sudah terdaftar akan dilewati. Bulk Upload tidak mengubah atau menimpa dokumen lama. Periksa file yang gagal/duplikat sebelum mengulang batch.</div>
          </div>
        </div>
      )}

      {modalNewDocOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
          <div className="apple-glass p-6 rounded-2xl border border-white/20 w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <FolderGit2 className="w-4 h-4 text-[#A855F7]" />
                Pendaftaran Dokumen Baru ke Central Repository
              </h3>
              <button
                type="button"
                onClick={() => setModalNewDocOpen(false)}
                className="text-neutral-400 hover:text-white"
                aria-label="Tutup formulir"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateDoc} className="space-y-3 text-xs">
              <div>
                <label className="block text-neutral-300 mb-1 font-medium">Judul Dokumen *</label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: SOP Manajemen Fatigue & Jam Kerja Tambang"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white focus:outline-none focus:border-[#A855F7]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-neutral-300 mb-1 font-medium">Kategori</label>
                  <select
                    value={category}
                    onChange={(event) => setCategory(event.target.value as DocumentItem['category'])}
                    className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white focus:outline-none focus:border-[#A855F7]"
                  >
                    <option value="SOP" className="bg-neutral-900">SOP</option>
                    <option value="JSA" className="bg-neutral-900">JSA</option>
                    <option value="WI" className="bg-neutral-900">WI (Work Instruction)</option>
                    <option value="IBPR" className="bg-neutral-900">IBPR / HIRADC</option>
                    <option value="Kebijakan" className="bg-neutral-900">Kebijakan</option>
                    <option value="Form" className="bg-neutral-900">Form</option>
                    <option value="Memo" className="bg-neutral-900">Memo</option>
                    <option value="Work Permit" className="bg-neutral-900">Work Permit</option>
                    <option value="Lainnya" className="bg-neutral-900">Lainnya (dokumen SMKP)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-neutral-300 mb-1 font-medium">Nomor Dokumen Resmi *</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: 001/SOP-HSE-CGG/2025"
                    value={officialDocumentNumber}
                    onChange={(event) => {
                      const value = event.target.value;
                      setOfficialDocumentNumber(value);
                      setRegisterPreview((current) => current ? { ...current, sourceDocumentNumber: value, documentControl: { ...current.documentControl, sourceDocumentNumber: value } } : current);
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white font-mono focus:outline-none focus:border-[#A855F7]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-neutral-300 mb-1 font-medium">Elemen SMKP ESDM</label>
                <input
                  type="text"
                  value={smkpElement}
                  onChange={(event) => setSmkpElement(event.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white focus:outline-none focus:border-[#A855F7]"
                />
              </div>

              <div>
                <label className="block text-neutral-300 mb-1 font-medium">Ringkasan / Ruang Lingkup Dokumen</label>
                <textarea
                  rows={3}
                  placeholder="Tuliskan tujuan, ruang lingkup, atau poin penting dokumen. Ringkasan ini menjadi masukan awal generator draft."
                  value={summary}
                  onChange={(event) => setSummary(event.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white focus:outline-none focus:border-[#A855F7]"
                />
              </div>

              <div>
                <label className="block text-neutral-300 mb-1 font-medium">Berkas Dokumen * (PDF, DOCX, XLSX; maks. 15 MB)</label>
                <input
                  ref={fileInputRef}
                  type="file"
                  required
                  accept=".pdf,.docx,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={(event) => void handleFileChange(event.target.files?.[0] || null)}
                  className="block w-full text-xs text-neutral-300 file:mr-3 file:rounded-lg file:border-0 file:bg-purple-500/20 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-purple-200 hover:file:bg-purple-500/30"
                />
                {selectedFile && (
                  <div className="mt-2 flex items-center gap-2 rounded-lg bg-white/5 border border-white/10 p-2 text-neutral-300">
                    <FileText className="w-4 h-4 text-purple-300 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{selectedFile.name}</span>
                    <span className="shrink-0 text-neutral-400">{formatFileSize(selectedFile.size)}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="text-neutral-400 hover:text-white"
                      aria-label="Hapus berkas pilihan"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
                <p className="mt-1 text-[10px] text-neutral-500">
                  Berkas disimpan di penyimpanan browser pada perangkat ini. Belum otomatis tersinkron ke perangkat lain.
                </p>
              </div>

              <div className="rounded-xl border border-[#42A5F5]/25 bg-[#42A5F5]/5 p-3 space-y-3">
                <div>
                  <h4 className="text-xs font-bold text-white">Pratinjau Register SMKP — hasil pembacaan otomatis</h4>
                  <p className="text-[10px] text-neutral-400 mt-1">Kolom tidak ditemukan pada file akan ditandai "-". Tidak perlu mengisi kolom register secara manual.</p>
                </div>
                {previewLoading ? (
                  <div className="flex items-center gap-2 text-sky-200 text-xs"><span className="animate-spin">◌</span> Membaca isi file dan kolom register...</div>
                ) : registerPreview ? (
                  <>
                    {registerReadWarning && <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[10px] text-amber-100">{registerReadWarning}</p>}
                    {duplicateRegisterDocument && (
                      <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-[11px] text-red-200">
                        <strong>Dokumen dan revisi kemungkinan sudah terdaftar.</strong>
                        <p className="mt-1">Terdaftar sebagai {duplicateRegisterDocument.docNumber}, revisi {duplicateRegisterDocument.documentControl?.revisionStatus || '-'}: {duplicateRegisterDocument.title}. Unggahan dengan nomor/revisi yang sama akan ditolak.</p>
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {([
                        ['DEPARTEMEN', registerPreview.documentControl.department],
                        ['NO', registerPreview.documentControl.registerNo],
                        ['LEVEL DOKUMEN', registerPreview.documentControl.documentLevel],
                        ['JENIS DOKUMEN', registerPreview.documentControl.documentType],
                        ['DOKUMEN', title.trim() || '-'],
                        ['NOMOR', registerPreview.documentControl.sourceDocumentNumber],
                        ['STATUS REVISI', registerPreview.documentControl.revisionStatus],
                        ['TANGGAL PENGESAHAN', registerPreview.documentControl.approvalDate],
                        ['KETERANGAN', registerPreview.documentControl.remarks],
                        ['WEIGHT', registerPreview.documentControl.weight],
                        ['ACT WEIGHT', registerPreview.documentControl.activeWeight],
                        ['DOKUMEN FILLING — SOFT COPY', registerPreview.documentControl.softCopyFiling],
                        ['DOKUMEN FILLING — HARD COPY', registerPreview.documentControl.hardCopyFiling],
                        ['PLAN MP', registerPreview.documentControl.planDistribution],
                        ['ACTUAL DISTRIBUSI', registerPreview.documentControl.actualDistribution],
                        ['NAMA MP TERDISTRIBUSI', registerPreview.documentControl.distributedTo],
                        ['USER', registerPreview.documentControl.user],
                      ] as Array<[string, string]>).map(([label, value]) => (
                        <div key={label} className="min-w-0 rounded-md border border-white/10 bg-black/20 p-2">
                          <p className="text-[9px] text-neutral-500">{label}</p>
                          <p className="mt-0.5 text-[11px] font-semibold text-neutral-100 break-words">{value || '-'}</p>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-[11px] text-neutral-400">Pilih file untuk membaca otomatis kolom register sebelum dokumen disimpan.</p>
                )}
              </div>

              <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-[10px] text-amber-100 flex gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>Sistem membaca register otomatis, memeriksa nomor dan revisi duplikat, lalu menyimpan dokumen dan membuat formulir digital. Pastikan pratinjau register sesuai isi file sebelum mengunggah.</span>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalNewDocOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/5 text-neutral-300 hover:text-white cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting || !selectedFile || previewLoading || !registerPreview || Boolean(duplicateRegisterDocument)}
                  className="px-5 py-2 rounded-xl bg-[#A855F7] hover:bg-purple-600 disabled:opacity-50 text-white font-bold cursor-pointer shadow-md flex items-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  {submitting ? 'Menyimpan dokumen...' : 'Unggah & Buat Formulir Digital'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
