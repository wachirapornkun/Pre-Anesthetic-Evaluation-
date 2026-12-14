import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownWideNarrow,
  ArrowRight,
  Ban,
  Clock,
  FileText,
  Plus,
  Printer,
  RotateCcw,
  Save,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  addDaysToIsoDate,
  applyAutoProblems,
  AsaClass,
  classifyAnesthesiaDurationGroup,
  computeAnesthesiaDurationMinutes,
  createEmptySurgeryPostponement,
  deriveAnesthesiaType,
  EvaluationFormData,
  formatAnesthesiaDuration,
  formatCancellationReasons,
  formatThaiScheduleDate,
  GaMethod,
  generateAutoProblemEntries,
  getEffectiveScheduleType,
  getMissingAutoProblems,
  getRecordAnesthesiaDurationMinutes,
  getTodayIsoDate,
  inferPatientGender,
  isProblemListSortedBySeverity,
  OR_ROOM_OPTIONS,
  parseAnesthesiaDurationMinutes,
  PatientGender,
  PreAnestheticEvaluation,
  RaMethod,
  refreshAutoProblems,
  sortProblemListBySeverity,
  splitAnesthesiaDurationMinutes,
  SURGERY_CANCELLATION_REASON_OPTIONS,
  SurgeryCancellationReasonKey,
  SurgeryPostponementData,
  syncProblemListWithPatientData,
  TriStatus,
} from '../types/evaluation';
import { handleFormTabNavigation } from '../utils/formTabNavigation';
import { OperationInput } from './OperationInput';
import { ThaiDateInput } from './ThaiDateInput';
import { Time24Input } from './Time24Input';

interface EmergencyShortPreOpFormProps {
  value: PreAnestheticEvaluation;
  onChange: (next: PreAnestheticEvaluation) => void;
  wardOptions: string[];
  surgeonOptions: string[];
  onSave: () => void;
  onSwitchToPaper?: () => void;
  onSwitchToDetailedForm?: () => void;
  onGoToPostOp?: () => void;
  onPrintPreOp?: () => void;
  isSaving?: boolean;
  isSaved?: boolean;
}

const COMMON_OTHER_UNDERLYING_CHIPS = [
  'Asthma',
  'COPD',
  'Stroke / CVA',
  'Thyroid',
  'Cirrhosis / โรคตับ',
  'Anemia',
  'Sepsis / ติดเชื้อ',
  'Obesity',
  'OSA',
  'Pregnancy',
] as const;

const EMERGENCY_QUICK_PROBLEMS = [
  'Full stomach / Not NPO',
  'Shock / Hypovolemia',
  'Sepsis / Septic shock',
  'Active bleeding',
  'Difficult airway',
  'Increased ICP / Head injury',
] as const;

const QUICK_DURATION_PRESETS = [30, 45, 60, 90, 120, 150, 180] as const;

