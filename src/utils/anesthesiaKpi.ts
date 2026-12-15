import {
  computeClinicalSummary,
  getEffectiveScheduleType,
  getRecordDayKey,
  getTodayIsoDate,
  isAnesthesiaPostponement,
  isPostOpEligible,
  isPostOpVisited,
  isPreOpVisited,
  isSurgeryCancelled,
  isSurgeryPostponed,
  POST_OP_ALL_COMPLICATIONS,
  POST_OP_OUTCOME_OPTIONS,
  PostOpComplicationKey,
  PostOpOutcomeKey,
  PreAnestheticEvaluation,
  summarizePostOpComplications,
} from '../types/evaluation';

export type KpiStandardId = 'std1' | 'std2' | 'std3';
export type KpiTargetComparator = 'gte' | 'gt' | 'lte_zero';
export type KpiUnit = 'percent' | 'count';
export type KpiStatus = 'pass' | 'fail' | 'pending';

export interface KpiManualOverride {
  numerator?: number | null;
  denominator?: number | null;
  directValue?: number | null;
  note?: string;
}

export type KpiManualStore = Record<string, Record<string, KpiManualOverride>>;

export interface KpiMatchedCase {
  record: PreAnestheticEvaluation;
  reason: string;
}

export interface KpiPulledComplicationItem {
  id: string;
  label: string;
  phaseLabel: string;
  kpiCodes: string[];
  cases: KpiMatchedCase[];
}

export interface KpiRowDefinition {
  id: string;
  code: string;
  standardId: KpiStandardId;
  standardTitle: string;
  title: string;
  unit: KpiUnit;
  targetLabel: string;
  comparator: KpiTargetComparator;
  targetThreshold: number;
  supportsAutoPull: boolean;
  sourceHint: string;
}

export interface KpiRowComputed extends KpiRowDefinition {
  autoNumerator: number | null;
  autoDenominator: number | null;
  autoValue: number | null;
  numerator: number | null;
  denominator: number | null;
  actualValue: number | null;
  isOverridden: boolean;
  status: KpiStatus;
  autoDetail: string;
  matchedCases: KpiMatchedCase[];
  manualNote: string;
}

export interface AnesthesiaKpiReport {
  rows: KpiRowComputed[];
  summary: {
    totalIndicators: number;
    measuredCount: number;
    passCount: number;
    failCount: number;
    pendingCount: number;
    autoPulledCount: number;
    totalCasesWithComplication: number;
    totalComplicationEvents: number;
    cutoffIso: string;
    systemPatientCount: number;
    effectivePatientCount: number;
    excludedFutureCount: number;
  };
  pulledComplications: KpiPulledComplicationItem[];
}

export interface KpiYearColumnReport {
  yearCe: number;
  yearBe: number;
  isCurrentYear: boolean;
  cutoffLabel: string;
  systemPatientCount: number;
  manualPatientCount: number | null;
  effectivePatientCount: number;
  report: AnesthesiaKpiReport;
}

export interface FiveYearKpiReport {
  cutoffIso: string;
  currentYearCe: number;
  years: KpiYearColumnReport[];
  excludedFutureCount: number;
}

export const KPI_STANDARD_META: Record<
  KpiStandardId,
  { id: KpiStandardId; numberLabel: string; title: string }
> = {
  std1: {
    id: 'std1',
    numberLabel: 'มาตรฐานที่ 1',
    title: 'การปฏิบัติการพยาบาลระยะก่อนระงับความรู้สึก',
  },
  std2: {
    id: 'std2',
    numberLabel: 'มาตรฐานที่ 2',
    title: 'การปฏิบัติการพยาบาลระยะระงับความรู้สึก',
  },
  std3: {
    id: 'std3',
    numberLabel: 'มาตรฐานที่ 3',
    title: 'การปฏิบัติการพยาบาลระยะหลังระงับความรู้สึกและการดูแลต่อเนื่อง',
  },
};

