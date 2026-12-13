import {
  compactEvaluationForFirestore,
  computeClinicalSummary,
  estimateEvaluationPayloadBytes,
  getTodayIsoDate,
  isPostOpVisited,
  isPreOpVisited,
  isSampleEvaluationRecord,
  isSurgeryCancelled,
  PreAnestheticEvaluation,
  sanitizeEvaluationForFirestore,
} from '../types/evaluation';

export const ADMIN_EMAIL_LOWER = 'wachirapornkun@gmail.com';

export type CleanupCandidateReason =
  | 'test_or_sample'
  | 'empty_draft'
  | 'duplicate'
  | 'cancelled'
  | 'old_archive';

export interface CleanupCandidateItem {
  record: PreAnestheticEvaluation;
  reasons: CleanupCandidateReason[];
  primaryReason: CleanupCandidateReason;
  reasonDetail: string;
  estimatedBytes: number;
  canDeleteFromCloud: boolean;
  isCloudRecord: boolean;
  completenessPercent: number;
  duplicateKeptSummary?: string;
}

export interface LocalStorageKeySummary {
  key: string;
  bytes: number;
  category: 'records_cache' | 'sync_meta' | 'legacy_flag' | 'user_prefs' | 'other';
  safeToClear: boolean;
  label: string;
}

export interface LocalStorageAuditSummary {
  totalBytes: number;
  bphBytes: number;
  clearableBytes: number;
  keys: LocalStorageKeySummary[];
}

export interface FirebaseStorageAuditReport {
  totalRecords: number;
  cloudRecordsCount: number;
  localOnlyRecordsCount: number;
  unsyncedLocalCount: number;
  actualCloudBytes: number;
  projectedCompactBytes: number;
  compactSavingsBytes: number;
  compactableRecordIds: string[];
  statusCounts: {
    draft: number;
    evaluated: number;
    postOpCompleted: number;
    locked: number;
    cancelled: number;
  };
  candidates: CleanupCandidateItem[];
  countsByReason: Record<CleanupCandidateReason, number>;
  largestRecords: {
    record: PreAnestheticEvaluation;
    bytes: number;
    compactBytes: number;
  }[];
  localStorageAudit: LocalStorageAuditSummary;
}

export function isFirebaseAdminEmail(email?: string | null): boolean {
  return (email ?? '').trim().toLowerCase() === ADMIN_EMAIL_LOWER;
}

export function canUserDeleteCloudRecord(
  record: PreAnestheticEvaluation,
  currentUid?: string | null,
  currentEmail?: string | null,
): boolean {
  if (isFirebaseAdminEmail(currentEmail)) return true;
  if (!currentUid) return false;
  return (record.ownerId || '').trim() === currentUid;
}

export function formatBytesReadable(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb >= 100 ? kb.toFixed(0) : kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

function getIsoMonthsAgo(todayIso: string, months: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayIso);
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 - months, Number(m[3])));
  return dt.toISOString().slice(0, 10);
}

function isLikelyTestRecord(record: PreAnestheticEvaluation): boolean {
  if (isSampleEvaluationRecord(record)) return true;
  const name = (record.patientName || '').trim().toLowerCase();
  const hn = (record.hn || '').trim().toLowerCase();
  const testNameRe = /^(ทดสอบ|test\b|demo\b|sample\b|ตัวอย่าง|aaa+|xxx+|zzz+|asdf)/i;
  const testHnRe = /^(test|demo|0{6,}|123456+)$/i;
  return testNameRe.test(name) || testHnRe.test(hn);
}

function isAbandonedEmptyDraft(record: PreAnestheticEvaluation): boolean {
  if (isPreOpVisited(record) || isPostOpVisited(record) || isSurgeryCancelled(record)) {
    return false;
  }
  const fd = record.formData;
  const hasClinical = Boolean(
    record.diagnosis?.trim() ||
      record.operation?.trim() ||
      record.asaClass ||
      fd?.history?.presentIllness?.trim() ||
      fd?.history?.pastIllness?.trim() ||
      fd?.history?.medication?.trim() ||
      fd?.physicalExam?.bw?.trim() ||
      fd?.physicalExam?.bp?.trim() ||
      fd?.laboratory?.hb?.trim() ||
      fd?.laboratory?.hct?.trim() ||
      fd?.laboratory?.cr?.trim() ||
      fd?.anestheticPlan?.gaSelected ||
      fd?.anestheticPlan?.raSelected ||
      fd?.anestheticPlan?.macSelected ||
      (fd?.premedication?.items || []).some((x) => x.trim()) ||
      (fd?.problemList || []).some((x) => x.trim()),
  );
  return !hasClinical;
}

