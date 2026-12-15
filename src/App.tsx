import React, { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  getRedirectResult,
  onAuthStateChanged,
  reload,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  FilePlus2,
  LogIn,
  LogOut,
  Printer,
  QrCode,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  UploadCloud,
  X,
} from 'lucide-react';
import { A4PrintSheet } from './components/A4PrintSheet';
import { AuthModal } from './components/AuthModal';
import { ClinicalSummaryBar } from './components/ClinicalSummaryBar';
import { DashboardView } from './components/DashboardView';
import { EditableA4PreOpSheet } from './components/EditableA4PreOpSheet';
import { EmergencyShortPreOpForm } from './components/EmergencyShortPreOpForm';
import { FirebaseCleanupModal } from './components/FirebaseCleanupModal';
import { PostOpA4PrintSheet } from './components/PostOpA4PrintSheet';
import { PostOpEvaluationForm } from './components/PostOpEvaluationForm';
import { PreAnestheticForm } from './components/PreAnestheticForm';
import {
  loadPrinterSettings,
  PrinterModal,
  PrinterSettings,
  PrinterSheetChoice,
  savePrinterSettings,
} from './components/PrinterModal';
import { RegistryView } from './components/RegistryView';
import { ShareQrModal } from './components/ShareQrModal';
import { ThaiDateInput } from './components/ThaiDateInput';
import { Time24Input } from './components/Time24Input';
import {
  auth,
  db,
  getFirestoreErrorCode,
  getFriendlyAuthErrorMessage,
  getFriendlyFirestoreErrorMessage,
  googleProvider,
  isCloudAuthorizedUser,
  isIosOrIpadOs,
  isRunningInIframe,
  logFirestoreError,
  OperationType,
  PUBLISHED_APP_URL,
} from './firebase';
import {
  addDaysToIsoDate,
  compactEvaluationForFirestore,
  compareByDateAndSurgeon,
  createEmptyEvaluation,
  DEFAULT_HT_ITEMS,
  DEFAULT_MEDICATION_GROUPS,
  DEFAULT_OXYGEN_OTHER_PRESETS,
  DEFAULT_SPECIALTY_LIST,
  DEFAULT_SUMMARIZER_LIST,
  DEFAULT_SURGEON_LIST,
  DEFAULT_THYROID_ITEMS,
  DEFAULT_WARD_LIST,
  estimateEvaluationPayloadBytes,
  formatThaiDateBE,
  formatThaiScheduleDate,
  generateEvaluationId,
  getEffectiveScheduleType,
  getTodayIsoDate,
  hydrateEvaluationRecord,
  inferPatientGender,
  isSampleEvaluationRecord,
  MedicationGroup,
  OR_ROOM_OPTIONS,
  PreAnestheticEvaluation,
  sanitizeEvaluationForFirestore,
  sanitizeMedicationGroups,
  sanitizeOxygenPresets,
  sanitizeSpecialtyList,
  sanitizeSummarizerList,
  sanitizeSurgeonList,
  sanitizeWardList,
  ScheduleType,
} from './types/evaluation';
import { exportEvaluationJson, exportEvaluationsCsv, exportSingleHtmlReport } from './utils/exportReports';
import {
  canUserDeleteCloudRecord,
  evaluateFirebaseCapacityStatus,
  FirebaseCapacityLevel,
  isFirebaseAdminEmail,
} from './utils/firebaseAudit';
import { handleFormTabNavigation } from './utils/formTabNavigation';
import {
  attemptNativePrintSync,
  buildHospitalPrintJobTitle,
  buildStandalonePrintableHtml,
  downloadPrintableHtmlFile,
  HospitalPrintMode,
  isEmbeddedIframeEnvironment,
  isRestrictedInAppBrowser,
  tryPrintViaHiddenIframe,
} from './utils/hospitalPrintEngine';

type ActiveTab = 'form' | 'post_op' | 'dashboard' | 'registry' | 'print_preview';
type PrintSheetMode = 'pre_op' | 'post_op' | 'both';

interface NewFormScheduleDraft {
  hn: string;
  patientName: string;
  dateOfOperation: string;
  surgeon: string;
  scheduleType: ScheduleType;
  orRoom: string;
  caseOrder: string;
  operationTime: string;
}

const LOCAL_RECORDS_STORAGE_KEY = 'bph_local_evaluations_v1';
const ACTIVE_DRAFT_STORAGE_KEY = 'bph_active_draft_v1';
const ACTIVE_DRAFT_DIRTY_STORAGE_KEY = 'bph_active_draft_dirty_v1';
const UNSYNCED_LOCAL_IDS_STORAGE_KEY = 'bph_unsynced_local_ids_v1';
const SYNCED_CLOUD_IDS_STORAGE_KEY = 'bph_synced_cloud_ids_v1';
const OFFLINE_BYPASS_STORAGE_KEY = 'bph_offline_bypass_v1';
const PENDING_REDIRECT_STORAGE_KEY = 'bph_pending_google_redirect_v1';
const SHARED_EVALUATION_STATUSES = ['draft', 'evaluated', 'post_op_completed', 'locked'] as const;
export const CLOUD_EVALUATIONS_QUERY_LIMIT = 2500;
const LOCAL_CACHE_MAX_CLOUD_MIRROR = 60;
const LOCAL_CACHE_MAX_JSON_CHARS = 1_200_000;

function loadOfflineBypassPreference(): boolean {
  try {
    if (typeof window !== 'undefined') {
      if (window.sessionStorage?.getItem(OFFLINE_BYPASS_STORAGE_KEY) === '1') return true;
      if (window.localStorage?.getItem(OFFLINE_BYPASS_STORAGE_KEY) === '1') return true;
    }
  } catch {
    // ignore storage access errors
  }
  return false;
}

function persistOfflineBypassPreference(enabled: boolean) {
  try {
    if (typeof window === 'undefined') return;
    if (enabled) {
      window.sessionStorage?.setItem(OFFLINE_BYPASS_STORAGE_KEY, '1');
      window.localStorage?.setItem(OFFLINE_BYPASS_STORAGE_KEY, '1');
    } else {
      window.sessionStorage?.removeItem(OFFLINE_BYPASS_STORAGE_KEY);
      window.localStorage?.removeItem(OFFLINE_BYPASS_STORAGE_KEY);
    }
  } catch {
    // ignore storage access errors
  }
}

function markPendingGoogleRedirect(pending: boolean) {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    if (pending) {
      window.sessionStorage.setItem(PENDING_REDIRECT_STORAGE_KEY, String(Date.now()));
    } else {
      window.sessionStorage.removeItem(PENDING_REDIRECT_STORAGE_KEY);
    }
  } catch {
    // ignore storage access errors
  }
}

function consumePendingGoogleRedirect(): boolean {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return false;
    const raw = window.sessionStorage.getItem(PENDING_REDIRECT_STORAGE_KEY);
    window.sessionStorage.removeItem(PENDING_REDIRECT_STORAGE_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < 5 * 60 * 1000;
  } catch {
    return false;
  }
}

/**
 * Builds a bounded localStorage JSON payload that ALWAYS keeps 100% of unsynced/local-only
 * records while capping already-synced Cloud mirrors so Safari/iPadOS never hits the 5MB
 * quota limit (which would break Firebase Auth persistence and crash/reload the tab).
 */
function buildBoundedLocalRecordsJson(
  list: PreAnestheticEvaluation[],
  options: {
    unsyncedIds: Set<string>;
    inFlightIds: Set<string>;
    knownCloudIds: Set<string>;
    dirtyId: string | null;
  },
): { json: string; unsyncedOnlyJson: string } {
  type CompactRecord = ReturnType<typeof compactEvaluationForFirestore>;
  const priorityItems: CompactRecord[] = [];
  const mirrorItems: CompactRecord[] = [];

  for (const item of list) {
    const isPriority =
      options.unsyncedIds.has(item.id) ||
      options.inFlightIds.has(item.id) ||
      options.dirtyId === item.id ||
      !options.knownCloudIds.has(item.id);
    if (isPriority) {
      priorityItems.push(compactEvaluationForFirestore(item));
    } else if (mirrorItems.length < LOCAL_CACHE_MAX_CLOUD_MIRROR) {
      mirrorItems.push(compactEvaluationForFirestore(item));
    }
  }

  const unsyncedOnlyJson = JSON.stringify(priorityItems);
  if (unsyncedOnlyJson.length >= LOCAL_CACHE_MAX_JSON_CHARS || mirrorItems.length === 0) {
    return { json: unsyncedOnlyJson, unsyncedOnlyJson };
  }

  // Incrementally include recent synced Cloud mirrors up to budget
  const selected = [...priorityItems];
  let approxChars = unsyncedOnlyJson.length;
  for (const mirror of mirrorItems) {
    const serialized = JSON.stringify(mirror);
    if (approxChars + serialized.length + 1 > LOCAL_CACHE_MAX_JSON_CHARS) {
      break;
    }
    selected.push(mirror);
    approxChars += serialized.length + 1;
  }

  return { json: JSON.stringify(selected), unsyncedOnlyJson };
}

function loadIdSetFromStorage(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0));
  } catch {
    return new Set();
  }
}

function persistIdSetToStorage(key: string, ids: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(ids).slice(-2000)));
  } catch {
    // ignore storage quota errors
  }
}

function loadSyncedCloudIds(): Set<string> {
  return loadIdSetFromStorage(SYNCED_CLOUD_IDS_STORAGE_KEY);
}

function persistSyncedCloudIds(ids: Set<string>) {
  persistIdSetToStorage(SYNCED_CLOUD_IDS_STORAGE_KEY, ids);
}

function loadUnsyncedLocalIds(): Set<string> {
  return loadIdSetFromStorage(UNSYNCED_LOCAL_IDS_STORAGE_KEY);
}

function persistUnsyncedLocalIds(ids: Set<string>) {
  persistIdSetToStorage(UNSYNCED_LOCAL_IDS_STORAGE_KEY, ids);
}