export const ANESTHESIA_KPI_DEFINITIONS: readonly KpiRowDefinition[] = [
  // มาตรฐานที่ 1
  {
    id: 'kpi_1_1',
    code: '1.1',
    standardId: 'std1',
    standardTitle: KPI_STANDARD_META.std1.title,
    title: 'ร้อยละของการเยี่ยมผู้ป่วยก่อนการให้การระงับความรู้สึกในผู้ป่วยที่รับการผ่าตัดแบบไม่ฉุกเฉิน',
    unit: 'percent',
    targetLabel: '80',
    comparator: 'gte',
    targetThreshold: 80,
    supportsAutoPull: true,
    sourceHint: 'ดึงจากเคส Elective ที่บันทึกเยี่ยม Pre-op แล้ว ÷ เคส Elective ทั้งหมด',
  },
  {
    id: 'kpi_1_2',
    code: '1.2',
    standardId: 'std1',
    standardTitle: KPI_STANDARD_META.std1.title,
    title:
      'ร้อยละของการงดเลื่อนผ่าตัดจากทางด้านวิสัญญี ในกรณีผู้ป่วยมารับบริการผ่าตัด ODS&MIS จากการปฏิบัติตนก่อนผ่าตัดไม่ถูกต้องครบถ้วนสมบูรณ์',
    unit: 'percent',
    targetLabel: '0',
    comparator: 'lte_zero',
    targetThreshold: 0,
    supportsAutoPull: true,
    sourceHint: 'ดึงจากเคส ODS/MIS ที่เลื่อน/ยกเลิกเนื่องจากผู้ป่วยไม่พร้อม/ไม่ NPO หรือทางวิสัญญี',
  },
  {
    id: 'kpi_1_3',
    code: '1.3',
    standardId: 'std1',
    standardTitle: KPI_STANDARD_META.std1.title,
    title:
      'ร้อยละของผป.ที่ได้รับการเตรียมความพร้อม ทราบข้อมูลและสามารถปฏิบัติตัวได้ถูกต้องครบถ้วนก่อนมารับบริการระงับความรู้สึก',
    unit: 'percent',
    targetLabel: '80',
    comparator: 'gte',
    targetThreshold: 80,
    supportsAutoPull: true,
    sourceHint: 'ดึงจากเคสที่เยี่ยม Pre-op แล้วและไม่ได้เลื่อนจากผู้ป่วยไม่พร้อม (แก้ไขยอดตรวจประเมินได้)',
  },
  {
    id: 'kpi_1_4',
    code: '1.4',
    standardId: 'std1',
    standardTitle: KPI_STANDARD_META.std1.title,
    title: 'ร้อยละของการงดเลื่อนผ่าตัดจากการเตรียมผู้ป่วยไม่พร้อม',
    unit: 'percent',
    targetLabel: '0',
    comparator: 'lte_zero',
    targetThreshold: 0,
    supportsAutoPull: true,
    sourceHint: 'ดึงเฉพาะการเลื่อนจากวิสัญญี (ไม่นับการเลื่อนจากทีมผ่าตัด / คิว OR / ไม่ใช่จากวิสัญญี)',
  },
  {
    id: 'kpi_1_5',
    code: '1.5',
    standardId: 'std1',
    standardTitle: KPI_STANDARD_META.std1.title,
    title: 'ร้อยละของผู้ป่วยที่ได้รับ Identify & sign in ก่อนเริ่มระงับความรู้สึก',
    unit: 'percent',
    targetLabel: '100',
    comparator: 'gte',
    targetThreshold: 100,
    supportsAutoPull: false,
    sourceHint: 'ตัวหารดึงจากจำนวนเคสทั้งหมด · กรอกยอดผู้ป่วยที่ทำ Identify & Sign-in ครบถ้วน',
  },

  // มาตรฐานที่ 2
  {
    id: 'kpi_2_1',
    code: '2.1',
    standardId: 'std2',
    standardTitle: KPI_STANDARD_META.std2.title,
    title: 'ร้อยละของการผ่าตัดผู้ป่วย ผิดคน ผิดข้าง ผิดตำแหน่ง',
    unit: 'percent',
    targetLabel: '0',
    comparator: 'lte_zero',
    targetThreshold: 0,
    supportsAutoPull: true,
    sourceHint: 'ดึงจาก Administration Error (Right Patient) และรายละเอียด Complication',
  },
  {
    id: 'kpi_2_2',
    code: '2.2',
    standardId: 'std2',
    standardTitle: KPI_STANDARD_META.std2.title,
    title: 'ร้อยละของผู้ป่วย Failed intubation',
    unit: 'percent',
    targetLabel: '< 0',
    comparator: 'lte_zero',
    targetThreshold: 0,
    supportsAutoPull: true,
    sourceHint: 'ดึงจาก Complication: Failed intubation (Peri-op / Post-op)',
  },
  {
    id: 'kpi_2_3',
    code: '2.3',
    standardId: 'std2',
    standardTitle: KPI_STANDARD_META.std2.title,
    title: 'ร้อยละของผู้ป่วยระงับความรู้สึกแล้วไม่ได้ผ่าตัด',
    unit: 'percent',
    targetLabel: '0',
    comparator: 'lte_zero',
    targetThreshold: 0,
    supportsAutoPull: true,
    sourceHint: 'ดึงจาก Outcome: Cancelled เคส หลังเริ่มเคส',
  },
  {
    id: 'kpi_2_4',
    code: '2.4',
    standardId: 'std2',
    standardTitle: KPI_STANDARD_META.std2.title,
    title:
      'อัตราการเกิดภาวะหัวใจหยุดเต้นระหว่างผ่าตัด ในผู้ป่วยที่มีการประเมิน ASA Physical status class 1-2 ก่อนผ่าตัด',
    unit: 'percent',
    targetLabel: '0',
    comparator: 'lte_zero',
    targetThreshold: 0,
    supportsAutoPull: true,
    sourceHint: 'ดึงจาก Complication: Cardiac arrest ช่วง Peri-op (Intra-op) ในผู้ป่วย ASA Class I–II',
  },
  {
    id: 'kpi_2_5',
    code: '2.5',
    standardId: 'std2',
    standardTitle: KPI_STANDARD_META.std2.title,
    title: 'อุบัติการณ์ความผิดพลาดในการให้เลือดและส่วนประกอบของเลือด',
    unit: 'percent',
    targetLabel: '0',
    comparator: 'lte_zero',
    targetThreshold: 0,
    supportsAutoPull: true,
    sourceHint: 'ดึงจาก Complication: Blood mismatch / Transfusion reaction',
  },
  {
    id: 'kpi_2_6',
    code: '2.6',
    standardId: 'std2',
    standardTitle: KPI_STANDARD_META.std2.title,
    title: 'ร้อยละความสมบูรณ์ของบันทึกทางการพยาบาล',
    unit: 'percent',
    targetLabel: '>60',
    comparator: 'gt',
    targetThreshold: 60,
    supportsAutoPull: true,
    sourceHint: 'คำนวณความสมบูรณ์เฉลี่ยจากข้อมูลที่บันทึกจริงในแบบประเมินทุกเคส',
  },
  {
    id: 'kpi_2_7',
    code: '2.7',
    standardId: 'std2',
    standardTitle: KPI_STANDARD_META.std2.title,
    title: 'ร้อยละของผู้ป่วยที่ดมยาสลบได้รับการเฝ้าระวังระดับ ETCO2',
    unit: 'percent',
    targetLabel: '100',
    comparator: 'gte',
    targetThreshold: 100,
    supportsAutoPull: false,
    sourceHint: 'ตัวหารดึงจากจำนวนเคสดมยาสลบ (GA) · กรอกยอดผู้ป่วยที่เฝ้าระวัง ETCO2',
  },
  {
    id: 'kpi_2_8',
    code: '2.8',
    standardId: 'std2',
    standardTitle: KPI_STANDARD_META.std2.title,
    title: 'จำนวนครั้งของการเกิดอุบัติการณ์ระดับ E ขึ้นไป จากการบริหารยา HAD',
    unit: 'count',
    targetLabel: '0',
    comparator: 'lte_zero',
    targetThreshold: 0,
    supportsAutoPull: true,
    sourceHint: 'ดึงจาก Complication: Drug error / Admin Error ที่ระดับความรุนแรง E–I',
  },
  {
    id: 'kpi_2_9',
    code: '2.9',
    standardId: 'std2',
    standardTitle: KPI_STANDARD_META.std2.title,
    title: 'ร้อยละของผู้ป่วยที่ได้รับการระงับความรู้สึกที่ได้รับการดูแลในห้องพักฟื้น',
    unit: 'percent',
    targetLabel: '100',
    comparator: 'gte',
    targetThreshold: 100,
    supportsAutoPull: false,
    sourceHint: 'ตัวหารดึงจากจำนวนเคสทั้งหมด · กรอกยอดผู้ป่วยที่ได้รับการดูแลในห้องพักฟื้น (PACU)',
  },
  {
    id: 'kpi_2_10',
    code: '2.10',
    standardId: 'std2',
    standardTitle: KPI_STANDARD_META.std2.title,
    title: 'จำนวนครั้งที่เครื่องมือและ/หรืออุปกรณ์ทางวิสัญญีมีปัญหาระหว่างทำผ่าตัด',
    unit: 'count',
    targetLabel: '0',
    comparator: 'lte_zero',
    targetThreshold: 0,
    supportsAutoPull: true,
    sourceHint: 'ดึงจาก Complication: Equipment malfunction ช่วง Peri-op (Intra-op / ระหว่างทำผ่าตัด)',
  },

  // มาตรฐานที่ 3
  {
    id: 'kpi_3_1',
    code: '3.1',
    standardId: 'std3',
    standardTitle: KPI_STANDARD_META.std3.title,
    title: 'ร้อยละของภาวะแทรกซ้อนจากการได้รับยาระงับความรู้สึกที่ป้องกันได้',
    unit: 'percent',
    targetLabel: '0',
    comparator: 'lte_zero',
    targetThreshold: 0,
    supportsAutoPull: true,
    sourceHint:
      'ดึงจากภาวะแทรกซ้อนที่ป้องกันได้ทั้งช่วง Intra-op และ Post-op (Airway/Dental, Burn, Drug error, Esophageal, Eye, Aspiration, Hypothermia, Prolong NMB, Nerve injury, Total spinal ฯลฯ)',
  },
  {
    id: 'kpi_3_2',
    code: '3.2',
    standardId: 'std3',
    standardTitle: KPI_STANDARD_META.std3.title,
    title: 'ร้อยละของผู้ป่วย Re-intubation ใน 2 ชั่วโมง',
    unit: 'percent',
    targetLabel: '0',
    comparator: 'lte_zero',
    targetThreshold: 0,
    supportsAutoPull: true,
    sourceHint: 'ดึงจาก Complication และ Outcome: Reintubation',
  },
  {
    id: 'kpi_3_3',
    code: '3.3',
    standardId: 'std3',
    standardTitle: KPI_STANDARD_META.std3.title,
    title:
      'ร้อยละของผู้ป่วยที่จำหน่ายออกจากห้องพักฟื้นกลับหอผู้ป่วยมีความพร้อมตามเกณฑ์บ่งชี้ (discharge criteria) หรือกลับบ้านตามเกณฑ์การจำหน่ายผู้ป่วยกลับบ้าน (PADSS)',
    unit: 'percent',
    targetLabel: '100',
    comparator: 'gte',
    targetThreshold: 100,
    supportsAutoPull: false,
    sourceHint: 'ตัวหารดึงจากจำนวนเคสทั้งหมด · กรอกยอดผู้ป่วยที่ผ่านเกณฑ์ Discharge Criteria / PADSS',
  },
  {
    id: 'kpi_3_4',
    code: '3.4',
    standardId: 'std3',
    standardTitle: KPI_STANDARD_META.std3.title,
    title: 'ร้อยละของการส่งต่อข้อมูลผู้ป่วยก่อนย้ายออกจากห้องผ่าตัดหรือห้องพักฟื้นกลับหอผู้ป่วย',
    unit: 'percent',
    targetLabel: '100',
    comparator: 'gte',
    targetThreshold: 100,
    supportsAutoPull: false,
    sourceHint: 'ตัวหารดึงจากจำนวนเคสทั้งหมด · กรอกยอดผู้ป่วยที่ส่งต่อข้อมูลครบถ้วน',
  },
  {
    id: 'kpi_3_5',
    code: '3.5',
    standardId: 'std3',
    standardTitle: KPI_STANDARD_META.std3.title,
    title: 'ร้อยละของการเข้ารักษาแบบพักค้างคืนในโรงพยาบาลใน 24 ชั่วโมงแรกหลังจำหน่ายกลับบ้าน (ODS)',
    unit: 'percent',
    targetLabel: '0',
    comparator: 'lte_zero',
    targetThreshold: 0,
    supportsAutoPull: true,
    sourceHint: 'ดึงจากเคส ODS ที่มี Unplan ICU/Admit หรือแก้ไขยอดประจำเดือนได้',
  },
  {
    id: 'kpi_3_6',
    code: '3.6',
    standardId: 'std3',
    standardTitle: KPI_STANDARD_META.std3.title,
    title: 'ร้อยละความพึงพอใจต่อการจัดการความเจ็บปวดหลังผ่าตัด',
    unit: 'percent',
    targetLabel: '>90',
    comparator: 'gt',
    targetThreshold: 90,
    supportsAutoPull: false,
    sourceHint: 'แสดงข้อมูล Pain score >4 ประกอบ · กรอกผลสำรวจความพึงพอใจการจัดการความเจ็บปวด',
  },
  {
    id: 'kpi_3_7',
    code: '3.7',
    standardId: 'std3',
    standardTitle: KPI_STANDARD_META.std3.title,
    title: 'ร้อยละของความครอบคลุมการเยี่ยมผู้ป่วยหลังผ่าตัด',
    unit: 'percent',
    targetLabel: '90',
    comparator: 'gte',
    targetThreshold: 90,
    supportsAutoPull: true,
    sourceHint: 'ดึงจากเคสที่เยี่ยม Post-op แล้ว ÷ เคสที่ถึงเกณฑ์เยี่ยม Post-op ทั้งหมด',
  },
  {
    id: 'kpi_3_8',
    code: '3.8',
    standardId: 'std3',
    standardTitle: KPI_STANDARD_META.std3.title,
    title: 'จำนวนข้อร้องเรียนในการเข้ารับบริการงานวิสัญญีของผู้รับบริการ (ครั้ง)',
    unit: 'count',
    targetLabel: '0',
    comparator: 'lte_zero',
    targetThreshold: 0,
    supportsAutoPull: false,
    sourceHint: 'กรอกจำนวนข้อร้องเรียนประจำเดือน (ค่าเริ่มต้น 0 ครั้ง หากไม่มีข้อร้องเรียน)',
  },
  {
    id: 'kpi_3_9',
    code: '3.9',
    standardId: 'std3',
    standardTitle: KPI_STANDARD_META.std3.title,
    title: 'ร้อยละของระดับความพึงพอใจของผู้รับบริการ',
    unit: 'percent',
    targetLabel: '>90',
    comparator: 'gt',
    targetThreshold: 90,
    supportsAutoPull: false,
    sourceHint: 'กรอกผลสำรวจความพึงพอใจของผู้รับบริการประจำเดือน',
  },
  {
    id: 'kpi_3_10',
    code: '3.10',
    standardId: 'std3',
    standardTitle: KPI_STANDARD_META.std3.title,
    title: 'ร้อยละความพึงพอใจของ stakeholders',
    unit: 'percent',
    targetLabel: '80',
    comparator: 'gte',
    targetThreshold: 80,
    supportsAutoPull: false,
    sourceHint: 'กรอกผลสำรวจความพึงพอใจของ Stakeholders (ทีมศัลยกรรม/หอผู้ป่วย/OR) ประจำเดือน',
  },
] as const;