function scoreRecordCompletenessForDedup(record: PreAnestheticEvaluation): number {
  const summary = computeClinicalSummary(record);
  let score = summary.completenessPercent;
  if (isPreOpVisited(record)) score += 40;
  if (isPostOpVisited(record)) score += 60;
  if (record.status === 'locked') score += 100;
  else if (record.status === 'post_op_completed') score += 50;
  else if (record.status === 'evaluated') score += 20;
  if (record.hn?.trim()) score += 10;
  if (record.an?.trim()) score += 5;
  return score;
}

export function auditLocalStorageFootprint(): LocalStorageAuditSummary {
  const empty: LocalStorageAuditSummary = {
    totalBytes: 0,
    bphBytes: 0,
    clearableBytes: 0,
    keys: [],
  };
  if (typeof window === 'undefined' || !window.localStorage) return empty;

  const describeKey = (
    key: string,
  ): Pick<LocalStorageKeySummary, 'category' | 'safeToClear' | 'label'> => {
    if (key === 'bph_local_evaluations_v1') {
      return {
        category: 'records_cache',
        safeToClear: false,
        label: 'แคชทะเบียนผู้ป่วยออฟไลน์ในเครื่อง',
      };
    }
    if (key === 'bph_active_draft_v1') {
      return {
        category: 'records_cache',
        safeToClear: false,
        label: 'แบบฟอร์มที่กำลังกรอกค้างไว้',
      };
    }
    if (key === 'bph_unsynced_local_ids_v1') {
      return {
        category: 'sync_meta',
        safeToClear: false,
        label: 'รายการที่รอซิงค์ขึ้น Cloud',
      };
    }
    if (key === 'bph_synced_cloud_ids_v1') {
      return {
        category: 'sync_meta',
        safeToClear: true,
        label: 'ดัชนีรหัสเอกสาร Cloud (สร้างใหม่ได้อัตโนมัติ)',
      };
    }
    if (
      key === 'bph_active_draft_dirty_v1' ||
      key.startsWith('bph_med_other_') ||
      key.startsWith('bph_med_thyroid_')
    ) {
      return {
        category: 'legacy_flag',
        safeToClear: true,
        label: 'ธงอัปเกรดข้อมูลเก่า / สถานะชั่วคราว',
      };
    }
    if (key.startsWith('bph_')) {
      return {
        category: 'user_prefs',
        safeToClear: false,
        label: 'การตั้งค่าหน้าจอ / รายชื่อหอผู้ป่วย / แพทย์ / ยา / เครื่องพิมพ์',
      };
    }
    return {
      category: 'other',
      safeToClear: false,
      label: 'ข้อมูลอื่นของเบราว์เซอร์',
    };
  };

  let totalBytes = 0;
  let bphBytes = 0;
  let clearableBytes = 0;
  const keys: LocalStorageKeySummary[] = [];

  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const val = window.localStorage.getItem(key) ?? '';
      const bytes = (key.length + val.length) * 2; // UTF-16 storage estimate in browser
      totalBytes += bytes;
      if (key.startsWith('bph_')) {
        bphBytes += bytes;
        const meta = describeKey(key);
        if (meta.safeToClear) clearableBytes += bytes;
        keys.push({
          key,
          bytes,
          ...meta,
        });
      }
    }
  } catch {
    return empty;
  }

  keys.sort((a, b) => b.bytes - a.bytes);
  return {
    totalBytes,
    bphBytes,
    clearableBytes,
    keys,
  };
}

