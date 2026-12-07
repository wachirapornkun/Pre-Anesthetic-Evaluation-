import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronRight, ChevronUp } from 'lucide-react';
import {
  formatThaiDayMeta,
  formatThaiMonthYearLabel,
  getEffectiveScheduleType,
  getRecordDayKey,
  getTodayIsoDate,
  isPostOpEligible,
  isPostOpVisited,
  isPreOpVisited,
  isSurgeryPostponed,
  PreAnestheticEvaluation,
} from '../types/evaluation';
import { getIntegerChartAxis } from './DashboardCharts';
import { formatOperationDisplay } from '../utils/operationParser';

export interface DailyScheduleStatsSectionProps {
  /** Active (non-cancelled) records already filtered by ward, operation, and ASA */
  recordsBeforeMonthAndSchedule: PreAnestheticEvaluation[];
  /** Cancelled records scoped by ward/schedule for optional daily note */
  cancelledRecords?: PreAnestheticEvaluation[];
  activeMonth: string;
  scheduleFilter: 'ALL' | 'elective' | 'emergency';
  onSelectScheduleFilter: (next: 'ALL' | 'elective' | 'emergency') => void;
  onSelectRecord: (record: PreAnestheticEvaluation) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

interface DailyStatRow {
  dayKey: string;
  monthKey: string;
  shortLabel: string;
  axisLabel: string;
  fullLabel: string;
  weekdayShort: string;
  relativeTag: string;
  total: number;
  electiveCount: number;
  emergencyCount: number;
  electivePct: number;
  emergencyPct: number;
  preOpVisited: number;
  postOpDone: number;
  postOpTarget: number;
  postponed: number;
  cancelledCount: number;
  records: PreAnestheticEvaluation[];
}

type DailyRangeMode = 'LATEST_MONTH' | 'LAST_14' | 'LAST_30' | 'ALL_DAYS';

function buildEmptyCalendarDays(monthKey: string): string[] {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return [];
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return [];
  }
  const daysInMonth = new Date(year, month, 0).getDate();
  const out: string[] = [];
  for (let d = 1; d <= daysInMonth; d += 1) {
    out.push(`${m[1]}-${m[2]}-${String(d).padStart(2, '0')}`);
  }
  return out;
}

