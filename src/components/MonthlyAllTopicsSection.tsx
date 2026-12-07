import React, { useMemo, useState } from 'react';
import { Calendar, ChevronDown, ChevronUp } from 'lucide-react';
import {
  ANESTHESIA_DURATION_BRACKETS,
  AnesthesiaDurationBracketKey,
  AnesthesiaDurationDetailGroupKey,
  AnesthesiaTechniqueDetailGroupKey,
  classifyAnesthesiaDurationBracket,
  classifyAnesthesiaDurationDetailGroup,
  classifyAnesthesiaTechniqueDetailGroup,
  formatAnesthesiaDuration,
  formatThaiMonthYearLabel,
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
  isSurgeryPostponed,
  parseAgeInYears,
  POST_OP_ALL_COMPLICATIONS,
  POST_OP_OUTCOME_OPTIONS,
  POST_OP_SEVERITY_LEVELS,
  PRE_OP_NOT_VISITED_REASON_OPTIONS,
  PreAnestheticEvaluation,
  SURGERY_CANCELLATION_REASON_OPTIONS,
  SURGERY_POSTPONEMENT_REASON_OPTIONS,
} from '../types/evaluation';
import {
  buildOrganSystemSummary,
  ORGAN_SYSTEMS,
  OrganSystemKey,
} from '../utils/organSystemClassifier';
import {
  extractOperationComponents,
  pickPreferredOperationLabel,
} from '../utils/operationParser';
import { getIntegerChartAxis } from './DashboardCharts';

export interface MonthlyTopicRow {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  yearCe: string;
  // Overview & Visits
  total: number;
  electiveCount: number;
  emergencyCount: number;
  scheduleElectiveAll: number;
  scheduleEmergencyAll: number;
  preOpVisited: number;
  preOpPct: number;
  postOpDone: number;
  postOpTarget: number;
  postOpPct: number;
  postOpExcluded: number;
  // Blood Units
  prcUnits: number;
  lprcUnits: number;
  ffpUnits: number;
  pltUnits: number;
  cryoUnits: number;
  totalBloodUnits: number;
  // ASA
  asa: {
    I: number;
    II: number;
    III: number;
    IV: number;
    V_VI: number;
    Unspecified: number;
  };
  highRiskAsa: number;
  difficultAirway: number;
  // Anesthesia 5 Groups (GA, GA+RA, RA & RA+PNB, PNB, MAC) + Sub-methods
  tech: Record<AnesthesiaTechniqueDetailGroupKey | 'Unspecified', number>;
  subTech: {
    intubation: number;
    lma: number;
    tivaMask: number;
    spinal: number;
    epidural: number;
    pnb: number;
    mac: number;
  };
  // Duration (4 Brackets + 4 Groups)
  timedCases: number;
  totalMinutes: number;
  avgMinutes: number | null;
  brackets: Record<AnesthesiaDurationBracketKey, number>;
  durGroups: Record<
    AnesthesiaDurationDetailGroupKey,
    {
      cases: number;
      timed: number;
      totalMinutes: number;
      avgMinutes: number | null;
      brackets: Record<AnesthesiaDurationBracketKey, number>;
    }
  >;
  // Postponement / Draft-NotVisited / Cancellation
  postponed: number;
  postponedPct: number;
  topPostponeReason: string;
  notVisitedCount: number;
  draftCount: number;
  topNotVisitedReason: string;
  cancelledCount: number;
  topCancelReason: string;
  // Demographics & Comorbidities & Organ Systems
  age: {
    le1: number;
    a1to12: number;
    a12to64: number;
    ge65: number;
    unspecified: number;
  };
  gender: {
    male: number;
    female: number;
    unspecified: number;
  };
  comorbidities: {
    dm: number;
    ht: number;
    dlp: number;
    ckd: number;
    heartDisease: number;
    allergy: number;
    smoking: number;
    mallampatiHigh: number;
  };
  anyOrganProblemCount: number;
  organSystems: Record<OrganSystemKey, number>;
  // Complications, Outcomes, Severity
  casesWithAnyComp: number;
  casesWithPeriComp: number;
  casesWithPostComp: number;
  periEvents: number;
  postEvents: number;
  noneProblemCases: number;
  topComplicationLabel: string;
  topOutcomeLabel: string;
  topSeverityLabel: string;
  severityCounts: Record<string, number>;
  // Wards & Operations
  wardCounts: Record<string, number>;
  topWardsSummary: string;
  operationCounts: Record<string, number>;
  topOpsSummary: string;
}

export interface MonthlyAllTopicsDataset {
  rows: MonthlyTopicRow[];
  topWards: Array<{ key: string; label: string; total: number }>;
  topOperations: Array<{ key: string; label: string; total: number }>;
}

const PNB_TEXT_REGEX =
  /\bpnb\b|nerve\s*block|brachial|femoral|sciatic|interscalene|supraclavicular|infraclavicular|axillary|popliteal|adductor|tap\s*block|peng|fascia\s*iliaca|ankle\s*block|wrist\s*block/i;

function getIntegerTicks(rawMax: number): { max: number; ticks: number[] } {
  const safeMax = Math.max(1, rawMax);
  const steps = 4;
  const roughStep = safeMax / steps;
  const pow = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / pow;
  const niceStep =
    norm <= 1 ? pow : norm <= 2 ? 2 * pow : norm <= 5 ? 5 * pow : 10 * pow;
  const step = Math.max(1, Math.ceil(niceStep));
  const max = step * steps;
  const ticks: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    ticks.push(i * step);
  }
  return { max, ticks };
}

function formatYearBe(yearCe: string): string {
  const n = Number(yearCe);
  return Number.isFinite(n) && n > 1900 ? String(n + 543) : yearCe;
}