export function clearSafeLocalStorageCacheKeys(options?: {
  alsoPruneSyncedLocalCache?: boolean;
  isCloudSignedIn?: boolean;
  unsyncedIds?: Set<string>;
}): { clearedCount: number; freedBytes: number } {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { clearedCount: 0, freedBytes: 0 };
  }

  let clearedCount = 0;
  let freedBytes = 0;
  const keysToInspect: string[] = [];
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const k = window.localStorage.key(i);
    if (k && k.startsWith('bph_')) keysToInspect.push(k);
  }

  const audit = auditLocalStorageFootprint();
  for (const item of audit.keys) {
    if (!item.safeToClear) continue;
    try {
      window.localStorage.removeItem(item.key);
      clearedCount += 1;
      freedBytes += item.bytes;
    } catch {
      // ignore storage error
    }
  }

  if (options?.alsoPruneSyncedLocalCache && options.isCloudSignedIn) {
    try {
      const raw = window.localStorage.getItem('bph_local_evaluations_v1');
      if (raw) {
        const prevBytes = ('bph_local_evaluations_v1'.length + raw.length) * 2;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const unsynced = options.unsyncedIds ?? new Set<string>();
          const keptOnlyUnsynced = parsed.filter(
            (r: { id?: string }) => typeof r?.id === 'string' && unsynced.has(r.id),
          );
          if (keptOnlyUnsynced.length === 0) {
            window.localStorage.removeItem('bph_local_evaluations_v1');
            clearedCount += 1;
            freedBytes += prevBytes;
          } else {
            const nextJson = JSON.stringify(keptOnlyUnsynced);
            const nextBytes = ('bph_local_evaluations_v1'.length + nextJson.length) * 2;
            if (nextBytes < prevBytes) {
              window.localStorage.setItem('bph_local_evaluations_v1', nextJson);
              freedBytes += prevBytes - nextBytes;
            }
          }
        }
      }
    } catch {
      // ignore storage error
    }
  }

  return { clearedCount, freedBytes };
}

