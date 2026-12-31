import {
    ProgramType,
    ApplicationStatus,
    ApplicationFeeWaiverStatus,
    TestStatus,
    FacultyContactStatus,
    DocumentStatus,
    RecommenderStatus,
    StipendFrequency,
    HealthInsuranceCoverage,
    AssistantshipType,
    ScholarshipStatus
} from './enums';

export interface CustomFieldDefinition {
    id: string; // uuid
    name: string;
    type: 'text' | 'number' | 'boolean' | 'date' | 'select' | 'calculated';
    options?: string[]; // For 'select' type
    placeholder?: string;
    required?: boolean;
    visible?: boolean; // Field visibility (default: true)
    order?: number; // Display order
    calculatedFormula?: string; // For calculated fields, e.g., "deadline - today" or "applicationFee * 0.1"
}

export interface Correspondence {
    id: string | number;
    date: string; // ISO Date
    type: 'Email Sent' | 'Email Received' | 'Meeting' | 'Other';
    subject: string;
    notes: string;
}

export interface EssayDraft {
    id: string | number;
    version: number;
    date: string; // ISO Date
    wordCount: number;
    filePath?: string;
    notes: string;
}

export interface Essay {
    id: string | number;
    type: 'SOP' | 'Personal History' | 'Diversity Statement' | 'Other';
    name: string;
    drafts: EssayDraft[];
    status: 'Not Started' | 'Drafting' | 'Finalized';
    finalDraftId?: string | number;
}

export interface FacultyContact {
    id: string | number;
    name: string;
    website: string;
    email: string;
    researchArea: string;
    contactStatus: FacultyContactStatus;
    contactDate: string | null; // ISO Date string
    interviewDate: string | null; // ISO Date string
    // Interview Prep
    interviewNotes?: string;
    questions?: string;
    answers?: string;
    // Research Fit
    papersRead?: string[];
    fitScore?: number; // 1-10
    fitNotes?: string;
    correspondence?: Correspondence[];
}

export interface Reminder {
    id: string;
    text: string;
    date: string; // YYYY-MM-DD (required by HTML date input)
    completed: boolean;
}

export interface LocationDetails {
    city: string;
    state?: string;
    country: string;
    latitude: number;
    longitude: number;
    timezone: string;
    utcOffset: number; // Offset in seconds
    dstActive?: boolean;
}

export interface UniversityResult {
    name: string;
    web_pages: string[];
    country: string;
    'state-province': string | null;
    domains: string[];
}

export type FerpaWaiverStatus = 'Waived' | 'Not Waived' | 'Unknown';

export interface Recommender {
    id: string | number;
    globalRecommenderId?: string;
    name: string;
    title: string;
    email: string;
    relationship: string;
    status: RecommenderStatus;
    dateRequested: string | null;
    dateSubmitted: string | null;
    lastRemindedDate?: string | null;
    portalLink?: string;
    ferpaWaiver?: FerpaWaiverStatus;
    notes: string;
}

export interface FinancialOffer {
    received: boolean;
    stipendAmount: number;
    stipendFrequency: StipendFrequency;
    currency?: string; // Optional ISO 4217 currency override (falls back to Application.currency or USD)
    tuitionWaiver: number; // Percentage (0-100)
    healthInsurance: HealthInsuranceCoverage;
    assistantship: AssistantshipType;
    assistantshipHours: number; // Hours per week
    notes: string;
}

export interface Scholarship {
    id: string | number;
    name: string;
    amount: number;
    currency?: string; // Optional ISO 4217 currency override (falls back to Application.currency or USD)
    duration: string; // e.g., "1 year", "Renewable"
    deadline: string | null;
    status: ScholarshipStatus;
    link: string;
    notes: string;
}

export interface StatusChange {
    status: ApplicationStatus;
    timestamp: string; // ISO date
    note?: string;
}

export interface GlobalRecommender {
    id: string;
    name: string;
    title: string;
    institution: string;
    email: string;
    phone?: string;
    relationship: string;
    notes: string;
    // Track which applications use this recommender
    applicationIds: string[];
}

