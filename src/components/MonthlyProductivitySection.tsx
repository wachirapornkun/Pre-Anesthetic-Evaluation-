import React, { useMemo, useState } from 'react';
import { Activity, ChevronDown, ChevronUp, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  formatAnesthesiaDuration,
  formatThaiMonthYearLabel,
  getEffectiveScheduleType,
  getRecordAnesthesiaDurationMinutes,
  getRecordDayKey,
  getRecordMonthKey,
  isPostOpVisited,
  isPreOpVisited,
  PreAnestheticEvaluation,
} from '../types/evaluation';

export type ProductivityFormulaMode = 'nursing_division_asa' | 'actual_or_time';
export type ProductivityWorkdayMode = 'calendar_weekdays' | 'active_or_days' | 'fixed';
export type ProductivityWorkloadMode = 'anesthesia_plus_visits' | 'anesthesia_only';

export interface NursingDivisionAsaWeights {
  asa1: number;
  asa2: number;
  asa3: number;
  asa4: number;
  asa5Plus: number;
  unspecified: number;
}

export const DEFAULT_NURSING_DIVISION_ASA_WEIGHTS: NursingDivisionAsaWeights = {
  asa1: 3.53,
  asa2: 5.33,
  asa3: 6.64,
  asa4: 7.12,
  asa5Plus: 7.53,
  unspecified: 3.53,
};

export interface MonthlyProductivityConfig {
  formulaMode: ProductivityFormulaMode;
  defaultStaffCount: number;
  /** Per-month nurse count overrides keyed by monthKey (e.g. '2026-04': 9) */
  monthlyStaffCounts: Record<string, number>;
  /** Standard working hours per shift (Division of Nursing default = 7 hrs) */
  hoursPerDay: number;
  workdayMode: ProductivityWorkdayMode;
  fixedWorkdays: number;
  /** Optional per-month working-day overrides (e.g. adjusting for Thai public holidays) */
  monthlyWorkdays: Record<string, number>;
  asaWeights: NursingDivisionAsaWeights;
  // Parameters for actual_or_time comparison mode
  workloadMode: ProductivityWorkloadMode;
  preOpMinutesPerCase: number;
  postOpMinutesPerCase: number;
  estimateMissingDuration: boolean;
  fallbackAnesthesiaMinutes: number;
}

export const DEFAULT_PRODUCTIVITY_CONFIG: MonthlyProductivityConfig = {
  formulaMode: 'nursing_division_asa',
  defaultStaffCount: 10,
  monthlyStaffCounts: {},
  hoursPerDay: 7,
  workdayMode: 'calendar_weekdays',
  fixedWorkdays: 22,
  monthlyWorkdays: {},
  asaWeights: { ...DEFAULT_NURSING_DIVISION_ASA_WEIGHTS },
  workloadMode: 'anesthesia_plus_visits',
  preOpMinutesPerCase: 15,
  postOpMinutesPerCase: 10,
  estimateMissingDuration: false,
  fallbackAnesthesiaMinutes: 75,
};

const STORAGE_KEY_V2 = 'bph_dashboard_productivity_cfg_v2';
const STORAGE_KEY_V1 = 'bph_dashboard_productivity_cfg_v1';

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function clampFloat(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

function sanitizeNumberRecord(
  raw: unknown,
  min: number,
  max: number,
): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(v);
    if (k && Number.isFinite(n) && n >= min && n <= max) {
      out[k] = Math.round(n);
    }
  }
  return out;
}