export function buildFirebaseStorageAuditReport(params: {
  records: PreAnestheticEvaluation[];
  cloudRecordIds: Set<string>;
  cloudDocBytesById: Record<string, number>;
  unsyncedLocalCount: number;
  currentUid?: string | null;
  currentEmail?: string | null;
  archiveMonths?: number;
}): FirebaseStorageAuditReport {
  const {
    records,
    cloudRecordIds,
    cloudDocBytesById,
    unsyncedLocalCount,
    currentUid,
    currentEmail,
    archiveMonths = 6,
  } = params;

  const today = getTodayIsoDate();
  const archiveCutoffIso = archiveMonths > 0 ? getIsoMonthsAgo(today, archiveMonths) : '';
  const isAdmin = isFirebaseAdminEmail(currentEmail);

  let actualCloudBytes = 0;
  let projectedCompactBytes = 0;
  const compactableRecordIds: string[] = [];

  const statusCounts = {
    draft: 0,
    evaluated: 0,
    postOpCompleted: 0,
    locked: 0,
    cancelled: 0,
  };

  const sizeEntries: {
    record: PreAnestheticEvaluation;
    bytes: number;
    compactBytes: number;
  }[] = [];

  // Precompute duplicate groups by (hn + dateOfOperation) or (patientName + dateOfOperation)
  const dupGroups = new Map<string, PreAnestheticEvaluation[]>();
  for (const r of records) {
    const opDate = (r.dateOfOperation || '').trim();
    if (!opDate) continue;
    const hnKey = (r.hn || '').replace(/[\s-]/g, '').toLowerCase();
    const nameKey = (r.patientName || '').trim().toLowerCase();
    const sig = hnKey ? `hn:${hnKey}|${opDate}` : nameKey ? `name:${nameKey}|${opDate}` : '';
    if (!sig) continue;
    const list = dupGroups.get(sig);
    if (list) list.push(r);
    else dupGroups.set(sig, [r]);
  }

  const duplicateToKeptMap = new Map<string, string>();
  for (const group of dupGroups.values()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => {
      const scoreDiff = scoreRecordCompletenessForDedup(b) - scoreRecordCompletenessForDedup(a);
      if (scoreDiff !== 0) return scoreDiff;
      return (b.id || '').localeCompare(a.id || '');
    });
    const kept = sorted[0];
    const keptSummary = `${kept.patientName || kept.hn} (สมบูรณ์ ${computeClinicalSummary(kept).completenessPercent}%)`;
    for (let i = 1; i < sorted.length; i += 1) {
      duplicateToKeptMap.set(sorted[i].id, keptSummary);
    }
  }

  const candidates: CleanupCandidateItem[] = [];
  const countsByReason: Record<CleanupCandidateReason, number> = {
    test_or_sample: 0,
    empty_draft: 0,
    duplicate: 0,
    cancelled: 0,
    old_archive: 0,
  };

  for (const r of records) {
    const isCloud = cloudRecordIds.has(r.id);
    const fullBytesFallback = estimateEvaluationPayloadBytes(
      sanitizeEvaluationForFirestore(r, r.ownerId || 'local'),
    );
    const actualBytes =
      typeof cloudDocBytesById[r.id] === 'number' ? cloudDocBytesById[r.id] : fullBytesFallback;
    const compactBytes = estimateEvaluationPayloadBytes(compactEvaluationForFirestore(r));

    if (isCloud) {
      actualCloudBytes += actualBytes;
      projectedCompactBytes += compactBytes;
      const canCompactThis = r.status !== 'locked' || isAdmin;
      if (canCompactThis && actualBytes - compactBytes >= 512) {
        compactableRecordIds.push(r.id);
      }
    }

    sizeEntries.push({ record: r, bytes: actualBytes, compactBytes });

    if (isSurgeryCancelled(r)) statusCounts.cancelled += 1;
    else if (r.status === 'locked') statusCounts.locked += 1;
    else if (r.status === 'post_op_completed') statusCounts.postOpCompleted += 1;
    else if (r.status === 'evaluated') statusCounts.evaluated += 1;
    else statusCounts.draft += 1;

    const reasons: CleanupCandidateReason[] = [];
    const details: string[] = [];

    if (isLikelyTestRecord(r)) {
      reasons.push('test_or_sample');
      details.push('ข้อมูลทดสอบ/เคสตัวอย่าง');
    }
    if (duplicateToKeptMap.has(r.id)) {
      reasons.push('duplicate');
      details.push(`รายการซ้ำกับ: ${duplicateToKeptMap.get(r.id)}`);
    }
    if (isAbandonedEmptyDraft(r)) {
      reasons.push('empty_draft');
      details.push('แบบร่างว่าง (ยังไม่ได้กรอกข้อมูลทางคลินิก)');
    }
    if (isSurgeryCancelled(r)) {
      reasons.push('cancelled');
      details.push('เคสยกเลิกผ่าตัด');
    }
    const refDate = (r.dateOfOperation || r.dateOfVisit || '').trim();
    if (archiveCutoffIso && refDate && refDate < archiveCutoffIso) {
      reasons.push('old_archive');
      details.push(`ข้อมูลเก่ากว่า ${archiveMonths} เดือน (${refDate})`);
    }

    if (reasons.length > 0) {
      for (const reason of reasons) {
        countsByReason[reason] += 1;
      }
      const primaryReason = reasons[0];
      candidates.push({
        record: r,
        reasons,
        primaryReason,
        reasonDetail: details.join(' · '),
        estimatedBytes: actualBytes,
        canDeleteFromCloud: !isCloud || canUserDeleteCloudRecord(r, currentUid, currentEmail),
        isCloudRecord: isCloud,
        completenessPercent: computeClinicalSummary(r).completenessPercent,
        duplicateKeptSummary: duplicateToKeptMap.get(r.id),
      });
    }
  }

  sizeEntries.sort((a, b) => b.bytes - a.bytes);

  return {
    totalRecords: records.length,
    cloudRecordsCount: Array.from(cloudRecordIds).filter((id) =>
      records.some((r) => r.id === id),
    ).length,
    localOnlyRecordsCount: records.filter((r) => !cloudRecordIds.has(r.id)).length,
    unsyncedLocalCount,
    actualCloudBytes,
    projectedCompactBytes,
    compactSavingsBytes: Math.max(0, actualCloudBytes - projectedCompactBytes),
    compactableRecordIds,
    statusCounts,
    candidates,
    countsByReason,
    largestRecords: sizeEntries.slice(0, 8),
    localStorageAudit: auditLocalStorageFootprint(),
  };
}

export const CLOUD_QUERY_LIMIT_DEFAULT = 2500;
export const FREE_DAILY_READ_UNITS = 50000;
export const FREE_STORAGE_BYTES = 1024 * 1024 * 1024; // 1 GiB

export type FirebaseCapacityLevel = 'ok' | 'warning' | 'critical';
export type FirebaseCapacityTrigger = 'query_limit' | 'read_quota' | 'storage_bytes';

export interface FirebaseCapacityStatus {
  level: FirebaseCapacityLevel;
  cloudCount: number;
  queryLimit: number;
  countRatio: number;
  countPercent: number;
  totalCloudBytes: number;
  storageRatio: number;
  storagePercent: number;
  readUnitsPerLoad: number;
  maxFullLoadsPerDay: number;
  triggers: FirebaseCapacityTrigger[];
  headline: string;
  detailText: string;
}