const PREVENTABLE_COMPLICATION_KEYS = new Set<PostOpComplicationKey>([
  'airway_dental_injury',
  'awareness',
  'blood_mismatch_transfusion_reaction',
  'burn',
  'drug_error',
  'esophageal_intubation',
  'eye_injury',
  'hypothermia',
  'narcotic_overdose',
  'nerve_injury',
  'one_lung_intubation',
  'pdph',
  'pneumothorax',
  'prolong_nmb',
  'pulmonary_aspiration',
  'reintubation',
  'total_spinal_block',
  'volume_overload',
]);

function formatKpiComplicationLabel(
  key: PostOpComplicationKey,
  pc?: PreAnestheticEvaluation['formData']['postOpComplication'] | null,
): string {
  if (key === 'hypotension') return 'Hypotension';
  if (key === 'difficult_intubation') {
    const grade = pc?.difficultIntubationGrade?.trim();
    return grade ? `Difficult intubation LV gr ${grade}` : 'Difficult intubation';
  }
  if (key === 'pain_score_gt4') {
    const ps = pc?.painScoreDetail?.trim();
    return ps ? `Pain score >4 (PS=${ps})` : 'Pain score >4';
  }
  if (key === 'other_complication') {
    const detail = pc?.otherComplicationDetail?.trim();
    return detail ? `อื่นๆ (${detail})` : 'อื่นๆ';
  }
  return POST_OP_ALL_COMPLICATIONS.find((c) => c.key === key)?.label ?? key;
}

const UNPREPARED_POSTPONE_REASONS = new Set([
  'no_blood',
  'abnormal_pe',
  'dyspnea',
  'need_investigation',
  'need_consult',
  'uncontrolled_underlying',
  'not_npo',
  'patient_not_ready',
]);

const UNPREPARED_CANCEL_REASONS = new Set(['unfit_high_risk']);

const ODS_MIS_REGEX =
  /\b(?:ods|mis|one\s*day|day\s*surgery|laparoscop|laporoscop|lap\.?\s*chole|arthroscop|cystoscop|hysteroscop|ureteroscop)\b|ผ่าตัดวันเดียว|ส่องกล้อง/i;
const ODS_ONLY_REGEX = /\b(?:ods|one\s*day|day\s*surgery)\b|ผ่าตัดวันเดียว/i;
const WRONG_PATIENT_SITE_REGEX = /ผิดคน|ผิดข้าง|ผิดตำแหน่ง|wrong\s*(?:patient|site|side)/i;
const FAILED_INTUBATION_REGEX = /failed\s*intubation|ใส่ท่อ.*ไม่สำเร็จ/i;
const REINTUBATION_REGEX = /re-?\s*intubat|ใส่ท่อ.*ซ้ำ/i;
const CARDIAC_ARREST_REGEX = /cardiac\s*arrest|หัวใจหยุดเต้น|cpr/i;
const BLOOD_ERROR_REGEX = /blood\s*mismatch|transfusion\s*reaction|ให้เลือดผิด/i;
const EQUIPMENT_MALFUNCTION_REGEX = /equipment\s*malfunction|เครื่องมือ.*มีปัญหา|อุปกรณ์.*ขัดข้อง/i;
const ODS_ADMIT_REGEX = /\badmit\b|พักค้าง|นอน\s*รพ\.?|รับไว้รักษา/i;
const PREVENTABLE_TEXT_REGEX =
  /airway\s*injury|dental\s*injury|ฟันโยก|ฟันหัก|awareness|รู้ตัว|burn|แผลไหม้|drug\s*error|ให้ยาผิด|narcotic\s*overdose|overdose|เกินขนาด|esophageal\s*intub|eye\s*injury|corneal|กระจกตา|hypotherm|ตัวเย็น|อุณหภูมิ.*ต่ำ|nerve\s*injury|บาดเจ็บเส้นประสาท|one\s*lung|prolong\s*nmb|หย่อนกล้ามเนื้อค้าง|aspiration|สำลัก|total\s*spinal|volume\s*overload|สารน้ำเกิน|pneumothorax|pdph|ป้องกันได้|preventable/i;

function isOdsOrMisRecord(r: PreAnestheticEvaluation): boolean {
  const haystack = [r.operation, r.diagnosis, r.ward, r.formData?.surgeryPostponement?.note]
    .filter(Boolean)
    .join(' ');
  return ODS_MIS_REGEX.test(haystack);
}

function isOdsOnlyRecord(r: PreAnestheticEvaluation): boolean {
  const haystack = [
    r.operation,
    r.diagnosis,
    r.ward,
    r.formData?.surgeryPostponement?.note,
    r.formData?.postOpComplication?.remark,
  ]
    .filter(Boolean)
    .join(' ');
  return ODS_ONLY_REGEX.test(haystack);
}

function isGaRecord(r: PreAnestheticEvaluation): boolean {
  const ap = r.formData?.anestheticPlan;
  return Boolean(
    ap?.gaSelected ||
      r.anesthesiaType === 'GA' ||
      r.anesthesiaType === 'GA+RA' ||
      (ap?.gaMethods?.length ?? 0) > 0,
  );
}

function isGaIntubationRecord(r: PreAnestheticEvaluation): boolean {
  const ap = r.formData?.anestheticPlan;
  return Boolean(
    ap?.gaMethods?.includes('Intubation') ||
      (isGaRecord(r) && !ap?.gaMethods?.includes('LMA') && !ap?.gaMethods?.includes('Mask')),
  );
}