export function buildMonthlyAllTopicsDataset(params: {
  scopedActiveBeforeMonth: PreAnestheticEvaluation[];
  allScheduleActiveBeforeMonth: PreAnestheticEvaluation[];
  cancelledScopedBeforeMonth: PreAnestheticEvaluation[];
}): MonthlyAllTopicsDataset {
  const {
    scopedActiveBeforeMonth,
    allScheduleActiveBeforeMonth,
    cancelledScopedBeforeMonth,
  } = params;
  const todayIso = getTodayIsoDate();
  const organSummaryAll = buildOrganSystemSummary(scopedActiveBeforeMonth);

  const postponeReasonMap = new Map<string, string>(
    SURGERY_POSTPONEMENT_REASON_OPTIONS.map((o) => [o.key, o.shortLabel || o.label]),
  );
  const cancelReasonMap = new Map<string, string>(
    SURGERY_CANCELLATION_REASON_OPTIONS.map((o) => [o.key, o.shortLabel || o.label]),
  );
  const notVisitedReasonMap = new Map<string, string>(
    PRE_OP_NOT_VISITED_REASON_OPTIONS.map((o) => [o.key, o.label]),
  );
  const compLabelMap = new Map<string, string>(
    POST_OP_ALL_COMPLICATIONS.map((c) => [c.key, c.label]),
  );
  const outcomeLabelMap = new Map<string, string>(
    POST_OP_OUTCOME_OPTIONS.map((o) => [o.key, o.label]),
  );

  interface MonthAcc {
    total: number;
    electiveCount: number;
    emergencyCount: number;
    scheduleElectiveAll: number;
    scheduleEmergencyAll: number;
    preOpVisited: number;
    postOpDone: number;
    postOpTarget: number;
    prcUnits: number;
    lprcUnits: number;
    ffpUnits: number;
    pltUnits: number;
    cryoUnits: number;
    asa: MonthlyTopicRow['asa'];
    highRiskAsa: number;
    difficultAirway: number;
    tech: MonthlyTopicRow['tech'];
    subTech: MonthlyTopicRow['subTech'];
    timedCases: number;
    totalMinutes: number;
    brackets: Record<AnesthesiaDurationBracketKey, number>;
    durGroups: Record<
      AnesthesiaDurationDetailGroupKey,
      {
        cases: number;
        timed: number;
        totalMinutes: number;
        brackets: Record<AnesthesiaDurationBracketKey, number>;
      }
    >;
    postponed: number;
    postponeReasonCounts: Map<string, number>;
    notVisitedCount: number;
    draftCount: number;
    notVisitedReasonCounts: Map<string, number>;
    cancelledCount: number;
    cancelReasonCounts: Map<string, number>;
    age: MonthlyTopicRow['age'];
    gender: MonthlyTopicRow['gender'];
    comorbidities: MonthlyTopicRow['comorbidities'];
    anyOrganProblemCount: number;
    organSystems: Record<OrganSystemKey, number>;
    casesWithAnyComp: number;
    casesWithPeriComp: number;
    casesWithPostComp: number;
    periEvents: number;
    postEvents: number;
    noneProblemCases: number;
    compEventCounts: Map<string, number>;
    outcomeCounts: Map<string, number>;
    severityCounts: Record<string, number>;
    wardCounts: Map<string, number>;
    opCounts: Map<string, number>;
  }

  const accMap = new Map<string, MonthAcc>();
  const globalWardCounts = new Map<string, number>();
  const globalOpAgg = new Map<string, { total: number; labels: Map<string, number> }>();

  const getOrCreateAcc = (monthKey: string): MonthAcc => {
    const existing = accMap.get(monthKey);
    if (existing) return existing;
    const createGroup = () => ({
      cases: 0,
      timed: 0,
      totalMinutes: 0,
      brackets: { lt_1_5: 0, '1_5_to_2_5': 0, '2_5_to_3_5': 0, gt_3_5: 0 },
    });
    const organSystems = {} as Record<OrganSystemKey, number>;
    ORGAN_SYSTEMS.forEach((s) => {
      organSystems[s.key] = 0;
    });
    const severityCounts: Record<string, number> = {};
    POST_OP_SEVERITY_LEVELS.forEach((lv) => {
      severityCounts[lv] = 0;
    });
    const fresh: MonthAcc = {
      total: 0,
      electiveCount: 0,
      emergencyCount: 0,
      scheduleElectiveAll: 0,
      scheduleEmergencyAll: 0,
      preOpVisited: 0,
      postOpDone: 0,
      postOpTarget: 0,
      prcUnits: 0,
      lprcUnits: 0,
      ffpUnits: 0,
      pltUnits: 0,
      cryoUnits: 0,
      asa: { I: 0, II: 0, III: 0, IV: 0, V_VI: 0, Unspecified: 0 },
      highRiskAsa: 0,
      difficultAirway: 0,
      tech: { GA: 0, GA_RA: 0, RA_RA_PNB: 0, PNB: 0, MAC: 0, Unspecified: 0 },
      subTech: {
        intubation: 0,
        lma: 0,
        tivaMask: 0,
        spinal: 0,
        epidural: 0,
        pnb: 0,
        mac: 0,
      },
      timedCases: 0,
      totalMinutes: 0,
      brackets: { lt_1_5: 0, '1_5_to_2_5': 0, '2_5_to_3_5': 0, gt_3_5: 0 },
      durGroups: {
        GA_GA_RA: createGroup(),
        RA_RA_PNB: createGroup(),
        PNB: createGroup(),
        MAC: createGroup(),
      },
      postponed: 0,
      postponeReasonCounts: new Map(),
      notVisitedCount: 0,
      draftCount: 0,
      notVisitedReasonCounts: new Map(),
      cancelledCount: 0,
      cancelReasonCounts: new Map(),
      age: { le1: 0, a1to12: 0, a12to64: 0, ge65: 0, unspecified: 0 },
      gender: { male: 0, female: 0, unspecified: 0 },
      comorbidities: {
        dm: 0,
        ht: 0,
        dlp: 0,
        ckd: 0,
        heartDisease: 0,
        allergy: 0,
        smoking: 0,
        mallampatiHigh: 0,
      },
      anyOrganProblemCount: 0,
      organSystems,
      casesWithAnyComp: 0,
      casesWithPeriComp: 0,
      casesWithPostComp: 0,
      periEvents: 0,
      postEvents: 0,
      noneProblemCases: 0,
      compEventCounts: new Map(),
      outcomeCounts: new Map(),
      severityCounts,
      wardCounts: new Map(),
      opCounts: new Map(),
    };
    accMap.set(monthKey, fresh);
    return fresh;
  };

  allScheduleActiveBeforeMonth.forEach((r) => {
    const mKey = getRecordMonthKey(r);
    const acc = getOrCreateAcc(mKey);
    if (getEffectiveScheduleType(r) === 'emergency') {
      acc.scheduleEmergencyAll += 1;
    } else {
      acc.scheduleElectiveAll += 1;
    }
  });

  scopedActiveBeforeMonth.forEach((r) => {
    const mKey = getRecordMonthKey(r);
    const acc = getOrCreateAcc(mKey);
    acc.total += 1;

    if (getEffectiveScheduleType(r) === 'emergency') {
      acc.emergencyCount += 1;
    } else {
      acc.electiveCount += 1;
    }

    if (isPreOpVisited(r)) acc.preOpVisited += 1;
    if (isPostOpVisited(r)) acc.postOpDone += 1;
    if (isPostOpEligible(r, todayIso)) acc.postOpTarget += 1;

    const lab = r.formData?.laboratory;
    acc.prcUnits += parseInt(lab?.prepPrc || '0', 10) || 0;
    acc.lprcUnits += parseInt(lab?.prepLprc || '0', 10) || 0;
    acc.ffpUnits += parseInt(lab?.prepFfp || '0', 10) || 0;
    acc.pltUnits += parseInt(lab?.prepPlt || '0', 10) || 0;
    acc.cryoUnits += parseInt(lab?.prepCryo || '0', 10) || 0;

    // ASA
    if (r.asaClass === 'I') acc.asa.I += 1;
    else if (r.asaClass === 'II') acc.asa.II += 1;
    else if (r.asaClass === 'III') acc.asa.III += 1;
    else if (r.asaClass === 'IV') acc.asa.IV += 1;
    else if (r.asaClass === 'V' || r.asaClass === 'VI') acc.asa.V_VI += 1;
    else acc.asa.Unspecified += 1;
    if (['III', 'IV', 'V', 'VI'].includes(r.asaClass)) acc.highRiskAsa += 1;
    if (r.expectedDifficultAirway) acc.difficultAirway += 1;

    // Techniques & Sub-methods
    const ap = r.formData?.anestheticPlan;
    const gaOtherText = (ap?.gaOther || '').trim();
    const raOtherText = (ap?.raOther || '').trim();
    const hasMac =
      Boolean(ap?.macSelected) ||
      r.anesthesiaType === 'MAC' ||
      /\bmac\b/i.test(gaOtherText) ||
      /\bmac\b/i.test(raOtherText);
    const hasPnb =
      Boolean(ap?.raMethods?.includes('Nerve block')) ||
      PNB_TEXT_REGEX.test(raOtherText) ||
      PNB_TEXT_REGEX.test(gaOtherText);

    const techGroup = classifyAnesthesiaTechniqueDetailGroup(r);
    if (techGroup) acc.tech[techGroup] += 1;
    else acc.tech.Unspecified += 1;

    const durGroup = classifyAnesthesiaDurationDetailGroup(r);

    if (ap?.gaMethods?.includes('Intubation')) acc.subTech.intubation += 1;
    if (ap?.gaMethods?.includes('LMA')) acc.subTech.lma += 1;
    if (ap?.gaMethods?.includes('TIVA') || ap?.gaMethods?.includes('Mask')) {
      acc.subTech.tivaMask += 1;
    }
    if (ap?.raMethods?.includes('Spinal block')) acc.subTech.spinal += 1;
    if (ap?.raMethods?.includes('Epidural')) acc.subTech.epidural += 1;
    if (hasPnb) acc.subTech.pnb += 1;
    if (hasMac) acc.subTech.mac += 1;

    // Duration
    const durMin = getRecordAnesthesiaDurationMinutes(r.formData?.postAnesthesia);
    if (durMin !== null) {
      acc.timedCases += 1;
      acc.totalMinutes += durMin;
      const brKey = classifyAnesthesiaDurationBracket(durMin);
      if (brKey) acc.brackets[brKey] += 1;
    }
    if (durGroup) {
      const grpAcc = acc.durGroups[durGroup];
      grpAcc.cases += 1;
      if (durMin !== null) {
        grpAcc.timed += 1;
        grpAcc.totalMinutes += durMin;
        const brKey = classifyAnesthesiaDurationBracket(durMin);
        if (brKey) grpAcc.brackets[brKey] += 1;
      }
    }

    // Postponement
    if (isSurgeryPostponed(r)) {
      acc.postponed += 1;
      const reasons = r.formData?.surgeryPostponement?.reasons ?? [];
      if (reasons.length === 0) {
        acc.postponeReasonCounts.set(
          'ไม่ระบุเหตุผล',
          (acc.postponeReasonCounts.get('ไม่ระบุเหตุผล') || 0) + 1,
        );
      } else {
        reasons.forEach((k) => {
          const lbl = postponeReasonMap.get(k) || k;
          acc.postponeReasonCounts.set(lbl, (acc.postponeReasonCounts.get(lbl) || 0) + 1);
        });
      }
    }

    // Draft / Not Visited
    const isDraft = getEffectiveEvaluationStatus(r) === 'draft';
    const nv = r.formData?.preOpNotVisited;
    if (isDraft) acc.draftCount += 1;
    if (isPreOpDraftNotVisited(r) && nv?.isNotVisited) {
      acc.notVisitedCount += 1;
      const reasons = nv.reasons ?? [];
      if (reasons.length === 0) {
        acc.notVisitedReasonCounts.set(
          'ไม่ระบุเหตุผล',
          (acc.notVisitedReasonCounts.get('ไม่ระบุเหตุผล') || 0) + 1,
        );
      } else {
        reasons.forEach((k) => {
          const lbl = notVisitedReasonMap.get(k) || k;
          acc.notVisitedReasonCounts.set(
            lbl,
            (acc.notVisitedReasonCounts.get(lbl) || 0) + 1,
          );
        });
      }
    }

    // Age & Gender
    const ageNum = parseAgeInYears(r.age);
    if (ageNum === null) acc.age.unspecified += 1;
    else if (ageNum <= 1) acc.age.le1 += 1;
    else if (ageNum <= 12) acc.age.a1to12 += 1;
    else if (ageNum < 65) acc.age.a12to64 += 1;
    else acc.age.ge65 += 1;

    const g = inferPatientGender(r.patientName, r.gender);
    if (g === 'male') acc.gender.male += 1;
    else if (g === 'female') acc.gender.female += 1;
    else acc.gender.unspecified += 1;

    // Comorbidities
    const hist = r.formData?.history;
    if (hist?.dm) acc.comorbidities.dm += 1;
    if (hist?.ht) acc.comorbidities.ht += 1;
    if (hist?.dlp) acc.comorbidities.dlp += 1;
    if (hist?.ckd) acc.comorbidities.ckd += 1;
    if (hist?.heartDisease) acc.comorbidities.heartDisease += 1;
    if (hist?.allergyStatus === 'yes') acc.comorbidities.allergy += 1;
    if (hist?.smokingStatus === 'yes') acc.comorbidities.smoking += 1;
    if (['III', 'IV'].includes(r.formData?.physicalExam?.mallampatiClass || '')) {
      acc.comorbidities.mallampatiHigh += 1;
    }

    // 9 Organ Systems
    const orgProfile = organSummaryAll.profileById.get(r.id);
    if (orgProfile && orgProfile.systems.size > 0) {
      acc.anyOrganProblemCount += 1;
      orgProfile.systems.forEach((sysKey) => {
        acc.organSystems[sysKey] = (acc.organSystems[sysKey] || 0) + 1;
      });
    }

    // Complications, Outcomes & Severity
    const pc = r.formData?.postOpComplication;
    const pa = r.formData?.postAnesthesia;
    const periList = pc?.periOpComplications ?? [];
    const postList = pc?.postOpComplications ?? [];
    const hasLegacyComp =
      periList.length === 0 &&
      postList.length === 0 &&
      pa?.complicationStatus === 'yes';
    const hasAnyComp = periList.length > 0 || postList.length > 0 || hasLegacyComp;
    if (hasAnyComp) acc.casesWithAnyComp += 1;
    if (periList.length > 0) {
      acc.casesWithPeriComp += 1;
      acc.periEvents += periList.length;
    }
    if (postList.length > 0 || hasLegacyComp) {
      acc.casesWithPostComp += 1;
      acc.postEvents += postList.length + (hasLegacyComp ? 1 : 0);
    }
    if (pc?.noneProblem && !hasAnyComp) {
      acc.noneProblemCases += 1;
    }
    new Set([...periList, ...postList]).forEach((k) => {
      const lbl = compLabelMap.get(k) || k;
      acc.compEventCounts.set(lbl, (acc.compEventCounts.get(lbl) || 0) + 1);
    });
    if (hasLegacyComp) {
      acc.compEventCounts.set(
        'ภาวะแทรกซ้อน (Post Anesthesia)',
        (acc.compEventCounts.get('ภาวะแทรกซ้อน (Post Anesthesia)') || 0) + 1,
      );
    }
    (pc?.outcomes ?? []).forEach((oKey) => {
      const lbl = outcomeLabelMap.get(oKey) || oKey;
      acc.outcomeCounts.set(lbl, (acc.outcomeCounts.get(lbl) || 0) + 1);
    });
    if (pc?.severityLevel && pc.severityLevel in acc.severityCounts) {
      acc.severityCounts[pc.severityLevel] += 1;
    }

    // Wards & Operations
    const wKey = (r.ward || '').trim() || 'ไม่ระบุหอผู้ป่วย';
    acc.wardCounts.set(wKey, (acc.wardCounts.get(wKey) || 0) + 1);
    globalWardCounts.set(wKey, (globalWardCounts.get(wKey) || 0) + 1);

    const opComponents = extractOperationComponents(r.operation);
    const opTargets =
      opComponents.length > 0
        ? opComponents
        : [{ key: '__UNSPECIFIED__', label: 'ไม่ระบุการผ่าตัด' }];
    opTargets.forEach((comp) => {
      acc.opCounts.set(comp.key, (acc.opCounts.get(comp.key) || 0) + 1);
      const prevOp = globalOpAgg.get(comp.key) ?? {
        total: 0,
        labels: new Map<string, number>(),
      };
      prevOp.total += 1;
      if (comp.key !== '__UNSPECIFIED__') {
        prevOp.labels.set(comp.label, (prevOp.labels.get(comp.label) || 0) + 1);
      }
      globalOpAgg.set(comp.key, prevOp);
    });
  });

  cancelledScopedBeforeMonth.forEach((r) => {
    const mKey = getRecordMonthKey(r);
    const acc = getOrCreateAcc(mKey);
    acc.cancelledCount += 1;
    const reasons = r.formData?.surgeryPostponement?.cancelReasons ?? [];
    if (reasons.length === 0) {
      acc.cancelReasonCounts.set(
        'ไม่ระบุเหตุผล',
        (acc.cancelReasonCounts.get('ไม่ระบุเหตุผล') || 0) + 1,
      );
    } else {
      reasons.forEach((k) => {
        const lbl = cancelReasonMap.get(k) || k;
        acc.cancelReasonCounts.set(lbl, (acc.cancelReasonCounts.get(lbl) || 0) + 1);
      });
    }
  });

  const topWards = Array.from(globalWardCounts.entries())
    .map(([key, total]) => ({ key, label: key, total }))
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'th'))
    .slice(0, 6);

  const opLabelLookup = new Map<string, string>();
  const topOperations = Array.from(globalOpAgg.entries())
    .map(([key, agg]) => {
      const label =
        key === '__UNSPECIFIED__'
          ? 'ไม่ระบุการผ่าตัด'
          : pickPreferredOperationLabel(agg.labels, key);
      opLabelLookup.set(key, label);
      return { key, label, total: agg.total };
    })
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'th'))
    .slice(0, 6);

  const pickTopLabel = (map: Map<string, number>): string => {
    const sorted = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    if (sorted.length === 0) return '-';
    return `${sorted[0][0]} (${sorted[0][1]})`;
  };

  const pickTopList = (
    map: Map<string, number>,
    labelMap?: Map<string, string>,
  ): string => {
    const sorted = Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2);
    if (sorted.length === 0) return '-';
    return sorted
      .map(([k, cnt]) => `${labelMap?.get(k) || k} (${cnt})`)
      .join(', ');
  };

  const rows: MonthlyTopicRow[] = Array.from(accMap.entries()).map(([monthKey, acc]) => {
    const lbl = formatThaiMonthYearLabel(monthKey);
    const totalBloodUnits =
      acc.prcUnits + acc.lprcUnits + acc.ffpUnits + acc.pltUnits + acc.cryoUnits;
    const durGroups = {} as MonthlyTopicRow['durGroups'];
    (['GA_GA_RA', 'RA_RA_PNB', 'PNB', 'MAC'] as AnesthesiaDurationDetailGroupKey[]).forEach(
      (gk) => {
        const g = acc.durGroups[gk];
        durGroups[gk] = {
          cases: g.cases,
          timed: g.timed,
          totalMinutes: g.totalMinutes,
          avgMinutes: g.timed > 0 ? Math.round(g.totalMinutes / g.timed) : null,
          brackets: g.brackets,
        };
      },
    );

    const sevTop = Object.entries(acc.severityCounts)
      .filter(([, c]) => c > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([lv, c]) => `${lv}(${c})`)
      .join(', ');

    return {
      monthKey,
      shortLabel: lbl.shortLabel,
      fullLabel: lbl.fullLabel,
      yearCe: lbl.yearCe,
      total: acc.total,
      electiveCount: acc.electiveCount,
      emergencyCount: acc.emergencyCount,
      scheduleElectiveAll: acc.scheduleElectiveAll,
      scheduleEmergencyAll: acc.scheduleEmergencyAll,
      preOpVisited: acc.preOpVisited,
      preOpPct: acc.total > 0 ? Math.round((acc.preOpVisited / acc.total) * 1000) / 10 : 0,
      postOpDone: acc.postOpDone,
      postOpTarget: acc.postOpTarget,
      postOpPct:
        acc.postOpTarget > 0
          ? Math.round((acc.postOpDone / acc.postOpTarget) * 1000) / 10
          : 0,
      postOpExcluded: Math.max(0, acc.total - acc.postOpTarget),
      prcUnits: acc.prcUnits,
      lprcUnits: acc.lprcUnits,
      ffpUnits: acc.ffpUnits,
      pltUnits: acc.pltUnits,
      cryoUnits: acc.cryoUnits,
      totalBloodUnits,
      asa: acc.asa,
      highRiskAsa: acc.highRiskAsa,
      difficultAirway: acc.difficultAirway,
      tech: acc.tech,
      subTech: acc.subTech,
      timedCases: acc.timedCases,
      totalMinutes: acc.totalMinutes,
      avgMinutes: acc.timedCases > 0 ? Math.round(acc.totalMinutes / acc.timedCases) : null,
      brackets: acc.brackets,
      durGroups,
      postponed: acc.postponed,
      postponedPct:
        acc.total > 0 ? Math.round((acc.postponed / acc.total) * 1000) / 10 : 0,
      topPostponeReason: pickTopLabel(acc.postponeReasonCounts),
      notVisitedCount: acc.notVisitedCount,
      draftCount: acc.draftCount,
      topNotVisitedReason: pickTopLabel(acc.notVisitedReasonCounts),
      cancelledCount: acc.cancelledCount,
      topCancelReason: pickTopLabel(acc.cancelReasonCounts),
      age: acc.age,
      gender: acc.gender,
      comorbidities: acc.comorbidities,
      anyOrganProblemCount: acc.anyOrganProblemCount,
      organSystems: acc.organSystems,
      casesWithAnyComp: acc.casesWithAnyComp,
      casesWithPeriComp: acc.casesWithPeriComp,
      casesWithPostComp: acc.casesWithPostComp,
      periEvents: acc.periEvents,
      postEvents: acc.postEvents,
      noneProblemCases: acc.noneProblemCases,
      topComplicationLabel: pickTopLabel(acc.compEventCounts),
      topOutcomeLabel: pickTopLabel(acc.outcomeCounts),
      topSeverityLabel: sevTop || '-',
      severityCounts: acc.severityCounts,
      wardCounts: Object.fromEntries(acc.wardCounts.entries()),
      topWardsSummary: pickTopList(acc.wardCounts),
      operationCounts: Object.fromEntries(acc.opCounts.entries()),
      topOpsSummary: pickTopList(acc.opCounts, opLabelLookup),
    };
  });

  return { rows, topWards, topOperations };
}