export function evaluateFirebaseCapacityStatus(params: {
  cloudRecords: PreAnestheticEvaluation[];
  cloudDocBytesById: Record<string, number>;
  queryLimit?: number;
}): FirebaseCapacityStatus {
  const {
    cloudRecords,
    cloudDocBytesById,
    queryLimit = CLOUD_QUERY_LIMIT_DEFAULT,
  } = params;

  const cloudCount = cloudRecords.length;
  let totalCloudBytes = 0;
  let readUnitsPerLoad = 0;

  for (const r of cloudRecords) {
    const measured = cloudDocBytesById[r.id];
    const bytes =
      typeof measured === 'number' && measured > 0
        ? measured
        : estimateEvaluationPayloadBytes(
            sanitizeEvaluationForFirestore(r, r.ownerId || 'local'),
          );
    totalCloudBytes += bytes;
    readUnitsPerLoad += Math.max(1, Math.ceil(bytes / 4096));
  }

  const countRatio = queryLimit > 0 ? cloudCount / queryLimit : 0;
  const countPercent = Math.min(100, Math.round(countRatio * 1000) / 10);
  const storageRatio = totalCloudBytes / FREE_STORAGE_BYTES;
  const storagePercent = Math.min(100, Math.round(storageRatio * 1000) / 10);
  const maxFullLoadsPerDay =
    readUnitsPerLoad > 0
      ? Math.floor(FREE_DAILY_READ_UNITS / readUnitsPerLoad)
      : FREE_DAILY_READ_UNITS;

  const triggers: FirebaseCapacityTrigger[] = [];
  let level: FirebaseCapacityLevel = 'ok';

  const isCriticalCount = countRatio >= 0.85;
  const isCriticalReads = readUnitsPerLoad >= 10000;
  const isCriticalStorage = storageRatio >= 0.8;

  const isWarningCount = countRatio >= 0.7;
  const isWarningReads = readUnitsPerLoad >= 4000;
  const isWarningStorage = storageRatio >= 0.6;

  if (isCriticalCount || isCriticalReads || isCriticalStorage) {
    level = 'critical';
    if (isCriticalCount) triggers.push('query_limit');
    if (isCriticalReads) triggers.push('read_quota');
    if (isCriticalStorage) triggers.push('storage_bytes');
  } else if (isWarningCount || isWarningReads || isWarningStorage) {
    level = 'warning';
    if (isWarningCount) triggers.push('query_limit');
    if (isWarningReads) triggers.push('read_quota');
    if (isWarningStorage) triggers.push('storage_bytes');
  }

  let headline = 'พื้นที่ Firebase อยู่ในเกณฑ์ปกติ';
  if (level === 'critical') {
    headline = `แจ้งเตือน: ข้อมูลบน Firebase ใกล้เต็มขีดจำกัด (${cloudCount.toLocaleString('th-TH')} / ${queryLimit.toLocaleString('th-TH')} รายการ)`;
  } else if (level === 'warning') {
    headline = `แจ้งเตือน: ปริมาณข้อมูลบน Firebase เริ่มสูง (${cloudCount.toLocaleString('th-TH')} / ${queryLimit.toLocaleString('th-TH')} รายการ)`;
  }

  const parts: string[] = [
    `ใช้งาน ${cloudCount.toLocaleString('th-TH')} / ${queryLimit.toLocaleString('th-TH')} รายการ (${countPercent}%)`,
    `ขนาดรวม ${formatBytesReadable(totalCloudBytes)}`,
  ];
  if (readUnitsPerLoad > 0) {
    parts.push(
      `โหลดเต็ม 1 ครั้งใช้ ~${readUnitsPerLoad.toLocaleString('th-TH')} Read Units (เปิดใหม่ได้ ~${maxFullLoadsPerDay.toLocaleString('th-TH')} ครั้ง/วัน)`,
    );
  }
  const detailText =
    level === 'ok'
      ? parts.join(' · ')
      : `${parts.join(' · ')} — แนะนำให้สำรองไฟล์ (.json) และลบข้อมูลเก่าตามช่วงเวลา`;

  return {
    level,
    cloudCount,
    queryLimit,
    countRatio,
    countPercent,
    totalCloudBytes,
    storageRatio,
    storagePercent,
    readUnitsPerLoad,
    maxFullLoadsPerDay,
    triggers,
    headline,
    detailText,
  };
}

export type DeletionPeriodMode = 'older_than_months' | 'custom_range';
export type DeletionDateField = 'op_or_visit' | 'operation' | 'visit';
export type DeletionStatusScope = 'all' | 'completed_or_cancelled' | 'draft_or_incomplete';

