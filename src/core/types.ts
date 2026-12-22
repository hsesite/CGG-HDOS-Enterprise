export type UserRole =
  | 'KTT'
  | 'SPT'
  | 'SPV'
  | 'Project Manager'
  | 'Superintendent'
  | 'Supervisor'
  | 'Foreman'
  | 'SPV HSE'
  | 'Foreman Safety'
  | 'Safety Officer'
  | 'Paramedis'
  | 'Contractor PIC'
  | 'Employee'
  | 'Admin CGG'
  | 'Company Admin'
  | 'PJO'
  | 'Contractor'
  | 'Subkon';

export type MiningArea = string;

export interface UserProfile {
  id: string;
  name: string;
  role: UserRole;
  badgeNumber: string;
  company: string;
  email: string;
}

export interface InspectionItem {
  id: string;
  question: string;
  standardRef: string;
  result: 'PASS' | 'FAIL' | 'NA';
  /** Source checklist KODE BAHAYA value (C/B/A/AA), when the source form has this column. */
  hazardCode?: 'C' | 'B' | 'A' | 'AA' | '';
  notes?: string;
  photoUrl?: string;
  picaId?: string;
}

export interface Inspection {
  /** Server-assigned tenant ownership, mirrored locally for safe offline scoping. */
  companyCode?: string;
  contractorCode?: string;
  parentCompanyCode?: string;
  subcontractorCode?: string;
  /** Reporting department used for operational visibility. */
  department?: string;
  id: string;
  code: string;
  title: string;
  templateType: 'APAR' | 'HEAVY_EQUIPMENT' | 'WORKSHOP' | 'PIT_SLOPE';
  /** Published Repository form that originated this inspection, when applicable. */
  sourceFormId?: string;
  sourceFormNumber?: string;
  sourceDocumentId?: string;
  location: MiningArea;
  inspectorName: string;
  inspectorRole: UserRole;
  date: string;
  status: 'COMPLETED' | 'PICA_TRIGGERED' | 'DRAFT';
  smkpElement: string;
  scorePercent: number;
  items: InspectionItem[];
  gpsCoordinates?: {
    lat: number;
    lng: number;
    utm: string;
  };
  notes?: string;
  photoFileId?: string;
  photoUrl?: string;
  /** Local IndexedDB attachment; removed from the cloud API payload after upload. */
  localPhotoId?: string;
  /** Multiple local attachments and their cloud references; first-photo fields remain for legacy compatibility. */
  localPhotoIds?: string[];
  photoFileIds?: string[];
  photoUrls?: string[];
  picaDepartment?: string;
  picaPicName?: string;
  picaPicEmail?: string;
  picaPicUserId?: string;
  picaTargetDate?: string;
  createdAt: string;
}

export interface Hazard {
  /** Server-assigned tenant ownership, mirrored locally for safe offline scoping. */
  companyCode?: string;
  contractorCode?: string;
  parentCompanyCode?: string;
  subcontractorCode?: string;
  /** Reporting department used for operational visibility. */
  department?: string;
  id: string;
  code: string;
  title: string;
  category: 'Unsafe Action' | 'Unsafe Condition' | 'Environmental';
  location: MiningArea;
  specificLocation: string;
  riskMatrix: {
    severity: 1 | 2 | 3 | 4 | 5;
    likelihood: 1 | 2 | 3 | 4 | 5;
    score: number;
    level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  };
  reporter: string;
  reporterRole: UserRole;
  status: 'OPEN' | 'INVESTIGATION' | 'PICA_ISSUED' | 'CLOSED';
  photoUrl?: string;
  photoFileId?: string;
  /** Local IndexedDB attachment; removed from the cloud API payload after upload. */
  localPhotoId?: string;
  /** Multiple local attachments and their cloud references; first-photo fields remain for legacy compatibility. */
  localPhotoIds?: string[];
  photoFileIds?: string[];
  photoUrls?: string[];
  aiDetected?: boolean;
  aiSuggestions?: string[];
  picaId?: string;
  picaDepartment?: string;
  picaPicName?: string;
  picaPicEmail?: string;
  picaPicUserId?: string;
  createdAt: string;
  /** Server-maintained version timestamp used by the offline snapshot cache. */
  updatedAt?: string;
  actionTaken?: string;
}