function hasComplicationKey(
  r: PreAnestheticEvaluation,
  key: PostOpComplicationKey,
  fallbackRegex?: RegExp,
): { matched: boolean; phaseLabel: string } {
  const pc = r.formData?.postOpComplication;
  const inPeri = Boolean(pc?.periOpComplications?.includes(key));
  const inPost = Boolean(pc?.postOpComplications?.includes(key));
  if (inPeri || inPost) {
    return {
      matched: true,
      phaseLabel: inPeri && inPost ? 'Peri/Post-op' : inPeri ? 'Peri-op' : 'Post-op',
    };
  }
  const detail = [r.formData?.postAnesthesia?.complicationDetail, pc?.remark]
    .filter(Boolean)
    .join(' ');
  if (fallbackRegex && fallbackRegex.test(detail)) {
    return { matched: true, phaseLabel: 'หมายเหตุ Post-op' };
  }
  return { matched: false, phaseLabel: '' };
}

function hasOutcomeKey(r: PreAnestheticEvaluation, key: PostOpOutcomeKey): boolean {
  return Boolean(r.formData?.postOpComplication?.outcomes?.includes(key));
}

function evaluateKpiStatus(
  value: number | null,
  comparator: KpiTargetComparator,
  threshold: number,
): KpiStatus {
  if (value === null || !Number.isFinite(value)) return 'pending';
  if (comparator === 'lte_zero') return value <= 0 ? 'pass' : 'fail';
  if (comparator === 'gt') return value > threshold ? 'pass' : 'fail';
  return value >= threshold ? 'pass' : 'fail';
}

function roundOneDecimal(n: number): number {
  return Math.round(n * 10) / 10;
}

export function isRecordOnOrBeforeCutoff(
  record: PreAnestheticEvaluation,
  cutoffIso: string,
): boolean {
  const dayKey = getRecordDayKey(record);
  if (dayKey === 'UNDATED') return true;
  return dayKey <= cutoffIso;
}

export function getRecordYearCe(record: PreAnestheticEvaluation): number | null {
  const dayKey = getRecordDayKey(record);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return null;
  const year = Number(dayKey.slice(0, 4));
  return Number.isFinite(year) ? year : null;
}

/**
 * Thai fiscal year (ปีงบประมาณ): Oct 1 (year - 1) to Sep 30 (year).
 * Example: 2026-10-01 .. 2027-09-30 -> Fiscal Year CE 2027 (พ.ศ. 2570 / ปีงบฯ 70).
 */
export function getFiscalYearCeFromDayKey(dayKey: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return null;
  const year = Number(dayKey.slice(0, 4));
  const month = Number(dayKey.slice(5, 7));
  if (!Number.isFinite(year) || !Number.isFinite(month)) return null;
  return month >= 10 ? year + 1 : year;
}

export function getRecordFiscalYearCe(record: PreAnestheticEvaluation): number | null {
  return getFiscalYearCeFromDayKey(getRecordDayKey(record));
}