export interface Application {
    id: string;
    isPinned?: boolean;
    admissionChance?: number; // 0-100 percentage
    statusHistory?: StatusChange[];
    decisionDeadline?: string; // Date to respond to offer by
    tags?: string[]; // Custom labels like "Dream School", "Safety"
    universityName: string;
    programName: string;
    programType: ProgramType;
    customProgramType?: string;
    department: string;
    location: string;
    locationDetails?: LocationDetails;
    isR1: boolean;
    universityRanking: string;
    departmentRanking: string;

    status: ApplicationStatus;
    deadline: string | null;
    preferredDeadline: string | null;
    admissionTerm: 'Spring' | 'Fall' | 'Summer' | null;
    admissionYear: string | null;
    applicationFee: number;
    currency?: string; // ISO 4217 currency code (default: 'USD')
    feeWaiverStatus: ApplicationFeeWaiverStatus;
    portalLink: string;

    documents: {
        cv: { required: boolean; status: DocumentStatus; submitted: string | null; filePath?: string };
        statementOfPurpose: { required: boolean; status: DocumentStatus; submitted: string | null; filePath?: string };
        transcripts: { required: boolean; status: DocumentStatus; submitted: string | null; filePath?: string };
        lor1: { required: boolean; status: DocumentStatus; submitted: string | null; filePath?: string };
        lor2: { required: boolean; status: DocumentStatus; submitted: string | null; filePath?: string };
        lor3: { required: boolean; status: DocumentStatus; submitted: string | null; filePath?: string };
        writingSample: { required: boolean; status: DocumentStatus; submitted: string | null; filePath?: string };
    };

    facultyContacts: FacultyContact[];
    recommenders?: Recommender[];
    reminders?: Reminder[];
    notes: string;

    // Custom Fields (Key: Field ID, Value: Field Value)
    customFields?: Record<string, string | number | boolean>;

    // Financials
    financialOffer?: FinancialOffer;
    scholarships?: Scholarship[];

    // Essays
    essays?: Essay[];

    englishTest: {
        type: string;
        status: TestStatus;
        cost?: number;
    };
    preferredFaculty?: string;

    gre: {
        status: TestStatus;
        cost?: number;
    };
}

export interface ValidationIssue {
    id: string;
    field: string;
    message: string;
    severity: 'error' | 'warning';
}

export interface ValidationResult {
    applicationId: string;
    completeness: number;
    errors: ValidationIssue[];
    warnings: ValidationIssue[];
}

export interface BackupInfo {
    filename: string;
    path: string;
    timestamp: string;
    size: number;
}

export interface BackupResult {
    success: boolean;
    error?: string;
    path?: string;
    timestamp?: string;
    data?: unknown;
}

export type DocumentLoadStatus =
    | 'ok'
    | 'empty'
    | 'migrated'
    | 'newer_version'
    | 'quarantined';

export interface RecoverySnapshot {
    id: string;
    kind: 'auto-backup' | 'backup' | 'quarantine';
    label: string;
    timestamp: string;
    size: number;
    valid: boolean;
    applicationCount?: number;
    schemaVersion?: number;
    error?: string;
}

export interface DocumentPayload {
    version: number;
    applications: Application[];
    lastUpdated: string;
    [key: string]: unknown;
}

export interface LoadDocumentResult {
    status: DocumentLoadStatus;
    document: DocumentPayload | null;
    envelope: Record<string, unknown> | null;
    fingerprint: string;
    loadedVersion: number;
    currentVersion: number;
    error?: string;
    quarantinedSnapshot?: RecoverySnapshot;
    recoverySnapshots?: RecoverySnapshot[];
}

export interface SaveDocumentRequest {
    applications: Application[];
    envelope?: Record<string, unknown> | null;
    expectedFingerprint: string;
    loadedVersion?: number;
    force?: boolean;
}

export interface SaveDocumentResult {
    fingerprint: string;
    version: number;
    lastUpdated: string;
    envelope: Record<string, unknown>;
}