export interface IncidentCorrectiveActionItem {
  id: string;
  description: string;
  pic: string;
  picEmail: string;
  picUserId?: string;
  targetDate: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED';
  evidence?: string;
  /** Tenant-scoped Drive evidence photo; localEvidencePhotoId is device-only until sync. */
  evidencePhotoUrl?: string;
  evidencePhotoFileId?: string;
  evidencePhotoFileName?: string;
  evidencePhotoMimeType?: string;
  localEvidencePhotoId?: string;
  effectivenessNotes?: string;
  verifiedBy?: string;
  verifiedByUserId?: string;
  verifiedByEmail?: string;
  verifiedAt?: string;
}

export interface Incident {
  /** Server-assigned tenant ownership, mirrored locally for safe offline scoping. */
  companyCode?: string;
  contractorCode?: string;
  parentCompanyCode?: string;
  subcontractorCode?: string;
  id: string;
  code: string;
  title: string;
  type: 'Near Miss' | 'Property Damage' | 'Medical Treatment' | 'Lost Time' | 'Fatality';
  date: string;
  time: string;
  location: MiningArea;
  victimsCount: number;
  damageCostEst?: string;
  status: 'REPORTED' | 'INVESTIGATING' | 'REVIEWED_KTT' | 'CLOSED';
  timeline: { time: string; event: string }[];
  fiveWhyAnalysis: string[];
  rootCause: string;
  correctiveActions: string[];
  /** Server-owned workflow discriminator; new records use per-item controls, legacy records retain package compatibility. */
  correctiveActionWorkflowVersion?: 'PER_ITEM_V1' | 'LEGACY_PACKAGE';
  /** Independently assigned, tracked, evidenced, and verified incident actions. */
  correctiveActionItems?: IncidentCorrectiveActionItem[];
  /** Accountable owner and deadline for the incident corrective-action package. */
  correctiveActionPIC?: string;
  correctiveActionPICEmail?: string;
  correctiveActionPICUserId?: string;
  correctiveActionPICReconciledBy?: string;
  correctiveActionPICReconciledByUserId?: string;
  correctiveActionPICReconciledByEmail?: string;
  correctiveActionPICReconciledAt?: string;
  correctiveActionTargetDate?: string;
  correctiveActionStatus?: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED';
  /** Evidence reference/description submitted when the action is implemented. */
  correctiveActionEvidence?: string;
  correctiveActionEffectivenessNotes?: string;
  correctiveActionVerifiedBy?: string;
  correctiveActionVerifiedByUserId?: string;
  correctiveActionVerifiedByEmail?: string;
  correctiveActionVerifiedAt?: string;
  reviewNotes?: string;
  /** Immutable account IDs participating in the investigation; used for separation of duties. */
  investigatorUserIds?: string[];
  investigatorEmails?: string[];
  /** Legacy single-actor fields retained for pre-migration incident records. */
  investigatorUserId?: string;
  investigatorEmail?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewedByUserId?: string;
  reviewedByEmail?: string;
  reviewedRole?: string;
  closedBy?: string;
  closedAt?: string;
  closedByUserId?: string;
  closedByEmail?: string;
  closedRole?: string;
  smkpReportSubmitted: boolean;
  reporter: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PICA {
  /** Server-assigned tenant ownership, mirrored locally for safe offline scoping. */
  companyCode?: string;
  contractorCode?: string;
  parentCompanyCode?: string;
  subcontractorCode?: string;
  id: string;
  code: string;
  source: 'INSPECTION' | 'HAZARD' | 'INCIDENT' | 'AUDIT';
  sourceRefCode: string;
  findingDescription: string;
  correctiveAction: string;
  /** Specific method used to resolve a Hazard-origin finding; required before HSE submission. */
  closureMethod?: string;
  preventiveAction: string;
  picDepartment: string;
  picName: string;
  assignedToEmail?: string;
  assignedToUserId?: string;
  targetDate: string;
  completionDate?: string;
  status: 'OPEN' | 'PROGRESS' | 'WAITING_HSE' | 'CLOSED' | 'OVERDUE';
  daysAging: number;
  approvalStages: {
    foreman: boolean;
    spvHse: boolean;
  };
  /** Server-stamped approver identities; Foreman and SPV HSE must be different accounts. */
  foremanApprovedByUserId?: string;
  foremanApprovedByEmail?: string;
  foremanApprovedBy?: string;
  foremanApprovedAt?: string;
  spvHseApprovedByUserId?: string;
  spvHseApprovedByEmail?: string;
  spvHseApprovedBy?: string;
  spvHseApprovedAt?: string;
  evidencePhotoUrl?: string;
  evidencePhotoFileId?: string;
  /** Local IndexedDB evidence pointer; removed before cloud API writes. */
  localPhotoId?: string;
  submittedAt?: string;
  closeRequestedAt?: string;
  hseValidatedBy?: string;
  hseValidatedRole?: string;
  hseValidatedAt?: string;
  /** True when Admin CGG used its highest-level authority to close this PICA. */
  adminOverride?: boolean;
  rejectionReason?: string;
  updatedAt?: string;
  createdAt: string;
}

export type DocumentLevel =
  | 'Level 1 - Manual Mutu'
  | 'Level 2 - Prosedur'
  | 'Level 3 - Instruksi Kerja'
  | 'Level 4 - Record, Form, Attachment';

export interface DocumentControlMetadata {
  department: string;
  registerNo: string;
  documentLevel: DocumentLevel | '-';
  documentType: string;
  sourceDocumentNumber: string;
  revisionStatus: string;
  approvalDate: string;
  remarks: string;
  weight: string;
  activeWeight: string;
  softCopyFiling: string;
  hardCopyFiling: string;
  planDistribution: string;
  actualDistribution: string;
  distributedTo: string;
  user: string;
}

export interface DocumentItem {
  id: string;
  docNumber: string; // e.g. CGG-HSE-SOP-001
  title: string;
  category: 'SOP' | 'JSA' | 'WI' | 'IBPR' | 'Kebijakan' | 'Form' | 'Memo' | 'Work Permit' | 'Lainnya' | 'Inspection' | 'Incident' | 'PICA' | 'Contractor';
  revision: number;
  owner: string;
  status: 'DRAFT' | 'REVIEW' | 'APPROVED' | 'EFFECTIVE';
  effectiveDate: string;
  fileType: 'PDF' | 'DOCX' | 'XLSX';
  size: string;
  downloadCount: number;
  smkpElement: string;
  summary: string;
  /** Tenant ownership fields; required for contractor/subkon visibility. */
  companyCode?: string;
  parentCompanyCode?: string;
  ownerUserId?: string;
  /** True only when the original binary and metadata are persisted in central Google Drive. */
  cloudStored?: boolean;
  documentControl?: DocumentControlMetadata;
}

export interface ContractorPassport {
  id: string;
  code: string; // e.g. SLS, VIP, BUMA, PAMA
  companyName: string;
  companyRole?: 'Contractor' | 'Subkon';
  parentCompanyCode?: string;
  picName: string;
  picContact: string;
  manpowerCount: number;
  equipmentCount: number;
  kpiSafetyScore: number;
  safeHours: number;
  activePicaCount: number;
  mcuCompliancePercent: number;
  inductionRatePercent: number;
  status: 'ACTIVE' | 'WARNING' | 'SUSPENDED';
  safetyPassportExpiry: string;
}

export interface MiningLocationGIS {
  id: string;
  name: MiningArea;
  utm: string;
  lat: number;
  lng: number;
  description: string;
  activeHazards: number;
  activeInspections: number;
  safetyStatus: 'SAFE' | 'WARNING' | 'ALERT';
  zoneType: 'PIT' | 'HAUL_ROAD' | 'STOCKPILE' | 'PREPARASI' | 'NURSERY' | 'JETTY' | 'ETO' | 'SAMPLE_HOUSE' | 'PORT' | 'FACILITY' | 'WASTE_DUMP';
}

export interface SyncQueueItem {
  id: string;
  action: 'CREATE' | 'UPDATE' | 'DELETE';
  entity:
    | 'inspection'
    | 'hazard'
    | 'incident'
    | 'pica'
    | 'repository'
    | 'contractor'
    | 'contractor-report'
    | 'contractor-sia';
  payload: unknown;
  timestamp: string;
  status: 'PENDING' | 'SYNCING' | 'SYNCED' | 'CONFLICT' | 'RESOLVED';
  retryCount: number;
  /** Timestamp of the current sync lease; cleared when the item leaves SYNCING. */
  syncStartedAt?: string;
  /** Local account that created this offline item; prevents cross-account sync. */
  ownerUserId?: string;
  /** Tenant at creation time, retained for audit and account-switch checks. */
  ownerCompanyCode?: string;
  /** Server snapshot captured after an optimistic-concurrency (HTTP 409) rejection. */
  conflictServerRecord?: Record<string, unknown>;
  /** Timestamp when the server-side conflict snapshot was captured. */
  conflictDetectedAt?: string;
  /** Explicit human resolution audit metadata; original conflict remains retained. */
  resolvedAt?: string;
  resolvedBy?: string;
  resolvedQueueItemId?: string;
  resolutionBaseUpdatedAt?: string;
  resolutionOfQueueItemId?: string;
  note?: string;
  error?: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: 'success' | 'warning' | 'error' | 'sync';
  timestamp: string;
  read: boolean;
}

export type WindowId =
  | 'dashboard'
  | 'inspection'
  | 'hazard'
  | 'pica'
  | 'incident'
  | 'repository'
  | 'contractor'
  | 'hse-statistics'
  | 'map'
  | 'ai'
  | 'sync'
  | 'settings';

export interface AppWindow {
  id: WindowId;
  title: string;
  isOpen: boolean;
  isMinimized: boolean;
  isMaximized: boolean;
  zIndex: number;
}
// ============================================================
// HDOS FORM RUNTIME CONTRACT
// ============================================================

/**
 * Generic field types used by the Dynamic Form / Runtime Engine.
 *
 * A document imported from Word, Excel, PDF or another source
 * can eventually be mapped into this contract.
 */
export type FormFieldType =
  | 'TEXT'
  | 'TEXTAREA'
  | 'NUMBER'
  | 'DATE'
  | 'TIME'
  | 'DATETIME'
  | 'SELECT'
  | 'MULTI_SELECT'
  | 'RADIO'
  | 'CHECKBOX'
  | 'PHOTO'
  | 'GPS'
  | 'SIGNATURE'
  | 'QR'
  | 'RISK_MATRIX'
  | 'TABLE';

/**
 * Option used by SELECT / MULTI_SELECT / RADIO / CHECKBOX fields.
 */
export interface FormFieldOption {
  value: string;
  label: string;
}

/**
 * Validation rules that can be interpreted by the Runtime Engine.
 */
export interface FormFieldValidation {
  required?: boolean;
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
}

/**
 * Defines one field/question in a dynamic form.
 */
export interface FormFieldDefinition {
  id: string;
  order: number;

