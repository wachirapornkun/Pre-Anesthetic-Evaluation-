import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  HardDrive,
  Minimize2,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatShortThaiDate,
  PreAnestheticEvaluation,
} from '../types/evaluation';
import { exportAllEvaluationsJson } from '../utils/exportReports';
import {
  buildFirebaseStorageAuditReport,
  CleanupCandidateReason,
  clearSafeLocalStorageCacheKeys,
  evaluateFirebaseCapacityStatus,
  FirebaseCapacityStatus,
  formatBytesReadable,
  isFirebaseAdminEmail,
} from '../utils/firebaseAudit';
import { DateRangeCleanupBar } from './DateRangeCleanupBar';

interface FirebaseCleanupModalProps {
  isOpen: boolean;
  onClose: () => void;
  records: PreAnestheticEvaluation[];
  cloudRecords: PreAnestheticEvaluation[];
  cloudDocBytesById: Record<string, number>;
  unsyncedLocalCount: number;
  unsyncedLocalIds?: Set<string>;
  currentUid?: string | null;
  currentEmail?: string | null;
  capacityStatus?: FirebaseCapacityStatus;
  isPullingCloud?: boolean;
  onRefreshFromCloud?: () => Promise<void> | void;
  onBatchDeleteRecords: (
    recordIds: string[],
  ) => Promise<{ deletedCount: number; skippedCount: number; errorCount: number }>;
  onCompactCloudRecords: (
    recordIds: string[],
  ) => Promise<{ compactedCount: number; errorCount: number }>;
  onLocalCacheCleared?: (message: string) => void;
}

type CandidateFilterTab = 'all' | CleanupCandidateReason;