export interface WindowControls {
    minimize: () => Promise<void>;
    maximize: () => Promise<void>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    onMaximizeChange: (callback: (isMaximized: boolean) => void) => () => void;
}

export type AlertKind =
    | 'deadline'
    | 'decision_deadline'
    | 'reminder'
    | 'interview'
    | 'system';

export type NotificationPermissionState = 'granted' | 'denied' | 'prompt';

export interface AlertRecord {
    id: string;
    dedupeKey: string;
    applicationId: string;
    universityName: string;
    programName: string;
    kind: AlertKind;
    title: string;
    body: string;
    dueDate: string;
    daysUntil: number;
    createdAt: string;
    deliveredOs: boolean;
    deliveryError?: string;
    read: boolean;
    dismissed: boolean;
}

export interface AlertCenterPayload {
    alerts: AlertRecord[];
    unreadCount: number;
    notificationsEnabled: boolean;
    permissionState: NotificationPermissionState;
}

export interface DesktopAPI {
    selectFile: () => Promise<string | null>;
    openFile: (path: string) => Promise<void>;
    loadDocument?: () => Promise<LoadDocumentResult>;
    saveDocument?: (request: SaveDocumentRequest) => Promise<SaveDocumentResult>;
    startFreshDocument?: (expectedFingerprint: string) => Promise<LoadDocumentResult>;
    listRecoverySnapshots?: () => Promise<RecoverySnapshot[]>;
    readRecoverySnapshot?: (filename: string) => Promise<string>;
    loadData: () => Promise<unknown>;
    saveData: (data: unknown) => Promise<void>;
    showNotification: (title: string, body: string) => Promise<boolean> | void;
    checkNotificationPermission?: () => Promise<NotificationPermissionState>;
    requestNotificationPermission?: () => Promise<NotificationPermissionState>;
    getAlerts?: () => Promise<AlertCenterPayload>;
    markAlertRead?: (alertId: string) => Promise<AlertCenterPayload>;
    markAllAlertsRead?: () => Promise<AlertCenterPayload>;
    dismissAlert?: (alertId: string) => Promise<AlertCenterPayload>;
    dismissAllAlerts?: () => Promise<AlertCenterPayload>;
    setDeadlineNotificationsEnabled?: (enabled: boolean) => Promise<AlertCenterPayload>;
    checkAlertsNow?: () => Promise<AlertCenterPayload>;
    onAlertsUpdated?: (callback: (payload: AlertCenterPayload) => void) => () => void;
    getVersionInfo: () => Promise<{
        version: string;
        name: string;
    }>;
    checkForUpdates: () => Promise<{ available: boolean; version?: string; error?: string; reason?: string }>;
    downloadUpdate: () => Promise<{ success: boolean; error?: string }>;
    installUpdate: () => Promise<{ success: boolean; error?: string }>;
    onUpdateStatus: (callback: (status: {
        status: string;
        version?: string;
        releaseNotes?: string;
        percent?: number;
        message?: string;
    }) => void) => () => void;
    // Document storage
    copyDocument: (sourcePath: string, appId: string, docType: string) => Promise<BackupResult>;
    deleteDocument: (path: string) => Promise<BackupResult>;
    // Backup methods
    createBackup: () => Promise<BackupResult>;
    listBackups: () => Promise<BackupInfo[]>;
    restoreBackup: (path: string) => Promise<BackupResult>;
    deleteBackup: (path: string) => Promise<BackupResult>;
    autoBackup: () => Promise<BackupResult>;
    /** Local semantic layer sidecar (Tauri desktop only). */
    startSemanticSidecar: (port?: number) => Promise<unknown>;
    stopSemanticSidecar: () => Promise<unknown>;
    getSemanticSidecarStatus: (port?: number) => Promise<unknown>;
    // Window controls for frameless window
    windowControls: WindowControls;
}

declare global {
    interface Window {
        desktop?: DesktopAPI;
    }
}