  label: string;
  description?: string;

  type: FormFieldType;

  options?: FormFieldOption[];

  validation?: FormFieldValidation;

  /**
   * Used for HSE findings.
   * If true, a negative answer can become a Finding.
   */
  createsFindingOnNegative?: boolean;

  /**
   * Defines the negative answer/value for fields that can
   * generate an HSE finding.
   */
  negativeValue?: string;

  /**
   * Allows a field to be displayed only when another field
   * satisfies a condition.
   */
  visibility?: {
    fieldId: string;
    operator:
      | 'equals'
      | 'not_equals'
      | 'contains'
      | 'not_contains';
    value: string;
  };

  /**
   * Metadata used by the Runtime Engine and AI parser.
   */
  metadata?: Record<string, unknown>;
}

/**
 * Runtime form definition.
 *
 * This is the normalized representation of a form/checklist
 * originating from Repository.
 */
export interface FormApprovalRecord {
  role: 'Foreman Safety' | 'SPV HSE' | 'KTT';
  approvedBy: string;
  approvedAt: string;
}

export interface FormApprovalWorkflow {
  contentReviewed: boolean;
  referencesReviewed: boolean;
  criticalityReviewed: boolean;
  approvals: {
    foreman?: FormApprovalRecord;
    spvHse?: FormApprovalRecord;
    ktt?: FormApprovalRecord;
  };
  publishedBy?: string;
  publishedAt?: string;
}

export interface FormDefinition {
  id: string;