const REASON_LABELS: Record<CleanupCandidateReason, { title: string; badgeClass: string }> = {
  test_or_sample: {
    title: 'ข้อมูลทดสอบ / ตัวอย่าง',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
  },
  empty_draft: {
    title: 'แบบร่างว่าง (ยังไม่กรอก)',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  duplicate: {
    title: 'ข้อมูลซ้ำซ้อน',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  cancelled: {
    title: 'เคสยกเลิกผ่าตัด',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  old_archive: {
    title: 'เคสเก่าย้อนหลัง',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
};

export function FirebaseCleanupModal({
  isOpen,
  onClose,
  records,
  cloudRecords,
  cloudDocBytesById,
  unsyncedLocalCount,
  unsyncedLocalIds,
  currentUid,
  currentEmail,
  capacityStatus: capacityStatusProp,
  isPullingCloud = false,
  onRefreshFromCloud,
  onBatchDeleteRecords,
  onCompactCloudRecords,
  onLocalCacheCleared,
}: FirebaseCleanupModalProps) {
  const [archiveMonths, setArchiveMonths] = useState<number>(6);
  const [activeFilter, setActiveFilter] = useState<CandidateFilterTab>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [isDeletingBatch, setIsDeletingBatch] = useState(false);
  const [isCompacting, setIsCompacting] = useState(false);
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [localRefreshNonce, setLocalRefreshNonce] = useState(0);
  const [actionSummary, setActionSummary] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const cloudRecordIds = useMemo(
    () => new Set(cloudRecords.map((r) => r.id)),
    [cloudRecords],
  );

  const report = useMemo(() => {
    void localRefreshNonce;
    return buildFirebaseStorageAuditReport({
      records,
      cloudRecordIds,
      cloudDocBytesById,
      unsyncedLocalCount,
      currentUid,
      currentEmail,
      archiveMonths,
    });
  }, [
    records,
    cloudRecordIds,
    cloudDocBytesById,
    unsyncedLocalCount,
    currentUid,
    currentEmail,
    archiveMonths,
    localRefreshNonce,
  ]);

  const resolvedCapacity = useMemo(
    () =>
      capacityStatusProp ??
      evaluateFirebaseCapacityStatus({
        cloudRecords,
        cloudDocBytesById,
      }),
    [capacityStatusProp, cloudRecords, cloudDocBytesById],
  );

  useEffect(() => {
    if (!isOpen) {
      setSelectedIds(new Set());
      setConfirmingDelete(false);
      setActionSummary(null);
    }
  }, [isOpen]);

  // Prune any selected IDs that no longer exist in current candidates
  useEffect(() => {
    const validIds = new Set(
      report.candidates.filter((c) => c.canDeleteFromCloud).map((c) => c.record.id),
    );
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [report.candidates]);

  const visibleCandidates = useMemo(() => {
    if (activeFilter === 'all') return report.candidates;
    return report.candidates.filter((c) => c.reasons.includes(activeFilter));
  }, [report.candidates, activeFilter]);

  const selectableVisibleIds = useMemo(
    () =>
      visibleCandidates
        .filter((c) => c.canDeleteFromCloud)
        .map((c) => c.record.id),
    [visibleCandidates],
  );

  const selectedRecords = useMemo(
    () =>
      report.candidates
        .filter((c) => selectedIds.has(c.record.id))
        .map((c) => c.record),
    [report.candidates, selectedIds],
  );

  const selectedBytes = useMemo(
    () =>
      report.candidates
        .filter((c) => selectedIds.has(c.record.id))
        .reduce((sum, c) => sum + c.estimatedBytes, 0),
    [report.candidates, selectedIds],
  );

  if (!isOpen) return null;

  const isAdmin = isFirebaseAdminEmail(currentEmail);
  const compactPercentSaved =
    report.actualCloudBytes > 0
      ? Math.round((report.compactSavingsBytes / report.actualCloudBytes) * 100)
      : 0;
  const avgDocBytes =
    report.cloudRecordsCount > 0
      ? Math.round(report.actualCloudBytes / report.cloudRecordsCount)
      : 0;

  const toggleOne = (id: string) => {
    setConfirmingDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectByReason = (reason: CleanupCandidateReason) => {
    setConfirmingDelete(false);
    const matchingIds = report.candidates
      .filter((c) => c.reasons.includes(reason) && c.canDeleteFromCloud)
      .map((c) => c.record.id);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      matchingIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setConfirmingDelete(false);
    const allSelected =
      selectableVisibleIds.length > 0 &&
      selectableVisibleIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        selectableVisibleIds.forEach((id) => next.delete(id));
      } else {
        selectableVisibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleConfirmBatchDelete = async () => {
    if (selectedIds.size === 0 || isDeletingBatch) return;
    setIsDeletingBatch(true);
    setActionSummary(null);
    try {
      const targetIds = Array.from(selectedIds);
      const res = await onBatchDeleteRecords(targetIds);
      setSelectedIds(new Set());
      setConfirmingDelete(false);
      setLocalRefreshNonce((n) => n + 1);
      if (res.deletedCount > 0) {
        setActionSummary({
          type: 'success',
          text: `ลบข้อมูลเรียบร้อย ${res.deletedCount} รายการ (คืนพื้นที่ประมาณ ${formatBytesReadable(selectedBytes)})${
            res.skippedCount > 0 ? ` · ข้าม ${res.skippedCount} รายการเนื่องจากไม่มีสิทธิ์ลบ` : ''
          }${res.errorCount > 0 ? ` · ลบไม่สำเร็จ ${res.errorCount} รายการ` : ''}`,
        });
      } else {
        setActionSummary({
          type: 'error',
          text: `ไม่สามารถลบรายการที่เลือกได้ (ข้าม ${res.skippedCount}, ผิดพลาด ${res.errorCount})`,
        });
      }
    } finally {
      setIsDeletingBatch(false);
    }
  };

  const handleCompactCloud = async () => {
    if (report.compactableRecordIds.length === 0 || isCompacting) return;
    setIsCompacting(true);
    setActionSummary(null);
    try {
      const res = await onCompactCloudRecords(report.compactableRecordIds);
      setLocalRefreshNonce((n) => n + 1);
      setActionSummary({
        type: res.errorCount === 0 ? 'success' : 'error',
        text: `บีบอัดโครงสร้างเอกสาร Cloud สำเร็จ ${res.compactedCount} รายการ (ลดพื้นที่ได้ประมาณ ${formatBytesReadable(report.compactSavingsBytes)})${
          res.errorCount > 0 ? ` · ไม่สำเร็จ ${res.errorCount} รายการ` : ''
        }`,
      });
    } finally {
      setIsCompacting(false);
    }
  };

  const handleClearBrowserCache = (alsoPruneSynced: boolean) => {
    setIsClearingCache(true);
    try {
      const res = clearSafeLocalStorageCacheKeys({
        alsoPruneSyncedLocalCache: alsoPruneSynced,
        isCloudSignedIn: Boolean(currentUid),
        unsyncedIds: unsyncedLocalIds,
      });
      setLocalRefreshNonce((n) => n + 1);
      const msg =
        res.freedBytes > 0 || res.clearedCount > 0
          ? `ล้างแคชเบราว์เซอร์เรียบร้อย (ลดพื้นที่ในเครื่อง ${formatBytesReadable(res.freedBytes)}) โดยยังคงการตั้งค่าและรายการที่รอซิงค์ไว้ครบถ้วน`
          : 'แคชเบราว์เซอร์สะอาดอยู่แล้ว ไม่มีข้อมูลค้างให้ล้าง';
      setActionSummary({ type: 'success', text: msg });
      onLocalCacheCleared?.(msg);
    } finally {
      setIsClearingCache(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="firebase-cleanup-modal-title"
      className="no-print fixed inset-0 z-50 bg-[#243040]/45 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="h-[3px] w-full pastel-top-ribbon shrink-0" aria-hidden="true" />

        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0 bg-white">
          <div className="flex items-start gap-2.5 min-w-0">
            <Database className="w-5 h-5 text-pblue-700 mt-0.5 shrink-0" />
            <div className="min-w-0">
              <h2
                id="firebase-cleanup-modal-title"
                className="text-sm sm:text-base font-bold text-[#243040]"
              >
                ตรวจสอบสถานะ Firebase และล้างข้อมูลที่ไม่จำเป็น
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {currentEmail ? (
                  <>
                    เชื่อมต่อบัญชี <span className="font-mono font-semibold text-slate-800">{currentEmail}</span>
                    {isAdmin ? ' (สิทธิ์ผู้ดูแลระบบ: จัดการ/ลบได้ทุกรายการ)' : ' (ลบได้เฉพาะรายการที่คุณเป็นผู้สร้าง)'}
                  </>
                ) : (
                  'โหมดออฟไลน์ในเครื่อง — เข้าสู่ระบบ Google เพื่อตรวจสอบและล้างข้อมูลบน Cloud'
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onRefreshFromCloud && currentUid && (
              <button
                type="button"
                disabled={isPullingCloud}
                onClick={() => void onRefreshFromCloud()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-pblue-800 bg-pblue-50 border border-pblue-200 rounded-lg hover:bg-pblue-100 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isPullingCloud ? 'animate-spin' : ''}`} />
                สแกน Cloud ใหม่
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดหน้าต่างตรวจสอบ Firebase"
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 bg-slate-50/50">
          {actionSummary && (
            <div
              role="status"
              className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 ${
                actionSummary.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {actionSummary.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
              )}
              <span className="font-medium">{actionSummary.text}</span>
            </div>
          )}

          {/* Capacity Status & Near-Limit Banner */}
          <div
            className={`rounded-xl border px-4 py-3 space-y-2 ${
              resolvedCapacity.level === 'critical'
                ? 'bg-rose-50 border-rose-300 text-rose-950'
                : resolvedCapacity.level === 'warning'
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold">
                {resolvedCapacity.level !== 'ok' ? (
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 ${
                      resolvedCapacity.level === 'critical' ? 'text-rose-700' : 'text-amber-700'
                    }`}
                  />
                ) : (
                  <Database className="w-4 h-4 shrink-0 text-emerald-700" />
                )}
                <span>{resolvedCapacity.headline}</span>
              </div>
              <span className="text-[11px] font-mono tabular-nums font-semibold">
                {resolvedCapacity.cloudCount.toLocaleString('th-TH')} /{' '}
                {resolvedCapacity.queryLimit.toLocaleString('th-TH')} รายการ ({resolvedCapacity.countPercent}%)
              </span>
            </div>
            <div className="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all ${
                  resolvedCapacity.level === 'critical'
                    ? 'bg-rose-600'
                    : resolvedCapacity.level === 'warning'
                      ? 'bg-amber-500'
                      : 'bg-emerald-600'
                }`}
                style={{ width: `${Math.min(100, Math.max(2, resolvedCapacity.countPercent))}%` }}
              />
            </div>
            <p className="text-[11px] opacity-90 font-mono tabular-nums">
              {resolvedCapacity.detailText}
            </p>
          </div>

          {/* Top Audit Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1">
              <div className="text-[11px] font-semibold text-slate-500">เอกสารทั้งหมดบน Cloud</div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#243040]">
                {report.cloudRecordsCount.toLocaleString('th-TH')} <span className="text-xs font-sans font-normal text-slate-500">รายการ</span>
              </div>
              <div className="text-[11px] text-slate-600 font-mono tabular-nums">
                ขนาดรวม {formatBytesReadable(report.actualCloudBytes)} · เฉลี่ย {formatBytesReadable(avgDocBytes)}/ใบ
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1">
              <div className="text-[11px] font-semibold text-slate-500">สัดส่วนสถานะเคส</div>
              <div className="text-xs text-slate-700 space-y-0.5 font-mono tabular-nums">
                <div>แบบร่าง {report.statusCounts.draft} · Pre-op {report.statusCounts.evaluated}</div>
                <div>Post-op {report.statusCounts.postOpCompleted} · ล็อก {report.statusCounts.locked} · ยกเลิก {report.statusCounts.cancelled}</div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1">
              <div className="text-[11px] font-semibold text-slate-500">ลดขนาดเอกสารที่บวมได้</div>
              <div className="text-xl font-bold font-mono tabular-nums text-pblue-800">
                {formatBytesReadable(report.compactSavingsBytes)}
                {compactPercentSaved > 0 && (
                  <span className="text-xs font-semibold text-emerald-700 ml-1.5">
                    (-{compactPercentSaved}%)
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-600">
                พบ {report.compactableRecordIds.length} เอกสารเดิมที่มีฟิลด์ว่างค้างอยู่
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1">
              <div className="text-[11px] font-semibold text-slate-500">แคชในเบราว์เซอร์ (localStorage)</div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#243040]">
                {formatBytesReadable(report.localStorageAudit.bphBytes)}
              </div>
              <div className="text-[11px] text-slate-600">
                ในเครื่องยังไม่ซิงค์ {report.unsyncedLocalCount} ราย · ล้างได้ทันที {formatBytesReadable(report.localStorageAudit.clearableBytes)}
              </div>
            </div>
          </div>

          {/* Optimization Actions Bar: Compact Cloud Docs + Clean Browser Cache */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col justify-between gap-2.5">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#243040]">
                  <Minimize2 className="w-4 h-4 text-pblue-700 shrink-0" />
                  บีบอัดโครงสร้างเอกสาร Cloud เดิม (ไม่ลบข้อมูลผู้ป่วย)
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  เอกสารเก่าที่บันทึกก่อนการปรับปรุงจะมีช่องว่างเปล่าจำนวนมากถูกเก็บติดไปด้วย การบีบอัดจะตัดเฉพาะช่องว่างที่ไม่ใช้งานออกเพื่อลดขนาด KB/ใบ โดยข้อมูลคลินิกทั้งหมดยังอยู่ครบ 100%
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                <span className="text-[11px] font-mono tabular-nums text-slate-600">
                  {report.compactableRecordIds.length > 0
                    ? `บีบอัดได้ ${report.compactableRecordIds.length} ใบ (เหลือ ${formatBytesReadable(report.projectedCompactBytes)})`
                    : 'เอกสารทั้งหมดใช้รูปแบบประหยัดพื้นที่แล้ว'}
                </span>
                <button
                  type="button"
                  disabled={report.compactableRecordIds.length === 0 || isCompacting || !currentUid}
                  onClick={() => void handleCompactCloud()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-pblue-600 rounded-lg hover:bg-pblue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  {isCompacting
                    ? 'กำลังบีบอัด...'
                    : `บีบอัดเอกสาร (${report.compactableRecordIds.length})`}
                </button>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col justify-between gap-2.5">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#243040]">
                  <HardDrive className="w-4 h-4 text-emerald-700 shrink-0" />
                  ล้างแคชเบราว์เซอร์ (localStorage) ที่ไม่จำเป็น
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  ลบธงอัปเกรดเก่า ดัชนีชั่วคราว และ (หากซิงค์ Cloud แล้ว) แคชข้อมูลที่ซิงค์ขึ้น Cloud แล้ว โดยไม่ลบการตั้งค่า Productivity เครื่องพิมพ์ และรายชื่อแพทย์/หอผู้ป่วย
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isClearingCache}
                  onClick={() => handleClearBrowserCache(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  ล้างไฟล์ขยะชั่วคราว ({formatBytesReadable(report.localStorageAudit.clearableBytes)})
                </button>
                {currentUid && report.unsyncedLocalCount === 0 && (
                  <button
                    type="button"
                    disabled={isClearingCache}
                    onClick={() => handleClearBrowserCache(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-300 rounded-lg hover:bg-emerald-100 whitespace-nowrap shrink-0"
                  >
                    ล้างแคชทะเบียนในเครื่องทั้งหมด
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Dedicated Date-Range Deletion Bar */}
          <DateRangeCleanupBar
            compact
            records={records}
            cloudRecords={cloudRecords}
            cloudDocBytesById={cloudDocBytesById}
            currentUid={currentUid}
            currentEmail={currentEmail}
            onBatchDeleteRecords={onBatchDeleteRecords}
          />

          {/* Cleanup Candidates Section */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-[#243040]">
                  รายการที่อาจไม่จำเป็น / ซ้ำซ้อน / เก่าย้อนหลัง ({report.candidates.length} รายการ)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  เลือกรายการที่ต้องการด้วยตนเองเท่านั้น ระบบจะไม่ลบข้อมูลใดๆ โดยอัตโนมัติ (แนะนำให้กดสำรองไฟล์ .json ก่อนลบทุกครั้ง)
                </p>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 shrink-0">
                <span>เกณฑ์ข้อมูลเก่าย้อนหลัง:</span>
                <select
                  value={archiveMonths}
                  onChange={(e) => setArchiveMonths(Number(e.target.value))}
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-800 focus:outline-none focus:border-pblue-500"
                >
                  <option value={3}>เก่ากว่า 3 เดือน</option>
                  <option value={6}>เก่ากว่า 6 เดือน</option>
                  <option value={12}>เก่ากว่า 1 ปี</option>
                  <option value={24}>เก่ากว่า 2 ปี</option>
                  <option value={0}>ไม่แสดงเคสเก่า</option>
                </select>
              </label>
            </div>

            {/* Category Filter & Quick Select Buttons */}
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveFilter('all')}
                  className={`px-2.5 py-1 rounded-md border font-medium tabular-nums whitespace-nowrap shrink-0 ${
                    activeFilter === 'all'
                      ? 'bg-[#243040] text-white border-[#243040]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  ทั้งหมด {report.candidates.length}
                </button>
                {(Object.keys(REASON_LABELS) as CleanupCandidateReason[]).map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setActiveFilter(reason)}
                    className={`px-2.5 py-1 rounded-md border font-medium tabular-nums whitespace-nowrap shrink-0 ${
                      activeFilter === reason
                        ? 'bg-pblue-600 text-white border-pblue-600'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {REASON_LABELS[reason].title} {report.countsByReason[reason]}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {report.countsByReason.test_or_sample > 0 && (
                  <button
                    type="button"
                    onClick={() => selectByReason('test_or_sample')}
                    className="px-2 py-1 text-[11px] font-medium text-purple-800 bg-purple-50 border border-purple-200 rounded-md hover:bg-purple-100 whitespace-nowrap shrink-0"
                  >
                    เลือกเคสทดสอบทั้งหมด
                  </button>
                )}
                {report.countsByReason.empty_draft > 0 && (
                  <button
                    type="button"
                    onClick={() => selectByReason('empty_draft')}
                    className="px-2 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100 whitespace-nowrap shrink-0"
                  >
                    เลือกแบบร่างว่างทั้งหมด
                  </button>
                )}
                {report.countsByReason.duplicate > 0 && (
                  <button
                    type="button"
                    onClick={() => selectByReason('duplicate')}
                    className="px-2 py-1 text-[11px] font-medium text-sky-800 bg-sky-50 border border-sky-200 rounded-md hover:bg-sky-100 whitespace-nowrap shrink-0"
                  >
                    เลือกเฉพาะตัวซ้ำทั้งหมด
                  </button>
                )}
              </div>
            </div>

            {/* Candidate Table */}
            {visibleCandidates.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                ไม่พบรายการที่เข้าเกณฑ์ในหมวดนี้
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-[11px] text-slate-700 z-10">
                    <tr>
                      <th className="py-2 px-3 w-9 text-center">
                        <input
                          type="checkbox"
                          aria-label="เลือกทั้งหมดในตาราง"
                          checked={
                            selectableVisibleIds.length > 0 &&
                            selectableVisibleIds.every((id) => selectedIds.has(id))
                          }
                          disabled={selectableVisibleIds.length === 0}
                          onChange={toggleSelectAllVisible}
                          className="rounded border-slate-400"
                        />
                      </th>
                      <th className="py-2 px-2.5 font-semibold">ผู้ป่วย / HN</th>
                      <th className="py-2 px-2.5 font-semibold">วันผ่าตัด / หัตถการ</th>
                      <th className="py-2 px-2.5 font-semibold">เหตุผลที่พบ</th>
                      <th className="py-2 px-2.5 font-semibold text-right">ขนาด</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleCandidates.map((item) => {
                      const { record } = item;
                      const isChecked = selectedIds.has(record.id);
                      const badge = REASON_LABELS[item.primaryReason];
                      return (
                        <tr
                          key={record.id}
                          className={
                            isChecked
                              ? 'bg-rose-50/60'
                              : item.canDeleteFromCloud
                                ? 'hover:bg-slate-50'
                                : 'bg-slate-50/70 opacity-75'
                          }
                        >
                          <td className="py-2 px-3 text-center align-top">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={!item.canDeleteFromCloud || isDeletingBatch}
                              onChange={() => toggleOne(record.id)}
                              aria-label={`เลือกรายการ ${record.patientName || record.hn}`}
                              className="mt-0.5 rounded border-slate-400"
                            />
                          </td>
                          <td className="py-2 px-2.5 align-top">
                            <div className="font-semibold text-[#243040]">
                              {record.patientName || 'ยังไม่ระบุชื่อ'}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500">
                              HN {record.hn || '—'} · ความสมบูรณ์ {item.completenessPercent}%
                              {item.isCloudRecord ? '' : ' · (ในเครื่อง)'}
                            </div>
                            {!item.canDeleteFromCloud && (
                              <div className="text-[10.5px] text-rose-700 mt-0.5 inline-flex items-center gap-1">
                                <ShieldAlert className="w-3 h-3 shrink-0" />
                                สร้างโดยผู้ใช้อื่น (ลบได้เฉพาะผู้สร้าง/Admin)
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2.5 align-top">
                            <div className="font-mono text-[11px] text-slate-700 tabular-nums">
                              {record.dateOfOperation
                                ? formatShortThaiDate(record.dateOfOperation)
                                : 'ไม่ระบุวันผ่าตัด'}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[220px]">
                              {record.operation || record.diagnosis || '—'}
                            </div>
                          </td>
                          <td className="py-2 px-2.5 align-top">
                            <span
                              className={`inline-block px-2 py-0.5 text-[10.5px] font-semibold border rounded ${badge.badgeClass}`}
                            >
                              {badge.title}
                            </span>
                            <div className="text-[11px] text-slate-600 mt-0.5">
                              {item.reasonDetail}
                            </div>
                          </td>
                          <td className="py-2 px-2.5 align-top text-right font-mono tabular-nums text-[11px] text-slate-700 whitespace-nowrap">
                            {formatBytesReadable(item.estimatedBytes)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Selected Action Bar */}
            {selectedIds.size > 0 && (
              <div className="px-4 py-3 bg-rose-50/90 border-t border-rose-200 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-rose-900">
                  เลือกอยู่ <strong className="font-mono">{selectedIds.size}</strong> รายการ (พื้นที่รวมประมาณ{' '}
                  <strong className="font-mono">{formatBytesReadable(selectedBytes)}</strong>)
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => exportAllEvaluationsJson(selectedRecords)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <Archive className="w-3.5 h-3.5 text-pblue-700" />
                    สำรอง {selectedIds.size} รายการ (.json) ก่อนลบ
                  </button>

                  {!confirmingDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-700 rounded-lg hover:bg-rose-800 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      ลบที่เลือก ({selectedIds.size} รายการ)
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isDeletingBatch}
                        onClick={() => setConfirmingDelete(false)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="button"
                        disabled={isDeletingBatch}
                        onClick={() => void handleConfirmBatchDelete()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {isDeletingBatch
                          ? 'กำลังลบข้อมูล...'
                          : `ยืนยันลบถาวร ${selectedIds.size} รายการ`}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 shrink-0">
          <span>
            ระบบได้รับการปรับปรุงให้บีบอัดข้อมูลใหม่และลดการอ่านซ้ำซ้อนอัตโนมัติแล้ว
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
}
