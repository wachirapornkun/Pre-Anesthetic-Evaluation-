import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, RotateCcw, ShieldAlert } from 'lucide-react';
import {
  classifyAnesthesiaDurationGroup,
  computeAnesthesiaDurationMinutes,
  computeClinicalSummary,
  formatAnesthesiaDuration,
  formatDrinkingDetail,
  formatDrugAddictionDetail,
  formatOxygenSupportSummary,
  formatSmokingDetail,
  getMedicationLines,
  getPostOpVisitCompleteness,
  getRecordAnesthesiaDurationMinutes,
  parseAnesthesiaDurationMinutes,
  PreAnestheticEvaluation,
  splitAnesthesiaDurationMinutes,
} from '../types/evaluation';

interface ClinicalSummaryBarProps {
  evaluation: PreAnestheticEvaluation;
  onChange?: (next: PreAnestheticEvaluation) => void;
}

export function ClinicalSummaryBar({ evaluation, onChange }: ClinicalSummaryBarProps) {
  const summary = computeClinicalSummary(evaluation);
  const pa = evaluation.formData.postAnesthesia;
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
  const anesthesiaGroup = classifyAnesthesiaDurationGroup(evaluation);
  const anesthesiaGroupLabel =
    anesthesiaGroup === 'GA'
      ? 'GA'
      : anesthesiaGroup === 'GA+RA'
      ? 'GA + RA'
      : anesthesiaGroup === 'PNB_RA'
      ? 'PNB or RA'
      : evaluation.formData.anestheticPlan?.macSelected || evaluation.anesthesiaType === 'MAC'
      ? 'MAC'
      : '';

  const updateAnesthesiaDuration = (nextValue: string) => {
    if (!onChange) return;
    onChange({
      ...evaluation,
      formData: {
        ...evaluation.formData,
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
  }, [anesthesiaDurationMin, evaluation.id]);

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
  const postOpStatus = getPostOpVisitCompleteness(
    pa,
    evaluation.formData.postOpComplication,
  );
  const medicationLines = getMedicationLines(evaluation.formData.history.medication);

  const airwayColor =
    summary.airwayRiskLevel === 'high'
      ? 'text-prose-800 bg-prose-50 border-prose-200'
      : summary.airwayRiskLevel === 'moderate'
      ? 'text-pyellow-800 bg-pyellow-50 border-pyellow-200'
      : summary.airwayRiskLevel === 'low'
      ? 'text-pgreen-800 bg-pgreen-50 border-pgreen-200'
      : 'text-slate-600 bg-slate-50 border-pborder';

  const airwayLabel =
    summary.airwayRiskLevel === 'high'
      ? 'ความเสี่ยง Airway สูง'
      : summary.airwayRiskLevel === 'moderate'
      ? 'เฝ้าระวัง Airway'
      : summary.airwayRiskLevel === 'low'
      ? 'Airway ปกติ'
      : 'รอประเมิน Airway';

  const asaHighRisk =
    evaluation.asaClass === 'III' ||
    evaluation.asaClass === 'IV' ||
    evaluation.asaClass === 'V' ||
    evaluation.asaClass === 'VI' ||
    evaluation.asaEmergency;

  return (
    <section
      aria-label="สรุปผลทางคลินิก"
      className="no-print bg-white border border-pborder rounded-xl px-4 py-2.5 space-y-2"
    >
      {/* Row 1: Clinical Brief + Post-op Status + Completeness + Inline Anesthesia Duration */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0 flex-1">
          <p className="text-xs sm:text-sm font-semibold text-[#243040] truncate">
            {summary.clinicalBrief}
          </p>
          <span
            className={`text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
              postOpStatus.isComplete ? 'text-pgreen-800' : 'text-pyellow-800'
            }`}
          >
            {postOpStatus.isComplete ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-pgreen-600" />
                <span>Post-op ครบ</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-pyellow-600" />
                <span>
                  ยังไม่เยี่ยม Post-op
                  {postOpStatus.hasAnyInput
                    ? ` (${postOpStatus.filledCount}/${postOpStatus.totalRequired})`
                    : ''}
                </span>
              </>
            )}
          </span>
          <span className="font-mono tabular-nums text-xs font-semibold text-pblue-800 whitespace-nowrap shrink-0">
            ครบ {summary.completenessPercent}%
          </span>
        </div>

        {/* Inline Anesthesia Duration */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs shrink-0">
          <Clock className="w-3.5 h-3.5 text-pblue-600 shrink-0" />
          <span className="font-medium text-slate-600 whitespace-nowrap">
            เวลาระงับฯ{anesthesiaGroupLabel ? ` (${anesthesiaGroupLabel})` : ''}
          </span>
          <input
            type="text"
            inputMode="numeric"
            maxLength={2}
            aria-label="ระยะเวลาระงับความรู้สึก (ชั่วโมง)"
            placeholder="0"
            value={hoursInput}
            disabled={!onChange}
            onChange={(e) => handleDurationPartsChange(e.target.value, minutesInput)}
            onBlur={normalizeDurationPartsOnBlur}
            className="w-11 bg-white border border-pborder rounded px-1.5 py-0.5 text-xs font-mono tabular-nums text-center text-[#243040] focus:outline-none focus:border-pblue-400"
          />
          <span className="text-slate-500">ชม.</span>
          <input
            type="text"
            inputMode="numeric"
            maxLength={3}
            aria-label="ระยะเวลาระงับความรู้สึก (นาที)"
            placeholder="00"
            value={minutesInput}
            disabled={!onChange}
            onChange={(e) => handleDurationPartsChange(hoursInput, e.target.value)}
            onBlur={normalizeDurationPartsOnBlur}
            className="w-12 bg-white border border-pborder rounded px-1.5 py-0.5 text-xs font-mono tabular-nums text-center text-[#243040] focus:outline-none focus:border-pblue-400"
          />
          <span className="text-slate-500">น.</span>
          {anesthesiaDurationMin !== null && (
            <span className="font-mono tabular-nums font-semibold text-pblue-800 whitespace-nowrap">
              ({formatAnesthesiaDuration(anesthesiaDurationMin)})
            </span>
          )}
          {(hoursInput !== '' || minutesInput !== '' || rawDurationValue.trim() !== '') &&
            onChange && (
              <button
                type="button"
                onClick={() => {
                  setHoursInput('');
                  setMinutesInput('');
                  lastEmittedTotalRef.current = null;
                  updateAnesthesiaDuration('');
                }}
                className="p-1 text-slate-400 hover:text-prose-700 rounded transition-colors"
                title="ล้างเวลาระงับความรู้สึก"
                aria-label="ล้างเวลาระงับความรู้สึก"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
        </div>
      </div>

      {/* Row 2: Compact Key Clinical Metrics (quiet inline hairline strip) */}
      <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="tabular-nums text-slate-600">
          ASA:{' '}
          <strong className={asaHighRisk ? 'text-prose-800' : 'text-[#243040]'}>
            {summary.asaLabel}
          </strong>
        </span>
        <span className="text-slate-300" aria-hidden="true">
          ·
        </span>
        <span className="font-mono tabular-nums text-slate-600">
          BMI: <strong className="text-[#243040]">{summary.bmiLabel}</strong>
        </span>
        <span className="text-slate-300" aria-hidden="true">
          ·
        </span>
        <span
          className={`inline-flex items-center gap-1 font-semibold px-1.5 py-0.5 rounded border ${airwayColor}`}
        >
          {summary.airwayRiskLevel === 'high' ? (
            <ShieldAlert className="w-3 h-3 shrink-0" />
          ) : summary.airwayRiskLevel === 'moderate' ? (
            <AlertTriangle className="w-3 h-3 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3 h-3 shrink-0" />
          )}
          <span>{airwayLabel}</span>
        </span>
        <span className="text-slate-300" aria-hidden="true">
          ·
        </span>
        <span className="text-slate-600">
          NPO:{' '}
          <strong
            className={
              evaluation.formData.premedication.npoTime.trim()
                ? 'text-prose-800 font-bold'
                : 'text-slate-500 font-medium'
            }
          >
            {evaluation.formData.premedication.npoTime.trim() || 'ยังไม่ระบุ'}
          </strong>
          {evaluation.formData.premedication.onIvf.trim() && (
            <span className="text-slate-500 ml-1.5">
              (IVF: {evaluation.formData.premedication.onIvf.trim()})
            </span>
          )}
        </span>
        <span className="text-slate-300" aria-hidden="true">
          ·
        </span>
        <span className="font-mono tabular-nums text-slate-600">
          Blood: <strong className="text-[#243040]">{summary.bloodPrepSummary}</strong>
        </span>
      </div>

      {/* Row 3: Clinical Alerts (only shown when alerts/findings exist) */}
      {(summary.allergyFlag ||
        summary.airwayReasons.length > 0 ||
        Boolean(formatOxygenSupportSummary(evaluation.formData.physicalExam.oxygenSupport)) ||
        summary.labAlerts.length > 0 ||
        summary.underlyingTags.length > 0 ||
        medicationLines.length > 0 ||
        evaluation.formData.history.smokingStatus === 'yes' ||
        evaluation.formData.history.drinkingStatus === 'yes' ||
        evaluation.formData.history.drugAddictionStatus === 'yes') && (
        <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-start gap-x-4 gap-y-1 text-xs">
          {summary.allergyFlag && (
            <span className="inline-flex items-center gap-1 font-semibold text-prose-800">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-prose-600" />
              {summary.allergyFlag}
            </span>
          )}
          {summary.airwayReasons.length > 0 && (
            <span className="text-pyellow-800 font-medium">
              Airway: {summary.airwayReasons.join(', ')}
            </span>
          )}
          {formatOxygenSupportSummary(evaluation.formData.physicalExam.oxygenSupport) && (
            <span className="text-pblue-800 font-medium">
              O2/Vent:{' '}
              <strong className="font-semibold">
                {formatOxygenSupportSummary(evaluation.formData.physicalExam.oxygenSupport)}
              </strong>
            </span>
          )}
          {summary.underlyingTags.length > 0 && (
            <span className="text-slate-700">
              โรคประจำตัว:{' '}
              <strong className="font-semibold">{summary.underlyingTags.join(', ')}</strong>
            </span>
          )}
          {medicationLines.length > 0 && (
            <div className="text-slate-700 inline-flex items-start gap-1">
              <span className="shrink-0">ยาประจำ:</span>
              <span className="font-semibold">{medicationLines.join(', ')}</span>
            </div>
          )}
          {evaluation.formData.history.smokingStatus === 'yes' && (
            <span className="text-slate-700">
              สูบบุหรี่:{' '}
              <strong className="font-semibold">
                {formatSmokingDetail(evaluation.formData.history)}
              </strong>
            </span>
          )}
          {evaluation.formData.history.drinkingStatus === 'yes' && (
            <span className="text-slate-700">
              ดื่มสุรา:{' '}
              <strong className="font-semibold">
                {formatDrinkingDetail(evaluation.formData.history)}
              </strong>
            </span>
          )}
          {evaluation.formData.history.drugAddictionStatus === 'yes' && (
            <span className="text-prose-800">
              สารเสพติด:{' '}
              <strong className="font-semibold">
                {formatDrugAddictionDetail(evaluation.formData.history) || 'มีประวัติ'}
              </strong>
            </span>
          )}
          {summary.labAlerts.map((alert, idx) => (
            <span
              key={idx}
              className={`font-medium ${
                alert.level === 'critical' ? 'text-prose-800' : 'text-pyellow-800'
              }`}
            >
              [{alert.category}] {alert.message}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