  /**
   * Repository document that is the source of this form.
   */
  sourceDocumentId?: string;

  formNumber?: string;
  title: string;

  category?: string;
  department?: string;
  area?: string;

  revision?: string;
  effectiveDate?: string;

  status: 'DRAFT' | 'REVIEW' | 'APPROVED' | 'PUBLISHED' | 'ARCHIVED';

  version: number;

  fields: FormFieldDefinition[];

  /**
   * Indicates that the definition was generated by AI.
   */
  approvalWorkflow?: FormApprovalWorkflow;

  generatedByAI?: boolean;

  /**
   * AI confidence for the generated structure.
   * This is informational and must not bypass human approval.
   */
  aiConfidence?: number;

  createdAt: string;
  updatedAt: string;
}

/**
 * One submitted answer from a Runtime Form.
 */
export interface FormAnswer {
  fieldId: string;

  value:
    | string
    | number
    | boolean
    | string[]
    | null;

  /**
   * Evidence attached to this answer.
   */
  evidenceIds?: string[];

  /**
   * GPS captured at the time of answering.
   */
  gpsCoordinates?: {
    latitude: number;
    longitude: number;
    accuracy?: number;
    altitude?: number;
  };

  timestamp: string;
}

/**
 * A runtime form submission.
 *
 * This is the bridge between the generic Form Engine and
 * domain modules such as Inspection, Hazard and Incident.
 */
export interface FormSubmission {
  id: string;

