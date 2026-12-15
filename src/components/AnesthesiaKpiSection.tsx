import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Download,
  Edit3,
  RotateCcw,
} from 'lucide-react';
import {
  formatThaiDateBE,
  formatThaiMonthYearLabel,
  getTodayIsoDate,
  PreAnestheticEvaluation,
} from '../types/evaluation';
import {
  ANESTHESIA_KPI_DEFINITIONS,
  computeAnesthesiaKpiReport,
  computeFiveYearKpiReport,
  FiveYearKpiReport,
  getRecordFiscalYearCe,
  KPI_STANDARD_META,
  KpiManualOverride,
  KpiManualStore,
  KpiRowComputed,
  KpiStandardId,
} from '../utils/anesthesiaKpi';

interface AnesthesiaKpiSectionProps {
  activeRecords: PreAnestheticEvaluation[];
  cancelledRecords: PreAnestheticEvaluation[];
  allYearsActiveRecords?: PreAnestheticEvaluation[];
  allYearsCancelledRecords?: PreAnestheticEvaluation[];
  monthFilter: string;
  onSelectRecord: (record: PreAnestheticEvaluation) => void;
  onSelectRecordPostOp?: (record: PreAnestheticEvaluation) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

interface KpiYearlyStore {
  annualPatientCounts: Record<string, number | null>;
  yearlyOverrides: Record<string, Record<string, KpiManualOverride>>;
}

const KPI_STORAGE_KEY = 'bph_anesthesia_kpi_manual_v1';
const KPI_YEARLY_STORAGE_KEY = 'bph_anesthesia_kpi_fy_v1';

function loadKpiManualStore(): KpiManualStore {
  try {
    const raw = localStorage.getItem(KPI_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as KpiManualStore)
      : {};
  } catch {
    return {};
  }
}

function saveKpiManualStore(store: KpiManualStore): void {
  try {
    localStorage.setItem(KPI_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

function loadKpiYearlyStore(): KpiYearlyStore {
  try {
    const raw = localStorage.getItem(KPI_YEARLY_STORAGE_KEY);
    if (!raw) return { annualPatientCounts: {}, yearlyOverrides: {} };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { annualPatientCounts: {}, yearlyOverrides: {} };
    }
    return {
      annualPatientCounts:
        parsed.annualPatientCounts && typeof parsed.annualPatientCounts === 'object'
          ? parsed.annualPatientCounts
          : {},
      yearlyOverrides:
        parsed.yearlyOverrides && typeof parsed.yearlyOverrides === 'object'
          ? parsed.yearlyOverrides
          : {},
    };
  } catch {
    return { annualPatientCounts: {}, yearlyOverrides: {} };
  }
}

function saveKpiYearlyStore(store: KpiYearlyStore): void {
  try {
    localStorage.setItem(KPI_YEARLY_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

function parseOptionalNonNegNumber(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

function formatKpiActual(row: KpiRowComputed): string {
  if (row.actualValue === null) return '—';
  const numText =
    row.actualValue % 1 === 0 ? row.actualValue.toFixed(0) : row.actualValue.toFixed(1);
  return row.unit === 'percent' ? `${numText}%` : `${numText} ครั้ง`;
}

function formatKpiTarget(row: { unit: 'percent' | 'count'; targetLabel: string }): string {
  return row.unit === 'percent' ? `${row.targetLabel}%` : `${row.targetLabel} ครั้ง`;
}

function formatKpiRatioCompact(row: KpiRowComputed): string {
  if (row.unit === 'count') {
    return row.numerator !== null ? `${row.numerator} ครั้ง` : '—';
  }
  if (row.numerator !== null && row.denominator !== null) {
    return `${row.numerator}/${row.denominator}`;
  }
  if (row.denominator !== null) {
    return `—/${row.denominator}`;
  }
  return '—';
}

function exportKpiCsv(rows: KpiRowComputed[], scopeLabel: string, cutoffLabel: string): void {
  const escapeCsv = (val: string) => `"${String(val).replace(/"/g, '""')}"`;
  const headers = [
    'มาตรฐาน',
    'ข้อ',
    'ตัวชี้วัดตามมาตรฐาน',
    'ตัวตั้ง',
    'ตัวหาร',
    'ผลลัพธ์',
    'เป้าหมาย',
    'สถานะ',
    `แหล่งข้อมูล (นับถึง ${cutoffLabel})`,
  ];
  const lines = [
    headers.map(escapeCsv).join(','),
    ...rows.map((row) =>
      [
        `${KPI_STANDARD_META[row.standardId].numberLabel} ${row.standardTitle}`,
        row.code,
        row.title,
        row.numerator !== null ? String(row.numerator) : '',
        row.denominator !== null ? String(row.denominator) : '',
        formatKpiActual(row),
        formatKpiTarget(row),
        row.status === 'pass'
          ? 'ผ่านเกณฑ์'
          : row.status === 'fail'
            ? 'ไม่ผ่านเกณฑ์'
            : 'รอบันทึกข้อมูล',
        row.matchedCases.length > 0
          ? `${row.autoDetail} (${row.matchedCases.map((c) => `${c.record.hn || '—'} ${c.record.patientName}`).join('; ')})`
          : row.autoDetail,
      ]
        .map(escapeCsv)
        .join(','),
    ),
  ];

  const bom = '\uFEFF';
  const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Bangplee_Anesthesia_KPI_2569_${scopeLabel.replace(/\s+/g, '_')}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportFiveYearKpiCsv(fiveYearReport: FiveYearKpiReport): void {
  const escapeCsv = (val: string) => `"${String(val).replace(/"/g, '""')}"`;
  const headers = [
    'มาตรฐาน',
    'ข้อ',
    'ตัวชี้วัดตามมาตรฐาน',
    'เป้าหมาย',
    ...fiveYearReport.years.flatMap((y) => [
      `ปีงบฯ ${y.yearBe} (${y.cutoffLabel}) ผลลัพธ์`,
      `ปีงบฯ ${y.yearBe} ตัวตั้ง/ตัวหาร`,
    ]),
  ];

  const patientVolumeRow = [
    'ข้อมูลพื้นฐาน',
    '—',
    'ยอดผู้ป่วย / ปีงบประมาณ (ราย)',
    '—',
    ...fiveYearReport.years.flatMap((y) => [
      `${y.effectivePatientCount} ราย`,
      y.manualPatientCount !== null
        ? `กรอกเอง ${y.manualPatientCount} (ในระบบ ${y.systemPatientCount})`
        : `ในระบบ ${y.systemPatientCount}`,
    ]),
  ];

  const kpiLines = ANESTHESIA_KPI_DEFINITIONS.map((def, rowIdx) => [
    `${KPI_STANDARD_META[def.standardId].numberLabel} ${def.standardTitle}`,
    def.code,
    def.title,
    formatKpiTarget(def),
    ...fiveYearReport.years.flatMap((y) => {
      const r = y.report.rows[rowIdx];
      return [r ? formatKpiActual(r) : '—', r ? formatKpiRatioCompact(r) : '—'];
    }),
  ]);

  const lines = [
    headers.map(escapeCsv).join(','),
    patientVolumeRow.map(escapeCsv).join(','),
    ...kpiLines.map((cols) => cols.map(escapeCsv).join(',')),
  ];

  const yearBes = fiveYearReport.years.map((y) => y.yearBe);
  const firstBe = yearBes[0] ?? '';
  const lastBe = yearBes[yearBes.length - 1] ?? '';
  const bom = '\uFEFF';
  const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Bangplee_Anesthesia_KPI_FY_${firstBe}_${lastBe}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function AnesthesiaKpiSection({
  activeRecords,
  cancelledRecords,
  allYearsActiveRecords,
  allYearsCancelledRecords,
  monthFilter,
  onSelectRecord,
  onSelectRecordPostOp,
  isCollapsed = false,
  onToggleCollapse,
}: AnesthesiaKpiSectionProps) {
  const [viewMode, setViewMode] = useState<'five_year' | 'single_scope'>('five_year');
  const [standardFilter, setStandardFilter] = useState<'ALL' | KpiStandardId>('ALL');
  const [manualStore, setManualStore] = useState<KpiManualStore>(() => loadKpiManualStore());
  const [yearlyStore, setYearlyStore] = useState<KpiYearlyStore>(() => loadKpiYearlyStore());

  // Single-scope editor / expanded case states
  const [editingKpiId, setEditingKpiId] = useState<string | null>(null);
  const [expandedCasesKpiId, setExpandedCasesKpiId] = useState<string | null>(null);

  // 5-year cell editor state
  const [selectedFiveYearCell, setSelectedFiveYearCell] = useState<{
    kpiId: string;
    yearCe: number;
  } | null>(null);

  const [expandedCompFeedId, setExpandedCompFeedId] = useState<string | null>(null);

  const todayIso = getTodayIsoDate();
  const todayThaiLabel = formatThaiDateBE(todayIso);

  const fiveYearActiveSource = allYearsActiveRecords ?? activeRecords;
  const fiveYearCancelledSource = allYearsCancelledRecords ?? cancelledRecords;

  const fiveYearReport = useMemo(
    () =>
      computeFiveYearKpiReport({
        allActiveRecords: fiveYearActiveSource,
        allCancelledRecords: fiveYearCancelledSource,
        yearlyManualOverrides: yearlyStore.yearlyOverrides,
        annualPatientCounts: yearlyStore.annualPatientCounts,
        todayIso,
        yearCount: 5,
      }),
    [fiveYearActiveSource, fiveYearCancelledSource, yearlyStore, todayIso],
  );

  // Aggregate complication feed across the 5-fiscal-year window (strictly <= todayIso)
  const fiveYearCompFeedReport = useMemo(() => {
    const yearCes = fiveYearReport.years.map((y) => y.yearCe);
    const minYearCe = yearCes.length > 0 ? Math.min(...yearCes) : fiveYearReport.currentYearCe - 4;
    const maxYearCe = yearCes.length > 0 ? Math.max(...yearCes) : fiveYearReport.currentYearCe;
    const inWindow = (r: PreAnestheticEvaluation) => {
      const fy = getRecordFiscalYearCe(r);
      return fy === null || (fy >= minYearCe && fy <= maxYearCe);
    };
    return computeAnesthesiaKpiReport({
      activeRecords: fiveYearActiveSource.filter(inWindow),
      cancelledRecords: fiveYearCancelledSource.filter(inWindow),
      todayIso,
    });
  }, [fiveYearActiveSource, fiveYearCancelledSource, fiveYearReport, todayIso]);

  const scopeKey = monthFilter || 'ALL';
  const scopeOverrides = manualStore[scopeKey] ?? {};

  const singleReport = useMemo(
    () =>
      computeAnesthesiaKpiReport({
        activeRecords,
        cancelledRecords,
        manualOverrides: scopeOverrides,
        todayIso,
      }),
    [activeRecords, cancelledRecords, scopeOverrides, todayIso],
  );

  const activeFeedReport = viewMode === 'five_year' ? fiveYearCompFeedReport : singleReport;
  const currentYearCol =
    fiveYearReport.years.find((y) => y.isCurrentYear) ?? fiveYearReport.years[0] ?? null;

  const visibleDefinitions = useMemo(
    () =>
      standardFilter === 'ALL'
        ? [...ANESTHESIA_KPI_DEFINITIONS]
        : ANESTHESIA_KPI_DEFINITIONS.filter((d) => d.standardId === standardFilter),
    [standardFilter],
  );

  const groupedDefinitionsByStandard = useMemo(() => {
    const order: KpiStandardId[] = ['std1', 'std2', 'std3'];
    return order
      .map((stdId) => ({
        meta: KPI_STANDARD_META[stdId],
        defs: visibleDefinitions.filter((d) => d.standardId === stdId),
      }))
      .filter((g) => g.defs.length > 0);
  }, [visibleDefinitions]);

  const visibleRowsSingle = useMemo(
    () =>
      standardFilter === 'ALL'
        ? singleReport.rows
        : singleReport.rows.filter((r) => r.standardId === standardFilter),
    [singleReport.rows, standardFilter],
  );

  const groupedByStandardSingle = useMemo(() => {
    const order: KpiStandardId[] = ['std1', 'std2', 'std3'];
    return order
      .map((stdId) => ({
        meta: KPI_STANDARD_META[stdId],
        rows: visibleRowsSingle.filter((r) => r.standardId === stdId),
      }))
      .filter((g) => g.rows.length > 0);
  }, [visibleRowsSingle]);

  const [editDraft, setEditDraft] = useState<{
    numerator: string;
    denominator: string;
    directValue: string;
    note: string;
  }>({ numerator: '', denominator: '', directValue: '', note: '' });

  // Single-scope editor handlers
  const openEditRowSingle = (row: KpiRowComputed) => {
    if (editingKpiId === row.id) {
      setEditingKpiId(null);
      return;
    }
    const cur = scopeOverrides[row.id];
    setEditDraft({
      numerator:
        cur?.numerator !== undefined && cur?.numerator !== null
          ? String(cur.numerator)
          : row.autoNumerator !== null
            ? String(row.autoNumerator)
            : '',
      denominator:
        cur?.denominator !== undefined && cur?.denominator !== null
          ? String(cur.denominator)
          : row.autoDenominator !== null
            ? String(row.autoDenominator)
            : '',
      directValue:
        cur?.directValue !== undefined && cur?.directValue !== null
          ? String(cur.directValue)
          : '',
      note: cur?.note ?? '',
    });
    setEditingKpiId(row.id);
  };

  const commitEditRowSingle = (rowId: string) => {
    const num = parseOptionalNonNegNumber(editDraft.numerator);
    const den = parseOptionalNonNegNumber(editDraft.denominator);
    const dir = parseOptionalNonNegNumber(editDraft.directValue);
    const note = editDraft.note.trim();

    setManualStore((prev) => {
      const nextScope = { ...(prev[scopeKey] ?? {}) };
      if (num === null && den === null && dir === null && !note) {
        delete nextScope[rowId];
      } else {
        const entry: KpiManualOverride = {
          ...(num !== null ? { numerator: num } : {}),
          ...(den !== null ? { denominator: den } : {}),
          ...(dir !== null ? { directValue: dir } : {}),
          ...(note ? { note } : {}),
        };
        nextScope[rowId] = entry;
      }
      const nextStore = { ...prev, [scopeKey]: nextScope };
      saveKpiManualStore(nextStore);
      return nextStore;
    });
    setEditingKpiId(null);
  };

  const clearOverrideRowSingle = (rowId: string) => {
    setManualStore((prev) => {
      const nextScope = { ...(prev[scopeKey] ?? {}) };
      delete nextScope[rowId];
      const nextStore = { ...prev, [scopeKey]: nextScope };
      saveKpiManualStore(nextStore);
      return nextStore;
    });
    if (editingKpiId === rowId) setEditingKpiId(null);
  };

  // 5-year annual patient volume handler
  const handleAnnualPatientCountChange = (yearCe: number, rawValue: string) => {
    const yearKey = String(yearCe);
    const cleaned = rawValue.trim();
    const parsed = cleaned === '' ? null : Number(cleaned);
    const nextVal =
      parsed !== null && Number.isFinite(parsed) && parsed >= 0
        ? Math.round(parsed)
        : null;

    setYearlyStore((prev) => {
      const nextCounts = { ...prev.annualPatientCounts };
      if (nextVal === null) {
        delete nextCounts[yearKey];
      } else {
        nextCounts[yearKey] = nextVal;
      }
      const nextStore: KpiYearlyStore = { ...prev, annualPatientCounts: nextCounts };
      saveKpiYearlyStore(nextStore);
      return nextStore;
    });
  };

  // 5-year cell editor handlers
  const openFiveYearCell = (kpiId: string, yearCe: number, row: KpiRowComputed) => {
    if (
      selectedFiveYearCell &&
      selectedFiveYearCell.kpiId === kpiId &&
      selectedFiveYearCell.yearCe === yearCe
    ) {
      setSelectedFiveYearCell(null);
      return;
    }
    const yearKey = String(yearCe);
    const cur = yearlyStore.yearlyOverrides[yearKey]?.[kpiId];
    setEditDraft({
      numerator:
        cur?.numerator !== undefined && cur?.numerator !== null
          ? String(cur.numerator)
          : row.autoNumerator !== null
            ? String(row.autoNumerator)
            : '',
      denominator:
        cur?.denominator !== undefined && cur?.denominator !== null
          ? String(cur.denominator)
          : row.autoDenominator !== null
            ? String(row.autoDenominator)
            : '',
      directValue:
        cur?.directValue !== undefined && cur?.directValue !== null
          ? String(cur.directValue)
          : '',
      note: cur?.note ?? '',
    });
    setSelectedFiveYearCell({ kpiId, yearCe });
  };

  const commitFiveYearCell = (kpiId: string, yearCe: number) => {
    const yearKey = String(yearCe);
    const num = parseOptionalNonNegNumber(editDraft.numerator);
    const den = parseOptionalNonNegNumber(editDraft.denominator);
    const dir = parseOptionalNonNegNumber(editDraft.directValue);
    const note = editDraft.note.trim();

    setYearlyStore((prev) => {
      const nextYearOverrides = { ...(prev.yearlyOverrides[yearKey] ?? {}) };
      if (num === null && den === null && dir === null && !note) {
        delete nextYearOverrides[kpiId];
      } else {
        nextYearOverrides[kpiId] = {
          ...(num !== null ? { numerator: num } : {}),
          ...(den !== null ? { denominator: den } : {}),
          ...(dir !== null ? { directValue: dir } : {}),
          ...(note ? { note } : {}),
        };
      }
      const nextStore: KpiYearlyStore = {
        ...prev,
        yearlyOverrides: {
          ...prev.yearlyOverrides,
          [yearKey]: nextYearOverrides,
        },
      };
      saveKpiYearlyStore(nextStore);
      return nextStore;
    });
    setSelectedFiveYearCell(null);
  };

  const clearFiveYearCellOverride = (kpiId: string, yearCe: number) => {
    const yearKey = String(yearCe);
    setYearlyStore((prev) => {
      const nextYearOverrides = { ...(prev.yearlyOverrides[yearKey] ?? {}) };
      delete nextYearOverrides[kpiId];
      const nextStore: KpiYearlyStore = {
        ...prev,
        yearlyOverrides: {
          ...prev.yearlyOverrides,
          [yearKey]: nextYearOverrides,
        },
      };
      saveKpiYearlyStore(nextStore);
      return nextStore;
    });
    if (
      selectedFiveYearCell &&
      selectedFiveYearCell.kpiId === kpiId &&
      selectedFiveYearCell.yearCe === yearCe
    ) {
      setSelectedFiveYearCell(null);
    }
  };

  const scopeLabel =
    monthFilter === 'ALL' ? 'ทุกเดือน' : formatThaiMonthYearLabel(monthFilter).fullLabel;

  const openPatientRecord = (rec: PreAnestheticEvaluation) => {
    if (onSelectRecordPostOp) onSelectRecordPostOp(rec);
    else onSelectRecord(rec);
  };

  const firstYearBe = fiveYearReport.years[0]?.yearBe ?? '';
  const lastYearBe =
    fiveYearReport.years[fiveYearReport.years.length - 1]?.yearBe ?? '';
  const excludedFutureCount =
    viewMode === 'five_year'
      ? fiveYearReport.excludedFutureCount
      : singleReport.summary.excludedFutureCount;

  return (
    <section className="bg-white border border-pborder rounded-xl p-5 space-y-4">
      {/* Header */}
      <div
        className={`flex flex-wrap items-start justify-between gap-3 ${
          isCollapsed ? '' : 'pb-3 border-b border-slate-100'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="p-2 rounded-lg bg-pblue-50 border border-pblue-100 text-pblue-700 shrink-0">
            <ClipboardList className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#243040]">
              ตัวชี้วัดตามมาตรฐานการบริการพยาบาลวิสัญญี 2569 (KPI)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="inline-flex items-center gap-1 text-pblue-800 font-semibold">
                <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                ปีงบประมาณ (ต.ค.–ก.ย.) · นับข้อมูลถึงวันที่ {todayThaiLabel} (ไม่นับล่วงหน้า)
              </span>
              {excludedFutureCount > 0 && (
                <span className="text-slate-500">
                  · ตัดเคสนัดล่วงหน้า {excludedFutureCount} ราย
                </span>
              )}
              {viewMode === 'five_year' && currentYearCol ? (
                <span>
                  · ปีงบฯ {currentYearCol.yearBe}: ผ่านเกณฑ์{' '}
                  <strong className="text-pgreen-800">
                    {currentYearCol.report.summary.passCount}
                  </strong>
                  /{currentYearCol.report.summary.measuredCount} ข้อ
                  {currentYearCol.report.summary.failCount > 0 && (
                    <span className="text-rose-700 font-semibold">
                      {' '}
                      · เกิน/ต่ำกว่าเกณฑ์ {currentYearCol.report.summary.failCount} ข้อ
                    </span>
                  )}
                </span>
              ) : (
                <span>
                  · {scopeLabel}: ผ่านเกณฑ์{' '}
                  <strong className="text-pgreen-800">{singleReport.summary.passCount}</strong>/
                  {singleReport.summary.measuredCount} ข้อวัดผลแล้ว
                  {singleReport.summary.failCount > 0 && (
                    <span className="text-rose-700 font-semibold">
                      {' '}
                      · เกิน/ต่ำกว่าเกณฑ์ {singleReport.summary.failCount} ข้อ
                    </span>
                  )}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isCollapsed && (
            <button
              type="button"
              onClick={() =>
                viewMode === 'five_year'
                  ? exportFiveYearKpiCsv(fiveYearReport)
                  : exportKpiCsv(singleReport.rows, scopeLabel, todayThaiLabel)
              }
              className="no-print inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-pgreen-800 bg-pgreen-50 border border-pgreen-200 rounded-lg hover:bg-pgreen-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-pgreen-700" />
              {viewMode === 'five_year' ? 'ส่งออก KPI 5 ปี CSV' : 'ส่งออก KPI CSV'}
            </button>
          )}
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-expanded={!isCollapsed}
              className="no-print inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-pborder bg-slate-50 hover:bg-slate-100 text-xs font-medium text-[#243040] transition-colors whitespace-nowrap shrink-0"
            >
              {isCollapsed ? (
                <>
                  <span>ขยาย</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  <span>ย่อ</span>
                  <ChevronUp className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {!isCollapsed && (
        <>
          {/* Live Complication -> KPI Auto-Sync Feed */}
          <div className="bg-prose-50/45 border border-prose-200/80 rounded-xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#243040]">
                <AlertTriangle className="w-3.5 h-3.5 text-prose-700 shrink-0" />
                <span>
                  ข้อมูล Complication ที่ดึงเข้า KPI อัตโนมัติ (นับถึง {todayThaiLabel})
                </span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-600">
                พบ {activeFeedReport.summary.totalCasesWithComplication} ราย (
                {activeFeedReport.summary.totalComplicationEvents} เหตุการณ์)
              </span>
            </div>

            {activeFeedReport.pulledComplications.length === 0 ? (
              <p className="text-xs text-slate-500">
                ยังไม่มีรายการ Complication ในช่วงข้อมูลที่เลือก (ถึง {todayThaiLabel}) —
                เมื่อมีการบันทึก Complication / Outcome / ความรุนแรงในหน้า Post-op
                ระบบจะดึงลงตาราง KPI ด้านล่างให้อัตโนมัติทันที
              </p>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeFeedReport.pulledComplications.map((item) => {
                    const isOpen = expandedCompFeedId === item.id;
                    const phaseBadgeClass = isOpen
                      ? 'bg-white/20 text-white'
                      : item.phaseLabel === 'Intra-op'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : item.phaseLabel === 'Post-op'
                          ? 'bg-rose-50 text-rose-800 border border-rose-200'
                          : 'bg-slate-100 text-slate-700 border border-slate-200';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setExpandedCompFeedId(isOpen ? null : item.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors whitespace-nowrap shrink-0 ${
                          isOpen
                            ? 'bg-prose-700 text-white border-prose-700'
                            : 'bg-white text-[#243040] border-prose-200 hover:bg-prose-50'
                        }`}
                      >
                        <span className={`font-medium text-[10px] px-1 rounded ${phaseBadgeClass}`}>
                          {item.phaseLabel}
                        </span>
                        <span className="font-medium">{item.label}</span>
                        <span
                          className={`font-mono tabular-nums text-[11px] font-bold ${
                            isOpen ? 'text-white' : 'text-prose-800'
                          }`}
                        >
                          {item.cases.length} ราย
                        </span>
                        {item.kpiCodes.length > 0 ? (
                          <span
                            className={`font-mono text-[10px] px-1 rounded ${
                              isOpen
                                ? 'bg-white/20 text-white'
                                : 'bg-pblue-50 text-pblue-800 border border-pblue-200'
                            }`}
                          >
                            KPI {item.kpiCodes.join(', ')}
                          </span>
                        ) : (
                          <span
                            className={`text-[10px] px-1 rounded ${
                              isOpen
                                ? 'bg-white/15 text-white/90'
                                : 'bg-slate-50 text-slate-500 border border-slate-200'
                            }`}
                          >
                            เฝ้าระวัง
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {expandedCompFeedId && (() => {
                  const activeItem = activeFeedReport.pulledComplications.find(
                    (i) => i.id === expandedCompFeedId,
                  );
                  if (!activeItem) return null;
                  return (
                    <div className="bg-white border border-prose-200 rounded-lg divide-y divide-slate-100">
                      {activeItem.cases.map((c) => (
                        <button
                          key={c.record.id}
                          type="button"
                          onClick={() => openPatientRecord(c.record)}
                          className="w-full px-3 py-2 text-left hover:bg-rose-50/40 transition-colors flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-mono tabular-nums text-slate-500 mr-2">
                              HN {c.record.hn || '—'}
                            </span>
                            <span className="font-semibold text-slate-900">
                              {c.record.patientName || 'ไม่ระบุชื่อ'}
                            </span>
                            <span className="text-slate-500 ml-2 text-[11px]">{c.reason}</span>
                          </div>
                          <span className="font-mono tabular-nums text-[11px] text-pblue-800 whitespace-nowrap">
                            {c.record.dateOfOperation
                              ? formatThaiDateBE(c.record.dateOfOperation)
                              : 'ไม่ระบุวันผ่าตัด'}
                            {' · เปิดดู →'}
                          </span>
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          {/* Toolbar: View Mode + Standard Filter Tabs */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-1 bg-pblue-50 border border-pblue-200 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('five_year');
                    setEditingKpiId(null);
                    setExpandedCasesKpiId(null);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    viewMode === 'five_year'
                      ? 'bg-pblue-700 text-white font-semibold shadow-2xs'
                      : 'text-pblue-900 hover:bg-pblue-100'
                  }`}
                >
                  เปรียบเทียบ 5 ปีงบฯ ({firstYearBe}–{lastYearBe})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('single_scope');
                    setSelectedFiveYearCell(null);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    viewMode === 'single_scope'
                      ? 'bg-pblue-700 text-white font-semibold shadow-2xs'
                      : 'text-pblue-900 hover:bg-pblue-100'
                  }`}
                >
                  รายละเอียด ({scopeLabel})
                </button>
              </div>

              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { key: 'ALL', label: `ทั้งหมด (${ANESTHESIA_KPI_DEFINITIONS.length})` },
                    { key: 'std1', label: 'มาตรฐานที่ 1 (5)' },
                    { key: 'std2', label: 'มาตรฐานที่ 2 (10)' },
                    { key: 'std3', label: 'มาตรฐานที่ 3 (10)' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStandardFilter(tab.key)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      standardFilter === tab.key
                        ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <span className="text-[11px] text-slate-500">
              {viewMode === 'five_year'
                ? 'กรอก “ยอดผู้ป่วย / ปี” ด้านบนเพื่อใช้คำนวณอัตรา หรือคลิกช่องแต่ละปีเพื่อแก้ไขยอด / ดูรายชื่อเคส'
                : 'คลิกปุ่มกรอกยอดเพื่อแก้ไขตัวตั้ง/ตัวหาร หรือคลิกดูเคสเพื่อเปิดดูรายชื่อผู้ป่วย'}
            </span>
          </div>

          {viewMode === 'five_year' ? (
            /* 5-Year Comparison Table */
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap w-12">ข้อ</th>
                      <th className="py-2.5 px-3 font-semibold min-w-[260px]">
                        ตัวชี้วัดตามมาตรฐาน
                      </th>
                      <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap text-right w-20">
                        เป้าหมาย
                      </th>
                      {fiveYearReport.years.map((y) => (
                        <th
                          key={y.yearCe}
                          className={`py-2 px-2.5 font-semibold text-right whitespace-nowrap min-w-[122px] border-l border-slate-200 ${
                            y.isCurrentYear ? 'bg-pblue-50/70 text-pblue-900' : ''
                          }`}
                        >
                          <div className="font-mono tabular-nums">
                            ปีงบฯ {y.yearBe}
                            {y.isCurrentYear && (
                              <span className="ml-1 font-sans text-[10px] font-bold text-pblue-700">
                                (ปัจจุบัน)
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-normal font-mono tabular-nums text-slate-500 mt-0.5">
                            {y.cutoffLabel}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100">
                    {/* Annual Patient Volume Input Row */}
                    <tr className="bg-pblue-50/45 border-b border-pblue-200">
                      <td className="py-2.5 px-3 font-mono font-bold text-pblue-800 align-top whitespace-nowrap">
                        ยอดผป
                      </td>
                      <td className="py-2.5 px-3 align-top">
                        <div className="font-semibold text-[#243040]">
                          ยอดผู้ป่วย / ปีงบประมาณ (ราย)
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5">
                          กรอกยอดผู้ป่วยรวมรายปีงบประมาณ (ต.ค.–ก.ย.) เพื่อคำนวณอัตรา KPI (หากเว้นว่างจะใช้จำนวนเคสในระบบถึง{' '}
                          {todayThaiLabel})
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono text-slate-400 align-top">
                        —
                      </td>
                      {fiveYearReport.years.map((y) => {
                        const inputVal =
                          y.manualPatientCount !== null ? String(y.manualPatientCount) : '';
                        return (
                          <td
                            key={`vol_${y.yearCe}`}
                            className={`py-2 px-2.5 text-right align-top border-l border-pblue-100 ${
                              y.isCurrentYear ? 'bg-pblue-50/60' : ''
                            }`}
                          >
                            <div className="inline-flex items-center justify-end gap-1">
                              <input
                                type="number"
                                min={0}
                                step={1}
                                aria-label={`ยอดผู้ป่วยปีงบประมาณ ${y.yearBe}`}
                                value={inputVal}
                                onChange={(e) =>
                                  handleAnnualPatientCountChange(y.yearCe, e.target.value)
                                }
                                placeholder={String(y.systemPatientCount)}
                                className="w-20 bg-white border border-pblue-300 focus:border-pblue-600 focus:outline-none rounded-md px-2 py-1 text-xs text-right font-mono tabular-nums font-semibold text-slate-900"
                              />
                              {y.manualPatientCount !== null && (
                                <button
                                  type="button"
                                  onClick={() => handleAnnualPatientCountChange(y.yearCe, '')}
                                  title="ล้างยอดที่กรอก ใช้ยอดจากระบบ"
                                  className="no-print p-1 text-slate-400 hover:text-rose-700 rounded hover:bg-white"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            <div className="text-[10px] font-mono tabular-nums text-slate-500 mt-1">
                              ในระบบ: {y.systemPatientCount.toLocaleString('th-TH')} ราย
                            </div>
                          </td>
                        );
                      })}
                    </tr>

                    {/* KPI Rows by Standard */}
                    {groupedDefinitionsByStandard.map((grp) => (
                      <React.Fragment key={grp.meta.id}>
                        <tr className="bg-pblue-50/75 border-t border-pblue-200/80">
                          <td colSpan={3 + fiveYearReport.years.length} className="py-2 px-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-pblue-900 text-xs">
                                {grp.meta.numberLabel}: {grp.meta.title}
                              </span>
                              <span className="text-[11px] font-mono tabular-nums text-slate-600">
                                {grp.defs.length} ตัวชี้วัด
                              </span>
                            </div>
                          </td>
                        </tr>

                        {grp.defs.map((def) => {
                          const globalIdx = ANESTHESIA_KPI_DEFINITIONS.findIndex(
                            (d) => d.id === def.id,
                          );
                          const isCellDrawerOpen = selectedFiveYearCell?.kpiId === def.id;
                          const selectedYearCol = isCellDrawerOpen
                            ? fiveYearReport.years.find(
                                (y) => y.yearCe === selectedFiveYearCell?.yearCe,
                              ) ?? null
                            : null;
                          const selectedCellRow =
                            selectedYearCol && globalIdx >= 0
                              ? selectedYearCol.report.rows[globalIdx]
                              : null;

                          const anyFail = fiveYearReport.years.some(
                            (y) => y.report.rows[globalIdx]?.status === 'fail',
                          );

                          return (
                            <React.Fragment key={def.id}>
                              <tr
                                className={`transition-colors ${
                                  anyFail
                                    ? 'bg-rose-50/20 hover:bg-rose-50/40'
                                    : 'bg-white hover:bg-slate-50/80'
                                }`}
                              >
                                <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-slate-700 align-top whitespace-nowrap">
                                  {def.code}
                                </td>
                                <td className="py-2.5 px-3 align-top">
                                  <div className="font-medium text-slate-900 leading-relaxed">
                                    {def.title}
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    {def.sourceHint}
                                  </div>
                                </td>
                                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 align-top whitespace-nowrap">
                                  {formatKpiTarget(def)}
                                </td>

                                {fiveYearReport.years.map((y) => {
                                  const cellRow = y.report.rows[globalIdx];
                                  if (!cellRow) return <td key={y.yearCe} />;
                                  const isSelected =
                                    selectedFiveYearCell?.kpiId === def.id &&
                                    selectedFiveYearCell?.yearCe === y.yearCe;
                                  const ratioStr = formatKpiRatioCompact(cellRow);

                                  return (
                                    <td
                                      key={`${def.id}_${y.yearCe}`}
                                      className={`p-1.5 text-right align-top border-l border-slate-100 ${
                                        y.isCurrentYear ? 'bg-pblue-50/25' : ''
                                      }`}
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openFiveYearCell(def.id, y.yearCe, cellRow)
                                        }
                                        title={`คลิกเพื่อแก้ไขยอดหรือดูเคส พ.ศ. ${y.yearBe}`}
                                        className={`w-full text-right rounded-md px-2 py-1 transition-colors ${
                                          isSelected
                                            ? 'bg-pblue-100 ring-1 ring-pblue-500'
                                            : 'hover:bg-slate-100/90'
                                        }`}
                                      >
                                        <div
                                          className={`font-mono tabular-nums font-bold text-xs ${
                                            cellRow.status === 'fail'
                                              ? 'text-rose-700'
                                              : cellRow.status === 'pass'
                                                ? 'text-emerald-700'
                                                : 'text-slate-400'
                                          }`}
                                        >
                                          {formatKpiActual(cellRow)}
                                        </div>
                                        <div className="font-mono tabular-nums text-[10px] text-slate-500 mt-0.5">
                                          {ratioStr}
                                        </div>
                                        {(cellRow.isOverridden ||
                                          cellRow.matchedCases.length > 0) && (
                                          <div className="flex items-center justify-end gap-1 mt-0.5">
                                            {cellRow.isOverridden && (
                                              <span className="text-[9px] text-pblue-700 font-medium">
                                                แก้ไขเอง
                                              </span>
                                            )}
                                            {cellRow.matchedCases.length > 0 && (
                                              <span className="text-[10px] text-rose-700 font-medium">
                                                {cellRow.matchedCases.length} เคส
                                              </span>
                                            )}
                                          </div>
                                        )}
                                      </button>
                                    </td>
                                  );
                                })}
                              </tr>

                              {isCellDrawerOpen && selectedYearCol && selectedCellRow && (
                                <tr className="no-print bg-pblue-50/45">
                                  <td
                                    colSpan={3 + fiveYearReport.years.length}
                                    className="px-4 py-3 border-t border-b border-pblue-200 space-y-3"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                      <div className="font-semibold text-pblue-950">
                                        ข้อ {def.code} · ปีงบฯ {selectedYearCol.yearBe} (
                                        {selectedYearCol.cutoffLabel}) —{' '}
                                        <span className="font-normal text-slate-600">
                                          {selectedCellRow.autoDetail}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-1.5">
                                        {selectedCellRow.isOverridden && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              clearFiveYearCellOverride(
                                                def.id,
                                                selectedYearCol.yearCe,
                                              )
                                            }
                                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                                          >
                                            <RotateCcw className="w-3 h-3" />
                                            คืนค่าอัตโนมัติ
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => setSelectedFiveYearCell(null)}
                                          className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-300 rounded hover:bg-slate-50"
                                        >
                                          ปิด
                                        </button>
                                      </div>
                                    </div>

                                    <div className="flex flex-wrap items-end gap-3 text-xs">
                                      <label className="flex flex-col gap-1">
                                        <span className="text-[11px] font-medium text-slate-600">
                                          {def.unit === 'count'
                                            ? 'จำนวนครั้ง'
                                            : 'ตัวตั้ง (ผ่าน/พบ)'}
                                        </span>
                                        <input
                                          type="number"
                                          min={0}
                                          step="any"
                                          value={editDraft.numerator}
                                          onChange={(e) =>
                                            setEditDraft((d) => ({
                                              ...d,
                                              numerator: e.target.value,
                                            }))
                                          }
                                          placeholder="เช่น 0"
                                          className="w-28 bg-white border border-slate-300 rounded-md px-2.5 py-1 text-xs font-mono tabular-nums"
                                        />
                                      </label>
                                      {def.unit === 'percent' && (
                                        <>
                                          <label className="flex flex-col gap-1">
                                            <span className="text-[11px] font-medium text-slate-600">
                                              ตัวหาร (ทั้งหมด)
                                            </span>
                                            <input
                                              type="number"
                                              min={0}
                                              step="any"
                                              value={editDraft.denominator}
                                              onChange={(e) =>
                                                setEditDraft((d) => ({
                                                  ...d,
                                                  denominator: e.target.value,
                                                }))
                                              }
                                              placeholder="เช่น 100"
                                              className="w-28 bg-white border border-slate-300 rounded-md px-2.5 py-1 text-xs font-mono tabular-nums"
                                            />
                                          </label>
                                          <label className="flex flex-col gap-1">
                                            <span className="text-[11px] font-medium text-slate-600">
                                              หรือระบุ % โดยตรง
                                            </span>
                                            <input
                                              type="number"
                                              min={0}
                                              max={100}
                                              step="0.1"
                                              value={editDraft.directValue}
                                              onChange={(e) =>
                                                setEditDraft((d) => ({
                                                  ...d,
                                                  directValue: e.target.value,
                                                }))
                                              }
                                              placeholder="เช่น 95.5"
                                              className="w-28 bg-white border border-slate-300 rounded-md px-2.5 py-1 text-xs font-mono tabular-nums"
                                            />
                                          </label>
                                        </>
                                      )}
                                      <label className="flex flex-col gap-1 flex-1 min-w-[180px]">
                                        <span className="text-[11px] font-medium text-slate-600">
                                          หมายเหตุ
                                        </span>
                                        <input
                                          type="text"
                                          value={editDraft.note}
                                          onChange={(e) =>
                                            setEditDraft((d) => ({ ...d, note: e.target.value }))
                                          }
                                          placeholder="บันทึกเพิ่มเติม..."
                                          className="w-full bg-white border border-slate-300 rounded-md px-2.5 py-1 text-xs"
                                        />
                                      </label>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          commitFiveYearCell(def.id, selectedYearCol.yearCe)
                                        }
                                        className="px-3 py-1.5 text-xs font-semibold text-white bg-pblue-600 rounded-md hover:bg-pblue-700 whitespace-nowrap"
                                      >
                                        บันทึกยอดปีงบฯ {selectedYearCol.yearBe}
                                      </button>
                                    </div>

                                    {selectedCellRow.matchedCases.length > 0 && (
                                      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-48 overflow-y-auto">
                                        {selectedCellRow.matchedCases.map((c) => (
                                          <button
                                            key={`${def.id}_${selectedYearCol.yearCe}_${c.record.id}`}
                                            type="button"
                                            onClick={() => openPatientRecord(c.record)}
                                            className="w-full px-3 py-2 text-left hover:bg-pblue-50/50 transition-colors flex flex-wrap items-center justify-between gap-2 text-xs"
                                          >
                                            <div className="min-w-0">
                                              <span className="font-mono tabular-nums text-slate-500 mr-2">
                                                HN {c.record.hn || '—'}
                                              </span>
                                              <span className="font-semibold text-slate-900">
                                                {c.record.patientName || 'ไม่ระบุชื่อ'}
                                              </span>
                                              <span className="text-slate-600 ml-2 text-[11px]">
                                                · {c.reason}
                                              </span>
                                            </div>
                                            <span className="font-mono tabular-nums text-[11px] text-pblue-800 whitespace-nowrap">
                                              {c.record.dateOfOperation
                                                ? formatThaiDateBE(c.record.dateOfOperation)
                                                : 'ไม่ระบุวันผ่าตัด'}
                                              {' · เปิดเคส →'}
                                            </span>
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            /* Single-Scope Detail KPI Table */
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap w-14">ข้อ</th>
                      <th className="py-2.5 px-3 font-semibold min-w-[280px]">
                        ตัวชี้วัดตามมาตรฐาน
                      </th>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap text-right">
                        ยอดผป (ตัวตั้ง / ตัวหาร)
                      </th>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap text-right">
                        ผลลัพธ์
                      </th>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap text-right">
                        เป้าหมาย
                      </th>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap text-center">
                        สถานะ
                      </th>
                      <th className="no-print py-2.5 px-3 font-semibold whitespace-nowrap text-right">
                        จัดการ
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {groupedByStandardSingle.map((grp) => (
                      <React.Fragment key={grp.meta.id}>
                        <tr className="bg-pblue-50/75 border-t border-pblue-200/80">
                          <td colSpan={7} className="py-2 px-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-pblue-900 text-xs">
                                {grp.meta.numberLabel}: {grp.meta.title}
                              </span>
                              <span className="text-[11px] font-mono tabular-nums text-slate-600">
                                {grp.rows.length} ตัวชี้วัด
                              </span>
                            </div>
                          </td>
                        </tr>

                        {grp.rows.map((row) => {
                          const isEditing = editingKpiId === row.id;
                          const isCasesOpen = expandedCasesKpiId === row.id;
                          const hasCases = row.matchedCases.length > 0;
                          return (
                            <React.Fragment key={row.id}>
                              <tr
                                className={`transition-colors ${
                                  row.status === 'fail'
                                    ? 'bg-rose-50/35 hover:bg-rose-50/60'
                                    : 'bg-white hover:bg-slate-50/80'
                                }`}
                              >
                                <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-slate-700 align-top whitespace-nowrap">
                                  {row.code}
                                </td>
                                <td className="py-2.5 px-3 align-top">
                                  <div className="font-medium text-slate-900 leading-relaxed">
                                    {row.title}
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    {row.autoDetail || row.sourceHint}
                                    {row.manualNote && (
                                      <span className="text-pblue-800 ml-1.5">
                                        · หมายเหตุ: {row.manualNote}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 align-top whitespace-nowrap">
                                  {row.unit === 'count' ? (
                                    <span>
                                      {row.numerator !== null ? `${row.numerator} ครั้ง` : '—'}
                                    </span>
                                  ) : row.numerator !== null && row.denominator !== null ? (
                                    <span>
                                      {row.numerator} / {row.denominator}
                                    </span>
                                  ) : row.denominator !== null ? (
                                    <span className="text-slate-400">— / {row.denominator}</span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                  {hasCases && (
                                    <div className="mt-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedCasesKpiId(isCasesOpen ? null : row.id)
                                        }
                                        className="no-print font-sans text-[11px] font-medium text-rose-700 hover:underline whitespace-nowrap"
                                      >
                                        {isCasesOpen
                                          ? 'ซ่อนรายชื่อ ▲'
                                          : `ดูเคส (${row.matchedCases.length}) ▼`}
                                      </button>
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold align-top whitespace-nowrap">
                                  <span
                                    className={
                                      row.status === 'fail'
                                        ? 'text-rose-700'
                                        : row.status === 'pass'
                                          ? 'text-emerald-700'
                                          : 'text-slate-400'
                                    }
                                  >
                                    {formatKpiActual(row)}
                                  </span>
                                  {row.isOverridden && (
                                    <div className="font-sans text-[10px] font-normal text-pblue-700">
                                      แก้ไขเอง
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 align-top whitespace-nowrap">
                                  {formatKpiTarget(row)}
                                </td>
                                <td className="py-2.5 px-3 text-center align-top whitespace-nowrap">
                                  {row.status === 'pass' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 text-[11px] font-semibold">
                                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                                      ผ่านเกณฑ์
                                    </span>
                                  ) : row.status === 'fail' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-200 bg-rose-50 text-rose-800 text-[11px] font-semibold">
                                      <AlertTriangle className="w-3 h-3 shrink-0" />
                                      ไม่ผ่านเกณฑ์
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-500 text-[11px] font-medium">
                                      รอบันทึก
                                    </span>
                                  )}
                                </td>
                                <td className="no-print py-2.5 px-3 text-right align-top whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => openEditRowSingle(row)}
                                      title="กรอกหรือแก้ไขยอดตัวชี้วัดนี้"
                                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-pblue-800 bg-pblue-50 border border-pblue-200 rounded hover:bg-pblue-100 transition-colors whitespace-nowrap shrink-0"
                                    >
                                      <Edit3 className="w-3 h-3" />
                                      {isEditing ? 'ปิด' : 'กรอกยอด'}
                                    </button>
                                    {row.isOverridden && (
                                      <button
                                        type="button"
                                        onClick={() => clearOverrideRowSingle(row.id)}
                                        title="คืนค่าการคำนวณอัตโนมัติ"
                                        className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
                                      >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>

                              {isEditing && (
                                <tr className="no-print bg-pblue-50/40">
                                  <td colSpan={7} className="px-4 py-3">
                                    <div className="flex flex-wrap items-end gap-3 text-xs">
                                      <label className="flex flex-col gap-1">
                                        <span className="text-[11px] font-medium text-slate-600">
                                          {row.unit === 'count'
                                            ? 'จำนวนครั้ง'
                                            : 'ตัวตั้ง (ผ่าน/พบ)'}
                                        </span>
                                        <input
                                          type="number"
                                          min={0}
                                          step="any"
                                          value={editDraft.numerator}
                                          onChange={(e) =>
                                            setEditDraft((d) => ({
                                              ...d,
                                              numerator: e.target.value,
                                            }))
                                          }
                                          placeholder="เช่น 0"
                                          className="w-28 bg-white border border-slate-300 rounded-md px-2.5 py-1 text-xs font-mono tabular-nums"
                                        />
                                      </label>
                                      {row.unit === 'percent' && (
                                        <>
                                          <label className="flex flex-col gap-1">
                                            <span className="text-[11px] font-medium text-slate-600">
                                              ตัวหาร (ทั้งหมด)
                                            </span>
                                            <input
                                              type="number"
                                              min={0}
                                              step="any"
                                              value={editDraft.denominator}
                                              onChange={(e) =>
                                                setEditDraft((d) => ({
                                                  ...d,
                                                  denominator: e.target.value,
                                                }))
                                              }
                                              placeholder="เช่น 100"
                                              className="w-28 bg-white border border-slate-300 rounded-md px-2.5 py-1 text-xs font-mono tabular-nums"
                                            />
                                          </label>
                                          <label className="flex flex-col gap-1">
                                            <span className="text-[11px] font-medium text-slate-600">
                                              หรือระบุ % โดยตรง
                                            </span>
                                            <input
                                              type="number"
                                              min={0}
                                              max={100}
                                              step="0.1"
                                              value={editDraft.directValue}
                                              onChange={(e) =>
                                                setEditDraft((d) => ({
                                                  ...d,
                                                  directValue: e.target.value,
                                                }))
                                              }
                                              placeholder="เช่น 95.5"
                                              className="w-28 bg-white border border-slate-300 rounded-md px-2.5 py-1 text-xs font-mono tabular-nums"
                                            />
                                          </label>
                                        </>
                                      )}
                                      <label className="flex flex-col gap-1 flex-1 min-w-[180px]">
                                        <span className="text-[11px] font-medium text-slate-600">
                                          หมายเหตุ
                                        </span>
                                        <input
                                          type="text"
                                          value={editDraft.note}
                                          onChange={(e) =>
                                            setEditDraft((d) => ({ ...d, note: e.target.value }))
                                          }
                                          placeholder="บันทึกเพิ่มเติม..."
                                          className="w-full bg-white border border-slate-300 rounded-md px-2.5 py-1 text-xs"
                                        />
                                      </label>
                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => commitEditRowSingle(row.id)}
                                          className="px-3 py-1.5 text-xs font-semibold text-white bg-pblue-600 rounded-md hover:bg-pblue-700 whitespace-nowrap"
                                        >
                                          บันทึกยอด
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditingKpiId(null)}
                                          className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                                        >
                                          ยกเลิก
                                        </button>
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}

                              {isCasesOpen && hasCases && (
                                <tr className="bg-slate-50/70">
                                  <td colSpan={7} className="px-4 py-2.5">
                                    <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-56 overflow-y-auto">
                                      {row.matchedCases.map((c) => (
                                        <button
                                          key={`${row.id}_${c.record.id}`}
                                          type="button"
                                          onClick={() => openPatientRecord(c.record)}
                                          className="w-full px-3 py-2 text-left hover:bg-pblue-50/50 transition-colors flex flex-wrap items-center justify-between gap-2 text-xs"
                                        >
                                          <div className="min-w-0">
                                            <span className="font-mono tabular-nums text-slate-500 mr-2">
                                              HN {c.record.hn || '—'}
                                            </span>
                                            <span className="font-semibold text-slate-900">
                                              {c.record.patientName || 'ไม่ระบุชื่อ'}
                                            </span>
                                            <span className="text-slate-600 ml-2 text-[11px]">
                                              · {c.reason}
                                            </span>
                                          </div>
                                          <span className="font-mono tabular-nums text-[11px] text-pblue-800 whitespace-nowrap">
                                            {c.record.dateOfOperation
                                              ? formatThaiDateBE(c.record.dateOfOperation)
                                              : 'ไม่ระบุวันผ่าตัด'}
                                            {' · เปิดเคส →'}
                                          </span>
                                        </button>
                                      ))}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