export function computeAnesthesiaKpiReport(params: {
  activeRecords: PreAnestheticEvaluation[];
  cancelledRecords?: PreAnestheticEvaluation[];
  manualOverrides?: Record<string, KpiManualOverride>;
  annualPatientCountOverride?: number | null;
  todayIso?: string;
}): AnesthesiaKpiReport {
  const {
    activeRecords: rawActiveRecords,
    cancelledRecords: rawCancelledRecords = [],
    manualOverrides = {},
    annualPatientCountOverride = null,
    todayIso = getTodayIsoDate(),
  } = params;

  const activeRecords = rawActiveRecords.filter((r) =>
    isRecordOnOrBeforeCutoff(r, todayIso),
  );
  const cancelledRecords = rawCancelledRecords.filter((r) =>
    isRecordOnOrBeforeCutoff(r, todayIso),
  );
  const excludedFutureCount =
    rawActiveRecords.length -
    activeRecords.length +
    (rawCancelledRecords.length - cancelledRecords.length);

  const totalActive = activeRecords.length;
  const hasAnnualOverride =
    annualPatientCountOverride !== null &&
    annualPatientCountOverride !== undefined &&
    Number.isFinite(annualPatientCountOverride) &&
    annualPatientCountOverride > 0;
  const effectivePatientCount = hasAnnualOverride
    ? Math.round(annualPatientCountOverride)
    : totalActive;
  const scheduledAll = [...activeRecords, ...cancelledRecords];
  const totalScheduled = hasAnnualOverride
    ? Math.max(effectivePatientCount, scheduledAll.length)
    : scheduledAll.length;

  const electiveActive = activeRecords.filter((r) => getEffectiveScheduleType(r) === 'elective');
  const electivePreVisited = electiveActive.filter((r) => isPreOpVisited(r));

  const odsMisScheduled = scheduledAll.filter((r) => isOdsOrMisRecord(r));
  const odsMisUnpreparedCases: KpiMatchedCase[] = [];
  for (const r of odsMisScheduled) {
    const sp = r.formData?.surgeryPostponement;
    const isCancelled = isSurgeryCancelled(r);
    const isPostponed = isSurgeryPostponed(r);
    if (!isCancelled && !isPostponed) continue;
    if (!isAnesthesiaPostponement(sp)) continue;
    const pReasons = sp?.reasons ?? [];
    const cReasons = sp?.cancelReasons ?? [];
    const hasPatientPrepIssue =
      pReasons.some((k) => UNPREPARED_POSTPONE_REASONS.has(k) || k === 'anesthesia_not_ready') ||
      cReasons.some((k) => UNPREPARED_CANCEL_REASONS.has(k));
    if (hasPatientPrepIssue || sp?.postponedBy === 'anesthesia') {
      odsMisUnpreparedCases.push({
        record: r,
        reason: isCancelled ? 'งด/ยกเลิกผ่าตัด ODS&MIS (วิสัญญี)' : 'เลื่อนผ่าตัด ODS&MIS (ทางด้านวิสัญญี)',
      });
    }
  }

  const allPreVisited = activeRecords.filter((r) => isPreOpVisited(r));
  const preReadyCases = allPreVisited.filter((r) => {
    const sp = r.formData?.surgeryPostponement;
    if (!isSurgeryPostponed(r) || !isAnesthesiaPostponement(sp)) return true;
    const reasons = sp?.reasons ?? [];
    return !reasons.includes('not_npo') && !reasons.includes('patient_not_ready');
  });

  const unpreparedPostponedOrCancelledCases: KpiMatchedCase[] = [];
  let excludedNonAnesthesiaPostponeCount = 0;
  for (const r of scheduledAll) {
    const sp = r.formData?.surgeryPostponement;
    const isCancelled = isSurgeryCancelled(r);
    const isPostponed = isSurgeryPostponed(r);
    if (!isCancelled && !isPostponed) continue;
    if (!isAnesthesiaPostponement(sp)) {
      excludedNonAnesthesiaPostponeCount += 1;
      continue;
    }
    const pReasons = (sp?.reasons ?? []).filter((k) => UNPREPARED_POSTPONE_REASONS.has(k));
    const cReasons = (sp?.cancelReasons ?? []).filter((k) => UNPREPARED_CANCEL_REASONS.has(k));
    if (pReasons.length > 0 || cReasons.length > 0) {
      unpreparedPostponedOrCancelledCases.push({
        record: r,
        reason: isCancelled ? 'ยกเลิกผ่าตัด (เตรียมผู้ป่วยไม่พร้อม)' : 'เลื่อนผ่าตัด (เตรียมผู้ป่วยไม่พร้อม)',
      });
    }
  }

  // Standard 2 auto-pulls
  const wrongPatientCases: KpiMatchedCase[] = [];
  const failedIntubationCases: KpiMatchedCase[] = [];
  const cancelledAfterStartCases: KpiMatchedCase[] = [];
  const asa12Records = activeRecords.filter((r) => r.asaClass === 'I' || r.asaClass === 'II');
  const asa12CardiacArrestCases: KpiMatchedCase[] = [];
  const bloodErrorCases: KpiMatchedCase[] = [];
  const hadLevelECases: KpiMatchedCase[] = [];
  const equipmentMalfunctionCases: KpiMatchedCase[] = [];
  const preventableCompCases: KpiMatchedCase[] = [];
  const reintubationCases: KpiMatchedCase[] = [];
  const odsUnplannedAdmitCases: KpiMatchedCase[] = [];
  const painGt4Cases: KpiMatchedCase[] = [];

  let completenessSum = 0;
  let completenessAbove60Count = 0;
  let gaCount = 0;
  let gaIntubationCount = 0;
  let postOpVisitedCount = 0;
  let postOpEligibleCount = 0;
  let odsOnlyCount = 0;
  let totalCasesWithComplication = 0;
  let totalComplicationEvents = 0;

  // Build Complication Feed mapped to KPI codes (splitting Intra-op vs Post-op accurately)
  const compFeedMap = new Map<string, KpiPulledComplicationItem>();
  const addToFeed = (
    id: string,
    label: string,
    phaseLabel: string,
    kpiCodes: string[],
    record: PreAnestheticEvaluation,
    reason: string,
  ) => {
    const existing = compFeedMap.get(id);
    if (existing) {
      for (const code of kpiCodes) {
        if (!existing.kpiCodes.includes(code)) existing.kpiCodes.push(code);
      }
      if (!existing.cases.some((c) => c.record.id === record.id)) {
        existing.cases.push({ record, reason });
      }
      return;
    }
    compFeedMap.set(id, {
      id,
      label,
      phaseLabel,
      kpiCodes: [...kpiCodes],
      cases: [{ record, reason }],
    });
  };

  // Also check cancelled records for Outcome: cancelled_after_start (KPI 2.3) so none are skipped
  const activeIdSet = new Set(activeRecords.map((r) => r.id));
  for (const r of cancelledRecords) {
    if (activeIdSet.has(r.id)) continue;
    if (hasOutcomeKey(r, 'cancelled_after_start')) {
      cancelledAfterStartCases.push({
        record: r,
        reason: 'Outcome: Cancelled เคส หลังเริ่มเคส',
      });
      addToFeed(
        'outcome_cancelled_after_start',
        'Cancelled เคส หลังเริ่มเคส',
        'Outcome',
        ['2.3'],
        r,
        'ระงับความรู้สึกแล้วไม่ได้ผ่าตัด',
      );
    }
  }

  for (const r of activeRecords) {
    const pc = r.formData?.postOpComplication;
    const pa = r.formData?.postAnesthesia;
    const periList = pc?.periOpComplications ?? [];
    const postList = pc?.postOpComplications ?? [];
    const outcomes = pc?.outcomes ?? [];
    const adminErrors = pc?.administrationErrors ?? [];
    const sev = pc?.severityLevel ?? '';
    const detailText = [pa?.complicationDetail, pc?.remark, pc?.otherComplicationDetail]
      .filter(Boolean)
      .join(' ');

    if (isGaRecord(r)) gaCount += 1;
    if (isGaIntubationRecord(r)) gaIntubationCount += 1;
    if (isOdsOnlyRecord(r)) odsOnlyCount += 1;
    if (isPostOpVisited(r)) postOpVisitedCount += 1;
    if (isPostOpEligible(r, todayIso)) postOpEligibleCount += 1;

    const compPct = computeClinicalSummary(r).completenessPercent;
    completenessSum += compPct;
    if (compPct > 60) completenessAbove60Count += 1;

    const hasLegacyOnlyComp =
      periList.length === 0 &&
      postList.length === 0 &&
      (pa?.complicationStatus === 'yes' || Boolean(r.hasComplication));

    if (
      r.hasComplication ||
      periList.length > 0 ||
      postList.length > 0 ||
      pa?.complicationStatus === 'yes' ||
      adminErrors.length > 0
    ) {
      totalCasesWithComplication += 1;
    }
    totalComplicationEvents +=
      periList.length + postList.length + (hasLegacyOnlyComp ? 1 : 0) + adminErrors.length;

    // 2.1 Wrong patient / site / side
    if (adminErrors.includes('right_patient') || WRONG_PATIENT_SITE_REGEX.test(detailText)) {
      const reason = adminErrors.includes('right_patient')
        ? 'Administration Error: Right Patient'
        : 'หมายเหตุระบุผิดคน/ผิดข้าง/ผิดตำแหน่ง';
      wrongPatientCases.push({ record: r, reason });
    }

    // 2.2 Failed intubation
    const failedIntub = hasComplicationKey(r, 'failed_intubation', FAILED_INTUBATION_REGEX);
    if (failedIntub.matched) {
      failedIntubationCases.push({
        record: r,
        reason: `Failed intubation [${failedIntub.phaseLabel}]`,
      });
    }

    // 2.3 Cancelled after anesthesia start
    if (hasOutcomeKey(r, 'cancelled_after_start')) {
      cancelledAfterStartCases.push({
        record: r,
        reason: 'Outcome: Cancelled เคส หลังเริ่มเคส',
      });
      addToFeed(
        'outcome_cancelled_after_start',
        'Cancelled เคส หลังเริ่มเคส',
        'Outcome',
        ['2.3'],
        r,
        'ระงับความรู้สึกแล้วไม่ได้ผ่าตัด',
      );
    }

    // 2.4 Cardiac arrest during surgery (Intra-op / Peri-op) in ASA I-II
    if (r.asaClass === 'I' || r.asaClass === 'II') {
      const periArrest = periList.includes('cardiac_arrest');
      const textArrest = CARDIAC_ARREST_REGEX.test(detailText) && !postList.includes('cardiac_arrest');
      if (periArrest || textArrest) {
        asa12CardiacArrestCases.push({
          record: r,
          reason: `ASA ${r.asaClass} · Cardiac arrest [${periArrest ? 'Peri-op (Intra-op)' : 'หมายเหตุ Intra-op'}]`,
        });
      }
    }

    // 2.5 Blood mismatch / transfusion reaction
    const bloodErr = hasComplicationKey(
      r,
      'blood_mismatch_transfusion_reaction',
      BLOOD_ERROR_REGEX,
    );
    if (bloodErr.matched) {
      bloodErrorCases.push({
        record: r,
        reason: `Blood mismatch / Transfusion reaction [${bloodErr.phaseLabel}]`,
      });
    }

    // 2.8 HAD incident >= Level E
    const isLevelEPlus = ['E', 'F', 'G', 'H', 'I'].includes(sev);
    const hasDrugOrAdminErr =
      periList.includes('drug_error') ||
      postList.includes('drug_error') ||
      adminErrors.length > 0 ||
      /\bhad\b|high\s*alert/i.test(detailText);
    if (isLevelEPlus && hasDrugOrAdminErr) {
      hadLevelECases.push({
        record: r,
        reason: `ระดับ ${sev} · ${
          adminErrors.length > 0 ? 'Administration / Drug error' : 'Drug error (HAD)'
        }`,
      });
    }

    // 2.10 Equipment malfunction during surgery (Intra-op / Peri-op)
    const periEquip = periList.includes('equipment_malfunction');
    const textEquip =
      EQUIPMENT_MALFUNCTION_REGEX.test(detailText) && !postList.includes('equipment_malfunction');
    if (periEquip || textEquip) {
      equipmentMalfunctionCases.push({
        record: r,
        reason: `Equipment malfunction [${periEquip ? 'Peri-op (Intra-op)' : 'หมายเหตุระหว่างผ่าตัด'}]`,
      });
    }

    // 3.1 Preventable anesthesia complications (Intra-op & Post-op preventable keys, Admin error, or preventable detail text)
    const matchedPreventable = new Set<string>();
    for (const k of periList) {
      if (PREVENTABLE_COMPLICATION_KEYS.has(k)) {
        matchedPreventable.add(`${formatKpiComplicationLabel(k, pc)} [Peri-op]`);
      }
    }
    for (const k of postList) {
      if (PREVENTABLE_COMPLICATION_KEYS.has(k)) {
        matchedPreventable.add(`${formatKpiComplicationLabel(k, pc)} [Post-op]`);
      }
    }
    if (adminErrors.length > 0) {
      matchedPreventable.add('Administration error');
    }
    if (
      hasOutcomeKey(r, 'reintubation') &&
      !periList.includes('reintubation') &&
      !postList.includes('reintubation')
    ) {
      matchedPreventable.add('Outcome: Reintubation');
    }
    if (PREVENTABLE_TEXT_REGEX.test(detailText) && matchedPreventable.size === 0) {
      matchedPreventable.add(
        pa?.complicationDetail?.trim() ||
          pc?.otherComplicationDetail?.trim() ||
          pc?.remark?.trim() ||
          'ภาวะแทรกซ้อนที่ป้องกันได้ (ระบุข้อความ)',
      );
    }
    if (matchedPreventable.size > 0) {
      preventableCompCases.push({
        record: r,
        reason: Array.from(matchedPreventable).join(', '),
      });
    }

    // 3.2 Re-intubation in 2 hours
    const reintubComp = hasComplicationKey(r, 'reintubation', REINTUBATION_REGEX);
    const reintubOutcome = hasOutcomeKey(r, 'reintubation');
    if (reintubComp.matched || reintubOutcome) {
      reintubationCases.push({
        record: r,
        reason: reintubComp.matched
          ? `Reintubation [${reintubComp.phaseLabel}]`
          : 'Outcome: Reintubation',
      });
      if (reintubOutcome && !reintubComp.matched) {
        addToFeed(
          'outcome_reintubation',
          'Reintubation',
          'Outcome',
          ['3.1', '3.2'],
          r,
          'Outcome: Reintubation',
        );
      }
    }

    // 3.5 ODS unplanned overnight admission
    const isOdsUnplanAdmit =
      isOdsOnlyRecord(r) && (hasOutcomeKey(r, 'unplan_icu') || ODS_ADMIT_REGEX.test(detailText));
    if (isOdsUnplanAdmit) {
      odsUnplannedAdmitCases.push({
        record: r,
        reason: hasOutcomeKey(r, 'unplan_icu') ? 'ODS + Unplan ICU/Admit' : 'ODS + บันทึก Admit พักค้าง',
      });
    }

    // 3.6 Pain score > 4 post-op context
    const painNum = Number((pa?.painScore ?? '').trim());
    if (
      postList.includes('pain_score_gt4') ||
      ((pa?.painScore ?? '').trim() !== '' && Number.isFinite(painNum) && painNum > 4)
    ) {
      painGt4Cases.push({
        record: r,
        reason:
          pc?.painScoreDetail?.trim() ||
          ((pa?.painScore ?? '').trim() ? `Pain score ${pa?.painScore}` : 'Pain score >4 [Post-op]'),
      });
    }

    // Populate complication feed separated accurately by Intra-op (Peri-op) and Post-op
    for (const item of POST_OP_ALL_COMPLICATIONS) {
      const inPeri = periList.includes(item.key);
      const inPost = postList.includes(item.key);
      if (!inPeri && !inPost) continue;

      const shortLabel = formatKpiComplicationLabel(item.key, pc);

      if (inPeri) {
        const periKpiCodes: string[] = [];
        if (item.key === 'failed_intubation') periKpiCodes.push('2.2');
        if (item.key === 'cardiac_arrest' && (r.asaClass === 'I' || r.asaClass === 'II')) {
          periKpiCodes.push('2.4');
        }
        if (item.key === 'blood_mismatch_transfusion_reaction') periKpiCodes.push('2.5');
        if (item.key === 'drug_error' && isLevelEPlus) periKpiCodes.push('2.8');
        if (item.key === 'equipment_malfunction') periKpiCodes.push('2.10');
        if (PREVENTABLE_COMPLICATION_KEYS.has(item.key)) periKpiCodes.push('3.1');
        if (item.key === 'reintubation') periKpiCodes.push('3.2');

        addToFeed(
          `comp_${item.key}_peri`,
          shortLabel,
          'Intra-op',
          periKpiCodes,
          r,
          `${shortLabel} [Peri-op]`,
        );
      }

      if (inPost) {
        const postKpiCodes: string[] = [];
        if (item.key === 'failed_intubation') postKpiCodes.push('2.2');
        if (item.key === 'blood_mismatch_transfusion_reaction') postKpiCodes.push('2.5');
        if (item.key === 'drug_error' && isLevelEPlus) postKpiCodes.push('2.8');
        if (PREVENTABLE_COMPLICATION_KEYS.has(item.key)) postKpiCodes.push('3.1');
        if (item.key === 'reintubation') postKpiCodes.push('3.2');
        if (item.key === 'pain_score_gt4') postKpiCodes.push('3.6');

        addToFeed(
          `comp_${item.key}_post`,
          shortLabel,
          'Post-op',
          postKpiCodes,
          r,
          `${shortLabel} [Post-op]`,
        );
      }
    }

    // Add legacy complication status === 'yes' if no structured checkboxes were checked
    if (pa?.complicationStatus === 'yes' && periList.length === 0 && postList.length === 0) {
      const legacyKpiCodes: string[] = [];
      if (WRONG_PATIENT_SITE_REGEX.test(detailText)) legacyKpiCodes.push('2.1');
      if (FAILED_INTUBATION_REGEX.test(detailText)) legacyKpiCodes.push('2.2');
      if (
        (r.asaClass === 'I' || r.asaClass === 'II') &&
        CARDIAC_ARREST_REGEX.test(detailText)
      ) {
        legacyKpiCodes.push('2.4');
      }
      if (BLOOD_ERROR_REGEX.test(detailText)) legacyKpiCodes.push('2.5');
      if (isLevelEPlus && /\bhad\b|high\s*alert/i.test(detailText)) legacyKpiCodes.push('2.8');
      if (EQUIPMENT_MALFUNCTION_REGEX.test(detailText)) legacyKpiCodes.push('2.10');
      if (PREVENTABLE_TEXT_REGEX.test(detailText)) legacyKpiCodes.push('3.1');
      if (REINTUBATION_REGEX.test(detailText)) legacyKpiCodes.push('3.2');
      if (isOdsOnlyRecord(r) && ODS_ADMIT_REGEX.test(detailText)) legacyKpiCodes.push('3.5');

      addToFeed(
        'legacy_comp',
        pa.complicationDetail?.trim() || 'ภาวะแทรกซ้อนหลังผ่าตัด (ระบุข้อความ)',
        'Post-op',
        legacyKpiCodes,
        r,
        pa.complicationDetail?.trim() || 'ระบุมี Complication ในหน้า Post-op',
      );
    }

    // Add administration errors if recorded
    if (adminErrors.length > 0) {
      const adminKpiCodes: string[] = [];
      if (adminErrors.includes('right_patient')) adminKpiCodes.push('2.1');
      if (isLevelEPlus) adminKpiCodes.push('2.8');
      adminKpiCodes.push('3.1');
      addToFeed(
        'comp_admin_error',
        'Administration error',
        'Post-op',
        adminKpiCodes,
        r,
        `Administration error (${adminErrors.length} รายการ)`,
      );
    }

    // Add notable outcomes if any
    for (const oKey of outcomes) {
      if (oKey === 'cancelled_after_start' || oKey === 'reintubation') continue;
      const opt = POST_OP_OUTCOME_OPTIONS.find((o) => o.key === oKey);
      if (!opt) continue;
      const outcomeKpiCodes = oKey === 'unplan_icu' && isOdsOnlyRecord(r) ? ['3.5'] : [];
      addToFeed(
        `outcome_${oKey}`,
        opt.label,
        'Outcome',
        outcomeKpiCodes,
        r,
        `Outcome: ${opt.label}`,
      );
    }
  }

  const intubDenom = gaIntubationCount > 0 ? gaIntubationCount : totalActive;
  const avgCompleteness = totalActive > 0 ? roundOneDecimal(completenessSum / totalActive) : null;

  const autoCalcMap: Record<
    string,
    {
      num: number | null;
      den: number | null;
      val: number | null;
      detail: string;
      cases: KpiMatchedCase[];
    }
  > = {
    kpi_1_1: {
      num: electivePreVisited.length,
      den: electiveActive.length,
      val:
        electiveActive.length > 0
          ? roundOneDecimal((electivePreVisited.length / electiveActive.length) * 100)
          : null,
      detail:
        electiveActive.length > 0
          ? `เยี่ยม Pre-op ${electivePreVisited.length} / เคส Elective ${electiveActive.length} ราย`
          : 'ยังไม่มีเคส Elective ในช่วงที่เลือก',
      cases: electiveActive
        .filter((r) => !isPreOpVisited(r))
        .map((r) => ({ record: r, reason: 'เคส Elective ที่ยังไม่เยี่ยม Pre-op' })),
    },
    kpi_1_2: {
      num: odsMisUnpreparedCases.length,
      den: odsMisScheduled.length,
      val:
        odsMisScheduled.length > 0
          ? roundOneDecimal((odsMisUnpreparedCases.length / odsMisScheduled.length) * 100)
          : totalScheduled > 0
            ? 0
            : null,
      detail:
        odsMisScheduled.length > 0
          ? `พบงด/เลื่อน ${odsMisUnpreparedCases.length} / เคส ODS&MIS ${odsMisScheduled.length} ราย`
          : 'ยังไม่พบเคสระบุ ODS/MIS ในช่วงนี้ (ค่าเริ่มต้น 0% · แก้ไขยอดได้)',
      cases: odsMisUnpreparedCases,
    },
    kpi_1_3: {
      num: preReadyCases.length,
      den: allPreVisited.length,
      val:
        allPreVisited.length > 0
          ? roundOneDecimal((preReadyCases.length / allPreVisited.length) * 100)
          : null,
      detail:
        allPreVisited.length > 0
          ? `เตรียมพร้อมสมบูรณ์ ${preReadyCases.length} / เยี่ยม Pre-op ${allPreVisited.length} ราย`
          : 'ยังไม่มีข้อมูลการเยี่ยม Pre-op',
      cases: allPreVisited
        .filter((r) => {
          const sp = r.formData?.surgeryPostponement;
          if (!isSurgeryPostponed(r) || !isAnesthesiaPostponement(sp)) return false;
          const reasons = sp?.reasons ?? [];
          return reasons.includes('not_npo') || reasons.includes('patient_not_ready');
        })
        .map((r) => {
          const reasons = r.formData?.surgeryPostponement?.reasons ?? [];
          return {
            record: r,
            reason: reasons.includes('not_npo')
              ? 'เลื่อนเนื่องจากผู้ป่วยไม่ NPO'
              : 'เลื่อนเนื่องจากผู้ป่วยไม่พร้อม / ขอเลื่อน',
          };
        }),
    },
    kpi_1_4: {
      num: unpreparedPostponedOrCancelledCases.length,
      den: totalScheduled,
      val:
        totalScheduled > 0
          ? roundOneDecimal((unpreparedPostponedOrCancelledCases.length / totalScheduled) * 100)
          : null,
      detail:
        totalScheduled > 0
          ? `งด/เลื่อนจากการเตรียมไม่พร้อม ${unpreparedPostponedOrCancelledCases.length} / ${totalScheduled} ราย${
              excludedNonAnesthesiaPostponeCount > 0
                ? ` · ไม่นับเลื่อนที่ไม่ใช่จากวิสัญญี ${excludedNonAnesthesiaPostponeCount} ราย`
                : ''
            }`
          : 'ยังไม่มีรายการผ่าตัด',
      cases: unpreparedPostponedOrCancelledCases,
    },
    kpi_1_5: {
      num: null,
      den: effectivePatientCount > 0 ? effectivePatientCount : null,
      val: null,
      detail: `เคสทั้งหมด ${effectivePatientCount.toLocaleString('th-TH')} ราย (กรอกยอด Sign-in)`,
      cases: [],
    },
    kpi_2_1: {
      num: wrongPatientCases.length,
      den: effectivePatientCount,
      val:
        effectivePatientCount > 0
          ? roundOneDecimal((wrongPatientCases.length / effectivePatientCount) * 100)
          : null,
      detail: `พบอุบัติการณ์ ${wrongPatientCases.length} / ${effectivePatientCount} ราย`,
      cases: wrongPatientCases,
    },
    kpi_2_2: {
      num: failedIntubationCases.length,
      den: gaIntubationCount > 0 ? gaIntubationCount : effectivePatientCount,
      val:
        (gaIntubationCount > 0 ? gaIntubationCount : effectivePatientCount) > 0
          ? roundOneDecimal(
              (failedIntubationCases.length /
                (gaIntubationCount > 0 ? gaIntubationCount : effectivePatientCount)) *
                100,
            )
          : null,
      detail:
        gaIntubationCount > 0
          ? `Failed intubation ${failedIntubationCases.length} / GA Intubation ${gaIntubationCount} ราย`
          : `Failed intubation ${failedIntubationCases.length} / ${effectivePatientCount} ราย`,
      cases: failedIntubationCases,
    },
    kpi_2_3: {
      num: cancelledAfterStartCases.length,
      den: effectivePatientCount,
      val:
        effectivePatientCount > 0
          ? roundOneDecimal((cancelledAfterStartCases.length / effectivePatientCount) * 100)
          : null,
      detail: `Cancelled หลังเริ่มเคส ${cancelledAfterStartCases.length} / ${effectivePatientCount} ราย`,
      cases: cancelledAfterStartCases,
    },
    kpi_2_4: {
      num: asa12CardiacArrestCases.length,
      den: asa12Records.length > 0 ? asa12Records.length : hasAnnualOverride ? effectivePatientCount : 0,
      val:
        asa12Records.length > 0
          ? roundOneDecimal((asa12CardiacArrestCases.length / asa12Records.length) * 100)
          : effectivePatientCount > 0
            ? 0
            : null,
      detail:
        asa12Records.length > 0
          ? `Cardiac arrest ${asa12CardiacArrestCases.length} / ASA I–II ${asa12Records.length} ราย`
          : `Cardiac arrest ${asa12CardiacArrestCases.length} / ${effectivePatientCount} ราย`,
      cases: asa12CardiacArrestCases,
    },
    kpi_2_5: {
      num: bloodErrorCases.length,
      den: effectivePatientCount,
      val:
        effectivePatientCount > 0
          ? roundOneDecimal((bloodErrorCases.length / effectivePatientCount) * 100)
          : null,
      detail: `ผิดพลาดในการให้เลือด ${bloodErrorCases.length} / ${effectivePatientCount} ราย`,
      cases: bloodErrorCases,
    },
    kpi_2_6: {
      num: completenessAbove60Count,
      den: totalActive,
      val: avgCompleteness,
      detail:
        totalActive > 0
          ? `ความสมบูรณ์เฉลี่ย ${avgCompleteness}% · บันทึก >60% จำนวน ${completenessAbove60Count}/${totalActive} ราย`
          : 'ยังไม่มีข้อมูลบันทึก',
      cases: [],
    },
    kpi_2_7: {
      num: null,
      den: gaCount > 0 ? gaCount : null,
      val: null,
      detail: `เคสดมยาสลบ (GA) ${gaCount} ราย (กรอกยอดเฝ้าระวัง ETCO2)`,
      cases: [],
    },
    kpi_2_8: {
      num: hadLevelECases.length,
      den: null,
      val: hadLevelECases.length,
      detail: `อุบัติการณ์ HAD/Drug error ระดับ E–I: ${hadLevelECases.length} ครั้ง`,
      cases: hadLevelECases,
    },
    kpi_2_9: {
      num: null,
      den: effectivePatientCount > 0 ? effectivePatientCount : null,
      val: null,
      detail: `เคสทั้งหมด ${effectivePatientCount.toLocaleString('th-TH')} ราย (กรอกยอดดูแลในห้องพักฟื้น)`,
      cases: [],
    },
    kpi_2_10: {
      num: equipmentMalfunctionCases.length,
      den: null,
      val: totalActive > 0 || hasAnnualOverride ? equipmentMalfunctionCases.length : null,
      detail: `เครื่องมือ/อุปกรณ์มีปัญหา ${equipmentMalfunctionCases.length} ครั้ง`,
      cases: equipmentMalfunctionCases,
    },
    kpi_3_1: {
      num: preventableCompCases.length,
      den: effectivePatientCount,
      val:
        effectivePatientCount > 0
          ? roundOneDecimal((preventableCompCases.length / effectivePatientCount) * 100)
          : null,
      detail: `ภาวะแทรกซ้อนที่ป้องกันได้ ${preventableCompCases.length} / ${effectivePatientCount} ราย (รวมทุกภาวะแทรกซ้อน ${totalCasesWithComplication} ราย)`,
      cases: preventableCompCases,
    },
    kpi_3_2: {
      num: reintubationCases.length,
      den: gaIntubationCount > 0 ? gaIntubationCount : effectivePatientCount,
      val:
        (gaIntubationCount > 0 ? gaIntubationCount : effectivePatientCount) > 0
          ? roundOneDecimal(
              (reintubationCases.length /
                (gaIntubationCount > 0 ? gaIntubationCount : effectivePatientCount)) *
                100,
            )
          : null,
      detail:
        gaIntubationCount > 0
          ? `Re-intubation ${reintubationCases.length} / GA Intubation ${gaIntubationCount} ราย`
          : `Re-intubation ${reintubationCases.length} / ${effectivePatientCount} ราย`,
      cases: reintubationCases,
    },
    kpi_3_3: {
      num: null,
      den: effectivePatientCount > 0 ? effectivePatientCount : null,
      val: null,
      detail: `เคสทั้งหมด ${effectivePatientCount.toLocaleString('th-TH')} ราย (กรอกยอดผ่านเกณฑ์ Discharge / PADSS)`,
      cases: [],
    },
    kpi_3_4: {
      num: null,
      den: effectivePatientCount > 0 ? effectivePatientCount : null,
      val: null,
      detail: `เคสทั้งหมด ${effectivePatientCount.toLocaleString('th-TH')} ราย (กรอกยอดส่งต่อข้อมูลก่อนย้าย)`,
      cases: [],
    },
    kpi_3_5: {
      num: odsUnplannedAdmitCases.length,
      den: odsOnlyCount,
      val:
        odsOnlyCount > 0
          ? roundOneDecimal((odsUnplannedAdmitCases.length / odsOnlyCount) * 100)
          : null,
      detail:
        odsOnlyCount > 0
          ? `พักค้างคืน 24 ชม. ${odsUnplannedAdmitCases.length} / เคส ODS ${odsOnlyCount} ราย`
          : 'ยังไม่พบเคส ODS ในระบบ (กรอกยอด ODS ประจำเดือนได้)',
      cases: odsUnplannedAdmitCases,
    },
    kpi_3_6: {
      num: null,
      den: postOpVisitedCount > 0 ? postOpVisitedCount : null,
      val: null,
      detail:
        painGt4Cases.length > 0
          ? `พบ Pain score >4 จำนวน ${painGt4Cases.length} ราย (กรอกผลสำรวจความพึงพอใจ)`
          : `ไม่พบ Pain score >4 ใน Post-op (กรอกผลสำรวจความพึงพอใจ)`,
      cases: painGt4Cases,
    },
    kpi_3_7: {
      num: postOpVisitedCount,
      den: postOpEligibleCount,
      val:
        postOpEligibleCount > 0
          ? roundOneDecimal((postOpVisitedCount / postOpEligibleCount) * 100)
          : null,
      detail:
        postOpEligibleCount > 0
          ? `เยี่ยม Post-op ${postOpVisitedCount} / ถึงเกณฑ์เยี่ยม ${postOpEligibleCount} ราย`
          : 'ยังไม่มีเคสถึงเกณฑ์เยี่ยม Post-op',
      cases: activeRecords
        .filter((r) => isPostOpEligible(r, todayIso) && !isPostOpVisited(r))
        .map((r) => ({ record: r, reason: 'ถึงเกณฑ์เยี่ยม Post-op แล้ว (ยังไม่ได้บันทึก)' })),
    },
    kpi_3_8: {
      num: null,
      den: null,
      val: null,
      detail: 'กรอกจำนวนข้อร้องเรียนประจำเดือน',
      cases: [],
    },
    kpi_3_9: {
      num: null,
      den: null,
      val: null,
      detail: 'กรอกร้อยละความพึงพอใจผู้รับบริการประจำเดือน',
      cases: [],
    },
    kpi_3_10: {
      num: null,
      den: null,
      val: null,
      detail: 'กรอกร้อยละความพึงพอใจ Stakeholders ประจำเดือน',
      cases: [],
    },
  };

  let measuredCount = 0;
  let passCount = 0;
  let failCount = 0;
  let pendingCount = 0;
  let autoPulledCount = 0;

  const rows: KpiRowComputed[] = ANESTHESIA_KPI_DEFINITIONS.map((def) => {
    const auto = autoCalcMap[def.id] ?? {
      num: null,
      den: null,
      val: null,
      detail: '',
      cases: [],
    };
    const override = manualOverrides[def.id];
    const hasManualNum =
      override?.numerator !== undefined &&
      override?.numerator !== null &&
      Number.isFinite(override.numerator);
    const hasManualDen =
      override?.denominator !== undefined &&
      override?.denominator !== null &&
      Number.isFinite(override.denominator);
    const hasManualDirect =
      override?.directValue !== undefined &&
      override?.directValue !== null &&
      Number.isFinite(override.directValue);

    const isOverridden = hasManualNum || hasManualDen || hasManualDirect;
    const numerator = hasManualNum ? override!.numerator! : auto.num;
    const denominator = hasManualDen ? override!.denominator! : auto.den;

    let actualValue: number | null = auto.val;
    if (hasManualDirect) {
      actualValue = roundOneDecimal(override!.directValue!);
    } else if (isOverridden) {
      if (def.unit === 'count') {
        actualValue = numerator ?? null;
      } else if (
        numerator !== null &&
        denominator !== null &&
        denominator > 0
      ) {
        actualValue = roundOneDecimal((numerator / denominator) * 100);
      } else {
        actualValue = null;
      }
    }

    const status = evaluateKpiStatus(actualValue, def.comparator, def.targetThreshold);
    if (status === 'pending') {
      pendingCount += 1;
    } else {
      measuredCount += 1;
      if (status === 'pass') passCount += 1;
      else failCount += 1;
    }
    if (def.supportsAutoPull && auto.val !== null) {
      autoPulledCount += 1;
    }

    return {
      ...def,
      autoNumerator: auto.num,
      autoDenominator: auto.den,
      autoValue: auto.val,
      numerator,
      denominator,
      actualValue,
      isOverridden,
      status,
      autoDetail: auto.detail,
      matchedCases: auto.cases,
      manualNote: override?.note ?? '',
    };
  });

  const pulledComplications = Array.from(compFeedMap.values()).sort(
    (a, b) => b.cases.length - a.cases.length || a.label.localeCompare(b.label, 'th'),
  );

  return {
    rows,
    summary: {
      totalIndicators: rows.length,
      measuredCount,
      passCount,
      failCount,
      pendingCount,
      autoPulledCount,
      totalCasesWithComplication,
      totalComplicationEvents,
      cutoffIso: todayIso,
      systemPatientCount: totalActive,
      effectivePatientCount,
      excludedFutureCount,
    },
    pulledComplications,
  };
}

