import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatShortThaiDate,
  getTodayIsoDate,
  PreAnestheticEvaluation,
} from '../types/evaluation';
import { exportAllEvaluationsJson } from '../utils/exportReports';
import {
  DeletionDateField,
  DeletionPeriodMode,
  DeletionStatusScope,
  filterRecordsByDeletionCriteria,
  formatBytesReadable,
} from '../utils/firebaseAudit';
import { ThaiDateInput } from './ThaiDateInput';

export interface DateRangeCleanupBarProps {
  records: PreAnestheticEvaluation[];
  cloudRecords: PreAnestheticEvaluation[];
  cloudDocBytesById: Record<string, number>;
  currentUid?: string | null;
  currentEmail?: string | null;
  onBatchDeleteRecords: (
    recordIds: string[],
  ) => Promise<{ deletedCount: number; skippedCount: number; errorCount: number }>;
  onClose?: () => void;
  compact?: boolean;
}

const MONTH_PRESETS = [
  { months: 3, label: 'เก่ากว่า 3 เดือน' },
  { months: 6, label: 'เก่ากว่า 6 เดือน' },
  { months: 12, label: 'เก่ากว่า 1 ปี' },
  { months: 24, label: 'เก่ากว่า 2 ปี' },
] as const;

export function DateRangeCleanupBar({
  records,
  cloudRecords,
  cloudDocBytesById,
  currentUid,
  currentEmail,
  onBatchDeleteRecords,
  onClose,
  compact = false,
}: DateRangeCleanupBarProps) {
  const todayIso = getTodayIsoDate();
  const [mode, setMode] = useState<DeletionPeriodMode>('older_than_months');
  const [monthsAgo, setMonthsAgo] = useState<number>(6);
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [dateField, setDateField] = useState<DeletionDateField>('op_or_visit');
  const [statusScope, setStatusScope] = useState<DeletionStatusScope>('all');
  const [showPreview, setShowPreview] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [resultNotice, setResultNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const cloudRecordIds = useMemo(
    () => new Set(cloudRecords.map((r) => r.id)),
    [cloudRecords],
  );

  const matchResult = useMemo(
    () =>
      filterRecordsByDeletionCriteria({
        records,
        cloudRecordIds,
        cloudDocBytesById,
        mode,
        monthsAgo,
        dateFrom,
        dateTo,
        dateField,
        statusScope,
        currentUid,
        currentEmail,
        todayIso,
      }),
    [
      records,
      cloudRecordIds,
      cloudDocBytesById,
      mode,
      monthsAgo,
      dateFrom,
      dateTo,
      dateField,
      statusScope,
      currentUid,
      currentEmail,
      todayIso,
    ],
  );

  const resetConfirmation = () => {
    setConfirmingDelete(false);
    setResultNotice(null);
  };

  const handleConfirmDelete = async () => {
    if (matchResult.deletableMatched.length === 0 || isDeleting) return;
    setIsDeleting(true);
    setResultNotice(null);
    try {
      const targetIds = matchResult.deletableMatched.map((r) => r.id);
      const freedEstimate = matchResult.deletableBytes;
      const res = await onBatchDeleteRecords(targetIds);
      setConfirmingDelete(false);
      if (res.deletedCount > 0) {
        setResultNotice({
          type: 'success',
          text: `ลบข้อมูลตามช่วงเวลาเรียบร้อย ${res.deletedCount.toLocaleString('th-TH')} รายการ (คืนพื้นที่ประมาณ ${formatBytesReadable(freedEstimate)})${
            res.skippedCount > 0 ? ` · ข้าม ${res.skippedCount} รายการเนื่องจากไม่มีสิทธิ์ลบ` : ''
          }${res.errorCount > 0 ? ` · ลบไม่สำเร็จ ${res.errorCount} รายการ` : ''}`,
        });
      } else {
        setResultNotice({
          type: 'error',
          text: `ไม่สามารถลบข้อมูลในช่วงนี้ได้ (ข้าม ${res.skippedCount}, ผิดพลาด ${res.errorCount})`,
        });
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const periodSummaryText = useMemo(() => {
    if (mode === 'older_than_months') {
      return matchResult.cutoffIso
        ? `ข้อมูลก่อนวันที่ ${formatShortThaiDate(matchResult.cutoffIso)} (เก่ากว่า ${monthsAgo} เดือน)`
        : `ข้อมูลเก่ากว่า ${monthsAgo} เดือน`;
    }
    if (!dateFrom && !dateTo) {
      return 'กรุณาระบุวันที่เริ่มต้น หรือ วันที่สิ้นสุด (พ.ศ.)';
    }
    if (dateFrom && dateTo) {
      const start = dateFrom <= dateTo ? dateFrom : dateTo;
      const end = dateFrom <= dateTo ? dateTo : dateFrom;
      return `ตั้งแต่ ${formatShortThaiDate(start)} ถึง ${formatShortThaiDate(end)}`;
    }
    if (dateFrom) {
      return `ตั้งแต่วันที่ ${formatShortThaiDate(dateFrom)} เป็นต้นไป`;
    }
    return `ถึงวันที่ ${formatShortThaiDate(dateTo)} (ทั้งหมดก่อนหน้า)`;
  }, [mode, monthsAgo, matchResult.cutoffIso, dateFrom, dateTo]);

  return (
    <section
      aria-label="แถบลบข้อมูลตามระยะเวลา"
      className={`bg-white border border-rose-200 rounded-xl overflow-hidden ${
        compact ? '' : 'shadow-2xs'
      }`}
    >
      {/* Header Bar */}
      <div className="px-4 py-2.5 bg-rose-50/70 border-b border-rose-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CalendarRange className="w-4 h-4 text-rose-700 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-bold text-[#243040]">
              แถบลบข้อมูลตามระยะเวลา (เลือกช่วงวันที่เพื่อเพิ่มพื้นที่ Firebase)
            </h3>
            <p className="text-[11px] text-slate-600">
              เลือกช่วงเวลาและประเภทเคส ระบบจะแสดงจำนวนและขนาดที่จะลบให้ตรวจสอบก่อนกดยืนยัน พร้อมปุ่มสำรองไฟล์ (.json)
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดแถบลบข้อมูลตามระยะเวลา"
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            ปิดแถบนี้
          </button>
        )}
      </div>

      {/* Controls Row */}
      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {MONTH_PRESETS.map((preset) => {
              const active = mode === 'older_than_months' && monthsAgo === preset.months;
              return (
                <button
                  key={preset.months}
                  type="button"
                  onClick={() => {
                    setMode('older_than_months');
                    setMonthsAgo(preset.months);
                    resetConfirmation();
                  }}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-rose-700 text-white border-rose-700 font-semibold'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-rose-50'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setMode('custom_range');
                resetConfirmation();
              }}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                mode === 'custom_range'
                  ? 'bg-rose-700 text-white border-rose-700 font-semibold'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-rose-50'
              }`}
            >
              กำหนดช่วงวันที่เอง (พ.ศ.)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5 text-slate-700">
              <span className="whitespace-nowrap">อ้างอิงวันที่:</span>
              <select
                value={dateField}
                onChange={(e) => {
                  setDateField(e.target.value as DeletionDateField);
                  resetConfirmation();
                }}
                className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-medium text-slate-800 focus:outline-none focus:border-pblue-500"
              >
                <option value="op_or_visit">วันผ่าตัด (หรือวันเยี่ยม)</option>
                <option value="operation">เฉพาะวันผ่าตัด</option>
                <option value="visit">เฉพาะวันเยี่ยม Pre-op</option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 text-slate-700">
              <span className="whitespace-nowrap">สถานะเคส:</span>
              <select
                value={statusScope}
                onChange={(e) => {
                  setStatusScope(e.target.value as DeletionStatusScope);
                  resetConfirmation();
                }}
                className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-medium text-slate-800 focus:outline-none focus:border-pblue-500"
              >
                <option value="all">ทุกสถานะในช่วงนี้</option>
                <option value="completed_or_cancelled">เฉพาะเคสเสร็จสิ้น / ยกเลิก</option>
                <option value="draft_or_incomplete">เฉพาะแบบร่าง / ยังไม่เยี่ยม</option>
              </select>
            </label>
          </div>
        </div>

        {/* Custom BE Date Range Inputs */}
        {mode === 'custom_range' && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-700">
                ตั้งแต่วันที่ (พ.ศ.)
              </label>
              <ThaiDateInput
                value={dateFrom}
                onChange={(next) => {
                  setDateFrom(next);
                  resetConfirmation();
                }}
                ariaLabel="ลบข้อมูลตั้งแต่วันที่"
                className="w-[175px] bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-700">
                ถึงวันที่ (พ.ศ.)
              </label>
              <ThaiDateInput
                value={dateTo}
                onChange={(next) => {
                  setDateTo(next);
                  resetConfirmation();
                }}
                ariaLabel="ลบข้อมูลถึงวันที่"
                className="w-[175px] bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
              <button
                type="button"
                onClick={() => {
                  setDateFrom('');
                  setDateTo(todayIso);
                  resetConfirmation();
                }}
                className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                ทั้งหมดจนถึงวันนี้
              </button>
              {(dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                    resetConfirmation();
                  }}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0"
                >
                  ล้างช่วงวันที่
                </button>
              )}
            </div>
          </div>
        )}

        {resultNotice && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 text-xs flex items-center gap-2 ${
              resultNotice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {resultNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
            )}
            <span className="font-medium">{resultNotice.text}</span>
          </div>
        )}

        {/* Match Summary & Action Bar */}
        <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="text-xs font-semibold text-[#243040] font-mono tabular-nums">
              ช่วงที่เลือก: <span className="font-sans text-slate-700">{periodSummaryText}</span> · พบ{' '}
              <span className="text-rose-700">{matchResult.allMatched.length.toLocaleString('th-TH')}</span> รายการ
              {matchResult.allMatched.length > 0 && (
                <>
                  {' '}
                  (ลบได้ <span className="text-rose-700">{matchResult.deletableMatched.length.toLocaleString('th-TH')}</span> รายการ · พื้นที่ ~{formatBytesReadable(matchResult.deletableBytes)})
                </>
              )}
            </div>
            {matchResult.skippedUnauthorizedCount > 0 && (
              <div className="text-[11px] text-amber-800 inline-flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                ข้าม {matchResult.skippedUnauthorizedCount} รายการบน Cloud ที่สร้างโดยบัญชีอื่น (ลบได้เฉพาะผู้สร้างหรือ Admin)
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {matchResult.allMatched.length > 0 && (
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {showPreview ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    ซ่อนรายชื่อ
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    ดูรายชื่อ ({matchResult.allMatched.length})
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              disabled={matchResult.deletableMatched.length === 0 || isDeleting}
              onClick={() => exportAllEvaluationsJson(matchResult.deletableMatched)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Archive className="w-3.5 h-3.5 text-pblue-700" />
              สำรองช่วงนี้ (.json)
            </button>

            {!confirmingDelete ? (
              <button
                type="button"
                disabled={matchResult.deletableMatched.length === 0 || isDeleting}
                onClick={() => setConfirmingDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-700 rounded-lg hover:bg-rose-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                ลบข้อมูลช่วงเวลานี้ ({matchResult.deletableMatched.length})
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setConfirmingDelete(false)}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={isDeleting || matchResult.deletableMatched.length === 0}
                  onClick={() => void handleConfirmDelete()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {isDeleting
                    ? 'กำลังลบ...'
                    : `ยืนยันลบถาวร ${matchResult.deletableMatched.length} รายการ`}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Optional Preview List */}
        {showPreview && matchResult.allMatched.length > 0 && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="max-h-52 overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-[11px] text-slate-700">
                  <tr>
                    <th className="py-1.5 px-2.5 font-semibold">วันที่ผ่าตัด / เยี่ยม</th>
                    <th className="py-1.5 px-2.5 font-semibold">ผู้ป่วย / HN</th>
                    <th className="py-1.5 px-2.5 font-semibold">หัตถการ</th>
                    <th className="py-1.5 px-2.5 font-semibold text-right">ขนาด</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {matchResult.allMatched.slice(0, 120).map((r) => {
                    const displayDate = (r.dateOfOperation || r.dateOfVisit || '').trim();
                    const isDeletable = matchResult.deletableMatched.some((d) => d.id === r.id);
                    return (
                      <tr key={r.id} className={isDeletable ? 'hover:bg-slate-50' : 'bg-slate-50 opacity-70'}>
                        <td className="py-1.5 px-2.5 font-mono tabular-nums whitespace-nowrap text-slate-700">
                          {displayDate ? formatShortThaiDate(displayDate) : '—'}
                        </td>
                        <td className="py-1.5 px-2.5">
                          <span className="font-medium text-[#243040]">{r.patientName || 'ยังไม่ระบุชื่อ'}</span>
                          <span className="ml-1.5 font-mono text-[11px] text-slate-500">HN {r.hn || '—'}</span>
                        </td>
                        <td className="py-1.5 px-2.5 text-slate-600 truncate max-w-[260px]">
                          {r.operation || r.diagnosis || '—'}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap">
                          {formatBytesReadable(cloudDocBytesById[r.id] ?? 0)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {matchResult.allMatched.length > 120 && (
              <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-600">
                แสดงตัวอย่าง 120 รายการแรกจากทั้งหมด {matchResult.allMatched.length.toLocaleString('th-TH')} รายการ (สามารถกด &quot;สำรองช่วงนี้ (.json)&quot; เพื่อเก็บทั้งหมดก่อนลบ)
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
