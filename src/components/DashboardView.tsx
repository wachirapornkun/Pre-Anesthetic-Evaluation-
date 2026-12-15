import React, { useMemo, useRef, useState } from 'react';
import {
  Ban,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  FilePlus2,
  Printer,
  RotateCcw,
} from 'lucide-react';
import {
  ANESTHESIA_DURATION_BRACKETS,
  AnesthesiaDurationBracketKey,
  AnesthesiaDurationDetailGroupKey,
  AnesthesiaTechniqueDetailGroupKey,
  AsaClass,
  classifyAnesthesiaDurationBracket,
  classifyAnesthesiaDurationDetailGroup,
  classifyAnesthesiaTechniqueDetailGroup,
  formatAnesthesiaDuration,
  formatCancellationReasons,
  formatPostponementReasons,
  formatPreOpNotVisitedReasons,
  formatThaiDateBE,
  formatThaiMonthYearLabel,
  generateAutoProblemEntries,
  getEffectiveEvaluationStatus,
  getEffectiveScheduleType,
  getRecordAnesthesiaDurationMinutes,
  getRecordMonthKey,
  getTodayIsoDate,
  inferPatientGender,
  isPostOpEligible,
  isPostOpVisited,
  isPreOpDraftNotVisited,
  isPreOpVisited,
  isSurgeryCancelled,
  isSurgeryPostponed,
  parseAgeInYears,
  POST_OP_ALL_COMPLICATIONS,
  POST_OP_OUTCOME_OPTIONS,
  POST_OP_SEVERITY_LEVELS,
  PostOpComplicationKey,
  PRE_OP_NOT_VISITED_REASON_OPTIONS,
  PreAnestheticEvaluation,
  PreOpNotVisitedReasonKey,
  SURGERY_CANCELLATION_REASON_OPTIONS,
  SURGERY_POSTPONEMENT_REASON_OPTIONS,
  SurgeryCancellationReasonKey,
  SurgeryPostponementReasonKey,
} from '../types/evaluation';
import { exportEvaluationsCsv } from '../utils/exportReports';
import {
  attemptNativePrintSync,
  buildStandalonePrintableHtml,
  downloadPrintableHtmlFile,
  tryPrintViaHiddenIframe,
} from '../utils/hospitalPrintEngine';
import { DEFAULT_PRINTER_SETTINGS, loadPrinterSettings } from './PrinterModal';
import {
  AgeBracketChart,
  AgeBracketItem,
  AnesthesiaDurationBreakdownChart,
  AnesthesiaDurationGroupStat,
  AsaElectiveEmergencyChart,
  AsaSplitRow,
  ComplicationHorizontalBarChart,
  ComplicationPhaseComparisonChart,
  DonutChart,
  DonutSegment,
  MonthlyDashboardSummaryChart,
  MonthlyDashboardSummaryRow,
  OperationBreakdownChart,
  OrganSystemChart,
  OutcomeHorizontalBarChart,
  SeverityLevelColumnChart,
  SurgeryCancellationChart,
  SurgeryPostponementChart,
} from './DashboardCharts';
import { VisitCoverageSection } from './VisitCoverageSection';
import { DailyScheduleStatsSection } from './DailyScheduleStatsSection';
import { MonthlyProductivitySection } from './MonthlyProductivitySection';
import { AnesthesiaKpiSection } from './AnesthesiaKpiSection';
import {
  buildMonthlyAllTopicsDataset,
  InlineMonthlySectionTopic,
  InlineMonthlyTopicDrawer,
  MonthlyAllTopicsPanel,
  MonthlyToggleButton,
} from './MonthlyAllTopicsSection';
import {
  buildOrganSystemSummary,
  ORGAN_SYSTEMS,
  OrganSystemKey,
} from '../utils/organSystemClassifier';
import {
  extractOperationComponents,
  pickPreferredOperationLabel,
} from '../utils/operationParser';

interface DashboardViewProps {
  records: PreAnestheticEvaluation[];
  wardOptions: string[];
  onCreateNew: () => void;
  onSelectRecord: (record: PreAnestheticEvaluation) => void;
  onSelectRecordPostOp?: (record: PreAnestheticEvaluation) => void;
  isLoading: boolean;
}

const LEGACY_POST_OP_COMP_KEY = '__LEGACY_POST_ANESTHESIA__';
const UNSPECIFIED_REASON_KEY = '__UNSPECIFIED_REASON__';
type ComplicationItemKey = PostOpComplicationKey | typeof LEGACY_POST_OP_COMP_KEY;
type ActiveComplicationFilter = { phase: 'peri' | 'post'; key: ComplicationItemKey } | null;
type ActivePostponementFilter = 'ALL_POSTPONED' | SurgeryPostponementReasonKey | typeof UNSPECIFIED_REASON_KEY | null;
type ActiveNotVisitedFilter = 'ALL_NOT_VISITED' | 'ALL_DRAFTS' | PreOpNotVisitedReasonKey | typeof UNSPECIFIED_REASON_KEY | null;

function getShortComplicationLabel(key: PostOpComplicationKey, fallbackLabel: string): string {
  if (key === 'hypotension') return 'Hypotension';
  if (key === 'difficult_intubation') return 'Difficult intubation';
  if (key === 'pain_score_gt4') return 'Pain score >4';
  if (key === 'other_complication') return 'อื่นๆ';
  return fallbackLabel;
}

const UNSPECIFIED_KEY = '__UNSPECIFIED__';

const ASA_RISK_POINTS: Record<Exclude<AsaClass, ''>, number> = {
  I: 10,
  II: 24,
  III: 52,
  IV: 78,
  V: 94,
  VI: 100,
};

function getSurgicalProcedureRiskPoints(operation: string): number {
  const op = operation.trim();
  if (!op) return 0;
  // High-risk major surgical procedures (ESC/ACC perioperative risk)
  if (
    /\b(?:craniotomy|craniectomy|burr\s+hole|neurosurg|thoracotomy|lobectomy|cardiac|cabg|valve|aortic|aaa|vascular|bypass|whipple|hepatectomy|pancreatectomy|esophagectomy|explore?\s+lap|exploratory\s+laparotomy|laparotomy|bowel\s+resection|colectomy|gastrectomy|splenectomy|nephrectomy|spine|laminectomy|pedicle|hip\s+arthroplasty|thr|hemiarthroplasty|amputation|tracheostomy)\b|เปิดช่องท้อง|ผ่าตัดสมอง|ผ่าตัดทรวงอก|ผ่าตัดหัวใจ|ผ่าตัดหลอดเลือด/i.test(
      op,
    )
  ) {
    return 24;
  }
  // Intermediate-risk procedures
  if (
    /\b(?:lap\.?\s*chole|cholecystectomy|appendectomy|hysterectomy|myomectomy|c\/s|cesarean|caesarean|orif|tkr|arthroplasty|turp|prostatectomy|thyroidectomy|tonsillectomy|hernioplasty|herniorrhaphy|mastectomy|ureteroscopy|pcnl|debridement|laporoscop|laparoscop)\b|ผ่าตัดคลอด|ไส้ติ่ง|มดลูก|ดามเหล็ก|กระดูก/i.test(
      op,
    )
  ) {
    return 14;
  }
  // Low-risk minor/superficial procedures
  return 6;
}

interface CaseRiskProfile {
  score: number;
  isHighRisk: boolean;
  topProblems: string[];
}

function computeCaseRiskProfile(record: PreAnestheticEvaluation): CaseRiskProfile {
  const autoProblems = generateAutoProblemEntries(record);
  let score = 0;

  if (record.asaClass) {
    score += ASA_RISK_POINTS[record.asaClass];
  }
  if (record.asaEmergency || record.scheduleType === 'emergency') {
    score += 22;
  }
  if (record.expectedDifficultAirway) {
    score += 20;
  }
  const mallampati = record.formData?.physicalExam?.mallampatiClass;
  if (mallampati === 'IV') score += 12;
  else if (mallampati === 'III') score += 6;

  const opComponents = extractOperationComponents(record.operation);
  const opRisk =
    opComponents.length > 0
      ? Math.max(
          getSurgicalProcedureRiskPoints(record.operation),
          ...opComponents.map((part) => getSurgicalProcedureRiskPoints(part.label)),
        )
      : getSurgicalProcedureRiskPoints(record.operation);
  score += opRisk;

  if (autoProblems.length > 0) {
    const topProblemScore = autoProblems[0].severityScore;
    if (topProblemScore >= 90) score += 26;
    else if (topProblemScore >= 75) score += 16;
    else if (topProblemScore >= 55) score += 9;
    else score += 4;
    score += Math.min(14, (autoProblems.length - 1) * 3);
  }

  if (record.hasComplication) {
    score += 10;
  }

  const normalizedScore = Math.min(100, score);
  const isHighRisk =
    ['III', 'IV', 'V', 'VI'].includes(record.asaClass) ||
    record.asaEmergency ||
    record.scheduleType === 'emergency' ||
    record.expectedDifficultAirway ||
    (autoProblems.length > 0 && autoProblems[0].severityScore >= 80) ||
    normalizedScore >= 55;

  const editedProblems = (record.formData?.problemList ?? [])
    .map((p) => p.trim())
    .filter(Boolean);
  const displayProblems =
    editedProblems.length > 0
      ? editedProblems.slice(0, 2)
      : autoProblems.slice(0, 2).map((p) => p.text);

  return {
    score: normalizedScore,
    isHighRisk,
    topProblems: displayProblems,
  };
}