export type MonthlyTopicTabKey =
  | 'overview_blood'
  | 'asa_technique'
  | 'duration'
  | 'postpone_cancel'
  | 'demographics_organs'
  | 'complications'
  | 'ward_operation';

const TOPIC_TABS: Array<{ key: MonthlyTopicTabKey; label: string }> = [
  { key: 'overview_blood', label: 'ภาพรวม & จองเลือด' },
  { key: 'asa_technique', label: 'ASA & เทคนิค 5 กลุ่ม' },
  { key: 'duration', label: 'ระยะเวลาระงับฯ (4 กลุ่ม/4 ช่วง)' },
  { key: 'postpone_cancel', label: 'เลื่อน · ยกเลิก · ไม่ได้เยี่ยม' },
  { key: 'demographics_organs', label: 'อายุ · เพศ · โรค 9 ระบบ' },
  { key: 'complications', label: 'ภาวะแทรกซ้อน & Severity' },
  { key: 'ward_operation', label: 'หอผู้ป่วย & การผ่าตัด' },
];

interface MonthlyAllTopicsPanelProps {
  dataset: MonthlyAllTopicsDataset;
  activeMonth: string;
  onSelectMonth: (monthKey: string) => void;
}

export function MonthlyAllTopicsPanel({
  dataset,
  activeMonth,
  onSelectMonth,
}: MonthlyAllTopicsPanelProps) {
  const [activeTab, setActiveTab] = useState<MonthlyTopicTabKey>('asa_technique');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);

  const availableYears = useMemo(
    () =>
      Array.from(
        new Set(dataset.rows.map((r) => r.yearCe).filter((y) => Boolean(y))),
      ).sort((a, b) => b.localeCompare(a)),
    [dataset.rows],
  );

  const datedRows = useMemo(
    () =>
      selectedYear === 'ALL'
        ? dataset.rows.filter((r) => r.monthKey !== 'UNDATED')
        : dataset.rows.filter((r) => r.yearCe === selectedYear),
    [dataset.rows, selectedYear],
  );

  const undatedRow = useMemo(
    () => dataset.rows.find((r) => r.monthKey === 'UNDATED') ?? null,
    [dataset.rows],
  );

  const chartRows = useMemo(
    () => [...datedRows].sort((a, b) => a.monthKey.localeCompare(b.monthKey)),
    [datedRows],
  );

  const tableRows = useMemo(() => {
    const desc = [...datedRows].sort((a, b) => b.monthKey.localeCompare(a.monthKey));
    if (
      selectedYear === 'ALL' &&
      undatedRow &&
      (undatedRow.total > 0 || undatedRow.cancelledCount > 0)
    ) {
      desc.push(undatedRow);
    }
    return desc;
  }, [datedRows, selectedYear, undatedRow]);

  // Build SVG series for the currently selected topic tab
  const chartSpec = useMemo(() => {
    type BarSeries = {
      key: string;
      label: string;
      color: string;
      getVal: (r: MonthlyTopicRow) => number;
    };
    let series: BarSeries[] = [];
    if (activeTab === 'overview_blood') {
      series = [
        { key: 'prc', label: 'PRC (u)', color: '#c98392', getVal: (r) => r.prcUnits },
        { key: 'lprc', label: 'LPRC (u)', color: '#a78bfa', getVal: (r) => r.lprcUnits },
        { key: 'ffp', label: 'FFP (u)', color: '#e4be5b', getVal: (r) => r.ffpUnits },
        { key: 'plt', label: 'Plt (u)', color: '#72b1e4', getVal: (r) => r.pltUnits },
        { key: 'cryo', label: 'Cryo (u)', color: '#75c69f', getVal: (r) => r.cryoUnits },
      ];
    } else if (activeTab === 'asa_technique') {
      series = [
        { key: 'ga', label: '1. GA', color: '#72b1e4', getVal: (r) => r.tech.GA },
        { key: 'ga_ra', label: '2. GA+RA', color: '#c98392', getVal: (r) => r.tech.GA_RA },
        { key: 'ra', label: '3. RA & RA+PNB', color: '#75c69f', getVal: (r) => r.tech.RA_RA_PNB },
        { key: 'pnb', label: '4. PNB', color: '#e4be5b', getVal: (r) => r.tech.PNB },
        { key: 'mac', label: '5. MAC', color: '#e898ba', getVal: (r) => r.tech.MAC },
      ];
    } else if (activeTab === 'duration') {
      series = ANESTHESIA_DURATION_BRACKETS.map((b) => ({
        key: b.key,
        label: b.shortLabel,
        color: b.color,
        getVal: (r: MonthlyTopicRow) => r.brackets[b.key],
      }));
    } else if (activeTab === 'postpone_cancel') {
      series = [
        { key: 'postpone', label: 'เลื่อนผ่าตัด', color: '#e4be5b', getVal: (r) => r.postponed },
        { key: 'cancel', label: 'ยกเลิกผ่าตัด', color: '#e11d48', getVal: (r) => r.cancelledCount },
        {
          key: 'notvisit',
          label: 'ไม่ได้เยี่ยม Pre-op',
          color: '#e898ba',
          getVal: (r) => r.notVisitedCount,
        },
      ];
    } else if (activeTab === 'demographics_organs') {
      series = [
        { key: 'le1', label: '≤1 ปี', color: '#72b1e4', getVal: (r) => r.age.le1 },
        { key: '1to12', label: '1–12 ปี', color: '#75c69f', getVal: (r) => r.age.a1to12 },
        { key: '12to64', label: '12–64 ปี', color: '#e898ba', getVal: (r) => r.age.a12to64 },
        { key: 'ge65', label: '≥65 ปี', color: '#e4be5b', getVal: (r) => r.age.ge65 },
      ];
    } else if (activeTab === 'complications') {
      series = [
        {
          key: 'peri',
          label: 'Peri-op (ราย)',
          color: '#e4be5b',
          getVal: (r) => r.casesWithPeriComp,
        },
        {
          key: 'post',
          label: 'Post-op (ราย)',
          color: '#c98392',
          getVal: (r) => r.casesWithPostComp,
        },
        {
          key: 'none',
          label: 'None problem',
          color: '#75c69f',
          getVal: (r) => r.noneProblemCases,
        },
      ];
    } else {
      series = dataset.topWards.slice(0, 4).map((w, idx) => ({
        key: w.key,
        label: w.label,
        color: ['#72b1e4', '#75c69f', '#e4be5b', '#e898ba'][idx % 4],
        getVal: (r: MonthlyTopicRow) => r.wardCounts[w.key] || 0,
      }));
    }

    const rawMax = Math.max(
      1,
      ...chartRows.flatMap((r) => series.map((s) => s.getVal(r))),
    );
    const { max: yMax, ticks: yTicks } = getIntegerChartAxis(rawMax);
    return { series, yMax, yTicks };
  }, [activeTab, chartRows, dataset.topWards]);

  // Totals across tableRows
  const totals = useMemo(() => {
    const initOrgan = {} as Record<OrganSystemKey, number>;
    ORGAN_SYSTEMS.forEach((s) => {
      initOrgan[s.key] = 0;
    });
    const out = {
      total: 0,
      electiveCount: 0,
      emergencyCount: 0,
      preOpVisited: 0,
      postOpDone: 0,
      postOpTarget: 0,
      prcUnits: 0,
      lprcUnits: 0,
      ffpUnits: 0,
      pltUnits: 0,
      cryoUnits: 0,
      totalBloodUnits: 0,
      asa: { I: 0, II: 0, III: 0, IV: 0, V_VI: 0, Unspecified: 0 },
      highRiskAsa: 0,
      difficultAirway: 0,
      tech: { GA: 0, GA_RA: 0, RA_RA_PNB: 0, PNB: 0, MAC: 0, Unspecified: 0 },
      subTech: { intubation: 0, lma: 0, tivaMask: 0, spinal: 0, epidural: 0, pnb: 0, mac: 0 },
      timedCases: 0,
      totalMinutes: 0,
      brackets: { lt_1_5: 0, '1_5_to_2_5': 0, '2_5_to_3_5': 0, gt_3_5: 0 } as Record<
        AnesthesiaDurationBracketKey,
        number
      >,
      durGroups: {
        GA_GA_RA: { cases: 0, timed: 0, totalMinutes: 0 },
        RA_RA_PNB: { cases: 0, timed: 0, totalMinutes: 0 },
        PNB: { cases: 0, timed: 0, totalMinutes: 0 },
        MAC: { cases: 0, timed: 0, totalMinutes: 0 },
      } as Record<
        AnesthesiaDurationDetailGroupKey,
        { cases: number; timed: number; totalMinutes: number }
      >,
      postponed: 0,
      cancelledCount: 0,
      notVisitedCount: 0,
      draftCount: 0,
      age: { le1: 0, a1to12: 0, a12to64: 0, ge65: 0, unspecified: 0 },
      gender: { male: 0, female: 0, unspecified: 0 },
      anyOrganProblemCount: 0,
      organSystems: initOrgan,
      casesWithAnyComp: 0,
      casesWithPeriComp: 0,
      casesWithPostComp: 0,
      periEvents: 0,
      postEvents: 0,
      noneProblemCases: 0,
      wardCounts: {} as Record<string, number>,
      opCounts: {} as Record<string, number>,
    };

    tableRows.forEach((r) => {
      out.total += r.total;
      out.electiveCount += r.electiveCount;
      out.emergencyCount += r.emergencyCount;
      out.preOpVisited += r.preOpVisited;
      out.postOpDone += r.postOpDone;
      out.postOpTarget += r.postOpTarget;
      out.prcUnits += r.prcUnits;
      out.lprcUnits += r.lprcUnits;
      out.ffpUnits += r.ffpUnits;
      out.pltUnits += r.pltUnits;
      out.cryoUnits += r.cryoUnits;
      out.totalBloodUnits += r.totalBloodUnits;
      out.asa.I += r.asa.I;
      out.asa.II += r.asa.II;
      out.asa.III += r.asa.III;
      out.asa.IV += r.asa.IV;
      out.asa.V_VI += r.asa.V_VI;
      out.asa.Unspecified += r.asa.Unspecified;
      out.highRiskAsa += r.highRiskAsa;
      out.difficultAirway += r.difficultAirway;
      out.tech.GA += r.tech.GA;
      out.tech.GA_RA += r.tech.GA_RA;
      out.tech.RA_RA_PNB += r.tech.RA_RA_PNB;
      out.tech.PNB += r.tech.PNB;
      out.tech.MAC += r.tech.MAC;
      out.tech.Unspecified += r.tech.Unspecified;
      out.subTech.intubation += r.subTech.intubation;
      out.subTech.lma += r.subTech.lma;
      out.subTech.tivaMask += r.subTech.tivaMask;
      out.subTech.spinal += r.subTech.spinal;
      out.subTech.epidural += r.subTech.epidural;
      out.subTech.pnb += r.subTech.pnb;
      out.subTech.mac += r.subTech.mac;
      out.timedCases += r.timedCases;
      out.totalMinutes += r.totalMinutes;
      ANESTHESIA_DURATION_BRACKETS.forEach((b) => {
        out.brackets[b.key] += r.brackets[b.key];
      });
      (['GA_GA_RA', 'RA_RA_PNB', 'PNB', 'MAC'] as AnesthesiaDurationDetailGroupKey[]).forEach(
        (gk) => {
          out.durGroups[gk].cases += r.durGroups[gk].cases;
          out.durGroups[gk].timed += r.durGroups[gk].timed;
          out.durGroups[gk].totalMinutes += r.durGroups[gk].totalMinutes;
        },
      );
      out.postponed += r.postponed;
      out.cancelledCount += r.cancelledCount;
      out.notVisitedCount += r.notVisitedCount;
      out.draftCount += r.draftCount;
      out.age.le1 += r.age.le1;
      out.age.a1to12 += r.age.a1to12;
      out.age.a12to64 += r.age.a12to64;
      out.age.ge65 += r.age.ge65;
      out.age.unspecified += r.age.unspecified;
      out.gender.male += r.gender.male;
      out.gender.female += r.gender.female;
      out.gender.unspecified += r.gender.unspecified;
      out.anyOrganProblemCount += r.anyOrganProblemCount;
      ORGAN_SYSTEMS.forEach((s) => {
        out.organSystems[s.key] += r.organSystems[s.key] || 0;
      });
      out.casesWithAnyComp += r.casesWithAnyComp;
      out.casesWithPeriComp += r.casesWithPeriComp;
      out.casesWithPostComp += r.casesWithPostComp;
      out.periEvents += r.periEvents;
      out.postEvents += r.postEvents;
      out.noneProblemCases += r.noneProblemCases;
      Object.entries(r.wardCounts).forEach(([k, v]) => {
        out.wardCounts[k] = (out.wardCounts[k] || 0) + v;
      });
      Object.entries(r.operationCounts).forEach(([k, v]) => {
        out.opCounts[k] = (out.opCounts[k] || 0) + v;
      });
    });

    return out;
  }, [tableRows]);

  const chartHeight = 200;
  const padTop = 26;
  const padRight = 16;
  const padBottom = 42;
  const padLeft = 38;
  const plotH = chartHeight - padTop - padBottom;
  const baseY = padTop + plotH;
  const slotW = Math.max(
    84,
    Math.min(130, Math.floor(680 / Math.max(1, chartRows.length))),
  );
  const chartWidth = Math.max(520, padLeft + padRight + chartRows.length * slotW);
  const plotW = chartWidth - padLeft - padRight;
  const yFor = (val: number) =>
    padTop + plotH * (1 - Math.max(0, val) / chartSpec.yMax);

  if (dataset.rows.length === 0) return null;

  return (
    <div className="pt-4 border-t border-slate-200 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-[#243040] uppercase tracking-wide">
            เจาะลึกรายเดือนแยกครบทุกหัวข้อบนแดชบอร์ด
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5">
            เลือกหัวข้อด้านล่างเพื่อดูกราฟแนวโน้มและตารางสรุปรายเดือนครบทุกมิติ (คลิกเดือนเพื่อกรองข้อมูลทั้งแดชบอร์ด)
          </p>
        </div>

        {availableYears.length > 1 && (
          <label className="no-print inline-flex items-center gap-1.5 text-xs">
            <span className="text-slate-500 font-medium">ปี:</span>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="bg-white border border-pborder rounded-lg px-2 py-1 text-xs text-[#243040] focus:outline-none focus:border-pblue-400"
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
      </div>

      {/* 7 Topic Tabs */}
      <div className="no-print flex flex-wrap items-center gap-1.5 bg-slate-50 border border-slate-200/80 p-1.5 rounded-xl">
        {TOPIC_TABS.map((t) => {
          const isActive = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-white text-pblue-900 border border-pblue-200 shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Legend + Topic Monthly SVG Column Chart */}
      {chartRows.length > 0 && chartSpec.series.length > 0 && (
        <div className="space-y-2 bg-slate-50/40 border border-slate-200/75 rounded-xl p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center gap-3">
              {chartSpec.series.map((s) => (
                <span key={`leg-${s.key}`} className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: s.color }}
                  />
                  <span>{s.label}</span>
                </span>
              ))}
            </div>
            {activeMonth !== 'ALL' && (
              <button
                type="button"
                onClick={() => onSelectMonth('ALL')}
                className="no-print text-pblue-800 hover:underline font-medium whitespace-nowrap"
              >
                แสดงทุกเดือน
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="w-full h-auto min-w-[460px] max-h-[215px] select-none"
              role="img"
              aria-label="กราฟสรุปรายเดือนแยกตามหัวข้อ"
            >
              {chartSpec.yTicks.map((tick, idx) => {
                const y = yFor(tick);
                const isZero = idx === 0;
                return (
                  <g key={`top-y-${tick}`}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={padLeft + plotW}
                      y2={y}
                      stroke={isZero ? '#cbd5e1' : '#e2e8f0'}
                      strokeWidth={isZero ? 1.2 : 1}
                      strokeDasharray={isZero ? undefined : '3 3'}
                    />
                    <text
                      x={padLeft - 7}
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
                const slotStart =
                  padLeft +
                  (plotW - chartRows.length * slotW) / 2 +
                  idx * slotW;
                const cx = slotStart + slotW / 2;
                const isSelected = activeMonth === row.monthKey;
                const isHovered = hoveredMonth === row.monthKey;
                const isDimmed = hoveredMonth !== null && !isHovered;

                const nBars = chartSpec.series.length;
                const barGap = 3;
                const barW = Math.min(
                  20,
                  Math.max(8, Math.floor((slotW - 22 - barGap * (nBars - 1)) / nBars)),
                );
                const totalBarsW = barW * nBars + barGap * (nBars - 1);
                const startX = cx - totalBarsW / 2;

                return (
                  <g
                    key={`topic-col-${row.monthKey}`}
                    role="button"
                    tabIndex={0}
                    className="cursor-pointer focus:outline-none"
                    onMouseEnter={() => setHoveredMonth(row.monthKey)}
                    onMouseLeave={() => setHoveredMonth(null)}
                    onClick={() => onSelectMonth(isSelected ? 'ALL' : row.monthKey)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectMonth(isSelected ? 'ALL' : row.monthKey);
                      }
                    }}
                  >
                    <title>
                      {`${row.fullLabel}: ${chartSpec.series
                        .map((s) => `${s.label} ${s.getVal(row)}`)
                        .join(' · ')}`}
                    </title>
                    <rect
                      x={slotStart + 3}
                      y={padTop - 6}
                      width={slotW - 6}
                      height={plotH + 42}
                      rx={7}
                      fill={isSelected ? '#eff6ff' : isHovered ? '#f8fafc' : 'transparent'}
                      stroke={isSelected ? '#9bcbf0' : 'transparent'}
                      strokeWidth={1}
                    />
                    {chartSpec.series.map((s, sIdx) => {
                      const val = s.getVal(row);
                      const bx = startX + sIdx * (barW + barGap);
                      const yTop = yFor(val);
                      const bH = val > 0 ? Math.max(3, baseY - yTop) : 0;
                      return (
                        <g key={`${row.monthKey}-${s.key}`}>
                          <rect
                            x={bx}
                            y={bH > 0 ? baseY - bH : baseY - 2}
                            width={barW}
                            height={bH > 0 ? bH : 2}
                            rx={3}
                            fill={bH > 0 ? s.color : '#e2e8f0'}
                            opacity={isDimmed ? 0.45 : 1}
                          />
                          {val > 0 && (
                            <text
                              x={bx + barW / 2}
                              y={Math.max(11, baseY - bH - 4)}
                              textAnchor="middle"
                              fontSize={9}
                              fontWeight={700}
                              fill="#334155"
                              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                              opacity={isDimmed ? 0.5 : 1}
                            >
                              {val}
                            </text>
                          )}
                        </g>
                      );
                    })}
                    <text
                      x={cx}
                      y={baseY + 16}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={isSelected ? 700 : 600}
                      fill={isSelected ? '#255b87' : '#1e293b'}
                    >
                      {row.shortLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}

      {/* Tab-Specific Full Monthly Table */}
      <div className="overflow-x-auto">
        {activeTab === 'overview_blood' && (
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1.5 pr-3 font-semibold whitespace-nowrap">เดือน / ปี</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">ทั้งหมด</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">Elective / E</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pblue-800">เยี่ยม Pre-op</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pgreen-800">เยี่ยม Post-op</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">PRC (u)</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">LPRC (u)</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">FFP (u)</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">Plt (u)</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">Cryo (u)</th>
                <th className="py-1.5 pl-2 font-semibold text-right whitespace-nowrap text-ppink-800">รวมจองเลือด</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {tableRows.map((r) => (
                <tr
                  key={`ov-${r.monthKey}`}
                  onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)}
                  className={`cursor-pointer transition-colors ${
                    activeMonth === r.monthKey ? 'bg-pblue-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <td className="py-2 pr-3 font-sans font-semibold text-[#243040] whitespace-nowrap">
                    {r.fullLabel}
                  </td>
                  <td className="py-2 px-2 text-right font-bold">{r.total}</td>
                  <td className="py-2 px-2 text-right whitespace-nowrap">
                    <span className="text-pblue-800">{r.electiveCount}</span>
                    <span className="text-slate-400"> / </span>
                    <span className="text-prose-800">{r.emergencyCount}</span>
                  </td>
                  <td className="py-2 px-2 text-right whitespace-nowrap">
                    {r.preOpVisited}/{r.total} ({r.preOpPct.toFixed(0)}%)
                  </td>
                  <td className="py-2 px-2 text-right whitespace-nowrap">
                    {r.postOpDone}/{r.postOpTarget} ({r.postOpPct.toFixed(0)}%)
                  </td>
                  <td className="py-2 px-2 text-right">{r.prcUnits}</td>
                  <td className="py-2 px-2 text-right">{r.lprcUnits}</td>
                  <td className="py-2 px-2 text-right">{r.ffpUnits}</td>
                  <td className="py-2 px-2 text-right">{r.pltUnits}</td>
                  <td className="py-2 px-2 text-right">{r.cryoUnits}</td>
                  <td className="py-2 pl-2 text-right font-bold text-ppink-800">
                    {r.totalBloodUnits} u
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-300 bg-slate-50/80 font-mono tabular-nums font-semibold">
                <td className="py-2 pr-3 font-sans">รวมทั้งหมด</td>
                <td className="py-2 px-2 text-right">{totals.total}</td>
                <td className="py-2 px-2 text-right">
                  {totals.electiveCount} / {totals.emergencyCount}
                </td>
                <td className="py-2 px-2 text-right">
                  {totals.preOpVisited}/{totals.total} (
                  {totals.total > 0 ? Math.round((totals.preOpVisited / totals.total) * 100) : 0}%)
                </td>
                <td className="py-2 px-2 text-right">
                  {totals.postOpDone}/{totals.postOpTarget} (
                  {totals.postOpTarget > 0
                    ? Math.round((totals.postOpDone / totals.postOpTarget) * 100)
                    : 0}
                  %)
                </td>
                <td className="py-2 px-2 text-right">{totals.prcUnits}</td>
                <td className="py-2 px-2 text-right">{totals.lprcUnits}</td>
                <td className="py-2 px-2 text-right">{totals.ffpUnits}</td>
                <td className="py-2 px-2 text-right">{totals.pltUnits}</td>
                <td className="py-2 px-2 text-right">{totals.cryoUnits}</td>
                <td className="py-2 pl-2 text-right text-ppink-800">{totals.totalBloodUnits} u</td>
              </tr>
            </tfoot>
          </table>
        )}

        {activeTab === 'asa_technique' && (
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1.5 pr-3 font-semibold whitespace-nowrap">เดือน / ปี</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">รวม</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">ASA I</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">ASA II</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">ASA III</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">ASA IV</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">V–VI</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pblue-800">1. GA</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-prose-800">2. GA+RA</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pgreen-800">3. RA &amp; RA+PNB</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pyellow-800">4. PNB</th>
                <th className="py-1.5 pl-2 font-semibold text-right whitespace-nowrap text-ppink-800">5. MAC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {tableRows.map((r) => (
                <tr
                  key={`at-${r.monthKey}`}
                  onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)}
                  className={`cursor-pointer transition-colors ${
                    activeMonth === r.monthKey ? 'bg-pblue-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <td className="py-2 pr-3 font-sans font-semibold text-[#243040] whitespace-nowrap">
                    {r.fullLabel}
                  </td>
                  <td className="py-2 px-2 text-right font-bold">{r.total}</td>
                  <td className="py-2 px-2 text-right">{r.asa.I}</td>
                  <td className="py-2 px-2 text-right">{r.asa.II}</td>
                  <td className="py-2 px-2 text-right">{r.asa.III}</td>
                  <td className="py-2 px-2 text-right">{r.asa.IV}</td>
                  <td className="py-2 px-2 text-right">{r.asa.V_VI}</td>
                  <td className="py-2 px-2 text-right font-semibold text-pblue-800">
                    {r.tech.GA}
                  </td>
                  <td className="py-2 px-2 text-right font-semibold text-prose-800">
                    {r.tech.GA_RA}
                  </td>
                  <td className="py-2 px-2 text-right font-semibold text-pgreen-800">
                    {r.tech.RA_RA_PNB}
                  </td>
                  <td className="py-2 px-2 text-right font-semibold text-pyellow-800">
                    {r.tech.PNB}
                  </td>
                  <td className="py-2 pl-2 text-right font-semibold text-ppink-800">
                    {r.tech.MAC}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-300 bg-slate-50/80 font-mono tabular-nums font-semibold">
                <td className="py-2 pr-3 font-sans">รวมทั้งหมด</td>
                <td className="py-2 px-2 text-right">{totals.total}</td>
                <td className="py-2 px-2 text-right">{totals.asa.I}</td>
                <td className="py-2 px-2 text-right">{totals.asa.II}</td>
                <td className="py-2 px-2 text-right">{totals.asa.III}</td>
                <td className="py-2 px-2 text-right">{totals.asa.IV}</td>
                <td className="py-2 px-2 text-right">{totals.asa.V_VI}</td>
                <td className="py-2 px-2 text-right text-pblue-800">{totals.tech.GA}</td>
                <td className="py-2 px-2 text-right text-prose-800">{totals.tech.GA_RA}</td>
                <td className="py-2 px-2 text-right text-pgreen-800">{totals.tech.RA_RA_PNB}</td>
                <td className="py-2 px-2 text-right text-pyellow-800">{totals.tech.PNB}</td>
                <td className="py-2 pl-2 text-right text-ppink-800">{totals.tech.MAC}</td>
              </tr>
            </tfoot>
          </table>
        )}

        {activeTab === 'duration' && (
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1.5 pr-3 font-semibold whitespace-nowrap">เดือน / ปี</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">บันทึกเวลา</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pblue-800">เฉลี่ยรวม</th>
                {ANESTHESIA_DURATION_BRACKETS.map((b) => (
                  <th key={`dh-${b.key}`} className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">
                    {b.shortLabel}
                  </th>
                ))}
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pblue-800">1. GA &amp; GA+RA</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pgreen-800">2. RA &amp; RA+PNB</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pyellow-800">3. PNB</th>
                <th className="py-1.5 pl-2 font-semibold text-right whitespace-nowrap text-ppink-800">4. MAC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {tableRows.map((r) => (
                <tr
                  key={`du-${r.monthKey}`}
                  onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)}
                  className={`cursor-pointer transition-colors ${
                    activeMonth === r.monthKey ? 'bg-pblue-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <td className="py-2 pr-3 font-sans font-semibold text-[#243040] whitespace-nowrap">
                    {r.fullLabel}
                  </td>
                  <td className="py-2 px-2 text-right">
                    {r.timedCases}/{r.total}
                  </td>
                  <td className="py-2 px-2 text-right font-semibold text-pblue-800 whitespace-nowrap">
                    {formatAnesthesiaDuration(r.avgMinutes)}
                  </td>
                  {ANESTHESIA_DURATION_BRACKETS.map((b) => (
                    <td key={`dc-${r.monthKey}-${b.key}`} className="py-2 px-2 text-right">
                      {r.brackets[b.key]}
                    </td>
                  ))}
                  {(['GA_GA_RA', 'RA_RA_PNB', 'PNB', 'MAC'] as AnesthesiaDurationDetailGroupKey[]).map(
                    (gk) => {
                      const g = r.durGroups[gk];
                      return (
                        <td key={`dg-${r.monthKey}-${gk}`} className="py-2 px-2 text-right whitespace-nowrap">
                          <span className="font-semibold">{g.cases}</span>
                          <span className="text-slate-500 text-[10.5px] ml-1">
                            ({g.avgMinutes !== null ? formatAnesthesiaDuration(g.avgMinutes) : '-'})
                          </span>
                        </td>
                      );
                    },
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-300 bg-slate-50/80 font-mono tabular-nums font-semibold">
                <td className="py-2 pr-3 font-sans">รวมทั้งหมด</td>
                <td className="py-2 px-2 text-right">
                  {totals.timedCases}/{totals.total}
                </td>
                <td className="py-2 px-2 text-right text-pblue-800 whitespace-nowrap">
                  {totals.timedCases > 0
                    ? formatAnesthesiaDuration(Math.round(totals.totalMinutes / totals.timedCases))
                    : '-'}
                </td>
                {ANESTHESIA_DURATION_BRACKETS.map((b) => (
                  <td key={`df-${b.key}`} className="py-2 px-2 text-right">
                    {totals.brackets[b.key]}
                  </td>
                ))}
                {(['GA_GA_RA', 'RA_RA_PNB', 'PNB', 'MAC'] as AnesthesiaDurationDetailGroupKey[]).map(
                  (gk) => {
                    const g = totals.durGroups[gk];
                    const avg = g.timed > 0 ? Math.round(g.totalMinutes / g.timed) : null;
                    return (
                      <td key={`dgf-${gk}`} className="py-2 px-2 text-right whitespace-nowrap">
                        {g.cases}
                        <span className="text-slate-500 font-normal text-[10.5px] ml-1">
                          ({avg !== null ? formatAnesthesiaDuration(avg) : '-'})
                        </span>
                      </td>
                    );
                  },
                )}
              </tr>
            </tfoot>
          </table>
        )}

        {activeTab === 'postpone_cancel' && (
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1.5 pr-3 font-semibold whitespace-nowrap">เดือน / ปี</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pyellow-800">เลื่อนผ่าตัด</th>
                <th className="py-1.5 px-2 font-semibold whitespace-nowrap">เหตุผลเลื่อนหลัก</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-rose-700">ยกเลิกผ่าตัด</th>
                <th className="py-1.5 px-2 font-semibold whitespace-nowrap">เหตุผลยกเลิกหลัก</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-ppink-800">ไม่ได้เยี่ยม Pre</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">ฉบับร่าง</th>
                <th className="py-1.5 pl-2 font-semibold whitespace-nowrap">เหตุผลไม่ได้เยี่ยมหลัก</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {tableRows.map((r) => (
                <tr
                  key={`pc-${r.monthKey}`}
                  onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)}
                  className={`cursor-pointer transition-colors ${
                    activeMonth === r.monthKey ? 'bg-pblue-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <td className="py-2 pr-3 font-sans font-semibold text-[#243040] whitespace-nowrap">
                    {r.fullLabel}
                  </td>
                  <td className="py-2 px-2 text-right font-semibold text-pyellow-800 whitespace-nowrap">
                    {r.postponed} ({r.postponedPct.toFixed(0)}%)
                  </td>
                  <td className="py-2 px-2 font-sans text-slate-700 max-w-[180px] truncate">
                    {r.topPostponeReason}
                  </td>
                  <td className="py-2 px-2 text-right font-semibold text-rose-700">
                    {r.cancelledCount}
                  </td>
                  <td className="py-2 px-2 font-sans text-slate-700 max-w-[180px] truncate">
                    {r.topCancelReason}
                  </td>
                  <td className="py-2 px-2 text-right font-semibold text-ppink-800">
                    {r.notVisitedCount}
                  </td>
                  <td className="py-2 px-2 text-right">{r.draftCount}</td>
                  <td className="py-2 pl-2 font-sans text-slate-700 max-w-[180px] truncate">
                    {r.topNotVisitedReason}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-300 bg-slate-50/80 font-mono tabular-nums font-semibold">
                <td className="py-2 pr-3 font-sans">รวมทั้งหมด</td>
                <td className="py-2 px-2 text-right text-pyellow-800">{totals.postponed}</td>
                <td className="py-2 px-2 font-sans text-slate-500">-</td>
                <td className="py-2 px-2 text-right text-rose-700">{totals.cancelledCount}</td>
                <td className="py-2 px-2 font-sans text-slate-500">-</td>
                <td className="py-2 px-2 text-right text-ppink-800">{totals.notVisitedCount}</td>
                <td className="py-2 px-2 text-right">{totals.draftCount}</td>
                <td className="py-2 pl-2 font-sans text-slate-500">-</td>
              </tr>
            </tfoot>
          </table>
        )}

        {activeTab === 'demographics_organs' && (
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1.5 pr-3 font-semibold whitespace-nowrap">เดือน / ปี</th>
                <th className="py-1.5 px-1.5 font-semibold text-right whitespace-nowrap">≤1ป</th>
                <th className="py-1.5 px-1.5 font-semibold text-right whitespace-nowrap">1-12</th>
                <th className="py-1.5 px-1.5 font-semibold text-right whitespace-nowrap">12-64</th>
                <th className="py-1.5 px-1.5 font-semibold text-right whitespace-nowrap">≥65</th>
                <th className="py-1.5 px-1.5 font-semibold text-right whitespace-nowrap text-pblue-800">ช/ญ</th>
                {ORGAN_SYSTEMS.map((s) => (
                  <th
                    key={`oh-${s.key}`}
                    className="py-1.5 px-1.5 font-semibold text-right whitespace-nowrap"
                    title={s.title}
                  >
                    {s.code}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {tableRows.map((r) => (
                <tr
                  key={`do-${r.monthKey}`}
                  onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)}
                  className={`cursor-pointer transition-colors ${
                    activeMonth === r.monthKey ? 'bg-pblue-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <td className="py-2 pr-3 font-sans font-semibold text-[#243040] whitespace-nowrap">
                    {r.fullLabel}
                  </td>
                  <td className="py-2 px-1.5 text-right">{r.age.le1}</td>
                  <td className="py-2 px-1.5 text-right">{r.age.a1to12}</td>
                  <td className="py-2 px-1.5 text-right">{r.age.a12to64}</td>
                  <td className="py-2 px-1.5 text-right">{r.age.ge65}</td>
                  <td className="py-2 px-1.5 text-right whitespace-nowrap">
                    {r.gender.male}/{r.gender.female}
                  </td>
                  {ORGAN_SYSTEMS.map((s) => (
                    <td key={`oc-${r.monthKey}-${s.key}`} className="py-2 px-1.5 text-right">
                      {r.organSystems[s.key] || 0}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-300 bg-slate-50/80 font-mono tabular-nums font-semibold">
                <td className="py-2 pr-3 font-sans">รวมทั้งหมด</td>
                <td className="py-2 px-1.5 text-right">{totals.age.le1}</td>
                <td className="py-2 px-1.5 text-right">{totals.age.a1to12}</td>
                <td className="py-2 px-1.5 text-right">{totals.age.a12to64}</td>
                <td className="py-2 px-1.5 text-right">{totals.age.ge65}</td>
                <td className="py-2 px-1.5 text-right">
                  {totals.gender.male}/{totals.gender.female}
                </td>
                {ORGAN_SYSTEMS.map((s) => (
                  <td key={`of-${s.key}`} className="py-2 px-1.5 text-right">
                    {totals.organSystems[s.key] || 0}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        )}

        {activeTab === 'complications' && (
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1.5 pr-3 font-semibold whitespace-nowrap">เดือน / ปี</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-prose-800">พบ Comp (ราย)</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pyellow-800">Peri-op (ราย/ครั้ง)</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-prose-800">Post-op (ราย/ครั้ง)</th>
                <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pgreen-800">None problem</th>
                <th className="py-1.5 px-2 font-semibold whitespace-nowrap">เหตุการณ์พบบ่อย</th>
                <th className="py-1.5 px-2 font-semibold whitespace-nowrap">Outcome เด่น</th>
                <th className="py-1.5 pl-2 font-semibold whitespace-nowrap">Severity (A–I)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {tableRows.map((r) => (
                <tr
                  key={`cm-${r.monthKey}`}
                  onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)}
                  className={`cursor-pointer transition-colors ${
                    activeMonth === r.monthKey ? 'bg-pblue-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <td className="py-2 pr-3 font-sans font-semibold text-[#243040] whitespace-nowrap">
                    {r.fullLabel}
                  </td>
                  <td className="py-2 px-2 text-right font-semibold text-prose-800">
                    {r.casesWithAnyComp}
                  </td>
                  <td className="py-2 px-2 text-right whitespace-nowrap">
                    {r.casesWithPeriComp}/{r.periEvents}
                  </td>
                  <td className="py-2 px-2 text-right whitespace-nowrap">
                    {r.casesWithPostComp}/{r.postEvents}
                  </td>
                  <td className="py-2 px-2 text-right text-pgreen-800">{r.noneProblemCases}</td>
                  <td className="py-2 px-2 font-sans text-slate-700 max-w-[180px] truncate">
                    {r.topComplicationLabel}
                  </td>
                  <td className="py-2 px-2 font-sans text-slate-700 max-w-[150px] truncate">
                    {r.topOutcomeLabel}
                  </td>
                  <td className="py-2 pl-2 text-slate-700 whitespace-nowrap">
                    {r.topSeverityLabel}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-300 bg-slate-50/80 font-mono tabular-nums font-semibold">
                <td className="py-2 pr-3 font-sans">รวมทั้งหมด</td>
                <td className="py-2 px-2 text-right text-prose-800">{totals.casesWithAnyComp}</td>
                <td className="py-2 px-2 text-right">
                  {totals.casesWithPeriComp}/{totals.periEvents}
                </td>
                <td className="py-2 px-2 text-right">
                  {totals.casesWithPostComp}/{totals.postEvents}
                </td>
                <td className="py-2 px-2 text-right text-pgreen-800">
                  {totals.noneProblemCases}
                </td>
                <td className="py-2 px-2 font-sans text-slate-500">-</td>
                <td className="py-2 px-2 font-sans text-slate-500">-</td>
                <td className="py-2 pl-2 font-sans text-slate-500">-</td>
              </tr>
            </tfoot>
          </table>
        )}

        {activeTab === 'ward_operation' && (
          <div className="space-y-4">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="text-slate-500 border-b border-pborder">
                  <th className="py-1.5 pr-3 font-semibold whitespace-nowrap">เดือน / ปี</th>
                  <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">รวม</th>
                  {dataset.topWards.map((w) => (
                    <th
                      key={`wh-${w.key}`}
                      className="py-1.5 px-2 font-semibold text-right whitespace-nowrap max-w-[110px] truncate"
                      title={w.label}
                    >
                      {w.label}
                    </th>
                  ))}
                  <th className="py-1.5 pl-2 font-semibold whitespace-nowrap">หัตถการเด่นของเดือน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
                {tableRows.map((r) => (
                  <tr
                    key={`wo-${r.monthKey}`}
                    onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)}
                    className={`cursor-pointer transition-colors ${
                      activeMonth === r.monthKey ? 'bg-pblue-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2 pr-3 font-sans font-semibold text-[#243040] whitespace-nowrap">
                      {r.fullLabel}
                    </td>
                    <td className="py-2 px-2 text-right font-bold">{r.total}</td>
                    {dataset.topWards.map((w) => (
                      <td key={`wc-${r.monthKey}-${w.key}`} className="py-2 px-2 text-right">
                        {r.wardCounts[w.key] || 0}
                      </td>
                    ))}
                    <td className="py-2 pl-2 font-sans text-slate-700 max-w-[220px] truncate">
                      {r.topOpsSummary}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-300 bg-slate-50/80 font-mono tabular-nums font-semibold">
                  <td className="py-2 pr-3 font-sans">รวมทั้งหมด</td>
                  <td className="py-2 px-2 text-right">{totals.total}</td>
                  {dataset.topWards.map((w) => (
                    <td key={`wf-${w.key}`} className="py-2 px-2 text-right">
                      {totals.wardCounts[w.key] || 0}
                    </td>
                  ))}
                  <td className="py-2 pl-2 font-sans text-slate-500">-</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export type InlineMonthlySectionTopic =
  | 'schedule_split'
  | 'postponement'
  | 'not_visited'
  | 'cancellation'
  | 'asa'
  | 'anesthesia_tech'
  | 'anesthesia_duration'
  | 'age'
  | 'gender'
  | 'comorbidities'
  | 'organ_systems'
  | 'complications'
  | 'ward'
  | 'operation';

export function MonthlyToggleButton({
  isOpen,
  onToggle,
}: {
  isOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={isOpen}
      className={`no-print inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
        isOpen
          ? 'bg-pblue-50 border-pblue-300 text-pblue-800 font-semibold'
          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
      }`}
    >
      <Calendar className="w-3 h-3" />
      <span>รายเดือน</span>
      {isOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
    </button>
  );
}

export function InlineMonthlyTopicDrawer({
  topic,
  dataset,
  activeMonth,
  onSelectMonth,
}: {
  topic: InlineMonthlySectionTopic;
  dataset: MonthlyAllTopicsDataset;
  activeMonth: string;
  onSelectMonth: (monthKey: string) => void;
}) {
  const rows = useMemo(() => {
    const list = [...dataset.rows].sort((a, b) => {
      if (a.monthKey === 'UNDATED') return 1;
      if (b.monthKey === 'UNDATED') return -1;
      return b.monthKey.localeCompare(a.monthKey);
    });
    return list;
  }, [dataset.rows]);

  if (rows.length === 0) return null;

  const rowCls = (mKey: string) =>
    `cursor-pointer transition-colors ${
      activeMonth === mKey ? 'bg-pblue-50 text-pblue-900' : 'hover:bg-slate-50'
    }`;

  return (
    <div className="mt-2 pt-3 border-t border-slate-200 space-y-2">
      <div className="flex items-center justify-between text-[11px] text-slate-500">
        <span className="font-semibold text-slate-700">
          สรุปแยกเป็นรายเดือน (คลิกเดือนเพื่อกรองข้อมูล)
        </span>
        {activeMonth !== 'ALL' && (
          <button
            type="button"
            onClick={() => onSelectMonth('ALL')}
            className="no-print text-pblue-800 hover:underline font-medium"
          >
            แสดงทุกเดือน
          </button>
        )}
      </div>

      <div className="overflow-x-auto max-h-60 overflow-y-auto">
        {topic === 'schedule_split' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-2 font-semibold text-right whitespace-nowrap text-pblue-800">Elective</th>
                <th className="py-1 px-2 font-semibold text-right whitespace-nowrap text-prose-800">Emergency (E)</th>
                <th className="py-1 px-2 font-semibold text-right whitespace-nowrap">รวม Pre-op</th>
                <th className="py-1 pl-2 font-semibold text-right whitespace-nowrap text-pgreen-800">Post-op (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-2 text-right font-semibold text-pblue-800">{r.scheduleElectiveAll}</td>
                  <td className="py-1.5 px-2 text-right font-semibold text-prose-800">{r.scheduleEmergencyAll}</td>
                  <td className="py-1.5 px-2 text-right">{r.scheduleElectiveAll + r.scheduleEmergencyAll}</td>
                  <td className="py-1.5 pl-2 text-right text-pgreen-800">{r.postOpDone}/{r.postOpTarget} ({r.postOpPct.toFixed(0)}%)</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {topic === 'postponement' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-2 font-semibold text-right whitespace-nowrap">เคสทั้งหมด</th>
                <th className="py-1 px-2 font-semibold text-right whitespace-nowrap text-pyellow-800">เลื่อน (ราย / %)</th>
                <th className="py-1 pl-2 font-semibold whitespace-nowrap">เหตุผลเด่น</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-2 text-right">{r.total}</td>
                  <td className="py-1.5 px-2 text-right font-semibold text-pyellow-800">{r.postponed} ({r.postponedPct.toFixed(0)}%)</td>
                  <td className="py-1.5 pl-2 font-sans text-slate-600 max-w-[180px] truncate">{r.topPostponeReason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {topic === 'not_visited' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-2 font-semibold text-right whitespace-nowrap text-ppink-800">ไม่ได้เยี่ยม Pre</th>
                <th className="py-1 px-2 font-semibold text-right whitespace-nowrap">ฉบับร่าง</th>
                <th className="py-1 pl-2 font-semibold whitespace-nowrap">เหตุผลเด่น</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-2 text-right font-semibold text-ppink-800">{r.notVisitedCount}</td>
                  <td className="py-1.5 px-2 text-right">{r.draftCount}</td>
                  <td className="py-1.5 pl-2 font-sans text-slate-600 max-w-[180px] truncate">{r.topNotVisitedReason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {topic === 'cancellation' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-2 font-semibold text-right whitespace-nowrap text-rose-700">ยอดยกเลิกผ่าตัด</th>
                <th className="py-1 pl-2 font-semibold whitespace-nowrap">เหตุผลหลัก</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-2 text-right font-semibold text-rose-700">{r.cancelledCount} ราย</td>
                  <td className="py-1.5 pl-2 font-sans text-slate-600">{r.topCancelReason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {topic === 'asa' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-1.5 font-semibold text-right">I</th>
                <th className="py-1 px-1.5 font-semibold text-right">II</th>
                <th className="py-1 px-1.5 font-semibold text-right">III</th>
                <th className="py-1 px-1.5 font-semibold text-right">IV</th>
                <th className="py-1 px-1.5 font-semibold text-right">V–VI</th>
                <th className="py-1 pl-1.5 font-semibold text-right text-pyellow-800">เสี่ยงสูง</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.asa.I}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.asa.II}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.asa.III}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.asa.IV}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.asa.V_VI}</td>
                  <td className="py-1.5 pl-1.5 text-right font-semibold text-pyellow-800">{r.highRiskAsa}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {topic === 'anesthesia_tech' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-1.5 font-semibold text-right whitespace-nowrap text-pblue-800">1. GA</th>
                <th className="py-1 px-1.5 font-semibold text-right whitespace-nowrap text-prose-800">2. GA+RA</th>
                <th className="py-1 px-1.5 font-semibold text-right whitespace-nowrap text-pgreen-800">3. RA &amp; RA+PNB</th>
                <th className="py-1 px-1.5 font-semibold text-right whitespace-nowrap text-pyellow-800">4. PNB</th>
                <th className="py-1 px-1.5 font-semibold text-right whitespace-nowrap text-ppink-800">5. MAC</th>
                <th className="py-1 pl-1.5 font-semibold text-right whitespace-nowrap">รวม</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-1.5 text-right font-semibold text-pblue-800">{r.tech.GA}</td>
                  <td className="py-1.5 px-1.5 text-right font-semibold text-prose-800">{r.tech.GA_RA}</td>
                  <td className="py-1.5 px-1.5 text-right font-semibold text-pgreen-800">{r.tech.RA_RA_PNB}</td>
                  <td className="py-1.5 px-1.5 text-right font-semibold text-pyellow-800">{r.tech.PNB}</td>
                  <td className="py-1.5 px-1.5 text-right font-semibold text-ppink-800">{r.tech.MAC}</td>
                  <td className="py-1.5 pl-1.5 text-right font-bold">{r.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {topic === 'anesthesia_duration' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-1.5 font-semibold text-right whitespace-nowrap">เฉลี่ยรวม</th>
                {ANESTHESIA_DURATION_BRACKETS.map((b) => (
                  <th key={`ib-${b.key}`} className="py-1 px-1.5 font-semibold text-right whitespace-nowrap">{b.shortLabel}</th>
                ))}
                <th className="py-1 px-1.5 font-semibold text-right whitespace-nowrap text-pblue-800">1. GA &amp; GA+RA</th>
                <th className="py-1 px-1.5 font-semibold text-right whitespace-nowrap text-pgreen-800">2. RA &amp; RA+PNB</th>
                <th className="py-1 px-1.5 font-semibold text-right whitespace-nowrap text-pyellow-800">3. PNB</th>
                <th className="py-1 pl-1.5 font-semibold text-right whitespace-nowrap text-ppink-800">4. MAC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-1.5 text-right font-semibold text-pblue-800 whitespace-nowrap">{formatAnesthesiaDuration(r.avgMinutes)}</td>
                  {ANESTHESIA_DURATION_BRACKETS.map((b) => (
                    <td key={`ibc-${r.monthKey}-${b.key}`} className="py-1.5 px-1.5 text-right">{r.brackets[b.key]}</td>
                  ))}
                  {(['GA_GA_RA', 'RA_RA_PNB', 'PNB', 'MAC'] as AnesthesiaDurationDetailGroupKey[]).map((gk) => (
                    <td key={`idg-${r.monthKey}-${gk}`} className="py-1.5 px-1.5 text-right whitespace-nowrap">
                      {r.durGroups[gk].cases} ({formatAnesthesiaDuration(r.durGroups[gk].avgMinutes)})
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {topic === 'age' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-1.5 font-semibold text-right">≤ 1 ปี</th>
                <th className="py-1 px-1.5 font-semibold text-right">1–12 ปี</th>
                <th className="py-1 px-1.5 font-semibold text-right">12–64 ปี</th>
                <th className="py-1 pl-1.5 font-semibold text-right">≥ 65 ปี</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.age.le1}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.age.a1to12}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.age.a12to64}</td>
                  <td className="py-1.5 pl-1.5 text-right">{r.age.ge65}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {topic === 'gender' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-2 font-semibold text-right text-pblue-800">ชาย</th>
                <th className="py-1 px-2 font-semibold text-right text-ppink-800">หญิง</th>
                <th className="py-1 pl-2 font-semibold text-right">ไม่ระบุ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-2 text-right font-semibold text-pblue-800">{r.gender.male}</td>
                  <td className="py-1.5 px-2 text-right font-semibold text-ppink-800">{r.gender.female}</td>
                  <td className="py-1.5 pl-2 text-right">{r.gender.unspecified}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {topic === 'comorbidities' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-1.5 font-semibold text-right">DM</th>
                <th className="py-1 px-1.5 font-semibold text-right">HT</th>
                <th className="py-1 px-1.5 font-semibold text-right">DLP</th>
                <th className="py-1 px-1.5 font-semibold text-right">CKD</th>
                <th className="py-1 px-1.5 font-semibold text-right">Heart</th>
                <th className="py-1 px-1.5 font-semibold text-right">Allergy</th>
                <th className="py-1 pl-1.5 font-semibold text-right">MP III-IV</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.comorbidities.dm}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.comorbidities.ht}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.comorbidities.dlp}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.comorbidities.ckd}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.comorbidities.heartDisease}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.comorbidities.allergy}</td>
                  <td className="py-1.5 pl-1.5 text-right">{r.comorbidities.mallampatiHigh}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {topic === 'organ_systems' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-1.5 font-semibold text-right whitespace-nowrap">พบปัญหา</th>
                {ORGAN_SYSTEMS.map((s) => (
                  <th key={`ioh-${s.key}`} className="py-1 px-1.5 font-semibold text-right whitespace-nowrap" title={s.title}>
                    {s.code}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-1.5 text-right font-semibold">{r.anyOrganProblemCount}</td>
                  {ORGAN_SYSTEMS.map((s) => (
                    <td key={`ioc-${r.monthKey}-${s.key}`} className="py-1.5 px-1.5 text-right">{r.organSystems[s.key] || 0}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {topic === 'complications' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-1.5 font-semibold text-right text-prose-800">พบ Comp</th>
                <th className="py-1 px-1.5 font-semibold text-right">Peri-op</th>
                <th className="py-1 px-1.5 font-semibold text-right">Post-op</th>
                <th className="py-1 px-1.5 font-semibold text-right text-pgreen-800">ปกติ</th>
                <th className="py-1 px-1.5 font-semibold whitespace-nowrap">พบบ่อย</th>
                <th className="py-1 pl-1.5 font-semibold whitespace-nowrap">Severity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-1.5 text-right font-semibold text-prose-800">{r.casesWithAnyComp}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.casesWithPeriComp}/{r.periEvents}</td>
                  <td className="py-1.5 px-1.5 text-right">{r.casesWithPostComp}/{r.postEvents}</td>
                  <td className="py-1.5 px-1.5 text-right text-pgreen-800">{r.noneProblemCases}</td>
                  <td className="py-1.5 px-1.5 font-sans max-w-[150px] truncate">{r.topComplicationLabel}</td>
                  <td className="py-1.5 pl-1.5 whitespace-nowrap">{r.topSeverityLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {topic === 'ward' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-1.5 font-semibold text-right">รวม</th>
                {dataset.topWards.slice(0, 5).map((w) => (
                  <th key={`iwh-${w.key}`} className="py-1 px-1.5 font-semibold text-right whitespace-nowrap max-w-[90px] truncate" title={w.label}>
                    {w.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-1.5 text-right font-bold">{r.total}</td>
                  {dataset.topWards.slice(0, 5).map((w) => (
                    <td key={`iwc-${r.monthKey}-${w.key}`} className="py-1.5 px-1.5 text-right">{r.wardCounts[w.key] || 0}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {topic === 'operation' && (
          <table className="w-full text-[11.5px] text-left">
            <thead>
              <tr className="text-slate-500 border-b border-pborder">
                <th className="py-1 pr-2 font-semibold whitespace-nowrap">เดือน</th>
                <th className="py-1 px-1.5 font-semibold text-right">รวม</th>
                {dataset.topOperations.slice(0, 4).map((op) => (
                  <th key={`ioh2-${op.key}`} className="py-1 px-1.5 font-semibold text-right whitespace-nowrap max-w-[105px] truncate" title={op.label}>
                    {op.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
              {rows.map((r) => (
                <tr key={r.monthKey} onClick={() => onSelectMonth(activeMonth === r.monthKey ? 'ALL' : r.monthKey)} className={rowCls(r.monthKey)}>
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">{r.fullLabel}</td>
                  <td className="py-1.5 px-1.5 text-right font-bold">{r.total}</td>
                  {dataset.topOperations.slice(0, 4).map((op) => (
                    <td key={`ioc2-${r.monthKey}-${op.key}`} className="py-1.5 px-1.5 text-right">{r.operationCounts[op.key] || 0}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