export function loadProductivityConfig(): MonthlyProductivityConfig {
  try {
    const rawV2 = localStorage.getItem(STORAGE_KEY_V2);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<MonthlyProductivityConfig>;
      if (parsed && typeof parsed === 'object') {
        const w = parsed.asaWeights;
        return {
          formulaMode:
            parsed.formulaMode === 'actual_or_time' ? 'actual_or_time' : 'nursing_division_asa',
          defaultStaffCount: clampInt(
            parsed.defaultStaffCount,
            1,
            200,
            DEFAULT_PRODUCTIVITY_CONFIG.defaultStaffCount,
          ),
          monthlyStaffCounts: sanitizeNumberRecord(parsed.monthlyStaffCounts, 1, 200),
          hoursPerDay: clampFloat(
            parsed.hoursPerDay,
            1,
            24,
            DEFAULT_PRODUCTIVITY_CONFIG.hoursPerDay,
          ),
          workdayMode:
            parsed.workdayMode === 'active_or_days' ||
            parsed.workdayMode === 'fixed' ||
            parsed.workdayMode === 'calendar_weekdays'
              ? parsed.workdayMode
              : DEFAULT_PRODUCTIVITY_CONFIG.workdayMode,
          fixedWorkdays: clampInt(
            parsed.fixedWorkdays,
            1,
            31,
            DEFAULT_PRODUCTIVITY_CONFIG.fixedWorkdays,
          ),
          monthlyWorkdays: sanitizeNumberRecord(parsed.monthlyWorkdays, 1, 31),
          asaWeights: {
            asa1: clampFloat(w?.asa1, 0.1, 24, DEFAULT_NURSING_DIVISION_ASA_WEIGHTS.asa1),
            asa2: clampFloat(w?.asa2, 0.1, 24, DEFAULT_NURSING_DIVISION_ASA_WEIGHTS.asa2),
            asa3: clampFloat(w?.asa3, 0.1, 24, DEFAULT_NURSING_DIVISION_ASA_WEIGHTS.asa3),
            asa4: clampFloat(w?.asa4, 0.1, 24, DEFAULT_NURSING_DIVISION_ASA_WEIGHTS.asa4),
            asa5Plus: clampFloat(
              w?.asa5Plus,
              0.1,
              24,
              DEFAULT_NURSING_DIVISION_ASA_WEIGHTS.asa5Plus,
            ),
            unspecified: clampFloat(
              w?.unspecified,
              0,
              24,
              DEFAULT_NURSING_DIVISION_ASA_WEIGHTS.unspecified,
            ),
          },
          workloadMode:
            parsed.workloadMode === 'anesthesia_only' ? 'anesthesia_only' : 'anesthesia_plus_visits',
          preOpMinutesPerCase: clampInt(
            parsed.preOpMinutesPerCase,
            0,
            120,
            DEFAULT_PRODUCTIVITY_CONFIG.preOpMinutesPerCase,
          ),
          postOpMinutesPerCase: clampInt(
            parsed.postOpMinutesPerCase,
            0,
            120,
            DEFAULT_PRODUCTIVITY_CONFIG.postOpMinutesPerCase,
          ),
          estimateMissingDuration: Boolean(parsed.estimateMissingDuration),
          fallbackAnesthesiaMinutes: clampInt(
            parsed.fallbackAnesthesiaMinutes,
            10,
            360,
            DEFAULT_PRODUCTIVITY_CONFIG.fallbackAnesthesiaMinutes,
          ),
        };
      }
    }

    // Migrate basic fields from v1 if present, defaulting formula to Nursing Division
    const rawV1 = localStorage.getItem(STORAGE_KEY_V1);
    if (rawV1) {
      const v1 = JSON.parse(rawV1) as { staffCount?: unknown; hoursPerDay?: unknown; fixedWorkdays?: unknown };
      if (v1 && typeof v1 === 'object') {
        return {
          ...DEFAULT_PRODUCTIVITY_CONFIG,
          defaultStaffCount: clampInt(
            v1.staffCount,
            1,
            200,
            DEFAULT_PRODUCTIVITY_CONFIG.defaultStaffCount,
          ),
          hoursPerDay: clampFloat(
            v1.hoursPerDay,
            1,
            24,
            DEFAULT_PRODUCTIVITY_CONFIG.hoursPerDay,
          ),
          fixedWorkdays: clampInt(
            v1.fixedWorkdays,
            1,
            31,
            DEFAULT_PRODUCTIVITY_CONFIG.fixedWorkdays,
          ),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_PRODUCTIVITY_CONFIG };
}

export function countWeekdaysInMonth(monthKey: string): number | null {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return null;
  const yearCe = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  if (!Number.isFinite(yearCe) || monthIdx < 0 || monthIdx > 11) return null;
  const daysInMonth = new Date(yearCe, monthIdx + 1, 0).getDate();
  let weekdays = 0;
  for (let d = 1; d <= daysInMonth; d += 1) {
    const dow = new Date(yearCe, monthIdx, d).getDay();
    if (dow !== 0 && dow !== 6) {
      weekdays += 1;
    }
  }
  return weekdays;
}

/** Division of Nursing benchmark: <90% Over-staffed, 90-110% Appropriate, >110% Under-staffed */
export type ProductivityBandStatus = 'low' | 'optimal' | 'overload';

export function classifyProductivityBand(pct: number): ProductivityBandStatus {
  if (pct < 90) return 'low';
  if (pct <= 110) return 'optimal';
  return 'overload';
}

export interface MonthlyProductivityRow {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  yearCe: string;
  totalCases: number;
  electiveCases: number;
  emergencyCases: number;
  activeDays: number;
  asa1Count: number;
  asa2Count: number;
  asa3Count: number;
  asa4Count: number;
  asa5PlusCount: number;
  asaUnspecifiedCount: number;
  nursingDivisionRequiredHours: number;
  timedCases: number;
  untimedCases: number;
  preOpVisitedCount: number;
  postOpVisitedCount: number;
  actualAnesthesiaMinutes: number;
  estimatedMissingMinutes: number;
  effectiveAnesthesiaMinutes: number;
  visitCareMinutes: number;
  actualOrWorkloadHours: number;
  requiredHours: number;
  staffCount: number;
  hasCustomStaffCount: boolean;
  workingDaysInMonth: number;
  hasCustomWorkdays: boolean;
  providedStaffHours: number;
  productivityPct: number;
  casesPerStaff: number;
  hoursPerStaff: number;
  bandStatus: ProductivityBandStatus;
}

export function computeMonthlyProductivityRows(
  records: PreAnestheticEvaluation[],
  config: MonthlyProductivityConfig,
): MonthlyProductivityRow[] {
  const monthMap = new Map<
    string,
    {
      totalCases: number;
      electiveCases: number;
      emergencyCases: number;
      activeDaysSet: Set<string>;
      asa1Count: number;
      asa2Count: number;
      asa3Count: number;
      asa4Count: number;
      asa5PlusCount: number;
      asaUnspecifiedCount: number;
      timedCases: number;
      actualAnesthesiaMinutes: number;
      preOpVisitedCount: number;
      postOpVisitedCount: number;
    }
  >();

  let globalTimedCases = 0;
  let globalTimedMinutes = 0;

  records.forEach((r) => {
    const mKey = getRecordMonthKey(r);
    let entry = monthMap.get(mKey);
    if (!entry) {
      entry = {
        totalCases: 0,
        electiveCases: 0,
        emergencyCases: 0,
        activeDaysSet: new Set<string>(),
        asa1Count: 0,
        asa2Count: 0,
        asa3Count: 0,
        asa4Count: 0,
        asa5PlusCount: 0,
        asaUnspecifiedCount: 0,
        timedCases: 0,
        actualAnesthesiaMinutes: 0,
        preOpVisitedCount: 0,
        postOpVisitedCount: 0,
      };
      monthMap.set(mKey, entry);
    }

    entry.totalCases += 1;
    if (getEffectiveScheduleType(r) === 'emergency') {
      entry.emergencyCases += 1;
    } else {
      entry.electiveCases += 1;
    }

    if (r.asaClass === 'I') entry.asa1Count += 1;
    else if (r.asaClass === 'II') entry.asa2Count += 1;
    else if (r.asaClass === 'III') entry.asa3Count += 1;
    else if (r.asaClass === 'IV') entry.asa4Count += 1;
    else if (r.asaClass === 'V' || r.asaClass === 'VI') entry.asa5PlusCount += 1;
    else entry.asaUnspecifiedCount += 1;

    const dayKey = getRecordDayKey(r);
    if (dayKey && dayKey !== 'UNDATED') {
      entry.activeDaysSet.add(dayKey);
    }

    if (isPreOpVisited(r)) entry.preOpVisitedCount += 1;
    if (isPostOpVisited(r)) entry.postOpVisitedCount += 1;

    const dur = getRecordAnesthesiaDurationMinutes(r.formData?.postAnesthesia);
    if (dur !== null && dur > 0) {
      entry.timedCases += 1;
      entry.actualAnesthesiaMinutes += dur;
      globalTimedCases += 1;
      globalTimedMinutes += dur;
    }
  });

  const globalAvgMinutes =
    globalTimedCases > 0
      ? Math.round(globalTimedMinutes / globalTimedCases)
      : config.fallbackAnesthesiaMinutes;

  const hoursPerDay = Math.max(1, config.hoursPerDay);
  const w = config.asaWeights;

  const rows: MonthlyProductivityRow[] = Array.from(monthMap.entries()).map(([monthKey, acc]) => {
    const labels = formatThaiMonthYearLabel(monthKey);
    const activeDays = acc.activeDaysSet.size;
    const untimedCases = Math.max(0, acc.totalCases - acc.timedCases);

    // 1) Division of Nursing Required Nursing Care Hours (ASA weighted)
    const nursingDivisionRequiredHours =
      acc.asa1Count * w.asa1 +
      acc.asa2Count * w.asa2 +
      acc.asa3Count * w.asa3 +
      acc.asa4Count * w.asa4 +
      acc.asa5PlusCount * w.asa5Plus +
      acc.asaUnspecifiedCount * w.unspecified;

    // 2) Actual OR Time + Visits comparison mode
    const monthAvgMinutes =
      acc.timedCases > 0
        ? Math.round(acc.actualAnesthesiaMinutes / acc.timedCases)
        : globalAvgMinutes;
    const estimatedMissingMinutes = config.estimateMissingDuration
      ? untimedCases * monthAvgMinutes
      : 0;
    const effectiveAnesthesiaMinutes = acc.actualAnesthesiaMinutes + estimatedMissingMinutes;
    const visitCareMinutes =
      config.workloadMode === 'anesthesia_plus_visits'
        ? acc.preOpVisitedCount * config.preOpMinutesPerCase +
          acc.postOpVisitedCount * config.postOpMinutesPerCase
        : 0;
    const actualOrWorkloadHours = (effectiveAnesthesiaMinutes + visitCareMinutes) / 60;

    const requiredHours =
      config.formulaMode === 'nursing_division_asa'
        ? nursingDivisionRequiredHours
        : actualOrWorkloadHours;

    // Per-month nurse count (supports different nurse counts per month)
    const customStaff = config.monthlyStaffCounts[monthKey];
    const hasCustomStaffCount =
      typeof customStaff === 'number' && Number.isFinite(customStaff) && customStaff >= 1;
    const staffCount = hasCustomStaffCount
      ? Math.round(customStaff)
      : Math.max(1, config.defaultStaffCount);

    // Per-month working days
    const customWorkdays = config.monthlyWorkdays[monthKey];
    const hasCustomWorkdays =
      typeof customWorkdays === 'number' && Number.isFinite(customWorkdays) && customWorkdays >= 1;
    let baseWorkdays = config.fixedWorkdays;
    if (config.workdayMode === 'calendar_weekdays') {
      baseWorkdays = countWeekdaysInMonth(monthKey) ?? config.fixedWorkdays;
    } else if (config.workdayMode === 'active_or_days') {
      baseWorkdays = Math.max(1, activeDays);
    }
    const workingDaysInMonth = hasCustomWorkdays ? Math.round(customWorkdays) : baseWorkdays;

    // Provided Staff Hours = Nurse Count (month) * Working Days (month) * Shift Hours (e.g. 7 hrs)
    const providedStaffHours = staffCount * workingDaysInMonth * hoursPerDay;
    const productivityPct =
      providedStaffHours > 0
        ? Math.round((requiredHours / providedStaffHours) * 1000) / 10
        : 0;

    return {
      monthKey,
      shortLabel: labels.shortLabel,
      fullLabel: labels.fullLabel,
      yearCe: labels.yearCe,
      totalCases: acc.totalCases,
      electiveCases: acc.electiveCases,
      emergencyCases: acc.emergencyCases,
      activeDays,
      asa1Count: acc.asa1Count,
      asa2Count: acc.asa2Count,
      asa3Count: acc.asa3Count,
      asa4Count: acc.asa4Count,
      asa5PlusCount: acc.asa5PlusCount,
      asaUnspecifiedCount: acc.asaUnspecifiedCount,
      nursingDivisionRequiredHours,
      timedCases: acc.timedCases,
      untimedCases,
      preOpVisitedCount: acc.preOpVisitedCount,
      postOpVisitedCount: acc.postOpVisitedCount,
      actualAnesthesiaMinutes: acc.actualAnesthesiaMinutes,
      estimatedMissingMinutes,
      effectiveAnesthesiaMinutes,
      visitCareMinutes,
      actualOrWorkloadHours,
      requiredHours,
      staffCount,
      hasCustomStaffCount,
      workingDaysInMonth,
      hasCustomWorkdays,
      providedStaffHours,
      productivityPct,
      casesPerStaff: Math.round((acc.totalCases / staffCount) * 10) / 10,
      hoursPerStaff: Math.round((requiredHours / staffCount) * 10) / 10,
      bandStatus: classifyProductivityBand(productivityPct),
    };
  });

  // Oldest -> newest for chart progression (UNDATED at end)
  return rows.sort((a, b) => {
    if (a.monthKey === 'UNDATED') return 1;
    if (b.monthKey === 'UNDATED') return -1;
    return a.monthKey.localeCompare(b.monthKey);
  });
}

function formatHoursDecimal(hours: number): string {
  return hours.toLocaleString('en-US', {
    minimumFractionDigits: hours >= 100 ? 0 : 1,
    maximumFractionDigits: 1,
  });
}

function getBandMeta(status: ProductivityBandStatus): {
  label: string;
  shortLabel: string;
  barColor: string;
  textClass: string;
} {
  if (status === 'optimal') {
    return {
      label: 'เหมาะสม (90–110%)',
      shortLabel: 'เหมาะสม',
      barColor: '#75c69f',
      textClass: 'text-pgreen-800',
    };
  }
  if (status === 'overload') {
    return {
      label: 'ภาระงานสูง (>110%)',
      shortLabel: 'ขาดอัตรากำลัง',
      barColor: '#c98392',
      textClass: 'text-prose-800',
    };
  }
  return {
    label: 'ต่ำกว่าเกณฑ์ (<90%)',
    shortLabel: 'เกินอัตรากำลัง',
    barColor: '#72b1e4',
    textClass: 'text-pblue-800',
  };
}

export interface MonthlyProductivitySectionProps {
  /** Active (non-cancelled) records already filtered by ward, operation, ASA, and schedule (BEFORE month filter) */
  recordsBeforeMonth: PreAnestheticEvaluation[];
  activeMonth: string;
  onSelectMonth: (monthKey: string) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function MonthlyProductivitySection({
  recordsBeforeMonth,
  activeMonth,
  onSelectMonth,
  isCollapsed,
  onToggleCollapse,
}: MonthlyProductivitySectionProps) {
  const [config, setConfig] = useState<MonthlyProductivityConfig>(() => loadProductivityConfig());
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);
  const [internalCollapsed, setInternalCollapsed] = useState<boolean>(false);
  const [staffDrafts, setStaffDrafts] = useState<Record<string, string>>({});
  const [workdayDrafts, setWorkdayDrafts] = useState<Record<string, string>>({});

  const effectiveCollapsed = isCollapsed ?? internalCollapsed;
  const handleToggleCollapse = () => {
    if (onToggleCollapse) {
      onToggleCollapse();
    } else {
      setInternalCollapsed((prev) => !prev);
    }
  };

  const persistConfig = (next: MonthlyProductivityConfig) => {
    try {
      localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const updateConfig = (patch: Partial<MonthlyProductivityConfig>) => {
    setConfig((prev) => {
      const next: MonthlyProductivityConfig = { ...prev, ...patch };
      persistConfig(next);
      return next;
    });
  };

  const handleStaffInputChange = (monthKey: string, value: string) => {
    setStaffDrafts((prev) => ({ ...prev, [monthKey]: value }));
    const trimmed = value.trim();
    if (!trimmed) return;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 1) {
      setConfig((prev) => {
        const next = {
          ...prev,
          monthlyStaffCounts: {
            ...prev.monthlyStaffCounts,
            [monthKey]: clampInt(parsed, 1, 200, prev.defaultStaffCount),
          },
        };
        persistConfig(next);
        return next;
      });
    }
  };

  const handleStaffInputBlur = (monthKey: string) => {
    const raw = staffDrafts[monthKey];
    setStaffDrafts((prev) => {
      if (!(monthKey in prev)) return prev;
      const next = { ...prev };
      delete next[monthKey];
      return next;
    });
    if (raw === undefined) return;
    const trimmed = raw.trim();
    if (!trimmed) {
      setConfig((prev) => {
        const nextMap = { ...prev.monthlyStaffCounts };
        delete nextMap[monthKey];
        const next = { ...prev, monthlyStaffCounts: nextMap };
        persistConfig(next);
        return next;
      });
    }
  };

  const handleWorkdayInputChange = (monthKey: string, value: string) => {
    setWorkdayDrafts((prev) => ({ ...prev, [monthKey]: value }));
    const trimmed = value.trim();
    if (!trimmed) return;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 1) {
      setConfig((prev) => {
        const next = {
          ...prev,
          monthlyWorkdays: {
            ...prev.monthlyWorkdays,
            [monthKey]: clampInt(parsed, 1, 31, prev.fixedWorkdays),
          },
        };
        persistConfig(next);
        return next;
      });
    }
  };

  const handleWorkdayInputBlur = (monthKey: string) => {
    const raw = workdayDrafts[monthKey];
    setWorkdayDrafts((prev) => {
      if (!(monthKey in prev)) return prev;
      const next = { ...prev };
      delete next[monthKey];
      return next;
    });
    if (raw === undefined) return;
    const trimmed = raw.trim();
    if (!trimmed) {
      setConfig((prev) => {
        const nextMap = { ...prev.monthlyWorkdays };
        delete nextMap[monthKey];
        const next = { ...prev, monthlyWorkdays: nextMap };
        persistConfig(next);
        return next;
      });
    }
  };

  const applyDefaultStaffToAllMonths = () => {
    setStaffDrafts({});
    updateConfig({ monthlyStaffCounts: {} });
  };

  const clearCustomWorkdays = () => {
    setWorkdayDrafts({});
    updateConfig({ monthlyWorkdays: {} });
  };

  const resetConfig = () => {
    setStaffDrafts({});
    setWorkdayDrafts({});
    const fresh: MonthlyProductivityConfig = {
      ...DEFAULT_PRODUCTIVITY_CONFIG,
      monthlyStaffCounts: {},
      monthlyWorkdays: {},
      asaWeights: { ...DEFAULT_NURSING_DIVISION_ASA_WEIGHTS },
    };
    setConfig(fresh);
    persistConfig(fresh);
  };

  const allMonthlyRows = useMemo(
    () => computeMonthlyProductivityRows(recordsBeforeMonth, config),
    [recordsBeforeMonth, config],
  );

  const availableYears = useMemo(() => {
    const years = Array.from(
      new Set(allMonthlyRows.map((r) => r.yearCe).filter(Boolean)),
    ).sort((a, b) => b.localeCompare(a));
    return years;
  }, [allMonthlyRows]);

  const datedRows = useMemo(() => {
    const onlyDated = allMonthlyRows.filter((r) => r.monthKey !== 'UNDATED');
    if (selectedYear === 'ALL') return onlyDated;
    return onlyDated.filter((r) => r.yearCe === selectedYear);
  }, [allMonthlyRows, selectedYear]);

  const undatedRow = useMemo(
    () => allMonthlyRows.find((r) => r.monthKey === 'UNDATED') ?? null,
    [allMonthlyRows],
  );

  const headlineRows = useMemo(() => {
    if (activeMonth !== 'ALL') {
      const matched = allMonthlyRows.filter((r) => r.monthKey === activeMonth);
      if (matched.length > 0) return matched;
    }
    return datedRows.length > 0 ? datedRows : allMonthlyRows;
  }, [activeMonth, allMonthlyRows, datedRows]);

  const totals = useMemo(() => {
    let totalCases = 0;
    let totalElective = 0;
    let totalEmergency = 0;
    let totalTimedCases = 0;
    let totalRequiredHours = 0;
    let totalProvidedHours = 0;
    let totalEffectiveAnesMin = 0;
    let totalVisitMin = 0;
    let totalActiveDays = 0;
    let totalStaffMonths = 0;
    let minStaff = Infinity;
    let maxStaff = 0;

    headlineRows.forEach((r) => {
      totalCases += r.totalCases;
      totalElective += r.electiveCases;
      totalEmergency += r.emergencyCases;
      totalTimedCases += r.timedCases;
      totalRequiredHours += r.requiredHours;
      totalProvidedHours += r.providedStaffHours;
      totalEffectiveAnesMin += r.effectiveAnesthesiaMinutes;
      totalVisitMin += r.visitCareMinutes;
      totalActiveDays += r.activeDays;
      totalStaffMonths += r.staffCount;
      if (r.staffCount < minStaff) minStaff = r.staffCount;
      if (r.staffCount > maxStaff) maxStaff = r.staffCount;
    });

    const monthCount = headlineRows.length;
    const avgProductivityPct =
      totalProvidedHours > 0
        ? Math.round((totalRequiredHours / totalProvidedHours) * 1000) / 10
        : 0;
    const avgStaffPerMonth =
      monthCount > 0 ? Math.round((totalStaffMonths / monthCount) * 10) / 10 : config.defaultStaffCount;
    const avgCasesPerMonth = monthCount > 0 ? Math.round((totalCases / monthCount) * 10) / 10 : 0;
    const avgHoursPerStaffPerMonth =
      totalStaffMonths > 0 ? Math.round((totalRequiredHours / totalStaffMonths) * 10) / 10 : 0;
    const avgCasesPerStaffPerMonth =
      totalStaffMonths > 0 ? Math.round((totalCases / totalStaffMonths) * 10) / 10 : 0;
    const timedCoveragePct =
      totalCases > 0 ? Math.round((totalTimedCases / totalCases) * 1000) / 10 : 0;

    let peakRow: MonthlyProductivityRow | null = null;
    for (const r of datedRows) {
      if (!peakRow || r.productivityPct > peakRow.productivityPct) {
        peakRow = r;
      }
    }

    return {
      monthCount,
      totalCases,
      totalElective,
      totalEmergency,
      totalTimedCases,
      timedCoveragePct,
      totalRequiredHours,
      totalProvidedHours,
      totalEffectiveAnesMin,
      totalVisitMin,
      totalActiveDays,
      avgProductivityPct,
      avgStaffPerMonth,
      minStaff: Number.isFinite(minStaff) ? minStaff : config.defaultStaffCount,
      maxStaff: maxStaff > 0 ? maxStaff : config.defaultStaffCount,
      avgCasesPerMonth,
      avgHoursPerStaffPerMonth,
      avgCasesPerStaffPerMonth,
      bandStatus: classifyProductivityBand(avgProductivityPct),
      peakRow,
    };
  }, [headlineRows, datedRows, config.defaultStaffCount]);

  // Descending order for table (latest month first)
  const tableRows = useMemo(() => {
    const desc = [...datedRows].sort((a, b) => b.monthKey.localeCompare(a.monthKey));
    if (undatedRow && (selectedYear === 'ALL' || activeMonth === 'UNDATED')) {
      return [...desc, undatedRow];
    }
    return desc;
  }, [datedRows, undatedRow, selectedYear, activeMonth]);

  const activePoint = useMemo(() => {
    const key = hoveredMonth ?? (activeMonth !== 'ALL' ? activeMonth : null);
    if (!key) return null;
    return datedRows.find((r) => r.monthKey === key) ?? null;
  }, [hoveredMonth, activeMonth, datedRows]);

  // SVG Chart dimensions (90-110% Nursing Division target band + 100% dashed reference line)
  const maxPctValue = Math.max(125, ...datedRows.map((r) => r.productivityPct));
  const yMax = Math.ceil(maxPctValue / 25) * 25;
  const yTicks = useMemo(() => {
    const step = yMax > 200 ? 50 : 25;
    const ticks: number[] = [];
    for (let v = 0; v <= yMax; v += step) {
      ticks.push(v);
    }
    return ticks;
  }, [yMax]);

  const chartHeight = 236;
  const padTop = 26;
  const padRight = 24;
  const padBottom = 42;
  const padLeft = 44;
  const plotH = chartHeight - padTop - padBottom;
  const baseY = padTop + plotH;
  const slotW = Math.max(48, Math.min(84, Math.floor(720 / Math.max(1, datedRows.length))));
  const chartWidth = Math.max(560, padLeft + padRight + datedRows.length * slotW);
  const yFor = (pct: number) => padTop + plotH * (1 - Math.max(0, pct) / yMax);

  const workdayLabel =
    config.workdayMode === 'calendar_weekdays'
      ? 'วันราชการ จ.–ศ.'
      : config.workdayMode === 'active_or_days'
        ? 'วันที่มีผ่าตัดจริง'
        : `กำหนดคงที่ ${config.fixedWorkdays} วัน/เดือน`;

  const staffRangeLabel =
    totals.minStaff === totals.maxStaff
      ? `${totals.minStaff} คน`
      : `${totals.minStaff}–${totals.maxStaff} คน (เฉลี่ย ${totals.avgStaffPerMonth} คน)`;

  const scopeSummaryLabel =
    activeMonth !== 'ALL'
      ? formatThaiMonthYearLabel(activeMonth).fullLabel
      : selectedYear !== 'ALL'
        ? `ปี พ.ศ. ${Number(selectedYear) + 543}`
        : `${totals.monthCount} เดือน`;

  const headlineBand = getBandMeta(totals.bandStatus);
  const customStaffCountEntries = Object.keys(config.monthlyStaffCounts).length;
  const customWorkdayEntries = Object.keys(config.monthlyWorkdays).length;

  return (
    <div className="bg-white border border-pborder rounded-xl p-5 space-y-4">
      {/* Header & Controls */}
      <div
        className={`flex flex-wrap items-start justify-between gap-3 ${
          effectiveCollapsed ? '' : 'pb-3 border-b border-slate-100'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="p-2 rounded-lg bg-pgreen-50 border border-pgreen-100 text-pgreen-700 shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#243040]">
              สรุป Productivity ต่อเดือน (สูตรกองการพยาบาล)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {effectiveCollapsed ? (
                <span className="font-mono tabular-nums text-slate-600">
                  <span className="font-sans">{scopeSummaryLabel}:</span>{' '}
                  Productivity รวม{' '}
                  <strong className={headlineBand.textClass}>
                    {totals.avgProductivityPct.toFixed(1)}%
                  </strong>{' '}
                  · ชม.ต้องการ {formatHoursDecimal(totals.totalRequiredHours)} / ชม.จริง{' '}
                  {formatHoursDecimal(totals.totalProvidedHours)} ชม. · {totals.totalCases} ราย ·
                  พยาบาล {staffRangeLabel}
                </span>
              ) : (
                <span className="font-mono tabular-nums">
                  <span className="font-sans">
                    {config.formulaMode === 'nursing_division_asa'
                      ? 'สูตรกองการพยาบาล: (ชม.การพยาบาลที่ผู้ป่วยต้องการตาม ASA ÷ ชม.ทำงานจริงของพยาบาลรายเดือน) × 100'
                      : 'เทียบเวลาจริง OR: (ชม.ให้ยาระงับฯ จริงในห้อง OR ÷ ชม.ทำงานจริงของพยาบาลรายเดือน) × 100'}{' '}
                    · เวรละ {config.hoursPerDay} ชม. · {workdayLabel} · พยาบาล {staffRangeLabel}
                  </span>
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 text-xs">
          {!effectiveCollapsed && (
            <>
              {availableYears.length > 1 && (
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-slate-500 font-medium whitespace-nowrap">ปี พ.ศ.:</span>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                    className="bg-white border border-pborder rounded-lg px-2.5 py-1 text-xs text-[#243040] focus:outline-none focus:border-pblue-400"
                  >
                    <option value="ALL">ทุกปี ({allMonthlyRows.length} เดือน)</option>
                    {availableYears.map((yr) => (
                      <option key={yr} value={yr}>
                        พ.ศ. {Number(yr) + 543}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <button
                type="button"
                onClick={() => setShowSettings((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showSettings
                    ? 'bg-pgreen-50 border-pgreen-300 text-pgreen-800'
                    : 'bg-slate-50 border-pborder text-slate-700 hover:bg-slate-100'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                ตั้งค่าสูตรและอัตรากำลัง
              </button>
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
          {/* Configurable Parameters Panel */}
          {showSettings && (
            <div className="no-print border border-pborder rounded-lg bg-slate-50/70 p-3.5 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[#243040]">
                  ตั้งค่าสูตรกองการพยาบาลและอัตรากำลัง (ปรับจำนวนพยาบาล/วันทำการรายเดือนในตารางด้านล่างได้ทันที)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {customStaffCountEntries > 0 && (
                    <button
                      type="button"
                      onClick={applyDefaultStaffToAllMonths}
                      className="px-2 py-1 rounded border border-pborder bg-white text-slate-600 hover:bg-slate-50 text-[11px] font-medium whitespace-nowrap shrink-0"
                    >
                      ใช้จำนวนตั้งต้นทุกเดือน
                    </button>
                  )}
                  {customWorkdayEntries > 0 && (
                    <button
                      type="button"
                      onClick={clearCustomWorkdays}
                      className="px-2 py-1 rounded border border-pborder bg-white text-slate-600 hover:bg-slate-50 text-[11px] font-medium whitespace-nowrap shrink-0"
                    >
                      ล้างวันทำการที่แก้เอง
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={resetConfig}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-pborder bg-white text-slate-600 hover:bg-slate-50 text-[11px] font-medium whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    คืนค่ามาตรฐานกองการพยาบาล
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-slate-600">
                    วิธีคำนวณชั่วโมงภาระงาน (ตัวตั้ง)
                  </span>
                  <select
                    value={config.formulaMode}
                    onChange={(e) =>
                      updateConfig({
                        formulaMode: e.target.value as ProductivityFormulaMode,
                      })
                    }
                    className="w-full bg-white border border-pborder rounded-lg px-2.5 py-1.5 text-[#243040] focus:outline-none focus:border-pblue-400"
                  >
                    <option value="nursing_division_asa">
                      สูตรกองการพยาบาล (เกณฑ์ ASA I–V)
                    </option>
                    <option value="actual_or_time">
                      เวลาให้ยาระงับฯ จริงจากใบ Post-op
                    </option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-slate-600">
                    จำนวนพยาบาลวิสัญญีตั้งต้น (คน/เดือน)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={config.defaultStaffCount}
                    onChange={(e) =>
                      updateConfig({
                        defaultStaffCount: clampInt(
                          e.target.value,
                          1,
                          200,
                          config.defaultStaffCount,
                        ),
                      })
                    }
                    className="w-full bg-white border border-pborder rounded-lg px-2.5 py-1.5 font-mono tabular-nums text-[#243040] focus:outline-none focus:border-pblue-400"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-slate-600">
                    ชั่วโมงปฏิบัติงานจริง / คน / เวร
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={24}
                      step={0.5}
                      value={config.hoursPerDay}
                      onChange={(e) =>
                        updateConfig({
                          hoursPerDay: clampFloat(e.target.value, 1, 24, config.hoursPerDay),
                        })
                      }
                      className="w-full bg-white border border-pborder rounded-lg px-2.5 py-1.5 font-mono tabular-nums text-[#243040] focus:outline-none focus:border-pblue-400"
                    />
                    {[7, 8].map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => updateConfig({ hoursPerDay: h })}
                        className={`px-2 py-1.5 rounded-lg border font-mono text-[11px] whitespace-nowrap shrink-0 ${
                          config.hoursPerDay === h
                            ? 'bg-pblue-50 border-pblue-300 text-pblue-800 font-semibold'
                            : 'bg-white border-pborder text-slate-600 hover:bg-slate-50'
                        }`}
                        title={h === 7 ? 'มาตรฐานกองการพยาบาล (8 ชม. หักพัก 1 ชม.)' : undefined}
                      >
                        {h}ชม.
                      </button>
                    ))}
                  </div>
                </label>

                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-slate-600">
                    ฐานวันทำการตั้งต้นของแต่ละเดือน
                  </span>
                  <select
                    value={config.workdayMode}
                    onChange={(e) =>
                      updateConfig({
                        workdayMode: e.target.value as ProductivityWorkdayMode,
                      })
                    }
                    className="w-full bg-white border border-pborder rounded-lg px-2.5 py-1.5 text-[#243040] focus:outline-none focus:border-pblue-400"
                  >
                    <option value="calendar_weekdays">วันทำการ จ.–ศ. ตามปฏิทินจริง</option>
                    <option value="active_or_days">เฉพาะวันที่มีผ่าตัดจริงในเดือน</option>
                    <option value="fixed">กำหนดจำนวนวันคงที่ ({config.fixedWorkdays} วัน)</option>
                  </select>
                </label>
              </div>

              {config.workdayMode === 'fixed' && (
                <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-slate-200/70">
                  <label className="inline-flex items-center gap-2">
                    <span className="text-[11px] font-medium text-slate-600">
                      จำนวนวันทำงานคงที่ / เดือน (วัน):
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={config.fixedWorkdays}
                      onChange={(e) =>
                        updateConfig({
                          fixedWorkdays: clampInt(e.target.value, 1, 31, config.fixedWorkdays),
                        })
                      }
                      className="w-20 bg-white border border-pborder rounded px-2 py-1 font-mono tabular-nums text-[#243040]"
                    />
                  </label>
                </div>
              )}

              {config.formulaMode === 'nursing_division_asa' ? (
                <div className="pt-2 border-t border-slate-200/70 space-y-2">
                  <div className="text-[11px] font-medium text-slate-600">
                    ค่าน้ำหนักชั่วโมงการพยาบาลมาตรฐานของวิสัญญีพยาบาลต่อผู้ป่วย 1 ราย (ชม./ราย ตามเกณฑ์ ASA Class)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {(
                      [
                        { key: 'asa1', label: 'ASA Class I' },
                        { key: 'asa2', label: 'ASA Class II' },
                        { key: 'asa3', label: 'ASA Class III' },
                        { key: 'asa4', label: 'ASA Class IV' },
                        { key: 'asa5Plus', label: 'ASA Class V–VI' },
                        { key: 'unspecified', label: 'ยังไม่ระบุ ASA' },
                      ] as const
                    ).map((item) => (
                      <label key={item.key} className="space-y-1">
                        <span className="block text-[11px] text-slate-600">{item.label}</span>
                        <input
                          type="number"
                          min={0}
                          max={24}
                          step={0.01}
                          value={config.asaWeights[item.key]}
                          onChange={(e) =>
                            updateConfig({
                              asaWeights: {
                                ...config.asaWeights,
                                [item.key]: clampFloat(
                                  e.target.value,
                                  0,
                                  24,
                                  config.asaWeights[item.key],
                                ),
                              },
                            })
                          }
                          className="w-full bg-white border border-pborder rounded px-2 py-1 font-mono tabular-nums text-xs text-[#243040]"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 border-t border-slate-200/70">
                  <label className="inline-flex items-center gap-2">
                    <span className="text-[11px] font-medium text-slate-600">ขอบเขตภาระงาน:</span>
                    <select
                      value={config.workloadMode}
                      onChange={(e) =>
                        updateConfig({
                          workloadMode: e.target.value as ProductivityWorkloadMode,
                        })
                      }
                      className="bg-white border border-pborder rounded-lg px-2 py-1 text-xs text-[#243040]"
                    >
                      <option value="anesthesia_plus_visits">
                        เวลาให้ยาระงับฯ OR + เยี่ยม Pre/Post-op
                      </option>
                      <option value="anesthesia_only">เฉพาะเวลาให้ยาระงับฯ ในห้อง OR</option>
                    </select>
                  </label>

                  {config.workloadMode === 'anesthesia_plus_visits' && (
                    <>
                      <label className="inline-flex items-center gap-1.5">
                        <span className="text-[11px] text-slate-600">Pre-op (นาที/ราย):</span>
                        <input
                          type="number"
                          min={0}
                          max={120}
                          value={config.preOpMinutesPerCase}
                          onChange={(e) =>
                            updateConfig({
                              preOpMinutesPerCase: clampInt(
                                e.target.value,
                                0,
                                120,
                                config.preOpMinutesPerCase,
                              ),
                            })
                          }
                          className="w-16 bg-white border border-pborder rounded px-2 py-1 font-mono tabular-nums text-xs text-[#243040]"
                        />
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <span className="text-[11px] text-slate-600">Post-op (นาที/ราย):</span>
                        <input
                          type="number"
                          min={0}
                          max={120}
                          value={config.postOpMinutesPerCase}
                          onChange={(e) =>
                            updateConfig({
                              postOpMinutesPerCase: clampInt(
                                e.target.value,
                                0,
                                120,
                                config.postOpMinutesPerCase,
                              ),
                            })
                          }
                          className="w-16 bg-white border border-pborder rounded px-2 py-1 font-mono tabular-nums text-xs text-[#243040]"
                        />
                      </label>
                    </>
                  )}

                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.estimateMissingDuration}
                      onChange={(e) =>
                        updateConfig({ estimateMissingDuration: e.target.checked })
                      }
                      className="rounded border-slate-300 text-pblue-600 focus:ring-pblue-500"
                    />
                    <span className="text-[11px] text-slate-700">
                      ประมาณการเคสที่ยังไม่บันทึกเวลาใน Post-op ด้วยค่าเฉลี่ยของเดือน
                    </span>
                  </label>
                </div>
              )}
            </div>
          )}

          {allMonthlyRows.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-pborder rounded-lg">
              ยังไม่มีข้อมูลผู้ป่วยสำหรับคำนวณ Productivity รายเดือนตามตัวกรองที่เลือก
            </div>
          ) : (
            <>
              {/* 4 Headline Metric Strips */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg border border-pgreen-200 bg-pgreen-50/55 px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-600">
                    Productivity รวม ({scopeSummaryLabel})
                  </div>
                  <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                    <span className={`text-xl font-bold ${headlineBand.textClass}`}>
                      {totals.avgProductivityPct.toFixed(1)}%
                    </span>
                    <span className={`text-[11px] font-sans font-semibold ${headlineBand.textClass}`}>
                      {headlineBand.label}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    เกณฑ์กองการพยาบาลที่เหมาะสม 90% – 110%
                  </div>
                </div>

                <div className="rounded-lg border border-pborder bg-slate-50/55 px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-600">
                    {config.formulaMode === 'nursing_division_asa'
                      ? 'ชม.การพยาบาลที่ต้องการ / ชม.จริง'
                      : 'ชม.ภาระงาน OR / ชม.ทำงานจริง'}
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums">
                    <span className="text-xl font-bold text-[#243040]">
                      {formatHoursDecimal(totals.totalRequiredHours)}
                    </span>
                    <span className="text-xs text-slate-500">
                      / {formatHoursDecimal(totals.totalProvidedHours)} ชม.
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    {config.formulaMode === 'nursing_division_asa'
                      ? `เฉลี่ย ${(totals.totalRequiredHours / Math.max(1, totals.totalCases)).toFixed(2)} ชม./ราย`
                      : `OR ${formatHoursDecimal(totals.totalEffectiveAnesMin / 60)} ชม.${
                          config.workloadMode === 'anesthesia_plus_visits'
                            ? ` · เยี่ยม ${formatHoursDecimal(totals.totalVisitMin / 60)} ชม.`
                            : ''
                        }`}
                  </div>
                </div>

                <div className="rounded-lg border border-pborder bg-slate-50/55 px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-600">
                    อัตรากำลังพยาบาลรายเดือน
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums">
                    <span className="text-xl font-bold text-pblue-800">{staffRangeLabel}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    เฉลี่ย {totals.avgHoursPerStaffPerMonth.toFixed(1)} ชม./คน/เดือน ·{' '}
                    {totals.avgCasesPerStaffPerMonth.toFixed(1)} ราย/คน/เดือน
                  </div>
                </div>

                <div className="rounded-lg border border-pborder bg-slate-50/55 px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-600">
                    ยอดผู้ป่วยและเดือนสูงสุด
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums">
                    <span className="text-xl font-bold text-[#243040]">{totals.totalCases}</span>
                    <span className="text-xs text-slate-500">
                      ราย (Elective {totals.totalElective} · E {totals.totalEmergency})
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    {totals.peakRow
                      ? `สูงสุด: ${totals.peakRow.shortLabel} (${totals.peakRow.productivityPct.toFixed(1)}%)`
                      : 'คลิกแท่งกราฟเพื่อกรองเดือน'}
                  </div>
                </div>
              </div>

              {/* Monthly Productivity Chart */}
              {datedRows.length > 0 && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      {activePoint ? (
                        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-slate-700">
                          <strong className="font-sans text-[#243040]">
                            {activePoint.fullLabel}:
                          </strong>
                          <span className={`font-semibold ${getBandMeta(activePoint.bandStatus).textClass}`}>
                            Productivity {activePoint.productivityPct.toFixed(1)}%
                          </span>
                          <span className="text-slate-300">·</span>
                          <span>
                            {formatHoursDecimal(activePoint.requiredHours)} /{' '}
                            {formatHoursDecimal(activePoint.providedStaffHours)} ชม.
                          </span>
                          <span className="text-slate-300">·</span>
                          <span>
                            พยาบาล {activePoint.staffCount} คน × {activePoint.workingDaysInMonth} วัน
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-500">
                          นำเมาส์วางหรือคลิกเดือนในกราฟเพื่อกรองข้อมูลทั้งแดชบอร์ด (แถบเขียวอ่อน = เกณฑ์มาตรฐาน 90–110%)
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 shrink-0">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-[#72b1e4] inline-block" />
                        <span>&lt;90% (เกินอัตรากำลัง)</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-[#75c69f] inline-block" />
                        <span>90–110% (เหมาะสม)</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-[#c98392] inline-block" />
                        <span>&gt;110% (ขาดอัตรากำลัง)</span>
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-pborder/70 rounded-lg bg-slate-50/35 p-2">
                    <svg
                      viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                      className="w-full h-auto min-w-[540px] max-h-[240px] select-none"
                      role="img"
                      aria-label="กราฟ Productivity ต่อเดือนตามสูตรกองการพยาบาล"
                    >
                      {/* Optimal target band 90% - 110% (Division of Nursing) */}
                      <rect
                        x={padLeft}
                        y={yFor(110)}
                        width={chartWidth - padLeft - padRight}
                        height={Math.max(2, yFor(90) - yFor(110))}
                        fill="#75c69f"
                        opacity={0.16}
                      />

                      {/* Y-axis grid & labels */}
                      {yTicks.map((tick, idx) => {
                        const y = yFor(tick);
                        const isZero = idx === 0;
                        const isTarget100 = tick === 100;
                        return (
                          <g key={`py-${tick}`}>
                            <line
                              x1={padLeft}
                              y1={y}
                              x2={chartWidth - padRight}
                              y2={y}
                              stroke={
                                isTarget100 ? '#2f855a' : isZero ? '#cbd5e1' : '#e2e8f0'
                              }
                              strokeWidth={isTarget100 ? 1.2 : isZero ? 1.2 : 1}
                              strokeDasharray={
                                isTarget100 ? '4 3' : isZero ? undefined : '3 3'
                              }
                            />
                            <text
                              x={padLeft - 6}
                              y={y + 3.5}
                              textAnchor="end"
                              fontSize={9.5}
                              fontWeight={isTarget100 ? 700 : 400}
                              fill={isTarget100 ? '#23684c' : '#64748b'}
                              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                            >
                              {tick}%
                            </text>
                          </g>
                        );
                      })}

                      {/* Bars per month */}
                      {datedRows.map((row, idx) => {
                        const cx = padLeft + slotW * (idx + 0.5);
                        const barW = Math.max(16, Math.min(36, slotW * 0.56));
                        const topY = yFor(row.productivityPct);
                        const barH = Math.max(row.productivityPct > 0 ? 3 : 0, baseY - topY);
                        const band = getBandMeta(row.bandStatus);
                        const isSelected = activeMonth === row.monthKey;
                        const isHovered = hoveredMonth === row.monthKey;
                        const isDimmed = activeMonth !== 'ALL' && !isSelected;

                        return (
                          <g
                            key={`pbar-${row.monthKey}`}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredMonth(row.monthKey)}
                            onMouseLeave={() => setHoveredMonth(null)}
                            onClick={() =>
                              onSelectMonth(activeMonth === row.monthKey ? 'ALL' : row.monthKey)
                            }
                          >
                            <title>
                              {`${row.fullLabel}: Productivity ${row.productivityPct.toFixed(1)}% (${formatHoursDecimal(row.requiredHours)} / ${formatHoursDecimal(row.providedStaffHours)} ชม. · พยาบาล ${row.staffCount} คน × ${row.workingDaysInMonth} วัน)`}
                            </title>

                            <rect
                              x={padLeft + slotW * idx + 2}
                              y={padTop - 4}
                              width={Math.max(8, slotW - 4)}
                              height={plotH + 10}
                              rx={4}
                              fill={
                                isSelected ? '#e6f4ed' : isHovered ? '#f1f5f9' : 'transparent'
                              }
                            />

                            {barH > 0 && (
                              <rect
                                x={cx - barW / 2}
                                y={topY}
                                width={barW}
                                height={barH}
                                rx={3.5}
                                fill={band.barColor}
                                stroke={isSelected ? '#243040' : 'none'}
                                strokeWidth={isSelected ? 1.2 : 0}
                                opacity={isDimmed ? 0.35 : isHovered || isSelected ? 1 : 0.9}
                              />
                            )}

                            <text
                              x={cx}
                              y={Math.max(13, topY - 5)}
                              textAnchor="middle"
                              fontSize={9.5}
                              fontWeight={600}
                              fill={isDimmed ? '#94a3b8' : '#243040'}
                              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                            >
                              {row.productivityPct.toFixed(1)}%
                            </text>

                            <text
                              x={cx}
                              y={baseY + 14}
                              textAnchor="middle"
                              fontSize={9.5}
                              fontWeight={isSelected ? 700 : 500}
                              fill={isSelected ? '#23684c' : '#475569'}
                            >
                              {row.shortLabel}
                            </text>
                            <text
                              x={cx}
                              y={baseY + 26}
                              textAnchor="middle"
                              fontSize={8.5}
                              fill="#94a3b8"
                              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                            >
                              {row.staffCount} คน · {row.totalCases} ราย
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>
              )}

              {/* Monthly Breakdown Table with Inline Per-Month Nurse Count & Workday Editing */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    สามารถปรับ <strong className="text-[#243040]">จำนวนพยาบาล (คน)</strong> และ{' '}
                    <strong className="text-[#243040]">วันทำการ (วัน)</strong> แยกเฉพาะแต่ละเดือนได้โดยตรงในตารางด้านล่าง
                  </span>
                  <span>
                    คลิกชื่อเดือนเพื่อกรองข้อมูลทั้งแดชบอร์ด
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="text-slate-500 border-b border-pborder">
                        <th className="py-2 pr-3 font-semibold whitespace-nowrap">เดือน / ปี</th>
                        <th className="py-2 px-2 font-semibold text-right whitespace-nowrap">
                          เคส (E)
                        </th>
                        {config.formulaMode === 'nursing_division_asa' ? (
                          <th
                            className="py-2 px-2 font-semibold text-right whitespace-nowrap"
                            title="จำนวนเคสแยกตาม ASA Class I / II / III / IV–VI (และยังไม่ระบุ ASA)"
                          >
                            ASA I / II / III / IV+
                          </th>
                        ) : (
                          <th className="py-2 px-2 font-semibold text-right whitespace-nowrap">
                            ลงเวลา Post-op
                          </th>
                        )}
                        <th className="py-2 px-2 font-semibold text-right whitespace-nowrap">
                          {config.formulaMode === 'nursing_division_asa'
                            ? 'ชม.พยาบาลที่ต้องการ'
                            : 'ชม.ภาระงาน OR'}
                        </th>
                        <th className="py-2 px-2 font-semibold text-right whitespace-nowrap">
                          พยาบาล (คน)
                        </th>
                        <th className="py-2 px-2 font-semibold text-right whitespace-nowrap">
                          วันทำการ (วัน)
                        </th>
                        <th className="py-2 px-2 font-semibold text-right whitespace-nowrap">
                          ชม.ทำงานจริง ({config.hoursPerDay}ชม./วัน)
                        </th>
                        <th className="py-2 px-2 font-semibold text-right whitespace-nowrap">
                          ชม./คน
                        </th>
                        <th className="py-2 pl-2 font-semibold text-right whitespace-nowrap">
                          Productivity
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
                      {tableRows.map((row) => {
                        const isSelected = activeMonth === row.monthKey;
                        const band = getBandMeta(row.bandStatus);
                        const ivPlusCount = row.asa4Count + row.asa5PlusCount;
                        return (
                          <tr
                            key={`prow-${row.monthKey}`}
                            onClick={() =>
                              onSelectMonth(isSelected ? 'ALL' : row.monthKey)
                            }
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-pgreen-50/75 font-semibold' : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="py-2 pr-3 font-sans text-[#243040] whitespace-nowrap">
                              <span>{row.fullLabel}</span>
                              {row.activeDays > 0 && (
                                <span className="ml-1.5 text-[11px] font-mono text-slate-400">
                                  (ผ่าตัด {row.activeDays} วัน)
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-right whitespace-nowrap text-[#243040]">
                              {row.totalCases}{' '}
                              <span className="text-prose-700 font-normal">
                                ({row.emergencyCases})
                              </span>
                            </td>
                            {config.formulaMode === 'nursing_division_asa' ? (
                              <td
                                className="py-2 px-2 text-right whitespace-nowrap text-slate-600"
                                title={
                                  row.asaUnspecifiedCount > 0
                                    ? `ASA I: ${row.asa1Count}, II: ${row.asa2Count}, III: ${row.asa3Count}, IV–VI: ${ivPlusCount}, ไม่ระบุ: ${row.asaUnspecifiedCount}`
                                    : `ASA I: ${row.asa1Count}, II: ${row.asa2Count}, III: ${row.asa3Count}, IV–VI: ${ivPlusCount}`
                                }
                              >
                                {row.asa1Count} / {row.asa2Count} / {row.asa3Count} / {ivPlusCount}
                                {row.asaUnspecifiedCount > 0 && (
                                  <span className="text-slate-400"> (+{row.asaUnspecifiedCount})</span>
                                )}
                              </td>
                            ) : (
                              <td className="py-2 px-2 text-right whitespace-nowrap text-slate-600">
                                {row.timedCases}/{row.totalCases} (
                                {formatAnesthesiaDuration(row.effectiveAnesthesiaMinutes)})
                              </td>
                            )}
                            <td className="py-2 px-2 text-right whitespace-nowrap font-semibold text-[#243040]">
                              {formatHoursDecimal(row.requiredHours)}
                            </td>
                            <td
                              className="py-1.5 px-2 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="number"
                                min={1}
                                max={200}
                                aria-label={`จำนวนพยาบาลเดือน ${row.fullLabel}`}
                                value={
                                  row.monthKey in staffDrafts
                                    ? staffDrafts[row.monthKey]
                                    : String(row.staffCount)
                                }
                                onChange={(e) =>
                                  handleStaffInputChange(row.monthKey, e.target.value)
                                }
                                onBlur={() => handleStaffInputBlur(row.monthKey)}
                                className={`w-14 text-right rounded border px-1.5 py-0.5 text-xs font-mono tabular-nums focus:outline-none focus:border-pblue-400 ${
                                  row.hasCustomStaffCount
                                    ? 'bg-pblue-50/70 border-pblue-300 text-pblue-900 font-semibold'
                                    : 'bg-white border-pborder text-[#243040]'
                                }`}
                              />
                            </td>
                            <td
                              className="py-1.5 px-2 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="number"
                                min={1}
                                max={31}
                                aria-label={`วันทำการเดือน ${row.fullLabel}`}
                                value={
                                  row.monthKey in workdayDrafts
                                    ? workdayDrafts[row.monthKey]
                                    : String(row.workingDaysInMonth)
                                }
                                onChange={(e) =>
                                  handleWorkdayInputChange(row.monthKey, e.target.value)
                                }
                                onBlur={() => handleWorkdayInputBlur(row.monthKey)}
                                className={`w-14 text-right rounded border px-1.5 py-0.5 text-xs font-mono tabular-nums focus:outline-none focus:border-pblue-400 ${
                                  row.hasCustomWorkdays
                                    ? 'bg-pblue-50/70 border-pblue-300 text-pblue-900 font-semibold'
                                    : 'bg-white border-pborder text-slate-700'
                                }`}
                              />
                            </td>
                            <td className="py-2 px-2 text-right whitespace-nowrap text-slate-500">
                              {formatHoursDecimal(row.providedStaffHours)}
                            </td>
                            <td className="py-2 px-2 text-right whitespace-nowrap text-pblue-800">
                              {row.hoursPerStaff.toFixed(1)}
                            </td>
                            <td className="py-2 pl-2 text-right whitespace-nowrap">
                              <span className={`font-bold ${band.textClass}`}>
                                {row.productivityPct.toFixed(1)}%
                              </span>
                              <span className="ml-1.5 text-[10px] font-sans text-slate-500">
                                {band.shortLabel}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    {tableRows.length > 1 && (
                      <tfoot>
                        <tr className="border-t-2 border-pborder bg-slate-50/80 font-mono tabular-nums font-semibold text-[#243040]">
                          <td className="py-2 pr-3 font-sans whitespace-nowrap">
                            รวม / เฉลี่ย ({headlineRows.length} เดือน)
                          </td>
                          <td className="py-2 px-2 text-right whitespace-nowrap">
                            {totals.totalCases}{' '}
                            <span className="text-prose-700 font-normal">
                              ({totals.totalEmergency})
                            </span>
                          </td>
                          <td className="py-2 px-2 text-right whitespace-nowrap text-slate-500 font-normal">
                            {config.formulaMode === 'nursing_division_asa'
                              ? `เฉลี่ย ${(totals.totalRequiredHours / Math.max(1, totals.totalCases)).toFixed(2)} ชม./ราย`
                              : `${totals.totalTimedCases}/${totals.totalCases} ราย`}
                          </td>
                          <td className="py-2 px-2 text-right whitespace-nowrap">
                            {formatHoursDecimal(totals.totalRequiredHours)}
                          </td>
                          <td className="py-2 px-2 text-right whitespace-nowrap text-pblue-800">
                            {totals.avgStaffPerMonth}
                          </td>
                          <td className="py-2 px-2 text-right whitespace-nowrap text-slate-500">
                            —
                          </td>
                          <td className="py-2 px-2 text-right whitespace-nowrap text-slate-500">
                            {formatHoursDecimal(totals.totalProvidedHours)}
                          </td>
                          <td className="py-2 px-2 text-right whitespace-nowrap text-pblue-800">
                            {totals.avgHoursPerStaffPerMonth.toFixed(1)}
                          </td>
                          <td className="py-2 pl-2 text-right whitespace-nowrap">
                            <span className={headlineBand.textClass}>
                              {totals.avgProductivityPct.toFixed(1)}%
                            </span>
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>

              <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                <span>
                  {config.formulaMode === 'nursing_division_asa'
                    ? `สูตรกองการพยาบาล: (Σ [เคสแต่ละ ASA × ชม.มาตรฐาน: I=${config.asaWeights.asa1}, II=${config.asaWeights.asa2}, III=${config.asaWeights.asa3}, IV=${config.asaWeights.asa4}, V–VI=${config.asaWeights.asa5Plus}] ÷ [พยาบาลรายเดือน × วันทำการ × ${config.hoursPerDay} ชม.]) × 100`
                    : `สูตรเวลาจริง OR: (ชั่วโมงให้ยาระงับฯ จริง ÷ [พยาบาลรายเดือน × วันทำการ × ${config.hoursPerDay} ชม.]) × 100`}
                </span>
                <span>
                  เกณฑ์เหมาะสม 90–110% (&lt;90% เกินอัตรากำลัง · &gt;110% ขาดอัตรากำลัง)
                </span>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