export function DailyScheduleStatsSection({
  recordsBeforeMonthAndSchedule,
  cancelledRecords = [],
  activeMonth,
  scheduleFilter,
  onSelectScheduleFilter,
  onSelectRecord,
  isCollapsed,
  onToggleCollapse,
}: DailyScheduleStatsSectionProps) {
  const [rangeSelection, setRangeSelection] = useState<string>('LATEST_MONTH');
  const [chartMode, setChartMode] = useState<'stacked' | 'grouped'>('stacked');
  const [includeEmptyDays, setIncludeEmptyDays] = useState<boolean>(false);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);
  const [expandedDay, setExpandedDay] = useState<string | null>(null);
  const [showAllRows, setShowAllRows] = useState<boolean>(false);
  const [internalCollapsed, setInternalCollapsed] = useState<boolean>(false);

  const effectiveCollapsed = isCollapsed ?? internalCollapsed;
  const handleToggleCollapse = () => {
    if (onToggleCollapse) {
      onToggleCollapse();
    } else {
      setInternalCollapsed((prev) => !prev);
    }
  };

  const todayIso = getTodayIsoDate();

  // Group all records by dayKey first
  const { allDailyMap, availableMonths } = useMemo(() => {
    const map = new Map<
      string,
      {
        dayKey: string;
        monthKey: string;
        total: number;
        electiveCount: number;
        emergencyCount: number;
        preOpVisited: number;
        postOpDone: number;
        postOpTarget: number;
        postponed: number;
        cancelledCount: number;
        records: PreAnestheticEvaluation[];
      }
    >();

    const getOrCreate = (dayKey: string) => {
      const existing = map.get(dayKey);
      if (existing) return existing;
      const meta = formatThaiDayMeta(dayKey);
      const fresh = {
        dayKey,
        monthKey: meta.monthKey,
        total: 0,
        electiveCount: 0,
        emergencyCount: 0,
        preOpVisited: 0,
        postOpDone: 0,
        postOpTarget: 0,
        postponed: 0,
        cancelledCount: 0,
        records: [] as PreAnestheticEvaluation[],
      };
      map.set(dayKey, fresh);
      return fresh;
    };

    recordsBeforeMonthAndSchedule.forEach((r) => {
      const dayKey = getRecordDayKey(r);
      const acc = getOrCreate(dayKey);
      acc.total += 1;
      if (getEffectiveScheduleType(r) === 'emergency') {
        acc.emergencyCount += 1;
      } else {
        acc.electiveCount += 1;
      }
      if (isPreOpVisited(r)) acc.preOpVisited += 1;
      if (isPostOpVisited(r)) acc.postOpDone += 1;
      if (isPostOpEligible(r, todayIso)) acc.postOpTarget += 1;
      if (isSurgeryPostponed(r)) acc.postponed += 1;
      acc.records.push(r);
    });

    cancelledRecords.forEach((r) => {
      const dayKey = getRecordDayKey(r);
      const acc = getOrCreate(dayKey);
      acc.cancelledCount += 1;
    });

    const monthsSet = new Set<string>();
    map.forEach((v) => {
      if (v.monthKey && v.monthKey !== 'UNDATED') {
        monthsSet.add(v.monthKey);
      }
    });
    const months = Array.from(monthsSet).sort((a, b) => b.localeCompare(a));

    return { allDailyMap: map, availableMonths: months };
  }, [recordsBeforeMonthAndSchedule, cancelledRecords, todayIso]);

  // Effective range follows top dashboard monthFilter whenever a specific month is selected
  const effectiveRange =
    activeMonth !== 'ALL' ? activeMonth : rangeSelection;
  const resolvedMonthKey =
    effectiveRange === 'LATEST_MONTH'
      ? availableMonths[0] || null
      : /^\d{4}-\d{2}$/.test(effectiveRange)
      ? effectiveRange
      : null;

  // Build rows for the active range
  const { chartRows, tableRows, undatedRow } = useMemo(() => {
    const toRow = (dayKey: string): DailyStatRow => {
      const meta = formatThaiDayMeta(dayKey);
      const raw = allDailyMap.get(dayKey);
      const total = raw?.total ?? 0;
      const electiveCount = raw?.electiveCount ?? 0;
      const emergencyCount = raw?.emergencyCount ?? 0;
      const sortedRecords = raw
        ? [...raw.records].sort((a, b) => {
            const aEmerg = getEffectiveScheduleType(a) === 'emergency' ? 1 : 0;
            const bEmerg = getEffectiveScheduleType(b) === 'emergency' ? 1 : 0;
            if (aEmerg !== bEmerg) return aEmerg - bEmerg;
            return (a.operationTime || '').localeCompare(b.operationTime || '');
          })
        : [];

      return {
        dayKey,
        monthKey: meta.monthKey,
        shortLabel: meta.shortLabel,
        axisLabel: meta.axisLabel,
        fullLabel: meta.fullLabel,
        weekdayShort: meta.weekdayShort,
        relativeTag: meta.relativeTag,
        total,
        electiveCount,
        emergencyCount,
        electivePct: total > 0 ? Math.round((electiveCount / total) * 1000) / 10 : 0,
        emergencyPct: total > 0 ? Math.round((emergencyCount / total) * 1000) / 10 : 0,
        preOpVisited: raw?.preOpVisited ?? 0,
        postOpDone: raw?.postOpDone ?? 0,
        postOpTarget: raw?.postOpTarget ?? 0,
        postponed: raw?.postponed ?? 0,
        cancelledCount: raw?.cancelledCount ?? 0,
        records: sortedRecords,
      };
    };

    const allDatedKeys = Array.from(allDailyMap.keys())
      .filter((k) => k !== 'UNDATED')
      .sort((a, b) => a.localeCompare(b));

    let selectedDatedKeys: string[] = [];

    if (activeMonth === 'UNDATED') {
      selectedDatedKeys = [];
    } else if (resolvedMonthKey) {
      if (includeEmptyDays) {
        selectedDatedKeys = buildEmptyCalendarDays(resolvedMonthKey);
      } else {
        selectedDatedKeys = allDatedKeys.filter(
          (k) => allDailyMap.get(k)?.monthKey === resolvedMonthKey && (allDailyMap.get(k)?.total ?? 0) > 0,
        );
      }
    } else if (effectiveRange === ('LAST_14' satisfies DailyRangeMode)) {
      const nonEmpty = allDatedKeys.filter((k) => (allDailyMap.get(k)?.total ?? 0) > 0);
      selectedDatedKeys = nonEmpty.slice(-14);
    } else if (effectiveRange === ('LAST_30' satisfies DailyRangeMode)) {
      const nonEmpty = allDatedKeys.filter((k) => (allDailyMap.get(k)?.total ?? 0) > 0);
      selectedDatedKeys = nonEmpty.slice(-30);
    } else {
      selectedDatedKeys = allDatedKeys.filter((k) => (allDailyMap.get(k)?.total ?? 0) > 0);
    }

    const ascRows = selectedDatedKeys.map(toRow);
    const descRows = [...ascRows].sort((a, b) => b.dayKey.localeCompare(a.dayKey));
    const rawUndated = allDailyMap.get('UNDATED');
    const undated =
      rawUndated && rawUndated.total > 0 && (activeMonth === 'ALL' || activeMonth === 'UNDATED')
        ? toRow('UNDATED')
        : null;

    if (activeMonth === 'UNDATED' && undated) {
      return { chartRows: [] as DailyStatRow[], tableRows: [undated], undatedRow: undated };
    }

    return {
      chartRows: ascRows.slice(-45), // keep SVG legible if ALL_DAYS spans many months
      tableRows: undated && effectiveRange === 'ALL_DAYS' ? [...descRows, undated] : descRows,
      undatedRow: undated,
    };
  }, [allDailyMap, activeMonth, effectiveRange, resolvedMonthKey, includeEmptyDays]);

  const summary = useMemo(() => {
    const activeDayRows = tableRows.filter((r) => r.total > 0);
    const activeDaysCount = activeDayRows.length;
    let total = 0;
    let elective = 0;
    let emergency = 0;
    let preOpVisited = 0;
    let postOpDone = 0;
    let postOpTarget = 0;
    let postponed = 0;
    let maxDayRow: DailyStatRow | null = null;

    for (const r of tableRows) {
      total += r.total;
      elective += r.electiveCount;
      emergency += r.emergencyCount;
      preOpVisited += r.preOpVisited;
      postOpDone += r.postOpDone;
      postOpTarget += r.postOpTarget;
      postponed += r.postponed;
      if (r.dayKey !== 'UNDATED' && r.total > 0 && (!maxDayRow || r.total > maxDayRow.total)) {
        maxDayRow = r;
      }
    }

    const avgPerDay = activeDaysCount > 0 ? total / activeDaysCount : 0;
    const avgElectivePerDay = activeDaysCount > 0 ? elective / activeDaysCount : 0;
    const avgEmergencyPerDay = activeDaysCount > 0 ? emergency / activeDaysCount : 0;

    return {
      activeDaysCount,
      total,
      elective,
      emergency,
      electivePct: total > 0 ? Math.round((elective / total) * 1000) / 10 : 0,
      emergencyPct: total > 0 ? Math.round((emergency / total) * 1000) / 10 : 0,
      avgPerDay,
      avgElectivePerDay,
      avgEmergencyPerDay,
      preOpVisited,
      postOpDone,
      postOpTarget,
      postponed,
      maxDayRow,
    };
  }, [tableRows]);

  const activePoint = useMemo(() => {
    const key = hoveredDay ?? expandedDay;
    if (!key) return null;
    return tableRows.find((r) => r.dayKey === key) ?? null;
  }, [hoveredDay, expandedDay, tableRows]);

  const displayedTableRows = showAllRows ? tableRows : tableRows.slice(0, 12);

  // SVG Chart layout
  const rawMax = Math.max(
    1,
    ...chartRows.map((r) =>
      chartMode === 'stacked' ? r.total : Math.max(r.electiveCount, r.emergencyCount),
    ),
  );
  const { max: yMax, ticks: yTicks } = getIntegerChartAxis(rawMax);
  const chartHeight = 224;
  const padTop = 26;
  const padRight = 16;
  const padBottom = 46;
  const padLeft = 38;
  const plotH = chartHeight - padTop - padBottom;
  const baseY = padTop + plotH;
  const slotW = Math.max(
    22,
    Math.min(64, Math.floor(720 / Math.max(1, chartRows.length))),
  );
  const chartWidth = Math.max(540, padLeft + padRight + chartRows.length * slotW);
  const yFor = (val: number) => padTop + plotH * (1 - Math.max(0, val) / yMax);

  const periodTitleLabel = resolvedMonthKey
    ? formatThaiMonthYearLabel(resolvedMonthKey).fullLabel
    : effectiveRange === 'LAST_14'
    ? '14 วันผ่าตัดล่าสุด'
    : effectiveRange === 'LAST_30'
    ? '30 วันผ่าตัดล่าสุด'
    : effectiveRange === 'UNDATED'
    ? 'ไม่ระบุวันที่ผ่าตัด'
    : 'ทุกวันที่มีข้อมูล';

  const labelStep = chartRows.length > 22 ? 3 : chartRows.length > 13 ? 2 : 1;

  return (
    <div className="bg-white border border-pborder rounded-xl p-5 space-y-4">
      {/* Header & Controls */}
      <div
        className={`flex flex-wrap items-start justify-between gap-3 ${
          effectiveCollapsed ? '' : 'pb-3 border-b border-slate-100'
        }`}
      >
        <div className="flex items-start gap-2.5">
          <div className="p-2 rounded-lg bg-pblue-50 border border-pblue-100 text-pblue-700 shrink-0">
            <CalendarDays className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#243040]">
              สถิติผู้ป่วยรายวัน แยก Elective / Emergency (Daily Summary)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {effectiveCollapsed ? (
                <span className="font-mono tabular-nums text-slate-600">
                  <span className="font-sans">{periodTitleLabel}:</span>{' '}
                  รวม <strong className="text-[#243040]">{summary.total}</strong> ราย ({summary.activeDaysCount} วัน) ·{' '}
                  <span className="text-pblue-800 font-semibold">
                    Elective {summary.elective} ({summary.electivePct.toFixed(1)}%)
                  </span>{' '}
                  ·{' '}
                  <span className="text-prose-800 font-semibold">
                    Emergency {summary.emergency} ({summary.emergencyPct.toFixed(1)}%)
                  </span>{' '}
                  · เฉลี่ย {summary.avgPerDay.toFixed(1)} ราย/วัน
                </span>
              ) : (
                'สรุปยอดผู้ป่วยผ่าตัดรายวัน แยกประเภท Elective และ Emergency (E) · คลิกวันที่ในกราฟหรือตารางเพื่อดูรายชื่อผู้ป่วย'
              )}
            </p>
          </div>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 text-xs">
          {!effectiveCollapsed && (
            <>
              {activeMonth === 'ALL' ? (
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-slate-500 font-medium whitespace-nowrap">ช่วงแสดงผล:</span>
                  <select
                    value={rangeSelection}
                    onChange={(e) => {
                      setRangeSelection(e.target.value);
                      setExpandedDay(null);
                    }}
                    className="bg-white border border-pborder rounded-lg px-2.5 py-1 text-xs text-[#243040] focus:outline-none focus:border-pblue-400"
                  >
                    <option value="LATEST_MONTH">
                      เดือนล่าสุด{availableMonths[0] ? ` (${formatThaiMonthYearLabel(availableMonths[0]).shortLabel})` : ''}
                    </option>
                    <option value="LAST_14">14 วันผ่าตัดล่าสุด</option>
                    <option value="LAST_30">30 วันผ่าตัดล่าสุด</option>
                    <option value="ALL_DAYS">ทุกวันที่มีข้อมูล</option>
                    {availableMonths.map((mk) => (
                      <option key={`dm-${mk}`} value={mk}>
                        เฉพาะ {formatThaiMonthYearLabel(mk).fullLabel}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <span className="px-2.5 py-1 rounded-lg bg-pblue-50 border border-pblue-200 text-pblue-800 font-medium whitespace-nowrap">
                  กำลังแสดง: {periodTitleLabel}
                </span>
              )}

              {resolvedMonthKey && (
                <button
                  type="button"
                  onClick={() => setIncludeEmptyDays((prev) => !prev)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
                    includeEmptyDays
                      ? 'bg-pblue-50 border-pblue-300 text-pblue-800'
                      : 'bg-slate-50 border-pborder text-slate-600 hover:bg-slate-100'
                  }`}
                  title="สลับการแสดงวันหยุดที่ไม่มีเคสผ่าตัดในเดือนนี้"
                >
                  {includeEmptyDays ? 'ทุกวันในเดือน' : 'เฉพาะวันที่มีเคส'}
                </button>
              )}

              <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setChartMode('stacked')}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    chartMode === 'stacked'
                      ? 'bg-white text-[#243040] shadow-xs'
                      : 'text-slate-600 hover:text-[#243040]'
                  }`}
                >
                  แท่งซ้อน
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('grouped')}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    chartMode === 'grouped'
                      ? 'bg-white text-[#243040] shadow-xs'
                      : 'text-slate-600 hover:text-[#243040]'
                  }`}
                >
                  แท่งคู่
                </button>
              </div>
            </>
          )}

          <button
            type="button"
            onClick={handleToggleCollapse}
            aria-expanded={!effectiveCollapsed}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-pborder bg-slate-50 hover:bg-slate-100 text-xs font-medium text-[#243040] transition-colors whitespace-nowrap shrink-0"
          >
            {effectiveCollapsed ? (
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
        </div>
      </div>

      {!effectiveCollapsed && (
        <>

      {/* KPI Strip for Selected Period */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">
            รวมผู้ป่วย ({periodTitleLabel})
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-xl font-bold text-[#243040]">{summary.total}</span>
            <span className="text-xs text-slate-600">
              ราย ({summary.activeDaysCount} วัน)
            </span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            เฉลี่ย {summary.avgPerDay.toFixed(1)} ราย/วัน
            {summary.maxDayRow
              ? ` · สูงสุด ${summary.maxDayRow.total} (${summary.maxDayRow.axisLabel})`
              : ''}
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            onSelectScheduleFilter(scheduleFilter === 'elective' ? 'ALL' : 'elective')
          }
          className={`text-left rounded-xl border px-3.5 py-2.5 transition-all cursor-pointer ${
            scheduleFilter === 'elective'
              ? 'bg-pblue-50 border-pblue-400 ring-2 ring-pblue-300'
              : 'bg-pblue-50/60 border-pblue-200 hover:bg-pblue-50'
          }`}
          title="คลิกเพื่อกรองเฉพาะ Elective ทั้งแดชบอร์ด"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-pblue-800">
            <span>Elective (ผ่าตัดตามตาราง)</span>
            {scheduleFilter === 'elective' && (
              <span className="px-1.5 py-0.5 rounded bg-white border border-pblue-200 text-[10px]">
                กำลังกรอง
              </span>
            )}
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-xl font-bold text-pblue-800">{summary.elective}</span>
            <span className="text-xs text-slate-600">ราย ({summary.electivePct.toFixed(1)}%)</span>
          </div>
          <div className="text-[11px] text-slate-600 mt-0.5 font-mono tabular-nums">
            เฉลี่ย {summary.avgElectivePerDay.toFixed(1)} ราย/วัน
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            onSelectScheduleFilter(scheduleFilter === 'emergency' ? 'ALL' : 'emergency')
          }
          className={`text-left rounded-xl border px-3.5 py-2.5 transition-all cursor-pointer ${
            scheduleFilter === 'emergency'
              ? 'bg-prose-50 border-prose-400 ring-2 ring-prose-300'
              : 'bg-prose-50/60 border-prose-200 hover:bg-prose-50'
          }`}
          title="คลิกเพื่อกรองเฉพาะ Emergency ทั้งแดชบอร์ด"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-prose-800">
            <span>Emergency (E / ฉุกเฉิน)</span>
            {scheduleFilter === 'emergency' && (
              <span className="px-1.5 py-0.5 rounded bg-white border border-prose-200 text-[10px]">
                กำลังกรอง
              </span>
            )}
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-xl font-bold text-prose-800">{summary.emergency}</span>
            <span className="text-xs text-slate-600">ราย ({summary.emergencyPct.toFixed(1)}%)</span>
          </div>
          <div className="text-[11px] text-slate-600 mt-0.5 font-mono tabular-nums">
            เฉลี่ย {summary.avgEmergencyPerDay.toFixed(1)} ราย/วัน
          </div>
        </button>

        <div className="rounded-xl border border-pgreen-200 bg-pgreen-50/55 px-3.5 py-2.5">
          <div className="text-[11px] font-semibold text-pgreen-800">
            เยี่ยม Pre-op &amp; Post-op
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums text-xs text-slate-700">
            <span>
              Pre{' '}
              <strong className="text-base font-bold text-pblue-800">
                {summary.preOpVisited}/{summary.total}
              </strong>
            </span>
            <span className="text-slate-300">·</span>
            <span>
              Post{' '}
              <strong className="text-base font-bold text-pgreen-800">
                {summary.postOpDone}/{summary.postOpTarget}
              </strong>
            </span>
          </div>
          <div className="text-[11px] text-slate-600 mt-0.5 font-mono tabular-nums">
            เลื่อนผ่าตัดในช่วงนี้ {summary.postponed} ราย
          </div>
        </div>
      </div>

      {/* Daily Chart */}
      {chartRows.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-pborder rounded-lg">
          {undatedRow
            ? `มีข้อมูลที่ไม่ระบุวันที่ผ่าตัด/เยี่ยม ${undatedRow.total} ราย (ดูได้ในตารางด้านล่าง)`
            : 'ยังไม่มีข้อมูลผู้ป่วยรายวันตามเงื่อนไขที่เลือก'}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              {activePoint ? (
                <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-slate-700">
                  <strong className="font-sans text-[#243040]">{activePoint.fullLabel}:</strong>
                  <span>
                    รวม <strong>{activePoint.total}</strong> ราย
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="text-pblue-800 font-semibold">
                    Elective {activePoint.electiveCount} ({activePoint.electivePct.toFixed(0)}%)
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="text-prose-800 font-semibold">
                    Emergency {activePoint.emergencyCount} ({activePoint.emergencyPct.toFixed(0)}%)
                  </span>
                </div>
              ) : (
                <span className="text-slate-500">
                  นำเมาส์วางหรือคลิกแท่งกราฟรายวันเพื่อดูรายละเอียดผู้ป่วยในวันนั้น
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#72b1e4] inline-block" />
                <span>Elective</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#c98392] inline-block" />
                <span>Emergency (E)</span>
              </span>
            </div>
          </div>

          <div className="overflow-x-auto border border-pborder/70 rounded-lg bg-slate-50/35 p-2">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="w-full h-auto min-w-[520px] max-h-[225px] select-none"
              role="img"
              aria-label="กราฟสถิติผู้ป่วยรายวัน แยก Elective และ Emergency"
            >
              {yTicks.map((tick, idx) => {
                const y = yFor(tick);
                const isZero = idx === 0;
                return (
                  <g key={`dy-${tick}`}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={chartWidth - padRight}
                      y2={y}
                      stroke={isZero ? '#cbd5e1' : '#e2e8f0'}
                      strokeWidth={isZero ? 1.2 : 1}
                      strokeDasharray={isZero ? undefined : '3 3'}
                    />
                    <text
                      x={padLeft - 6}
                      y={y + 3.5}
                      textAnchor="end"
                      fontSize={9.5}
                      fill="#64748b"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {chartRows.map((row, idx) => {
                const cx = padLeft + slotW * (idx + 0.5);
                const isHovered = hoveredDay === row.dayKey;
                const isExpanded = expandedDay === row.dayKey;
                const isToday = row.dayKey === todayIso;
                const showTickLabel = idx % labelStep === 0 || idx === chartRows.length - 1 || isExpanded;

                const singleBarW =
                  chartMode === 'stacked'
                    ? Math.max(8, Math.min(28, slotW * 0.56))
                    : Math.max(5, Math.min(14, (slotW * 0.7) / 2));

                const elecDimmed = scheduleFilter === 'emergency';
                const emergDimmed = scheduleFilter === 'elective';

                const elecH = row.electiveCount > 0 ? Math.max(3, baseY - yFor(row.electiveCount)) : 0;
                const emergH = row.emergencyCount > 0 ? Math.max(3, baseY - yFor(row.emergencyCount)) : 0;
                const totalTopY = yFor(row.total);

                return (
                  <g
                    key={`dbar-${row.dayKey}`}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredDay(row.dayKey)}
                    onMouseLeave={() => setHoveredDay(null)}
                    onClick={() =>
                      setExpandedDay((prev) => (prev === row.dayKey ? null : row.dayKey))
                    }
                  >
                    <title>
                      {`${row.fullLabel}: รวม ${row.total} ราย (Elective ${row.electiveCount} / E ${row.emergencyCount})`}
                    </title>

                    <rect
                      x={padLeft + slotW * idx + 1}
                      y={padTop - 4}
                      width={Math.max(4, slotW - 2)}
                      height={plotH + 10}
                      rx={4}
                      fill={isExpanded ? '#e0f0fc' : isHovered ? '#f1f7fd' : 'transparent'}
                    />

                    {chartMode === 'stacked' ? (
                      <>
                        {/* Elective bottom segment */}
                        {row.electiveCount > 0 && (
                          <rect
                            x={cx - singleBarW / 2}
                            y={baseY - elecH}
                            width={singleBarW}
                            height={elecH}
                            rx={row.emergencyCount === 0 ? 3 : 1}
                            fill="#72b1e4"
                            opacity={elecDimmed ? 0.28 : isHovered || isExpanded ? 1 : 0.92}
                          />
                        )}
                        {/* Emergency top segment */}
                        {row.emergencyCount > 0 && (
                          <rect
                            x={cx - singleBarW / 2}
                            y={Math.min(baseY - elecH - emergH, totalTopY)}
                            width={singleBarW}
                            height={Math.max(3, baseY - elecH - Math.min(baseY - elecH - emergH, totalTopY))}
                            rx={3}
                            fill="#c98392"
                            opacity={emergDimmed ? 0.28 : isHovered || isExpanded ? 1 : 0.94}
                          />
                        )}
                        {row.total > 0 && slotW >= 24 && (
                          <text
                            x={cx}
                            y={Math.max(12, totalTopY - 4)}
                            textAnchor="middle"
                            fontSize={9}
                            fontWeight={600}
                            fill="#243040"
                            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                          >
                            {row.total}
                          </text>
                        )}
                      </>
                    ) : (
                      <>
                        {row.electiveCount > 0 && (
                          <rect
                            x={cx - singleBarW - 1}
                            y={baseY - elecH}
                            width={singleBarW}
                            height={elecH}
                            rx={2.5}
                            fill="#72b1e4"
                            opacity={elecDimmed ? 0.28 : 0.94}
                          />
                        )}
                        {row.emergencyCount > 0 && (
                          <rect
                            x={cx + 1}
                            y={baseY - emergH}
                            width={singleBarW}
                            height={emergH}
                            rx={2.5}
                            fill="#c98392"
                            opacity={emergDimmed ? 0.28 : 0.95}
                          />
                        )}
                      </>
                    )}

                    {/* X-axis label */}
                    {showTickLabel && (
                      <>
                        <text
                          x={cx}
                          y={baseY + 14}
                          textAnchor="middle"
                          fontSize={9}
                          fontWeight={isExpanded || isToday ? 700 : 500}
                          fill={isExpanded ? '#255b87' : isToday ? '#23684c' : '#475569'}
                        >
                          {row.axisLabel}
                        </text>
                        <text
                          x={cx}
                          y={baseY + 26}
                          textAnchor="middle"
                          fontSize={8.5}
                          fill="#94a3b8"
                        >
                          {row.weekdayShort}
                        </text>
                      </>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}

      {/* Daily Breakdown Table */}
      {tableRows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1.5 pr-3 font-semibold whitespace-nowrap">วันที่ผ่าตัด / เยี่ยม</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">รวม (ราย)</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pblue-800">
                  Elective
                </th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-prose-800">
                  Emergency (E)
                </th>
                <th className="py-1.5 px-3 font-semibold whitespace-nowrap min-w-[120px]">
                  สัดส่วน Elective : E
                </th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">
                  เยี่ยม Pre-op
                </th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">Post-op</th>
                <th className="py-1.5 pl-2 font-semibold text-right whitespace-nowrap">เลื่อนผ่าตัด</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {displayedTableRows.map((row) => {
                const isExpanded = expandedDay === row.dayKey;
                const elecBarPct = row.total > 0 ? (row.electiveCount / row.total) * 100 : 0;
                const emergBarPct = row.total > 0 ? (row.emergencyCount / row.total) * 100 : 0;

                return (
                  <React.Fragment key={`drow-${row.dayKey}`}>
                    <tr
                      onClick={() =>
                        row.total > 0 &&
                        setExpandedDay((prev) => (prev === row.dayKey ? null : row.dayKey))
                      }
                      className={`transition-colors ${
                        row.total > 0 ? 'cursor-pointer' : ''
                      } ${
                        isExpanded
                          ? 'bg-pblue-50/75'
                          : row.total === 0
                          ? 'bg-slate-50/40 text-slate-400'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2 pr-3 font-sans whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {row.total > 0 ? (
                            isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-pblue-700 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )
                          ) : (
                            <span className="w-3.5 inline-block shrink-0" />
                          )}
                          <span className="font-semibold text-[#243040]">
                            {row.weekdayShort ? `${row.weekdayShort} ` : ''}
                            {row.shortLabel}
                          </span>
                          {row.relativeTag && (
                            <span className="px-1.5 py-0.5 rounded bg-pgreen-50 border border-pgreen-200 text-[10px] font-medium text-pgreen-800">
                              {row.relativeTag}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-bold text-[#243040]">
                        {row.total}
                      </td>
                      <td className="py-2 px-2 text-right font-semibold text-pblue-800 whitespace-nowrap">
                        {row.electiveCount}{' '}
                        {row.total > 0 && (
                          <span className="text-[10.5px] font-normal text-slate-500">
                            ({row.electivePct.toFixed(0)}%)
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right font-semibold text-prose-800 whitespace-nowrap">
                        {row.emergencyCount}{' '}
                        {row.total > 0 && (
                          <span className="text-[10.5px] font-normal text-slate-500">
                            ({row.emergencyPct.toFixed(0)}%)
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        {row.total > 0 ? (
                          <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex">
                            {row.electiveCount > 0 && (
                              <div
                                className="h-full bg-[#72b1e4]"
                                style={{ width: `${elecBarPct}%` }}
                              />
                            )}
                            {row.emergencyCount > 0 && (
                              <div
                                className="h-full bg-[#c98392]"
                                style={{ width: `${emergBarPct}%` }}
                              />
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-300">-</span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-700 whitespace-nowrap">
                        {row.total > 0 ? `${row.preOpVisited}/${row.total}` : '-'}
                      </td>
                      <td className="py-2 px-2 text-right text-pgreen-800 whitespace-nowrap">
                        {row.postOpTarget > 0 ? `${row.postOpDone}/${row.postOpTarget}` : '-'}
                      </td>
                      <td
                        className={`py-2 pl-2 text-right whitespace-nowrap ${
                          row.postponed > 0 ? 'font-semibold text-pyellow-800' : 'text-slate-500'
                        }`}
                      >
                        {row.postponed}
                      </td>
                    </tr>

                    {isExpanded && row.records.length > 0 && (
                      <tr>
                        <td colSpan={8} className="bg-slate-50/85 px-4 py-2.5 border-b border-pblue-100">
                          <div className="text-[11px] font-sans font-semibold text-slate-600 mb-1.5">
                            รายชื่อผู้ป่วยวันที่ {row.fullLabel} ({row.records.length} ราย · คลิกเพื่อเปิดดูแบบประเมิน)
                          </div>
                          <div className="divide-y divide-slate-200/70 bg-white border border-slate-200 rounded-lg overflow-hidden">
                            {row.records.map((rec) => {
                              const isEmerg = getEffectiveScheduleType(rec) === 'emergency';
                              const preDone = isPreOpVisited(rec);
                              const postDone = isPostOpVisited(rec);
                              const postponedFlag = isSurgeryPostponed(rec);
                              return (
                                <button
                                  key={rec.id}
                                  type="button"
                                  onClick={() => onSelectRecord(rec)}
                                  className="w-full text-left px-3 py-1.5 hover:bg-pblue-50/50 transition-colors flex flex-wrap items-center justify-between gap-2 text-xs font-sans"
                                >
                                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border whitespace-nowrap ${
                                        isEmerg
                                          ? 'bg-prose-50 border-prose-200 text-prose-800'
                                          : 'bg-pblue-50 border-pblue-200 text-pblue-800'
                                      }`}
                                    >
                                      {isEmerg ? 'Emergency (E)' : 'Elective'}
                                    </span>
                                    <span className="font-mono text-[11px] text-slate-600">
                                      HN {rec.hn || '-'}
                                    </span>
                                    <span className="font-medium text-[#243040] truncate">
                                      {rec.patientName || 'ไม่ระบุชื่อ'}
                                    </span>
                                    <span className="text-slate-400">·</span>
                                    <span className="text-slate-600 truncate max-w-[260px]">
                                      {formatOperationDisplay(rec.operation) || rec.diagnosis || 'ไม่ระบุหัตถการ'}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2 text-[11px] shrink-0 font-mono tabular-nums">
                                    {rec.ward && (
                                      <span className="font-sans text-slate-500">{rec.ward}</span>
                                    )}
                                    {rec.asaClass && (
                                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                                        ASA {rec.asaClass}
                                        {rec.asaEmergency ? 'E' : ''}
                                      </span>
                                    )}
                                    <span
                                      className={`font-sans ${
                                        preDone ? 'text-pblue-800' : 'text-slate-400'
                                      }`}
                                    >
                                      {preDone ? 'Pre✓' : 'รอPre'}
                                    </span>
                                    {postponedFlag ? (
                                      <span className="font-sans text-pyellow-800 font-medium">
                                        เลื่อน
                                      </span>
                                    ) : (
                                      <span
                                        className={`font-sans ${
                                          postDone ? 'text-pgreen-800' : 'text-slate-400'
                                        }`}
                                      >
                                        {postDone ? 'Post✓' : 'รอPost'}
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-300 bg-slate-50/80 font-mono tabular-nums font-semibold">
                <td className="py-2 pr-3 font-sans">
                  รวมทั้งหมด ({summary.activeDaysCount} วันที่มีเคส)
                </td>
                <td className="py-2 px-2 text-right">{summary.total}</td>
                <td className="py-2 px-2 text-right text-pblue-800">
                  {summary.elective} ({summary.electivePct.toFixed(0)}%)
                </td>
                <td className="py-2 px-2 text-right text-prose-800">
                  {summary.emergency} ({summary.emergencyPct.toFixed(0)}%)
                </td>
                <td className="py-2 px-3">
                  {summary.total > 0 && (
                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex">
                      <div
                        className="h-full bg-[#72b1e4]"
                        style={{ width: `${summary.electivePct}%` }}
                      />
                      <div
                        className="h-full bg-[#c98392]"
                        style={{ width: `${summary.emergencyPct}%` }}
                      />
                    </div>
                  )}
                </td>
                <td className="py-2 px-2 text-right">
                  {summary.preOpVisited}/{summary.total}
                </td>
                <td className="py-2 px-2 text-right text-pgreen-800">
                  {summary.postOpDone}/{summary.postOpTarget}
                </td>
                <td className="py-2 pl-2 text-right text-pyellow-800">{summary.postponed}</td>
              </tr>
              <tr className="border-t border-pborder/70 bg-slate-50/40 font-mono tabular-nums text-[11px] text-slate-600">
                <td className="py-1.5 pr-3 font-sans">เฉลี่ยต่อวัน (Avg/วัน)</td>
                <td className="py-1.5 px-2 text-right">{summary.avgPerDay.toFixed(1)}</td>
                <td className="py-1.5 px-2 text-right text-pblue-800">
                  {summary.avgElectivePerDay.toFixed(1)}
                </td>
                <td className="py-1.5 px-2 text-right text-prose-800">
                  {summary.avgEmergencyPerDay.toFixed(1)}
                </td>
                <td colSpan={4} className="py-1.5 px-3 font-sans text-slate-400">
                  * คำนวณเฉพาะวันที่มีรายการผ่าตัด ({summary.activeDaysCount} วัน)
                </td>
              </tr>
            </tfoot>
          </table>

          {tableRows.length > 12 && (
            <div className="no-print mt-2.5 flex justify-center">
              <button
                type="button"
                onClick={() => setShowAllRows((prev) => !prev)}
                className="px-3 py-1 rounded-lg border border-pborder bg-slate-50 hover:bg-slate-100 text-xs font-medium text-[#243040] transition-colors"
              >
                {showAllRows
                  ? 'ย่อเหลือ 12 วันล่าสุด'
                  : `แสดงครบทุกวัน (ทั้งหมด ${tableRows.length} วัน)`}
              </button>
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );
}