export function computeFiveYearKpiReport(params: {
  allActiveRecords: PreAnestheticEvaluation[];
  allCancelledRecords?: PreAnestheticEvaluation[];
  yearlyManualOverrides?: Record<string, Record<string, KpiManualOverride>>;
  annualPatientCounts?: Record<string, number | null>;
  todayIso?: string;
  yearCount?: number;
}): FiveYearKpiReport {
  const {
    allActiveRecords,
    allCancelledRecords = [],
    yearlyManualOverrides = {},
    annualPatientCounts = {},
    todayIso = getTodayIsoDate(),
    yearCount = 5,
  } = params;

  const fallbackNow = new Date();
  const fallbackFiscalYearCe =
    fallbackNow.getMonth() + 1 >= 10
      ? fallbackNow.getFullYear() + 1
      : fallbackNow.getFullYear();
  const currentFiscalYearCe = getFiscalYearCeFromDayKey(todayIso) ?? fallbackFiscalYearCe;
  const safeYearCount = Math.max(1, Math.min(10, Math.round(yearCount)));

  let excludedFutureCount = 0;
  const activeUpToCutoff = allActiveRecords.filter((r) => {
    const ok = isRecordOnOrBeforeCutoff(r, todayIso);
    if (!ok) excludedFutureCount += 1;
    return ok;
  });
  const cancelledUpToCutoff = allCancelledRecords.filter((r) => {
    const ok = isRecordOnOrBeforeCutoff(r, todayIso);
    if (!ok) excludedFutureCount += 1;
    return ok;
  });

  const todayYearBeShort = String(Number(todayIso.slice(0, 4)) + 543).slice(-2);
  const todayShort = `${Number(todayIso.slice(8, 10))}/${Number(todayIso.slice(5, 7))}/${todayYearBeShort}`;

  const startFiscalYearCe = currentFiscalYearCe - (safeYearCount - 1);
  const years: KpiYearColumnReport[] = [];
  for (let y = startFiscalYearCe; y <= currentFiscalYearCe; y += 1) {
    const yearKey = String(y);
    const isCurrentYear = y === currentFiscalYearCe;
    const yearActive = activeUpToCutoff.filter((r) => getRecordFiscalYearCe(r) === y);
    const yearCancelled = cancelledUpToCutoff.filter((r) => getRecordFiscalYearCe(r) === y);
    const manualCountRaw = annualPatientCounts[yearKey];
    const manualPatientCount =
      manualCountRaw !== null &&
      manualCountRaw !== undefined &&
      Number.isFinite(manualCountRaw) &&
      manualCountRaw > 0
        ? Math.round(manualCountRaw)
        : null;

    const report = computeAnesthesiaKpiReport({
      activeRecords: yearActive,
      cancelledRecords: yearCancelled,
      manualOverrides: yearlyManualOverrides[yearKey] ?? {},
      annualPatientCountOverride: manualPatientCount,
      todayIso,
    });

    const startBeShort = String(y - 1 + 543).slice(-2);
    const endBeShort = String(y + 543).slice(-2);
    const cutoffLabel = isCurrentYear
      ? `ต.ค. ${startBeShort} – ${todayShort}`
      : `ต.ค. ${startBeShort} – ก.ย. ${endBeShort}`;

    years.push({
      yearCe: y,
      yearBe: y + 543,
      isCurrentYear,
      cutoffLabel,
      systemPatientCount: yearActive.length,
      manualPatientCount,
      effectivePatientCount: report.summary.effectivePatientCount,
      report,
    });
  }

  return {
    cutoffIso: todayIso,
    currentYearCe: currentFiscalYearCe,
    years,
    excludedFutureCount,
  };
}