export function DashboardView({
  records,
  wardOptions,
  onCreateNew,
  onSelectRecord,
  onSelectRecordPostOp,
  isLoading,
}: DashboardViewProps) {
  const currentCalendarMonthKey = getTodayIsoDate().slice(0, 7);
  const [monthFilter, setMonthFilter] = useState<string>(() => currentCalendarMonthKey);
  const [scheduleFilter, setScheduleFilter] = useState<'ALL' | 'elective' | 'emergency'>('ALL');
  const [wardFilter, setWardFilter] = useState<string>('ALL');
  const [operationFilter, setOperationFilter] = useState<string>('ALL');
  const [asaFilter, setAsaFilter] = useState<string>('ALL');
  const [complicationFilter, setComplicationFilter] = useState<ActiveComplicationFilter>(null);
  const [postponementFilter, setPostponementFilter] = useState<ActivePostponementFilter>(null);
  const [notVisitedFilter, setNotVisitedFilter] = useState<ActiveNotVisitedFilter>(null);
  const [organSystemFilter, setOrganSystemFilter] = useState<OrganSystemKey | null>(null);
  const [showAllSystemCards, setShowAllSystemCards] = useState<boolean>(false);
  const [expandedSystems, setExpandedSystems] = useState<Partial<Record<OrganSystemKey, boolean>>>(
    {},
  );
  const [showAllPostponedList, setShowAllPostponedList] = useState<boolean>(false);
  const [showAllNotVisitedList, setShowAllNotVisitedList] = useState<boolean>(false);
  const [showAllCancelledList, setShowAllCancelledList] = useState<boolean>(false);
  const [cancelledReasonFilter, setCancelledReasonFilter] = useState<string | null>(null);
  const [showAllPeriComplications, setShowAllPeriComplications] = useState<boolean>(false);
  const [showAllPostComplications, setShowAllPostComplications] = useState<boolean>(false);
  const [operationSortBy, setOperationSortBy] = useState<'count' | 'risk'>('count');
  const [showAllOperations, setShowAllOperations] = useState<boolean>(false);
  const [operationSearch, setOperationSearch] = useState<string>('');
  const [openMonthlyCards, setOpenMonthlyCards] = useState<
    Partial<Record<InlineMonthlySectionTopic, boolean>>
  >({});
  const [collapsedSections, setCollapsedSections] = useState<
    Partial<
      Record<'monthly' | 'daily' | 'schedule_split' | 'visit_coverage' | 'productivity' | 'kpi', boolean>
    >
  >(() => {
    try {
      const raw = localStorage.getItem('bph_dashboard_collapsed_v1');
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
  const toggleCollapsedSection = (
    key: 'monthly' | 'daily' | 'schedule_split' | 'visit_coverage' | 'productivity' | 'kpi',
  ) => {
    setCollapsedSections((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem('bph_dashboard_collapsed_v1', JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };
  const dashboardRef = useRef<HTMLDivElement | null>(null);

  const ALL_MONTHLY_CARD_TOPICS: InlineMonthlySectionTopic[] = [
    'schedule_split',
    'postponement',
    'not_visited',
    'cancellation',
    'asa',
    'anesthesia_tech',
    'anesthesia_duration',
    'age',
    'gender',
    'organ_systems',
    'complications',
    'ward',
    'operation',
  ];
  const areAllMonthlyCardsOpen = ALL_MONTHLY_CARD_TOPICS.every((t) =>
    Boolean(openMonthlyCards[t]),
  );
  const toggleMonthlyCard = (topic: InlineMonthlySectionTopic) => {
    setOpenMonthlyCards((prev) => ({ ...prev, [topic]: !prev[topic] }));
  };
  const toggleAllMonthlyCards = () => {
    const nextVal = !areAllMonthlyCardsOpen;
    const nextState: Partial<Record<InlineMonthlySectionTopic, boolean>> = {};
    ALL_MONTHLY_CARD_TOPICS.forEach((t) => {
      nextState[t] = nextVal;
    });
    setOpenMonthlyCards(nextState);
  };

  const handlePrintDashboard = () => {
    const { opened, onCleanupReady } = attemptNativePrintSync();
    if (opened) {
      onCleanupReady(() => {});
      return;
    }
    const bodyHtml = dashboardRef.current?.innerHTML || '';
    const settings = { ...DEFAULT_PRINTER_SETTINGS, ...loadPrinterSettings(), colorMode: 'color' as const };
    const title = `Bangplee_Anesthesia_Dashboard_${new Date().toISOString().slice(0, 10)}`;
    const html = buildStandalonePrintableHtml({
      title,
      bodyHtml,
      settings,
      autoPrintOnOpen: true,
    });
    void tryPrintViaHiddenIframe(html).then((iframeOpened) => {
      if (!iframeOpened) {
        downloadPrintableHtmlFile(html, `${title}.html`);
      }
    });
  };

  // Cancelled cases are strictly separated so they are never counted in procedures or clinical metrics
  const activeRecords = useMemo(
    () => records.filter((r) => !isSurgeryCancelled(r)),
    [records],
  );
  const cancelledRecordsAll = useMemo(
    () => records.filter((r) => isSurgeryCancelled(r)),
    [records],
  );

  const riskById = useMemo(() => {
    const map = new Map<string, CaseRiskProfile>();
    activeRecords.forEach((r) => {
      map.set(r.id, computeCaseRiskProfile(r));
    });
    return map;
  }, [activeRecords]);

  const wards = useMemo(() => {
    const set = new Set<string>([...wardOptions, 'อื่นๆ']);
    records.forEach((r) => {
      if (r.ward.trim()) set.add(r.ward.trim());
    });
    return Array.from(set);
  }, [records, wardOptions]);

  const hasUnspecifiedWard = useMemo(
    () => records.some((r) => !r.ward.trim()),
    [records],
  );

  const operations = useMemo(() => {
    const statsMap = new Map<
      string,
      { key: string; labelCounts: Map<string, number>; count: number; maxRisk: number }
    >();
    activeRecords.forEach((r) => {
      const components = extractOperationComponents(r.operation);
      if (components.length === 0) return;
      const riskScore = riskById.get(r.id)?.score ?? 0;
      components.forEach((comp) => {
        const prev = statsMap.get(comp.key) || {
          key: comp.key,
          labelCounts: new Map<string, number>(),
          count: 0,
          maxRisk: 0,
        };
        prev.labelCounts.set(comp.label, (prev.labelCounts.get(comp.label) || 0) + 1);
        statsMap.set(comp.key, {
          key: comp.key,
          labelCounts: prev.labelCounts,
          count: prev.count + 1,
          maxRisk: Math.max(prev.maxRisk, riskScore),
        });
      });
    });
    return Array.from(statsMap.values())
      .map((entry) => ({
        key: entry.key,
        label: pickPreferredOperationLabel(entry.labelCounts, entry.key),
        count: entry.count,
        maxRisk: entry.maxRisk,
      }))
      .sort(
        (a, b) =>
          b.count - a.count ||
          b.maxRisk - a.maxRisk ||
          a.label.localeCompare(b.label, 'th'),
      );
  }, [activeRecords, riskById]);

  const hasUnspecifiedOperation = useMemo(
    () => activeRecords.some((r) => !r.operation.trim()),
    [activeRecords],
  );

  const hasActiveFilters =
    monthFilter !== currentCalendarMonthKey ||
    scheduleFilter !== 'ALL' ||
    wardFilter !== 'ALL' ||
    operationFilter !== 'ALL' ||
    asaFilter !== 'ALL' ||
    complicationFilter !== null ||
    postponementFilter !== null ||
    notVisitedFilter !== null ||
    organSystemFilter !== null ||
    cancelledReasonFilter !== null;

  const resetFilters = () => {
    setMonthFilter(currentCalendarMonthKey);
    setScheduleFilter('ALL');
    setWardFilter('ALL');
    setOperationFilter('ALL');
    setAsaFilter('ALL');
    setComplicationFilter(null);
    setPostponementFilter(null);
    setNotVisitedFilter(null);
    setOrganSystemFilter(null);
    setCancelledReasonFilter(null);
  };

  const baseFilteredBeforeMonth = useMemo(() => {
    return activeRecords.filter((r) => {
      const wardVal = r.ward.trim();
      if (wardFilter === UNSPECIFIED_KEY) {
        if (wardVal !== '') return false;
      } else if (wardFilter !== 'ALL' && wardVal !== wardFilter) {
        return false;
      }

      const opComponents = extractOperationComponents(r.operation);
      if (operationFilter === UNSPECIFIED_KEY) {
        if (opComponents.length > 0) return false;
      } else if (
        operationFilter !== 'ALL' &&
        !opComponents.some((comp) => comp.key === operationFilter)
      ) {
        return false;
      }

      if (asaFilter !== 'ALL' && r.asaClass !== asaFilter) return false;
      return true;
    });
  }, [activeRecords, wardFilter, operationFilter, asaFilter]);

  const cancelledScopedBeforeMonth = useMemo(() => {
    return cancelledRecordsAll.filter((r) => {
      const wardVal = r.ward.trim();
      if (wardFilter === UNSPECIFIED_KEY) {
        if (wardVal !== '') return false;
      } else if (wardFilter !== 'ALL' && wardVal !== wardFilter) {
        return false;
      }
      if (scheduleFilter !== 'ALL' && getEffectiveScheduleType(r) !== scheduleFilter) {
        return false;
      }
      return true;
    });
  }, [cancelledRecordsAll, wardFilter, scheduleFilter]);

  const cancellationSummary = useMemo(() => {
    const scoped =
      monthFilter === 'ALL'
        ? cancelledScopedBeforeMonth
        : cancelledScopedBeforeMonth.filter((r) => getRecordMonthKey(r) === monthFilter);

    const reasonMap = new Map<
      SurgeryCancellationReasonKey | typeof UNSPECIFIED_REASON_KEY,
      {
        key: SurgeryCancellationReasonKey | typeof UNSPECIFIED_REASON_KEY;
        label: string;
        shortLabel: string;
        count: number;
        sampleDetails: string[];
      }
    >();
    for (const opt of SURGERY_CANCELLATION_REASON_OPTIONS) {
      reasonMap.set(opt.key, {
        key: opt.key,
        label: opt.label,
        shortLabel: opt.shortLabel,
        count: 0,
        sampleDetails: [],
      });
    }

    let unspecifiedCount = 0;
    scoped.forEach((r) => {
      const sp = r.formData?.surgeryPostponement;
      const reasons = Array.isArray(sp?.cancelReasons) ? sp.cancelReasons : [];
      if (reasons.length === 0) {
        unspecifiedCount += 1;
      } else {
        reasons.forEach((k) => {
          const entry = reasonMap.get(k);
          if (!entry) return;
          entry.count += 1;
          const detail = (sp?.cancelNote || '').trim();
          if (detail && !entry.sampleDetails.includes(detail) && entry.sampleDetails.length < 3) {
            entry.sampleDetails.push(detail);
          }
        });
      }
    });

    const rankedReasons = Array.from(reasonMap.values())
      .filter((item) => item.count > 0)
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'th'));

    if (unspecifiedCount > 0) {
      rankedReasons.push({
        key: UNSPECIFIED_REASON_KEY,
        label: 'ยังไม่ระบุเหตุผลที่ยกเลิก',
        shortLabel: 'ยังไม่ระบุเหตุผล',
        count: unspecifiedCount,
        sampleDetails: [],
      });
    }

    const sortedRecords = [...scoped].sort((a, b) =>
      (b.dateOfOperation || '').localeCompare(a.dateOfOperation || ''),
    );

    const filteredCancelledRecords =
      cancelledReasonFilter === null
        ? sortedRecords
        : sortedRecords.filter((r) => {
            const reasons = Array.isArray(r.formData?.surgeryPostponement?.cancelReasons)
              ? r.formData.surgeryPostponement.cancelReasons
              : [];
            if (cancelledReasonFilter === UNSPECIFIED_REASON_KEY) {
              return reasons.length === 0;
            }
            return reasons.includes(cancelledReasonFilter as SurgeryCancellationReasonKey);
          });

    const activeReasonLabel =
      cancelledReasonFilter === null
        ? null
        : rankedReasons.find((r) => r.key === cancelledReasonFilter)?.label ?? null;

    return {
      totalCancelled: scoped.length,
      rankedReasons,
      cancelledRecords: sortedRecords,
      filteredCancelledRecords,
      activeReasonLabel,
    };
  }, [cancelledScopedBeforeMonth, monthFilter, cancelledReasonFilter]);

  const availableMonths = useMemo(() => {
    const counts = new Map<string, number>();
    counts.set(currentCalendarMonthKey, 0);
    baseFilteredBeforeMonth.forEach((r) => {
      const mKey = getRecordMonthKey(r);
      counts.set(mKey, (counts.get(mKey) || 0) + 1);
    });
    cancelledScopedBeforeMonth.forEach((r) => {
      const mKey = getRecordMonthKey(r);
      if (!counts.has(mKey)) counts.set(mKey, 0);
    });
    return Array.from(counts.entries())
      .map(([monthKey, count]) => ({
        monthKey,
        count,
        ...formatThaiMonthYearLabel(monthKey),
      }))
      .sort((a, b) => {
        if (a.monthKey === 'UNDATED') return 1;
        if (b.monthKey === 'UNDATED') return -1;
        return b.monthKey.localeCompare(a.monthKey);
      });
  }, [baseFilteredBeforeMonth, cancelledScopedBeforeMonth, currentCalendarMonthKey]);

  const scopedActiveBeforeMonth = useMemo(
    () =>
      scheduleFilter === 'ALL'
        ? baseFilteredBeforeMonth
        : baseFilteredBeforeMonth.filter(
            (r) => getEffectiveScheduleType(r) === scheduleFilter,
          ),
    [baseFilteredBeforeMonth, scheduleFilter],
  );

  const monthlySummaryRows = useMemo<MonthlyDashboardSummaryRow[]>(() => {
    const todayIso = getTodayIsoDate();
    const scoped = scopedActiveBeforeMonth;

    const map = new Map<
      string,
      {
        total: number;
        electiveCount: number;
        emergencyCount: number;
        preOpVisited: number;
        postOpDone: number;
        postOpTarget: number;
        highRiskAsa: number;
        difficultAirway: number;
        complications: number;
        postponed: number;
        cancelledCount: number;
        timedCases: number;
        totalMinutes: number;
      }
    >();

    const getOrCreateEntry = (mKey: string) => {
      const existing = map.get(mKey);
      if (existing) return existing;
      const fresh = {
        total: 0,
        electiveCount: 0,
        emergencyCount: 0,
        preOpVisited: 0,
        postOpDone: 0,
        postOpTarget: 0,
        highRiskAsa: 0,
        difficultAirway: 0,
        complications: 0,
        postponed: 0,
        cancelledCount: 0,
        timedCases: 0,
        totalMinutes: 0,
      };
      map.set(mKey, fresh);
      return fresh;
    };

    scoped.forEach((r) => {
      const mKey = getRecordMonthKey(r);
      const entry = getOrCreateEntry(mKey);
      entry.total += 1;
      if (getEffectiveScheduleType(r) === 'emergency') {
        entry.emergencyCount += 1;
      } else {
        entry.electiveCount += 1;
      }
      if (isPreOpVisited(r)) entry.preOpVisited += 1;
      if (isPostOpVisited(r)) entry.postOpDone += 1;
      if (isPostOpEligible(r, todayIso)) entry.postOpTarget += 1;
      if (['III', 'IV', 'V', 'VI'].includes(r.asaClass)) entry.highRiskAsa += 1;
      if (r.expectedDifficultAirway) entry.difficultAirway += 1;
      if (r.hasComplication) entry.complications += 1;
      if (isSurgeryPostponed(r)) entry.postponed += 1;
      const durMin = getRecordAnesthesiaDurationMinutes(r.formData?.postAnesthesia);
      if (durMin !== null) {
        entry.timedCases += 1;
        entry.totalMinutes += durMin;
      }
    });

    cancelledScopedBeforeMonth.forEach((r) => {
      const mKey = getRecordMonthKey(r);
      const entry = getOrCreateEntry(mKey);
      entry.cancelledCount += 1;
    });

    return Array.from(map.entries()).map(([monthKey, v]) => {
      const labels = formatThaiMonthYearLabel(monthKey);
      return {
        monthKey,
        shortLabel: labels.shortLabel,
        fullLabel: labels.fullLabel,
        yearCe: labels.yearCe,
        total: v.total,
        electiveCount: v.electiveCount,
        emergencyCount: v.emergencyCount,
        preOpVisited: v.preOpVisited,
        preOpPct: v.total > 0 ? Math.round((v.preOpVisited / v.total) * 1000) / 10 : 0,
        postOpDone: v.postOpDone,
        postOpTarget: v.postOpTarget,
        postOpPct:
          v.postOpTarget > 0 ? Math.round((v.postOpDone / v.postOpTarget) * 1000) / 10 : 0,
        highRiskAsa: v.highRiskAsa,
        difficultAirway: v.difficultAirway,
        complications: v.complications,
        postponed: v.postponed,
        cancelledCount: v.cancelledCount,
        timedCases: v.timedCases,
        avgAnesthesiaMinutes:
          v.timedCases > 0 ? Math.round(v.totalMinutes / v.timedCases) : null,
      };
    });
  }, [scopedActiveBeforeMonth, cancelledScopedBeforeMonth]);

  const monthlyTopicsDataset = useMemo(
    () =>
      buildMonthlyAllTopicsDataset({
        scopedActiveBeforeMonth,
        allScheduleActiveBeforeMonth: baseFilteredBeforeMonth,
        cancelledScopedBeforeMonth,
      }),
    [scopedActiveBeforeMonth, baseFilteredBeforeMonth, cancelledScopedBeforeMonth],
  );

  const baseFilteredBeforeSchedule = useMemo(() => {
    if (monthFilter === 'ALL') return baseFilteredBeforeMonth;
    return baseFilteredBeforeMonth.filter((r) => getRecordMonthKey(r) === monthFilter);
  }, [baseFilteredBeforeMonth, monthFilter]);

  const baseFiltered = useMemo(() => {
    if (scheduleFilter === 'ALL') return baseFilteredBeforeSchedule;
    return baseFilteredBeforeSchedule.filter(
      (r) => getEffectiveScheduleType(r) === scheduleFilter,
    );
  }, [baseFilteredBeforeSchedule, scheduleFilter]);

  const scheduleSplit = useMemo(() => {
    const todayIso = getTodayIsoDate();
    const electiveList: PreAnestheticEvaluation[] = [];
    const emergencyList: PreAnestheticEvaluation[] = [];
    for (const r of baseFilteredBeforeSchedule) {
      if (getEffectiveScheduleType(r) === 'emergency') {
        emergencyList.push(r);
      } else {
        electiveList.push(r);
      }
    }

    const summarizeGroup = (groupRecords: PreAnestheticEvaluation[]) => {
      const total = groupRecords.length;
      let preOpVisited = 0;
      let preOpNotVisited = 0;
      let preOpPending = 0;
      let postOpDone = 0;
      let postOpTarget = 0;
      let highRiskAsa = 0;
      let difficultAirway = 0;
      let postponed = 0;
      let complications = 0;

      for (const r of groupRecords) {
        const preDone = isPreOpVisited(r);
        const preNot = isPreOpDraftNotVisited(r);
        if (preDone) preOpVisited += 1;
        else if (preNot) preOpNotVisited += 1;
        else preOpPending += 1;

        if (isPostOpVisited(r)) postOpDone += 1;
        if (isPostOpEligible(r, todayIso)) postOpTarget += 1;
        if (['III', 'IV', 'V', 'VI'].includes(r.asaClass)) highRiskAsa += 1;
        if (r.expectedDifficultAirway) difficultAirway += 1;
        if (isSurgeryPostponed(r)) postponed += 1;
        if (r.hasComplication) complications += 1;
      }

      return {
        total,
        preOpVisited,
        preOpPending,
        preOpNotVisited,
        preOpPct: total > 0 ? Math.round((preOpVisited / total) * 1000) / 10 : 0,
        postOpDone,
        postOpTarget,
        postOpPct: postOpTarget > 0 ? Math.round((postOpDone / postOpTarget) * 1000) / 10 : 0,
        highRiskAsa,
        difficultAirway,
        postponed,
        complications,
      };
    };

    const elective = summarizeGroup(electiveList);
    const emergency = summarizeGroup(emergencyList);
    const total = elective.total + emergency.total;
    const segments: DonutSegment[] = [
      {
        key: 'elective',
        label: 'Elective (ตารางปกติ)',
        value: elective.total,
        color: '#72b1e4',
      },
      {
        key: 'emergency',
        label: 'Emergency (E / ฉุกเฉิน)',
        value: emergency.total,
        color: '#c98392',
      },
    ];

    return {
      total,
      elective,
      emergency,
      electiveSharePct: total > 0 ? Math.round((elective.total / total) * 1000) / 10 : 0,
      emergencySharePct: total > 0 ? Math.round((emergency.total / total) * 1000) / 10 : 0,
      segments,
    };
  }, [baseFilteredBeforeSchedule]);

  const baseOrganSummary = useMemo(() => buildOrganSystemSummary(baseFiltered), [baseFiltered]);

  const filtered = useMemo(() => {
    return baseFiltered.filter((r) => {
      if (organSystemFilter) {
        const profile = baseOrganSummary.profileById.get(r.id);
        if (!profile || !profile.systems.has(organSystemFilter)) return false;
      }

      if (complicationFilter) {
        const pc = r.formData?.postOpComplication;
        const periList = pc?.periOpComplications ?? [];
        const postList = pc?.postOpComplications ?? [];
        if (complicationFilter.key === LEGACY_POST_OP_COMP_KEY) {
          if (
            !(
              r.formData?.postAnesthesia?.complicationStatus === 'yes' &&
              periList.length === 0 &&
              postList.length === 0
            )
          ) {
            return false;
          }
        } else if (complicationFilter.phase === 'peri') {
          if (!periList.includes(complicationFilter.key)) return false;
        } else {
          if (!postList.includes(complicationFilter.key)) return false;
        }
      }

      if (postponementFilter) {
        const sp = r.formData?.surgeryPostponement;
        if (!isSurgeryPostponed(r)) return false;
        if (postponementFilter === UNSPECIFIED_REASON_KEY) {
          if ((sp?.reasons ?? []).length > 0) return false;
        } else if (postponementFilter !== 'ALL_POSTPONED') {
          if (!(sp?.reasons ?? []).includes(postponementFilter)) return false;
        }
      }

      if (notVisitedFilter) {
        const nv = r.formData?.preOpNotVisited;
        const isDraft = getEffectiveEvaluationStatus(r) === 'draft';
        if (notVisitedFilter === 'ALL_DRAFTS') {
          if (!isDraft) return false;
        } else if (notVisitedFilter === 'ALL_NOT_VISITED') {
          if (!nv?.isNotVisited) return false;
        } else if (notVisitedFilter === UNSPECIFIED_REASON_KEY) {
          if (!isDraft) return false;
          if (nv?.isNotVisited && (nv.reasons ?? []).length > 0) return false;
        } else {
          if (!nv?.isNotVisited || !(nv.reasons ?? []).includes(notVisitedFilter)) return false;
        }
      }

      return true;
    });
  }, [
    baseFiltered,
    baseOrganSummary,
    organSystemFilter,
    complicationFilter,
    postponementFilter,
    notVisitedFilter,
  ]);

  const stats = useMemo(() => {
    const total = filtered.length;
    const emergencyCount = filtered.filter(
      (r) => getEffectiveScheduleType(r) === 'emergency',
    ).length;
    const electiveCount = total - emergencyCount;
    const highRiskAsa = filtered.filter((r) =>
      ['III', 'IV', 'V', 'VI'].includes(r.asaClass),
    ).length;
    const difficultAirway = filtered.filter((r) => r.expectedDifficultAirway).length;
    const mallampatiHigh = filtered.filter((r) =>
      ['III', 'IV'].includes(r.formData.physicalExam.mallampatiClass),
    ).length;
    const todayIso = getTodayIsoDate();
    const postOpDone = filtered.filter((r) => isPostOpVisited(r)).length;
    const postOpTargetCount = filtered.filter((r) => isPostOpEligible(r, todayIso)).length;
    const postOpExcludedCount = Math.max(0, total - postOpTargetCount);
    const postOpPending = Math.max(0, postOpTargetCount - postOpDone);
    const postOpPct =
      postOpTargetCount > 0 ? Math.round((postOpDone / postOpTargetCount) * 1000) / 10 : 0;
    const complications = filtered.filter((r) => r.hasComplication).length;

    let prcUnits = 0;
    let lprcUnits = 0;
    let ffpUnits = 0;
    let pltUnits = 0;
    let cryoUnits = 0;
    filtered.forEach((r) => {
      prcUnits += parseInt(r.formData.laboratory.prepPrc || '0', 10) || 0;
      lprcUnits += parseInt(r.formData.laboratory.prepLprc || '0', 10) || 0;
      ffpUnits += parseInt(r.formData.laboratory.prepFfp || '0', 10) || 0;
      pltUnits += parseInt(r.formData.laboratory.prepPlt || '0', 10) || 0;
      cryoUnits += parseInt(r.formData.laboratory.prepCryo || '0', 10) || 0;
    });

    // ASA Class I-VI split Elective vs Emergency
    const asaOrder: Array<Exclude<AsaClass, ''> | 'Unspecified'> = [
      'I',
      'II',
      'III',
      'IV',
      'V',
      'VI',
      'Unspecified',
    ];
    const asaSplitMap = new Map<
      Exclude<AsaClass, ''> | 'Unspecified',
      { elective: number; emergency: number }
    >();
    asaOrder.forEach((cls) => asaSplitMap.set(cls, { elective: 0, emergency: 0 }));

    filtered.forEach((r) => {
      const cls = r.asaClass || 'Unspecified';
      const entry = asaSplitMap.get(cls);
      if (!entry) return;
      if (getEffectiveScheduleType(r) === 'emergency') {
        entry.emergency += 1;
      } else {
        entry.elective += 1;
      }
    });

    const asaSplitRows: AsaSplitRow[] = asaOrder.map((cls) => {
      const counts = asaSplitMap.get(cls) ?? { elective: 0, emergency: 0 };
      return {
        cls,
        label: cls === 'Unspecified' ? 'ยังไม่ระบุ' : `ASA Class ${cls}`,
        shortLabel: cls === 'Unspecified' ? 'ไม่ระบุ' : `ASA ${cls}`,
        elective: counts.elective,
        emergency: counts.emergency,
        total: counts.elective + counts.emergency,
      };
    });

    // Anesthetic Technique: 5 mutually exclusive groups (1. GA, 2. GA+RA, 3. RA & RA+PNB, 4. PNB, 5. MAC) + sub-methods
    const anesthesiaCategory: Record<AnesthesiaTechniqueDetailGroupKey | 'Unspecified', number> = {
      GA: 0,
      GA_RA: 0,
      RA_RA_PNB: 0,
      PNB: 0,
      MAC: 0,
      Unspecified: 0,
    };
    const planCounts = {
      GA_Intubation: 0,
      GA_LMA: 0,
      GA_TIVA_Mask: 0,
      RA_Spinal: 0,
      RA_Epidural: 0,
      PNB_NerveBlock: 0,
      MAC: 0,
    };
    const createDurationGroupAcc = () => ({
      totalGroupCases: 0,
      timedCases: 0,
      totalMinutes: 0,
      minMinutes: null as number | null,
      maxMinutes: null as number | null,
      brackets: {
        lt_1_5: { count: 0, totalMinutes: 0 },
        '1_5_to_2_5': { count: 0, totalMinutes: 0 },
        '2_5_to_3_5': { count: 0, totalMinutes: 0 },
        gt_3_5: { count: 0, totalMinutes: 0 },
      } as Record<AnesthesiaDurationBracketKey, { count: number; totalMinutes: number }>,
    });

    const durationAcc: Record<
      AnesthesiaDurationDetailGroupKey,
      ReturnType<typeof createDurationGroupAcc>
    > = {
      GA_GA_RA: createDurationGroupAcc(),
      RA_RA_PNB: createDurationGroupAcc(),
      PNB: createDurationGroupAcc(),
      MAC: createDurationGroupAcc(),
    };
    let overallTimedCases = 0;
    let overallTimedMinutes = 0;
    const pnbTextRegex =
      /\bpnb\b|nerve\s*block|brachial|femoral|sciatic|interscalene|supraclavicular|infraclavicular|axillary|popliteal|adductor|tap\s*block|peng|fascia\s*iliaca|ankle\s*block|wrist\s*block/i;

    filtered.forEach((r) => {
      const ap = r.formData.anestheticPlan;
      const gaOtherText = (ap.gaOther || '').trim();
      const raOtherText = (ap.raOther || '').trim();
      const hasMac =
        Boolean(ap.macSelected) ||
        r.anesthesiaType === 'MAC' ||
        /\bmac\b/i.test(gaOtherText) ||
        /\bmac\b/i.test(raOtherText);
      const hasPnb =
        ap.raMethods.includes('Nerve block') ||
        pnbTextRegex.test(raOtherText) ||
        pnbTextRegex.test(gaOtherText);

      const techGroup = classifyAnesthesiaTechniqueDetailGroup(r);
      if (techGroup) {
        anesthesiaCategory[techGroup] += 1;
      } else {
        anesthesiaCategory.Unspecified += 1;
      }

      const durGroup = classifyAnesthesiaDurationDetailGroup(r);

      if (ap.gaMethods.includes('Intubation')) planCounts.GA_Intubation += 1;
      if (ap.gaMethods.includes('LMA')) planCounts.GA_LMA += 1;
      if (ap.gaMethods.includes('TIVA') || ap.gaMethods.includes('Mask')) {
        planCounts.GA_TIVA_Mask += 1;
      }
      if (ap.raMethods.includes('Spinal block')) planCounts.RA_Spinal += 1;
      if (ap.raMethods.includes('Epidural')) planCounts.RA_Epidural += 1;
      if (hasPnb) planCounts.PNB_NerveBlock += 1;
      if (hasMac) planCounts.MAC += 1;

      const durMin = getRecordAnesthesiaDurationMinutes(r.formData?.postAnesthesia);
      if (durMin !== null) {
        overallTimedCases += 1;
        overallTimedMinutes += durMin;
      }
      if (durGroup) {
        const b = durationAcc[durGroup];
        b.totalGroupCases += 1;
        if (durMin !== null) {
          b.timedCases += 1;
          b.totalMinutes += durMin;
          b.minMinutes = b.minMinutes === null ? durMin : Math.min(b.minMinutes, durMin);
          b.maxMinutes = b.maxMinutes === null ? durMin : Math.max(b.maxMinutes, durMin);
          const brKey = classifyAnesthesiaDurationBracket(durMin);
          if (brKey) {
            b.brackets[brKey].count += 1;
            b.brackets[brKey].totalMinutes += durMin;
          }
        }
      }
    });

    const durationGroupMeta: Array<{
      key: AnesthesiaDurationDetailGroupKey;
      label: string;
      shortLabel: string;
      subtitle: string;
      accentColor: string;
      badgeClass: string;
    }> = [
      {
        key: 'GA_GA_RA',
        label: '1. GA & GA+RA',
        shortLabel: 'GA & GA+RA',
        subtitle: 'GA อย่างเดียว และ GA ร่วมกับ RA / PNB',
        accentColor: '#72b1e4',
        badgeClass: 'bg-pblue-50 border-pblue-200 text-pblue-800',
      },
      {
        key: 'RA_RA_PNB',
        label: '2. RA & RA+PNB',
        shortLabel: 'RA & RA+PNB',
        subtitle: 'Spinal / Epidural และ RA ร่วมกับ PNB',
        accentColor: '#75c69f',
        badgeClass: 'bg-pgreen-50 border-pgreen-200 text-pgreen-800',
      },
      {
        key: 'PNB',
        label: '3. PNB',
        shortLabel: 'PNB',
        subtitle: 'Peripheral Nerve Block อย่างเดียว',
        accentColor: '#e4be5b',
        badgeClass: 'bg-pyellow-50 border-pyellow-200 text-pyellow-800',
      },
      {
        key: 'MAC',
        label: '4. MAC',
        shortLabel: 'MAC',
        subtitle: 'Monitored Anesthesia Care',
        accentColor: '#e898ba',
        badgeClass: 'bg-ppink-50 border-ppink-200 text-ppink-800',
      },
    ];

    const anesthesiaDurationStats = {
      overallTimedCases,
      overallAvgMinutes:
        overallTimedCases > 0 ? Math.round(overallTimedMinutes / overallTimedCases) : null,
      groups: durationGroupMeta.map((meta): AnesthesiaDurationGroupStat => {
        const b = durationAcc[meta.key];
        return {
          ...meta,
          totalGroupCases: b.totalGroupCases,
          timedCases: b.timedCases,
          avgMinutes: b.timedCases > 0 ? Math.round(b.totalMinutes / b.timedCases) : null,
          minMinutes: b.minMinutes,
          maxMinutes: b.maxMinutes,
          brackets: ANESTHESIA_DURATION_BRACKETS.map((br) => {
            const brAcc = b.brackets[br.key];
            return {
              ...br,
              count: brAcc.count,
              avgMinutes:
                brAcc.count > 0 ? Math.round(brAcc.totalMinutes / brAcc.count) : null,
            };
          }),
        };
      }),
    };

    const anesthesiaDonutSegments: DonutSegment[] = [
      { key: 'GA', label: '1. GA', value: anesthesiaCategory.GA, color: '#72b1e4' },
      { key: 'GA_RA', label: '2. GA+RA', value: anesthesiaCategory.GA_RA, color: '#c98392' },
      { key: 'RA_RA_PNB', label: '3. RA & RA+PNB', value: anesthesiaCategory.RA_RA_PNB, color: '#75c69f' },
      { key: 'PNB', label: '4. PNB', value: anesthesiaCategory.PNB, color: '#e4be5b' },
      { key: 'MAC', label: '5. MAC', value: anesthesiaCategory.MAC, color: '#e898ba' },
    ];
    if (anesthesiaCategory.Unspecified > 0) {
      anesthesiaDonutSegments.push({
        key: 'Unspecified',
        label: 'ยังไม่ระบุแผน',
        value: anesthesiaCategory.Unspecified,
        color: '#d8dfe9',
      });
    }

    // Age Distribution: <=1, 1-12, 12-64, >=65
    let ageInfant = 0; // <= 1 ปี
    let ageChild = 0; // > 1 - 12 ปี
    let ageAdult = 0; // > 12 - 64 ปี
    let ageElderly = 0; // >= 65 ปี
    let ageUnspecified = 0;

    // Gender Distribution: Male / Female / Unspecified
    let genderMale = 0;
    let genderFemale = 0;
    let genderUnspecified = 0;

    filtered.forEach((r) => {
      const ageNum = parseAgeInYears(r.age);
      if (ageNum === null) {
        ageUnspecified += 1;
      } else if (ageNum <= 1) {
        ageInfant += 1;
      } else if (ageNum <= 12) {
        ageChild += 1;
      } else if (ageNum < 65) {
        ageAdult += 1;
      } else {
        ageElderly += 1;
      }

      const g = inferPatientGender(r.patientName, r.gender);
      if (g === 'male') genderMale += 1;
      else if (g === 'female') genderFemale += 1;
      else genderUnspecified += 1;
    });

    const ageBrackets: AgeBracketItem[] = [
      { key: 'le1', label: '≤ 1 ปี', subtitle: 'ทารก / Infant', count: ageInfant, color: '#72b1e4' },
      { key: '1to12', label: '1 – 12 ปี', subtitle: 'เด็ก / Pediatric', count: ageChild, color: '#75c69f' },
      { key: '12to64', label: '12 – 64 ปี', subtitle: 'ผู้ใหญ่ / Adult', count: ageAdult, color: '#e898ba' },
      { key: 'ge65', label: '≥ 65 ปี', subtitle: 'ผู้สูงอายุ / Geriatric', count: ageElderly, color: '#e4be5b' },
    ];

    const genderSegments: DonutSegment[] = [
      { key: 'male', label: 'ชาย (Male)', value: genderMale, color: '#72b1e4' },
      { key: 'female', label: 'หญิง (Female)', value: genderFemale, color: '#e898ba' },
    ];
    if (genderUnspecified > 0) {
      genderSegments.push({
        key: 'unspecified',
        label: 'ไม่ระบุเพศ',
        value: genderUnspecified,
        color: '#d8dfe9',
      });
    }

    const comorbidityCounts = [
      { label: 'Diabetes Mellitus (DM)', count: filtered.filter((r) => r.formData.history.dm).length },
      { label: 'Hypertension (HT)', count: filtered.filter((r) => r.formData.history.ht).length },
      { label: 'Dyslipidemia (DLP)', count: filtered.filter((r) => r.formData.history.dlp).length },
      { label: 'โรคไต (CKD / Renal)', count: filtered.filter((r) => r.formData.history.ckd).length },
      { label: 'โรคหัวใจ (Heart Disease)', count: filtered.filter((r) => r.formData.history.heartDisease).length },
      { label: 'Drug/Food Allergy', count: filtered.filter((r) => r.formData.history.allergyStatus === 'yes').length },
      { label: 'Active Smoking', count: filtered.filter((r) => r.formData.history.smokingStatus === 'yes').length },
      { label: 'Mallampati III–IV', count: mallampatiHigh },
    ].sort((a, b) => b.count - a.count);

    const wardCounts = new Map<string, number>();
    const operationAgg = new Map<
      string,
      {
        count: number;
        totalRisk: number;
        maxRisk: number;
        highRiskCount: number;
        highAsaCount: number;
        emergencyCount: number;
        airwayCount: number;
        complicationCount: number;
        labelCounts: Map<string, number>;
      }
    >();

    filtered.forEach((r) => {
      const wKey = r.ward.trim() || UNSPECIFIED_KEY;
      wardCounts.set(wKey, (wardCounts.get(wKey) || 0) + 1);

      const opComponents = extractOperationComponents(r.operation);
      const risk = riskById.get(r.id) ?? computeCaseRiskProfile(r);
      const opTargets =
        opComponents.length > 0
          ? opComponents
          : [{ key: UNSPECIFIED_KEY, label: 'ไม่ระบุการผ่าตัด' }];

      opTargets.forEach((comp) => {
        const prev = operationAgg.get(comp.key) || {
          count: 0,
          totalRisk: 0,
          maxRisk: 0,
          highRiskCount: 0,
          highAsaCount: 0,
          emergencyCount: 0,
          airwayCount: 0,
          complicationCount: 0,
          labelCounts: new Map<string, number>(),
        };
        if (comp.key !== UNSPECIFIED_KEY) {
          prev.labelCounts.set(comp.label, (prev.labelCounts.get(comp.label) || 0) + 1);
        }
        operationAgg.set(comp.key, {
          count: prev.count + 1,
          totalRisk: prev.totalRisk + risk.score,
          maxRisk: Math.max(prev.maxRisk, risk.score),
          highRiskCount: prev.highRiskCount + (risk.isHighRisk ? 1 : 0),
          highAsaCount: prev.highAsaCount + (['III', 'IV', 'V', 'VI'].includes(r.asaClass) ? 1 : 0),
          emergencyCount:
            prev.emergencyCount + (r.asaEmergency || r.scheduleType === 'emergency' ? 1 : 0),
          airwayCount: prev.airwayCount + (r.expectedDifficultAirway ? 1 : 0),
          complicationCount: prev.complicationCount + (r.hasComplication ? 1 : 0),
          labelCounts: prev.labelCounts,
        });
      });
    });

    const wardList = Array.from(wardCounts.entries())
      .map(([key, count]) => ({
        key,
        label: key === UNSPECIFIED_KEY ? 'ไม่ระบุหอผู้ป่วย' : key,
        count,
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'th'));

    const operationList = Array.from(operationAgg.entries())
      .map(([key, agg]) => {
        const label =
          key === UNSPECIFIED_KEY
            ? 'ไม่ระบุการผ่าตัด'
            : pickPreferredOperationLabel(agg.labelCounts, key);
        return {
          key,
          label,
          count: agg.count,
          maxRisk: agg.maxRisk,
          avgRisk: agg.count > 0 ? Math.round(agg.totalRisk / agg.count) : 0,
          highRiskCount: agg.highRiskCount,
          highAsaCount: agg.highAsaCount,
          emergencyCount: agg.emergencyCount,
          airwayCount: agg.airwayCount,
          complicationCount: agg.complicationCount,
        };
      })
      .sort((a, b) => {
        if (operationSortBy === 'count') {
          return b.count - a.count || b.maxRisk - a.maxRisk || a.label.localeCompare(b.label, 'th');
        }
        return (
          b.maxRisk - a.maxRisk ||
          b.avgRisk - a.avgRisk ||
          b.highRiskCount - a.highRiskCount ||
          b.count - a.count ||
          a.label.localeCompare(b.label, 'th')
        );
      });
    const totalProcedureCount = operationList.reduce((sum, item) => sum + item.count, 0);

    const postOpComplicationSummary = (() => {
      const compMap = new Map<
        PostOpComplicationKey | typeof LEGACY_POST_OP_COMP_KEY,
        {
          key: PostOpComplicationKey | typeof LEGACY_POST_OP_COMP_KEY;
          label: string;
          fullLabel: string;
          periCount: number;
          postCount: number;
          totalCases: number;
          sampleDetails: string[];
        }
      >();

      for (const item of POST_OP_ALL_COMPLICATIONS) {
        compMap.set(item.key, {
          key: item.key,
          label: getShortComplicationLabel(item.key, item.label),
          fullLabel: item.label,
          periCount: 0,
          postCount: 0,
          totalCases: 0,
          sampleDetails: [],
        });
      }

      let casesWithAnyComplication = 0;
      let casesWithPeriComplication = 0;
      let casesWithPostComplication = 0;
      let noneProblemCases = 0;
      let totalPeriEvents = 0;
      let totalPostEvents = 0;

      const outcomeCounts = new Map<string, { key: string; label: string; count: number }>();
      for (const opt of POST_OP_OUTCOME_OPTIONS) {
        outcomeCounts.set(opt.key, { key: opt.key, label: opt.label, count: 0 });
      }

      const severityCounts = new Map<string, number>();
      for (const lv of POST_OP_SEVERITY_LEVELS) {
        severityCounts.set(lv, 0);
      }

      baseFiltered.forEach((r) => {
        const pc = r.formData?.postOpComplication;
        const pa = r.formData?.postAnesthesia;
        const periSet = new Set(pc?.periOpComplications ?? []);
        const postSet = new Set(pc?.postOpComplications ?? []);

        const hasStructuredComp = periSet.size > 0 || postSet.size > 0;
        const hasLegacyComp = !hasStructuredComp && pa?.complicationStatus === 'yes';

        if (hasStructuredComp || hasLegacyComp) {
          casesWithAnyComplication += 1;
        }
        if (periSet.size > 0) {
          casesWithPeriComplication += 1;
          totalPeriEvents += periSet.size;
        }
        if (postSet.size > 0 || hasLegacyComp) {
          casesWithPostComplication += 1;
          totalPostEvents += postSet.size + (hasLegacyComp ? 1 : 0);
        }
        if (pc?.noneProblem && !hasStructuredComp && !hasLegacyComp) {
          noneProblemCases += 1;
        }

        const unionKeys = new Set<PostOpComplicationKey>([...periSet, ...postSet]);
        unionKeys.forEach((k) => {
          const entry = compMap.get(k);
          if (!entry) return;
          if (periSet.has(k)) entry.periCount += 1;
          if (postSet.has(k)) entry.postCount += 1;
          entry.totalCases += 1;
          if (k === 'other_complication' && pc?.otherComplicationDetail?.trim()) {
            const detail = pc.otherComplicationDetail.trim();
            if (!entry.sampleDetails.includes(detail) && entry.sampleDetails.length < 3) {
              entry.sampleDetails.push(detail);
            }
          }
        });

        if (hasLegacyComp) {
          const existing = compMap.get(LEGACY_POST_OP_COMP_KEY) ?? {
            key: LEGACY_POST_OP_COMP_KEY,
            label: 'ภาวะแทรกซ้อน (บันทึกสรุป Post Anesthesia)',
            fullLabel: 'ภาวะแทรกซ้อนที่ระบุในส่วน Post Anesthesia Evaluation (ยังไม่ติ๊กหัวข้อในตาราง)',
            periCount: 0,
            postCount: 0,
            totalCases: 0,
            sampleDetails: [],
          };
          existing.postCount += 1;
          existing.totalCases += 1;
          if (pa?.complicationDetail?.trim()) {
            const detail = pa.complicationDetail.trim();
            if (!existing.sampleDetails.includes(detail) && existing.sampleDetails.length < 3) {
              existing.sampleDetails.push(detail);
            }
          }
          compMap.set(LEGACY_POST_OP_COMP_KEY, existing);
        }

        (pc?.outcomes ?? []).forEach((oKey) => {
          const entry = outcomeCounts.get(oKey);
          if (entry) entry.count += 1;
        });

        if (pc?.severityLevel && severityCounts.has(pc.severityLevel)) {
          severityCounts.set(pc.severityLevel, (severityCounts.get(pc.severityLevel) || 0) + 1);
        }
      });

      const rankedPeriComplications = Array.from(compMap.values())
        .filter((item) => item.periCount > 0)
        .map((item) => ({
          key: item.key,
          label: item.label,
          fullLabel: item.fullLabel,
          count: item.periCount,
          sampleDetails: item.sampleDetails,
        }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'th'));

      const rankedPostComplications = Array.from(compMap.values())
        .filter((item) => item.postCount > 0)
        .map((item) => ({
          key: item.key,
          label: item.label,
          fullLabel: item.fullLabel,
          count: item.postCount,
          sampleDetails: item.sampleDetails,
        }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'th'));

      const rankedOutcomes = Array.from(outcomeCounts.values())
        .filter((o) => o.count > 0)
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'th'));

      const rankedSeverities = Array.from(severityCounts.entries())
        .filter(([, count]) => count > 0)
        .map(([level, count]) => ({ level, count }))
        .sort((a, b) => b.count - a.count || a.level.localeCompare(b.level));

      const rankedCombinedComplications = Array.from(compMap.values())
        .filter((item) => item.periCount > 0 || item.postCount > 0)
        .map((item) => ({
          key: item.key,
          label: item.label,
          fullLabel: item.fullLabel,
          periCount: item.periCount,
          postCount: item.postCount,
          totalCases: item.totalCases,
          totalEvents: item.periCount + item.postCount,
        }))
        .sort(
          (a, b) =>
            b.totalEvents - a.totalEvents ||
            b.totalCases - a.totalCases ||
            a.label.localeCompare(b.label, 'th'),
        );

      return {
        totalEvaluated: baseFiltered.length,
        casesWithAnyComplication,
        casesWithPeriComplication,
        casesWithPostComplication,
        noneProblemCases,
        totalPeriEvents,
        totalPostEvents,
        rankedPeriComplications,
        rankedPostComplications,
        rankedCombinedComplications,
        rankedOutcomes,
        rankedSeverities,
      };
    })();

    const postponementSummary = (() => {
      const reasonMap = new Map<
        SurgeryPostponementReasonKey | typeof UNSPECIFIED_REASON_KEY,
        {
          key: SurgeryPostponementReasonKey | typeof UNSPECIFIED_REASON_KEY;
          label: string;
          shortLabel: string;
          count: number;
          sampleDetails: string[];
        }
      >();
      for (const opt of SURGERY_POSTPONEMENT_REASON_OPTIONS) {
        reasonMap.set(opt.key, {
          key: opt.key,
          label: opt.label,
          shortLabel: opt.shortLabel,
          count: 0,
          sampleDetails: [],
        });
      }
      const postponedRecords: PreAnestheticEvaluation[] = [];
      let unspecifiedCount = 0;

      baseFiltered.forEach((r) => {
        const sp = r.formData?.surgeryPostponement;
        if (!isSurgeryPostponed(r) || !sp) return;
        postponedRecords.push(r);
        const reasons = Array.isArray(sp.reasons) ? sp.reasons : [];
        if (reasons.length === 0) {
          unspecifiedCount += 1;
        } else {
          reasons.forEach((k) => {
            const entry = reasonMap.get(k);
            if (!entry) return;
            entry.count += 1;
            const detail =
              k === 'other'
                ? (sp.otherReasonDetail || sp.note || '').trim()
                : (sp.note || '').trim();
            if (detail && !entry.sampleDetails.includes(detail) && entry.sampleDetails.length < 3) {
              entry.sampleDetails.push(detail);
            }
          });
        }
      });

      const rankedReasons = Array.from(reasonMap.values())
        .filter((item) => item.count > 0)
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'th'));

      if (unspecifiedCount > 0) {
        rankedReasons.push({
          key: UNSPECIFIED_REASON_KEY,
          label: 'ยังไม่ระบุเหตุผลที่เลื่อน',
          shortLabel: 'ยังไม่ระบุเหตุผล',
          count: unspecifiedCount,
          sampleDetails: [],
        });
      }

      const ratePct =
        baseFiltered.length > 0
          ? Math.round((postponedRecords.length / baseFiltered.length) * 1000) / 10
          : 0;

      return {
        totalBase: baseFiltered.length,
        totalPostponed: postponedRecords.length,
        ratePct,
        rankedReasons,
        postponedRecords,
      };
    })();

    const preOpDraftSummary = (() => {
      const reasonMap = new Map<
        PreOpNotVisitedReasonKey | typeof UNSPECIFIED_REASON_KEY,
        {
          key: PreOpNotVisitedReasonKey | typeof UNSPECIFIED_REASON_KEY;
          label: string;
          count: number;
          sampleDetails: string[];
        }
      >();
      for (const opt of PRE_OP_NOT_VISITED_REASON_OPTIONS) {
        reasonMap.set(opt.key, {
          key: opt.key,
          label: opt.label,
          count: 0,
          sampleDetails: [],
        });
      }

      const draftRecords: PreAnestheticEvaluation[] = [];
      const notVisitedRecords: PreAnestheticEvaluation[] = [];
      let pendingReasonCount = 0;

      baseFiltered.forEach((r) => {
        const isDraft = getEffectiveEvaluationStatus(r) === 'draft';
        const nv = r.formData?.preOpNotVisited;
        const isNv = Boolean(nv?.isNotVisited);
        if (isDraft) draftRecords.push(r);
        if (isNv) {
          notVisitedRecords.push(r);
          const reasons = Array.isArray(nv?.reasons) ? nv.reasons : [];
          if (reasons.length === 0) {
            pendingReasonCount += 1;
          } else {
            reasons.forEach((k) => {
              const entry = reasonMap.get(k);
              if (!entry) return;
              entry.count += 1;
              const detail =
                k === 'other'
                  ? (nv?.otherReasonDetail || nv?.note || '').trim()
                  : (nv?.note || '').trim();
              if (
                detail &&
                !entry.sampleDetails.includes(detail) &&
                entry.sampleDetails.length < 3
              ) {
                entry.sampleDetails.push(detail);
              }
            });
          }
        } else if (isDraft) {
          pendingReasonCount += 1;
        }
      });

      const rankedReasons = Array.from(reasonMap.values())
        .filter((item) => item.count > 0)
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'th'));

      if (pendingReasonCount > 0) {
        rankedReasons.push({
          key: UNSPECIFIED_REASON_KEY,
          label: 'ฉบับร่างรอเยี่ยม / ยังไม่ระบุเหตุผล',
          count: pendingReasonCount,
          sampleDetails: [],
        });
      }

      const displayList =
        notVisitedRecords.length > 0
          ? [
              ...notVisitedRecords,
              ...draftRecords.filter((d) => !notVisitedRecords.some((n) => n.id === d.id)),
            ]
          : draftRecords;

      return {
        totalBase: baseFiltered.length,
        totalDrafts: draftRecords.length,
        notVisitedCount: notVisitedRecords.length,
        rankedReasons,
        displayList,
      };
    })();

    return {
      total,
      electiveCount,
      emergencyCount,
      highRiskAsa,
      difficultAirway,
      postOpDone,
      postOpTargetCount,
      postOpExcludedCount,
      postOpPending,
      postOpPct,
      complications,
      prcUnits,
      lprcUnits,
      ffpUnits,
      pltUnits,
      cryoUnits,
      asaSplitRows,
      anesthesiaCategory,
      anesthesiaDonutSegments,
      planCounts,
      anesthesiaDurationStats,
      ageBrackets,
      ageUnspecified,
      genderSegments,
      comorbidityCounts,
      wardList,
      operationList,
      totalProcedureCount,
      postOpComplicationSummary,
      postponementSummary,
      preOpDraftSummary,
    };
  }, [filtered, baseFiltered, riskById, operationSortBy]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((n) => (
            <div
              key={n}
              className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (records.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">
          ยังไม่มีข้อมูลการเยี่ยมผู้ป่วยก่อนผ่าตัดในระบบ
        </h2>
        <p className="text-sm text-slate-600 max-w-lg mx-auto">
          เริ่มบันทึกแบบประเมินผู้ป่วยรายใหม่ เพื่อแสดงผลสรุปบน Dashboard และรายงานต่างๆ
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors"
          >
            <FilePlus2 className="w-4 h-4" />
            สร้างแบบประเมินใหม่
          </button>
        </div>
      </div>
    );
  }

  const maxWard = Math.max(1, ...stats.wardList.map((item) => item.count));
  const maxPlan = Math.max(1, ...Object.values(stats.planCounts));

  return (
    <div ref={dashboardRef} className="space-y-5">
      {/* Filter & Export Bar */}
      <div className="no-print bg-white border border-pborder rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Monthly Filter Selector */}
          {(() => {
            const datedMonths = availableMonths.filter((m) => m.monthKey !== 'UNDATED');
            const currentIdx = datedMonths.findIndex((m) => m.monthKey === monthFilter);
            const canGoPrev =
              datedMonths.length > 0 &&
              (monthFilter === 'ALL' || (currentIdx !== -1 && currentIdx < datedMonths.length - 1));
            const canGoNext =
              datedMonths.length > 0 && monthFilter !== 'ALL' && currentIdx > 0;
            return (
              <div className="inline-flex flex-wrap items-center gap-1 text-xs">
                <span className="inline-flex items-center gap-1 font-medium text-slate-600 whitespace-nowrap">
                  <Calendar className="w-3.5 h-3.5 text-pblue-600" />
                  เดือน
                </span>
                <button
                  type="button"
                  disabled={!canGoPrev}
                  onClick={() => {
                    if (monthFilter === 'ALL' && datedMonths.length > 0) {
                      setMonthFilter(datedMonths[0].monthKey);
                    } else if (currentIdx !== -1 && currentIdx + 1 < datedMonths.length) {
                      setMonthFilter(datedMonths[currentIdx + 1].monthKey);
                    }
                  }}
                  title="เดือนก่อนหน้า"
                  className="p-1 rounded-md border border-pborder bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <select
                  aria-label="เลือกเดือนสรุปผลแดชบอร์ด"
                  value={monthFilter}
                  onChange={(e) => setMonthFilter(e.target.value)}
                  className="bg-white border border-pborder rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#243040] focus:outline-none focus:border-pblue-400"
                >
                  <option value="ALL">
                    ทุกเดือน ({baseFilteredBeforeMonth.length} ราย)
                  </option>
                  {availableMonths.map((m) => (
                    <option key={m.monthKey} value={m.monthKey}>
                      {m.monthKey === currentCalendarMonthKey
                        ? `เดือนปัจจุบัน · ${m.fullLabel} (${m.count} ราย)`
                        : `${m.fullLabel} (${m.count} ราย)`}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!canGoNext}
                  onClick={() => {
                    if (currentIdx > 0) {
                      setMonthFilter(datedMonths[currentIdx - 1].monthKey);
                    }
                  }}
                  title="เดือนถัดไป"
                  className="p-1 rounded-md border border-pborder bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                {monthFilter !== currentCalendarMonthKey && (
                  <button
                    type="button"
                    onClick={() => setMonthFilter(currentCalendarMonthKey)}
                    className="px-2 py-1 rounded-md border border-pblue-200 bg-pblue-50 text-pblue-800 hover:bg-pblue-100 text-[11px] font-semibold whitespace-nowrap transition-colors"
                  >
                    เดือนปัจจุบัน
                  </button>
                )}
                {monthFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setMonthFilter('ALL')}
                    className="px-2 py-1 rounded-md border border-pborder bg-slate-50 text-slate-700 hover:bg-slate-100 text-[11px] font-medium whitespace-nowrap transition-colors"
                  >
                    ดูทุกเดือน
                  </button>
                )}
              </div>
            );
          })()}

          <div className="inline-flex items-center rounded-lg border border-pborder bg-slate-50 p-0.5 text-xs">
            {(
              [
                { key: 'ALL', label: `ทุกเคส (${scheduleSplit.total})` },
                { key: 'elective', label: `Elective (${scheduleSplit.elective.total})` },
                { key: 'emergency', label: `Emergency (${scheduleSplit.emergency.total})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setScheduleFilter(opt.key)}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                  scheduleFilter === opt.key
                    ? opt.key === 'emergency'
                      ? 'bg-prose-600 text-white shadow-2xs font-semibold'
                      : opt.key === 'elective'
                        ? 'bg-pblue-600 text-white shadow-2xs font-semibold'
                        : 'bg-white text-[#243040] shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-[#243040]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs">
            <span className="font-medium text-slate-600 whitespace-nowrap">หอผู้ป่วย (Ward)</span>
            <select
              value={wardFilter}
              onChange={(e) => setWardFilter(e.target.value)}
              className="bg-white border border-pborder rounded-lg px-2.5 py-1.5 text-xs text-[#243040] focus:outline-none focus:border-pblue-400"
            >
              <option value="ALL">ทุกหอผู้ป่วย</option>
              {wards.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
              {hasUnspecifiedWard && (
                <option value={UNSPECIFIED_KEY}>ไม่ระบุหอผู้ป่วย</option>
              )}
            </select>
          </label>

          <label className="inline-flex items-center gap-2 text-xs">
            <span className="font-medium text-slate-600 whitespace-nowrap">การผ่าตัด (Operation)</span>
            <select
              value={operationFilter}
              onChange={(e) => setOperationFilter(e.target.value)}
              className="bg-white border border-pborder rounded-lg px-2.5 py-1.5 text-xs text-[#243040] max-w-[240px] focus:outline-none focus:border-pblue-400"
            >
              <option value="ALL">ทุกการผ่าตัด</option>
              {operations.map((op) => (
                <option key={op.key} value={op.key}>
                  {op.label} ({op.count} ราย)
                </option>
              ))}
              {hasUnspecifiedOperation && (
                <option value={UNSPECIFIED_KEY}>ไม่ระบุการผ่าตัด</option>
              )}
            </select>
          </label>

          <label className="inline-flex items-center gap-2 text-xs">
            <span className="font-medium text-slate-600 whitespace-nowrap">ASA Class</span>
            <select
              value={asaFilter}
              onChange={(e) => setAsaFilter(e.target.value)}
              className="bg-white border border-pborder rounded-lg px-2.5 py-1.5 text-xs text-[#243040] focus:outline-none focus:border-pblue-400"
            >
              <option value="ALL">ทุก ASA Class</option>
              {(['I', 'II', 'III', 'IV', 'V', 'VI'] as const).map((cls) => (
                <option key={cls} value={cls}>
                  ASA Class {cls}
                </option>
              ))}
            </select>
          </label>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-prose-800 bg-prose-50 border border-prose-200 hover:bg-prose-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              ล้างตัวกรอง
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportEvaluationsCsv(filtered)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-pgreen-800 bg-pgreen-50 border border-pgreen-200 rounded-lg hover:bg-pgreen-100 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-pgreen-600" />
            ส่งออก CSV (Excel)
          </button>
          <button
            type="button"
            onClick={handlePrintDashboard}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-pblue-600 rounded-lg hover:bg-pblue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            พิมพ์สรุป Dashboard
          </button>
        </div>
      </div>

      {/* Daily Patient Statistics Split: Elective vs Emergency (Topmost section) */}
      <DailyScheduleStatsSection
        recordsBeforeMonthAndSchedule={baseFilteredBeforeMonth}
        cancelledRecords={cancelledScopedBeforeMonth}
        activeMonth={monthFilter}
        scheduleFilter={scheduleFilter}
        onSelectScheduleFilter={setScheduleFilter}
        onSelectRecord={onSelectRecord}
        isCollapsed={Boolean(collapsedSections.daily)}
        onToggleCollapse={() => toggleCollapsedSection('daily')}
      />

      {/* KPI Row — 6 Soft Pastel-Tinted Cards (Sky Blue, Butter Yellow, Old Rose, Mint Green, Blossom Pink, Warm Cream) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-pblue-50/80 border border-pblue-200 rounded-xl p-4">
          <div className="flex items-center justify-between gap-1 text-xs font-medium text-pblue-800/85">
            <span>จำนวนผู้ป่วยประเมินทั้งหมด</span>
            {scheduleFilter !== 'ALL' && (
              <span className="px-1.5 py-0.5 rounded bg-white/80 border border-pblue-200 text-[10px] font-semibold">
                {scheduleFilter === 'elective' ? 'Elective' : 'Emergency'}
              </span>
            )}
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-pblue-800">
            {stats.total}
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() =>
                setScheduleFilter((prev) => (prev === 'elective' ? 'ALL' : 'elective'))
              }
              className="hover:underline text-pblue-800 font-medium"
              title="คลิกเพื่อกรองเฉพาะ Elective"
            >
              Elective: {stats.electiveCount}
            </button>
            <span>·</span>
            <button
              type="button"
              onClick={() =>
                setScheduleFilter((prev) => (prev === 'emergency' ? 'ALL' : 'emergency'))
              }
              className="hover:underline text-prose-800 font-medium"
              title="คลิกเพื่อกรองเฉพาะ Emergency"
            >
              Emergency (E): {stats.emergencyCount} ราย
            </button>
          </div>
        </div>

        <div className="bg-pyellow-50/90 border border-pyellow-200 rounded-xl p-4">
          <div className="text-xs font-medium text-pyellow-800/90">กลุ่มเสี่ยงสูง (ASA III–VI)</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-pyellow-800">
            {stats.highRiskAsa}
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            {stats.total > 0 ? Math.round((stats.highRiskAsa / stats.total) * 100) : 0}% ของผู้ป่วย
          </div>
        </div>

        <div className="bg-prose-50/90 border border-prose-200 rounded-xl p-4">
          <div className="text-xs font-medium text-prose-800/90">Expected Difficult Airway</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-prose-800">
            {stats.difficultAirway}
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            ควรเตรียม Video laryngoscope
          </div>
        </div>

        <div className="bg-pgreen-50/85 border border-pgreen-200 rounded-xl p-4">
          <div className="text-xs font-medium text-pgreen-800/90">Post-Op &amp; Complication</div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold font-mono tabular-nums text-pgreen-800">
              {stats.postOpDone}
              <span className="text-sm font-normal text-slate-500"> / {stats.postOpTargetCount}</span>
            </span>
            {stats.postOpTargetCount > 0 && (
              <span className="text-xs font-semibold font-mono tabular-nums text-pgreen-800/85">
                ({stats.postOpPct % 1 === 0 ? stats.postOpPct.toFixed(0) : stats.postOpPct.toFixed(1)}%)
              </span>
            )}
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            รอเยี่ยมหลังผ่าตัด: {stats.postOpPending} · แทรกซ้อน: {stats.complications}
            {stats.postOpExcludedCount > 0 && (
              <span className="text-slate-500"> · ไม่นับเลื่อน/รอผ่าตัด {stats.postOpExcludedCount}</span>
            )}
          </div>
        </div>

        <div className="bg-ppink-50/90 border border-ppink-200 rounded-xl p-4">
          <div className="text-xs font-medium text-ppink-800/90">การจองเลือดรวม (Units)</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-ppink-800">
            {stats.prcUnits + stats.lprcUnits + stats.ffpUnits + stats.pltUnits + stats.cryoUnits}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-600">
            PRC {stats.prcUnits} · LPRC {stats.lprcUnits} · FFP {stats.ffpUnits} · Plt {stats.pltUnits} · Cryo {stats.cryoUnits}
          </div>
        </div>

        <div className="bg-gradient-to-br from-pyellow-50/85 to-prose-50/75 border border-pyellow-200 rounded-xl p-4">
          <div className="text-xs font-medium text-prose-800/90">เลื่อนผ่าตัด / ยกเลิกผ่าตัด</div>
          <div className="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-2xl font-bold text-pyellow-800">
              {stats.postponementSummary.totalPostponed}
            </span>
            <span className="text-sm text-slate-400">/</span>
            <span className="text-2xl font-bold text-rose-700">
              {cancellationSummary.totalCancelled}
            </span>
            <span className="text-xs text-slate-500">ราย</span>
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            เลื่อน {stats.postponementSummary.ratePct}% · ไม่ได้เยี่ยม Pre{' '}
            {stats.preOpDraftSummary.notVisitedCount} · ร่าง {stats.preOpDraftSummary.totalDrafts}
          </div>
        </div>
      </div>

      {/* Anesthesia Nursing Standards KPI 2569 (Auto-pulled from Complications & Pre/Post-op records) */}
      <AnesthesiaKpiSection
        activeRecords={filtered}
        cancelledRecords={cancellationSummary.cancelledRecords}
        allYearsActiveRecords={scopedActiveBeforeMonth}
        allYearsCancelledRecords={cancelledScopedBeforeMonth}
        monthFilter={monthFilter}
        onSelectRecord={onSelectRecord}
        onSelectRecordPostOp={onSelectRecordPostOp}
        isCollapsed={Boolean(collapsedSections.kpi)}
        onToggleCollapse={() => toggleCollapsedSection('kpi')}
      />

      {/* Monthly Dashboard Summary (Chart + Monthly Table) */}
      <div className="bg-white border border-pborder rounded-xl p-5 space-y-4">
        <div
          className={`flex flex-wrap items-start justify-between gap-2 ${
            collapsedSections.monthly ? '' : 'pb-3 border-b border-slate-100'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <div className="p-2 rounded-lg bg-pblue-50 border border-pblue-100 text-pblue-700 shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#243040]">
                สรุปข้อมูลแดชบอร์ดรายเดือน (Monthly Summary)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {collapsedSections.monthly ? (
                  <span className="font-mono tabular-nums text-slate-600">
                    รวม {monthlySummaryRows.length} เดือน ·{' '}
                    <strong className="text-[#243040]">{stats.total}</strong> ราย ·{' '}
                    <span className="text-pblue-800 font-semibold">
                      Elective {stats.electiveCount}
                    </span>{' '}
                    ·{' '}
                    <span className="text-prose-800 font-semibold">
                      Emergency {stats.emergencyCount}
                    </span>
                  </span>
                ) : (
                  'สรุปจำนวนผู้ป่วย Elective / Emergency · อัตราเยี่ยม Pre-op & Post-op · กลุ่มเสี่ยง · ภาวะแทรกซ้อน · เลื่อนผ่าตัด และเวลาเฉลี่ยรายเดือน'
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-slate-600">
            <span>
              {monthFilter === 'ALL'
                ? `รวม ${monthlySummaryRows.length} เดือน`
                : `กำลังแสดง: ${formatThaiMonthYearLabel(monthFilter).fullLabel}`}
            </span>
            {!collapsedSections.monthly && (
              <button
                type="button"
                onClick={toggleAllMonthlyCards}
                className={`no-print font-sans inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  areAllMonthlyCardsOpen
                    ? 'bg-pblue-50 border-pblue-300 text-pblue-800'
                    : 'bg-slate-50 border-pborder text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                {areAllMonthlyCardsOpen
                  ? 'ซ่อนตารางรายเดือนในการ์ดย่อย'
                  : 'เปิดตารางรายเดือนทุกหัวข้อด้านล่าง'}
              </button>
            )}
            <button
              type="button"
              onClick={() => toggleCollapsedSection('monthly')}
              aria-expanded={!collapsedSections.monthly}
              className="no-print font-sans inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-pborder bg-slate-50 hover:bg-slate-100 text-xs font-medium text-[#243040] transition-colors whitespace-nowrap shrink-0"
            >
              {collapsedSections.monthly ? (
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

        {!collapsedSections.monthly && (
          <>
            <MonthlyDashboardSummaryChart
              rows={monthlySummaryRows}
              activeMonth={monthFilter}
              onSelectMonth={setMonthFilter}
            />

            <MonthlyAllTopicsPanel
              dataset={monthlyTopicsDataset}
              activeMonth={monthFilter}
              onSelectMonth={setMonthFilter}
            />
          </>
        )}
      </div>

      {/* Monthly Anesthesia Workload & Productivity */}
      <MonthlyProductivitySection
        recordsBeforeMonth={scopedActiveBeforeMonth}
        activeMonth={monthFilter}
        onSelectMonth={setMonthFilter}
        isCollapsed={Boolean(collapsedSections.productivity)}
        onToggleCollapse={() => toggleCollapsedSection('productivity')}
      />

      {/* Pre-op Forms Split: Elective vs Emergency */}
      <div className="bg-white border border-pborder rounded-xl p-5 space-y-4">
        <div
          className={`flex flex-wrap items-start justify-between gap-2 ${
            collapsedSections.schedule_split ? '' : 'pb-3 border-b border-slate-100'
          }`}
        >
          <div>
            <h3 className="text-sm font-semibold text-[#243040]">
              สรุปใบเยี่ยม Pre-op แยกประเภทผ่าตัด (Elective vs Emergency)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {collapsedSections.schedule_split ? (
                <span className="font-mono tabular-nums text-slate-600">
                  รวม <strong className="text-[#243040]">{scheduleSplit.total}</strong> ใบ ·{' '}
                  <span className="text-pblue-800 font-semibold">
                    Elective {scheduleSplit.elective.total} ({scheduleSplit.electiveSharePct.toFixed(1)}%)
                  </span>{' '}
                  ·{' '}
                  <span className="text-prose-800 font-semibold">
                    Emergency {scheduleSplit.emergency.total} ({scheduleSplit.emergencySharePct.toFixed(1)}%)
                  </span>
                </span>
              ) : (
                'เปรียบเทียบสัดส่วนใบ Pre-op สถานะการเยี่ยม ความเสี่ยง (ASA III–VI / DA) และการเยี่ยม Post-op · คลิกการ์ดเพื่อกรองดูข้อมูลทั้งแดชบอร์ด'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono tabular-nums text-slate-600">
              รวม <strong className="text-[#243040]">{scheduleSplit.total}</strong> ใบ
            </span>
            {scheduleFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setScheduleFilter('ALL')}
                className="no-print px-2.5 py-1 rounded-md border border-pborder bg-slate-50 hover:bg-slate-100 text-xs font-medium text-[#243040] transition-colors whitespace-nowrap"
              >
                แสดงทุกเคส
              </button>
            )}
            {!collapsedSections.schedule_split && (
              <MonthlyToggleButton
                isOpen={Boolean(openMonthlyCards.schedule_split)}
                onToggle={() => toggleMonthlyCard('schedule_split')}
              />
            )}
            <button
              type="button"
              onClick={() => toggleCollapsedSection('schedule_split')}
              aria-expanded={!collapsedSections.schedule_split}
              className="no-print inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-pborder bg-slate-50 hover:bg-slate-100 text-xs font-medium text-[#243040] transition-colors whitespace-nowrap shrink-0"
            >
              {collapsedSections.schedule_split ? (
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

        {!collapsedSections.schedule_split && (
          <>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          <div className="lg:col-span-5">
            <DonutChart
              segments={scheduleSplit.segments}
              total={scheduleSplit.total}
              centerLabel="ใบ Pre-op ทั้งหมด"
            />
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {(
              [
                {
                  key: 'elective' as const,
                  title: 'Elective (ผ่าตัดตามตาราง)',
                  data: scheduleSplit.elective,
                  sharePct: scheduleSplit.electiveSharePct,
                  cardBg: 'bg-pblue-50/60',
                  borderCls: 'border-pblue-200',
                  activeRing: 'ring-2 ring-pblue-400 border-pblue-400 bg-pblue-50/90',
                  titleText: 'text-pblue-900',
                  badgeCls: 'bg-white border-pblue-200 text-pblue-800',
                  barColor: 'bg-pblue-500',
                  trackBg: 'bg-pblue-100',
                },
                {
                  key: 'emergency' as const,
                  title: 'Emergency (E / ฉุกเฉิน)',
                  data: scheduleSplit.emergency,
                  sharePct: scheduleSplit.emergencySharePct,
                  cardBg: 'bg-prose-50/60',
                  borderCls: 'border-prose-200',
                  activeRing: 'ring-2 ring-prose-400 border-prose-400 bg-prose-50/90',
                  titleText: 'text-prose-900',
                  badgeCls: 'bg-white border-prose-200 text-prose-800',
                  barColor: 'bg-prose-500',
                  trackBg: 'bg-prose-100',
                },
              ] as const
            ).map((grp) => {
              const isSelected = scheduleFilter === grp.key;
              return (
                <button
                  key={grp.key}
                  type="button"
                  onClick={() =>
                    setScheduleFilter((prev) => (prev === grp.key ? 'ALL' : grp.key))
                  }
                  className={`text-left rounded-xl border p-4 space-y-3 transition-all cursor-pointer ${
                    isSelected
                      ? grp.activeRing
                      : `${grp.cardBg} ${grp.borderCls} hover:brightness-[0.98]`
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className={`text-xs font-bold ${grp.titleText}`}>{grp.title}</div>
                      <div className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums">
                        <span className={`text-2xl font-bold ${grp.titleText}`}>
                          {grp.data.total}
                        </span>
                        <span className="text-xs text-slate-600">
                          ใบ ({grp.sharePct.toFixed(1)}%)
                        </span>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${grp.badgeCls}`}
                    >
                      {isSelected ? 'กำลังกรองอยู่ ✓' : 'คลิกกรองกลุ่มนี้'}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className="font-sans font-medium text-slate-700">
                        เยี่ยม Pre-op แล้ว
                      </span>
                      <span className="font-semibold text-[#243040]">
                        {grp.data.preOpVisited}/{grp.data.total} ({grp.data.preOpPct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className={`h-1.5 rounded-full overflow-hidden ${grp.trackBg}`}>
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${grp.barColor}`}
                        style={{ width: `${Math.min(100, grp.data.preOpPct)}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600 tabular-nums pt-0.5">
                      <span>รอเยี่ยม: {grp.data.preOpPending}</span>
                      <span>ไม่ได้เยี่ยม: {grp.data.preOpNotVisited}</span>
                      <span>เลื่อน: {grp.data.postponed}</span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-200/70 grid grid-cols-3 gap-2 text-[11px] tabular-nums">
                    <div>
                      <div className="text-slate-500">Post-op</div>
                      <div className="font-mono font-semibold text-pgreen-800">
                        {grp.data.postOpDone}/{grp.data.postOpTarget}
                        {grp.data.postOpTarget > 0
                          ? ` (${grp.data.postOpPct.toFixed(0)}%)`
                          : ''}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">ASA III–VI</div>
                      <div className="font-mono font-semibold text-[#243040]">
                        {grp.data.highRiskAsa} ราย
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">DA / Comp</div>
                      <div className="font-mono font-semibold text-[#243040]">
                        {grp.data.difficultAirway} / {grp.data.complications}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
        {openMonthlyCards.schedule_split && (
          <InlineMonthlyTopicDrawer
            topic="schedule_split"
            dataset={monthlyTopicsDataset}
            activeMonth={monthFilter}
            onSelectMonth={setMonthFilter}
          />
        )}
          </>
        )}
      </div>

      {/* Surgery Postponement & Pre-op Draft / Not-Visited Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* LEFT: Surgery Postponements Summary */}
        <div className="bg-white border border-pyellow-200/80 rounded-xl p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-pyellow-100">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                สรุปการเลื่อนวันผ่าตัด (Surgery Postponement)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                เก็บข้อมูลเหตุผลการเลื่อนผ่าตัด เช่น ไม่มีเลือด, พบ PE, หายใจเหนื่อย, Investigation / Consult เพิ่ม · คลิกเพื่อกรองรายชื่อ
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setPostponementFilter((prev) =>
                    prev === 'ALL_POSTPONED' ? null : 'ALL_POSTPONED',
                  )
                }
                className={`text-xs font-mono tabular-nums px-2 py-1 rounded-md border transition-colors whitespace-nowrap ${
                  postponementFilter === 'ALL_POSTPONED'
                    ? 'bg-amber-100 border-amber-400 text-amber-950 font-semibold'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {stats.postponementSummary.totalPostponed} ราย ({stats.postponementSummary.ratePct}%)
              </button>
              {postponementFilter && (
                <button
                  type="button"
                  onClick={() => setPostponementFilter(null)}
                  className="no-print text-xs font-medium text-amber-800 hover:underline whitespace-nowrap"
                >
                  ล้างกรอง
                </button>
              )}
              <MonthlyToggleButton
                isOpen={Boolean(openMonthlyCards.postponement)}
                onToggle={() => toggleMonthlyCard('postponement')}
              />
            </div>
          </div>

          {stats.postponementSummary.totalPostponed === 0 ? (
            <div className="py-8 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50 space-y-1">
              <p className="text-xs font-medium text-slate-700">
                ยังไม่มีรายการเลื่อนวันผ่าตัดในช่วงข้อมูลที่เลือก
              </p>
              <p className="text-[11px] text-slate-500">
                ติ๊กช่อง &ldquo;เลื่อนวันผ่าตัด&rdquo; ในแบบฟอร์ม Pre-op พร้อมระบุเหตุผลเพื่อเก็บสถิติที่นี่
              </p>
            </div>
          ) : (
            <>
              <SurgeryPostponementChart
                reasons={stats.postponementSummary.rankedReasons}
                totalBase={stats.postponementSummary.totalBase}
                totalPostponed={stats.postponementSummary.totalPostponed}
                ratePct={stats.postponementSummary.ratePct}
                selectedReasonKey={postponementFilter}
                onSelectReason={(key) =>
                  setPostponementFilter(key as ActivePostponementFilter | null)
                }
              />

              <div className="border-t border-slate-100 pt-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                  <span>รายชื่อผู้ป่วยที่เลื่อนผ่าตัด (คลิกเพื่อเปิดดู/แก้ไข)</span>
                  {stats.postponementSummary.postponedRecords.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setShowAllPostponedList((prev) => !prev)}
                      className="no-print text-blue-800 hover:underline font-medium"
                    >
                      {showAllPostponedList
                        ? 'แสดง 5 รายการแรก'
                        : `ดูทั้งหมด (${stats.postponementSummary.postponedRecords.length} ราย)`}
                    </button>
                  )}
                </div>
                <div className="divide-y divide-slate-100 max-h-52 overflow-y-auto pr-1">
                  {(showAllPostponedList
                    ? stats.postponementSummary.postponedRecords
                    : stats.postponementSummary.postponedRecords.slice(0, 5)
                  ).map((rec) => {
                    const sp = rec.formData?.surgeryPostponement;
                    const reasonStr = formatPostponementReasons(sp, true);
                    return (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => onSelectRecord(rec)}
                        className="w-full py-2 px-2 -mx-2 rounded-md text-left hover:bg-amber-50/60 transition-colors flex flex-wrap items-baseline justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-mono tabular-nums text-slate-500 mr-1.5">
                            {rec.hn || '—'}
                          </span>
                          <span className="font-semibold text-slate-900">{rec.patientName}</span>
                          {reasonStr && (
                            <div className="text-[11px] text-amber-900 truncate mt-0.5">
                              {reasonStr}
                            </div>
                          )}
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap shrink-0">
                          {sp?.originalDateOfOperation
                            ? formatThaiDateBE(sp.originalDateOfOperation)
                            : formatThaiDateBE(rec.dateOfOperation) || '—'}
                          {' → '}
                          <strong className="text-amber-900">
                            {sp?.postponedToDate ? formatThaiDateBE(sp.postponedToDate) : 'รอระบุวัน'}
                          </strong>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              </>
          )}
          {openMonthlyCards.postponement && (
            <InlineMonthlyTopicDrawer
              topic="postponement"
              dataset={monthlyTopicsDataset}
              activeMonth={monthFilter}
              onSelectMonth={setMonthFilter}
            />
          )}
        </div>

        {/* RIGHT: Pre-op Draft / Not-Visited Summary */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                ใบเยี่ยม Pre-op ฉบับร่าง / ไม่ได้เยี่ยมผู้ป่วย
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                ติดตามใบเยี่ยม Pre-op ฉบับร่างและเหตุผลที่ไม่ได้เยี่ยม เช่น ผู้ป่วยไม่มาตามนัด ยกเลิกผ่าตัด อื่นๆ · คลิกเพื่อกรองรายชื่อ
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setNotVisitedFilter((prev) =>
                    prev === 'ALL_NOT_VISITED' ? null : 'ALL_NOT_VISITED',
                  )
                }
                className={`text-xs font-mono tabular-nums px-2 py-1 rounded-md border transition-colors whitespace-nowrap ${
                  notVisitedFilter === 'ALL_NOT_VISITED'
                    ? 'bg-rose-100 border-rose-400 text-rose-950 font-semibold'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                ไม่ได้เยี่ยม {stats.preOpDraftSummary.notVisitedCount} · ร่าง{' '}
                {stats.preOpDraftSummary.totalDrafts}
              </button>
              {notVisitedFilter && (
                <button
                  type="button"
                  onClick={() => setNotVisitedFilter(null)}
                  className="no-print text-xs font-medium text-rose-800 hover:underline whitespace-nowrap"
                >
                  ล้างกรอง
                </button>
              )}
              <MonthlyToggleButton
                isOpen={Boolean(openMonthlyCards.not_visited)}
                onToggle={() => toggleMonthlyCard('not_visited')}
              />
            </div>
          </div>

          {stats.preOpDraftSummary.totalDrafts === 0 &&
          stats.preOpDraftSummary.notVisitedCount === 0 ? (
            <div className="py-8 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50 space-y-1">
              <p className="text-xs font-medium text-slate-700">
                ไม่มีใบเยี่ยม Pre-op ฉบับร่างหรือเคสที่ไม่ได้เยี่ยมในช่วงข้อมูลนี้
              </p>
              <p className="text-[11px] text-slate-500">
                หากไม่ได้เยี่ยมผู้ป่วย ให้ติ๊ก &ldquo;ใบเยี่ยม Pre-op ฉบับร่าง (ไม่ได้เยี่ยม)&rdquo; และระบุเหตุผลในแบบฟอร์ม
              </p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-100">
                {(() => {
                  const maxReason = Math.max(
                    1,
                    ...stats.preOpDraftSummary.rankedReasons.map((r) => r.count),
                  );
                  const denom = Math.max(
                    1,
                    stats.preOpDraftSummary.totalDrafts,
                    stats.preOpDraftSummary.notVisitedCount,
                  );
                  return stats.preOpDraftSummary.rankedReasons.map((item, idx) => {
                    const barPct = Math.round((item.count / maxReason) * 100);
                    const isSelected = notVisitedFilter === item.key;
                    const sharePct = Math.round((item.count / denom) * 100);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() =>
                          setNotVisitedFilter(isSelected ? null : item.key)
                        }
                        className={`w-full py-2 px-2 -mx-2 rounded-lg text-left grid grid-cols-[minmax(0,1fr)_88px_74px] items-center gap-3 text-xs transition-colors ${
                          isSelected
                            ? 'bg-rose-50 text-rose-950'
                            : 'hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-slate-400 shrink-0">
                              {idx + 1}.
                            </span>
                            <span className="font-medium truncate">{item.label}</span>
                          </div>
                          {item.sampleDetails.length > 0 && (
                            <div className="text-[11px] text-slate-500 truncate pl-4 mt-0.5">
                              {item.sampleDetails.join(', ')}
                            </div>
                          )}
                        </div>
                        <div className="h-2 bg-ppink-50 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              isSelected
                                ? 'bg-prose-600'
                                : item.key === UNSPECIFIED_REASON_KEY
                                ? 'bg-slate-300'
                                : 'bg-ppink-400'
                            }`}
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                        <span className="text-right font-mono tabular-nums font-semibold text-[#243040] whitespace-nowrap">
                          {item.count} ราย ({sharePct}%)
                        </span>
                      </button>
                    );
                  });
                })()}
              </div>

              <div className="border-t border-slate-100 pt-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                  <span>รายชื่อเคสฉบับร่าง / ไม่ได้เยี่ยม Pre-op (คลิกเพื่อเปิดกรอก/ระบุเหตุผล)</span>
                  {stats.preOpDraftSummary.displayList.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setShowAllNotVisitedList((prev) => !prev)}
                      className="no-print text-blue-800 hover:underline font-medium"
                    >
                      {showAllNotVisitedList
                        ? 'แสดง 5 รายการแรก'
                        : `ดูทั้งหมด (${stats.preOpDraftSummary.displayList.length} ราย)`}
                    </button>
                  )}
                </div>
                <div className="divide-y divide-slate-100 max-h-52 overflow-y-auto pr-1">
                  {(showAllNotVisitedList
                    ? stats.preOpDraftSummary.displayList
                    : stats.preOpDraftSummary.displayList.slice(0, 5)
                  ).map((rec) => {
                    const nv = rec.formData?.preOpNotVisited;
                    const reasonStr = formatPreOpNotVisitedReasons(nv, true);
                    return (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => onSelectRecord(rec)}
                        className="w-full py-2 px-2 -mx-2 rounded-md text-left hover:bg-rose-50/60 transition-colors flex flex-wrap items-baseline justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-mono tabular-nums text-slate-500 mr-1.5">
                            {rec.hn || '—'}
                          </span>
                          <span className="font-semibold text-slate-900">{rec.patientName}</span>
                          <div
                            className={`text-[11px] truncate mt-0.5 ${
                              nv?.isNotVisited ? 'text-rose-800' : 'text-slate-500'
                            }`}
                          >
                            {nv?.isNotVisited
                              ? reasonStr || 'ไม่ได้เยี่ยม Pre-op (ยังไม่ระบุเหตุผล)'
                              : 'ฉบับร่าง (รอเยี่ยม Pre-op)'}
                          </div>
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap shrink-0">
                          {rec.dateOfOperation
                            ? formatThaiDateBE(rec.dateOfOperation)
                            : 'ไม่ระบุวันผ่าตัด'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
          {openMonthlyCards.not_visited && (
            <InlineMonthlyTopicDrawer
              topic="not_visited"
              dataset={monthlyTopicsDataset}
              activeMonth={monthFilter}
              onSelectMonth={setMonthFilter}
            />
          )}
        </div>
      </div>

      {/* Dedicated Surgery Cancellation Total Section (Strictly isolated from procedure & clinical counts) */}
      <div className="bg-white border border-rose-200/90 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-rose-100">
          <div className="flex items-start gap-2.5">
            <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 shrink-0">
              <Ban className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-rose-950">
                สรุปยอดยกเลิกผ่าตัด (Surgery Cancellation)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                เก็บเป็นยอดยกเลิกผ่าตัดเท่านั้น — <strong className="text-rose-800">ไม่นำไปนับรวม</strong>ในจำนวนหัตถการ สถิติวิสัญญี หรือตัวหารการเยี่ยม Post-op
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 font-mono tabular-nums shrink-0">
              <span className="text-xs font-sans font-medium text-rose-800">ยอดยกเลิกผ่าตัดรวม</span>
              <span className="text-lg font-bold text-rose-700">
                {cancellationSummary.totalCancelled}
              </span>
              <span className="text-xs font-sans text-rose-800">ราย</span>
            </div>
            {cancelledReasonFilter && (
              <button
                type="button"
                onClick={() => setCancelledReasonFilter(null)}
                className="no-print text-xs font-medium text-rose-800 hover:underline whitespace-nowrap"
              >
                ล้างกรอง
              </button>
            )}
            <MonthlyToggleButton
              isOpen={Boolean(openMonthlyCards.cancellation)}
              onToggle={() => toggleMonthlyCard('cancellation')}
            />
          </div>
        </div>

        {cancellationSummary.totalCancelled === 0 ? (
          <div className="py-6 px-4 text-center border border-dashed border-rose-200/70 rounded-lg bg-rose-50/30 space-y-1">
            <p className="text-xs font-medium text-slate-700">
              ยังไม่มีรายการยกเลิกผ่าตัดในช่วงข้อมูลที่เลือก
            </p>
            <p className="text-[11px] text-slate-500">
              หากผู้ป่วยยกเลิกผ่าตัด ให้ติ๊กช่อง &ldquo;ยกเลิกผ่าตัด&rdquo; ในแบบฟอร์ม Pre-op ระบบจะแยกนับเฉพาะยอดยกเลิกที่นี่โดยอัตโนมัติ
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Interactive Reason Chart (Bar + Donut) */}
            <div className="lg:col-span-7">
              <SurgeryCancellationChart
                reasons={cancellationSummary.rankedReasons}
                totalCancelled={cancellationSummary.totalCancelled}
                selectedReasonKey={cancelledReasonFilter}
                onSelectReason={setCancelledReasonFilter}
              />
            </div>

            {/* Cancelled Cases List */}
            <div className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-slate-100 pt-3 lg:pt-0 lg:pl-5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-600">
                <span className="min-w-0 truncate">
                  {cancellationSummary.activeReasonLabel
                    ? `เฉพาะ: ${cancellationSummary.activeReasonLabel} (${cancellationSummary.filteredCancelledRecords.length})`
                    : `รายชื่อผู้ป่วยที่ยกเลิกผ่าตัด (${cancellationSummary.filteredCancelledRecords.length} ราย)`}
                </span>
                {cancellationSummary.filteredCancelledRecords.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllCancelledList((prev) => !prev)}
                    className="no-print text-blue-800 hover:underline font-medium whitespace-nowrap shrink-0"
                  >
                    {showAllCancelledList
                      ? 'แสดง 5 รายการแรก'
                      : `ดูทั้งหมด (${cancellationSummary.filteredCancelledRecords.length} ราย)`}
                  </button>
                )}
              </div>
              {cancellationSummary.filteredCancelledRecords.length === 0 ? (
                <div className="py-5 text-center text-xs text-slate-500">
                  ไม่พบรายชื่อในเหตุผลที่เลือก
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto pr-1">
                  {(showAllCancelledList
                    ? cancellationSummary.filteredCancelledRecords
                    : cancellationSummary.filteredCancelledRecords.slice(0, 5)
                  ).map((rec) => {
                    const sp = rec.formData?.surgeryPostponement;
                    const reasonStr = formatCancellationReasons(sp, true);
                    return (
                      <button
                        key={`cancelled-rec-${rec.id}`}
                        type="button"
                        onClick={() => onSelectRecord(rec)}
                        className="w-full py-2 px-2 -mx-2 rounded-md text-left hover:bg-rose-50/70 transition-colors flex flex-wrap items-baseline justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-mono tabular-nums text-slate-500 mr-1.5">
                            {rec.hn || '—'}
                          </span>
                          <span className="font-semibold text-slate-900">{rec.patientName}</span>
                          {rec.ward?.trim() && (
                            <span className="ml-1.5 text-[11px] text-slate-500">
                              ({rec.ward.trim()})
                            </span>
                          )}
                          <div className="text-[11px] text-rose-800 truncate mt-0.5">
                            {reasonStr || 'ยกเลิกผ่าตัด (ยังไม่ระบุเหตุผล)'}
                          </div>
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap shrink-0">
                          {rec.dateOfOperation
                            ? formatThaiDateBE(rec.dateOfOperation)
                            : 'ไม่ระบุวันผ่าตัด'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
        {openMonthlyCards.cancellation && (
          <InlineMonthlyTopicDrawer
            topic="cancellation"
            dataset={monthlyTopicsDataset}
            activeMonth={monthFilter}
            onSelectMonth={setMonthFilter}
          />
        )}
      </div>

      {/* Daily & Monthly Pre-op / Post-op Visit Completeness Tracker */}
      <VisitCoverageSection
        records={filtered}
        onSelectRecord={onSelectRecord}
        onSelectRecordPostOp={onSelectRecordPostOp}
        isCollapsed={Boolean(collapsedSections.visit_coverage)}
        onToggleCollapse={() => toggleCollapsedSection('visit_coverage')}
      />

      {/* ASA I-VI (Elective vs Emergency) & Anesthetic Technique (1. GA & GA+RA · 2. RA & RA+PNB · 3. PNB · 4. MAC) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <AsaElectiveEmergencyChart
          rows={stats.asaSplitRows}
          totalCases={stats.total}
          totalElective={stats.electiveCount}
          totalEmergency={stats.emergencyCount}
          activeAsaFilter={asaFilter}
          onSelectAsa={setAsaFilter}
          headerAction={
            <MonthlyToggleButton
              isOpen={Boolean(openMonthlyCards.asa)}
              onToggle={() => toggleMonthlyCard('asa')}
            />
          }
          footerSlot={
            openMonthlyCards.asa ? (
              <InlineMonthlyTopicDrawer
                topic="asa"
                dataset={monthlyTopicsDataset}
                activeMonth={monthFilter}
                onSelectMonth={setMonthFilter}
              />
            ) : undefined
          }
        />

        {/* Anesthetic Plan Breakdown (1. GA · 2. GA+RA · 3. RA & RA+PNB · 4. PNB · 5. MAC + Sub-methods) */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                ยอดผู้ป่วยแยกตามเทคนิคระงับความรู้สึก
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                1. GA · 2. GA+RA · 3. RA &amp; RA+PNB · 4. PNB · 5. MAC
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                {stats.total} ราย
              </span>
              <MonthlyToggleButton
                isOpen={Boolean(openMonthlyCards.anesthesia_tech)}
                onToggle={() => toggleMonthlyCard('anesthesia_tech')}
              />
            </div>
          </div>

          <DonutChart
            segments={stats.anesthesiaDonutSegments}
            total={stats.total}
            centerLabel="ผู้ป่วยทั้งหมด"
          />

          <div className="border-t border-slate-100 pt-3.5 space-y-2">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              รายละเอียดเทคนิคย่อย (นับรวมทุกวิธีที่เลือก)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2">
              {[
                { label: 'GA — Intubation', count: stats.planCounts.GA_Intubation, color: 'bg-pblue-600' },
                { label: 'GA — LMA', count: stats.planCounts.GA_LMA, color: 'bg-pblue-400' },
                { label: 'GA — TIVA / Mask', count: stats.planCounts.GA_TIVA_Mask, color: 'bg-pblue-300' },
                { label: 'RA — Spinal block', count: stats.planCounts.RA_Spinal, color: 'bg-pgreen-400' },
                { label: 'RA — Epidural', count: stats.planCounts.RA_Epidural, color: 'bg-pgreen-300' },
                { label: 'PNB — Nerve block', count: stats.planCounts.PNB_NerveBlock, color: 'bg-pyellow-400' },
                { label: 'MAC (Monitored Care)', count: stats.planCounts.MAC, color: 'bg-ppink-400' },
              ].map((item) => {
                const pct = Math.round((item.count / maxPlan) * 100);
                return (
                  <div
                    key={item.label}
                    className="grid grid-cols-[124px_1fr_30px] items-center gap-2 text-xs"
                  >
                    <span className="font-medium text-slate-700 truncate">{item.label}</span>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${item.color}`}
                        style={{ width: `${item.count > 0 ? Math.max(4, pct) : 0}%` }}
                      />
                    </div>
                    <span className="text-right font-mono tabular-nums font-semibold text-[#243040]">
                      {item.count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          {openMonthlyCards.anesthesia_tech && (
            <InlineMonthlyTopicDrawer
              topic="anesthesia_tech"
              dataset={monthlyTopicsDataset}
              activeMonth={monthFilter}
              onSelectMonth={setMonthFilter}
            />
          )}
        </div>
      </div>

      {/* Anesthesia Duration & Count Breakdown (1. GA & GA+RA · 2. RA & RA+PNB · 3. PNB · 4. MAC + 4 Duration Brackets) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-start gap-2.5">
            <div className="p-2 rounded-lg bg-pblue-50 border border-pblue-100 text-pblue-700 shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                จำนวนรายและระยะเวลาการระงับความรู้สึกเฉลี่ย (1. GA &amp; GA+RA · 2. RA &amp; RA+PNB · 3. PNB · 4. MAC)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                แยกช่วงเวลาระงับความรู้สึก {'<'} 1.5 ชั่วโมง · 1.5–2.5 ชั่วโมง · 2.5–3.5 ชั่วโมง · {'>'} 3.5 ชั่วโมง พร้อมกราฟเปรียบเทียบ
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
            <span>
              บันทึกเวลาทั้งหมด:{' '}
              <strong className="text-slate-900">
                {stats.anesthesiaDurationStats.overallTimedCases}
              </strong>{' '}
              / {stats.total} ราย
            </span>
            {stats.anesthesiaDurationStats.overallAvgMinutes !== null && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span>
                  เฉลี่ยรวมทุกเทคนิค:{' '}
                  <strong className="text-pblue-800">
                    {formatAnesthesiaDuration(stats.anesthesiaDurationStats.overallAvgMinutes)}
                  </strong>{' '}
                  <span className="text-slate-500">
                    ({stats.anesthesiaDurationStats.overallAvgMinutes} นาที)
                  </span>
                </span>
              </>
            )}
            <MonthlyToggleButton
              isOpen={Boolean(openMonthlyCards.anesthesia_duration)}
              onToggle={() => toggleMonthlyCard('anesthesia_duration')}
            />
          </div>
        </div>

        <AnesthesiaDurationBreakdownChart
          groups={stats.anesthesiaDurationStats.groups}
          overallTimedCases={stats.anesthesiaDurationStats.overallTimedCases}
          overallAvgMinutes={stats.anesthesiaDurationStats.overallAvgMinutes}
          totalCases={stats.total}
        />

        {openMonthlyCards.anesthesia_duration && (
          <InlineMonthlyTopicDrawer
            topic="anesthesia_duration"
            dataset={monthlyTopicsDataset}
            activeMonth={monthFilter}
            onSelectMonth={setMonthFilter}
          />
        )}
      </div>

      {/* Patient Demographics Row (Age Brackets & Gender) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Age Distribution: <=1, 1-12, 12-64, >=65 */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                สัดส่วนผู้ป่วยแยกตามกลุ่มอายุ
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                แบ่งช่วง ≤ 1 ปี · 1–12 ปี · 12–64 ปี · ≥ 65 ปี
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                {stats.total} ราย
              </span>
              <MonthlyToggleButton
                isOpen={Boolean(openMonthlyCards.age)}
                onToggle={() => toggleMonthlyCard('age')}
              />
            </div>
          </div>
          <AgeBracketChart
            brackets={stats.ageBrackets}
            unspecifiedCount={stats.ageUnspecified}
            total={stats.total}
          />
          {openMonthlyCards.age && (
            <InlineMonthlyTopicDrawer
              topic="age"
              dataset={monthlyTopicsDataset}
              activeMonth={monthFilter}
              onSelectMonth={setMonthFilter}
            />
          )}
        </div>

        {/* Gender Distribution: Male / Female */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                สัดส่วนผู้ป่วยแยกตามเพศ (ชาย / หญิง)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                อ่านจากช่องเพศหรือคำนำหน้าชื่อผู้ป่วยอัตโนมัติ
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                {stats.total} ราย
              </span>
              <MonthlyToggleButton
                isOpen={Boolean(openMonthlyCards.gender)}
                onToggle={() => toggleMonthlyCard('gender')}
              />
            </div>
          </div>
          <DonutChart
            segments={stats.genderSegments}
            total={stats.total}
            centerLabel="ผู้ป่วยทั้งหมด"
          />
          {openMonthlyCards.gender && (
            <InlineMonthlyTopicDrawer
              topic="gender"
              dataset={monthlyTopicsDataset}
              activeMonth={monthFilter}
              onSelectMonth={setMonthFilter}
            />
          )}
        </div>
      </div>

      {/* Comorbidities & Problem List Grouped by International Organ Systems (ASA Standard) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              โรคประจำตัวและปัจจัยเสี่ยงทางคลินิก — แยกตามระบบมาตรฐานวิสัญญีสากล (9 ระบบ)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              รวบรวมจากโรคประจำตัวและ Problem List ตามหลัก ASA Preanesthesia Evaluation · คลิกแท่งกราฟเพื่อกรองรายชื่อผู้ป่วย
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono tabular-nums text-slate-600">
            <span>
              พบโรคประจำตัว / Problem:{' '}
              <strong className="text-slate-900">{baseOrganSummary.patientsWithAnyProblem}</strong> /{' '}
              {baseFiltered.length} ราย (
              {baseFiltered.length > 0
                ? Math.round((baseOrganSummary.patientsWithAnyProblem / baseFiltered.length) * 100)
                : 0}
              %)
            </span>
            {organSystemFilter && (
              <button
                type="button"
                onClick={() => setOrganSystemFilter(null)}
                className="no-print font-sans inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                ล้างตัวกรอง (
                {ORGAN_SYSTEMS.find((s) => s.key === organSystemFilter)?.title ?? organSystemFilter}
                )
              </button>
            )}
            <MonthlyToggleButton
              isOpen={Boolean(openMonthlyCards.organ_systems)}
              onToggle={() => toggleMonthlyCard('organ_systems')}
            />
          </div>
        </div>

        {/* Interactive 9-Organ-System Column Chart + Synchronized Breakdown */}
        <OrganSystemChart
          buckets={baseOrganSummary.buckets}
          totalPatients={baseFiltered.length}
          selectedSystem={organSystemFilter}
          onSelectSystem={setOrganSystemFilter}
        />

        {openMonthlyCards.organ_systems && (
          <InlineMonthlyTopicDrawer
            topic="organ_systems"
            dataset={monthlyTopicsDataset}
            activeMonth={monthFilter}
            onSelectMonth={setMonthFilter}
          />
        )}

        {/* Expandable 9-System Full Detail Cards */}
        <div className="no-print pt-1 flex items-center justify-between border-t border-slate-100">
          <span className="text-xs text-slate-500">
            ต้องการเปรียบเทียบรายการโรคย่อยพร้อมกันครบทั้ง 9 ระบบ?
          </span>
          <button
            type="button"
            onClick={() => setShowAllSystemCards((prev) => !prev)}
            className="text-xs font-semibold text-blue-800 hover:text-blue-900 hover:underline px-2 py-1"
          >
            {showAllSystemCards
              ? 'ซ่อนการ์ดรายละเอียดทั้ง 9 ระบบ ▲'
              : 'แสดงการ์ดรายละเอียดครบทั้ง 9 ระบบ ▼'}
          </button>
        </div>

        {showAllSystemCards && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {baseOrganSummary.buckets.map((bucket) => {
            const { meta, patientCount, conditions } = bucket;
            const pct =
              baseFiltered.length > 0
                ? Math.round((patientCount / baseFiltered.length) * 100)
                : 0;
            const isSelected = organSystemFilter === meta.key;
            const isExpanded = Boolean(expandedSystems[meta.key]);
            const visibleConditions = isExpanded ? conditions : conditions.slice(0, 5);

            return (
              <div
                key={meta.key}
                className={`rounded-xl border flex flex-col overflow-hidden transition-all ${
                  isSelected
                    ? `${meta.accentSelectedRing} bg-white shadow-sm`
                    : `${meta.accentBorder} bg-white`
                }`}
              >
                {/* Clickable System Header */}
                <button
                  type="button"
                  onClick={() =>
                    setOrganSystemFilter((prev) => (prev === meta.key ? null : meta.key))
                  }
                  className={`w-full text-left px-3.5 py-2.5 border-b ${meta.accentBorder} ${meta.accentBg} hover:brightness-[0.98] transition-all`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-white/80 border ${meta.accentBorder} ${meta.accentHeaderText} shrink-0`}
                        >
                          {meta.code}
                        </span>
                        <span className={`text-xs font-bold truncate ${meta.accentHeaderText}`}>
                          {meta.title}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {meta.thaiSubtitle}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <div className={`text-base font-bold leading-tight ${meta.accentHeaderText}`}>
                        {patientCount}
                      </div>
                      <div className="text-[10px] text-slate-500">ราย ({pct}%)</div>
                    </div>
                  </div>
                  <div className="mt-2 h-1.5 w-full bg-white/80 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${meta.accentBar} transition-all`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </button>

                {/* Conditions Breakdown */}
                <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                  {conditions.length === 0 ? (
                    <p className="text-[11px] text-slate-400 text-center py-3">
                      ยังไม่พบรายการในระบบนี้
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {visibleConditions.map((cond) => (
                        <div
                          key={cond.label}
                          className="py-1 flex items-baseline justify-between gap-2 text-xs"
                        >
                          <span className="text-slate-700 font-medium truncate" title={cond.label}>
                            {cond.label}
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap shrink-0">
                            {cond.count} ราย
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {conditions.length > 5 && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedSystems((prev) => ({
                          ...prev,
                          [meta.key]: !prev[meta.key],
                        }))
                      }
                      className="no-print w-full text-center pt-1.5 border-t border-slate-100 text-[11px] font-medium text-blue-800 hover:underline"
                    >
                      {isExpanded
                        ? 'ย่อรายการ'
                        : `ดูเพิ่มอีก ${conditions.length - 5} รายการ`}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        )}
      </div>

      {/* Peri-op & Post-op Complication Visual Charts Dashboard */}
      <div className="bg-white border border-prose-200/80 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-prose-100">
          <div>
            <h3 className="text-sm font-semibold text-[#243040]">
              แดชบอร์ดกราฟสรุป Complication แยกช่วง Peri-op และ Post-op
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              สรุปจากแบบฟอร์ม ANE-FM-006-01 · คลิกแท่งกราฟเพื่อกรองรายชื่อผู้ป่วยที่พบเหตุการณ์นั้นในตารางด้านล่าง
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
            <span>
              เคสมีภาวะแทรกซ้อน:{' '}
              <strong className="text-prose-800">
                {stats.postOpComplicationSummary.casesWithAnyComplication}
              </strong>{' '}
              ราย (
              {stats.postOpComplicationSummary.totalEvaluated > 0
                ? (
                    (stats.postOpComplicationSummary.casesWithAnyComplication /
                      stats.postOpComplicationSummary.totalEvaluated) *
                    100
                  ).toFixed(1)
                : '0.0'}
              %)
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span>
              None problem:{' '}
              <strong className="text-pgreen-800">
                {stats.postOpComplicationSummary.noneProblemCases}
              </strong>{' '}
              ราย
            </span>
            {complicationFilter && (
              <button
                type="button"
                onClick={() => setComplicationFilter(null)}
                className="no-print font-sans inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-prose-800 bg-prose-50 border border-prose-200 hover:bg-prose-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                ล้างตัวกรอง ({complicationFilter.phase === 'peri' ? 'Peri-op' : 'Post-op'})
              </button>
            )}
            <MonthlyToggleButton
              isOpen={Boolean(openMonthlyCards.complications)}
              onToggle={() => toggleMonthlyCard('complications')}
            />
          </div>
        </div>

        {/* Row 1: Overall Complication Rate Donut + Peri-op vs Post-op Grouped Comparison Chart */}
        {(() => {
          const compSum = stats.postOpComplicationSummary;
          const pendingOrUnmarked = Math.max(
            0,
            compSum.totalEvaluated - compSum.casesWithAnyComplication - compSum.noneProblemCases,
          );
          const complicationDonutSegments: DonutSegment[] = [
            {
              key: 'has_complication',
              label: 'พบ Complication',
              value: compSum.casesWithAnyComplication,
              color: '#c98392',
            },
            {
              key: 'none_problem',
              label: 'None problem (ปกติ)',
              value: compSum.noneProblemCases,
              color: '#75c69f',
            },
          ];
          if (pendingOrUnmarked > 0) {
            complicationDonutSegments.push({
              key: 'unmarked',
              label: 'รอเยี่ยม / ยังไม่ระบุ',
              value: pendingOrUnmarked,
              color: '#d8dfe9',
            });
          }
          return (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className="lg:col-span-5 bg-slate-50/50 border border-slate-200/80 rounded-xl p-4 flex flex-col justify-between gap-3">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      สัดส่วนผู้ป่วยที่พบ Complication
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Peri-op {compSum.casesWithPeriComplication} ราย · Post-op{' '}
                      {compSum.casesWithPostComplication} ราย
                    </div>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {compSum.totalEvaluated} ราย
                  </span>
                </div>
                <DonutChart
                  segments={complicationDonutSegments}
                  total={compSum.totalEvaluated}
                  centerLabel="เคสทั้งหมด"
                />
              </div>

              <div className="lg:col-span-7 flex flex-col">
                <ComplicationPhaseComparisonChart
                  items={compSum.rankedCombinedComplications}
                  totalEvaluated={compSum.totalEvaluated}
                  activeFilter={complicationFilter}
                  onSelectBar={(phase, key) => {
                    const typedKey = key as ComplicationItemKey;
                    const isSame =
                      complicationFilter?.phase === phase &&
                      complicationFilter.key === typedKey;
                    setComplicationFilter(isSame ? null : { phase, key: typedKey });
                  }}
                />
              </div>
            </div>
          );
        })()}

        {/* Row 2: 2-Column Interactive Horizontal Bar Charts (Peri-op vs Post-op) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <ComplicationHorizontalBarChart
            title="กราฟ Complication — Peri-op (มากสุด → น้อยสุด)"
            subtitle="ภาวะแทรกซ้อนระหว่างให้ยาระงับความรู้สึก / ระหว่างผ่าตัด"
            caseCount={stats.postOpComplicationSummary.casesWithPeriComplication}
            eventCount={stats.postOpComplicationSummary.totalPeriEvents}
            totalEvaluated={stats.postOpComplicationSummary.totalEvaluated}
            items={stats.postOpComplicationSummary.rankedPeriComplications}
            selectedKey={complicationFilter?.phase === 'peri' ? complicationFilter.key : null}
            onSelectKey={(key) =>
              setComplicationFilter(
                key ? { phase: 'peri', key: key as ComplicationItemKey } : null,
              )
            }
            accentColor="#e4be5b"
            topColor="#b78926"
            trackBgColor="#fcf2d6"
            hoverBgColor="#fefaf0"
            headerTextColor="#855e14"
            emptyTitle="ยังไม่มีรายงาน Complication ช่วง Peri-op"
            emptySubtitle="ติ๊กช่อง Peri op ในหน้า Post-op Evaluation เพื่อแสดงกราฟที่นี่"
            showAll={showAllPeriComplications}
            onToggleShowAll={() => setShowAllPeriComplications((prev) => !prev)}
          />

          <ComplicationHorizontalBarChart
            title="กราฟ Complication — Post-op (มากสุด → น้อยสุด)"
            subtitle="ภาวะแทรกซ้อนหลังผ่าตัด / ช่วงเยี่ยมหลังให้ยาระงับความรู้สึก"
            caseCount={stats.postOpComplicationSummary.casesWithPostComplication}
            eventCount={stats.postOpComplicationSummary.totalPostEvents}
            totalEvaluated={stats.postOpComplicationSummary.totalEvaluated}
            items={stats.postOpComplicationSummary.rankedPostComplications}
            selectedKey={complicationFilter?.phase === 'post' ? complicationFilter.key : null}
            onSelectKey={(key) =>
              setComplicationFilter(
                key ? { phase: 'post', key: key as ComplicationItemKey } : null,
              )
            }
            accentColor="#c98392"
            topColor="#944b5c"
            trackBgColor="#f4e0e4"
            hoverBgColor="#faf1f3"
            headerTextColor="#7f3849"
            emptyTitle="ยังไม่มีรายงาน Complication ช่วง Post-op"
            emptySubtitle="ติ๊กช่อง Post op ในหน้า Post-op Evaluation เพื่อแสดงกราฟที่นี่"
            showAll={showAllPostComplications}
            onToggleShowAll={() => setShowAllPostComplications((prev) => !prev)}
          />
        </div>

        {/* Row 3: OUT COME Horizontal Bar Chart & Severity (A-I) Column Chart */}
        <div className="pt-4 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <OutcomeHorizontalBarChart
            outcomes={stats.postOpComplicationSummary.rankedOutcomes}
            totalEvaluated={stats.postOpComplicationSummary.totalEvaluated}
          />

          <div className="lg:border-l lg:border-slate-200 lg:pl-6">
            <SeverityLevelColumnChart
              severities={stats.postOpComplicationSummary.rankedSeverities}
              allLevels={POST_OP_SEVERITY_LEVELS}
            />
          </div>
        </div>
        {openMonthlyCards.complications && (
          <InlineMonthlyTopicDrawer
            topic="complications"
            dataset={monthlyTopicsDataset}
            activeMonth={monthFilter}
            onSelectMonth={setMonthFilter}
          />
        )}
      </div>

      {/* Dedicated Ward vs Operation Breakdown Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Ward Breakdown */}
        <div className="bg-white border border-pgreen-200/80 rounded-xl p-5 flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#243040]">
                สรุปจำนวนผู้ป่วยแยกตามหอผู้ป่วย (Ward)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                คลิกชื่อหอผู้ป่วยเพื่อกรองข้อมูลเฉพาะหอผู้ป่วยนั้น
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-pgreen-800 font-mono tabular-nums whitespace-nowrap shrink-0">
                {stats.wardList.length} หอผู้ป่วย · {stats.total} ราย
              </span>
              <MonthlyToggleButton
                isOpen={Boolean(openMonthlyCards.ward)}
                onToggle={() => toggleMonthlyCard('ward')}
              />
            </div>
          </div>

          {stats.wardList.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              ไม่พบข้อมูลหอผู้ป่วยตามเงื่อนไขที่เลือก
            </div>
          ) : (
            <div className="divide-y divide-pborder/60 max-h-72 overflow-y-auto pr-1">
              {stats.wardList.map((item) => {
                const barPct = Math.round((item.count / maxWard) * 100);
                const sharePct =
                  stats.total > 0 ? Math.round((item.count / stats.total) * 100) : 0;
                const isSelected = wardFilter === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setWardFilter(isSelected ? 'ALL' : item.key)}
                    title={item.label}
                    className={`w-full py-2.5 px-2 -mx-2 rounded-lg text-left grid grid-cols-[minmax(0,1fr)_96px_78px] items-center gap-3 text-xs transition-colors ${
                      isSelected
                        ? 'bg-pgreen-50 text-pgreen-800'
                        : 'hover:bg-pgreen-50/50 text-slate-800'
                    }`}
                  >
                    <span className="font-medium truncate">{item.label}</span>
                    <div className="h-2 bg-pgreen-50 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${isSelected ? 'bg-pgreen-600' : 'bg-pgreen-400'}`}
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                    <span className="text-right font-mono tabular-nums font-semibold text-[#243040] whitespace-nowrap">
                      {item.count} ราย ({sharePct}%)
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {openMonthlyCards.ward && (
            <InlineMonthlyTopicDrawer
              topic="ward"
              dataset={monthlyTopicsDataset}
              activeMonth={monthFilter}
              onSelectMonth={setMonthFilter}
            />
          )}
        </div>

        {/* Operation Breakdown (Sorted by Count Highest -> Lowest by default) */}
        <div className="bg-white border border-pblue-200/80 rounded-xl p-5 flex flex-col gap-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#243040]">
                {operationSortBy === 'count'
                  ? 'สรุปจำนวนการผ่าตัด / หัตถการ (Operation)'
                  : 'ลำดับความเสี่ยงหัตถการ (Operation Risk)'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {operationSortBy === 'count'
                  ? stats.totalProcedureCount > stats.total
                    ? `เรียงจากมากสุด → น้อยสุด · ${stats.operationList.length} ชนิด · รวม ${stats.totalProcedureCount} หัตถการ (จาก ${stats.total} ราย · แยกนับหัตถการร่วม)`
                    : `เรียงจากมากสุด → น้อยสุด · ${stats.operationList.length} หัตถการ · ${stats.total} ราย (คลิกเพื่อกรอง)`
                  : `เรียงจากความเสี่ยงมากสุด → น้อยสุด · ${stats.operationList.length} หัตถการ (คลิกเพื่อกรอง)`}
              </p>
            </div>
            <div className="no-print flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center rounded-lg border border-pblue-200 bg-pblue-50/60 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setOperationSortBy('count')}
                  className={`px-2 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                    operationSortBy === 'count'
                      ? 'bg-white text-pblue-800 shadow-2xs font-semibold'
                      : 'text-slate-600 hover:text-pblue-800'
                  }`}
                >
                  มากสุด → น้อยสุด
                </button>
                <button
                  type="button"
                  onClick={() => setOperationSortBy('risk')}
                  className={`px-2 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                    operationSortBy === 'risk'
                      ? 'bg-white text-prose-800 shadow-2xs font-semibold'
                      : 'text-slate-600 hover:text-prose-800'
                  }`}
                >
                  เรียงตาม Risk
                </button>
              </div>
              <MonthlyToggleButton
                isOpen={Boolean(openMonthlyCards.operation)}
                onToggle={() => toggleMonthlyCard('operation')}
              />
            </div>
          </div>

          {stats.operationList.length > 6 && (
            <div className="no-print flex items-center gap-2">
              <input
                type="text"
                value={operationSearch}
                onChange={(e) => setOperationSearch(e.target.value)}
                placeholder="ค้นหาชื่อการผ่าตัด / Operation..."
                aria-label="ค้นหาชื่อการผ่าตัด"
                className="w-full bg-pblue-50/35 border border-pborder rounded-lg px-2.5 py-1.5 text-xs text-[#243040] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-pblue-400"
              />
              {operationSearch.trim() && (
                <button
                  type="button"
                  onClick={() => setOperationSearch('')}
                  className="text-xs text-slate-500 hover:text-prose-800 whitespace-nowrap"
                >
                  ล้าง
                </button>
              )}
            </div>
          )}

          {(() => {
            const q = operationSearch.trim().toLowerCase();
            const rankedOps = stats.operationList.map((item, idx) => ({
              ...item,
              rank: idx + 1,
            }));
            const matchedOps = q
              ? rankedOps.filter((item) => item.label.toLowerCase().includes(q))
              : rankedOps;

            if (matchedOps.length === 0) {
              return (
                <div className="py-8 text-center text-xs text-slate-500">
                  ไม่พบข้อมูลการผ่าตัดตามเงื่อนไขที่เลือก
                </div>
              );
            }

            return (
              <OperationBreakdownChart
                items={matchedOps}
                totalPatients={stats.total}
                sortBy={operationSortBy}
                selectedKey={operationFilter}
                onSelectOperation={setOperationFilter}
                showAll={showAllOperations}
                onToggleShowAll={() => setShowAllOperations((prev) => !prev)}
                isFilteredBySearch={Boolean(q)}
              />
            );
          })()}

          {openMonthlyCards.operation && (
            <InlineMonthlyTopicDrawer
              topic="operation"
              dataset={monthlyTopicsDataset}
              activeMonth={monthFilter}
              onSelectMonth={setMonthFilter}
            />
          )}
        </div>
      </div>
    </div>
  );
}

