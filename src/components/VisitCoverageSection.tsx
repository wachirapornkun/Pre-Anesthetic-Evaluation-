import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  XCircle,
} from 'lucide-react';
import {
  formatPreOpNotVisitedReasons,
  formatThaiScheduleDate,
  getEffectiveScheduleType,
  getPostOpExclusionReason,
  getTodayIsoDate,
  isPostOpVisited,
  isPreOpDraftNotVisited,
  isPreOpVisited,
  PostOpExclusionReason,
  PreAnestheticEvaluation,
} from '../types/evaluation';
import { formatOperationDisplay } from '../utils/operationParser';

interface VisitCoverageSectionProps {
  records: PreAnestheticEvaluation[];
  onSelectRecord: (record: PreAnestheticEvaluation) => void;
  onSelectRecordPostOp?: (record: PreAnestheticEvaluation) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

type VisitScheduleScope = 'all' | 'elective' | 'emergency';
type DailyStatusFilter = 'all' | 'incomplete' | 'complete';

const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

const THAI_MONTHS_FULL = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const THAI_WEEKDAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

function normalizeCeIsoDay(rawYear: number, monthNum: number, dayNum: number): string {
  const year = rawYear > 2400 ? rawYear - 543 : rawYear;
  if (monthNum < 1 || monthNum > 12 || dayNum < 1 || dayNum > 31) return 'UNDATED';
  return `${String(year).padStart(4, '0')}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
}

function extractDayKey(record: PreAnestheticEvaluation): string {
  const candidates: unknown[] = [
    record.dateOfOperation,
    record.dateOfVisit,
    record.formData?.postAnesthesia?.visitDate,
    record.createdAt,
    record.updatedAt,
  ];
  for (const raw of candidates) {
    if (typeof raw === 'string') {
      const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) {
        return normalizeCeIsoDay(Number(m[1]), Number(m[2]), Number(m[3]));
      }
    } else if (
      raw &&
      typeof raw === 'object' &&
      'toDate' in raw &&
      typeof (raw as { toDate?: unknown }).toDate === 'function'
    ) {
      const dt = (raw as { toDate: () => Date }).toDate();
      if (dt instanceof Date && !Number.isNaN(dt.getTime())) {
        return normalizeCeIsoDay(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
      }
    }
  }
  return 'UNDATED';
}

function formatThaiDayCompact(dayKey: string): {
  label: string;
  relativeTag: string;
  weekdayShort: string;
} {
  if (dayKey === 'UNDATED') {
    return { label: 'ไม่ระบุวันที่ผ่าตัด', relativeTag: '', weekdayShort: '' };
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  if (!m) return { label: dayKey, relativeTag: '', weekdayShort: '' };
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const dt = new Date(year, monthIdx, day);
  const weekdayShort = THAI_WEEKDAYS_SHORT[dt.getDay()] ?? '';
  const beYear = year + 543;
  const sched = formatThaiScheduleDate(dayKey);
  return {
    label: `${day} ${THAI_MONTHS_SHORT[monthIdx]} ${beYear}`,
    relativeTag: sched.relativeTag,
    weekdayShort,
  };
}

function formatThaiMonthMeta(monthKey: string): { short: string; full: string; year: string } {
  if (monthKey === 'UNDATED') {
    return { short: 'ไม่ระบุ', full: 'ไม่ระบุเดือนผ่าตัด', year: 'UNDATED' };
  }
  const [yStr, mStr] = monthKey.split('-');
  const year = parseInt(yStr, 10);
  const monthIdx = parseInt(mStr, 10) - 1;
  if (Number.isNaN(year) || monthIdx < 0 || monthIdx > 11) {
    return { short: monthKey, full: monthKey, year: yStr || 'UNDATED' };
  }
  const beYear = year + 543;
  const beShort = String(beYear).slice(-2);
  return {
    short: `${THAI_MONTHS_SHORT[monthIdx]} ${beShort}`,
    full: `${THAI_MONTHS_FULL[monthIdx]} ${beYear}`,
    year: yStr,
  };
}

function formatYearBe(yearStr: string): string {
  const num = parseInt(yearStr, 10);
  if (Number.isNaN(num)) return yearStr;
  return `พ.ศ. ${num + 543}`;
}

function formatPctCompact(pct: number): string {
  if (pct === 0 || pct === 100 || Math.abs(pct - Math.round(pct)) < 0.05) {
    return `${Math.round(pct)}%`;
  }
  return `${pct.toFixed(1)}%`;
}

interface DailyCaseRow {
  record: PreAnestheticEvaluation;
  isEmergency: boolean;
  preVisited: boolean;
  preExplicitNotVisited: boolean;
  postVisited: boolean;
  postOpEligible: boolean;
  postOpExclusionReason: PostOpExclusionReason | null;
}

interface DailyVisitBucket {
  dayKey: string;
  monthKey: string;
  year: string;
  label: string;
  weekdayShort: string;
  relativeTag: string;
  totalCases: number;
  electiveCount: number;
  emergencyCount: number;
  preOpVisited: number;
  preOpNotVisitedExplicit: number;
  preOpPending: number;
  postOpTargetCases: number;
  postOpExcludedCount: number;
  postOpVisited: number;
  postOpPending: number;
  preOpPct: number;
  postOpPct: number;
  isComplete: boolean;
  cases: DailyCaseRow[];
}

interface MonthlyVisitSummaryPoint {
  monthKey: string;
  label: string;
  fullLabel: string;
  year: string;
  totalDays: number;
  completeDays: number;
  totalCases: number;
  electiveCount: number;
  emergencyCount: number;
  preOpVisited: number;
  preOpPending: number;
  postOpTargetCases: number;
  postOpExcludedCount: number;
  postOpVisited: number;
  postOpPending: number;
  preOpPct: number;
  postOpPct: number;
  isCompleteMonth: boolean;
}

export function VisitCoverageSection({
  records,
  onSelectRecord,
  onSelectRecordPostOp,
  isCollapsed,
  onToggleCollapse,
}: VisitCoverageSectionProps) {
  const [scheduleScope, setScheduleScope] = useState<VisitScheduleScope>('all');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [selectedMonth, setSelectedMonth] = useState<string>('LATEST');
  const [dailyStatusFilter, setDailyStatusFilter] = useState<DailyStatusFilter>('all');
  const [dailySortOrder, setDailySortOrder] = useState<'desc' | 'asc'>('desc');
  const [expandedDays, setExpandedDays] = useState<Record<string, boolean>>({});
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);
  const [dailyChartMetric, setDailyChartMetric] = useState<'pct' | 'count'>('pct');
  const [hoveredDayKey, setHoveredDayKey] = useState<string | null>(null);
  const [showDailyCaseReport, setShowDailyCaseReport] = useState<boolean>(false);
  const [internalCollapsed, setInternalCollapsed] = useState<boolean>(false);

  const effectiveCollapsed = isCollapsed ?? internalCollapsed;
  const handleToggleCollapse = () => {
    if (onToggleCollapse) {
      onToggleCollapse();
    } else {
      setInternalCollapsed((prev) => !prev);
    }
  };

  const scopedRecords = useMemo(() => {
    if (scheduleScope === 'all') return records;
    return records.filter((r) => getEffectiveScheduleType(r) === scheduleScope);
  }, [records, scheduleScope]);

  const { dailyBucketsAll, monthlyAll, availableYears } = useMemo(() => {
    const todayIso = getTodayIsoDate();
    const dayMap = new Map<string, DailyCaseRow[]>();
    scopedRecords.forEach((r) => {
      const dayKey = extractDayKey(r);
      const isEmergency = getEffectiveScheduleType(r) === 'emergency';
      const preVisited = isPreOpVisited(r);
      const preExplicitNotVisited = isPreOpDraftNotVisited(r);
      const postVisited = isPostOpVisited(r);
      const postOpExclusionReason = getPostOpExclusionReason(r, todayIso);
      const postOpEligible = postOpExclusionReason === null;
      const arr = dayMap.get(dayKey);
      const item: DailyCaseRow = {
        record: r,
        isEmergency,
        preVisited,
        preExplicitNotVisited,
        postVisited,
        postOpEligible,
        postOpExclusionReason,
      };
      if (arr) arr.push(item);
      else dayMap.set(dayKey, [item]);
    });

    const dailyList: DailyVisitBucket[] = Array.from(dayMap.entries())
      .sort(([a], [b]) => {
        if (a === 'UNDATED') return 1;
        if (b === 'UNDATED') return -1;
        return a.localeCompare(b);
      })
      .map(([dayKey, cases]) => {
        // Put incomplete cases at the top inside expanded view so missing visits stand out immediately
        const sortedCases = [...cases].sort((a, b) => {
          const aMissing = (!a.preVisited ? 2 : 0) + (!a.postVisited && a.postOpEligible ? 1 : 0);
          const bMissing = (!b.preVisited ? 2 : 0) + (!b.postVisited && b.postOpEligible ? 1 : 0);
          if (bMissing !== aMissing) return bMissing - aMissing;
          return (a.record.patientName || '').localeCompare(b.record.patientName || '', 'th');
        });
        const totalCases = sortedCases.length;
        const emergencyCount = sortedCases.filter((c) => c.isEmergency).length;
        const electiveCount = totalCases - emergencyCount;
        const preOpVisited = sortedCases.filter((c) => c.preVisited).length;
        const preOpNotVisitedExplicit = sortedCases.filter((c) => c.preExplicitNotVisited).length;
        const postOpTargetCases = sortedCases.filter((c) => c.postOpEligible).length;
        const postOpExcludedCount = Math.max(0, totalCases - postOpTargetCases);
        const postOpVisited = sortedCases.filter((c) => c.postVisited).length;
        const preOpPending = totalCases - preOpVisited;
        const postOpPending = Math.max(0, postOpTargetCases - postOpVisited);
        const preOpPct =
          totalCases > 0 ? Math.round((preOpVisited / totalCases) * 1000) / 10 : 0;
        const postOpPct =
          postOpTargetCases > 0 ? Math.round((postOpVisited / postOpTargetCases) * 1000) / 10 : 0;
        const monthKey = dayKey === 'UNDATED' ? 'UNDATED' : dayKey.slice(0, 7);
        const year = dayKey === 'UNDATED' ? 'UNDATED' : dayKey.slice(0, 4);
        const dayMeta = formatThaiDayCompact(dayKey);

        return {
          dayKey,
          monthKey,
          year,
          label: dayMeta.label,
          weekdayShort: dayMeta.weekdayShort,
          relativeTag: dayMeta.relativeTag,
          totalCases,
          electiveCount,
          emergencyCount,
          preOpVisited,
          preOpNotVisitedExplicit,
          preOpPending,
          postOpTargetCases,
          postOpExcludedCount,
          postOpVisited,
          postOpPending,
          preOpPct,
          postOpPct,
          isComplete: totalCases > 0 && preOpPending === 0 && postOpPending === 0,
          cases: sortedCases,
        };
      });

    // Aggregate daily buckets up to monthly summary
    const monthMap = new Map<string, DailyVisitBucket[]>();
    dailyList.forEach((d) => {
      const arr = monthMap.get(d.monthKey);
      if (arr) arr.push(d);
      else monthMap.set(d.monthKey, [d]);
    });

    const monthlyList: MonthlyVisitSummaryPoint[] = Array.from(monthMap.entries())
      .sort(([a], [b]) => {
        if (a === 'UNDATED') return 1;
        if (b === 'UNDATED') return -1;
        return a.localeCompare(b);
      })
      .map(([monthKey, days]) => {
        const meta = formatThaiMonthMeta(monthKey);
        const totalDays = days.length;
        const completeDays = days.filter((d) => d.isComplete).length;
        const totalCases = days.reduce((s, d) => s + d.totalCases, 0);
        const electiveCount = days.reduce((s, d) => s + d.electiveCount, 0);
        const emergencyCount = days.reduce((s, d) => s + d.emergencyCount, 0);
        const preOpVisited = days.reduce((s, d) => s + d.preOpVisited, 0);
        const postOpTargetCases = days.reduce((s, d) => s + d.postOpTargetCases, 0);
        const postOpExcludedCount = days.reduce((s, d) => s + d.postOpExcludedCount, 0);
        const postOpVisited = days.reduce((s, d) => s + d.postOpVisited, 0);
        const preOpPending = totalCases - preOpVisited;
        const postOpPending = Math.max(0, postOpTargetCases - postOpVisited);
        const preOpPct =
          totalCases > 0 ? Math.round((preOpVisited / totalCases) * 1000) / 10 : 0;
        const postOpPct =
          postOpTargetCases > 0 ? Math.round((postOpVisited / postOpTargetCases) * 1000) / 10 : 0;

        return {
          monthKey,
          label: meta.short,
          fullLabel: meta.full,
          year: meta.year,
          totalDays,
          completeDays,
          totalCases,
          electiveCount,
          emergencyCount,
          preOpVisited,
          preOpPending,
          postOpTargetCases,
          postOpExcludedCount,
          postOpVisited,
          postOpPending,
          preOpPct,
          postOpPct,
          isCompleteMonth: totalCases > 0 && preOpPending === 0 && postOpPending === 0,
        };
      });

    const years = Array.from(
      new Set(
        monthlyList
          .map((m) => m.year)
          .filter((y) => y !== 'UNDATED' && /^\d{4}$/.test(y)),
      ),
    ).sort();

    return {
      dailyBucketsAll: dailyList,
      monthlyAll: monthlyList,
      availableYears: years,
    };
  }, [scopedRecords]);

  const effectiveYear =
    selectedYear !== 'ALL' && availableYears.includes(selectedYear) ? selectedYear : 'ALL';

  const visibleMonthly = useMemo(
    () =>
      effectiveYear === 'ALL'
        ? monthlyAll
        : monthlyAll.filter((m) => m.year === effectiveYear),
    [monthlyAll, effectiveYear],
  );

  // Latest dated month available in visibleMonthly (fallback to first entry if only UNDATED)
  const latestDatedMonthKey = useMemo(() => {
    const dated = visibleMonthly.filter((m) => m.monthKey !== 'UNDATED');
    if (dated.length > 0) return dated[dated.length - 1].monthKey;
    return visibleMonthly[0]?.monthKey ?? 'ALL';
  }, [visibleMonthly]);

  const effectiveMonthForDaily = useMemo(() => {
    if (selectedMonth === 'ALL') return 'ALL';
    if (selectedMonth === 'LATEST') return latestDatedMonthKey;
    if (visibleMonthly.some((m) => m.monthKey === selectedMonth)) return selectedMonth;
    return latestDatedMonthKey;
  }, [selectedMonth, visibleMonthly, latestDatedMonthKey]);

  const visibleDaily = useMemo(() => {
    const byPeriod = dailyBucketsAll.filter((d) => {
      if (effectiveYear !== 'ALL' && d.year !== effectiveYear) return false;
      if (effectiveMonthForDaily !== 'ALL' && d.monthKey !== effectiveMonthForDaily) return false;
      if (dailyStatusFilter === 'complete' && !d.isComplete) return false;
      if (dailyStatusFilter === 'incomplete' && d.isComplete) return false;
      return true;
    });

    return [...byPeriod].sort((a, b) => {
      if (a.dayKey === 'UNDATED') return 1;
      if (b.dayKey === 'UNDATED') return -1;
      return dailySortOrder === 'desc'
        ? b.dayKey.localeCompare(a.dayKey)
        : a.dayKey.localeCompare(b.dayKey);
    });
  }, [
    dailyBucketsAll,
    effectiveYear,
    effectiveMonthForDaily,
    dailyStatusFilter,
    dailySortOrder,
  ]);

  // Period KPI totals matching the selected Daily month/year view
  const dailySummaryTotals = useMemo(() => {
    const allInSelectedPeriod = dailyBucketsAll.filter((d) => {
      if (effectiveYear !== 'ALL' && d.year !== effectiveYear) return false;
      if (effectiveMonthForDaily !== 'ALL' && d.monthKey !== effectiveMonthForDaily) return false;
      return true;
    });
    const totalCases = allInSelectedPeriod.reduce((s, d) => s + d.totalCases, 0);
    const electiveCount = allInSelectedPeriod.reduce((s, d) => s + d.electiveCount, 0);
    const emergencyCount = allInSelectedPeriod.reduce((s, d) => s + d.emergencyCount, 0);
    const preOpVisited = allInSelectedPeriod.reduce((s, d) => s + d.preOpVisited, 0);
    const postOpTargetCases = allInSelectedPeriod.reduce((s, d) => s + d.postOpTargetCases, 0);
    const postOpExcludedCount = allInSelectedPeriod.reduce((s, d) => s + d.postOpExcludedCount, 0);
    const postOpVisited = allInSelectedPeriod.reduce((s, d) => s + d.postOpVisited, 0);
    const postOpPending = Math.max(0, postOpTargetCases - postOpVisited);
    const totalDays = allInSelectedPeriod.length;
    const completeDays = allInSelectedPeriod.filter((d) => d.isComplete).length;
    return {
      totalCases,
      electiveCount,
      emergencyCount,
      preOpVisited,
      preOpPending: totalCases - preOpVisited,
      postOpTargetCases,
      postOpExcludedCount,
      postOpVisited,
      postOpPending,
      preOpPct: totalCases > 0 ? (preOpVisited / totalCases) * 100 : 0,
      postOpPct: postOpTargetCases > 0 ? (postOpVisited / postOpTargetCases) * 100 : 0,
      totalDays,
      completeDays,
    };
  }, [dailyBucketsAll, effectiveYear, effectiveMonthForDaily]);

  const datedMonthlyList = useMemo(
    () => visibleMonthly.filter((m) => m.monthKey !== 'UNDATED'),
    [visibleMonthly],
  );

  // Full-month daily chart always renders a concrete YYYY-MM calendar month (1..28/30/31)
  const chartMonthKey = useMemo(() => {
    if (
      effectiveMonthForDaily !== 'ALL' &&
      effectiveMonthForDaily !== 'UNDATED' &&
      /^\d{4}-\d{2}$/.test(effectiveMonthForDaily)
    ) {
      return effectiveMonthForDaily;
    }
    if (
      latestDatedMonthKey !== 'ALL' &&
      latestDatedMonthKey !== 'UNDATED' &&
      /^\d{4}-\d{2}$/.test(latestDatedMonthKey)
    ) {
      return latestDatedMonthKey;
    }
    return '';
  }, [effectiveMonthForDaily, latestDatedMonthKey]);

  const chartMonthIdx = datedMonthlyList.findIndex((m) => m.monthKey === chartMonthKey);
  const prevChartMonth = chartMonthIdx > 0 ? datedMonthlyList[chartMonthIdx - 1] : null;
  const nextChartMonth =
    chartMonthIdx >= 0 && chartMonthIdx < datedMonthlyList.length - 1
      ? datedMonthlyList[chartMonthIdx + 1]
      : null;

  const fullMonthChart = useMemo(() => {
    if (!chartMonthKey) return null;
    const m = /^(\d{4})-(\d{2})$/.exec(chartMonthKey);
    if (!m) return null;
    const yearNum = Number(m[1]);
    const monthNum = Number(m[2]);
    const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
    const bucketByDay = new Map<string, DailyVisitBucket>();
    dailyBucketsAll.forEach((b) => {
      if (b.monthKey === chartMonthKey) {
        bucketByDay.set(b.dayKey, b);
      }
    });

    const days = Array.from({ length: daysInMonth }, (_, idx) => {
      const dayNum = idx + 1;
      const dayKey = `${m[1]}-${m[2]}-${String(dayNum).padStart(2, '0')}`;
      const dt = new Date(yearNum, monthNum - 1, dayNum);
      const weekdayShort = THAI_WEEKDAYS_SHORT[dt.getDay()] ?? '';
      const bucket = bucketByDay.get(dayKey) ?? null;
      return {
        dayNum,
        dayKey,
        weekdayShort,
        isWeekend: dt.getDay() === 0 || dt.getDay() === 6,
        bucket,
      };
    });

    const maxCases = days.reduce((mx, d) => Math.max(mx, d.bucket?.totalCases ?? 0), 0);
    const activeDays = days.filter((d) => d.bucket && d.bucket.totalCases > 0);
    const completeDaysCount = activeDays.filter((d) => d.bucket?.isComplete).length;
    const totalCases = activeDays.reduce((s, d) => s + (d.bucket?.totalCases ?? 0), 0);
    const preOpVisited = activeDays.reduce((s, d) => s + (d.bucket?.preOpVisited ?? 0), 0);
    const postOpVisited = activeDays.reduce((s, d) => s + (d.bucket?.postOpVisited ?? 0), 0);

    return {
      monthKey: chartMonthKey,
      monthMeta: formatThaiMonthMeta(chartMonthKey),
      daysInMonth,
      days,
      maxCases,
      activeDaysCount: activeDays.length,
      completeDaysCount,
      totalCases,
      preOpVisited,
      postOpVisited,
    };
  }, [chartMonthKey, dailyBucketsAll]);

  const activeHoveredDay = useMemo(() => {
    if (!fullMonthChart || !hoveredDayKey) return null;
    return fullMonthChart.days.find((d) => d.dayKey === hoveredDayKey) ?? null;
  }, [fullMonthChart, hoveredDayKey]);

  // Daily Full-Month SVG Chart geometry (1..28/30/31 side-by-side Pre-op & Post-op)
  const dChartHeight = 236;
  const dPadTop = 30;
  const dPadRight = 18;
  const dPadBottom = 46;
  const dPadLeft = 44;
  const dPlotHeight = dChartHeight - dPadTop - dPadBottom;
  const dDaysCount = fullMonthChart?.daysInMonth ?? 30;
  const dSlotWidth = 30;
  const dChartWidth = dPadLeft + dPadRight + dDaysCount * dSlotWidth;
  const dPlotWidth = dChartWidth - dPadLeft - dPadRight;
  const dBarWidth = 10;
  const dBarGap = 2;

  const dCountAxisMax = useMemo(() => {
    const mx = fullMonthChart?.maxCases ?? 0;
    if (mx <= 4) return 4;
    if (mx <= 8) return 8;
    if (mx <= 12) return 12;
    return Math.ceil(mx / 4) * 4;
  }, [fullMonthChart?.maxCases]);

  const dYTicks = useMemo(() => {
    if (dailyChartMetric === 'pct') return [0, 25, 50, 75, 100];
    const step = dCountAxisMax / 4;
    return [0, step, step * 2, step * 3, dCountAxisMax];
  }, [dailyChartMetric, dCountAxisMax]);

  const dYForVal = (val: number) => {
    const maxVal = dailyChartMetric === 'pct' ? 100 : dCountAxisMax;
    const clamped = Math.max(0, Math.min(maxVal, val));
    return dPadTop + dPlotHeight * (1 - clamped / maxVal);
  };

  // Monthly totals for chart header
  const monthlyTotals = useMemo(() => {
    const totalCases = visibleMonthly.reduce((s, m) => s + m.totalCases, 0);
    const pre = visibleMonthly.reduce((s, m) => s + m.preOpVisited, 0);
    const postTarget = visibleMonthly.reduce((s, m) => s + m.postOpTargetCases, 0);
    const postExcluded = visibleMonthly.reduce((s, m) => s + m.postOpExcludedCount, 0);
    const post = visibleMonthly.reduce((s, m) => s + m.postOpVisited, 0);
    const totalDays = visibleMonthly.reduce((s, m) => s + m.totalDays, 0);
    const completeDays = visibleMonthly.reduce((s, m) => s + m.completeDays, 0);
    return {
      totalCases,
      pre,
      postTarget,
      postExcluded,
      post,
      prePct: totalCases > 0 ? (pre / totalCases) * 100 : 0,
      postPct: postTarget > 0 ? (post / postTarget) * 100 : 0,
      totalDays,
      completeDays,
    };
  }, [visibleMonthly]);

  const activeHoveredMonth = hoveredMonth
    ? visibleMonthly.find((m) => m.monthKey === hoveredMonth) ?? null
    : null;

  // Monthly SVG chart geometry
  const chartHeight = 248;
  const padTop = 34;
  const padRight = 20;
  const padBottom = 50;
  const padLeft = 44;
  const plotHeight = chartHeight - padTop - padBottom;
  const groupSlotWidth = Math.max(
    82,
    Math.min(120, Math.floor(680 / Math.max(1, visibleMonthly.length))),
  );
  const chartWidth = Math.max(520, padLeft + padRight + visibleMonthly.length * groupSlotWidth);
  const plotWidth = chartWidth - padLeft - padRight;
  const barWidth = Math.min(26, Math.max(16, Math.floor((groupSlotWidth - 28) / 2)));
  const barGap = 6;
  const yTicks = [0, 25, 50, 75, 100];
  const yForPct = (pct: number) =>
    padTop + plotHeight * (1 - Math.max(0, Math.min(100, pct)) / 100);
  const target100Y = yForPct(100);

  const selectedMonthLabel =
    effectiveMonthForDaily === 'ALL'
      ? 'ทุกเดือน'
      : formatThaiMonthMeta(effectiveMonthForDaily).full;

  const toggleDayExpand = (dayKey: string) => {
    setExpandedDays((prev) => ({ ...prev, [dayKey]: !prev[dayKey] }));
  };

  const handleInspectDayFromChart = (dayKey: string, bucket: DailyVisitBucket | null) => {
    if (!bucket) return;
    setShowDailyCaseReport(true);
    if (effectiveMonthForDaily === 'ALL' && chartMonthKey) {
      setSelectedMonth(chartMonthKey);
    }
    if (
      (dailyStatusFilter === 'complete' && !bucket.isComplete) ||
      (dailyStatusFilter === 'incomplete' && bucket.isComplete)
    ) {
      setDailyStatusFilter('all');
    }
    setExpandedDays((prev) => ({ ...prev, [dayKey]: true }));
    window.setTimeout(() => {
      document.getElementById(`daily-row-${dayKey}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }, 60);
  };

  return (
    <section
      aria-label="ติดตามการเยี่ยม Pre-op และ Post-op รายวันและสรุปรายเดือน"
      className="bg-white border border-pborder rounded-xl p-5 space-y-5"
    >
      {/* Header & Controls */}
      <div
        className={`flex flex-wrap items-start justify-between gap-3 ${
          effectiveCollapsed ? '' : 'pb-3 border-b border-pborder'
        }`}
      >
        <div>
          <h3 className="text-sm font-semibold text-[#243040]">
            ติดตามการเยี่ยม Pre-op และ Post-op (แยกเป็นรายวัน → สรุปรายเดือน)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {effectiveCollapsed ? (
              <span className="font-mono tabular-nums text-slate-600">
                เคสรวม <strong className="text-[#243040]">{monthlyTotals.totalCases}</strong> ราย ·{' '}
                <span className="text-pblue-800 font-semibold">
                  Pre-op {monthlyTotals.pre}/{monthlyTotals.totalCases} ({monthlyTotals.prePct.toFixed(1)}%)
                </span>{' '}
                ·{' '}
                <span className="text-pgreen-800 font-semibold">
                  Post-op {monthlyTotals.post}/{monthlyTotals.postTarget} ({monthlyTotals.postPct.toFixed(1)}%)
                </span>
              </span>
            ) : (
              'ตรวจสอบความครบถ้วนของการเยี่ยมก่อนผ่าตัด (Pre-op) และหลังผ่าตัด (Post-op) เป็นรายวัน พร้อมสรุปยอดรวมรายเดือน'
            )}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          {!effectiveCollapsed && (
            <>
              {/* Scope: All / Elective / Emergency */}
              <div className="inline-flex items-center rounded-lg border border-pborder bg-slate-50 p-0.5 text-xs">
                {(
                  [
                    { key: 'all', label: 'ทุกเคส' },
                    { key: 'elective', label: 'Elective (100%)' },
                    { key: 'emergency', label: 'Emergency' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setScheduleScope(tab.key)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                      scheduleScope === tab.key
                        ? 'bg-white text-[#243040] shadow-2xs font-semibold'
                        : 'text-slate-600 hover:text-[#243040]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {availableYears.length > 1 && (
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <span className="text-slate-500 font-medium">ปี:</span>
                  <select
                    value={effectiveYear}
                    onChange={(e) => {
                      setSelectedYear(e.target.value);
                      setSelectedMonth('LATEST');
                    }}
                    className="bg-white border border-pborder rounded-lg px-2.5 py-1 text-xs text-[#243040] focus:outline-none focus:border-pblue-400"
                  >
                    <option value="ALL">ทุกปี</option>
                    {availableYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {formatYearBe(yr)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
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

      {/* Period KPI Strip (Daily Scope Totals) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-pborder bg-slate-50/70 px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">
            เคสในช่วงรายวัน ({selectedMonthLabel})
          </div>
          <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#243040]">
            {dailySummaryTotals.totalCases} <span className="text-xs font-normal text-slate-500">ราย</span>
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
            Elective {dailySummaryTotals.electiveCount} · Emergency {dailySummaryTotals.emergencyCount}
          </div>
        </div>

        <div className="rounded-lg border border-pblue-200 bg-pblue-50/55 px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-pblue-800/90">
            เยี่ยม Pre-op ({selectedMonthLabel})
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-lg font-bold font-mono tabular-nums text-pblue-800">
              {dailySummaryTotals.preOpPct.toFixed(1)}%
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-600">
              ({dailySummaryTotals.preOpVisited}/{dailySummaryTotals.totalCases})
            </span>
          </div>
          <div
            className={`text-[11px] font-medium mt-0.5 ${
              dailySummaryTotals.preOpPending === 0 && dailySummaryTotals.totalCases > 0
                ? 'text-pgreen-800'
                : 'text-prose-700'
            }`}
          >
            {dailySummaryTotals.totalCases === 0
              ? 'ไม่มีข้อมูลเคส'
              : dailySummaryTotals.preOpPending === 0
                ? '✓ เยี่ยม Pre-op ครบทุกเคส'
                : `ยังขาดเยี่ยม Pre-op ${dailySummaryTotals.preOpPending} ราย`}
          </div>
        </div>

        <div className="rounded-lg border border-pgreen-200 bg-pgreen-50/55 px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-pgreen-800/90">
            เยี่ยม Post-op ({selectedMonthLabel})
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-lg font-bold font-mono tabular-nums text-pgreen-800">
              {dailySummaryTotals.postOpTargetCases > 0
                ? `${dailySummaryTotals.postOpPct.toFixed(1)}%`
                : '—'}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-600">
              ({dailySummaryTotals.postOpVisited}/{dailySummaryTotals.postOpTargetCases})
            </span>
          </div>
          <div
            className={`text-[11px] font-medium mt-0.5 ${
              dailySummaryTotals.totalCases === 0 || dailySummaryTotals.postOpTargetCases === 0
                ? 'text-slate-600'
                : dailySummaryTotals.postOpPending === 0
                  ? 'text-pgreen-800'
                  : 'text-prose-700'
            }`}
          >
            {dailySummaryTotals.totalCases === 0
              ? 'ไม่มีข้อมูลเคส'
              : dailySummaryTotals.postOpTargetCases === 0
                ? `ไม่นับเลื่อน/รอผ่าตัด ${dailySummaryTotals.postOpExcludedCount} ราย`
                : dailySummaryTotals.postOpPending === 0
                  ? `✓ เยี่ยม Post-op ครบทุกเคส${
                      dailySummaryTotals.postOpExcludedCount > 0
                        ? ` (ไม่นับเลื่อน/รอผ่าตัด ${dailySummaryTotals.postOpExcludedCount})`
                        : ''
                    }`
                  : `ยังขาดเยี่ยม Post-op ${dailySummaryTotals.postOpPending} ราย${
                      dailySummaryTotals.postOpExcludedCount > 0
                        ? ` · ไม่นับเลื่อน/รอผ่าตัด ${dailySummaryTotals.postOpExcludedCount}`
                        : ''
                    }`}
          </div>
        </div>

        <div className="rounded-lg border border-pborder bg-slate-50/70 px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">
            วันที่เยี่ยมครบทั้ง Pre-op &amp; Post-op
          </div>
          <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#243040]">
            {dailySummaryTotals.completeDays}
            <span className="text-xs font-normal text-slate-500">
              {' '}
              / {dailySummaryTotals.totalDays} วัน
            </span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {dailySummaryTotals.totalDays > 0 &&
            dailySummaryTotals.completeDays === dailySummaryTotals.totalDays
              ? '✓ ครบ 100% ทุกวันที่มีเคส'
              : `ยังไม่ครบ ${Math.max(0, dailySummaryTotals.totalDays - dailySummaryTotals.completeDays)} วัน`}
          </div>
        </div>
      </div>

      {/* PART 1: Daily Pre-op & Post-op Visit Breakdown */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-pblue-700 shrink-0" />
            <h4 className="text-xs font-bold text-[#243040] uppercase tracking-wide">
              1. รายงานการเยี่ยมรายวัน (Daily Visit Completeness)
            </h4>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            {/* Month Filter */}
            <label className="inline-flex items-center gap-1.5 text-xs">
              <span className="text-slate-500 font-medium">เดือน:</span>
              <select
                value={effectiveMonthForDaily}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-white border border-pborder rounded-lg px-2.5 py-1 text-xs text-[#243040] focus:outline-none focus:border-pblue-400"
              >
                <option value="ALL">ทุกเดือน ({dailyBucketsAll.length} วัน)</option>
                {[...visibleMonthly].reverse().map((m) => (
                  <option key={m.monthKey} value={m.monthKey}>
                    {m.fullLabel} ({m.totalCases} ราย)
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Full-Month Daily Grouped Bar Chart (Pre-op & Post-op side-by-side for Days 1..30/31) */}
        {fullMonthChart && (
          <div className="border border-pborder rounded-lg p-3.5 bg-slate-50/35 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#243040]">
                  กราฟรายวันตลอดทั้งเดือน: {fullMonthChart.monthMeta.full}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  · มีผ่าตัด {fullMonthChart.activeDaysCount}/{fullMonthChart.daysInMonth} วัน · ครบ{' '}
                  {fullMonthChart.completeDaysCount} วัน
                </span>
              </div>

              <div className="no-print flex flex-wrap items-center gap-2">
                {/* Month Prev / Next */}
                {datedMonthlyList.length > 1 && (
                  <div className="inline-flex items-center rounded-lg border border-pborder bg-white overflow-hidden">
                    <button
                      type="button"
                      disabled={!prevChartMonth}
                      onClick={() => prevChartMonth && setSelectedMonth(prevChartMonth.monthKey)}
                      className="px-2 py-1 text-slate-600 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                      title={prevChartMonth ? `เดือนก่อนหน้า (${prevChartMonth.fullLabel})` : 'ไม่มีเดือนก่อนหน้า'}
                      aria-label="เดือนก่อนหน้า"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-2 py-1 text-[11px] font-medium text-[#243040] border-x border-pborder whitespace-nowrap">
                      {fullMonthChart.monthMeta.short}
                    </span>
                    <button
                      type="button"
                      disabled={!nextChartMonth}
                      onClick={() => nextChartMonth && setSelectedMonth(nextChartMonth.monthKey)}
                      className="px-2 py-1 text-slate-600 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                      title={nextChartMonth ? `เดือนถัดไป (${nextChartMonth.fullLabel})` : 'ไม่มีเดือนถัดไป'}
                      aria-label="เดือนถัดไป"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Chart Metric Toggle: % vs Count */}
                <div className="inline-flex items-center rounded-lg border border-pborder bg-slate-100 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDailyChartMetric('pct')}
                    className={`px-2 py-0.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                      dailyChartMetric === 'pct'
                        ? 'bg-white text-[#243040] shadow-2xs font-semibold'
                        : 'text-slate-600 hover:text-[#243040]'
                    }`}
                  >
                    % ความครบถ้วน
                  </button>
                  <button
                    type="button"
                    onClick={() => setDailyChartMetric('count')}
                    className={`px-2 py-0.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                      dailyChartMetric === 'count'
                        ? 'bg-white text-[#243040] shadow-2xs font-semibold'
                        : 'text-slate-600 hover:text-[#243040]'
                    }`}
                  >
                    จำนวนราย
                  </button>
                </div>
              </div>
            </div>

            {/* Legend & Live Day Inspection Readout */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-3.5 text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#72b1e4] inline-block" />
                  <span>Pre-op</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#75c69f] inline-block" />
                  <span>Post-op</span>
                </span>
                {dailyChartMetric === 'pct' ? (
                  <span className="inline-flex items-center gap-1.5 text-prose-700 font-medium">
                    <span className="w-4 border-t-[1.5px] border-dashed border-[#c98392] inline-block" />
                    <span>เกณฑ์ 100%</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-slate-600">
                    <span className="w-3.5 border-t-[1.5px] border-dashed border-slate-400 inline-block" />
                    <span>ยอดเคสทั้งหมดของวัน</span>
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 text-rose-800">
                  <span className="w-3 h-3 rounded-xs bg-rose-50 border border-rose-200 inline-block" />
                  <span>วันที่ยังเยี่ยมไม่ครบ</span>
                </span>
              </div>

              {activeHoveredDay ? (
                <div className="font-mono tabular-nums text-slate-700 bg-white border border-pblue-200 rounded-md px-2.5 py-1">
                  <strong className="font-sans text-[#243040]">
                    วันที่ {activeHoveredDay.dayNum} {fullMonthChart.monthMeta.short} (
                    {activeHoveredDay.weekdayShort}):
                  </strong>{' '}
                  {activeHoveredDay.bucket ? (
                    <>
                      {activeHoveredDay.bucket.totalCases} ราย · Pre-op{' '}
                      <span className="text-pblue-800 font-semibold">
                        {activeHoveredDay.bucket.preOpVisited}/{activeHoveredDay.bucket.totalCases} (
                        {formatPctCompact(activeHoveredDay.bucket.preOpPct)})
                      </span>{' '}
                      · Post-op{' '}
                      {activeHoveredDay.bucket.postOpTargetCases > 0 ? (
                        <span className="text-pgreen-800 font-semibold">
                          {activeHoveredDay.bucket.postOpVisited}/{activeHoveredDay.bucket.postOpTargetCases}{' '}
                          ({formatPctCompact(activeHoveredDay.bucket.postOpPct)})
                        </span>
                      ) : (
                        <span className="text-slate-500 font-sans">
                          ไม่นับ (เลื่อน/รอผ่าตัด {activeHoveredDay.bucket.postOpExcludedCount})
                        </span>
                      )}
                      {activeHoveredDay.bucket.postOpTargetCases > 0 &&
                        activeHoveredDay.bucket.postOpExcludedCount > 0 && (
                          <span className="ml-1 font-sans text-slate-500">
                            · ไม่นับเลื่อน/รอผ่าตัด {activeHoveredDay.bucket.postOpExcludedCount}
                          </span>
                        )}
                      {!activeHoveredDay.bucket.isComplete && (
                        <span className="ml-1.5 font-sans font-semibold text-rose-700">
                          (ขาด {activeHoveredDay.bucket.preOpPending > 0 ? `Pre ${activeHoveredDay.bucket.preOpPending}` : ''}
                          {activeHoveredDay.bucket.preOpPending > 0 && activeHoveredDay.bucket.postOpPending > 0 ? ' / ' : ''}
                          {activeHoveredDay.bucket.postOpPending > 0 ? `Post ${activeHoveredDay.bucket.postOpPending}` : ''})
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="font-sans text-slate-500">ไม่มีเคสผ่าตัดในวันนี้</span>
                  )}
                </div>
              ) : (
                <span className="font-sans text-slate-500">
                  ชี้ที่วันเพื่อดูยอดละเอียด · คลิกวันที่เพื่อเปิดรายชื่อเคสด้านล่าง
                </span>
              )}
            </div>

            {/* Full-Month SVG Chart */}
            <div className="overflow-x-auto bg-white border border-pborder/80 rounded-lg p-2">
              <svg
                viewBox={`0 0 ${dChartWidth} ${dChartHeight}`}
                className="w-full h-auto min-w-[760px] max-h-[250px]"
                role="img"
                aria-label={`กราฟเปรียบเทียบการเยี่ยม Pre-op และ Post-op รายวันตลอดเดือน ${fullMonthChart.monthMeta.full}`}
              >
                {dYTicks.map((tick) => {
                  const y = dYForVal(tick);
                  const isTarget100 = dailyChartMetric === 'pct' && tick === 100;
                  return (
                    <g key={tick}>
                      {!isTarget100 && (
                        <line
                          x1={dPadLeft}
                          y1={y}
                          x2={dPadLeft + dPlotWidth}
                          y2={y}
                          stroke={tick === 0 ? '#cbd5e1' : '#e2e8f0'}
                          strokeWidth={tick === 0 ? 1.2 : 1}
                        />
                      )}
                      <text
                        x={dPadLeft - 7}
                        y={y + 3.5}
                        textAnchor="end"
                        fontSize={10}
                        fontWeight={isTarget100 ? 700 : 400}
                        fill={isTarget100 ? '#944b5c' : '#64748b'}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {dailyChartMetric === 'pct' ? `${tick}%` : tick}
                      </text>
                    </g>
                  );
                })}

                {dailyChartMetric === 'pct' && (
                  <>
                    <line
                      x1={dPadLeft}
                      y1={dYForVal(100)}
                      x2={dPadLeft + dPlotWidth}
                      y2={dYForVal(100)}
                      stroke="#c98392"
                      strokeWidth={1.3}
                      strokeDasharray="5 4"
                    />
                    <text
                      x={dPadLeft + dPlotWidth - 2}
                      y={dYForVal(100) - 7}
                      textAnchor="end"
                      fontSize={9.5}
                      fontWeight={700}
                      fill="#944b5c"
                    >
                      เกณฑ์ 100%
                    </text>
                  </>
                )}

                {fullMonthChart.days.map((d, idx) => {
                  const slotX = dPadLeft + idx * dSlotWidth;
                  const slotCenter = slotX + dSlotWidth / 2;
                  const preX = slotCenter - dBarGap / 2 - dBarWidth;
                  const postX = slotCenter + dBarGap / 2;
                  const baseY = dYForVal(0);
                  const b = d.bucket;
                  const hasCases = Boolean(b && b.totalCases > 0);
                  const isHovered = hoveredDayKey === d.dayKey;
                  const isIncomplete = Boolean(b && b.totalCases > 0 && !b.isComplete);

                  const preVal = b
                    ? dailyChartMetric === 'pct'
                      ? b.preOpPct
                      : b.preOpVisited
                    : 0;
                  const postVal = b
                    ? dailyChartMetric === 'pct'
                      ? b.postOpPct
                      : b.postOpVisited
                    : 0;

                  const preTop = dYForVal(preVal);
                  const postTop = dYForVal(postVal);
                  const preH = Math.max(0, baseY - preTop);
                  const postH = Math.max(0, baseY - postTop);
                  const totalCapY =
                    dailyChartMetric === 'count' && b ? dYForVal(b.totalCases) : null;

                  return (
                    <g
                      key={d.dayKey}
                      className={hasCases ? 'cursor-pointer' : 'cursor-default'}
                      onMouseEnter={() => setHoveredDayKey(d.dayKey)}
                      onMouseLeave={() => setHoveredDayKey(null)}
                      onClick={() => handleInspectDayFromChart(d.dayKey, b)}
                    >
                      {/* Slot highlight: incomplete days or hover */}
                      <rect
                        x={slotX + 1.5}
                        y={dPadTop - 4}
                        width={dSlotWidth - 3}
                        height={dPlotHeight + 6}
                        rx={4}
                        fill={
                          isHovered
                            ? '#eef6fd'
                            : isIncomplete
                              ? '#fff1f2'
                              : d.isWeekend && !hasCases
                                ? '#f8fafc'
                                : 'transparent'
                        }
                        stroke={
                          isHovered ? '#9bcbf0' : isIncomplete ? '#fecdd3' : 'transparent'
                        }
                        strokeWidth={1}
                      />

                      {hasCases && b ? (
                        <>
                          {/* Total cases dashed cap in count mode */}
                          {totalCapY !== null && (
                            <line
                              x1={preX - 1}
                              y1={totalCapY}
                              x2={postX + dBarWidth + 1}
                              y2={totalCapY}
                              stroke="#64748b"
                              strokeWidth={1.2}
                              strokeDasharray="2 2"
                            />
                          )}

                          {/* Pre-op Bar */}
                          <rect
                            x={preX}
                            y={preH > 0 ? preTop : baseY - 2}
                            width={dBarWidth}
                            height={preH > 0 ? preH : 2}
                            rx={2.5}
                            fill={preH > 0 ? '#72b1e4' : '#e2e8f0'}
                            opacity={hoveredDayKey && !isHovered ? 0.6 : 1}
                          />

                          {/* Post-op Bar */}
                          <rect
                            x={postX}
                            y={postH > 0 ? postTop : baseY - 2}
                            width={dBarWidth}
                            height={postH > 0 ? postH : 2}
                            rx={2.5}
                            fill={postH > 0 ? '#75c69f' : '#e2e8f0'}
                            opacity={hoveredDayKey && !isHovered ? 0.6 : 1}
                          />

                          {/* Compact numeric label above hovered day */}
                          {isHovered && (
                            <text
                              x={slotCenter}
                              y={Math.max(12, Math.min(preTop, postTop) - 6)}
                              textAnchor="middle"
                              fontSize={9.5}
                              fontWeight={700}
                              fill="#243040"
                              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                            >
                              {dailyChartMetric === 'pct'
                                ? b.postOpTargetCases > 0
                                  ? `${Math.round(b.preOpPct)}/${Math.round(b.postOpPct)}%`
                                  : `${Math.round(b.preOpPct)}%/-`
                                : `${b.preOpVisited}/${b.totalCases}·${b.postOpVisited}/${b.postOpTargetCases}`}
                            </text>
                          )}
                        </>
                      ) : (
                        <line
                          x1={slotCenter - 5}
                          y1={baseY - 1}
                          x2={slotCenter + 5}
                          y2={baseY - 1}
                          stroke="#e2e8f0"
                          strokeWidth={1.5}
                        />
                      )}

                      {/* Day Number (1..31) */}
                      <text
                        x={slotCenter}
                        y={baseY + 15}
                        textAnchor="middle"
                        fontSize={10.5}
                        fontWeight={hasCases ? 700 : 400}
                        fill={
                          isIncomplete
                            ? '#9f1239'
                            : hasCases
                              ? '#243040'
                              : '#94a3b8'
                        }
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {d.dayNum}
                      </text>

                      {/* Case count sub-label for days with cases */}
                      <text
                        x={slotCenter}
                        y={baseY + 29}
                        textAnchor="middle"
                        fontSize={8.5}
                        fill={hasCases ? (isIncomplete ? '#be123c' : '#64748b') : '#cbd5e1'}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {hasCases && b ? `${b.totalCases}` : d.weekdayShort}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        )}

        {/* Collapsible Daily Case Report Header Bar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-pborder/70">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 font-mono tabular-nums">
            <span className="font-sans font-semibold text-[#243040]">
              รายงานเคสรายวัน ({selectedMonthLabel})
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>{dailySummaryTotals.totalDays} วันผ่าตัด</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>{dailySummaryTotals.totalCases} เคส</span>
            {dailySummaryTotals.totalDays > dailySummaryTotals.completeDays && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-sans font-medium text-rose-700">
                  ยังไม่ครบ {dailySummaryTotals.totalDays - dailySummaryTotals.completeDays} วัน
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {showDailyCaseReport && (
              <>
                <div className="inline-flex items-center rounded-lg border border-pborder bg-slate-50 p-0.5 text-[11px]">
                  {(
                    [
                      { key: 'all', label: 'ทุกวัน' },
                      { key: 'incomplete', label: 'ยังไม่ครบ' },
                      { key: 'complete', label: 'ครบแล้ว' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setDailyStatusFilter(f.key)}
                      className={`px-2 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                        dailyStatusFilter === f.key
                          ? 'bg-white text-[#243040] shadow-2xs font-semibold'
                          : 'text-slate-600 hover:text-[#243040]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setDailySortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-pborder rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {dailySortOrder === 'desc' ? 'ล่าสุด → เก่าสุด' : 'เก่าสุด → ล่าสุด'}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setShowDailyCaseReport((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-pblue-800 bg-pblue-50/70 border border-pblue-200 rounded-lg hover:bg-pblue-100 transition-colors whitespace-nowrap shrink-0"
            >
              {showDailyCaseReport ? (
                <>
                  ซ่อนรายงานเคส
                  <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  แสดงรายงานเคส
                  <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>

        {showDailyCaseReport && (visibleDaily.length === 0 ? (
          <div className="py-8 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50 space-y-1">
            <p className="text-xs font-medium text-slate-700">
              {dailyStatusFilter === 'incomplete'
                ? 'ไม่พบวันที่ยังเยี่ยมไม่ครบในช่วงที่เลือก (เยี่ยมครบทั้งหมดแล้ว)'
                : 'ยังไม่มีข้อมูลการผ่าตัดรายวันในช่วงที่เลือก'}
            </p>
            {dailyStatusFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setDailyStatusFilter('all')}
                className="text-xs font-medium text-pblue-800 hover:underline"
              >
                แสดงทุกวัน
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto border border-pborder rounded-lg">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-pborder">
                  <th className="py-2 px-3 font-semibold whitespace-nowrap">วันที่ผ่าตัด</th>
                  <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">
                    เคสทั้งหมด
                  </th>
                  <th className="py-2 px-3 font-semibold whitespace-nowrap min-w-[165px]">
                    เยี่ยม Pre-op
                  </th>
                  <th className="py-2 px-3 font-semibold whitespace-nowrap min-w-[165px]">
                    เยี่ยม Post-op
                  </th>
                  <th className="py-2 px-3 font-semibold whitespace-nowrap">สถานะครบถ้วน</th>
                  <th className="no-print py-2 px-3 font-semibold text-right whitespace-nowrap">
                    รายชื่อเคส
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pborder/70">
                {visibleDaily.map((day) => {
                  const isExpanded = Boolean(expandedDays[day.dayKey]);
                  return (
                    <React.Fragment key={day.dayKey}>
                      <tr
                        id={`daily-row-${day.dayKey}`}
                        className={`transition-colors ${
                          day.isComplete
                            ? 'hover:bg-pgreen-50/35'
                            : 'bg-rose-50/20 hover:bg-rose-50/45'
                        }`}
                      >
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-semibold text-[#243040] font-mono tabular-nums">
                            {day.label}
                            {day.weekdayShort ? (
                              <span className="font-sans font-normal text-slate-500 ml-1">
                                ({day.weekdayShort})
                              </span>
                            ) : null}
                          </div>
                          {day.relativeTag && (
                            <div className="text-[10px] font-semibold text-pblue-700">
                              {day.relativeTag}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums">
                          <div className="font-bold text-[#243040]">{day.totalCases} ราย</div>
                          {day.emergencyCount > 0 && (
                            <div className="text-[10px] text-slate-500">
                              Elec {day.electiveCount} · E {day.emergencyCount}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                            <span
                              className={`font-semibold ${
                                day.preOpPending === 0 ? 'text-pblue-800' : 'text-rose-800'
                              }`}
                            >
                              {day.preOpVisited}/{day.totalCases} ({formatPctCompact(day.preOpPct)})
                            </span>
                            {day.preOpPending > 0 && (
                              <span className="text-[10px] font-sans font-semibold text-rose-700">
                                ขาด {day.preOpPending}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                day.preOpPending === 0 ? 'bg-pblue-500' : 'bg-rose-400'
                              }`}
                              style={{ width: `${Math.min(100, day.preOpPct)}%` }}
                            />
                          </div>
                        </td>

                        <td className="py-2.5 px-3">
                          {day.postOpTargetCases === 0 ? (
                            <>
                              <div className="flex items-center justify-between gap-2 text-slate-500">
                                <span className="font-medium">รอผ่าตัด / เลื่อนทั้งหมด</span>
                                <span className="text-[10px] font-mono tabular-nums">
                                  ไม่นับ {day.postOpExcludedCount}
                                </span>
                              </div>
                              <div className="mt-1 h-1.5 bg-slate-100 rounded-full overflow-hidden" />
                            </>
                          ) : (
                            <>
                              <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                                <span
                                  className={`font-semibold ${
                                    day.postOpPending === 0 ? 'text-pgreen-800' : 'text-amber-800'
                                  }`}
                                >
                                  {day.postOpVisited}/{day.postOpTargetCases} (
                                  {formatPctCompact(day.postOpPct)})
                                </span>
                                {day.postOpPending > 0 ? (
                                  <span className="text-[10px] font-sans font-semibold text-amber-800">
                                    ขาด {day.postOpPending}
                                  </span>
                                ) : day.postOpExcludedCount > 0 ? (
                                  <span className="text-[10px] font-sans text-slate-500">
                                    ไม่นับ {day.postOpExcludedCount}
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    day.postOpPending === 0 ? 'bg-pgreen-500' : 'bg-amber-400'
                                  }`}
                                  style={{ width: `${Math.min(100, day.postOpPct)}%` }}
                                />
                              </div>
                            </>
                          )}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {day.isComplete ? (
                            day.postOpTargetCases === 0 ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-slate-50 border-slate-200 text-slate-700 text-[11px] font-semibold">
                                <Clock className="w-3 h-3 shrink-0 text-slate-500" />
                                Pre-op ครบ (เลื่อน/รอผ่าตัด)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-emerald-50 border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                                <CheckCircle2 className="w-3 h-3 shrink-0" />
                                เยี่ยมครบแล้ว
                              </span>
                            )
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-rose-50 border-rose-200 text-rose-800 text-[11px] font-semibold">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              ยังไม่ครบ
                            </span>
                          )}
                        </td>

                        <td className="no-print py-2.5 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleDayExpand(day.dayKey)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-pblue-800 bg-pblue-50/70 border border-pblue-200 rounded-md hover:bg-pblue-100 transition-colors whitespace-nowrap"
                          >
                            {isExpanded ? (
                              <>
                                ซ่อนรายชื่อ
                                <ChevronUp className="w-3 h-3" />
                              </>
                            ) : (
                              <>
                                ดูเคส ({day.totalCases})
                                <ChevronDown className="w-3 h-3" />
                              </>
                            )}
                          </button>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/90">
                          <td colSpan={6} className="p-3">
                            <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                              {day.cases.map((c) => {
                                const rec = c.record;
                                const nvReason = c.preExplicitNotVisited
                                  ? formatPreOpNotVisitedReasons(
                                      rec.formData?.preOpNotVisited,
                                      true,
                                    )
                                  : '';
                                return (
                                  <div
                                    key={rec.id}
                                    className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-slate-50"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-mono tabular-nums text-slate-500">
                                          {rec.hn || '—'}
                                        </span>
                                        <span className="font-semibold text-[#243040]">
                                          {rec.patientName || 'ไม่ระบุชื่อ'}
                                        </span>
                                        <span
                                          className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${
                                            c.isEmergency
                                              ? 'bg-rose-50 text-rose-800 border-rose-200'
                                              : 'bg-pblue-50 text-pblue-800 border-pblue-200'
                                          }`}
                                        >
                                          {c.isEmergency ? 'Emergency' : 'Elective'}
                                        </span>
                                        {rec.ward?.trim() && (
                                          <span className="text-[11px] text-slate-500">
                                            {rec.ward.trim()}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                        {formatOperationDisplay(rec.operation) || rec.diagnosis || 'ยังไม่ระบุหัตถการ'}
                                        {nvReason ? ` · ไม่ได้เยี่ยม Pre-op: ${nvReason}` : ''}
                                      </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => onSelectRecord(rec)}
                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                          c.preVisited
                                            ? 'bg-pblue-50 text-pblue-800 border-pblue-200 hover:bg-pblue-100'
                                            : c.preExplicitNotVisited
                                              ? 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                                              : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                                        }`}
                                        title="คลิกเพื่อเปิดหน้า Pre-op ของผู้ป่วยรายนี้"
                                      >
                                        {c.preVisited ? (
                                          <CheckCircle2 className="w-3 h-3 text-pblue-700" />
                                        ) : c.preExplicitNotVisited ? (
                                          <XCircle className="w-3 h-3 text-rose-700" />
                                        ) : (
                                          <Clock className="w-3 h-3 text-amber-700" />
                                        )}
                                        Pre-op:{' '}
                                        {c.preVisited
                                          ? 'เยี่ยมแล้ว'
                                          : c.preExplicitNotVisited
                                            ? 'ไม่ได้เยี่ยม'
                                            : 'รอเยี่ยม'}
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() =>
                                          onSelectRecordPostOp
                                            ? onSelectRecordPostOp(rec)
                                            : onSelectRecord(rec)
                                        }
                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                          c.postVisited
                                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                            : c.postOpExclusionReason === 'cancelled'
                                              ? 'bg-rose-50/80 text-rose-800 border-rose-200 hover:bg-rose-100'
                                              : c.postOpExclusionReason === 'postponed'
                                                ? 'bg-amber-50/70 text-amber-800 border-amber-200 hover:bg-amber-100'
                                                : c.postOpExclusionReason === 'not_operated'
                                                  ? 'bg-rose-50/70 text-rose-800 border-rose-200 hover:bg-rose-100'
                                                  : c.postOpExclusionReason === 'future_operation'
                                                    ? 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                                    : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                                        }`}
                                        title="คลิกเพื่อเปิดหน้า Post-op ของผู้ป่วยรายนี้"
                                      >
                                        {c.postVisited ? (
                                          <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                                        ) : (
                                          <Clock
                                            className={`w-3 h-3 ${
                                              c.postOpExclusionReason
                                                ? 'text-slate-500'
                                                : 'text-amber-700'
                                            }`}
                                          />
                                        )}
                                        Post-op:{' '}
                                        {c.postVisited
                                          ? 'เยี่ยมแล้ว'
                                          : c.postOpExclusionReason === 'cancelled'
                                            ? 'ยกเลิกผ่าตัด (ไม่นับ)'
                                            : c.postOpExclusionReason === 'postponed'
                                              ? 'เลื่อนผ่าตัด (ไม่นับ)'
                                              : c.postOpExclusionReason === 'not_operated'
                                                ? 'ไม่ได้ผ่าตัด (ไม่นับ)'
                                                : c.postOpExclusionReason === 'future_operation'
                                                  ? 'รอผ่าตัด (ไม่นับ)'
                                                  : 'รอเยี่ยม'}
                                      </button>
                                    </div>
                                  </div>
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
            </table>
          </div>
        ))}
      </div>

      {/* PART 2: Monthly Rollup Summary (Chart + Monthly Table) */}
      <div className="pt-4 border-t border-pborder space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-xs font-bold text-[#243040] uppercase tracking-wide">
              2. สรุปยอดการเยี่ยมรายเดือน (Monthly Rollup Summary)
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              รวมผลจากข้อมูลรายวันเพื่อดูภาพรวมรายเดือน (คลิกเดือนในตารางเพื่อดูรายละเอียดรายวันของเดือนนั้นด้านบน)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3.5 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-pblue-400 inline-block" />
              <span>เยี่ยม Pre-op (%)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-pgreen-400 inline-block" />
              <span>เยี่ยม Post-op (%)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-prose-700 font-medium">
              <span className="w-4 border-t-[1.5px] border-dashed border-prose-400 inline-block" />
              <span>เกณฑ์ 100%</span>
            </span>
          </div>
        </div>

        {/* Monthly Grand Totals Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-700">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              รวมทุกเดือน:{' '}
              <strong className="text-[#243040]">{monthlyTotals.totalCases}</strong> ราย (
              {monthlyTotals.completeDays}/{monthlyTotals.totalDays} วันครบ)
            </span>
            <span className="text-slate-300" aria-hidden="true">|</span>
            <span>
              Pre-op รวม:{' '}
              <strong className="text-pblue-800">{monthlyTotals.prePct.toFixed(1)}%</strong>{' '}
              <span className="text-slate-500">
                ({monthlyTotals.pre}/{monthlyTotals.totalCases})
              </span>
            </span>
            <span className="text-slate-300" aria-hidden="true">|</span>
            <span>
              Post-op รวม:{' '}
              <strong className="text-pgreen-800">
                {monthlyTotals.postTarget > 0 ? `${monthlyTotals.postPct.toFixed(1)}%` : '—'}
              </strong>{' '}
              <span className="text-slate-500">
                ({monthlyTotals.post}/{monthlyTotals.postTarget}
                {monthlyTotals.postExcluded > 0
                  ? ` · ไม่นับเลื่อน/รอผ่าตัด ${monthlyTotals.postExcluded}`
                  : ''}
                )
              </span>
            </span>
          </div>

          {activeHoveredMonth && (
            <div className="text-xs font-mono tabular-nums text-slate-700 bg-pblue-50/70 border border-pblue-200 rounded-lg px-3 py-1">
              <strong className="font-sans text-[#243040]">{activeHoveredMonth.fullLabel}:</strong>{' '}
              {activeHoveredMonth.totalCases} ราย · Pre-op{' '}
              <span className="text-pblue-800 font-semibold">
                {activeHoveredMonth.preOpVisited}/{activeHoveredMonth.totalCases} (
                {activeHoveredMonth.preOpPct.toFixed(1)}%)
              </span>{' '}
              · Post-op{' '}
              <span className="text-pgreen-800 font-semibold">
                {activeHoveredMonth.postOpVisited}/{activeHoveredMonth.postOpTargetCases} (
                {activeHoveredMonth.postOpTargetCases > 0
                  ? `${activeHoveredMonth.postOpPct.toFixed(1)}%`
                  : '—'}
                )
              </span>
              {activeHoveredMonth.postOpExcludedCount > 0 && (
                <span className="ml-1 font-sans text-slate-500">
                  (ไม่นับ {activeHoveredMonth.postOpExcludedCount})
                </span>
              )}
            </div>
          )}
        </div>

        {visibleMonthly.length === 0 ? (
          <div className="py-8 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50 text-xs text-slate-600">
            ยังไม่มีข้อมูลสรุปรายเดือนในกลุ่มเคสที่เลือก
          </div>
        ) : (
          <>
            {/* Grouped Monthly SVG Chart */}
            <div className="overflow-x-auto pb-1">
              <svg
                viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                className="w-full h-auto min-w-[460px] max-h-[260px]"
                role="img"
                aria-label="กราฟสรุปอัตราการเยี่ยม Pre-op และ Post-op รายเดือน"
              >
                {yTicks.map((tick) => {
                  const y = yForPct(tick);
                  return (
                    <g key={tick}>
                      {tick !== 100 && (
                        <line
                          x1={padLeft}
                          y1={y}
                          x2={padLeft + plotWidth}
                          y2={y}
                          stroke={tick === 0 ? '#cbd5e1' : '#e2e8f0'}
                          strokeWidth={tick === 0 ? 1.2 : 1}
                        />
                      )}
                      <text
                        x={padLeft - 8}
                        y={y + 4}
                        textAnchor="end"
                        fontSize={10.5}
                        fontWeight={tick === 100 ? 700 : 400}
                        fill={tick === 100 ? '#944b5c' : '#64748b'}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {tick}%
                      </text>
                    </g>
                  );
                })}

                <line
                  x1={padLeft}
                  y1={target100Y}
                  x2={padLeft + plotWidth}
                  y2={target100Y}
                  stroke="#c98392"
                  strokeWidth={1.35}
                  strokeDasharray="5 4"
                />
                <text
                  x={padLeft + plotWidth - 2}
                  y={target100Y - 8}
                  textAnchor="end"
                  fontSize={10}
                  fill="#944b5c"
                  fontWeight={700}
                >
                  เกณฑ์ 100%
                </text>

                {visibleMonthly.map((point, idx) => {
                  const slotStart =
                    padLeft +
                    (plotWidth - visibleMonthly.length * groupSlotWidth) / 2 +
                    idx * groupSlotWidth;
                  const slotCenter = slotStart + groupSlotWidth / 2;
                  const preX = slotCenter - barGap / 2 - barWidth;
                  const postX = slotCenter + barGap / 2;
                  const preBarTop = yForPct(point.preOpPct);
                  const postBarTop = yForPct(point.postOpPct);
                  const baseY = yForPct(0);
                  const preBarHeight = Math.max(0, baseY - preBarTop);
                  const postBarHeight = Math.max(0, baseY - postBarTop);
                  const isHovered = hoveredMonth === point.monthKey;
                  const isSelectedMonth = effectiveMonthForDaily === point.monthKey;

                  return (
                    <g
                      key={point.monthKey}
                      className="cursor-pointer"
                      onClick={() => setSelectedMonth(point.monthKey)}
                      onMouseEnter={() => setHoveredMonth(point.monthKey)}
                      onMouseLeave={() => setHoveredMonth(null)}
                    >
                      <rect
                        x={slotStart + 4}
                        y={padTop - 8}
                        width={groupSlotWidth - 8}
                        height={plotHeight + 12}
                        rx={8}
                        fill={isSelectedMonth || isHovered ? '#f0f7fd' : 'transparent'}
                        stroke={isSelectedMonth ? '#9bcbf0' : isHovered ? '#c5e2f8' : 'transparent'}
                        strokeWidth={1}
                      />

                      <rect
                        x={preX}
                        y={preBarHeight > 0 ? preBarTop : baseY - 2}
                        width={barWidth}
                        height={preBarHeight > 0 ? preBarHeight : 2}
                        rx={4}
                        fill={preBarHeight > 0 ? '#72b1e4' : '#e2e8f0'}
                        opacity={hoveredMonth && !isHovered ? 0.55 : 1}
                      />
                      <text
                        x={preX + barWidth / 2}
                        y={Math.max(13, preBarTop - 6)}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight={700}
                        fill="#255b87"
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {formatPctCompact(point.preOpPct)}
                      </text>

                      <rect
                        x={postX}
                        y={postBarHeight > 0 ? postBarTop : baseY - 2}
                        width={barWidth}
                        height={postBarHeight > 0 ? postBarHeight : 2}
                        rx={4}
                        fill={postBarHeight > 0 ? '#75c69f' : '#e2e8f0'}
                        opacity={hoveredMonth && !isHovered ? 0.55 : 1}
                      />
                      <text
                        x={postX + barWidth / 2}
                        y={Math.max(13, postBarTop - 6)}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight={700}
                        fill="#23684c"
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {formatPctCompact(point.postOpPct)}
                      </text>

                      <text
                        x={slotCenter}
                        y={baseY + 18}
                        textAnchor="middle"
                        fontSize={11.5}
                        fontWeight={isSelectedMonth ? 700 : 600}
                        fill={isSelectedMonth ? '#255b87' : '#1e293b'}
                      >
                        {point.label}
                      </text>
                      <text
                        x={slotCenter}
                        y={baseY + 34}
                        textAnchor="middle"
                        fontSize={10}
                        fill="#64748b"
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        ({point.totalCases} ราย)
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Monthly Summary Table */}
            <div className="overflow-x-auto border border-pborder rounded-lg">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 border-b border-pborder">
                    <th className="py-2 px-3 font-semibold">เดือน</th>
                    <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">
                      วันที่เยี่ยมครบ
                    </th>
                    <th className="py-2 px-3 font-semibold text-right whitespace-nowrap">
                      เคสทั้งหมด
                    </th>
                    <th className="py-2 px-3 font-semibold text-right whitespace-nowrap text-pblue-800">
                      เยี่ยม Pre-op (ราย / %)
                    </th>
                    <th className="py-2 px-3 font-semibold text-right whitespace-nowrap text-pgreen-800">
                      เยี่ยม Post-op (ราย / %)
                    </th>
                    <th className="py-2 px-3 font-semibold whitespace-nowrap">
                      สรุปครบทั้งเดือน
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
                  {visibleMonthly.map((m) => {
                    const isSelectedMonth = effectiveMonthForDaily === m.monthKey;
                    return (
                      <tr
                        key={m.monthKey}
                        onClick={() => setSelectedMonth(m.monthKey)}
                        onMouseEnter={() => setHoveredMonth(m.monthKey)}
                        onMouseLeave={() => setHoveredMonth(null)}
                        className={`cursor-pointer transition-colors ${
                          isSelectedMonth
                            ? 'bg-pblue-50/80'
                            : hoveredMonth === m.monthKey
                              ? 'bg-pblue-50/40'
                              : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2 px-3 font-sans font-semibold text-[#243040] whitespace-nowrap">
                          {m.fullLabel}
                          {isSelectedMonth && (
                            <span className="ml-2 text-[10px] font-medium text-pblue-700">
                              (กำลังดูรายวัน)
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap text-slate-700">
                          {m.completeDays}/{m.totalDays} วัน
                        </td>
                        <td className="py-2 px-3 text-right text-[#243040] font-semibold whitespace-nowrap">
                          {m.totalCases} ราย
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <span className="text-slate-600">
                            {m.preOpVisited}/{m.totalCases}
                          </span>{' '}
                          <strong className="text-pblue-800">({m.preOpPct.toFixed(1)}%)</strong>
                          {m.preOpPending > 0 && (
                            <span className="ml-1.5 text-[10px] font-sans text-rose-700">
                              ขาด {m.preOpPending}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          {m.postOpTargetCases === 0 ? (
                            <span className="text-slate-500 font-sans text-[11px]">
                              ไม่นับเลื่อน/รอผ่าตัด ({m.postOpExcludedCount})
                            </span>
                          ) : (
                            <>
                              <span className="text-slate-600">
                                {m.postOpVisited}/{m.postOpTargetCases}
                              </span>{' '}
                              <strong className="text-pgreen-800">({m.postOpPct.toFixed(1)}%)</strong>
                              {m.postOpPending > 0 && (
                                <span className="ml-1.5 text-[10px] font-sans text-amber-800">
                                  ขาด {m.postOpPending}
                                </span>
                              )}
                              {m.postOpExcludedCount > 0 && (
                                <span className="ml-1.5 text-[10px] font-sans text-slate-500">
                                  (ไม่นับ {m.postOpExcludedCount})
                                </span>
                              )}
                            </>
                          )}
                        </td>
                        <td className="py-2 px-3 font-sans whitespace-nowrap">
                          {m.isCompleteMonth ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-emerald-50 border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              เยี่ยมครบ 100%
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-rose-50 border-rose-200 text-rose-800 text-[11px] font-semibold">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              ยังไม่ครบ
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
        </>
      )}
    </section>
  );
}