function loadActiveDraftDirtyId(): string | null {
  try {
    const raw = localStorage.getItem(ACTIVE_DRAFT_DIRTY_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function persistActiveDraftDirtyId(id: string | null) {
  try {
    if (id && id.trim()) {
      localStorage.setItem(ACTIVE_DRAFT_DIRTY_STORAGE_KEY, id.trim());
    } else {
      localStorage.removeItem(ACTIVE_DRAFT_DIRTY_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

function loadSavedLocalRecords(): PreAnestheticEvaluation[] {
  try {
    const raw = localStorage.getItem(LOCAL_RECORDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const hydratedList: PreAnestheticEvaluation[] = [];
    for (const item of parsed) {
      try {
        const hydrated = hydrateEvaluationRecord(item, undefined, 'local');
        if (!hydrated || isSampleEvaluationRecord(hydrated)) continue;
        hydratedList.push(hydrated);
      } catch {
        // Skip only an unparseable item so all other saved records remain intact
      }
    }
    return hydratedList.sort((a, b) => compareByDateAndSurgeon(a, b, 'desc'));
  } catch {
    return [];
  }
}

function loadActiveDraftOrEmpty(): PreAnestheticEvaluation {
  try {
    const raw = localStorage.getItem(ACTIVE_DRAFT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const hydrated = hydrateEvaluationRecord(parsed, undefined, 'local');
      if (hydrated && !isSampleEvaluationRecord(hydrated)) {
        return hydrated;
      }
    }
  } catch {
    // ignore storage error
  }
  return createEmptyEvaluation('local');
}

function buildRecordFingerprint(rec: PreAnestheticEvaluation): string {
  const sanitized = sanitizeEvaluationForFirestore(rec, 'fp');
  return JSON.stringify(sanitized);
}

function hasPartialPreOpData(rec: PreAnestheticEvaluation): boolean {
  const fd = rec.formData;
  const h = fd.history;
  const pe = fd.physicalExam;
  const inv = fd.investigation;
  const lab = fd.laboratory;
  const pm = fd.premedication;
  const ap = fd.anestheticPlan;
  return Boolean(
    rec.dateOfVisit?.trim() ||
      rec.diagnosis?.trim() ||
      rec.operation?.trim() ||
      rec.asaClass ||
      h.presentIllness?.trim() ||
      h.pastIllness?.trim() ||
      h.allergyStatus !== 'none' ||
      h.underlyingStatus !== 'none' ||
      h.dm ||
      h.ht ||
      h.dlp ||
      h.ckd ||
      h.heartDisease ||
      (h.otherUnderlying || []).some((u) => u.trim()) ||
      h.medication?.trim() ||
      pe.bw?.trim() ||
      pe.ht?.trim() ||
      pe.bp?.trim() ||
      pe.mallampatiClass ||
      inv.cxrStatus ||
      inv.ekgStatus ||
      inv.other?.trim() ||
      lab.hb?.trim() ||
      lab.hct?.trim() ||
      lab.wbc?.trim() ||
      lab.plt?.trim() ||
      lab.k?.trim() ||
      lab.cr?.trim() ||
      pm.npoTime?.trim() ||
      (pm.items || []).some((m) => m.trim()) ||
      (fd.problemList || []).some((p) => p.trim()) ||
      ap.gaSelected ||
      ap.raSelected ||
      ap.macSelected,
  );
}

function getDefaultPreOpViewMode(
  rec: PreAnestheticEvaluation,
): 'paper' | 'form' | 'emergency_short' {
  if (getEffectiveScheduleType(rec) === 'emergency') {
    const fd = rec.formData;
    const pe = fd.physicalExam;
    const inv = fd.investigation;
    const lab = fd.laboratory;
    const hasDetailedClinicalExam = Boolean(
      pe.bw?.trim() ||
        pe.ht?.trim() ||
        pe.bp?.trim() ||
        pe.mallampatiClass ||
        inv.cxrStatus ||
        inv.ekgStatus ||
        lab.hb?.trim() ||
        lab.hct?.trim() ||
        lab.wbc?.trim() ||
        lab.plt?.trim() ||
        lab.cr?.trim(),
    );
    if (!hasDetailedClinicalExam) {
      return 'emergency_short';
    }
  }
  return hasPartialPreOpData(rec) ? 'paper' : 'form';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('form');
  const [printSheetMode, setPrintSheetMode] = useState<PrintSheetMode>('both');
  const [user, setUser] = useState<User | null>(null);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isCleanupModalOpen, setIsCleanupModalOpen] = useState(false);
  const [isShareQrOpen, setIsShareQrOpen] = useState(false);
  const [isPrinterModalOpen, setIsPrinterModalOpen] = useState(false);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!isToolsMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setIsToolsMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsToolsMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isToolsMenuOpen]);
  const [printerSettings, setPrinterSettings] = useState<PrinterSettings>(() =>
    loadPrinterSettings(),
  );
  const [activePrintJob, setActivePrintJob] = useState<{
    mode: HospitalPrintMode;
    record: PreAnestheticEvaluation;
  } | null>(null);
  const [blockedPrintFallback, setBlockedPrintFallback] = useState<{
    mode: HospitalPrintMode;
    jobTitle: string;
    html: string;
    fileName: string;
    reason: 'iframe_sandbox' | 'in_app_browser' | 'browser_blocked';
  } | null>(null);
  const printSourceRef = useRef<HTMLDivElement | null>(null);
  const [allowOfflineBypass, setAllowOfflineBypass] = useState<boolean>(() =>
    loadOfflineBypassPreference(),
  );
  const updateAllowOfflineBypass = (next: boolean) => {
    setAllowOfflineBypass(next);
    persistOfflineBypassPreference(next);
  };
  const isVerifiedCloudUser = Boolean(user && isEmailVerified);
  const [cloudRecords, setCloudRecords] = useState<PreAnestheticEvaluation[]>([]);
  const [cloudDocBytesById, setCloudDocBytesById] = useState<Record<string, number>>({});
  const [localRecords, setLocalRecords] = useState<PreAnestheticEvaluation[]>(() =>
    loadSavedLocalRecords(),
  );
  const [isLoadingRecords, setIsLoadingRecords] = useState(true);
  const [isPullingCloud, setIsPullingCloud] = useState(false);
  const [registryFocusNonce, setRegistryFocusNonce] = useState(0);
  const [openDateRangeCleanupNonce, setOpenDateRangeCleanupNonce] = useState(0);
  const [capacityAlertDismissedLevel, setCapacityAlertDismissedLevel] = useState<
    Exclude<FirebaseCapacityLevel, 'ok'> | null
  >(null);
  const lastCapacityToastLevelRef = useRef<FirebaseCapacityLevel>('ok');
  const [currentForm, setCurrentForm] = useState<PreAnestheticEvaluation>(() =>
    loadActiveDraftOrEmpty(),
  );
  const [preOpViewMode, setPreOpViewMode] = useState<'paper' | 'form' | 'emergency_short'>(() =>
    getDefaultPreOpViewMode(loadActiveDraftOrEmpty()),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncingLocal, setIsSyncingLocal] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudRetryNonce, setCloudRetryNonce] = useState(0);
  const [remoteUpdateCandidate, setRemoteUpdateCandidate] =
    useState<PreAnestheticEvaluation | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [unsyncedLocalIdsVersion, setUnsyncedLocalIdsVersion] = useState(0);
  const purgedSampleIdsRef = useRef<Set<string>>(new Set());
  const knownCloudIdsRef = useRef<Set<string>>(loadSyncedCloudIds());
  const unsyncedLocalIdsRef = useRef<Set<string>>(loadUnsyncedLocalIds());
  const inFlightWritesRef = useRef<Map<string, Promise<void>>>(new Map());
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const autoSyncedUidRef = useRef<string | null>(null);
  const lastLocalFpRef = useRef<Map<string, string>>(new Map());
  const lastCloudFpRef = useRef<Map<string, string>>(new Map());
  const lastUserEditAtRef = useRef<number>(0);
  const initialDraftDirtyId = loadActiveDraftDirtyId();
  const dirtyFormIdRef = useRef<string | null>(
    initialDraftDirtyId && initialDraftDirtyId === currentForm.id ? initialDraftDirtyId : null,
  );
  const firstDirtyAtRef = useRef<number>(dirtyFormIdRef.current ? Date.now() : 0);
  const pendingCloudSaveRef = useRef<{ record: PreAnestheticEvaluation; fp: string } | null>(null);
  const cloudRetryAttemptsRef = useRef<number>(0);
  const lastHiddenAtRef = useRef<number>(0);
  const lastForegroundPullAtRef = useRef<number>(0);
  const currentFormRef = useRef<PreAnestheticEvaluation>(currentForm);
  currentFormRef.current = currentForm;
  const userRef = useRef<User | null>(user);
  userRef.current = user;
  const cloudRecordsRef = useRef<PreAnestheticEvaluation[]>(cloudRecords);
  cloudRecordsRef.current = cloudRecords;
  const localRecordsRef = useRef<PreAnestheticEvaluation[]>(localRecords);
  localRecordsRef.current = localRecords;
  const lastPersistedLocalJsonRef = useRef<string | null>(null);
  const [isNewFormModalOpen, setIsNewFormModalOpen] = useState(false);
  const [newFormDraft, setNewFormDraft] = useState<NewFormScheduleDraft>(() => ({
    hn: '',
    patientName: '',
    dateOfOperation: getTodayIsoDate(),
    surgeon: '',
    scheduleType: 'elective',
    orRoom: '',
    caseOrder: '',
    operationTime: '',
  }));
  const [hasCloudCatalog, setHasCloudCatalog] = useState(false);
  const [hasCloudWardCatalog, setHasCloudWardCatalog] = useState(false);
  const [hasCloudSurgeonCatalog, setHasCloudSurgeonCatalog] = useState(false);
  const [hasCloudOxygenCatalog, setHasCloudOxygenCatalog] = useState(false);
  const [hasCloudSummarizerCatalog, setHasCloudSummarizerCatalog] = useState(false);
  const [hasCloudVisitorCatalog, setHasCloudVisitorCatalog] = useState(false);
  const [hasCloudSpecialtyCatalog, setHasCloudSpecialtyCatalog] = useState(false);
  const [wardOptions, setWardOptions] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('bph_ward_list_v1');
      if (saved) return sanitizeWardList(JSON.parse(saved));
    } catch {
      // ignore storage error
    }
    return [...DEFAULT_WARD_LIST];
  });
  const [specialtyOptions, setSpecialtyOptions] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('bph_specialty_list_v1');
      if (saved) return sanitizeSpecialtyList(JSON.parse(saved));
    } catch {
      // ignore storage error
    }
    return [...DEFAULT_SPECIALTY_LIST];
  });
  const [surgeonOptions, setSurgeonOptions] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('bph_surgeon_list_v1');
      if (saved) return sanitizeSurgeonList(JSON.parse(saved));
    } catch {
      // ignore storage error
    }
    return [...DEFAULT_SURGEON_LIST];
  });
  const [oxygenPresets, setOxygenPresets] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('bph_oxygen_presets_v1');
      if (saved) return sanitizeOxygenPresets(JSON.parse(saved));
    } catch {
      // ignore storage error
    }
    return [...DEFAULT_OXYGEN_OTHER_PRESETS];
  });
  const [summarizerOptions, setSummarizerOptions] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('bph_summarizer_list_v1');
      if (saved) return sanitizeSummarizerList(JSON.parse(saved));
    } catch {
      // ignore storage error
    }
    return [...DEFAULT_SUMMARIZER_LIST];
  });
  const [visitorOptions, setVisitorOptions] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('bph_visitor_list_v1');
      if (saved) return sanitizeSummarizerList(JSON.parse(saved));
    } catch {
      // ignore storage error
    }
    return [...DEFAULT_SUMMARIZER_LIST];
  });
  const ensureOtherGroupOnce = (groups: MedicationGroup[]): MedicationGroup[] => {
    try {
      const migrated = localStorage.getItem('bph_med_other_added_v1');
      if (!migrated && !groups.some((g) => g.id === 'other')) {
        localStorage.setItem('bph_med_other_added_v1', '1');
        return [...groups, { id: 'other', label: '11. ยาอื่นๆ', items: [] }];
      }
      if (!migrated) {
        localStorage.setItem('bph_med_other_added_v1', '1');
      }
    } catch {
      // ignore storage error
    }
    return groups;
  };
  const applyMedicationCatalogUpdatesOnce = (
    groups: MedicationGroup[],
    storageKey: string,
  ): { groups: MedicationGroup[]; changed: boolean } => {
    try {
      if (localStorage.getItem(storageKey)) {
        return { groups, changed: false };
      }
      localStorage.setItem(storageKey, '1');
    } catch {
      // ignore storage error
    }

    let changed = false;
    let next = groups.map((g) => ({ ...g, items: [...g.items] }));

    const htGroup = next.find((g) => g.id === 'ht');
    if (htGroup) {
      const existingLower = new Set(htGroup.items.map((it) => it.trim().toLowerCase()));
      for (const item of DEFAULT_HT_ITEMS) {
        if (!existingLower.has(item.trim().toLowerCase()) && htGroup.items.length < 30) {
          htGroup.items.push(item);
          existingLower.add(item.trim().toLowerCase());
          changed = true;
        }
      }
    }

    if (!next.some((g) => g.id === 'thyroid')) {
      const thyroidGroup: MedicationGroup = {
        id: 'thyroid',
        label: '10. ยาไทรอยด์ (Thyroid)',
        items: [...DEFAULT_THYROID_ITEMS],
      };
      const otherIdx = next.findIndex((g) => g.id === 'other');
      if (otherIdx !== -1) {
        if (next[otherIdx].label === '10. ยาอื่นๆ') {
          next[otherIdx] = { ...next[otherIdx], label: '11. ยาอื่นๆ' };
        }
        next = [...next.slice(0, otherIdx), thyroidGroup, ...next.slice(otherIdx)];
      } else {
        next = [...next, thyroidGroup];
      }
      changed = true;
    }

    return { groups: next.slice(0, 20), changed };
  };
  const [medicationGroups, setMedicationGroups] = useState<MedicationGroup[]>(() => {
    try {
      const saved = localStorage.getItem('bph_med_groups_v1');
      if (saved) {
        const base = ensureOtherGroupOnce(sanitizeMedicationGroups(JSON.parse(saved)));
        const upgraded = applyMedicationCatalogUpdatesOnce(base, 'bph_med_thyroid_ht_v1');
        if (upgraded.changed) {
          localStorage.setItem('bph_med_groups_v1', JSON.stringify(upgraded.groups));
        }
        return upgraded.groups;
      }
    } catch {
      // ignore storage error
    }
    return sanitizeMedicationGroups(DEFAULT_MEDICATION_GROUPS);
  });

  const showNotice = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
  };

  useEffect(() => {
    if (!notice) return;
    const duration = notice.type === 'error' ? 7000 : 3800;
    const timer = setTimeout(() => setNotice(null), duration);
    return () => clearTimeout(timer);
  }, [notice]);

  // Seed initial local fingerprints once on mount so viewing saved records doesn't trigger redundant writes
  useEffect(() => {
    localRecords.forEach((rec) => {
      lastLocalFpRef.current.set(rec.id, buildRecordFingerprint(rec));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persistBoundedLocalRecordsNow = (list: PreAnestheticEvaluation[]) => {
    try {
      const { json, unsyncedOnlyJson } = buildBoundedLocalRecordsJson(list, {
        unsyncedIds: unsyncedLocalIdsRef.current,
        inFlightIds: new Set(inFlightWritesRef.current.keys()),
        knownCloudIds: knownCloudIdsRef.current,
        dirtyId: dirtyFormIdRef.current,
      });
      if (json === lastPersistedLocalJsonRef.current) return;
      try {
        localStorage.setItem(LOCAL_RECORDS_STORAGE_KEY, json);
        lastPersistedLocalJsonRef.current = json;
      } catch {
        // On tight Safari 5MB quota, fall back to storing ONLY unsynced/local-only records
        try {
          localStorage.setItem(LOCAL_RECORDS_STORAGE_KEY, unsyncedOnlyJson);
          lastPersistedLocalJsonRef.current = unsyncedOnlyJson;
        } catch {
          // ignore if storage completely unavailable
        }
      }
    } catch {
      // ignore serialization errors
    }
  };

  const persistActiveDraftNow = (form: PreAnestheticEvaluation) => {
    try {
      const hasDraftInput = Boolean(
        form.patientName.trim() ||
          form.hn.trim() ||
          form.an.trim() ||
          form.diagnosis.trim() ||
          form.operation.trim(),
      );
      if (hasDraftInput) {
        localStorage.setItem(ACTIVE_DRAFT_STORAGE_KEY, JSON.stringify(form));
      } else {
        localStorage.removeItem(ACTIVE_DRAFT_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota errors
    }
  };

  const flushLocalStorageCaches = () => {
    persistBoundedLocalRecordsNow(localRecordsRef.current);
    persistActiveDraftNow(currentFormRef.current);
  };

  // Persist bounded local evaluations to browser localStorage (debounced to avoid iPad/mobile main-thread thrash)
  useEffect(() => {
    const timer = setTimeout(() => {
      persistBoundedLocalRecordsNow(localRecords);
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localRecords]);

  // Auto-save active form draft so unsaved work is never lost on refresh (debounced so typing stays smooth)
  useEffect(() => {
    const timer = setTimeout(() => {
      persistActiveDraftNow(currentForm);
    }, 300);
    return () => clearTimeout(timer);
  }, [currentForm]);

  // Complete any pending mobile Google redirect sign-in on startup
  useEffect(() => {
    let active = true;
    const hadPendingRedirect = consumePendingGoogleRedirect();
    getRedirectResult(auth)
      .then((cred) => {
        if (!active) return;
        if (cred?.user) {
          void handleAuthSuccess(cred.user);
          return;
        }
        if (hadPendingRedirect && !auth.currentUser) {
          const msg = isIosOrIpadOs()
            ? 'Safari บน iPad/iPhone บล็อกการเปลี่ยนหน้ากลับจาก Google — กรุณากดปุ่ม "เข้าสู่ระบบด้วยบัญชี Google" ด้านบนแล้วเลือก "อนุญาต (Allow)" หรือเข้าสู่ระบบด้วยอีเมล/รหัสผ่านด้านล่าง'
            : 'เบราว์เซอร์ไม่ได้ส่งสถานะการเข้าสู่ระบบ Google กลับมา (อาจเกิดจากโหมดส่วนตัวหรือการบล็อกคุกกี้) กรุณาลองกดปุ่ม Google อีกครั้งหรือใช้อีเมล/รหัสผ่าน';
          setCloudError(msg);
          showNotice('error', msg);
        }
      })
      .catch((error) => {
        if (!active) return;
        const code = getFirestoreErrorCode(error);
        if (code === 'auth/no-auth-event' || code === 'unknown') return;
        const msg = getFriendlyAuthErrorMessage(error);
        setCloudError(msg);
        showNotice('error', msg);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen to Firebase Auth state and ensure ID token claims (email_verified / google.com) stay fresh
  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (!active) return;
      if (!nextUser) {
        setUser(null);
        setIsEmailVerified(false);
        setAuthReady(true);
        setCloudRecords([]);
        setCloudDocBytesById({});
        setCloudError(null);
        setRemoteUpdateCandidate(null);
        setIsLoadingRecords(false);
        return;
      }

      const syncVerifiedState = async () => {
        let authorized = isCloudAuthorizedUser(nextUser);
        if (!authorized) {
          try {
            await reload(nextUser);
            authorized = isCloudAuthorizedUser(auth.currentUser ?? nextUser);
          } catch {
            // Keep existing state when offline
          }
        }
        if (authorized) {
          try {
            const tokenResult = await nextUser.getIdTokenResult();
            const hasVerifiedClaim =
              tokenResult.claims?.email_verified === true ||
              tokenResult.signInProvider === 'google.com';
            if (!hasVerifiedClaim) {
              await nextUser.getIdToken(true);
            }
          } catch {
            // Keep existing token when offline
          }
        }
        if (!active) return;
        const latestUser = auth.currentUser ?? nextUser;
        setUser(latestUser);
        setIsEmailVerified(authorized);
        setAuthReady(true);
        if (authorized) {
          updateAllowOfflineBypass(false);
          setIsAuthModalOpen(false);
        } else {
          setCloudRecords([]);
          setCloudDocBytesById({});
          setCloudError(null);
          setRemoteUpdateCandidate(null);
          setIsLoadingRecords(false);
        }
      };

      void syncVerifiedState();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const markIdUnsynced = (id: string) => {
    if (!id || deletedIdsRef.current.has(id)) return;
    if (!unsyncedLocalIdsRef.current.has(id)) {
      unsyncedLocalIdsRef.current.add(id);
      persistUnsyncedLocalIds(unsyncedLocalIdsRef.current);
      setUnsyncedLocalIdsVersion((v) => v + 1);
    }
  };

  const clearIdUnsynced = (id: string) => {
    if (!id) return;
    if (unsyncedLocalIdsRef.current.has(id)) {
      unsyncedLocalIdsRef.current.delete(id);
      persistUnsyncedLocalIds(unsyncedLocalIdsRef.current);
      setUnsyncedLocalIdsVersion((v) => v + 1);
    }
  };

  const upsertLocalRecordImmediate = (rec: PreAnestheticEvaluation, fp?: string) => {
    const resolvedFp = fp ?? buildRecordFingerprint(rec);
    lastLocalFpRef.current.set(rec.id, resolvedFp);
    const prev = localRecordsRef.current;
    const exists = prev.some((r) => r.id === rec.id);
    const next = (exists ? prev.map((r) => (r.id === rec.id ? rec : r)) : [...prev, rec]).sort(
      (a, b) => compareByDateAndSurgeon(a, b, 'desc'),
    );
    localRecordsRef.current = next;
    setLocalRecords(next);
    persistBoundedLocalRecordsNow(next);
  };

  const applyCloudSnapshot = (
    items: PreAnestheticEvaluation[],
    options: { fromServer: boolean; hasPendingWrites: boolean },
  ) => {
    items.sort((a, b) => compareByDateAndSurgeon(a, b, 'desc'));
    const nextCloudIds = new Set(items.map((item) => item.id));
    const prevKnownCloudIds = new Set(knownCloudIdsRef.current);
    const prevCloudFpSnapshot = new Map(lastCloudFpRef.current);
    const cloudFpMap = new Map<string, string>();

    nextCloudIds.forEach((id) => knownCloudIdsRef.current.add(id));
    deletedIdsRef.current.forEach((id) => knownCloudIdsRef.current.delete(id));

    // When authoritative server snapshot arrives, detect records deleted remotely by colleagues
    const remotelyDeletedIds = new Set<string>();
    if (options.fromServer) {
      prevKnownCloudIds.forEach((id) => {
        if (!nextCloudIds.has(id) && !inFlightWritesRef.current.has(id)) {
          remotelyDeletedIds.add(id);
          knownCloudIdsRef.current.delete(id);
          lastCloudFpRef.current.delete(id);
          clearIdUnsynced(id);
        }
      });
      persistSyncedCloudIds(knownCloudIdsRef.current);
    }

    items.forEach((item) => {
      const fp = buildRecordFingerprint(item);
      cloudFpMap.set(item.id, fp);
      lastCloudFpRef.current.set(item.id, fp);
      if (dirtyFormIdRef.current !== item.id && !unsyncedLocalIdsRef.current.has(item.id)) {
        lastLocalFpRef.current.set(item.id, fp);
      }
    });

    // If any locally marked unsynced record now matches the authoritative Cloud record, clear its unsynced flag
    if (!options.hasPendingWrites) {
      const currentLocalById = new Map(localRecordsRef.current.map((r) => [r.id, r]));
      items.forEach((item) => {
        if (!unsyncedLocalIdsRef.current.has(item.id)) return;
        if (inFlightWritesRef.current.has(item.id)) return;
        const localRec = currentLocalById.get(item.id);
        const cloudFp = cloudFpMap.get(item.id);
        const localFp = localRec ? buildRecordFingerprint(localRec) : null;
        if (
          localFp &&
          cloudFp &&
          localFp === cloudFp &&
          (dirtyFormIdRef.current !== item.id || buildRecordFingerprint(currentFormRef.current) === cloudFp)
        ) {
          clearIdUnsynced(item.id);
        }
      });
    }

    setCloudRecords(items);
    setCloudError(null);
    setIsLoadingRecords(false);

    // Mirror Cloud records into localStorage cache while pruning records deleted remotely on Cloud
    // and preserving genuinely unsynced local-only records, unsynced local edits, or active in-flight writes
    setLocalRecords((prev) => {
      const preservedUnsyncedMap = new Map<string, PreAnestheticEvaluation>();
      const keptLocalOnly: PreAnestheticEvaluation[] = [];

      for (const r of prev) {
        if (deletedIdsRef.current.has(r.id)) continue;
        if (nextCloudIds.has(r.id)) {
          const isUnsyncedOrActive =
            unsyncedLocalIdsRef.current.has(r.id) ||
            inFlightWritesRef.current.has(r.id) ||
            dirtyFormIdRef.current === r.id;
          if (isUnsyncedOrActive && buildRecordFingerprint(r) !== cloudFpMap.get(r.id)) {
            preservedUnsyncedMap.set(r.id, r);
          }
          continue;
        }
        if (options.fromServer) {
          if (
            inFlightWritesRef.current.has(r.id) ||
            unsyncedLocalIdsRef.current.has(r.id) ||
            dirtyFormIdRef.current === r.id
          ) {
            keptLocalOnly.push(r);
            continue;
          }
          if (remotelyDeletedIds.has(r.id)) continue;
          if (r.ownerId && r.ownerId !== 'local') continue;
        }
        keptLocalOnly.push(r);
      }

      const mergedCloud = items.map((item) => preservedUnsyncedMap.get(item.id) ?? item);
      const next = [...mergedCloud, ...keptLocalOnly].sort((a, b) =>
        compareByDateAndSurgeon(a, b, 'desc'),
      );
      localRecordsRef.current = next;
      return next;
    });

    // Real-time sync for the currently open record when another user/device updates or deletes it
    const activeOpen = currentFormRef.current;
    const remoteMatch = items.find((it) => it.id === activeOpen.id);
    const isDirtyCurrent = dirtyFormIdRef.current === activeOpen.id;
    const isWritingCurrent = inFlightWritesRef.current.has(activeOpen.id);
    const isUnsyncedCurrent = unsyncedLocalIdsRef.current.has(activeOpen.id);

    if (remoteMatch && !options.hasPendingWrites && !isWritingCurrent) {
      const remoteFp = buildRecordFingerprint(remoteMatch);
      const localFp = buildRecordFingerprint(activeOpen);
      const prevCloudFp = prevCloudFpSnapshot.get(activeOpen.id);
      const isStaleCachedSnapshot =
        !options.fromServer && prevCloudFp !== undefined && prevCloudFp === localFp && remoteFp !== prevCloudFp;
      const hasUnsavedLocalDiff =
        (isDirtyCurrent || isUnsyncedCurrent) && localFp !== remoteFp && localFp !== prevCloudFp;

      if (remoteFp === localFp) {
        dirtyFormIdRef.current = null;
        firstDirtyAtRef.current = 0;
        pendingCloudSaveRef.current = null;
        persistActiveDraftDirtyId(null);
        clearIdUnsynced(activeOpen.id);
        setRemoteUpdateCandidate((prev) => (prev?.id === activeOpen.id ? null : prev));
      } else if (isStaleCachedSnapshot) {
        // Ignore stale local Firestore cache snapshots right after a completed save
      } else if (!hasUnsavedLocalDiff && !isDirtyCurrent && !isUnsyncedCurrent) {
        dirtyFormIdRef.current = null;
        firstDirtyAtRef.current = 0;
        pendingCloudSaveRef.current = null;
        persistActiveDraftDirtyId(null);
        lastLocalFpRef.current.set(remoteMatch.id, remoteFp);
        setRemoteUpdateCandidate((prev) => (prev?.id === activeOpen.id ? null : prev));
        currentFormRef.current = remoteMatch;
        setCurrentForm(remoteMatch);
      } else if (options.fromServer && prevCloudFp !== undefined && remoteFp !== prevCloudFp) {
        // Colleague updated the same record while this clinician also has unsaved local edits
        setRemoteUpdateCandidate(remoteMatch);
      }
    } else if (
      options.fromServer &&
      !remoteMatch &&
      remotelyDeletedIds.has(activeOpen.id) &&
      !isDirtyCurrent &&
      !isWritingCurrent &&
      !isUnsyncedCurrent
    ) {
      setRemoteUpdateCandidate(null);
      persistActiveDraftDirtyId(null);
      const empty = createEmptyEvaluation(userRef.current?.uid || 'local');
      currentFormRef.current = empty;
      setCurrentForm(empty);
      showNotice('success', 'รายการที่เปิดอยู่ถูกลบออกจากระบบโดยผู้ใช้อื่นแล้ว');
    }
  };

  // Attach shared real-time Firestore listener ONLY when authReady and user is authenticated & verified
  useEffect(() => {
    if (!authReady || !user || !isEmailVerified) return;

    setIsLoadingRecords(true);
    setCloudError(null);
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const path = 'evaluations';
    const q = query(
      collection(db, path),
      where('status', 'in', [...SHARED_EVALUATION_STATUSES]),
      limit(CLOUD_EVALUATIONS_QUERY_LIMIT),
    );

    const unsubscribe = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        cloudRetryAttemptsRef.current = 0;
        const items: PreAnestheticEvaluation[] = [];
        const rawBytesMap: Record<string, number> = {};
        const sampleIdsToDelete: string[] = [];
        snapshot.forEach((docSnap) => {
          try {
            const raw = docSnap.data() as PreAnestheticEvaluation;
            const docId = docSnap.id || raw?.id;
            if (isSampleEvaluationRecord({ id: docId, hn: raw?.hn ?? '', patientName: raw?.patientName ?? '' })) {
              if (docId && raw?.ownerId === user.uid && !purgedSampleIdsRef.current.has(docId)) {
                sampleIdsToDelete.push(docId);
              }
              return;
            }
            if (docId) {
              rawBytesMap[docId] = estimateEvaluationPayloadBytes(raw);
            }
            const hydrated = hydrateEvaluationRecord(raw, docId, user.uid);
            if (hydrated && !deletedIdsRef.current.has(hydrated.id)) {
              items.push(hydrated);
            }
          } catch {
            // Protect all other records if any single legacy document has unexpected fields
          }
        });

        setCloudDocBytesById(rawBytesMap);
        applyCloudSnapshot(items, {
          fromServer: !snapshot.metadata.fromCache,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
        });

        if (sampleIdsToDelete.length > 0) {
          sampleIdsToDelete.forEach((id) => purgedSampleIdsRef.current.add(id));
          setCurrentForm((prev) =>
            sampleIdsToDelete.includes(prev.id) ? createEmptyEvaluation(user.uid) : prev,
          );
          const batch = writeBatch(db);
          sampleIdsToDelete.forEach((id) => {
            batch.delete(doc(db, path, id));
          });
          batch
            .commit()
            .then(() => {
              showNotice(
                'success',
                `ลบข้อมูลเคสตัวอย่างออกเรียบร้อยแล้ว (${sampleIdsToDelete.length} รายการ) พร้อมบันทึกข้อมูลจริง`,
              );
            })
            .catch((error) => {
              sampleIdsToDelete.forEach((id) => purgedSampleIdsRef.current.delete(id));
              logFirestoreError(error, OperationType.DELETE, path);
            });
        }
      },
      (error) => {
        setIsLoadingRecords(false);
        logFirestoreError(error, OperationType.LIST, path);
        const friendly = getFriendlyFirestoreErrorMessage(error);
        setCloudError(friendly);
        showNotice('error', `โหลดข้อมูลจาก Cloud ไม่สำเร็จ: ${friendly}`);

        // Auto-recover transient stream drops with exponential backoff (up to 5 attempts)
        const code = getFirestoreErrorCode(error);
        if (code !== 'permission-denied' && cloudRetryAttemptsRef.current < 5) {
          cloudRetryAttemptsRef.current += 1;
          const delayMs = Math.min(2000 * cloudRetryAttemptsRef.current, 10000);
          retryTimer = setTimeout(() => {
            setCloudRetryNonce((n) => n + 1);
          }, delayMs);
        }
      },
    );

    return () => {
      if (retryTimer) clearTimeout(retryTimer);
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user, isEmailVerified, cloudRetryNonce]);

  // Fetch customizable medication catalog once on sign-in (saves a persistent real-time listener)
  useEffect(() => {
    if (!authReady || !user || !isEmailVerified) {
      setHasCloudCatalog(false);
      return;
    }

    let cancelled = false;
    const catalogPath = `medicationCatalogs/${user.uid}`;
    const catalogRef = doc(db, 'medicationCatalogs', user.uid);
    getDoc(catalogRef)
      .then((docSnap) => {
        if (cancelled) return;
        if (docSnap.exists()) {
          setHasCloudCatalog(true);
          const data = docSnap.data();
          const sanitized = sanitizeMedicationGroups(data?.groups);
          const withOther = sanitized.some((g) => g.id === 'other')
            ? sanitized
            : (() => {
                try {
                  if (!localStorage.getItem('bph_med_other_cloud_v1')) {
                    localStorage.setItem('bph_med_other_cloud_v1', '1');
                    return [...sanitized, { id: 'other', label: '11. ยาอื่นๆ', items: [] }];
                  }
                } catch {
                  // ignore storage error
                }
                return sanitized;
              })();
          const upgraded = applyMedicationCatalogUpdatesOnce(
            withOther,
            `bph_med_thyroid_ht_cloud_v1_${user.uid}`,
          );
          setMedicationGroups(upgraded.groups);
          try {
            localStorage.setItem('bph_med_groups_v1', JSON.stringify(upgraded.groups));
          } catch {
            // ignore storage error
          }
          if (upgraded.changed) {
            updateDoc(catalogRef, {
              groups: upgraded.groups,
              updatedAt: serverTimestamp(),
            }).catch(() => {
              // ignore silent catalog sync error
            });
          }
        } else {
          setHasCloudCatalog(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          logFirestoreError(error, OperationType.GET, catalogPath);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user, isEmailVerified]);

  const handleUpdateMedicationGroups = async (nextGroups: MedicationGroup[]) => {
    const clean = sanitizeMedicationGroups(nextGroups);
    setMedicationGroups(clean);
    try {
      localStorage.setItem('bph_med_groups_v1', JSON.stringify(clean));
    } catch {
      // ignore storage error
    }

    if (!user || !isEmailVerified) {
      showNotice('success', 'อัปเดตรายการยากลุ่มโรคเรียบร้อย');
      return;
    }
    const catalogPath = `medicationCatalogs/${user.uid}`;
    const catalogRef = doc(db, 'medicationCatalogs', user.uid);
    try {
      if (hasCloudCatalog) {
        await updateDoc(catalogRef, {
          groups: clean,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(catalogRef, {
          id: user.uid,
          ownerId: user.uid,
          groups: clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setHasCloudCatalog(true);
      }
      showNotice('success', 'อัปเดตรายการยากลุ่มโรคเรียบร้อย');
    } catch (error) {
      logFirestoreError(
        error,
        hasCloudCatalog ? OperationType.UPDATE : OperationType.CREATE,
        catalogPath,
      );
      showNotice(
        'error',
        `บันทึกรายการยาในเครื่องแล้ว แต่ซิงค์ขึ้น Cloud ไม่สำเร็จ (${getFriendlyFirestoreErrorMessage(error)})`,
      );
    }
  };

  // Fetch customizable ward catalog once on sign-in
  useEffect(() => {
    if (!authReady || !user || !isEmailVerified) {
      setHasCloudWardCatalog(false);
      return;
    }

    let cancelled = false;
    const wardCatalogPath = `wardCatalogs/${user.uid}`;
    const wardCatalogRef = doc(db, 'wardCatalogs', user.uid);
    getDoc(wardCatalogRef)
      .then((docSnap) => {
        if (cancelled) return;
        if (docSnap.exists()) {
          setHasCloudWardCatalog(true);
          const data = docSnap.data();
          const sanitized = sanitizeWardList(data?.wards);
          setWardOptions(sanitized);
          try {
            localStorage.setItem('bph_ward_list_v1', JSON.stringify(sanitized));
          } catch {
            // ignore storage error
          }
        } else {
          setHasCloudWardCatalog(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          logFirestoreError(error, OperationType.GET, wardCatalogPath);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user, isEmailVerified]);

  const handleUpdateWardOptions = async (nextWards: string[]) => {
    const clean = sanitizeWardList(nextWards);
    setWardOptions(clean);
    try {
      localStorage.setItem('bph_ward_list_v1', JSON.stringify(clean));
    } catch {
      // ignore storage error
    }

    if (!user || !isEmailVerified) {
      showNotice('success', 'อัปเดตรายการหอผู้ป่วยเรียบร้อย');
      return;
    }

    const wardCatalogPath = `wardCatalogs/${user.uid}`;
    const wardCatalogRef = doc(db, 'wardCatalogs', user.uid);
    try {
      if (hasCloudWardCatalog) {
        await updateDoc(wardCatalogRef, {
          wards: clean,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(wardCatalogRef, {
          id: user.uid,
          ownerId: user.uid,
          wards: clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setHasCloudWardCatalog(true);
      }
      showNotice('success', 'อัปเดตรายการหอผู้ป่วยเรียบร้อย');
    } catch (error) {
      logFirestoreError(
        error,
        hasCloudWardCatalog ? OperationType.UPDATE : OperationType.CREATE,
        wardCatalogPath,
      );
      showNotice(
        'error',
        `บันทึกรายการหอผู้ป่วยในเครื่องแล้ว แต่ซิงค์ขึ้น Cloud ไม่สำเร็จ (${getFriendlyFirestoreErrorMessage(error)})`,
      );
    }
  };

  // Fetch customizable surgeon catalog once on sign-in
  useEffect(() => {
    if (!authReady || !user || !isEmailVerified) {
      setHasCloudSurgeonCatalog(false);
      return;
    }

    let cancelled = false;
    const surgeonCatalogPath = `surgeonCatalogs/${user.uid}`;
    const surgeonCatalogRef = doc(db, 'surgeonCatalogs', user.uid);
    getDoc(surgeonCatalogRef)
      .then((docSnap) => {
        if (cancelled) return;
        if (docSnap.exists()) {
          setHasCloudSurgeonCatalog(true);
          const data = docSnap.data();
          const sanitized = sanitizeSurgeonList(data?.surgeons);
          setSurgeonOptions(sanitized);
          try {
            localStorage.setItem('bph_surgeon_list_v1', JSON.stringify(sanitized));
          } catch {
            // ignore storage error
          }
        } else {
          setHasCloudSurgeonCatalog(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          logFirestoreError(error, OperationType.GET, surgeonCatalogPath);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user, isEmailVerified]);

  const handleUpdateSurgeonOptions = async (nextSurgeons: string[]) => {
    const clean = sanitizeSurgeonList(nextSurgeons);
    setSurgeonOptions(clean);
    try {
      localStorage.setItem('bph_surgeon_list_v1', JSON.stringify(clean));
    } catch {
      // ignore storage error
    }

    if (!user || !isEmailVerified) {
      showNotice('success', 'อัปเดตรายชื่อแพทย์ผ่าตัดเรียบร้อย');
      return;
    }

    const surgeonCatalogPath = `surgeonCatalogs/${user.uid}`;
    const surgeonCatalogRef = doc(db, 'surgeonCatalogs', user.uid);
    try {
      if (hasCloudSurgeonCatalog) {
        await updateDoc(surgeonCatalogRef, {
          surgeons: clean,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(surgeonCatalogRef, {
          id: user.uid,
          ownerId: user.uid,
          surgeons: clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setHasCloudSurgeonCatalog(true);
      }
      showNotice('success', 'อัปเดตรายชื่อแพทย์ผ่าตัดเรียบร้อย');
    } catch (error) {
      logFirestoreError(
        error,
        hasCloudSurgeonCatalog ? OperationType.UPDATE : OperationType.CREATE,
        surgeonCatalogPath,
      );
      showNotice(
        'error',
        `บันทึกรายชื่อแพทย์ในเครื่องแล้ว แต่ซิงค์ขึ้น Cloud ไม่สำเร็จ (${getFriendlyFirestoreErrorMessage(error)})`,
      );
    }
  };

  // Fetch customizable oxygen presets catalog once on sign-in
  useEffect(() => {
    if (!authReady || !user || !isEmailVerified) {
      setHasCloudOxygenCatalog(false);
      return;
    }

    let cancelled = false;
    const oxygenCatalogPath = `oxygenCatalogs/${user.uid}`;
    const oxygenCatalogRef = doc(db, 'oxygenCatalogs', user.uid);
    getDoc(oxygenCatalogRef)
      .then((docSnap) => {
        if (cancelled) return;
        if (docSnap.exists()) {
          setHasCloudOxygenCatalog(true);
          const data = docSnap.data();
          const sanitized = sanitizeOxygenPresets(data?.presets);
          setOxygenPresets(sanitized);
          try {
            localStorage.setItem('bph_oxygen_presets_v1', JSON.stringify(sanitized));
          } catch {
            // ignore storage error
          }
        } else {
          setHasCloudOxygenCatalog(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          logFirestoreError(error, OperationType.GET, oxygenCatalogPath);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user, isEmailVerified]);

  const handleUpdateOxygenPresets = async (nextPresets: string[]) => {
    const clean = sanitizeOxygenPresets(nextPresets);
    setOxygenPresets(clean);
    try {
      localStorage.setItem('bph_oxygen_presets_v1', JSON.stringify(clean));
    } catch {
      // ignore storage error
    }

    if (!user || !isEmailVerified) {
      showNotice('success', 'อัปเดตตัวเลือกการให้ออกซิเจนเรียบร้อย');
      return;
    }

    const oxygenCatalogPath = `oxygenCatalogs/${user.uid}`;
    const oxygenCatalogRef = doc(db, 'oxygenCatalogs', user.uid);
    try {
      if (hasCloudOxygenCatalog) {
        await updateDoc(oxygenCatalogRef, {
          presets: clean,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(oxygenCatalogRef, {
          id: user.uid,
          ownerId: user.uid,
          presets: clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setHasCloudOxygenCatalog(true);
      }
      showNotice('success', 'อัปเดตตัวเลือกการให้ออกซิเจนเรียบร้อย');
    } catch (error) {
      logFirestoreError(
        error,
        hasCloudOxygenCatalog ? OperationType.UPDATE : OperationType.CREATE,
        oxygenCatalogPath,
      );
      showNotice(
        'error',
        `บันทึกตัวเลือกออกซิเจนในเครื่องแล้ว แต่ซิงค์ขึ้น Cloud ไม่สำเร็จ (${getFriendlyFirestoreErrorMessage(error)})`,
      );
    }
  };

  // Fetch customizable summarizer catalog once on sign-in
  useEffect(() => {
    if (!authReady || !user || !isEmailVerified) {
      setHasCloudSummarizerCatalog(false);
      return;
    }

    let cancelled = false;
    const summarizerCatalogPath = `summarizerCatalogs/${user.uid}`;
    const summarizerCatalogRef = doc(db, 'summarizerCatalogs', user.uid);
    getDoc(summarizerCatalogRef)
      .then((docSnap) => {
        if (cancelled) return;
        if (docSnap.exists()) {
          setHasCloudSummarizerCatalog(true);
          const data = docSnap.data();
          const sanitized = sanitizeSummarizerList(data?.summarizers);
          setSummarizerOptions(sanitized);
          try {
            localStorage.setItem('bph_summarizer_list_v1', JSON.stringify(sanitized));
          } catch {
            // ignore storage error
          }
        } else {
          setHasCloudSummarizerCatalog(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          logFirestoreError(error, OperationType.GET, summarizerCatalogPath);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user, isEmailVerified]);

  const handleUpdateSummarizerOptions = async (nextSummarizers: string[]) => {
    const clean = sanitizeSummarizerList(nextSummarizers);
    setSummarizerOptions(clean);
    try {
      localStorage.setItem('bph_summarizer_list_v1', JSON.stringify(clean));
    } catch {
      // ignore storage error
    }

    if (!user || !isEmailVerified) {
      showNotice('success', 'อัปเดตรายชื่อผู้สรุป (Summarized by) เรียบร้อย');
      return;
    }

    const summarizerCatalogPath = `summarizerCatalogs/${user.uid}`;
    const summarizerCatalogRef = doc(db, 'summarizerCatalogs', user.uid);
    try {
      if (hasCloudSummarizerCatalog) {
        await updateDoc(summarizerCatalogRef, {
          summarizers: clean,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(summarizerCatalogRef, {
          id: user.uid,
          ownerId: user.uid,
          summarizers: clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setHasCloudSummarizerCatalog(true);
      }
      showNotice('success', 'อัปเดตรายชื่อผู้สรุป (Summarized by) เรียบร้อย');
    } catch (error) {
      logFirestoreError(
        error,
        hasCloudSummarizerCatalog ? OperationType.UPDATE : OperationType.CREATE,
        summarizerCatalogPath,
      );
      showNotice(
        'error',
        `บันทึกรายชื่อผู้สรุปในเครื่องแล้ว แต่ซิงค์ขึ้น Cloud ไม่สำเร็จ (${getFriendlyFirestoreErrorMessage(error)})`,
      );
    }
  };

  // Fetch customizable visitor catalog once on sign-in
  useEffect(() => {
    if (!authReady || !user || !isEmailVerified) {
      setHasCloudVisitorCatalog(false);
      return;
    }

    let cancelled = false;
    const visitorCatalogPath = `visitorCatalogs/${user.uid}`;
    const visitorCatalogRef = doc(db, 'visitorCatalogs', user.uid);
    getDoc(visitorCatalogRef)
      .then((docSnap) => {
        if (cancelled) return;
        if (docSnap.exists()) {
          setHasCloudVisitorCatalog(true);
          const data = docSnap.data();
          const sanitized = sanitizeSummarizerList(data?.visitors);
          setVisitorOptions(sanitized);
          try {
            localStorage.setItem('bph_visitor_list_v1', JSON.stringify(sanitized));
          } catch {
            // ignore storage error
          }
        } else {
          setHasCloudVisitorCatalog(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          logFirestoreError(error, OperationType.GET, visitorCatalogPath);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user, isEmailVerified]);

  const handleUpdateVisitorOptions = async (nextVisitors: string[]) => {
    const clean = sanitizeSummarizerList(nextVisitors);
    setVisitorOptions(clean);
    try {
      localStorage.setItem('bph_visitor_list_v1', JSON.stringify(clean));
    } catch {
      // ignore storage error
    }

    if (!user || !isEmailVerified) {
      showNotice('success', 'อัปเดตรายชื่อผู้เยี่ยม (visit by) เรียบร้อย');
      return;
    }

    const visitorCatalogPath = `visitorCatalogs/${user.uid}`;
    const visitorCatalogRef = doc(db, 'visitorCatalogs', user.uid);
    try {
      if (hasCloudVisitorCatalog) {
        await updateDoc(visitorCatalogRef, {
          visitors: clean,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(visitorCatalogRef, {
          id: user.uid,
          ownerId: user.uid,
          visitors: clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setHasCloudVisitorCatalog(true);
      }
      showNotice('success', 'อัปเดตรายชื่อผู้เยี่ยม (visit by) เรียบร้อย');
    } catch (error) {
      logFirestoreError(
        error,
        hasCloudVisitorCatalog ? OperationType.UPDATE : OperationType.CREATE,
        visitorCatalogPath,
      );
      showNotice(
        'error',
        `บันทึกรายชื่อผู้เยี่ยมในเครื่องแล้ว แต่ซิงค์ขึ้น Cloud ไม่สำเร็จ (${getFriendlyFirestoreErrorMessage(error)})`,
      );
    }
  };

  // Fetch customizable specialty catalog once on sign-in
  useEffect(() => {
    if (!authReady || !user || !isEmailVerified) {
      setHasCloudSpecialtyCatalog(false);
      return;
    }

    let cancelled = false;
    const specialtyCatalogPath = `specialtyCatalogs/${user.uid}`;
    const specialtyCatalogRef = doc(db, 'specialtyCatalogs', user.uid);
    getDoc(specialtyCatalogRef)
      .then((docSnap) => {
        if (cancelled) return;
        if (docSnap.exists()) {
          setHasCloudSpecialtyCatalog(true);
          const data = docSnap.data();
          const sanitized = sanitizeSpecialtyList(data?.specialties);
          setSpecialtyOptions(sanitized);
          try {
            localStorage.setItem('bph_specialty_list_v1', JSON.stringify(sanitized));
          } catch {
            // ignore storage error
          }
        } else {
          setHasCloudSpecialtyCatalog(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          logFirestoreError(error, OperationType.GET, specialtyCatalogPath);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user, isEmailVerified]);

  const handleUpdateSpecialtyOptions = async (nextSpecialties: string[]) => {
    const clean = sanitizeSpecialtyList(nextSpecialties);
    setSpecialtyOptions(clean);
    try {
      localStorage.setItem('bph_specialty_list_v1', JSON.stringify(clean));
    } catch {
      // ignore storage error
    }

    if (!user || !isEmailVerified) {
      showNotice('success', 'อัปเดตรายการสาขาเรียบร้อย');
      return;
    }

    const specialtyCatalogPath = `specialtyCatalogs/${user.uid}`;
    const specialtyCatalogRef = doc(db, 'specialtyCatalogs', user.uid);
    try {
      if (hasCloudSpecialtyCatalog) {
        await updateDoc(specialtyCatalogRef, {
          specialties: clean,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(specialtyCatalogRef, {
          id: user.uid,
          ownerId: user.uid,
          specialties: clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setHasCloudSpecialtyCatalog(true);
      }
      showNotice('success', 'อัปเดตรายการสาขาเรียบร้อย');
    } catch (error) {
      logFirestoreError(
        error,
        hasCloudSpecialtyCatalog ? OperationType.UPDATE : OperationType.CREATE,
        specialtyCatalogPath,
      );
      showNotice(
        'error',
        `บันทึกรายการสาขาในเครื่องแล้ว แต่ซิงค์ขึ้น Cloud ไม่สำเร็จ (${getFriendlyFirestoreErrorMessage(error)})`,
      );
    }
  };

  const resolvePreservedOwnerId = (
    rec: PreAnestheticEvaluation,
    activeUid: string,
  ): string => {
    const cloudMatch = cloudRecordsRef.current.find((r) => r.id === rec.id);
    if (cloudMatch?.ownerId && cloudMatch.ownerId !== 'local') {
      return cloudMatch.ownerId;
    }
    const existingOwner = (rec.ownerId || '').trim();
    if (existingOwner && existingOwner !== 'local') {
      return existingOwner;
    }
    return activeUid;
  };

  // Always keep all saved Pre-op evaluations permanently visible in ทะเบียน (shared Cloud + local mirror)
  // Prefer localRecords when an existing Cloud record has unsynced or in-flight local edits (e.g. Post-op saved offline)
  const records = useMemo(() => {
    if (!isVerifiedCloudUser) return localRecords;
    const localById = new Map(localRecords.map((r) => [r.id, r]));
    const unsyncedIds = unsyncedLocalIdsRef.current;
    const cloudIdSet = new Set(cloudRecords.map((r) => r.id));
    const mergedCloud = cloudRecords.map((cloudRec) => {
      if (unsyncedIds.has(cloudRec.id) || inFlightWritesRef.current.has(cloudRec.id)) {
        const localRec = localById.get(cloudRec.id);
        if (localRec) return localRec;
      }
      return cloudRec;
    });
    const localOnly = localRecords.filter((r) => !cloudIdSet.has(r.id));
    if (localOnly.length === 0) return mergedCloud;
    return [...mergedCloud, ...localOnly].sort((a, b) =>
      compareByDateAndSurgeon(a, b, 'desc'),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVerifiedCloudUser, cloudRecords, localRecords, unsyncedLocalIdsVersion]);

  // Real-time projection: reflects unsaved Pre-op / Post-op edits immediately without shadowing live Cloud updates
  const liveRecords = useMemo(() => {
    const hasLiveIdentity = Boolean(
      currentForm.patientName.trim() || currentForm.hn.trim(),
    );
    if (!hasLiveIdentity || deletedIdsRef.current.has(currentForm.id)) {
      return records;
    }
    const existsIdx = records.findIndex((r) => r.id === currentForm.id);
    // If this record already exists in live Cloud/records and has NO unsaved local edits,
    // display the live record directly so colleagues' updates are never shadowed
    if (
      existsIdx !== -1 &&
      dirtyFormIdRef.current !== currentForm.id &&
      !unsyncedLocalIdsRef.current.has(currentForm.id)
    ) {
      return records;
    }
    const liveEntry: PreAnestheticEvaluation = {
      ...currentForm,
      patientName:
        currentForm.patientName.trim() || `ผู้ป่วย HN ${currentForm.hn.trim()}`,
    };
    const merged =
      existsIdx !== -1
        ? records.map((r) => (r.id === currentForm.id ? { ...r, ...liveEntry } : r))
        : [liveEntry, ...records];
    return [...merged].sort((a, b) => compareByDateAndSurgeon(a, b, 'desc'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records, currentForm, unsyncedLocalIdsVersion]);

  const unsyncedLocalRecords = useMemo(() => {
    if (!isVerifiedCloudUser || isLoadingRecords) return [];
    const cloudById = new Map(cloudRecords.map((r) => [r.id, r]));
    const unsyncedIds = unsyncedLocalIdsRef.current;
    return localRecords.filter((r) => {
      if (r.status === 'locked') return false;
      if (!r.patientName.trim() && !r.hn.trim()) return false;
      const cloudMatch = cloudById.get(r.id);
      if (!cloudMatch) return true;
      if (!unsyncedIds.has(r.id)) return false;
      return buildRecordFingerprint(r) !== buildRecordFingerprint(cloudMatch);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVerifiedCloudUser, isLoadingRecords, cloudRecords, localRecords, unsyncedLocalIdsVersion]);
  const savedIdSet = useMemo(() => new Set(records.map((r) => r.id)), [records]);

  const firebaseCapacityStatus = useMemo(
    () =>
      evaluateFirebaseCapacityStatus({
        cloudRecords,
        cloudDocBytesById,
        queryLimit: CLOUD_EVALUATIONS_QUERY_LIMIT,
      }),
    [cloudRecords, cloudDocBytesById],
  );

  useEffect(() => {
    if (!isVerifiedCloudUser) {
      lastCapacityToastLevelRef.current = 'ok';
      return;
    }
    if (firebaseCapacityStatus.level === 'ok') {
      lastCapacityToastLevelRef.current = 'ok';
      setCapacityAlertDismissedLevel(null);
      return;
    }
    if (
      firebaseCapacityStatus.level === 'critical' &&
      lastCapacityToastLevelRef.current !== 'critical'
    ) {
      lastCapacityToastLevelRef.current = 'critical';
      showNotice(
        'error',
        `แจ้งเตือน: ฐานข้อมูล Firebase ใกล้เต็ม (${firebaseCapacityStatus.cloudCount.toLocaleString('th-TH')} / ${firebaseCapacityStatus.queryLimit.toLocaleString('th-TH')} รายการ) แนะนำให้สำรองข้อมูลและลบเคสเก่า`,
      );
    } else if (firebaseCapacityStatus.level === 'warning') {
      lastCapacityToastLevelRef.current = 'warning';
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVerifiedCloudUser, firebaseCapacityStatus.level, firebaseCapacityStatus.cloudCount]);

  const handleFormChange = (next: PreAnestheticEvaluation) => {
    const now = Date.now();
    lastUserEditAtRef.current = now;
    if (dirtyFormIdRef.current !== next.id || firstDirtyAtRef.current === 0) {
      firstDirtyAtRef.current = now;
    }
    dirtyFormIdRef.current = next.id;
    currentFormRef.current = next;
    persistActiveDraftDirtyId(next.id);
    if (next.patientName.trim() || next.hn.trim()) {
      markIdUnsynced(next.id);
    }
    setCurrentForm(next);
  };

  const buildCloudUpdatePayload = (sanitized: PreAnestheticEvaluation) => {
    const compacted = compactEvaluationForFirestore(sanitized, sanitized.ownerId);
    return {
      status: compacted.status,
      patientName: compacted.patientName,
      hn: compacted.hn,
      an: compacted.an,
      age: compacted.age,
      gender: compacted.gender ?? '',
      ward: compacted.ward,
      bed: compacted.bed ?? '',
      specialty: compacted.specialty,
      dateOfVisit: compacted.dateOfVisit,
      dateOfOperation: compacted.dateOfOperation,
      operationTime: compacted.operationTime,
      scheduleType: compacted.scheduleType,
      orRoom: compacted.orRoom,
      caseOrder: compacted.caseOrder,
      surgeon: compacted.surgeon,
      diagnosis: compacted.diagnosis,
      operation: compacted.operation,
      asaClass: compacted.asaClass,
      asaEmergency: compacted.asaEmergency,
      expectedDifficultAirway: compacted.expectedDifficultAirway,
      hasComplication: compacted.hasComplication,
      anesthesiaType: compacted.anesthesiaType,
      formData: compacted.formData,
      updatedAt: serverTimestamp(),
    };
  };

  const upsertEvaluationToCloud = (
    sanitized: PreAnestheticEvaluation,
    activeUid: string,
  ): Promise<void> => {
    const docId = sanitized.id;
    const prevInFlight = inFlightWritesRef.current.get(docId) ?? Promise.resolve();

    const run = prevInFlight
      .catch(() => {
        // Previous write error shouldn't block subsequent writes for this doc
      })
      .then(async () => {
        if (!sanitized.patientName.trim()) {
          throw new Error('patientName is required for Firestore evaluation write');
        }
        const docRef = doc(db, 'evaluations', docId);
        const isKnownExisting =
          knownCloudIdsRef.current.has(docId) ||
          cloudRecords.some((r) => r.id === docId);
        const updatePayload = buildCloudUpdatePayload(sanitized);
        const compactedForCreate = compactEvaluationForFirestore(sanitized, activeUid);
        const createPayload = {
          ...compactedForCreate,
          ownerId: activeUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        if (isKnownExisting) {
          try {
            await updateDoc(docRef, updatePayload);
          } catch (error) {
            const code = getFirestoreErrorCode(error);
            // If the document does not exist on the server (e.g. deleted remotely or stale local ID),
            // Firestore rules evaluating existing() can return permission-denied or not-found — try create once.
            if (code === 'not-found' || code === 'permission-denied') {
              await setDoc(docRef, createPayload);
            } else {
              throw error;
            }
          }
        } else {
          try {
            await setDoc(docRef, createPayload);
          } catch (error) {
            // If the document already exists on Cloud (e.g. created by a colleague or before onSnapshot refreshed),
            // setDoc triggers update rules and fails createdAt/ownerId immutability — retry with updateDoc.
            if (getFirestoreErrorCode(error) === 'permission-denied') {
              await updateDoc(docRef, updatePayload);
            } else {
              throw error;
            }
          }
        }

        knownCloudIdsRef.current.add(docId);
        persistSyncedCloudIds(knownCloudIdsRef.current);
      });

    inFlightWritesRef.current.set(docId, run);
    const cleanup = () => {
      if (inFlightWritesRef.current.get(docId) === run) {
        inFlightWritesRef.current.delete(docId);
      }
    };
    void run.then(cleanup, cleanup);
    return run;
  };

  const commitAutoSaveToCloud = (
    targetSnapshot: PreAnestheticEvaluation,
    fp: string,
    activeUser: User,
  ) => {
    if (
      deletedIdsRef.current.has(targetSnapshot.id) ||
      !targetSnapshot.patientName.trim() ||
      targetSnapshot.status === 'locked' ||
      !isCloudAuthorizedUser(activeUser)
    ) {
      return;
    }
    if (lastCloudFpRef.current.get(targetSnapshot.id) === fp) {
      return;
    }
    if (pendingCloudSaveRef.current?.record.id === targetSnapshot.id) {
      pendingCloudSaveRef.current = null;
    }
    firstDirtyAtRef.current = 0;

    const preservedOwner = resolvePreservedOwnerId(targetSnapshot, activeUser.uid);
    const sanitizedCloud = sanitizeEvaluationForFirestore(targetSnapshot, preservedOwner);
    markIdUnsynced(sanitizedCloud.id);
    if (lastLocalFpRef.current.get(sanitizedCloud.id) !== fp) {
      upsertLocalRecordImmediate(sanitizedCloud, fp);
    }

    upsertEvaluationToCloud(sanitizedCloud, activeUser.uid)
      .then(() => {
        lastCloudFpRef.current.set(sanitizedCloud.id, fp);
        lastLocalFpRef.current.set(sanitizedCloud.id, fp);
        const currentMatchesSaved =
          currentFormRef.current.id !== sanitizedCloud.id ||
          buildRecordFingerprint(currentFormRef.current) === fp;
        if (dirtyFormIdRef.current === sanitizedCloud.id && currentMatchesSaved) {
          dirtyFormIdRef.current = null;
          persistActiveDraftDirtyId(null);
        }
        const storedLocal = localRecordsRef.current.find((r) => r.id === sanitizedCloud.id);
        const localMatchesSaved = !storedLocal || buildRecordFingerprint(storedLocal) === fp;
        if (currentMatchesSaved && localMatchesSaved) {
          clearIdUnsynced(sanitizedCloud.id);
        }
        setCloudRecords((prev) => {
          const exists = prev.some((r) => r.id === sanitizedCloud.id);
          const next = exists
            ? prev.map((r) => (r.id === sanitizedCloud.id ? sanitizedCloud : r))
            : [...prev, sanitizedCloud];
          return next.sort((a, b) => compareByDateAndSurgeon(a, b, 'desc'));
        });
        if (localMatchesSaved) {
          upsertLocalRecordImmediate(sanitizedCloud, fp);
        }
        setCloudError(null);
      })
      .catch((error) => {
        markIdUnsynced(sanitizedCloud.id);
        logFirestoreError(error, OperationType.WRITE, `evaluations/${sanitizedCloud.id}`);
        const friendly = getFriendlyFirestoreErrorMessage(error);
        setCloudError(friendly);
      });
  };

  const flushPendingCloudSave = () => {
    const activeForm = currentFormRef.current;
    if (
      dirtyFormIdRef.current === activeForm.id &&
      activeForm.patientName.trim() &&
      !deletedIdsRef.current.has(activeForm.id)
    ) {
      const fp = buildRecordFingerprint(activeForm);
      if (lastLocalFpRef.current.get(activeForm.id) !== fp) {
        const localOwner = userRef.current?.uid || 'local';
        const sanitizedLocal = sanitizeEvaluationForFirestore(activeForm, localOwner);
        upsertLocalRecordImmediate(sanitizedLocal, fp);
        if (lastCloudFpRef.current.get(activeForm.id) !== fp) {
          markIdUnsynced(activeForm.id);
        }
      }
      const activeUser = userRef.current;
      if (
        activeUser &&
        isCloudAuthorizedUser(activeUser) &&
        activeForm.status !== 'locked' &&
        lastCloudFpRef.current.get(activeForm.id) !== fp
      ) {
        pendingCloudSaveRef.current = null;
        commitAutoSaveToCloud(activeForm, fp, activeUser);
        return;
      }
    }
    const activeUser = userRef.current;
    const pending = pendingCloudSaveRef.current;
    if (!activeUser || !pending) return;
    pendingCloudSaveRef.current = null;
    commitAutoSaveToCloud(pending.record, pending.fp, activeUser);
  };

  const handlePullFromCloud = async (
    targetUser?: User | null,
    options?: { silent?: boolean },
  ) => {
    const activeUser = targetUser ?? userRef.current;
    if (!activeUser || !isCloudAuthorizedUser(activeUser)) {
      if (!options?.silent) {
        showNotice('error', 'กรุณาเข้าสู่ระบบและยืนยันอีเมลก่อนดึงข้อมูลจาก Cloud');
      }
      return;
    }
    if (!options?.silent) {
      setIsPullingCloud(true);
    }
    const path = 'evaluations';
    const q = query(
      collection(db, path),
      where('status', 'in', [...SHARED_EVALUATION_STATUSES]),
      limit(CLOUD_EVALUATIONS_QUERY_LIMIT),
    );
    try {
      let snapshot;
      let fromServer = true;
      try {
        snapshot = await getDocsFromServer(q);
      } catch {
        snapshot = await getDocs(q);
        fromServer = !snapshot.metadata.fromCache;
      }
      const items: PreAnestheticEvaluation[] = [];
      const rawBytesMap: Record<string, number> = {};
      snapshot.forEach((docSnap) => {
        try {
          const raw = docSnap.data() as PreAnestheticEvaluation;
          const docId = docSnap.id || raw?.id;
          if (isSampleEvaluationRecord({ id: docId, hn: raw?.hn ?? '', patientName: raw?.patientName ?? '' })) {
            return;
          }
          if (docId) {
            rawBytesMap[docId] = estimateEvaluationPayloadBytes(raw);
          }
          const hydrated = hydrateEvaluationRecord(raw, docId, activeUser.uid);
          if (hydrated && !deletedIdsRef.current.has(hydrated.id)) {
            items.push(hydrated);
          }
        } catch {
          // Skip malformed document without failing entire pull
        }
      });
      setCloudDocBytesById(rawBytesMap);
      applyCloudSnapshot(items, { fromServer, hasPendingWrites: false });
      if (!options?.silent) {
        showNotice(
          'success',
          items.length > 0
            ? `อัปเดตข้อมูลใบ Pre-op ล่าสุดจาก Cloud เรียบร้อย (${items.length} รายการ)`
            : 'เชื่อมต่อ Cloud สำเร็จ (ยังไม่พบใบ Pre-op ที่บันทึกไว้บน Cloud)',
        );
      }
    } catch (error) {
      logFirestoreError(error, OperationType.LIST, path);
      const friendly = getFriendlyFirestoreErrorMessage(error);
      setCloudError(friendly);
      if (!options?.silent) {
        showNotice('error', `ดึงข้อมูลจาก Cloud ไม่สำเร็จ: ${friendly}`);
      }
    } finally {
      if (!options?.silent) {
        setIsPullingCloud(false);
      }
    }
  };

  // Flush any pending auto-save immediately when switching tabs and ensure fresh Cloud fetch if empty
  useEffect(() => {
    flushPendingCloudSave();
    if (activeTab === 'registry' && authReady && isVerifiedCloudUser && !isLoadingRecords && !isPullingCloud && cloudRecords.length === 0) {
      void handlePullFromCloud(user, { silent: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, authReady, user, isEmailVerified]);

  // Flush pending writes on tab hide/network return; avoid duplicate full-collection reads when live onSnapshot is healthy
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        lastHiddenAtRef.current = Date.now();
        flushLocalStorageCaches();
        if (authReady && user && isEmailVerified) {
          flushPendingCloudSave();
        }
        return;
      }
      if (document.visibilityState === 'visible' && authReady && user && isEmailVerified) {
        const awayMs = lastHiddenAtRef.current ? Date.now() - lastHiddenAtRef.current : 0;
        const sinceLastPull = Date.now() - lastForegroundPullAtRef.current;
        if (awayMs >= 60000) {
          void (auth.currentUser ?? user).getIdToken().catch(() => {
            // Ignore silent token refresh error when offline
          });
        }
        const needsRecoveryPull = Boolean(cloudError) || cloudRecordsRef.current.length === 0;
        if (needsRecoveryPull && awayMs >= 15000 && sinceLastPull >= 15000) {
          lastForegroundPullAtRef.current = Date.now();
          void handlePullFromCloud(user, { silent: true });
        }
      }
    };

    const handleOnline = () => {
      if (!authReady || !user || !isEmailVerified) return;
      flushPendingCloudSave();
      autoSyncedUidRef.current = null;
      lastForegroundPullAtRef.current = Date.now();
      setCloudRetryNonce((n) => n + 1);
    };

    const handlePageHide = () => {
      flushLocalStorageCaches();
      if (authReady && user && isEmailVerified) {
        flushPendingCloudSave();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pagehide', handlePageHide);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user, isEmailVerified, cloudError]);

  const handleImportJsonFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawList = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { records?: unknown }).records)
        ? ((parsed as { records: unknown[] }).records)
        : [parsed];
      let importedCount = 0;
      let updatedCount = 0;

      const existingById = new Map(records.map((r) => [r.id, r]));
      const existingBySignature = new Map<string, PreAnestheticEvaluation>();
      records.forEach((r) => {
        const hnKey = (r.hn || '').replace(/[\s-]/g, '').toLowerCase();
        const opKey = (r.dateOfOperation || '').trim();
        const nameKey = (r.patientName || '').trim().toLowerCase();
        if (hnKey && opKey) {
          existingBySignature.set(`hn:${hnKey}|op:${opKey}`, r);
        } else if (nameKey && opKey) {
          existingBySignature.set(`name:${nameKey}|op:${opKey}`, r);
        }
      });

      for (const item of rawList) {
        const rawObj = item && typeof item === 'object' ? (item as Partial<PreAnestheticEvaluation>) : null;
        const incomingId = typeof rawObj?.id === 'string' && rawObj.id.trim() ? rawObj.id.trim() : '';
        const incomingHn = typeof rawObj?.hn === 'string' ? rawObj.hn.replace(/[\s-]/g, '').toLowerCase() : '';
        const incomingOp = typeof rawObj?.dateOfOperation === 'string' ? rawObj.dateOfOperation.trim() : '';
        const incomingName = typeof rawObj?.patientName === 'string' ? rawObj.patientName.trim().toLowerCase() : '';

        const matchedExisting =
          (incomingId && existingById.get(incomingId)) ||
          (incomingHn && incomingOp ? existingBySignature.get(`hn:${incomingHn}|op:${incomingOp}`) : undefined) ||
          (incomingName && incomingOp ? existingBySignature.get(`name:${incomingName}|op:${incomingOp}`) : undefined);

        // Only reuse an imported document ID if it already matches one of this clinician's own records;
        // otherwise mint a fresh ID so importing another user's JSON never collides with their Cloud doc.
        const targetId = matchedExisting?.id || (!user && incomingId ? incomingId : generateEvaluationId());
        const hydrated = hydrateEvaluationRecord(
          item,
          targetId,
          user?.uid || 'local',
        );
        if (!hydrated) continue;
        hydrated.id = targetId;
        if (!hydrated.patientName.trim()) {
          hydrated.patientName = hydrated.hn ? `ผู้ป่วย HN ${hydrated.hn}` : 'ผู้ป่วย (นำเข้า)';
        }
        const saved = await saveEvaluationRecord(hydrated, { silentSuccess: true });
        if (saved) {
          if (matchedExisting) updatedCount += 1;
          else importedCount += 1;
        }
      }

      const totalProcessed = importedCount + updatedCount;
      if (totalProcessed > 0) {
        showNotice(
          'success',
          `นำเข้าข้อมูลใบ Pre-op เรียบร้อย (เพิ่มใหม่ ${importedCount} ราย${
            updatedCount > 0 ? ` · อัปเดตข้อมูลเดิม ${updatedCount} ราย` : ''
          })`,
        );
      } else {
        showNotice('error', 'ไม่พบข้อมูลใบ Pre-op ที่ถูกต้องในไฟล์ JSON นี้');
      }
    } catch {
      showNotice('error', 'ไม่สามารถอ่านไฟล์ JSON ได้ กรุณาตรวจสอบรูปแบบไฟล์');
    }
  };

  const handleOpenAuthModal = () => {
    setIsAuthModalOpen(true);
  };

  const handleAuthSuccess = async (verifiedUser: User) => {
    try {
      await reload(verifiedUser);
    } catch {
      // Non-critical reload fallback
    }
    const latestUser = auth.currentUser ?? verifiedUser;
    try {
      await latestUser.getIdToken(true);
    } catch {
      // Non-critical token refresh fallback
    }
    setUser(latestUser);
    setIsEmailVerified(isCloudAuthorizedUser(latestUser));
    updateAllowOfflineBypass(false);
    setIsAuthModalOpen(false);
    setCloudError(null);
    setCloudRetryNonce((n) => n + 1);
    showNotice('success', 'เข้าสู่ระบบสำเร็จ กำลังซิงค์ข้อมูลใบ Pre-op จาก Cloud...');
  };

  const handleGoogleRedirectSignIn = async () => {
    try {
      markPendingGoogleRedirect(true);
      await signInWithRedirect(auth, googleProvider);
    } catch (error) {
      markPendingGoogleRedirect(false);
      const msg = getFriendlyAuthErrorMessage(error);
      showNotice('error', msg);
      throw error;
    }
  };

  const handleGoogleSignIn = async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred?.user) {
        await handleAuthSuccess(cred.user);
      }
    } catch (error) {
      const code = getFirestoreErrorCode(error);
      // Outside AI Studio iframe on Android/Desktop (not iOS Safari where ITP blocks cross-origin redirects),
      // fall back to full-page redirect if the browser blocks popups.
      if (
        !isRunningInIframe() &&
        !isIosOrIpadOs() &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment')
      ) {
        markPendingGoogleRedirect(true);
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      const msg = getFriendlyAuthErrorMessage(error);
      showNotice('error', msg);
      throw error;
    }
  };

  const handleRefreshCloudConnection = async () => {
    const activeUser = auth.currentUser ?? user;
    if (activeUser) {
      try {
        await reload(activeUser);
        await activeUser.getIdToken(true);
        const refreshed = auth.currentUser ?? activeUser;
        setUser(refreshed);
        setIsEmailVerified(isCloudAuthorizedUser(refreshed));
      } catch {
        // Proceed with reconnect retry even if reload fails offline
      }
    }
    setCloudError(null);
    setCloudRetryNonce((n) => n + 1);
    void handlePullFromCloud(auth.currentUser ?? user);
  };

  const handleSignOut = async () => {
    try {
      flushPendingCloudSave();
      flushLocalStorageCaches();
      await signOut(auth);
      setIsEmailVerified(false);
      updateAllowOfflineBypass(false);
      setIsAuthModalOpen(false);
      showNotice('success', 'ออกจากระบบแล้ว');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'เกิดข้อผิดพลาด';
      showNotice('error', msg);
    }
  };

  const handleSyncLocalToCloud = async () => {
    if (!user || !isEmailVerified || unsyncedLocalRecords.length === 0) return;
    setIsSyncingLocal(true);
    const syncedRecords: PreAnestheticEvaluation[] = [];
    const failedIds = new Set<string>();
    let lastError: unknown = null;

    try {
      for (const rec of unsyncedLocalRecords) {
        if (rec.status === 'locked') {
          continue;
        }
        const resolvedName =
          rec.patientName.trim() || (rec.hn.trim() ? `ผู้ป่วย HN ${rec.hn.trim()}` : '');
        if (!resolvedName) continue;
        const preservedOwner = resolvePreservedOwnerId(rec, user.uid);
        const sanitized = sanitizeEvaluationForFirestore(
          { ...rec, patientName: resolvedName },
          preservedOwner,
        );
        try {
          await upsertEvaluationToCloud(sanitized, user.uid);
          syncedRecords.push(sanitized);
        } catch (error) {
          lastError = error;
          logFirestoreError(error, OperationType.WRITE, `evaluations/${sanitized.id}`);
          failedIds.add(rec.id);
        }
      }

      if (syncedRecords.length > 0) {
        const syncedMap = new Map(syncedRecords.map((r) => [r.id, r]));
        syncedRecords.forEach((rec) => {
          const fp = buildRecordFingerprint(rec);
          lastCloudFpRef.current.set(rec.id, fp);
          lastLocalFpRef.current.set(rec.id, fp);
          if (
            currentFormRef.current.id !== rec.id ||
            buildRecordFingerprint(currentFormRef.current) === fp
          ) {
            clearIdUnsynced(rec.id);
          }
        });
        setCloudRecords((prev) => {
          const merged = prev.filter((r) => !syncedMap.has(r.id));
          return [...merged, ...syncedRecords].sort((a, b) =>
            compareByDateAndSurgeon(a, b, 'desc'),
          );
        });
        setLocalRecords((prev) => {
          const next = prev
            .map((r) => syncedMap.get(r.id) ?? r)
            .sort((a, b) => compareByDateAndSurgeon(a, b, 'desc'));
          localRecordsRef.current = next;
          return next;
        });
        setCloudError(null);
      }

      if (failedIds.size === 0) {
        showNotice(
          'success',
          `ซิงค์ข้อมูลจากทะเบียนขึ้น Cloud เรียบร้อย (${syncedRecords.length} ราย) ข้อมูลยังคงแสดงในทะเบียนตลอดเวลา`,
        );
      } else {
        const friendly = getFriendlyFirestoreErrorMessage(lastError);
        showNotice(
          'error',
          `ซิงค์ขึ้น Cloud สำเร็จ ${syncedRecords.length} ราย · คงค้างในเครื่อง ${failedIds.size} ราย (${friendly})`,
        );
      }
    } finally {
      setIsSyncingLocal(false);
    }
  };

  // Automatically upload local-only or locally updated records to Cloud once after sign-in finishes loading
  useEffect(() => {
    if (!authReady || !user || !isEmailVerified || isLoadingRecords || isSyncingLocal) return;
    if (unsyncedLocalRecords.length === 0) {
      autoSyncedUidRef.current = user.uid;
      return;
    }
    if (autoSyncedUidRef.current === user.uid) return;
    autoSyncedUidRef.current = user.uid;
    void handleSyncLocalToCloud();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user, isEmailVerified, isLoadingRecords, unsyncedLocalRecords.length]);

  // Real-time auto-save: persists Pre-op / Post-op edits automatically to Local (250ms) and Cloud Firestore (450ms debounce, 2s max-wait)
  useEffect(() => {
    if (dirtyFormIdRef.current !== currentForm.id) return;
    if (!currentForm.patientName.trim()) return;
    if (deletedIdsRef.current.has(currentForm.id)) return;

    const targetSnapshot = currentForm;
    const fp = buildRecordFingerprint(targetSnapshot);
    const needsLocal = lastLocalFpRef.current.get(targetSnapshot.id) !== fp;
    const needsCloud = isVerifiedCloudUser && lastCloudFpRef.current.get(targetSnapshot.id) !== fp;

    if (!needsLocal && !needsCloud) return;

    let localTimer: ReturnType<typeof setTimeout> | undefined;
    let cloudTimer: ReturnType<typeof setTimeout> | undefined;

    if (needsLocal) {
      localTimer = setTimeout(() => {
        if (deletedIdsRef.current.has(targetSnapshot.id)) return;
        const sanitizedLocal = sanitizeEvaluationForFirestore(
          targetSnapshot,
          resolvePreservedOwnerId(targetSnapshot, user?.uid || 'local'),
        );
        upsertLocalRecordImmediate(sanitizedLocal, fp);
        if (lastCloudFpRef.current.get(sanitizedLocal.id) !== fp) {
          markIdUnsynced(sanitizedLocal.id);
        }
      }, 250);
    }

    if (needsCloud && user && isEmailVerified && targetSnapshot.status !== 'locked') {
      pendingCloudSaveRef.current = { record: targetSnapshot, fp };
      const elapsedSinceFirstDirty = firstDirtyAtRef.current
        ? Date.now() - firstDirtyAtRef.current
        : 0;
      const delayMs = elapsedSinceFirstDirty >= 2000 ? 0 : 450;
      cloudTimer = setTimeout(() => {
        commitAutoSaveToCloud(targetSnapshot, fp, user);
      }, delayMs);
    }

    return () => {
      if (localTimer) clearTimeout(localTimer);
      if (cloudTimer) clearTimeout(cloudTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentForm, user, isEmailVerified]);

  const countCasesOnDate = (targetDate: string, targetRoom?: string): number =>
    liveRecords.filter(
      (r) =>
        (r.dateOfOperation || '').trim() === targetDate.trim() &&
        (!targetRoom || (r.orRoom || '').trim() === targetRoom.trim()),
    ).length;

  const handleCreateNew = () => {
    flushPendingCloudSave();
    const defaultDate = currentForm.dateOfOperation?.trim() || getTodayIsoDate();
    setNewFormDraft({
      hn: '',
      patientName: '',
      dateOfOperation: defaultDate,
      surgeon: '',
      scheduleType: 'elective',
      orRoom: '',
      caseOrder: '',
      operationTime: '',
    });
    setIsNewFormModalOpen(true);
  };

  const handleCreateNewEmergency = () => {
    flushPendingCloudSave();
    setNewFormDraft({
      hn: '',
      patientName: '',
      dateOfOperation: getTodayIsoDate(),
      surgeon: '',
      scheduleType: 'emergency',
      orRoom: '',
      caseOrder: '',
      operationTime: '',
    });
    setIsNewFormModalOpen(true);
  };

  const handleConfirmCreateNew = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const chosenDate = newFormDraft.dateOfOperation.trim();
    if (!chosenDate) {
      showNotice('error', 'กรุณาเลือกวันที่ทำผ่าตัด (Date of Operation)');
      return;
    }
    const trimmedHn = newFormDraft.hn.trim();
    const trimmedName = newFormDraft.patientName.trim();
    if (!trimmedHn && !trimmedName) {
      showNotice('error', 'กรุณาระบุ HN หรือ ชื่อ-นามสกุลผู้ป่วย เพื่อเก็บข้อมูลลงทะเบียน');
      return;
    }

    const resolvedName = trimmedName || `ผู้ป่วย HN ${trimmedHn}`;
    const created = createEmptyEvaluation(user?.uid || 'local', {
      hn: trimmedHn,
      patientName: resolvedName,
      gender: inferPatientGender(resolvedName),
      dateOfOperation: chosenDate,
      dateOfVisit: '',
      surgeon: newFormDraft.surgeon.trim(),
      scheduleType: newFormDraft.scheduleType,
      asaEmergency: newFormDraft.scheduleType === 'emergency',
      orRoom: newFormDraft.orRoom.trim(),
      caseOrder: newFormDraft.caseOrder.trim(),
      operationTime: newFormDraft.operationTime.trim(),
    });

    const result = await saveEvaluationRecord(created, { silentSuccess: true });
    if (!result) return;

    currentFormRef.current = result.record;
    setCurrentForm(result.record);
    setIsNewFormModalOpen(false);
    setPreOpViewMode(newFormDraft.scheduleType === 'emergency' ? 'emergency_short' : 'form');
    setActiveTab('form');
    if (!result.savedToLocalFallback) {
      const dateMeta = formatThaiScheduleDate(chosenDate);
      showNotice(
        'success',
        `สร้างใบ Pre-op และเก็บไว้ในทะเบียนแล้ว (${result.record.hn ? `HN ${result.record.hn} · ` : ''}${result.record.patientName} · ${dateMeta.label})`,
      );
    }
  };

  const handleCreateNewForDate = (
    dateOfOperation: string,
    orRoom?: string,
    surgeon?: string,
  ) => {
    const nextOrder = orRoom
      ? String(countCasesOnDate(dateOfOperation, orRoom) + 1)
      : '';
    setNewFormDraft({
      hn: '',
      patientName: '',
      dateOfOperation,
      surgeon: surgeon ?? '',
      scheduleType: 'elective',
      orRoom: orRoom ?? '',
      caseOrder: nextOrder,
      operationTime: '',
    });
    setIsNewFormModalOpen(true);
  };

  const saveEvaluationRecord = async (
    recordToSave: PreAnestheticEvaluation,
    options?: { silentSuccess?: boolean },
  ): Promise<{ record: PreAnestheticEvaluation; savedToLocalFallback: boolean } | null> => {
    if (!recordToSave.patientName.trim()) {
      showNotice('error', 'กรุณาระบุชื่อผู้ป่วย (Name) ก่อนบันทึกข้อมูล');
      return null;
    }

    setIsSaving(true);
    try {
      if (!user || !isEmailVerified) {
        const sanitized = sanitizeEvaluationForFirestore(recordToSave, 'local');
        const savedFp = buildRecordFingerprint(sanitized);
        upsertLocalRecordImmediate(sanitized, savedFp);
        markIdUnsynced(sanitized.id);
        const currentMatchesSaved =
          currentFormRef.current.id === sanitized.id &&
          buildRecordFingerprint(currentFormRef.current) === savedFp;
        if (currentMatchesSaved) {
          dirtyFormIdRef.current = null;
          firstDirtyAtRef.current = 0;
          persistActiveDraftDirtyId(null);
          currentFormRef.current = sanitized;
          setCurrentForm(sanitized);
        }
        if (!options?.silentSuccess) {
          showNotice(
            'success',
            `บันทึกใบ Pre-op ของ ${sanitized.patientName} เก็บไว้ในทะเบียนเรียบร้อยแล้ว (แสดงในทะเบียนตลอดเวลา)`,
          );
        }
        return { record: sanitized, savedToLocalFallback: false };
      }

      const preservedOwner = resolvePreservedOwnerId(recordToSave, user.uid);
      const sanitized = sanitizeEvaluationForFirestore(recordToSave, preservedOwner);
      const savedFp = buildRecordFingerprint(sanitized);
      const docPath = `evaluations/${sanitized.id}`;
      const isExisting =
        knownCloudIdsRef.current.has(sanitized.id) ||
        cloudRecordsRef.current.some((r) => r.id === sanitized.id);

      // Persist immediately to localStorage before async Cloud write so edits survive any interruption
      upsertLocalRecordImmediate(sanitized, savedFp);
      markIdUnsynced(sanitized.id);

      try {
        await upsertEvaluationToCloud(sanitized, user.uid);
      } catch (error) {
        logFirestoreError(
          error,
          isExisting ? OperationType.UPDATE : OperationType.CREATE,
          docPath,
        );
        // Keep unsynced local backup so the visit still appears immediately and permanently in ทะเบียน
        const localBackup = sanitizeEvaluationForFirestore(recordToSave, preservedOwner);
        const backupFp = buildRecordFingerprint(localBackup);
        upsertLocalRecordImmediate(localBackup, backupFp);
        markIdUnsynced(localBackup.id);
        const currentMatchesBackup =
          currentFormRef.current.id === localBackup.id &&
          buildRecordFingerprint(currentFormRef.current) === backupFp;
        if (currentMatchesBackup) {
          dirtyFormIdRef.current = null;
          firstDirtyAtRef.current = 0;
          persistActiveDraftDirtyId(null);
          currentFormRef.current = localBackup;
          setCurrentForm(localBackup);
        }
        const friendly = getFriendlyFirestoreErrorMessage(error);
        showNotice(
          'error',
          `บันทึกขึ้น Cloud ไม่สำเร็จ (${friendly}) — เก็บข้อมูลไว้ในทะเบียนเครื่องนี้เรียบร้อยแล้ว (แสดงตลอดเวลา)`,
        );
        return { record: localBackup, savedToLocalFallback: true };
      }

      // Reflect saved record immediately in BOTH Cloud state and local persistent cache
      // so saved Pre-op / Post-op sheets always remain visible in ทะเบียน without moving away
      lastCloudFpRef.current.set(sanitized.id, savedFp);
      lastLocalFpRef.current.set(sanitized.id, savedFp);
      const currentMatchesSaved =
        currentFormRef.current.id !== sanitized.id ||
        buildRecordFingerprint(currentFormRef.current) === savedFp;
      if (dirtyFormIdRef.current === sanitized.id && currentMatchesSaved) {
        dirtyFormIdRef.current = null;
        firstDirtyAtRef.current = 0;
        persistActiveDraftDirtyId(null);
      }
      if (pendingCloudSaveRef.current?.record.id === sanitized.id) {
        pendingCloudSaveRef.current = null;
      }
      if (currentMatchesSaved) {
        clearIdUnsynced(sanitized.id);
      }
      setRemoteUpdateCandidate((prev) => (prev?.id === sanitized.id ? null : prev));
      setCloudRecords((prev) => {
        const exists = prev.some((r) => r.id === sanitized.id);
        const next = exists
          ? prev.map((r) => (r.id === sanitized.id ? sanitized : r))
          : [...prev, sanitized];
        return next.sort((a, b) => compareByDateAndSurgeon(a, b, 'desc'));
      });
      if (currentMatchesSaved) {
        upsertLocalRecordImmediate(sanitized, savedFp);
      }
      setCloudError(null);

      if (
        currentFormRef.current.id === sanitized.id &&
        buildRecordFingerprint(currentFormRef.current) === savedFp
      ) {
        currentFormRef.current = sanitized;
        setCurrentForm(sanitized);
      }
      if (!options?.silentSuccess) {
        showNotice(
          'success',
          `บันทึกใบ Pre-op ของ ${sanitized.patientName}${sanitized.dateOfOperation ? ` (วันผ่าตัด ${formatThaiDateBE(sanitized.dateOfOperation)})` : ''} เก็บไว้ในทะเบียนเรียบร้อยแล้ว (แสดงในทะเบียนตลอดเวลา)`,
        );
      }
      return { record: sanitized, savedToLocalFallback: false };
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = async () => {
    const activeForm = currentFormRef.current;
    if (!activeForm.patientName.trim()) {
      showNotice('error', 'กรุณาระบุชื่อผู้ป่วย (Name) ก่อนบันทึกข้อมูล');
      setActiveTab('form');
      setPreOpViewMode(
        preOpViewMode === 'emergency_short' ? 'emergency_short' : 'form',
      );
      return;
    }
    const shouldShowPaperAfterSave =
      activeTab === 'form' && preOpViewMode === 'form' && hasPartialPreOpData(activeForm);
    const result = await saveEvaluationRecord(activeForm);
    if (result) {
      const resultFp = buildRecordFingerprint(result.record);
      if (
        currentFormRef.current.id === result.record.id &&
        buildRecordFingerprint(currentFormRef.current) === resultFp
      ) {
        currentFormRef.current = result.record;
        setCurrentForm(result.record);
      }
      if (shouldShowPaperAfterSave) {
        setPreOpViewMode('paper');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  const handleDelete = async (recordId: string) => {
    deletedIdsRef.current.add(recordId);
    clearIdUnsynced(recordId);
    const isInCloud =
      knownCloudIdsRef.current.has(recordId) || cloudRecords.some((r) => r.id === recordId);

    if (!user || !isEmailVerified || !isInCloud) {
      setLocalRecords((prev) => {
        const next = prev.filter((r) => r.id !== recordId);
        localRecordsRef.current = next;
        return next;
      });
      if (currentFormRef.current.id === recordId) {
        persistActiveDraftDirtyId(null);
        const empty = createEmptyEvaluation(user && isEmailVerified ? user.uid : 'local');
        currentFormRef.current = empty;
        setCurrentForm(empty);
      }
      showNotice('success', 'ลบข้อมูลเรียบร้อย');
      return;
    }

    const docPath = `evaluations/${recordId}`;
    try {
      await deleteDoc(doc(db, 'evaluations', recordId));
      knownCloudIdsRef.current.delete(recordId);
      persistSyncedCloudIds(knownCloudIdsRef.current);
      if (dirtyFormIdRef.current === recordId) {
        dirtyFormIdRef.current = null;
        firstDirtyAtRef.current = 0;
        persistActiveDraftDirtyId(null);
      }
      if (pendingCloudSaveRef.current?.record.id === recordId) {
        pendingCloudSaveRef.current = null;
      }
      setCloudRecords((prev) => prev.filter((r) => r.id !== recordId));
      setLocalRecords((prev) => {
        const next = prev.filter((r) => r.id !== recordId);
        localRecordsRef.current = next;
        return next;
      });
      if (currentFormRef.current.id === recordId) {
        setRemoteUpdateCandidate(null);
        persistActiveDraftDirtyId(null);
        const empty = createEmptyEvaluation(user.uid);
        currentFormRef.current = empty;
        setCurrentForm(empty);
      }
      showNotice('success', 'ลบข้อมูลออกจากฐานข้อมูลเรียบร้อย');
    } catch (error) {
      deletedIdsRef.current.delete(recordId);
      logFirestoreError(error, OperationType.DELETE, docPath);
      const msg =
        getFirestoreErrorCode(error) === 'permission-denied'
          ? 'ลบได้เฉพาะรายการที่คุณเป็นผู้สร้าง (หรือผู้ดูแลระบบ) เท่านั้น แต่คุณสามารถเปิดดูและแก้ไขข้อมูลรายการนี้ได้ตามปกติ'
          : `ลบข้อมูลไม่สำเร็จ: ${getFriendlyFirestoreErrorMessage(error)}`;
      showNotice('error', msg);
    }
  };

  const handleBatchDeleteRecords = async (
    recordIds: string[],
  ): Promise<{ deletedCount: number; skippedCount: number; errorCount: number }> => {
    const uniqueIds = Array.from(new Set(recordIds)).filter(Boolean);
    if (uniqueIds.length === 0) {
      return { deletedCount: 0, skippedCount: 0, errorCount: 0 };
    }

    const activeUser = userRef.current;
    const isAuthedCloud = Boolean(activeUser && isCloudAuthorizedUser(activeUser));
    const cloudById = new Map(cloudRecordsRef.current.map((r) => [r.id, r]));

    const deletedIds = new Set<string>();
    let skippedCount = 0;
    let errorCount = 0;

    const cloudDeleteTargets: PreAnestheticEvaluation[] = [];
    for (const id of uniqueIds) {
      const cloudRec = cloudById.get(id);
      const isInCloud = knownCloudIdsRef.current.has(id) || Boolean(cloudRec);
      if (!isInCloud) {
        deletedIds.add(id);
        continue;
      }
      if (!isAuthedCloud || !activeUser) {
        skippedCount += 1;
        continue;
      }
      if (cloudRec && !canUserDeleteCloudRecord(cloudRec, activeUser.uid, activeUser.email)) {
        skippedCount += 1;
        continue;
      }
      if (cloudRec) {
        cloudDeleteTargets.push(cloudRec);
      } else {
        // Known cloud ID missing from cloudRecordsRef — attempt single deleteDoc safely
        try {
          await deleteDoc(doc(db, 'evaluations', id));
          deletedIds.add(id);
        } catch (error) {
          logFirestoreError(error, OperationType.DELETE, `evaluations/${id}`);
          errorCount += 1;
        }
      }
    }

    // Batch delete up to 400 Cloud docs per writeBatch
    for (let i = 0; i < cloudDeleteTargets.length; i += 400) {
      const chunk = cloudDeleteTargets.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach((rec) => {
        batch.delete(doc(db, 'evaluations', rec.id));
      });
      try {
        await batch.commit();
        chunk.forEach((rec) => deletedIds.add(rec.id));
      } catch {
        // Fallback per-doc delete if any item in chunk failed rules/network
        for (const rec of chunk) {
          try {
            await deleteDoc(doc(db, 'evaluations', rec.id));
            deletedIds.add(rec.id);
          } catch (err) {
            logFirestoreError(err, OperationType.DELETE, `evaluations/${rec.id}`);
            if (getFirestoreErrorCode(err) === 'permission-denied') {
              skippedCount += 1;
            } else {
              errorCount += 1;
            }
          }
        }
      }
    }

    if (deletedIds.size > 0) {
      deletedIds.forEach((id) => {
        deletedIdsRef.current.add(id);
        clearIdUnsynced(id);
        knownCloudIdsRef.current.delete(id);
        if (dirtyFormIdRef.current === id) {
          dirtyFormIdRef.current = null;
          firstDirtyAtRef.current = 0;
          persistActiveDraftDirtyId(null);
        }
        if (pendingCloudSaveRef.current?.record.id === id) {
          pendingCloudSaveRef.current = null;
        }
      });
      persistSyncedCloudIds(knownCloudIdsRef.current);

      setCloudRecords((prev) => prev.filter((r) => !deletedIds.has(r.id)));
      setCloudDocBytesById((prev) => {
        const next = { ...prev };
        deletedIds.forEach((id) => delete next[id]);
        return next;
      });
      setLocalRecords((prev) => {
        const next = prev.filter((r) => !deletedIds.has(r.id));
        localRecordsRef.current = next;
        return next;
      });
      if (deletedIds.has(currentFormRef.current.id)) {
        setRemoteUpdateCandidate(null);
        persistActiveDraftDirtyId(null);
        const empty = createEmptyEvaluation(isAuthedCloud && activeUser ? activeUser.uid : 'local');
        currentFormRef.current = empty;
        setCurrentForm(empty);
      }
      showNotice('success', `ลบข้อมูลเรียบร้อยแล้ว (${deletedIds.size} รายการ)`);
    }

    return {
      deletedCount: deletedIds.size,
      skippedCount,
      errorCount,
    };
  };

  const handleCompactCloudRecords = async (
    recordIds: string[],
  ): Promise<{ compactedCount: number; errorCount: number }> => {
    const activeUser = userRef.current;
    if (!activeUser || !isCloudAuthorizedUser(activeUser)) {
      return { compactedCount: 0, errorCount: recordIds.length };
    }
    const isAdmin = isFirebaseAdminEmail(activeUser.email);
    const cloudById = new Map(cloudRecordsRef.current.map((r) => [r.id, r]));
    const targets: { sanitized: PreAnestheticEvaluation; compactBytes: number }[] = [];

    for (const id of Array.from(new Set(recordIds))) {
      const rec = cloudById.get(id);
      if (!rec) continue;
      if (rec.status === 'locked' && !isAdmin) continue;
      if (!rec.patientName.trim()) continue;
      const preservedOwner = resolvePreservedOwnerId(rec, activeUser.uid);
      const sanitized = sanitizeEvaluationForFirestore(rec, preservedOwner);
      const compactBytes = estimateEvaluationPayloadBytes(
        compactEvaluationForFirestore(sanitized, preservedOwner),
      );
      targets.push({ sanitized, compactBytes });
    }

    let compactedCount = 0;
    let errorCount = 0;
    const updatedBytesMap: Record<string, number> = {};

    for (let i = 0; i < targets.length; i += 200) {
      const chunk = targets.slice(i, i + 200);
      const batch = writeBatch(db);
      chunk.forEach(({ sanitized }) => {
        batch.update(doc(db, 'evaluations', sanitized.id), buildCloudUpdatePayload(sanitized));
      });
      try {
        await batch.commit();
        chunk.forEach(({ sanitized, compactBytes }) => {
          compactedCount += 1;
          updatedBytesMap[sanitized.id] = compactBytes;
        });
      } catch {
        for (const { sanitized, compactBytes } of chunk) {
          try {
            await updateDoc(doc(db, 'evaluations', sanitized.id), buildCloudUpdatePayload(sanitized));
            compactedCount += 1;
            updatedBytesMap[sanitized.id] = compactBytes;
          } catch (err) {
            logFirestoreError(err, OperationType.UPDATE, `evaluations/${sanitized.id}`);
            errorCount += 1;
          }
        }
      }
    }

    if (compactedCount > 0) {
      setCloudDocBytesById((prev) => ({ ...prev, ...updatedBytesMap }));
      showNotice('success', `บีบอัดขนาดเอกสาร Cloud สำเร็จ ${compactedCount} รายการ`);
    }

    return { compactedCount, errorCount };
  };

  const handleDuplicate = (record: PreAnestheticEvaluation) => {
    flushPendingCloudSave();
    const copy: PreAnestheticEvaluation = {
      ...record,
      id: generateEvaluationId(),
      ownerId: user?.uid || 'local',
      patientName: `${record.patientName} (สำเนา)`,
      status: 'draft',
    };
    dirtyFormIdRef.current = null;
    firstDirtyAtRef.current = 0;
    persistActiveDraftDirtyId(null);
    setRemoteUpdateCandidate(null);
    currentFormRef.current = copy;
    setCurrentForm(copy);
    setPreOpViewMode('form');
    setActiveTab('form');
    showNotice('success', 'คัดลอกแบบฟอร์มเป็นรายการใหม่แล้ว กรุณากดบันทึกเมื่อแก้ไขเสร็จ');
  };

  const handleEditRecord = (record: PreAnestheticEvaluation) => {
    flushPendingCloudSave();
    const hasUnsyncedLocal =
      unsyncedLocalIdsRef.current.has(record.id) ||
      inFlightWritesRef.current.has(record.id);
    const localMatch = localRecordsRef.current.find((r) => r.id === record.id);
    const cloudMatch = cloudRecordsRef.current.find((r) => r.id === record.id);
    const resolvedRecord = hasUnsyncedLocal
      ? localMatch ?? record
      : cloudMatch ?? localMatch ?? record;
    const fp = buildRecordFingerprint(resolvedRecord);
    lastLocalFpRef.current.set(resolvedRecord.id, fp);
    if (cloudMatch && knownCloudIdsRef.current.has(cloudMatch.id)) {
      lastCloudFpRef.current.set(cloudMatch.id, buildRecordFingerprint(cloudMatch));
    }
    if (hasUnsyncedLocal) {
      dirtyFormIdRef.current = resolvedRecord.id;
      firstDirtyAtRef.current = Date.now();
      persistActiveDraftDirtyId(resolvedRecord.id);
    } else {
      dirtyFormIdRef.current = null;
      firstDirtyAtRef.current = 0;
      persistActiveDraftDirtyId(null);
    }
    setRemoteUpdateCandidate(null);
    currentFormRef.current = resolvedRecord;
    setCurrentForm(resolvedRecord);
    setPreOpViewMode(getDefaultPreOpViewMode(resolvedRecord));
    setActiveTab('form');
  };

  // Apply saved @page paper size & margin preferences dynamically for hospital printers
  useEffect(() => {
    const styleId = 'bph-dynamic-page-style';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    const marginCss = printerSettings.marginMode === 'narrow' ? '4mm 5mm' : '7mm 8mm';
    const pageHeightCss = printerSettings.paperSize === 'A5' ? '208mm' : '295mm';
    styleEl.textContent = `@page { size: ${printerSettings.paperSize} portrait; margin: 0 !important; @top-left { content: none; } @top-center { content: none; } @top-right { content: none; } @bottom-left { content: none; } @bottom-center { content: none; } @bottom-right { content: none; } } :root { --bph-print-pad: ${marginCss}; --bph-print-page-h: ${pageHeightCss}; }`;
  }, [printerSettings.paperSize, printerSettings.marginMode]);

  const handleUpdatePrinterSettings = (next: PrinterSettings) => {
    setPrinterSettings(next);
    savePrinterSettings(next);
  };

  const capturePrintableHtmlForMode = (
    mode: HospitalPrintMode,
    targetRecord: PreAnestheticEvaluation,
  ): { jobTitle: string; html: string; fileName: string } => {
    const jobTitle = buildHospitalPrintJobTitle(mode, targetRecord);
    const wasActive = activePrintJob;
    flushSync(() => {
      setActivePrintJob({ mode, record: targetRecord });
    });
    const bodyHtml = printSourceRef.current?.innerHTML || '';
    flushSync(() => {
      setActivePrintJob(wasActive);
    });
    const html = buildStandalonePrintableHtml({
      title: jobTitle,
      bodyHtml,
      settings: printerSettings,
      autoPrintOnOpen: true,
    });
    return { jobTitle, html, fileName: `${jobTitle}.html` };
  };

  const handleDownloadPrintableSheet = (
    mode: HospitalPrintMode,
    recordOverride?: PreAnestheticEvaluation,
  ) => {
    const targetRecord = recordOverride ?? currentFormRef.current;
    const { html, fileName } = capturePrintableHtmlForMode(mode, targetRecord);
    downloadPrintableHtmlFile(html, fileName);
    showNotice(
      'success',
      'ดาวน์โหลดไฟล์เอกสารพร้อมพิมพ์ A4 เรียบร้อยแล้ว — เปิดไฟล์ที่ดาวน์โหลดเพื่อสั่งพิมพ์ออกเครื่องพิมพ์ได้ทันที',
    );
  };

  const triggerHospitalPrint = (
    mode: HospitalPrintMode,
    recordOverride?: PreAnestheticEvaluation,
  ) => {
    const targetRecord = recordOverride ?? currentFormRef.current;
    const originalTitle = document.title;
    const jobTitle = buildHospitalPrintJobTitle(mode, targetRecord);

    // Synchronously close PrinterModal and mount the exact target sheet inside the click gesture
    flushSync(() => {
      setIsPrinterModalOpen(false);
      setBlockedPrintFallback(null);
      setActivePrintJob({ mode, record: targetRecord });
    });

    document.body.classList.add('bph-print-isolated');
    document.title = jobTitle;

    // Snapshot rendered A4 sheet HTML before printing (used if fallback iframe/download is needed)
    const renderedBodyHtml = printSourceRef.current?.innerHTML || '';

    const cleanup = () => {
      document.title = originalTitle;
      document.body.classList.remove('bph-print-isolated');
      setActivePrintJob(null);
    };

    // 1. Primary: synchronous native browser print dialog (preserves user gesture on Chrome/Edge/Safari/iOS/Android)
    const { opened, onCleanupReady } = attemptNativePrintSync();
    if (opened) {
      onCleanupReady(cleanup);
      return;
    }

    // Native print did not open (commonly blocked inside embedded preview iframe or LINE in-app browser)
    cleanup();

    const standaloneHtml = buildStandalonePrintableHtml({
      title: jobTitle,
      bodyHtml: renderedBodyHtml,
      settings: printerSettings,
      autoPrintOnOpen: true,
    });

    // 2. Secondary: attempt printing through a clean isolated same-origin iframe
    void tryPrintViaHiddenIframe(standaloneHtml).then((iframeOpened) => {
      if (iframeOpened) return;

      // 3. Guaranteed Fallback: show instant 1-click Print-Ready Download & Full-Browser Launch dialog
      const reason = isRestrictedInAppBrowser()
        ? 'in_app_browser'
        : isEmbeddedIframeEnvironment()
          ? 'iframe_sandbox'
          : 'browser_blocked';

      setBlockedPrintFallback({
        mode,
        jobTitle,
        html: standaloneHtml,
        fileName: `${jobTitle}.html`,
        reason,
      });
    });
  };

  const handlePrintRecord = (record: PreAnestheticEvaluation) => {
    flushPendingCloudSave();
    const latestFromCloud = cloudRecordsRef.current.find((r) => r.id === record.id) ?? record;
    const fp = buildRecordFingerprint(latestFromCloud);
    lastLocalFpRef.current.set(latestFromCloud.id, fp);
    if (knownCloudIdsRef.current.has(latestFromCloud.id)) {
      lastCloudFpRef.current.set(latestFromCloud.id, fp);
    }
    dirtyFormIdRef.current = null;
    firstDirtyAtRef.current = 0;
    setRemoteUpdateCandidate(null);
    setCurrentForm(latestFromCloud);
    setActiveTab('print_preview');
    triggerHospitalPrint('pre_op', latestFromCloud);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-pcanvas flex items-center justify-center px-4">
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600 bg-white/90 border border-pblue-200 rounded-xl px-5 py-3 shadow-xs">
          <RefreshCw className="w-4 h-4 animate-spin text-pblue-600" />
          กำลังตรวจสอบสถานะการเข้าสู่ระบบ...
        </div>
      </div>
    );
  }

  if (!isVerifiedCloudUser && !allowOfflineBypass) {
    return (
      <>
        <AuthModal
          variant="fullscreen"
          user={user}
          initialError={cloudError}
          onGoogleSignIn={handleGoogleSignIn}
          onGoogleRedirectSignIn={
            !isRunningInIframe() && !isIosOrIpadOs() ? handleGoogleRedirectSignIn : undefined
          }
          onAuthSuccess={handleAuthSuccess}
          onSignOut={handleSignOut}
          onContinueOffline={() => updateAllowOfflineBypass(true)}
          onOpenShareQr={() => setIsShareQrOpen(true)}
        />
        <ShareQrModal
          isOpen={isShareQrOpen}
          onClose={() => setIsShareQrOpen(false)}
          onNotify={showNotice}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen text-[#243040] flex flex-col">
      {/* Top Bar Contract: Exact 3 zones separated by gap-8 */}
      <header className="no-print sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-pborder">
        <div className="h-[3px] w-full pastel-top-ribbon" aria-hidden="true" />
        <div className="px-6 py-3.5">
          <div className="max-w-[1360px] mx-auto flex items-center justify-between gap-8">
            {/* Zone 1: Single-line brand wordmark */}
            <button
              type="button"
              onClick={() => setActiveTab('form')}
              className="text-lg font-bold tracking-tight text-pblue-800 hover:text-prose-800 transition-colors whitespace-nowrap shrink-0 text-left"
            >
              Bangplee Pre-Anesthetic
            </button>

            {/* Zone 2: Concise single-line nav links with soft 5-color pastel active underline */}
            <nav
              aria-label="หลัก"
              className="hidden md:flex items-center gap-5 text-sm font-medium text-slate-600"
            >
              <button
                type="button"
                onClick={() => setActiveTab('form')}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'form'
                    ? 'border-pblue-400 text-pblue-800 font-semibold'
                    : 'border-transparent hover:text-pblue-800'
                }`}
              >
                Pre-op
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('post_op')}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'post_op'
                    ? 'border-pgreen-400 text-pgreen-800 font-semibold'
                    : 'border-transparent hover:text-pgreen-800'
                }`}
              >
                Post-op
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('registry')}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'registry'
                    ? 'border-prose-400 text-prose-800 font-semibold'
                    : 'border-transparent hover:text-prose-800'
                }`}
              >
                ทะเบียนผ่าตัด ({liveRecords.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'dashboard'
                    ? 'border-pyellow-400 text-pyellow-800 font-semibold'
                    : 'border-transparent hover:text-pyellow-800'
                }`}
              >
                Dashboard
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('print_preview')}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'print_preview'
                    ? 'border-ppink-400 text-ppink-800 font-semibold'
                    : 'border-transparent hover:text-ppink-800'
                }`}
              >
                พิมพ์ A4
              </button>
            </nav>

            {/* Zone 3: 1 Primary Action — Always Save/Update directly */}
            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-pblue-600 rounded-lg hover:bg-pblue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                <Save className="w-3.5 h-3.5" />
                {isSaving
                  ? 'กำลังบันทึก...'
                  : savedIdSet.has(currentForm.id)
                  ? 'อัปเดตข้อมูล'
                  : 'บันทึกข้อมูล'}
              </button>
            </div>
          </div>

          {/* Mobile Nav Row */}
          <div className="md:hidden flex items-center gap-2 mt-2.5 overflow-x-auto pb-0.5">
            {(
              [
                { key: 'form', label: 'Pre-op', activeCls: 'bg-pblue-100 text-pblue-800 border-pblue-300' },
                { key: 'post_op', label: 'Post-op', activeCls: 'bg-pgreen-100 text-pgreen-800 border-pgreen-300' },
                { key: 'registry', label: `ทะเบียนผ่าตัด (${liveRecords.length})`, activeCls: 'bg-prose-100 text-prose-800 border-prose-300' },
                { key: 'dashboard', label: 'Dashboard', activeCls: 'bg-pyellow-100 text-pyellow-800 border-pyellow-300' },
                { key: 'print_preview', label: 'พิมพ์ A4', activeCls: 'bg-ppink-100 text-ppink-800 border-ppink-300' },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === t.key
                    ? t.activeCls
                    : 'bg-white border-pborder text-slate-600'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Secondary Workspace Toolbar (Below Header) */}
      <div className="no-print bg-white/95 border-b border-pborder px-4 sm:px-6 py-2">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 min-w-0">
            <span className="font-semibold text-[#243040] truncate max-w-[260px]">
              {currentForm.patientName.trim()
                ? `${currentForm.patientName} (HN ${currentForm.hn || '—'})`
                : 'แบบฟอร์มใหม่ (ยังไม่บันทึก)'}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="font-mono tabular-nums text-pblue-800 font-medium whitespace-nowrap">
              {currentForm.dateOfOperation ? formatThaiDateBE(currentForm.dateOfOperation) : 'ยังไม่ระบุวันผ่าตัด'}
            </span>
            {currentForm.surgeon?.trim() && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-slate-600 truncate max-w-[180px]">{currentForm.surgeon.trim()}</span>
              </>
            )}
            {isVerifiedCloudUser && user ? (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span
                  className="text-pgreen-800 font-medium whitespace-nowrap"
                  title={user.displayName ? `${user.displayName} (${user.email})` : (user.email ?? '')}
                >
                  ซิงค์ Real-time
                </span>
                <button
                  type="button"
                  disabled={isPullingCloud}
                  onClick={() => void handlePullFromCloud()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-pgreen-800 bg-pgreen-50 border border-pgreen-200 rounded hover:bg-pgreen-100 disabled:opacity-60 transition-colors whitespace-nowrap"
                  title="ดึงข้อมูลล่าสุดจากฐานข้อมูล Cloud ทันที"
                >
                  <RefreshCw className={`w-3 h-3 ${isPullingCloud ? 'animate-spin' : ''}`} />
                  {isPullingCloud ? 'กำลังอัปเดต...' : 'อัปเดต'}
                </button>
                {unsyncedLocalRecords.length > 0 && (
                  <button
                    type="button"
                    disabled={isSyncingLocal}
                    onClick={handleSyncLocalToCloud}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-pblue-800 bg-pblue-50 border border-pblue-200 rounded hover:bg-pblue-100 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <UploadCloud className="w-3 h-3" />
                    {isSyncingLocal ? 'กำลังซิงค์...' : `ซิงค์ (${unsyncedLocalRecords.length})`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleOpenAuthModal}
                  title={user.email ?? 'บัญชีผู้ใช้'}
                  className="text-[11px] text-slate-500 hover:text-pblue-800 underline whitespace-nowrap"
                >
                  บัญชี
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  title="ออกจากระบบ"
                  className="inline-flex items-center gap-0.5 text-[11px] text-slate-500 hover:text-prose-800 underline whitespace-nowrap"
                >
                  <LogOut className="w-3 h-3" />
                  ออก
                </button>
              </>
            ) : (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-slate-600 whitespace-nowrap">จัดเก็บในเครื่อง</span>
                <button
                  type="button"
                  onClick={handleOpenAuthModal}
                  className="inline-flex items-center gap-1 text-pblue-800 hover:text-prose-800 font-semibold underline whitespace-nowrap"
                >
                  <LogIn className="w-3 h-3" />
                  เข้าสู่ระบบ
                </button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('registry');
                setRegistryFocusNonce((n) => n + 1);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-pborder rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-pblue-600" />
              ค้นหาเคส
            </button>

            <button
              type="button"
              onClick={handleCreateNew}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 border border-emerald-600 rounded-lg hover:bg-emerald-700 shadow-2xs transition-colors whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              สร้างใบเยี่ยมใหม่
            </button>

            <button
              type="button"
              onClick={handleCreateNewEmergency}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 border border-rose-600 rounded-lg hover:bg-rose-700 shadow-2xs transition-colors whitespace-nowrap shrink-0"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              สร้าง Emergency
            </button>

            <button
              type="button"
              onClick={() =>
                triggerHospitalPrint(
                  activeTab === 'form'
                    ? 'pre_op'
                    : activeTab === 'post_op'
                      ? 'post_op'
                      : activeTab === 'print_preview'
                        ? printSheetMode
                        : printerSettings.defaultSheet,
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 border border-indigo-600 rounded-lg hover:bg-indigo-700 shadow-2xs transition-colors whitespace-nowrap shrink-0"
              title={`สั่งพิมพ์ทีละหน้าเต็ม A4 (${printerSettings.printerLabel})`}
            >
              <Printer className="w-3.5 h-3.5" />
              {activeTab === 'post_op'
                ? 'พิมพ์ Post-op (A4)'
                : activeTab === 'form'
                  ? 'พิมพ์ Pre-op (A4)'
                  : 'พิมพ์ / Print A4'}
            </button>

            <div className="relative" ref={toolsMenuRef}>
              <button
                type="button"
                aria-expanded={isToolsMenuOpen}
                aria-haspopup="menu"
                onClick={() => setIsToolsMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-pborder rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                เครื่องมือ
                <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform ${isToolsMenuOpen ? 'rotate-180' : ''}`} />
              </button>
              {isToolsMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-1.5 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50 text-xs text-slate-700"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      setIsPrinterModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-slate-50 transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5 text-pgreen-700 shrink-0" />
                    <span>ตั้งค่าเครื่องพิมพ์</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      exportSingleHtmlReport(currentForm);
                      showNotice('success', 'ส่งออกไฟล์รายงาน HTML (1 หน้า A4) เรียบร้อย');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-slate-50 transition-colors"
                  >
                    <FileCode2 className="w-3.5 h-3.5 text-pyellow-700 shrink-0" />
                    <span>ส่งออก HTML (1 หน้า A4)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      const list = liveRecords.length > 0 ? liveRecords : [currentForm];
                      exportEvaluationsCsv(list);
                      showNotice('success', 'ส่งออกไฟล์ CSV สำหรับ Excel เรียบร้อย');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-slate-50 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 text-pblue-700 shrink-0" />
                    <span>ส่งออก CSV (Excel)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      setIsShareQrOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-slate-50 transition-colors border-t border-slate-100"
                  >
                    <QrCode className="w-3.5 h-3.5 text-pblue-700 shrink-0" />
                    <span>QR แชร์แอป</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main
        className={`flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5 ${
          activePrintJob !== null || activeTab !== 'dashboard' ? 'bph-has-print-sheet' : ''
        }`}
      >
        {authReady && !isVerifiedCloudUser && (
          <div
            role="status"
            className="no-print flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-pyellow-50 border border-pyellow-200 rounded-xl text-xs text-pyellow-800"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-pyellow-600 shrink-0" />
              <span className="font-medium">
                {user && !isEmailVerified
                  ? `บัญชี ${user.email} ยังไม่ได้ยืนยันอีเมล — กรุณายืนยันอีเมลเพื่อเปิดใช้งานซิงค์ข้อมูล Cloud แบบ Real-time`
                  : 'ขณะนี้ใช้งานแบบออฟไลน์เฉพาะเครื่องนี้ — กรุณาเข้าสู่ระบบด้วยอีเมล/รหัสผ่าน หรือบัญชี Google เพื่อดูและแก้ไขข้อมูลร่วมกับทีมแบบ Real-time'}
              </span>
            </div>
            <button
              type="button"
              onClick={handleOpenAuthModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-pblue-600 rounded-lg hover:bg-pblue-700 whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5" />
              {user && !isEmailVerified ? 'ยืนยันอีเมลตอนนี้' : 'เข้าสู่ระบบ (ซิงค์ Real-time)'}
            </button>
          </div>
        )}
        {cloudError && isVerifiedCloudUser && (
          <div
            role="alert"
            className="no-print flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-prose-50 border border-prose-200 rounded-xl text-xs text-prose-800"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-prose-600 shrink-0" />
              <span className="font-medium">
                การเชื่อมต่อฐานข้อมูล Cloud ขัดข้อง: {cloudError} (ข้อมูลที่บันทึกใหม่จะถูกสำรองในเครื่องและแสดงในทะเบียนผ่าตัดโดยอัตโนมัติ)
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleRefreshCloudConnection()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-prose-800 bg-white border border-prose-300 rounded-md hover:bg-prose-100 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              รีเฟรชสิทธิ์ & เชื่อมต่อใหม่
            </button>
          </div>
        )}
        {isVerifiedCloudUser &&
          firebaseCapacityStatus.level !== 'ok' &&
          capacityAlertDismissedLevel !== firebaseCapacityStatus.level && (
            <div
              role="alert"
              className={`no-print rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
                firebaseCapacityStatus.level === 'critical'
                  ? 'bg-rose-50 border-rose-300 text-rose-950'
                  : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <AlertTriangle
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    firebaseCapacityStatus.level === 'critical'
                      ? 'text-rose-700'
                      : 'text-amber-700'
                  }`}
                />
                <div className="min-w-0 space-y-1 flex-1">
                  <div className="font-bold">{firebaseCapacityStatus.headline}</div>
                  <div className="text-[11px] font-mono tabular-nums opacity-90">
                    {firebaseCapacityStatus.detailText}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('registry');
                    setOpenDateRangeCleanupNonce((n) => n + 1);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-700 rounded-lg hover:bg-rose-800 whitespace-nowrap shrink-0"
                >
                  <CalendarRange className="w-3.5 h-3.5" />
                  เปิดแถบลบข้อมูลตามช่วงเวลา
                </button>
                <button
                  type="button"
                  onClick={() => setIsCleanupModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100/70 whitespace-nowrap shrink-0"
                >
                  <Database className="w-3.5 h-3.5 text-amber-700" />
                  ตรวจสอบ & สำรองข้อมูล
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCapacityAlertDismissedLevel(
                      firebaseCapacityStatus.level === 'critical' ? 'critical' : 'warning',
                    )
                  }
                  className="px-2 py-1.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
                >
                  ซ่อนชั่วคราว
                </button>
              </div>
            </div>
          )}
        {remoteUpdateCandidate && remoteUpdateCandidate.id === currentForm.id && (
          <div
            role="status"
            className="no-print flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-pblue-50 border border-pblue-200 rounded-xl text-xs text-pblue-800"
          >
            <div className="flex items-center gap-2 min-w-0">
              <RefreshCw className="w-4 h-4 text-pblue-600 shrink-0" />
              <span className="font-medium">
                มีผู้ใช้งานอื่นเพิ่งอัปเดตข้อมูลของ{' '}
                <strong>{remoteUpdateCandidate.patientName || currentForm.patientName}</strong> บน Cloud
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = remoteUpdateCandidate;
                  const fp = buildRecordFingerprint(next);
                  dirtyFormIdRef.current = null;
                  firstDirtyAtRef.current = 0;
                  pendingCloudSaveRef.current = null;
                  persistActiveDraftDirtyId(null);
                  clearIdUnsynced(next.id);
                  lastCloudFpRef.current.set(next.id, fp);
                  lastLocalFpRef.current.set(next.id, fp);
                  upsertLocalRecordImmediate(next, fp);
                  setRemoteUpdateCandidate(null);
                  currentFormRef.current = next;
                  setCurrentForm(next);
                  showNotice('success', 'โหลดข้อมูลล่าสุดจาก Cloud เรียบร้อย');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-pblue-600 rounded-md hover:bg-pblue-700 whitespace-nowrap"
              >
                โหลดข้อมูลล่าสุดจากทีม
              </button>
              <button
                type="button"
                onClick={() => setRemoteUpdateCandidate(null)}
                className="px-2 py-1 text-xs font-medium text-pblue-800 hover:underline whitespace-nowrap"
              >
                เก็บข้อมูลที่กำลังพิมพ์
              </button>
            </div>
          </div>
        )}
        {(activeTab === 'form' || activeTab === 'post_op') && (
          <div className="bph-screen-only space-y-4">
            <ClinicalSummaryBar evaluation={currentForm} onChange={handleFormChange} />

              {/* Unified Patient Form Switcher: Editable A4 Paper / Emergency Short / Detailed Form / Post-op */}
              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white/90 border border-pborder rounded-lg shadow-2xs">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('form');
                      setPreOpViewMode('paper');
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'form' && preOpViewMode === 'paper'
                        ? 'bg-pblue-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-pblue-800'
                    }`}
                  >
                    เอกสารจริง Pre-op
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('form');
                      setPreOpViewMode('emergency_short');
                      if (
                        currentForm.scheduleType !== 'emergency' &&
                        !currentForm.asaEmergency
                      ) {
                        handleFormChange({
                          ...currentForm,
                          scheduleType: 'emergency',
                          asaEmergency: true,
                        });
                      }
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'form' && preOpViewMode === 'emergency_short'
                        ? 'bg-rose-700 text-white shadow-2xs'
                        : 'text-rose-700 hover:bg-rose-50'
                    }`}
                  >
                    Emergency แบบสั้น
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('form');
                      setPreOpViewMode('form');
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'form' && preOpViewMode === 'form'
                        ? 'bg-pblue-100 text-pblue-800 shadow-2xs'
                        : 'text-slate-600 hover:text-pblue-800'
                    }`}
                  >
                    แบบฟอร์มละเอียด
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('post_op')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'post_op'
                        ? 'bg-pgreen-100 text-pgreen-800 shadow-2xs'
                        : 'text-slate-600 hover:text-pgreen-800'
                    }`}
                  >
                    Post-op Evaluation
                  </button>
                </div>
              </div>

              {activeTab === 'form' && preOpViewMode === 'paper' ? (
                <EditableA4PreOpSheet
                  value={currentForm}
                  onChange={handleFormChange}
                  wardOptions={wardOptions}
                  specialtyOptions={specialtyOptions}
                  surgeonOptions={surgeonOptions}
                  summarizerOptions={summarizerOptions}
                  onSwitchToDetailedForm={() => setPreOpViewMode('form')}
                  onGoToPostOp={() => setActiveTab('post_op')}
                  onPrintPreOp={() => triggerHospitalPrint('pre_op')}
                  onSave={handleSave}
                  isSaving={isSaving}
                  isSaved={savedIdSet.has(currentForm.id)}
                />
              ) : activeTab === 'form' && preOpViewMode === 'emergency_short' ? (
                <EmergencyShortPreOpForm
                  value={currentForm}
                  onChange={handleFormChange}
                  wardOptions={wardOptions}
                  surgeonOptions={surgeonOptions}
                  onSave={handleSave}
                  onSwitchToPaper={() => setPreOpViewMode('paper')}
                  onSwitchToDetailedForm={() => setPreOpViewMode('form')}
                  onGoToPostOp={() => setActiveTab('post_op')}
                  onPrintPreOp={() => triggerHospitalPrint('pre_op')}
                  isSaving={isSaving}
                  isSaved={savedIdSet.has(currentForm.id)}
                />
              ) : activeTab === 'form' ? (
                <PreAnestheticForm
                  value={currentForm}
                  onChange={handleFormChange}
                  medicationGroups={medicationGroups}
                  onUpdateMedicationGroups={handleUpdateMedicationGroups}
                  wardOptions={wardOptions}
                  onUpdateWardOptions={handleUpdateWardOptions}
                  specialtyOptions={specialtyOptions}
                  onUpdateSpecialtyOptions={handleUpdateSpecialtyOptions}
                  surgeonOptions={surgeonOptions}
                  onUpdateSurgeonOptions={handleUpdateSurgeonOptions}
                  oxygenPresets={oxygenPresets}
                  onUpdateOxygenPresets={handleUpdateOxygenPresets}
                  summarizerOptions={summarizerOptions}
                  onUpdateSummarizerOptions={handleUpdateSummarizerOptions}
                  onGoToPostOp={() => setActiveTab('post_op')}
                  onSaveAndViewPaper={handleSave}
                  isSaving={isSaving}
                />
              ) : (
                <PostOpEvaluationForm
                  value={currentForm}
                  onChange={handleFormChange}
                  records={liveRecords}
                  onSelectPatient={(rec) => {
                    handleEditRecord(rec);
                    setActiveTab('post_op');
                  }}
                  wardOptions={wardOptions}
                  summarizerOptions={summarizerOptions}
                  visitorOptions={visitorOptions}
                  onUpdateVisitorOptions={handleUpdateVisitorOptions}
                  onGoToPreOp={() => {
                    setPreOpViewMode(getDefaultPreOpViewMode(currentForm));
                    setActiveTab('form');
                  }}
                />
            )}
          </div>
        )}

        {activeTab === 'dashboard' && (
          <div className="bph-screen-only">
            <DashboardView
              records={liveRecords}
              wardOptions={wardOptions}
              isLoading={isLoadingRecords}
              onCreateNew={handleCreateNew}
              onSelectRecord={handleEditRecord}
              onSelectRecordPostOp={(rec) => {
                handleEditRecord(rec);
                setActiveTab('post_op');
              }}
            />
          </div>
        )}

        {activeTab === 'registry' && (
          <div className="bph-screen-only">
            <RegistryView
              records={liveRecords}
              activeId={currentForm.id}
              wardOptions={wardOptions}
              surgeonOptions={surgeonOptions}
              isLoading={isLoadingRecords && liveRecords.length === 0}
              userEmail={isVerifiedCloudUser ? (user?.email ?? null) : null}
              currentUid={isVerifiedCloudUser ? (user?.uid ?? null) : null}
              cloudCount={cloudRecords.length}
              cloudRecords={cloudRecords}
              cloudDocBytesById={cloudDocBytesById}
              capacityStatus={isVerifiedCloudUser ? firebaseCapacityStatus : undefined}
              openDateRangeCleanupNonce={openDateRangeCleanupNonce}
              unsyncedLocalCount={unsyncedLocalRecords.length}
              isSyncingLocal={isSyncingLocal}
              isPullingCloud={isPullingCloud || (isVerifiedCloudUser && isLoadingRecords)}
              focusSearchNonce={registryFocusNonce}
              unsavedCurrentForm={
                !savedIdSet.has(currentForm.id) &&
                Boolean(currentForm.patientName.trim() || currentForm.hn.trim())
                  ? currentForm
                  : null
              }
              onSaveCurrentForm={handleSave}
              onSignIn={handleOpenAuthModal}
              onSyncLocalToCloud={() => void handleSyncLocalToCloud()}
              onPullFromCloud={() => void handlePullFromCloud()}
              onOpenCleanupModal={() => setIsCleanupModalOpen(true)}
              onBatchDeleteRecords={handleBatchDeleteRecords}
              onImportJsonFile={handleImportJsonFile}
              onEdit={handleEditRecord}
              onOpenPostOp={(rec) => {
                handleEditRecord(rec);
                setActiveTab('post_op');
              }}
              onDuplicate={handleDuplicate}
              onDelete={handleDelete}
              onPrintRecord={handlePrintRecord}
              onCreateNew={handleCreateNew}
              onCreateNewForDate={handleCreateNewForDate}
              onUpdateAnesthesiaDuration={(rec, durationMinutes) => {
                const next: PreAnestheticEvaluation = {
                  ...rec,
                  formData: {
                    ...rec.formData,
                    postAnesthesia: {
                      ...rec.formData.postAnesthesia,
                      anesthesiaDurationMinutes: durationMinutes,
                      anesthesiaStartTime: '',
                      anesthesiaEndTime: '',
                    },
                  },
                };
                void saveEvaluationRecord(next, { silentSuccess: true });
              }}
            />
          </div>
        )}

        {activeTab === 'print_preview' && (
          <div className="space-y-4">
            <div className="no-print bg-white border border-ppink-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-2">
                <div>
                  <h2 className="text-sm font-semibold text-prose-800">
                    ตัวอย่างแบบฟอร์มกระดาษ A4 เต็มหน้า (ด้านหน้า Pre-op · ด้านหลัง Post-op)
                  </h2>
                  <p className="text-xs text-slate-500">
                    จัดขนาดเต็ม 1 หน้า A4 พอดีทีละหน้า — สั่งพิมพ์ด้านหน้า (Pre-op) แล้วพลิกกระดาษพิมพ์ด้านหลัง (Post-op) หรือสั่งพิมพ์ 2 หน้าต่อเนื่องแบบ Duplex ได้ทันที
                  </p>
                </div>
                <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-ppink-50 border border-ppink-100 rounded-lg">
                  {(
                    [
                      { key: 'pre_op', label: 'ด้านหน้า: Pre-op (1 หน้า A4)' },
                      { key: 'post_op', label: 'ด้านหลัง: Post-op (1 หน้า A4)' },
                      { key: 'both', label: 'ทั้ง 2 ด้าน (หน้า-หลัง Duplex)' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setPrintSheetMode(opt.key)}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        printSheetMode === opt.key
                          ? 'bg-white text-prose-800 font-semibold shadow-2xs'
                          : 'text-slate-600 hover:text-prose-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => triggerHospitalPrint('pre_op')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-pblue-800 bg-pblue-50 border border-pblue-300 rounded-lg hover:bg-pblue-100"
                  title="สั่งพิมพ์เฉพาะด้านหน้า (ใบ Pre-op เต็ม 1 หน้า A4)"
                >
                  <Printer className="w-3.5 h-3.5 text-pblue-600" />
                  พิมพ์ด้านหน้า (Pre-op)
                </button>
                <button
                  type="button"
                  onClick={() => triggerHospitalPrint('post_op')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-pgreen-800 bg-pgreen-50 border border-pgreen-300 rounded-lg hover:bg-pgreen-100"
                  title="สั่งพิมพ์เฉพาะด้านหลัง (ใบ Post-op เต็ม 1 หน้า A4)"
                >
                  <Printer className="w-3.5 h-3.5 text-pgreen-600" />
                  พิมพ์ด้านหลัง (Post-op)
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadPrintableSheet(printSheetMode)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-pyellow-800 bg-pyellow-50 border border-pyellow-200 rounded-lg hover:bg-pyellow-100"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-pyellow-600" />
                  ไฟล์พร้อมพิมพ์ (HTML)
                </button>
                <button
                  type="button"
                  onClick={() => exportEvaluationJson(currentForm)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-pborder rounded-lg hover:bg-pblue-50"
                >
                  <Download className="w-3.5 h-3.5 text-pblue-600" />
                  JSON
                </button>
                <button
                  type="button"
                  onClick={() => setIsPrinterModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-pborder rounded-lg hover:bg-pgreen-50"
                >
                  <Printer className="w-3.5 h-3.5 text-pgreen-600" />
                  ตั้งค่าเครื่องพิมพ์
                </button>
                <button
                  type="button"
                  onClick={() => triggerHospitalPrint(printSheetMode)}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-prose-600 rounded-lg hover:bg-prose-700"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {printSheetMode === 'pre_op'
                    ? 'พิมพ์ใบ Pre-op (1 หน้า A4)'
                    : printSheetMode === 'post_op'
                      ? 'พิมพ์ใบ Post-op (1 หน้า A4)'
                      : 'พิมพ์ทั้ง 2 ด้าน (หน้า-หลัง)'}
                </button>
              </div>
            </div>
            <div className="bph-screen-only space-y-4">
              {(printSheetMode === 'pre_op' || printSheetMode === 'both') && (
                <A4PrintSheet evaluation={currentForm} previewMode />
              )}
              {(printSheetMode === 'post_op' || printSheetMode === 'both') && (
                <PostOpA4PrintSheet
                  evaluation={currentForm}
                  previewMode
                  pageBreakBefore={printSheetMode === 'both'}
                />
              )}
            </div>
          </div>
        )}

        {/* Dedicated Clean Print Output Layer (eliminates overlap with Dashboard/Registry/Modals) */}
        {(() => {
          const printStyleClasses = [
            'hidden print-only-sheet',
            printerSettings.colorMode === 'bw' ? 'print-bw' : '',
            printerSettings.scalePercent === 95
              ? 'print-scale-95'
              : printerSettings.scalePercent === 90
                ? 'print-scale-90'
                : '',
          ]
            .filter(Boolean)
            .join(' ');

          if (activePrintJob?.mode === 'test_page') {
            return (
              <div ref={printSourceRef} className={printStyleClasses}>
                <div className="bph-print-test-page">
                  <div className="border-2 border-slate-900 p-6 space-y-4 text-black bg-white">
                  <div className="border-b-2 border-slate-900 pb-3 text-center space-y-1">
                    <div className="text-lg font-bold">โรงพยาบาลบางพลี · งานวิสัญญีพยาบาล</div>
                    <div className="text-sm font-semibold">
                      หน้าทดสอบการเชื่อมต่อเครื่องพิมพ์ (Bangplee Pre-Anesthetic Printer Test Page)
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs border border-slate-700 p-3">
                    <div>
                      <strong>เครื่องพิมพ์ที่ตั้งไว้:</strong> {printerSettings.printerLabel}
                    </div>
                    <div>
                      <strong>ขนาดกระดาษ / ขอบ:</strong> {printerSettings.paperSize} (
                      {printerSettings.marginMode === 'narrow' ? 'ขอบแคบ 4-5 มม.' : 'ขอบปกติ 7-8 มม.'})
                    </div>
                    <div>
                      <strong>โหมดสี / สเกล:</strong>{' '}
                      {printerSettings.colorMode === 'bw' ? 'ขาว-ดำคมชัด' : 'สีปกติ'} ·{' '}
                      {printerSettings.scalePercent}%
                    </div>
                    <div>
                      <strong>วันเวลาทดสอบ:</strong>{' '}
                      {new Date().toLocaleString('th-TH', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        hour12: false,
                      })}
                    </div>
                  </div>
                  <div className="text-xs space-y-1.5 border border-slate-700 p-3">
                    <div className="font-bold">ทดสอบความคมชัดภาษาไทยและสัญลักษณ์ทางคลินิก</div>
                    <div>• Pre-Anesthetic Evaluation Form (ANE-FM-002-03) &amp; Post-op (ANE-FM-006-01)</div>
                    <div>• ตัวเลขและสัญลักษณ์: ☑ เลือกแล้ว ☐ ยังไม่เลือก ● ASA II E ○ Mallampati I–IV · SpO₂ 99% · BP 120/80 mmHg</div>
                    <div>• กรอบขอบหน้ากระดาษทั้ง 4 ด้านควรเห็นเส้นกรอบครบสมบูรณ์ ไม่ขาดขอบ</div>
                  </div>
                  <div className="text-center text-xs font-semibold pt-2">
                    ✓ หากพิมพ์หน้านี้ชัดเจนครบกรอบ แสดงว่าเครื่องพิมพ์พร้อมใช้งานสำหรับใบ Pre-op / Post-op แล้ว
                  </div>
                  </div>
                </div>
              </div>
            );
          }

          if (activePrintJob) {
            const jobMode = activePrintJob.mode;
            const jobRecord = activePrintJob.record;
            return (
              <div ref={printSourceRef} className={printStyleClasses}>
                {(jobMode === 'pre_op' || jobMode === 'both') && (
                  <A4PrintSheet evaluation={jobRecord} previewMode={false} />
                )}
                {(jobMode === 'post_op' || jobMode === 'both') && (
                  <PostOpA4PrintSheet
                    evaluation={jobRecord}
                    previewMode={false}
                    pageBreakBefore={jobMode === 'both'}
                  />
                )}
              </div>
            );
          }

          // Fallback for manual browser Ctrl+P / Cmd+P (exclude Dashboard so Dashboard prints cleanly alone)
          if (activeTab === 'dashboard') return null;
          if (activeTab === 'print_preview') {
            return (
              <div ref={printSourceRef} className={printStyleClasses}>
                {(printSheetMode === 'pre_op' || printSheetMode === 'both') && (
                  <A4PrintSheet evaluation={currentForm} previewMode={false} />
                )}
                {(printSheetMode === 'post_op' || printSheetMode === 'both') && (
                  <PostOpA4PrintSheet
                    evaluation={currentForm}
                    previewMode={false}
                    pageBreakBefore={printSheetMode === 'both'}
                  />
                )}
              </div>
            );
          }
          return (
            <div ref={printSourceRef} className={printStyleClasses}>
              {activeTab === 'post_op' ? (
                <PostOpA4PrintSheet evaluation={currentForm} previewMode={false} />
              ) : (
                <A4PrintSheet evaluation={currentForm} previewMode={false} />
              )}
            </div>
          );
        })()}
      </main>

      {/* New Form — Select Operation Date & Surgeon Modal */}
      {isNewFormModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-form-date-modal-title"
          className="no-print fixed inset-0 z-50 bg-[#243040]/40 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmCreateNew}
            onKeyDown={handleFormTabNavigation}
            className="bg-white border border-pblue-200 rounded-xl max-w-lg w-full overflow-hidden shadow-xl"
          >
            <div className="h-[3px] w-full pastel-top-ribbon" aria-hidden="true" />
            <div className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 pb-2 border-b border-pborder">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-pblue-600 shrink-0" />
                <div>
                  <h3
                    id="new-form-date-modal-title"
                    className="text-sm font-bold text-[#243040]"
                  >
                    สร้างใบเยี่ยมใหม่ (เปิดฟอร์มเต็ม)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    ระบุ HN / ชื่อผู้ป่วย และวันที่ผ่าตัด เพื่อสร้างฟอร์มและเก็บข้อมูลลงทะเบียนทันที สามารถสืบค้นย้อนหลังได้จาก HN และวันที่
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewFormModalOpen(false)}
                aria-label="ปิดหน้าต่าง"
                className="p-1 text-slate-400 hover:text-prose-800 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const todayStr = getTodayIsoDate();
              const quickDates = [
                { label: 'วันนี้', val: todayStr },
                { label: 'พรุ่งนี้', val: addDaysToIsoDate(todayStr, 1) },
                { label: 'มะรืนนี้', val: addDaysToIsoDate(todayStr, 2) },
                { label: '+3 วัน', val: addDaysToIsoDate(todayStr, 3) },
              ];
              const selectedMeta = formatThaiScheduleDate(newFormDraft.dateOfOperation);
              const existingCount = newFormDraft.dateOfOperation
                ? countCasesOnDate(newFormDraft.dateOfOperation)
                : 0;
              const normalizedDraftHn = newFormDraft.hn.replace(/[\s-]/g, '').toLowerCase();
              const matchedByHn =
                normalizedDraftHn.length >= 3
                  ? liveRecords.filter(
                      (r) =>
                        r.hn &&
                        r.hn.replace(/[\s-]/g, '').toLowerCase() === normalizedDraftHn,
                    )
                  : [];
              return (
                <div className="space-y-3">
                  {/* Patient HN & Name (Stored immediately into Registry) */}
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                    <label className="sm:col-span-2 flex flex-col gap-1">
                      <span className="text-xs font-semibold text-slate-700">
                        HN <span className="text-red-600">*</span>
                      </span>
                      <input
                        type="text"
                        autoFocus
                        value={newFormDraft.hn}
                        onChange={(e) =>
                          setNewFormDraft((prev) => ({ ...prev, hn: e.target.value }))
                        }
                        placeholder="เช่น 67012345"
                        maxLength={40}
                        className="bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:border-blue-800 focus:ring-1 focus:ring-blue-800"
                      />
                    </label>
                    <label className="sm:col-span-3 flex flex-col gap-1">
                      <span className="text-xs font-semibold text-slate-700">
                        ชื่อ-นามสกุลผู้ป่วย (Name)
                      </span>
                      <input
                        type="text"
                        value={newFormDraft.patientName}
                        onChange={(e) =>
                          setNewFormDraft((prev) => ({ ...prev, patientName: e.target.value }))
                        }
                        placeholder="เช่น นายสมชาย ใจดี (เว้นว่างได้หากกรอก HN แล้ว)"
                        maxLength={120}
                        className="bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-800 focus:ring-1 focus:ring-blue-800"
                      />
                    </label>
                  </div>

                  {matchedByHn.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-950">
                      <span>
                        พบประวัติเดิมของ HN <strong className="font-mono">{newFormDraft.hn.trim()}</strong> ในทะเบียนแล้ว ({matchedByHn.length} รายการ — {matchedByHn[matchedByHn.length - 1].patientName})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const latest = matchedByHn[matchedByHn.length - 1];
                          handleEditRecord(latest);
                          setIsNewFormModalOpen(false);
                        }}
                        className="font-semibold text-blue-800 hover:underline whitespace-nowrap"
                      >
                        เปิดข้อมูลเดิม
                      </button>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="new-form-op-date"
                        className="text-xs font-semibold text-slate-700"
                      >
                        วันที่ทำผ่าตัด (Date of Operation) <span className="text-red-600">*</span>
                      </label>
                      <div className="flex items-center gap-1">
                        {quickDates.map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() =>
                              setNewFormDraft((prev) => ({
                                ...prev,
                                dateOfOperation: opt.val,
                              }))
                            }
                            className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors ${
                              newFormDraft.dateOfOperation === opt.val
                                ? 'bg-pblue-600 text-white border-pblue-600'
                                : 'bg-white text-slate-600 border-pborder hover:bg-pblue-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <ThaiDateInput
                      id="new-form-op-date"
                      ariaLabel="วันที่ทำผ่าตัด (พ.ศ.)"
                      required
                      value={newFormDraft.dateOfOperation}
                      onChange={(next) =>
                        setNewFormDraft((prev) => ({
                          ...prev,
                          dateOfOperation: next,
                        }))
                      }
                      wrapperClassName="w-full"
                      className="w-full bg-white border border-pborder rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#243040] focus:outline-none focus:border-pblue-400 focus:ring-1 focus:ring-pblue-300"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-pblue-50/70 border border-pblue-200 rounded-lg text-xs">
                      <span className="font-medium text-[#243040]">
                        {selectedMeta.label}
                        {selectedMeta.relativeTag ? (
                          <span className="ml-1.5 text-pblue-800 font-semibold">
                            ({selectedMeta.relativeTag})
                          </span>
                        ) : null}
                      </span>
                      <span className="text-slate-600 tabular-nums">
                        เคสที่เก็บไว้ในวันนี้:{' '}
                        <strong className="font-mono text-pblue-800">{existingCount}</strong> ราย
                      </span>
                    </div>
                  </div>

                  {/* Surgeon selector */}
                  <div className="space-y-1">
                    <label
                      htmlFor="new-form-surgeon"
                      className="text-xs font-semibold text-slate-700"
                    >
                      แพทย์ผ่าตัด (Surgeon)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        id="new-form-surgeon"
                        value={
                          surgeonOptions.includes(newFormDraft.surgeon)
                            ? newFormDraft.surgeon
                            : ''
                        }
                        onChange={(e) =>
                          setNewFormDraft((prev) => ({ ...prev, surgeon: e.target.value }))
                        }
                        className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-blue-800"
                      >
                        <option value="">-- เลือกรายชื่อแพทย์ผ่าตัด --</option>
                        {surgeonOptions.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        aria-label="พิมพ์ชื่อแพทย์ผ่าตัด"
                        value={newFormDraft.surgeon}
                        onChange={(e) =>
                          setNewFormDraft((prev) => ({ ...prev, surgeon: e.target.value }))
                        }
                        placeholder="หรือพิมพ์ชื่อแพทย์ผ่าตัด..."
                        maxLength={120}
                        className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-blue-800"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-slate-700">ประเภทเคส</span>
                      <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                        {(
                          [
                            { key: 'elective', label: 'Elective' },
                            { key: 'emergency', label: 'Emerg' },
                          ] as const
                        ).map((t) => (
                          <button
                            key={t.key}
                            type="button"
                            onClick={() =>
                              setNewFormDraft((prev) => ({ ...prev, scheduleType: t.key }))
                            }
                            className={`flex-1 py-1 text-xs font-medium rounded-md transition-colors ${
                              newFormDraft.scheduleType === t.key
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-slate-700">ห้องผ่าตัด (OR)</span>
                      <select
                        value={newFormDraft.orRoom}
                        onChange={(e) => {
                          const nextRoom = e.target.value;
                          const suggestedOrder =
                            nextRoom && newFormDraft.dateOfOperation
                              ? String(countCasesOnDate(newFormDraft.dateOfOperation, nextRoom) + 1)
                              : newFormDraft.caseOrder;
                          setNewFormDraft((prev) => ({
                            ...prev,
                            orRoom: nextRoom,
                            caseOrder: suggestedOrder,
                          }));
                        }}
                        className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-blue-800"
                      >
                        <option value="">-- ไม่ระบุ --</option>
                        {OR_ROOM_OPTIONS.map((room) => (
                          <option key={room} value={room}>
                            {room}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-medium text-slate-700">คิว#</span>
                        <input
                          type="text"
                          value={newFormDraft.caseOrder}
                          onChange={(e) =>
                            setNewFormDraft((prev) => ({ ...prev, caseOrder: e.target.value }))
                          }
                          placeholder="1, 2"
                          maxLength={16}
                          className="bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:border-blue-800"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-xs font-medium text-slate-700">เวลา (24 ชม.)</span>
                        <Time24Input
                          ariaLabel="เวลาทำผ่าตัด (24 ชั่วโมง)"
                          value={newFormDraft.operationTime}
                          onChange={(next) =>
                            setNewFormDraft((prev) => ({
                              ...prev,
                              operationTime: next,
                            }))
                          }
                          wrapperClassName="w-full"
                          className="w-full bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:border-blue-800"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-pborder">
              <button
                type="button"
                onClick={() => setIsNewFormModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-pborder rounded-lg hover:bg-pblue-50"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-60 whitespace-nowrap shrink-0 ${
                  newFormDraft.scheduleType === 'emergency'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-pblue-600 hover:bg-pblue-700'
                }`}
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                {isSaving
                  ? 'กำลังบันทึกเข้าทะเบียน...'
                  : newFormDraft.scheduleType === 'emergency'
                    ? 'สร้างใบ Pre-op Emergency แบบสั้น'
                    : 'สร้างฟอร์มและเก็บในทะเบียน'}
              </button>
            </div>
            </div>
          </form>
        </div>
      )}

      {/* Auth Modal (Email/Password + Google Sign-In) */}
      {isAuthModalOpen && (
        <AuthModal
          variant="modal"
          user={user}
          initialError={cloudError}
          onGoogleSignIn={handleGoogleSignIn}
          onGoogleRedirectSignIn={
            !isRunningInIframe() && !isIosOrIpadOs() ? handleGoogleRedirectSignIn : undefined
          }
          onAuthSuccess={handleAuthSuccess}
          onSignOut={handleSignOut}
          onOpenShareQr={() => setIsShareQrOpen(true)}
          onClose={() => setIsAuthModalOpen(false)}
        />
      )}

      {/* Firebase Storage Audit & Cleanup Modal */}
      <FirebaseCleanupModal
        isOpen={isCleanupModalOpen}
        onClose={() => setIsCleanupModalOpen(false)}
        records={liveRecords}
        cloudRecords={cloudRecords}
        cloudDocBytesById={cloudDocBytesById}
        unsyncedLocalCount={unsyncedLocalRecords.length}
        unsyncedLocalIds={unsyncedLocalIdsRef.current}
        currentUid={isVerifiedCloudUser ? user?.uid : null}
        currentEmail={isVerifiedCloudUser ? user?.email : null}
        capacityStatus={isVerifiedCloudUser ? firebaseCapacityStatus : undefined}
        isPullingCloud={isPullingCloud || (isVerifiedCloudUser && isLoadingRecords)}
        onRefreshFromCloud={() => handlePullFromCloud()}
        onBatchDeleteRecords={handleBatchDeleteRecords}
        onCompactCloudRecords={handleCompactCloudRecords}
        onLocalCacheCleared={(msg) => showNotice('success', msg)}
      />

      {/* Share QR Code Modal */}
      <ShareQrModal
        isOpen={isShareQrOpen}
        onClose={() => setIsShareQrOpen(false)}
        onNotify={showNotice}
      />

      {/* Printer Connection & Print Center Modal */}
      <PrinterModal
        isOpen={isPrinterModalOpen}
        onClose={() => setIsPrinterModalOpen(false)}
        evaluation={currentForm}
        settings={printerSettings}
        onChangeSettings={handleUpdatePrinterSettings}
        onTriggerPrint={(mode) => triggerHospitalPrint(mode)}
        onDownloadPrintable={(mode) => handleDownloadPrintableSheet(mode)}
        onNotify={showNotice}
      />

      {/* Blocked Print Dialog Recovery Modal (when embedded preview iframe / LINE blocks window.print) */}
      {blockedPrintFallback && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ตัวช่วยสั่งพิมพ์ออกเครื่องพิมพ์"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBlockedPrintFallback(null);
          }}
          className="no-print fixed inset-0 z-50 bg-[#243040]/45 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="bg-white border border-prose-200 rounded-2xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="h-[3px] w-full pastel-top-ribbon" aria-hidden="true" />
            <div className="px-5 py-4 border-b border-pborder bg-prose-50/70 flex items-start justify-between gap-3">
              <div className="space-y-0.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-prose-800">
                  <Printer className="w-4 h-4 text-prose-600" />
                  เบราว์เซอร์หน้าต่างนี้บล็อกการเปิดหน้าต่างเครื่องพิมพ์
                </div>
                <h2 className="text-sm font-bold text-[#243040]">
                  เลือกวิธีสั่งพิมพ์เอกสาร A4 ทันที
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setBlockedPrintFallback(null)}
                aria-label="ปิดหน้าต่างช่วยพิมพ์"
                className="p-1 text-slate-400 hover:text-prose-800 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs text-slate-700">
              <p className="leading-relaxed">
                {blockedPrintFallback.reason === 'in_app_browser'
                  ? 'เบราว์เซอร์ภายในแอปแชต (เช่น LINE / Facebook) ไม่อนุญาตให้สั่งพิมพ์ออกเครื่องพิมพ์โดยตรง กรุณาเปิดผ่าน Chrome / Safari หรือดาวน์โหลดไฟล์พร้อมพิมพ์ด้านล่างครับ'
                  : blockedPrintFallback.reason === 'iframe_sandbox'
                    ? 'หน้าต่าง Preview แบบฝังกรอบถูกจำกัดสิทธิ์การเรียกหน้าต่างเครื่องพิมพ์ของระบบ (OS Print Dialog) — คุณสามารถพิมพ์ได้ทันทีด้วย 2 วิธีด้านล่างครับ'
                    : 'เบราว์เซอร์ไม่สามารถเปิดหน้าต่างเครื่องพิมพ์อัตโนมัติได้ — คุณสามารถดาวน์โหลดไฟล์พร้อมพิมพ์ A4 หรือกด Ctrl+P (Cmd+P) เพื่อพิมพ์ได้ทันที'}
              </p>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    downloadPrintableHtmlFile(
                      blockedPrintFallback.html,
                      blockedPrintFallback.fileName,
                    );
                    showNotice(
                      'success',
                      'ดาวน์โหลดไฟล์พร้อมพิมพ์ A4 แล้ว — ดับเบิลคลิกเปิดไฟล์เพื่อสั่งพิมพ์ออกเครื่องพิมพ์ทันที',
                    );
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-prose-600 rounded-xl hover:bg-prose-700 transition-colors shadow-xs"
                >
                  <Download className="w-4 h-4" />
                  1. ดาวน์โหลดไฟล์พร้อมพิมพ์ A4 (เปิดแล้วพิมพ์ได้ทันที)
                </button>

                <a
                  href={PUBLISHED_APP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-pblue-800 bg-pblue-50 border border-pblue-300 rounded-xl hover:bg-pblue-100 transition-colors"
                >
                  <ExternalLink className="w-4 h-4 text-pblue-600" />
                  2. เปิดแอปในเบราว์เซอร์เต็มจอ (เชื่อมเครื่องพิมพ์ตรง)
                </a>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-pborder text-[11px] text-slate-500">
                <span>ไฟล์: {blockedPrintFallback.fileName}</span>
                <button
                  type="button"
                  onClick={() => setBlockedPrintFallback(null)}
                  className="font-semibold text-slate-600 hover:text-prose-800"
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`no-print fixed bottom-5 right-5 z-50 max-w-md flex items-start gap-2.5 px-4 py-3 rounded-xl border text-xs font-medium shadow-lg ${
            notice.type === 'error'
              ? 'bg-prose-50 border-prose-300 text-prose-800'
              : 'bg-pgreen-50 border-pgreen-300 text-pgreen-800'
          }`}
        >
          {notice.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-prose-600 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-pgreen-600 shrink-0 mt-0.5" />
          )}
          <span className="leading-relaxed">{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="ปิดการแจ้งเตือน"
            className={`p-0.5 rounded shrink-0 ${
              notice.type === 'error'
                ? 'text-prose-600 hover:text-prose-800'
                : 'text-pgreen-600 hover:text-pgreen-800'
            }`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