export function EmergencyShortPreOpForm({
  value,
  onChange: emitChange,
  wardOptions,
  surgeonOptions,
  onSave,
  onSwitchToPaper,
  onSwitchToDetailedForm,
  onGoToPostOp,
  onPrintPreOp,
  isSaving,
  isSaved,
}: EmergencyShortPreOpFormProps) {
  const [newOtherDisease, setNewOtherDisease] = useState('');

  const onChange = (next: PreAnestheticEvaluation) => {
    const syncedProblems = syncProblemListWithPatientData(value, next);
    if (syncedProblems !== next.formData.problemList) {
      emitChange({
        ...next,
        formData: {
          ...next.formData,
          problemList: syncedProblems,
        },
      });
    } else {
      emitChange(next);
    }
  };

  const fd = value.formData;
  const h = fd.history;
  const ap = fd.anestheticPlan;
  const pm = fd.premedication;
  const pa = fd.postAnesthesia;
  const sp = fd.surgeryPostponement ?? createEmptySurgeryPostponement();

  const updatePostponement = (patch: Partial<SurgeryPostponementData>) => {
    updateFormData({
      surgeryPostponement: {
        ...sp,
        ...patch,
      },
    });
  };

  const toggleCancellationReason = (reasonKey: SurgeryCancellationReasonKey) => {
    const current = Array.isArray(sp.cancelReasons) ? sp.cancelReasons : [];
    const exists = current.includes(reasonKey);
    const nextReasons = exists
      ? current.filter((k) => k !== reasonKey)
      : [...current, reasonKey];
    updatePostponement({
      isCancelled: true,
      isPostponed: false,
      cancelReasons: nextReasons,
    });
  };

  const effectiveScheduleType = getEffectiveScheduleType(value);
  const isEmergencyCase = effectiveScheduleType === 'emergency' || value.asaEmergency;
  const effectiveGender = inferPatientGender(value.patientName, value.gender);

  const updateTop = <K extends keyof PreAnestheticEvaluation>(
    field: K,
    val: PreAnestheticEvaluation[K],
  ) => {
    onChange({ ...value, [field]: val });
  };

  const updateFormData = (patch: Partial<EvaluationFormData>) => {
    onChange({ ...value, formData: { ...fd, ...patch } });
  };

  const updateHistory = (patch: Partial<EvaluationFormData['history']>) => {
    updateFormData({ history: { ...h, ...patch } });
  };

  const updatePlan = (patch: Partial<EvaluationFormData['anestheticPlan']>) => {
    const nextPlan = { ...ap, ...patch };
    onChange({
      ...value,
      anesthesiaType: deriveAnesthesiaType(nextPlan),
      formData: { ...fd, anestheticPlan: nextPlan },
    });
  };

  const toggleTri = (current: TriStatus, target: 'no' | 'yes'): TriStatus =>
    current === target ? 'none' : target;

  const toggleGaMethod = (m: GaMethod) => {
    const exists = ap.gaMethods.includes(m);
    const nextMethods = exists
      ? ap.gaMethods.filter((x) => x !== m)
      : [...ap.gaMethods, m];
    updatePlan({
      gaSelected: nextMethods.length > 0 ? true : ap.gaSelected,
      gaMethods: nextMethods,
    });
  };

  const toggleRaMethod = (m: RaMethod) => {
    const exists = ap.raMethods.includes(m);
    const nextMethods = exists
      ? ap.raMethods.filter((x) => x !== m)
      : [...ap.raMethods, m];
    updatePlan({
      raSelected: nextMethods.length > 0 ? true : ap.raSelected,
      raMethods: nextMethods,
    });
  };

  const applyTechniqueGroup = (mode: 'GA' | 'RA' | 'GA+RA' | 'MAC') => {
    if (mode === 'GA') {
      updatePlan({
        gaSelected: true,
        gaMethods: ap.gaMethods.length > 0 ? ap.gaMethods : ['Intubation'],
        raSelected: false,
        raMethods: [],
        raOther: '',
        macSelected: false,
        macDetail: '',
      });
    } else if (mode === 'RA') {
      updatePlan({
        gaSelected: false,
        gaMethods: [],
        gaOther: '',
        raSelected: true,
        raMethods: ap.raMethods.length > 0 ? ap.raMethods : ['Spinal block'],
        macSelected: false,
        macDetail: '',
      });
    } else if (mode === 'GA+RA') {
      updatePlan({
        gaSelected: true,
        gaMethods: ap.gaMethods.length > 0 ? ap.gaMethods : ['Intubation'],
        raSelected: true,
        raMethods: ap.raMethods.length > 0 ? ap.raMethods : ['Spinal block'],
        macSelected: false,
        macDetail: '',
      });
    } else {
      updatePlan({
        gaSelected: false,
        gaMethods: [],
        gaOther: '',
        raSelected: false,
        raMethods: [],
        raOther: '',
        macSelected: true,
      });
    }
  };

  const legacyMinutes = computeAnesthesiaDurationMinutes(
    pa.anesthesiaStartTime,
    pa.anesthesiaEndTime,
  );
  const rawDurationValue =
    (pa.anesthesiaDurationMinutes ?? '').trim() !== ''
      ? pa.anesthesiaDurationMinutes ?? ''
      : legacyMinutes !== null
        ? String(legacyMinutes)
        : '';
  const anesthesiaDurationMin =
    parseAnesthesiaDurationMinutes(rawDurationValue) ?? getRecordAnesthesiaDurationMinutes(pa);

  const updateAnesthesiaDuration = (nextValue: string) => {
    onChange({
      ...value,
      formData: {
        ...fd,
        postAnesthesia: {
          ...pa,
          anesthesiaDurationMinutes: nextValue,
          anesthesiaStartTime: '',
          anesthesiaEndTime: '',
        },
      },
    });
  };

  const initialSplit = splitAnesthesiaDurationMinutes(anesthesiaDurationMin);
  const [hoursInput, setHoursInput] = useState(initialSplit.hours);
  const [minutesInput, setMinutesInput] = useState(initialSplit.minutes);
  const lastEmittedTotalRef = useRef<number | null>(anesthesiaDurationMin);

  useEffect(() => {
    if (anesthesiaDurationMin !== lastEmittedTotalRef.current) {
      const nextSplit = splitAnesthesiaDurationMinutes(anesthesiaDurationMin);
      setHoursInput(nextSplit.hours);
      setMinutesInput(nextSplit.minutes);
      lastEmittedTotalRef.current = anesthesiaDurationMin;
    }
  }, [anesthesiaDurationMin, value.id]);

  const handleDurationPartsChange = (nextHoursRaw: string, nextMinutesRaw: string) => {
    const cleanH = nextHoursRaw.replace(/\D/g, '').slice(0, 2);
    const cleanM = nextMinutesRaw.replace(/\D/g, '').slice(0, 3);
    setHoursInput(cleanH);
    setMinutesInput(cleanM);

    if (cleanH === '' && cleanM === '') {
      lastEmittedTotalRef.current = null;
      updateAnesthesiaDuration('');
      return;
    }
    const hNum = cleanH === '' ? 0 : parseInt(cleanH, 10);
    const mNum = cleanM === '' ? 0 : parseInt(cleanM, 10);
    const total = Math.min(24 * 60, hNum * 60 + mNum);
    lastEmittedTotalRef.current = total > 0 ? total : null;
    updateAnesthesiaDuration(total > 0 ? String(total) : '');
  };

  const normalizeDurationPartsOnBlur = () => {
    if (hoursInput === '' && minutesInput === '') return;
    const hNum = hoursInput === '' ? 0 : parseInt(hoursInput, 10);
    const mNum = minutesInput === '' ? 0 : parseInt(minutesInput, 10);
    const total = Math.min(24 * 60, hNum * 60 + mNum);
    if (total <= 0) {
      setHoursInput('');
      setMinutesInput('');
      return;
    }
    const normalized = splitAnesthesiaDurationMinutes(total);
    setHoursInput(normalized.hours);
    setMinutesInput(normalized.minutes);
  };

  const hasOtherUnderlyingChip = (label: string) => {
    const target = label.toLowerCase();
    return h.otherUnderlying.some((item) => item.trim().toLowerCase() === target);
  };

  const toggleOtherUnderlyingChip = (label: string) => {
    const cleaned = h.otherUnderlying.map((item) => item.trim()).filter(Boolean);
    const exists = cleaned.some((item) => item.toLowerCase() === label.toLowerCase());
    const nextList = exists
      ? cleaned.filter((item) => item.toLowerCase() !== label.toLowerCase())
      : [...cleaned, label];
    updateHistory({
      otherUnderlying: nextList.length > 0 ? nextList : [''],
      underlyingStatus: nextList.length > 0 ? 'yes' : h.underlyingStatus,
    });
  };

  const handleAddOtherDisease = () => {
    const trimmed = newOtherDisease.trim();
    if (!trimmed) return;
    const cleaned = h.otherUnderlying.map((item) => item.trim()).filter(Boolean);
    if (!cleaned.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      updateHistory({
        otherUnderlying: [...cleaned, trimmed],
        underlyingStatus: 'yes',
      });
    }
    setNewOtherDisease('');
  };

  const appendQuickProblem = (probText: string) => {
    const existing = fd.problemList.map((p) => p.trim()).filter(Boolean);
    if (existing.some((p) => p.toLowerCase() === probText.toLowerCase())) return;
    const nextList = [...fd.problemList];
    const emptyIdx = nextList.findIndex((p) => !p.trim());
    if (emptyIdx !== -1) {
      nextList[emptyIdx] = probText;
    } else if (nextList.length < 12) {
      nextList.push(probText);
    } else {
      return;
    }
    updateFormData({ problemList: nextList });
  };

  const derivedAnesthesia = deriveAnesthesiaType(ap);
  const durationGroup = classifyAnesthesiaDurationGroup(value);
  const durationGroupLabel =
    durationGroup === 'GA'
      ? 'GA'
      : durationGroup === 'GA+RA'
        ? 'GA + RA'
        : durationGroup === 'PNB_RA'
          ? 'PNB or RA'
          : derivedAnesthesia === 'MAC'
            ? 'MAC'
            : '';

  const autoProblems = generateAutoProblemEntries(value);
  const missingAutoProblems = getMissingAutoProblems(value);
  const isSorted = isProblemListSortedBySeverity(value);

  const inputBase =
    'bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-800 focus:ring-1 focus:ring-blue-800';

  const chipBtn = (active: boolean, tone: 'default' | 'danger' | 'success' = 'default') =>
    `px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
      active
        ? tone === 'danger'
          ? 'bg-rose-700 text-white border-rose-700'
          : tone === 'success'
            ? 'bg-emerald-700 text-white border-emerald-700'
            : 'bg-blue-800 text-white border-blue-800'
        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
    }`;

  const currentWard = value.ward ?? '';
  const isListedWard = wardOptions.includes(currentWard);
  const isOtherWardSelected = currentWard !== '' && !isListedWard;

  const currentSurgeon = value.surgeon ?? '';
  const isListedSurgeon = surgeonOptions.includes(currentSurgeon);

  const todayIso = getTodayIsoDate();
  const yesterdayIso = addDaysToIsoDate(todayIso, -1);
  const tomorrowIso = addDaysToIsoDate(todayIso, 1);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
      onKeyDown={handleFormTabNavigation}
      className="bg-white border border-pborder rounded-xl overflow-hidden shadow-2xs"
    >
      {/* Top Emergency Header Bar */}
      <div className="px-4 sm:px-5 py-3.5 bg-rose-50/70 border-b border-rose-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-rose-700 text-white flex items-center justify-center shrink-0">
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-[#243040]">
                ใบ Pre-op Emergency แบบสั้น (Fast-Track Emergency Pre-Anesthetic Record)
              </h2>
              <span
                className={`px-2 py-0.5 text-[11px] font-bold rounded border whitespace-nowrap ${
                  isEmergencyCase
                    ? 'bg-rose-700 text-white border-rose-700'
                    : 'bg-white text-slate-700 border-slate-300'
                }`}
              >
                {isEmergencyCase ? 'EMERGENCY (E)' : 'ELECTIVE'}
              </span>
              {isSaved && (
                <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                  บันทึกในทะเบียนแล้ว
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              เก็บข้อมูลสถิติสำคัญครบเทียบเท่าเคส Elective (อายุ เพศ โรคประจำตัว Operation Technique ระยะเวลาระงับความรู้สึก Problem list และ ASA Class E)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              onChange({
                ...value,
                scheduleType: isEmergencyCase ? 'elective' : 'emergency',
                asaEmergency: !isEmergencyCase,
              })
            }
            className={chipBtn(isEmergencyCase, 'danger')}
          >
            {isEmergencyCase ? '● Emergency (E)' : '○ ตั้งเป็น Emergency (E)'}
          </button>
          {onPrintPreOp && (
            <button
              type="button"
              onClick={onPrintPreOp}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              พิมพ์ Pre-op (A4)
            </button>
          )}
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded-lg hover:bg-blue-900 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            {isSaving ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}
          </button>
        </div>
      </div>

      {/* Main Compact Emergency Grid */}
      <div className="p-4 sm:p-5 space-y-5">
        {/* Section 1: Patient Demographics & OR Schedule */}
        <section className="border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <h3 className="text-sm font-bold text-[#243040]">
              1. ข้อมูลผู้ป่วย (Patient Demographics & Case Info)
            </h3>
            <span className="text-[11px] text-slate-500">
              * กรอกชื่อผู้ป่วย อายุ และเพศ เพื่อใช้สรุปสถิติแดชบอร์ด
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
            <label className="lg:col-span-4 flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                ชื่อ-นามสกุลผู้ป่วย (Name) <span className="text-rose-600">*</span>
              </span>
              <input
                type="text"
                required
                value={value.patientName}
                onChange={(e) => {
                  const nextName = e.target.value;
                  const autoGender = value.gender || inferPatientGender(nextName);
                  onChange({
                    ...value,
                    patientName: nextName,
                    ...(autoGender && autoGender !== value.gender ? { gender: autoGender } : {}),
                  });
                }}
                placeholder="เช่น นายสมชาย ใจดี"
                maxLength={120}
                className={inputBase}
              />
            </label>

            <label className="lg:col-span-2 flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                อายุ (ปี) <span className="text-rose-600">*</span>
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  inputMode="numeric"
                  value={value.age}
                  onChange={(e) => updateTop('age', e.target.value)}
                  placeholder="เช่น 65"
                  maxLength={12}
                  className={`${inputBase} w-full font-mono tabular-nums`}
                />
                <span className="text-xs text-slate-500 shrink-0">ปี</span>
              </div>
            </label>

            <div className="lg:col-span-3 flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                เพศ (Gender) <span className="text-rose-600">*</span>
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { val: 'male', label: 'ชาย' },
                    { val: 'female', label: 'หญิง' },
                    { val: '', label: 'ไม่ระบุ' },
                  ] as const
                ).map((g) => (
                  <button
                    key={g.label}
                    type="button"
                    onClick={() => updateTop('gender', g.val as PatientGender)}
                    className={chipBtn(effectiveGender === g.val)}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="lg:col-span-2 flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">HN</span>
              <input
                type="text"
                value={value.hn}
                onChange={(e) => updateTop('hn', e.target.value)}
                placeholder="เช่น 67012345"
                maxLength={40}
                className={`${inputBase} font-mono tabular-nums`}
              />
            </label>

            <label className="lg:col-span-1 flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">AN</span>
              <input
                type="text"
                value={value.an}
                onChange={(e) => updateTop('an', e.target.value)}
                placeholder="AN"
                maxLength={40}
                className={`${inputBase} font-mono tabular-nums`}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-1">
            <div className="lg:col-span-3 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-medium text-slate-700">วันที่ทำผ่าตัด</span>
                <div className="flex items-center gap-1">
                  {[
                    { label: 'เมื่อวาน', val: yesterdayIso },
                    { label: 'วันนี้', val: todayIso },
                    { label: 'พรุ่งนี้', val: tomorrowIso },
                  ].map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() => updateTop('dateOfOperation', d.val)}
                      className={`px-1.5 py-0.5 text-[10px] font-medium rounded border transition-colors ${
                        value.dateOfOperation === d.val
                          ? 'bg-blue-800 text-white border-blue-800'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
              <ThaiDateInput
                ariaLabel="วันที่ทำผ่าตัด Emergency (พ.ศ.)"
                value={value.dateOfOperation}
                onChange={(next) => updateTop('dateOfOperation', next)}
                wrapperClassName="w-full"
                className={`${inputBase} w-full font-mono tabular-nums`}
              />
              {value.dateOfOperation && (
                <span className="text-[11px] text-blue-900 truncate">
                  {formatThaiScheduleDate(value.dateOfOperation).label}
                </span>
              )}
            </div>

            <label className="lg:col-span-2 flex flex-col gap-1">
              <span className="text-xs font-medium text-slate-700">เวลาผ่าตัด (24 ชม.)</span>
              <Time24Input
                ariaLabel="เวลาผ่าตัด (24 ชั่วโมง)"
                value={value.operationTime ?? ''}
                onChange={(next) => updateTop('operationTime', next)}
                wrapperClassName="w-full"
                className={`${inputBase} w-full font-mono tabular-nums`}
              />
            </label>

            <div className="lg:col-span-2 flex flex-col gap-1">
              <span className="text-xs font-medium text-slate-700">หอผู้ป่วย (Ward)</span>
              <select
                aria-label="หอผู้ป่วย (Ward)"
                value={isOtherWardSelected ? 'อื่นๆ' : currentWard}
                onChange={(e) => updateTop('ward', e.target.value)}
                className={inputBase}
              >
                <option value="">-- เลือกหอผู้ป่วย --</option>
                {wardOptions.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
                <option value="อื่นๆ">อื่นๆ</option>
              </select>
              {isOtherWardSelected && (
                <input
                  type="text"
                  value={currentWard === 'อื่นๆ' ? '' : currentWard}
                  onChange={(e) => updateTop('ward', e.target.value || 'อื่นๆ')}
                  placeholder="ระบุหอผู้ป่วย..."
                  maxLength={80}
                  className={inputBase}
                />
              )}
            </div>

            <label className="lg:col-span-2 flex flex-col gap-1">
              <span className="text-xs font-medium text-slate-700">ห้องผ่าตัด (OR)</span>
              <select
                aria-label="ห้องผ่าตัด (OR Room)"
                value={
                  OR_ROOM_OPTIONS.includes((value.orRoom ?? '') as (typeof OR_ROOM_OPTIONS)[number])
                    ? value.orRoom
                    : ''
                }
                onChange={(e) => updateTop('orRoom', e.target.value)}
                className={inputBase}
              >
                <option value="">-- เลือก OR --</option>
                {OR_ROOM_OPTIONS.map((room) => (
                  <option key={room} value={room}>
                    {room}
                  </option>
                ))}
              </select>
            </label>

            <div className="lg:col-span-3 flex flex-col gap-1">
              <span className="text-xs font-medium text-slate-700">แพทย์ผ่าตัด (Surgeon)</span>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  aria-label="เลือกแพทย์ผ่าตัด"
                  value={isListedSurgeon ? currentSurgeon : ''}
                  onChange={(e) => updateTop('surgeon', e.target.value)}
                  className={`${inputBase} min-w-0`}
                >
                  <option value="">-- เลือกแพทย์ --</option>
                  {surgeonOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  aria-label="พิมพ์ชื่อแพทย์ผ่าตัด"
                  value={currentSurgeon === 'อื่นๆ' ? '' : currentSurgeon}
                  onChange={(e) => updateTop('surgeon', e.target.value)}
                  placeholder="หรือพิมพ์ชื่อ..."
                  maxLength={120}
                  className={`${inputBase} min-w-0`}
                />
              </div>
            </div>
          </div>

          {/* Cancel Surgery Option */}
          <div className="pt-2.5 border-t border-slate-100 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <label
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                  sp.isCancelled
                    ? 'bg-red-50 border-red-400 text-red-950'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(sp.isCancelled)}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    updatePostponement({
                      isCancelled: checked,
                      isPostponed: checked ? false : sp.isPostponed,
                    });
                  }}
                  className="rounded border-slate-300 text-red-700 focus:ring-red-600"
                />
                <Ban className="w-3.5 h-3.5 text-red-700 shrink-0" />
                <span>ยกเลิกผ่าตัด</span>
              </label>
              {sp.isCancelled && formatCancellationReasons(sp, true) && (
                <span className="text-[11px] text-red-800 truncate max-w-md">
                  เหตุผล: {formatCancellationReasons(sp, true)}
                </span>
              )}
            </div>

            {sp.isCancelled && (
              <div className="bg-red-50/75 border border-red-200 rounded-lg p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-red-950">
                      บันทึกการยกเลิกผ่าตัด (เก็บเป็นยอดยกเลิกผ่าตัดเท่านั้น)
                    </div>
                    <p className="text-[11px] text-red-800/90 mt-0.5">
                      เคสนี้จะไม่ถูกนำไปนับรวมในจำนวนหัตถการและสถิติข้อมูลคลินิกต่างๆ บนแดชบอร์ด
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updatePostponement({
                        isCancelled: false,
                        cancelReasons: [],
                        cancelNote: '',
                      })
                    }
                    className="text-[11px] font-medium text-red-800 hover:text-red-950 hover:underline"
                  >
                    ยกเลิกสถานะ
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                  {SURGERY_CANCELLATION_REASON_OPTIONS.map((opt) => {
                    const checked = (sp.cancelReasons ?? []).includes(opt.key);
                    return (
                      <label
                        key={opt.key}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-red-100/90 border-red-400 text-red-950 font-medium'
                            : 'bg-white border-red-200/80 text-slate-700 hover:bg-red-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCancellationReason(opt.key)}
                          className="rounded border-slate-300 text-red-700 focus:ring-red-600"
                        />
                        <span className="truncate">{opt.label}</span>
                      </label>
                    );
                  })}
                </div>

                <input
                  type="text"
                  value={sp.cancelNote ?? ''}
                  onChange={(e) => updatePostponement({ cancelNote: e.target.value })}
                  placeholder="หมายเหตุการยกเลิกผ่าตัด (ไม่บังคับ)..."
                  maxLength={500}
                  className={`${inputBase} w-full text-xs`}
                />
              </div>
            )}
          </div>
        </section>

        {/* Section 2: Operation, Diagnosis, NPO & Allergy */}
        <section className="border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <h3 className="text-sm font-bold text-[#243040]">
              2. Operation · Diagnosis · NPO & ประวัติแพ้ยา
            </h3>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-6">
              <OperationInput
                value={value.operation}
                onChange={(nextOp) => updateTop('operation', nextOp)}
                label="Operation (หัตถการที่ทำ)"
                placeholder="พิมพ์หรือเลือกหัตถการ เช่น Appendectomy, C/S, Explor lap, ORIF..."
                inputClassName={inputBase}
                labelClassName="text-xs font-semibold text-slate-700"
              />
            </div>

            <label className="lg:col-span-6 flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-700">
                Diagnosis (การวินิจฉัยโรค)
              </span>
              <input
                type="text"
                value={value.diagnosis}
                onChange={(e) => updateTop('diagnosis', e.target.value)}
                placeholder="เช่น Acute appendicitis, Fetal distress, Closed fracture femur..."
                maxLength={300}
                className={inputBase}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
            {/* Quick NPO / Full Stomach */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-700 shrink-0">NPO Time:</span>
              <button
                type="button"
                onClick={() =>
                  updateFormData({
                    premedication: {
                      ...pm,
                      npoTime: pm.npoTime === 'Full stomach / Not NPO' ? '' : 'Full stomach / Not NPO',
                    },
                  })
                }
                className={chipBtn(
                  /full\s*stomach|not\s*npo/i.test(pm.npoTime),
                  'danger',
                )}
              >
                Full stomach / Not NPO
              </button>
              <button
                type="button"
                onClick={() =>
                  updateFormData({
                    premedication: {
                      ...pm,
                      npoTime: pm.npoTime === 'NPO > 8 ชม.' ? '' : 'NPO > 8 ชม.',
                    },
                  })
                }
                className={chipBtn(pm.npoTime === 'NPO > 8 ชม.')}
              >
                NPO &gt; 8 ชม.
              </button>
              <input
                type="text"
                value={pm.npoTime}
                onChange={(e) =>
                  updateFormData({ premedication: { ...pm, npoTime: e.target.value } })
                }
                placeholder="ระบุเวลา NPO เช่น NPO 6 ชม."
                maxLength={120}
                className={`${inputBase} flex-1 min-w-[140px] text-xs`}
              />
            </div>

            {/* Quick Allergy */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-700 shrink-0">แพ้ยา/อาหาร:</span>
              <button
                type="button"
                onClick={() => updateHistory({ allergyStatus: toggleTri(h.allergyStatus, 'no') })}
                className={chipBtn(h.allergyStatus === 'no')}
              >
                {h.allergyStatus === 'no' ? '●' : '○'} No
              </button>
              <button
                type="button"
                onClick={() => updateHistory({ allergyStatus: toggleTri(h.allergyStatus, 'yes') })}
                className={chipBtn(h.allergyStatus === 'yes', 'danger')}
              >
                {h.allergyStatus === 'yes' ? '●' : '○'} Yes
              </button>
              {h.allergyStatus === 'yes' && (
                <input
                  type="text"
                  value={h.allergyDetail}
                  onChange={(e) => updateHistory({ allergyDetail: e.target.value })}
                  placeholder="ระบุชื่อยา/อาการแพ้"
                  maxLength={200}
                  className={`${inputBase} flex-1 min-w-[160px] text-xs border-rose-300`}
                />
              )}
            </div>
          </div>
        </section>

        {/* Section 3: Underlying Diseases */}
        <section className="border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <h3 className="text-sm font-bold text-[#243040]">
              3. โรคประจำตัว (Underlying Diseases)
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const nextStatus = toggleTri(h.underlyingStatus, 'no');
                  if (nextStatus === 'no') {
                    updateHistory({
                      underlyingStatus: 'no',
                      underlyingControl: '',
                      dm: false,
                      ht: false,
                      dlp: false,
                      ckd: false,
                      heartDisease: false,
                      otherUnderlying: [''],
                      underlyingDetail: '',
                    });
                  } else {
                    updateHistory({ underlyingStatus: nextStatus });
                  }
                }}
                className={chipBtn(h.underlyingStatus === 'no')}
              >
                {h.underlyingStatus === 'no' ? '●' : '○'} ไม่มีโรคประจำตัว (No)
              </button>
              <button
                type="button"
                onClick={() =>
                  updateHistory({ underlyingStatus: toggleTri(h.underlyingStatus, 'yes') })
                }
                className={chipBtn(h.underlyingStatus === 'yes')}
              >
                {h.underlyingStatus === 'yes' ? '●' : '○'} มีโรคประจำตัว (Yes)
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = h.underlyingControl === 'good' ? '' : 'good';
                  updateHistory({
                    underlyingControl: next,
                    underlyingStatus: next ? 'yes' : h.underlyingStatus,
                  });
                }}
                className={chipBtn(h.underlyingControl === 'good', 'success')}
              >
                Good control
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = h.underlyingControl === 'poor' ? '' : 'poor';
                  updateHistory({
                    underlyingControl: next,
                    underlyingStatus: next ? 'yes' : h.underlyingStatus,
                  });
                }}
                className={chipBtn(h.underlyingControl === 'poor', 'danger')}
              >
                Poor control
              </button>
            </div>
          </div>

          {/* Major 5 Comorbidities */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {(
              [
                { key: 'dm', label: 'DM (เบาหวาน)', controlKey: 'dmControl', detailKey: 'dmDetail' },
                { key: 'ht', label: 'HT (ความดันสูง)', controlKey: 'htControl', detailKey: 'htDetail' },
                { key: 'dlp', label: 'DLP (ไขมันในเลือด)', controlKey: 'dlpControl', detailKey: 'dlpDetail' },
                { key: 'ckd', label: 'โรคไต (CKD)', controlKey: 'ckdControl', detailKey: 'ckdDetail' },
                { key: 'heartDisease', label: 'โรคหัวใจ', controlKey: 'heartDiseaseControl', detailKey: 'heartDiseaseDetail' },
              ] as const
            ).map((disease) => {
              const checked = Boolean(h[disease.key]);
              const detailVal = (h[disease.detailKey] ?? '') as string;
              return (
                <div
                  key={disease.key}
                  className={`rounded-lg border p-2.5 space-y-2 transition-colors ${
                    checked ? 'bg-blue-50/70 border-blue-300' : 'bg-slate-50/60 border-slate-200'
                  }`}
                >
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        updateHistory({
                          [disease.key]: e.target.checked,
                          underlyingStatus: e.target.checked ? 'yes' : h.underlyingStatus,
                        })
                      }
                      className="rounded border-slate-400 text-blue-800 focus:ring-blue-800"
                    />
                    <span>{disease.label}</span>
                  </label>
                  {checked && (
                    <input
                      type="text"
                      value={detailVal}
                      onChange={(e) =>
                        updateHistory({
                          [disease.detailKey]: e.target.value,
                          underlyingStatus: 'yes',
                        })
                      }
                      placeholder="รายละเอียดสั้นๆ (ถ้ามี)"
                      maxLength={200}
                      className={`${inputBase} w-full text-xs py-1`}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Quick Comorbidity Chips + Custom Other Underlying */}
          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-slate-600 mr-1">โรคอื่นๆ ที่พบบ่อย:</span>
              {COMMON_OTHER_UNDERLYING_CHIPS.map((label) => {
                const active = hasOtherUnderlyingChip(label);
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => toggleOtherUnderlyingChip(label)}
                    className={chipBtn(active)}
                  >
                    {active ? '☑' : '☐'} {label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newOtherDisease}
                    onChange={(e) => setNewOtherDisease(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddOtherDisease();
                      }
                    }}
                    placeholder="พิมพ์โรคประจำตัวอื่นๆ เพิ่มเติม เช่น Epilepsy, CA colon..."
                    maxLength={120}
                    className={`${inputBase} flex-1 text-xs`}
                  />
                  <button
                    type="button"
                    onClick={handleAddOtherDisease}
                    disabled={!newOtherDisease.trim()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded-lg hover:bg-blue-900 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    เพิ่มโรค
                  </button>
                </div>

                {h.otherUnderlying.some((item) => item.trim()) && (
                  <div className="flex flex-wrap gap-1.5">
                    {h.otherUnderlying.map((item, idx) =>
                      item.trim() ? (
                        <span
                          key={`${item}-${idx}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-xs bg-slate-100 border border-slate-300 rounded-md text-slate-800"
                        >
                          <span>{item}</span>
                          <button
                            type="button"
                            onClick={() => {
                              const next = h.otherUnderlying.filter((_, i) => i !== idx);
                              updateHistory({
                                otherUnderlying: next.length > 0 ? next : [''],
                              });
                            }}
                            aria-label={`ลบ ${item}`}
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ) : null,
                    )}
                  </div>
                )}
              </div>

              <input
                type="text"
                value={h.underlyingDetail ?? ''}
                onChange={(e) =>
                  updateHistory({
                    underlyingDetail: e.target.value,
                    underlyingStatus: e.target.value.trim() ? 'yes' : h.underlyingStatus,
                  })
                }
                placeholder="รายละเอียดโรคประจำตัว / ยาประจำที่สำคัญเพิ่มเติม (ถ้ามี)"
                maxLength={500}
                className={`${inputBase} text-xs self-start`}
              />
            </div>
          </div>
        </section>

        {/* Section 4: Anesthetic Technique & Total Anesthesia Duration */}
        <section className="border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#243040]">
                4. Technique การระงับความรู้สึก & ระยะเวลาระงับความรู้สึก
              </h3>
              {derivedAnesthesia && (
                <span className="px-2 py-0.5 text-xs font-bold rounded bg-blue-50 text-blue-900 border border-blue-200">
                  ประเภทหลัก: {derivedAnesthesia}
                  {durationGroupLabel && durationGroupLabel !== derivedAnesthesia
                    ? ` (${durationGroupLabel})`
                    : ''}
                </span>
              )}
            </div>

            {/* 1-Click Technique Mode Selector */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-slate-600 mr-1">เลือกกลุ่มด่วน:</span>
              {(
                [
                  { id: 'GA', label: 'GA' },
                  { id: 'RA', label: 'PNB or RA' },
                  { id: 'GA+RA', label: 'GA + RA' },
                  { id: 'MAC', label: 'MAC' },
                ] as const
              ).map((m) => {
                const isActive =
                  (m.id === 'GA' && derivedAnesthesia === 'GA') ||
                  (m.id === 'RA' && derivedAnesthesia === 'RA') ||
                  (m.id === 'GA+RA' && derivedAnesthesia === 'GA+RA') ||
                  (m.id === 'MAC' && derivedAnesthesia === 'MAC');
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => applyTechniqueGroup(m.id)}
                    className={chipBtn(isActive)}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            {/* GA */}
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 min-w-[165px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={ap.gaSelected}
                  onChange={(e) =>
                    updatePlan({
                      gaSelected: e.target.checked,
                      gaMethods: e.target.checked ? ap.gaMethods : [],
                      gaOther: e.target.checked ? ap.gaOther : '',
                    })
                  }
                  className="rounded border-slate-400 text-blue-800 focus:ring-blue-800"
                />
                General anesthesia (GA)
              </label>
              {(['Intubation', 'LMA', 'Mask', 'TIVA', 'Other'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => toggleGaMethod(m)}
                  className={chipBtn(ap.gaMethods.includes(m))}
                >
                  {ap.gaMethods.includes(m) ? '●' : '○'} {m}
                </button>
              ))}
              {ap.gaMethods.includes('Other') && (
                <input
                  type="text"
                  value={ap.gaOther}
                  onChange={(e) => updatePlan({ gaOther: e.target.value })}
                  placeholder="ระบุ GA อื่นๆ"
                  className={`${inputBase} w-44 text-xs`}
                />
              )}
            </div>

            {/* RA / PNB */}
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 min-w-[165px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={ap.raSelected}
                  onChange={(e) =>
                    updatePlan({
                      raSelected: e.target.checked,
                      raMethods: e.target.checked ? ap.raMethods : [],
                      raOther: e.target.checked ? ap.raOther : '',
                    })
                  }
                  className="rounded border-slate-400 text-blue-800 focus:ring-blue-800"
                />
                Regional / PNB (RA)
              </label>
              {(['Spinal block', 'Epidural', 'Nerve block', 'Other'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => toggleRaMethod(m)}
                  className={chipBtn(ap.raMethods.includes(m))}
                >
                  {ap.raMethods.includes(m) ? '●' : '○'} {m}
                </button>
              ))}
              {ap.raMethods.includes('Other') && (
                <input
                  type="text"
                  value={ap.raOther}
                  onChange={(e) => updatePlan({ raOther: e.target.value })}
                  placeholder="ระบุ RA อื่นๆ"
                  className={`${inputBase} w-44 text-xs`}
                />
              )}
            </div>

            {/* MAC */}
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 min-w-[165px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(ap.macSelected)}
                  onChange={(e) =>
                    updatePlan({
                      macSelected: e.target.checked,
                      macDetail: e.target.checked ? ap.macDetail : '',
                    })
                  }
                  className="rounded border-slate-400 text-blue-800 focus:ring-blue-800"
                />
                MAC (Monitored Care)
              </label>
              {ap.macSelected && (
                <input
                  type="text"
                  value={ap.macDetail ?? ''}
                  onChange={(e) => updatePlan({ macDetail: e.target.value })}
                  placeholder="รายละเอียด MAC (ถ้ามี)"
                  maxLength={120}
                  className={`${inputBase} w-64 text-xs`}
                />
              )}
            </div>
          </div>

          {/* Total Anesthesia Duration */}
          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#243040]">
                <Clock className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                รวมเวลาระงับความรู้สึก (Anesthesia Time)
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <label className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={2}
                    aria-label="ระยะเวลาระงับความรู้สึก (ชั่วโมง)"
                    placeholder="0"
                    value={hoursInput}
                    onChange={(e) => handleDurationPartsChange(e.target.value, minutesInput)}
                    onBlur={normalizeDurationPartsOnBlur}
                    className={`${inputBase} w-14 text-center font-mono tabular-nums text-xs`}
                  />
                  <span className="text-xs font-medium text-slate-600">ชั่วโมง</span>
                </label>
                <label className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={3}
                    aria-label="ระยะเวลาระงับความรู้สึก (นาที)"
                    placeholder="00"
                    value={minutesInput}
                    onChange={(e) => handleDurationPartsChange(hoursInput, e.target.value)}
                    onBlur={normalizeDurationPartsOnBlur}
                    className={`${inputBase} w-14 text-center font-mono tabular-nums text-xs`}
                  />
                  <span className="text-xs font-medium text-slate-600">นาที</span>
                </label>
              </div>
              {anesthesiaDurationMin !== null && (
                <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-xs font-mono tabular-nums font-bold text-blue-900">
                  = {formatAnesthesiaDuration(anesthesiaDurationMin)} ({anesthesiaDurationMin} นาที)
                </span>
              )}
              {(hoursInput !== '' || minutesInput !== '' || rawDurationValue.trim() !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setHoursInput('');
                    setMinutesInput('');
                    lastEmittedTotalRef.current = null;
                    updateAnesthesiaDuration('');
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-md"
                >
                  <RotateCcw className="w-3 h-3" />
                  ล้าง
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[11px] text-slate-500 mr-1">เลือกด่วน:</span>
              {QUICK_DURATION_PRESETS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    const nextSplit = splitAnesthesiaDurationMinutes(mins);
                    setHoursInput(nextSplit.hours);
                    setMinutesInput(nextSplit.minutes);
                    lastEmittedTotalRef.current = mins;
                    updateAnesthesiaDuration(String(mins));
                  }}
                  className={`px-2 py-1 text-[11px] font-mono tabular-nums font-medium rounded border transition-colors ${
                    anesthesiaDurationMin === mins
                      ? 'bg-blue-800 text-white border-blue-800'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {formatAnesthesiaDuration(mins)}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Section 5: ASA Class (Emergency) & Problem List */}
        <section className="border border-slate-200 rounded-xl p-4 space-y-4">
          {/* ASA Classification + E */}
          <div className="space-y-2 pb-3 border-b border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#243040]">
                5. ASA Classification (Emergency) & Problem List
              </h3>
              {value.asaClass && (
                <span
                  className={`px-2.5 py-0.5 text-xs font-bold rounded border tabular-nums ${
                    value.asaEmergency || ['III', 'IV', 'V', 'VI'].includes(value.asaClass)
                      ? 'bg-rose-50 text-rose-800 border-rose-300'
                      : 'bg-blue-50 text-blue-900 border-blue-200'
                  }`}
                >
                  สรุป: ASA {value.asaClass}
                  {value.asaEmergency ? ' E' : ''}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(['I', 'II', 'III', 'IV', 'V', 'VI'] as const).map((cls) => (
                <button
                  key={cls}
                  type="button"
                  onClick={() =>
                    updateTop('asaClass', value.asaClass === cls ? '' : (cls as AsaClass))
                  }
                  className={chipBtn(
                    value.asaClass === cls,
                    cls === 'IV' || cls === 'V' || cls === 'VI' ? 'danger' : 'default',
                  )}
                >
                  {value.asaClass === cls ? '●' : '○'} Class {cls}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  const nextEmerg = !value.asaEmergency;
                  onChange({
                    ...value,
                    asaEmergency: nextEmerg,
                    scheduleType: nextEmerg ? 'emergency' : 'elective',
                  });
                }}
                className={chipBtn(value.asaEmergency, 'danger')}
              >
                {value.asaEmergency ? '●' : '○'} E (Emergency)
              </button>
            </div>
          </div>

          {/* Problem List */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-xs font-bold text-slate-800">
                  Problem List (ปัญหาทางคลินิก — ซิงค์เข้าสถิติระบบอวัยวะบนแดชบอร์ดอัตโนมัติ)
                </span>
                {autoProblems.length > 0 && missingAutoProblems.length === 0 && (
                  <span className="text-[11px] text-emerald-700 font-medium">
                    ซิงค์ข้อมูลอัตโนมัติครบแล้ว
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!isSorted && (
                  <button
                    type="button"
                    onClick={() =>
                      updateFormData({
                        problemList: sortProblemListBySeverity(fd.problemList, autoProblems),
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                  >
                    <ArrowDownWideNarrow className="w-3.5 h-3.5 text-blue-800" />
                    เรียงลำดับ
                  </button>
                )}
                {fd.problemList.some((s) => s.trim().length > 0) && (
                  <button
                    type="button"
                    onClick={() =>
                      updateFormData({
                        problemList: refreshAutoProblems(value),
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-slate-600" />
                    ประมวลผลใหม่
                  </button>
                )}
                {missingAutoProblems.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      updateFormData({
                        problemList: applyAutoProblems(value),
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    ดึงข้อมูลลง Problem list (+{missingAutoProblems.length})
                  </button>
                )}
                {fd.problemList.length < 12 && (
                  <button
                    type="button"
                    onClick={() => updateFormData({ problemList: [...fd.problemList, ''] })}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-800 hover:text-blue-900 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    เพิ่ม Problem
                  </button>
                )}
              </div>
            </div>

            {missingAutoProblems.length > 0 && (
              <div className="bg-blue-50/70 border border-blue-200 rounded-lg p-2.5 space-y-1.5">
                <div className="text-[11px] font-medium text-blue-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                  พบปัญหาจากการประเมินเบื้องต้น (คลิกเพื่อเพิ่มเข้า Problem list):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {missingAutoProblems.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      onClick={() =>
                        updateFormData({
                          problemList: applyAutoProblems(value, [entry]),
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-blue-50"
                    >
                      <Plus className="w-3 h-3 text-blue-700 shrink-0" />
                      <span>{entry.text}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Quick Emergency Problem Chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500 mr-1">
                เพิ่มปัญหา Emergency ด่วน:
              </span>
              {EMERGENCY_QUICK_PROBLEMS.map((probText) => {
                const alreadyAdded = fd.problemList.some(
                  (p) => p.trim().toLowerCase() === probText.toLowerCase(),
                );
                return (
                  <button
                    key={probText}
                    type="button"
                    disabled={alreadyAdded}
                    onClick={() => appendQuickProblem(probText)}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                      alreadyAdded
                        ? 'bg-rose-50 text-rose-800 border-rose-200 opacity-75 cursor-default'
                        : 'bg-white text-slate-700 border-slate-300 hover:border-rose-400 hover:bg-rose-50'
                    }`}
                  >
                    {alreadyAdded ? '✓ ' : '+ '}
                    {probText}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {fd.problemList.map((prob, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <span className="font-mono tabular-nums text-xs text-slate-500 w-5 shrink-0">
                    {idx + 1}.
                  </span>
                  <input
                    type="text"
                    value={prob}
                    onChange={(e) => {
                      const next = [...fd.problemList];
                      next[idx] = e.target.value;
                      updateFormData({ problemList: next });
                    }}
                    placeholder={`Problem ข้อ ${idx + 1}`}
                    maxLength={250}
                    className={`${inputBase} flex-1 text-xs`}
                  />
                  {prob.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...fd.problemList];
                        next[idx] = '';
                        updateFormData({ problemList: next });
                      }}
                      aria-label={`ล้าง Problem ข้อ ${idx + 1}`}
                      className="p-1 text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {fd.problemList.length > 6 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateFormData({
                          problemList: fd.problemList.filter((_, i) => i !== idx),
                        })
                      }
                      aria-label="ลบ Problem"
                      className="p-1 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            {onSwitchToPaper && (
              <button
                type="button"
                onClick={onSwitchToPaper}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <FileText className="w-3.5 h-3.5 text-blue-700" />
                ดูแบบเอกสารจริง A4
              </button>
            )}
            {onSwitchToDetailedForm && (
              <button
                type="button"
                onClick={onSwitchToDetailedForm}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <FileText className="w-3.5 h-3.5 text-slate-600" />
                เปิดแบบฟอร์มละเอียด (ANE-FM-002-03)
              </button>
            )}
            {onPrintPreOp && (
              <button
                type="button"
                onClick={onPrintPreOp}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ppink-800 bg-ppink-50 border border-ppink-200 rounded-lg hover:bg-ppink-100 whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5 text-ppink-600" />
                พิมพ์ใบ Pre-op A4
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onGoToPostOp && (
              <button
                type="button"
                onClick={onGoToPostOp}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-pgreen-800 bg-pgreen-50 border border-pgreen-200 rounded-lg hover:bg-pgreen-100 whitespace-nowrap shrink-0"
              >
                ไปหน้า Post-op
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded-lg hover:bg-blue-900 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              {isSaving ? 'กำลังบันทึก...' : 'บันทึกใบ Pre-op Emergency'}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