  formId: string;
  formVersion: number;

  submittedBy: string;

  startedAt: string;
  submittedAt?: string;

  status: 'DRAFT' | 'SUBMITTED' | 'SYNCED' | 'REJECTED';

  answers: FormAnswer[];

  /**
   * Generated findings from negative answers.
   */
  findingIds?: string[];

  /**
   * Domain record created from this submission.
   */
  inspectionId?: string;
  hazardIds?: string[];
  incidentId?: string;

  createdAt: string;
  updatedAt: string;
}

/**
 * Normalized HSE Finding.
 *
 * Finding is intentionally separate from PICA.
 * One finding can create one PICA without duplicating
 * the finding data inside the PICA contract.
 */
export interface HSEFinding {
  id: string;

  sourceType:
    | 'INSPECTION'
    | 'HAZARD'
    | 'INCIDENT'
    | 'AUDIT'
    | 'FORM';

  sourceId: string;

  formId?: string;
  fieldId?: string;

  title: string;
  description: string;

  answerValue?: string | number | boolean;

  severity?: number;
  likelihood?: number;

  riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

  photoIds?: string[];

  gpsCoordinates?: {
    latitude: number;
    longitude: number;
    accuracy?: number;
  };

  status: 'OPEN' | 'IN_PROGRESS' | 'CLOSED';

  picaId?: string;

  createdAt: string;
  updatedAt: string;
}