export interface DateRangeDeletionMatch {
  allMatched: PreAnestheticEvaluation[];
  deletableMatched: PreAnestheticEvaluation[];
  skippedUnauthorizedCount: number;
  totalBytes: number;
  deletableBytes: number;
  cutoffIso: string;
}

export function filterRecordsByDeletionCriteria(params: {
  records: PreAnestheticEvaluation[];
  cloudRecordIds: Set<string>;
  cloudDocBytesById: Record<string, number>;
  mode: DeletionPeriodMode;
  monthsAgo?: number;
  dateFrom?: string;
  dateTo?: string;
  dateField?: DeletionDateField;
  statusScope?: DeletionStatusScope;
  currentUid?: string | null;
  currentEmail?: string | null;
  todayIso?: string;
}): DateRangeDeletionMatch {
  const {
    records,
    cloudRecordIds,
    cloudDocBytesById,
    mode,
    monthsAgo = 6,
    dateFrom = '',
    dateTo = '',
    dateField = 'op_or_visit',
    statusScope = 'all',
    currentUid,
    currentEmail,
    todayIso = getTodayIsoDate(),
  } = params;

  const cutoffIso =
    mode === 'older_than_months' && monthsAgo > 0
      ? getIsoMonthsAgo(todayIso, monthsAgo)
      : '';

  const rawStart = dateFrom.trim();
  const rawEnd = dateTo.trim();
  const hasCustomBounds = Boolean(rawStart || rawEnd);
  const startBound = rawStart && rawEnd && rawStart > rawEnd ? rawEnd : rawStart;
  const endBound = rawStart && rawEnd && rawStart > rawEnd ? rawStart : rawEnd;

  const allMatched: PreAnestheticEvaluation[] = [];
  const deletableMatched: PreAnestheticEvaluation[] = [];
  let skippedUnauthorizedCount = 0;
  let totalBytes = 0;
  let deletableBytes = 0;

  for (const r of records) {
    const targetDate =
      dateField === 'operation'
        ? (r.dateOfOperation || '').trim()
        : dateField === 'visit'
          ? (r.dateOfVisit || '').trim()
          : (r.dateOfOperation || r.dateOfVisit || '').trim();

    if (!targetDate) continue;

    let dateMatched = false;
    if (mode === 'older_than_months') {
      dateMatched = Boolean(cutoffIso && targetDate < cutoffIso);
    } else if (hasCustomBounds) {
      dateMatched =
        (!startBound || targetDate >= startBound) &&
        (!endBound || targetDate <= endBound);
    }
    if (!dateMatched) continue;

    if (statusScope === 'completed_or_cancelled') {
      const isDoneOrCancelled =
        isSurgeryCancelled(r) ||
        r.status === 'locked' ||
        r.status === 'post_op_completed' ||
        isPostOpVisited(r);
      if (!isDoneOrCancelled) continue;
    } else if (statusScope === 'draft_or_incomplete') {
      const isDraftOrIncomplete =
        !isSurgeryCancelled(r) && !isPreOpVisited(r) && !isPostOpVisited(r);
      if (!isDraftOrIncomplete) continue;
    }

    const measured = cloudDocBytesById[r.id];
    const bytes =
      typeof measured === 'number' && measured > 0
        ? measured
        : estimateEvaluationPayloadBytes(
            sanitizeEvaluationForFirestore(r, r.ownerId || 'local'),
          );

    allMatched.push(r);
    totalBytes += bytes;

    const isCloud = cloudRecordIds.has(r.id);
    const canDelete = !isCloud || canUserDeleteCloudRecord(r, currentUid, currentEmail);
    if (canDelete) {
      deletableMatched.push(r);
      deletableBytes += bytes;
    } else {
      skippedUnauthorizedCount += 1;
    }
  }

  allMatched.sort((a, b) =>
    (a.dateOfOperation || a.dateOfVisit || '').localeCompare(
      b.dateOfOperation || b.dateOfVisit || '',
    ),
  );
  deletableMatched.sort((a, b) =>
    (a.dateOfOperation || a.dateOfVisit || '').localeCompare(
      b.dateOfOperation || b.dateOfVisit || '',
    ),
  );

  return {
    allMatched,
    deletableMatched,
    skippedUnauthorizedCount,
    totalBytes,
    deletableBytes,
    cutoffIso,
  };
}
