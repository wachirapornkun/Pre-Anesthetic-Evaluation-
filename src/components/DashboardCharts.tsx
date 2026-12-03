import React, { useMemo, useState } from 'react';
import {
  ANESTHESIA_DURATION_BRACKETS,
  AnesthesiaDurationBracketKey,
  AnesthesiaDurationDetailGroupKey,
  formatAnesthesiaDuration,
} from '../types/evaluation';
import { OrganSystemBucket, OrganSystemKey } from '../utils/organSystemClassifier';

export interface DonutSegment {
  key: string;
  label: string;
  value: number;
  color: string;
  subtext?: string;
}

interface DonutChartProps {
  segments: DonutSegment[];
  total: number;
  centerLabel: string;
  emptyText?: string;
}

export function DonutChart({
  segments,
  total,
  centerLabel,
  emptyText = 'ยังไม่มีข้อมูล',
}: DonutChartProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const visibleSegments = segments.filter((s) => s.value > 0);
  const radius = 56;
  const strokeWidth = 20;
  const size = 152;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;

  const activeSegment = hoveredKey
    ? segments.find((s) => s.key === hoveredKey) ?? null
    : null;

  let cumulativeFraction = 0;
  const arcs = visibleSegments.map((seg) => {
    const fraction = total > 0 ? seg.value / total : 0;
    const dashLength = Math.max(0, fraction * circumference - (visibleSegments.length > 1 ? 2.2 : 0));
    const dashOffset = -cumulativeFraction * circumference;
    cumulativeFraction += fraction;
    return {
      ...seg,
      fraction,
      dashLength,
      dashOffset,
    };
  });

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      {/* SVG Donut */}
      <div className="relative w-[152px] h-[152px] shrink-0">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="w-full h-full -rotate-90"
          role="img"
          aria-label={centerLabel}
        >
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="#f1f5f9"
            strokeWidth={strokeWidth}
          />
          {arcs.map((arc) => {
            const isDimmed = hoveredKey !== null && hoveredKey !== arc.key;
            const isFocused = hoveredKey === arc.key;
            return (
              <circle
                key={arc.key}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={arc.color}
                strokeWidth={isFocused ? strokeWidth + 3 : strokeWidth}
                strokeDasharray={`${arc.dashLength} ${circumference}`}
                strokeDashoffset={arc.dashOffset}
                strokeLinecap="butt"
                opacity={isDimmed ? 0.35 : 1}
                className="transition-all duration-200 cursor-pointer"
                onMouseEnter={() => setHoveredKey(arc.key)}
                onMouseLeave={() => setHoveredKey(null)}
              />
            );
          })}
        </svg>

        {/* Center Readout */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
          {activeSegment ? (
            <>
              <span className="text-lg font-bold font-mono tabular-nums text-slate-900 leading-tight">
                {activeSegment.value}
              </span>
              <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-600">
                {total > 0 ? ((activeSegment.value / total) * 100).toFixed(1) : '0.0'}%
              </span>
              <span className="text-[10px] font-medium text-slate-500 truncate max-w-[92px] mt-0.5">
                {activeSegment.label}
              </span>
            </>
          ) : (
            <>
              <span className="text-xl font-bold font-mono tabular-nums text-slate-900 leading-tight">
                {total}
              </span>
              <span className="text-[11px] font-medium text-slate-500 mt-0.5">
                {total > 0 ? centerLabel : emptyText}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Legend & Share Bars */}
      <div className="flex-1 w-full space-y-2.5 min-w-0">
        {segments.map((seg) => {
          const pct = total > 0 ? (seg.value / total) * 100 : 0;
          const isFocused = hoveredKey === seg.key;
          return (
            <div
              key={seg.key}
              onMouseEnter={() => setHoveredKey(seg.key)}
              onMouseLeave={() => setHoveredKey(null)}
              className={`rounded-lg px-2 py-1.5 -mx-2 transition-colors ${
                isFocused ? 'bg-slate-50' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: seg.color }}
                  />
                  <span className="font-medium text-slate-800 truncate">{seg.label}</span>
                  {seg.subtext && (
                    <span className="text-[11px] text-slate-400 truncate hidden sm:inline">
                      {seg.subtext}
                    </span>
                  )}
                </div>
                <span className="font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap shrink-0">
                  {seg.value} ราย{' '}
                  <span className="font-normal text-slate-500">({pct.toFixed(1)}%)</span>
                </span>
              </div>
              <div className="mt-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, pct)}%`,
                    backgroundColor: seg.color,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface MonthlyElectiveVisitPoint {
  monthKey: string;
  label: string;
  fullLabel: string;
  year: string;
  totalElective: number;
  preOpVisited: number;
  postOpVisited: number;
  preOpPct: number;
  postOpPct: number;
}

interface ElectiveMonthlyVisitChartProps {
  monthlyData: MonthlyElectiveVisitPoint[];
  availableYears: string[];
  selectedYear: string;
  onSelectYear: (year: string) => void;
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

export function ElectiveMonthlyVisitChart({
  monthlyData,
  availableYears,
  selectedYear,
  onSelectYear,
}: ElectiveMonthlyVisitChartProps) {
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);

  const totals = monthlyData.reduce(
    (acc, item) => {
      acc.elective += item.totalElective;
      acc.pre += item.preOpVisited;
      acc.post += item.postOpVisited;
      return acc;
    },
    { elective: 0, pre: 0, post: 0 },
  );

  const overallPrePct = totals.elective > 0 ? (totals.pre / totals.elective) * 100 : 0;
  const overallPostPct = totals.elective > 0 ? (totals.post / totals.elective) * 100 : 0;

  const activePoint = hoveredMonth
    ? monthlyData.find((d) => d.monthKey === hoveredMonth) ?? null
    : null;

  // Chart geometry
  const chartHeight = 254;
  const padTop = 34;
  const padRight = 20;
  const padBottom = 50;
  const padLeft = 44;
  const plotHeight = chartHeight - padTop - padBottom;
  const groupSlotWidth = Math.max(82, Math.min(120, Math.floor(680 / Math.max(1, monthlyData.length))));
  const chartWidth = Math.max(520, padLeft + padRight + monthlyData.length * groupSlotWidth);
  const plotWidth = chartWidth - padLeft - padRight;
  const barWidth = Math.min(26, Math.max(16, Math.floor((groupSlotWidth - 28) / 2)));
  const barGap = 6;

  const yTicks = [0, 25, 50, 75, 100];
  const yForPct = (pct: number) => padTop + plotHeight * (1 - Math.max(0, Math.min(100, pct)) / 100);
  const target100Y = yForPct(100);

  return (
    <div className="bg-white border border-pborder rounded-xl p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-pborder">
        <div>
          <h3 className="text-sm font-semibold text-[#243040]">
            อัตราการเยี่ยมผู้ป่วย Elective Case รายเดือน (% เยี่ยม Pre-op และ % เยี่ยม Post-op)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            คำนวณเฉพาะเคส Elective แยกตามเดือนผ่าตัด เปรียบเทียบสัดส่วนการเยี่ยมก่อนผ่าตัด (Pre-op) และหลังผ่าตัด (Post-op)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {availableYears.length > 1 && (
            <label className="no-print inline-flex items-center gap-1.5 text-xs">
              <span className="text-slate-500 font-medium">ปี:</span>
              <select
                value={selectedYear}
                onChange={(e) => onSelectYear(e.target.value)}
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

          {/* Legend */}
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
      </div>

      {/* Summary Metrics Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums text-slate-700">
          <span>
            Elective ทั้งหมด:{' '}
            <strong className="text-[#243040] text-sm">{totals.elective}</strong> ราย
          </span>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <span>
            เยี่ยม Pre-op รวม:{' '}
            <strong className="text-pblue-800 text-sm">{overallPrePct.toFixed(1)}%</strong>{' '}
            <span className="text-slate-500">({totals.pre}/{totals.elective})</span>
            {totals.elective > 0 && (
              <span
                className={`ml-1.5 font-sans text-[11px] font-semibold ${
                  overallPrePct >= 100 ? 'text-pgreen-800' : 'text-prose-700'
                }`}
              >
                {overallPrePct >= 100 ? '✓ ผ่านเกณฑ์ 100%' : '(เกณฑ์ 100%)'}
              </span>
            )}
          </span>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <span>
            เยี่ยม Post-op รวม:{' '}
            <strong className="text-pgreen-800 text-sm">{overallPostPct.toFixed(1)}%</strong>{' '}
            <span className="text-slate-500">({totals.post}/{totals.elective})</span>
            {totals.elective > 0 && (
              <span
                className={`ml-1.5 font-sans text-[11px] font-semibold ${
                  overallPostPct >= 100 ? 'text-pgreen-800' : 'text-prose-700'
                }`}
              >
                {overallPostPct >= 100 ? '✓ ผ่านเกณฑ์ 100%' : '(เกณฑ์ 100%)'}
              </span>
            )}
          </span>
        </div>

        {activePoint && (
          <div className="text-xs font-mono tabular-nums text-slate-700 bg-pblue-50/70 border border-pblue-200 rounded-lg px-3 py-1">
            <strong className="font-sans text-[#243040]">{activePoint.fullLabel}:</strong>{' '}
            Elective {activePoint.totalElective} ราย · Pre-op{' '}
            <span className="text-pblue-800 font-semibold">
              {activePoint.preOpVisited}/{activePoint.totalElective} ({activePoint.preOpPct.toFixed(1)}%)
            </span>{' '}
            · Post-op{' '}
            <span className="text-pgreen-800 font-semibold">
              {activePoint.postOpVisited}/{activePoint.totalElective} ({activePoint.postOpPct.toFixed(1)}%)
            </span>
          </div>
        )}
      </div>

      {monthlyData.length === 0 ? (
        <div className="py-10 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50 space-y-1">
          <p className="text-xs font-medium text-slate-700">
            ยังไม่มีข้อมูลผู้ป่วย Elective Case ในช่วงที่เลือก
          </p>
          <p className="text-[11px] text-slate-500">
            บันทึกเคส Elective พร้อมวันที่ผ่าตัดหรือวันที่เยี่ยมเพื่อแสดงกราฟรายเดือน
          </p>
        </div>
      ) : (
        <>
          {/* Responsive SVG Grouped Column Chart */}
          <div className="overflow-x-auto pb-1">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="w-full h-auto min-w-[460px] max-h-[270px]"
              role="img"
              aria-label="กราฟสรุปอัตราการเยี่ยม Elective Case รายเดือน"
            >
              {/* Horizontal Gridlines & Y-Axis Labels */}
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

              {/* 100% Benchmark Dashed Line */}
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

              {/* Grouped Month Columns */}
              {monthlyData.map((point, idx) => {
                const slotStart =
                  padLeft +
                  (plotWidth - monthlyData.length * groupSlotWidth) / 2 +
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

                return (
                  <g
                    key={point.monthKey}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredMonth(point.monthKey)}
                    onMouseLeave={() => setHoveredMonth(null)}
                  >
                    {/* Hover Highlight Band */}
                    <rect
                      x={slotStart + 4}
                      y={padTop - 8}
                      width={groupSlotWidth - 8}
                      height={plotHeight + 12}
                      rx={8}
                      fill={isHovered ? '#f0f7fd' : 'transparent'}
                      stroke={isHovered ? '#c5e2f8' : 'transparent'}
                      strokeWidth={1}
                    />

                    {/* Pre-op Bar (Pastel Sky Blue) */}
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

                    {/* Post-op Bar (Pastel Mint Green) */}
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

                    {/* X-Axis Month Label & Case Denominator */}
                    <text
                      x={slotCenter}
                      y={baseY + 18}
                      textAnchor="middle"
                      fontSize={11.5}
                      fontWeight={600}
                      fill="#1e293b"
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
                      ({point.totalElective} ราย)
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Compact Monthly Breakdown Table */}
          <div className="overflow-x-auto border-t border-slate-100 pt-3">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="text-slate-500 border-b border-pborder">
                  <th className="py-1.5 pr-3 font-semibold">เดือน</th>
                  <th className="py-1.5 px-3 font-semibold text-right whitespace-nowrap">
                    Elective ทั้งหมด
                  </th>
                  <th className="py-1.5 px-3 font-semibold text-right whitespace-nowrap text-pblue-800">
                    เยี่ยม Pre-op (ราย / %)
                  </th>
                  <th className="py-1.5 pl-3 font-semibold text-right whitespace-nowrap text-pgreen-800">
                    เยี่ยม Post-op (ราย / %)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
                {monthlyData.map((m) => (
                  <tr
                    key={m.monthKey}
                    onMouseEnter={() => setHoveredMonth(m.monthKey)}
                    onMouseLeave={() => setHoveredMonth(null)}
                    className={`transition-colors ${
                      hoveredMonth === m.monthKey ? 'bg-pblue-50/60' : ''
                    }`}
                  >
                    <td className="py-1.5 pr-3 font-sans font-medium text-[#243040] whitespace-nowrap">
                      {m.fullLabel}
                    </td>
                    <td className="py-1.5 px-3 text-right text-[#243040] font-semibold">
                      {m.totalElective} ราย
                    </td>
                    <td className="py-1.5 px-3 text-right whitespace-nowrap">
                      <span className="text-slate-600">
                        {m.preOpVisited}/{m.totalElective}
                      </span>{' '}
                      <strong className="text-pblue-800">({m.preOpPct.toFixed(1)}%)</strong>
                    </td>
                    <td className="py-1.5 pl-3 text-right whitespace-nowrap">
                      <span className="text-slate-600">
                        {m.postOpVisited}/{m.totalElective}
                      </span>{' '}
                      <strong className="text-pgreen-800">({m.postOpPct.toFixed(1)}%)</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export interface AsaSplitRow {
  cls: 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'Unspecified';
  label: string;
  shortLabel: string;
  elective: number;
  emergency: number;
  total: number;
}

interface AsaElectiveEmergencyChartProps {
  rows: AsaSplitRow[];
  totalCases: number;
  totalElective: number;
  totalEmergency: number;
  activeAsaFilter: string;
  onSelectAsa: (cls: string) => void;
  headerAction?: React.ReactNode;
  footerSlot?: React.ReactNode;
}

export function AsaElectiveEmergencyChart({
  rows,
  totalCases,
  totalElective,
  totalEmergency,
  activeAsaFilter,
  onSelectAsa,
  headerAction,
  footerSlot,
}: AsaElectiveEmergencyChartProps) {
  const [hoveredCls, setHoveredCls] = useState<string | null>(null);

  const classRows = rows.filter((r) => r.cls !== 'Unspecified');
  const unspecifiedRow = rows.find((r) => r.cls === 'Unspecified');
  const maxBarValue = Math.max(
    1,
    ...classRows.map((r) => Math.max(r.elective, r.emergency)),
  );

  // SVG grouped column chart dimensions for ASA I-VI
  const chartWidth = 460;
  const chartHeight = 196;
  const padTop = 24;
  const padRight = 14;
  const padBottom = 36;
  const padLeft = 32;
  const plotW = chartWidth - padLeft - padRight;
  const plotH = chartHeight - padTop - padBottom;
  const slotW = plotW / classRows.length;
  const barW = 18;
  const barGap = 4;

  const yVal = (val: number) => padTop + plotH * (1 - val / maxBarValue);
  const baseY = padTop + plotH;
  const midTick = Math.ceil(maxBarValue / 2);
  const yTicks = Array.from(new Set([0, midTick, maxBarValue]));

  return (
    <div className="bg-white border border-pborder rounded-xl p-5 flex flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#243040]">
            ASA Class I–VI แยก Elective กับ Emergency
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            คลิกที่ ASA Class เพื่อกรองเคส · Elective {totalElective} ราย · Emergency {totalEmergency} ราย
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-pblue-400 inline-block" />
            <span>Elective</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-prose-400 inline-block" />
            <span>Emergency (E)</span>
          </span>
          {headerAction}
        </div>
      </div>

      {/* Grouped Bar SVG */}
      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="w-full h-auto min-w-[320px] max-h-[210px]"
          role="img"
          aria-label="กราฟ ASA Class I ถึง VI แยก Elective และ Emergency"
        >
          {yTicks.map((tick) => {
            const y = yVal(tick);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={padLeft + plotW}
                  y2={y}
                  stroke={tick === 0 ? '#cbd5e1' : '#e2e8f0'}
                  strokeWidth={tick === 0 ? 1.2 : 1}
                  strokeDasharray={tick === 0 ? undefined : '3 3'}
                />
                <text
                  x={padLeft - 6}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize={10}
                  fill="#64748b"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {classRows.map((row, idx) => {
            const slotLeft = padLeft + idx * slotW;
            const cx = slotLeft + slotW / 2;
            const eX = cx - barGap / 2 - barW;
            const emX = cx + barGap / 2;
            const eTop = yVal(row.elective);
            const emTop = yVal(row.emergency);
            const eH = Math.max(0, baseY - eTop);
            const emH = Math.max(0, baseY - emTop);
            const isSelected = activeAsaFilter === row.cls;
            const isHovered = hoveredCls === row.cls;

            return (
              <g
                key={row.cls}
                className="cursor-pointer"
                onClick={() => onSelectAsa(isSelected ? 'ALL' : row.cls)}
                onMouseEnter={() => setHoveredCls(row.cls)}
                onMouseLeave={() => setHoveredCls(null)}
              >
                <rect
                  x={slotLeft + 4}
                  y={padTop - 8}
                  width={slotW - 8}
                  height={plotH + 38}
                  rx={8}
                  fill={isSelected ? '#f0f7fd' : isHovered ? '#faf5f7' : 'transparent'}
                  stroke={isSelected ? '#9bcbf0' : 'transparent'}
                  strokeWidth={1}
                />

                {/* Elective bar (Pastel Sky Blue) */}
                <rect
                  x={eX}
                  y={eH > 0 ? eTop : baseY - 2}
                  width={barW}
                  height={eH > 0 ? eH : 2}
                  rx={3.5}
                  fill={eH > 0 ? '#72b1e4' : '#e2e8f0'}
                />
                {row.elective > 0 && (
                  <text
                    x={eX + barW / 2}
                    y={Math.max(12, eTop - 5)}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={700}
                    fill="#255b87"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {row.elective}
                  </text>
                )}

                {/* Emergency bar (Pastel Old Rose) */}
                <rect
                  x={emX}
                  y={emH > 0 ? emTop : baseY - 2}
                  width={barW}
                  height={emH > 0 ? emH : 2}
                  rx={3.5}
                  fill={emH > 0 ? '#c98392' : '#e2e8f0'}
                />
                {row.emergency > 0 && (
                  <text
                    x={emX + barW / 2}
                    y={Math.max(12, emTop - 5)}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={700}
                    fill="#7f3849"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {row.emergency}
                  </text>
                )}

                {/* X-axis label */}
                <text
                  x={cx}
                  y={baseY + 17}
                  textAnchor="middle"
                  fontSize={11.5}
                  fontWeight={isSelected ? 700 : 600}
                  fill={isSelected ? '#255b87' : '#243040'}
                >
                  {row.shortLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Exact Breakdown Table */}
      <div className="overflow-x-auto border-t border-pborder/60 pt-2">
        <table className="w-full text-xs text-left">
          <thead>
            <tr className="text-slate-500 border-b border-pborder">
              <th className="py-1.5 pr-2 font-semibold">ASA Class</th>
              <th className="py-1.5 px-2 font-semibold text-right text-pblue-800">Elective</th>
              <th className="py-1.5 px-2 font-semibold text-right text-prose-800">Emergency</th>
              <th className="py-1.5 pl-2 font-semibold text-right">รวม (%)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
            {classRows.map((row) => {
              const pct = totalCases > 0 ? (row.total / totalCases) * 100 : 0;
              const isSelected = activeAsaFilter === row.cls;
              return (
                <tr
                  key={row.cls}
                  onClick={() => onSelectAsa(isSelected ? 'ALL' : row.cls)}
                  className={`cursor-pointer transition-colors ${
                    isSelected ? 'bg-pblue-50 text-pblue-800' : 'hover:bg-pblue-50/40'
                  }`}
                >
                  <td className="py-1.5 pr-2 font-sans font-medium text-[#243040]">
                    {row.label}
                  </td>
                  <td className="py-1.5 px-2 text-right font-semibold text-pblue-800">
                    {row.elective}
                  </td>
                  <td className="py-1.5 px-2 text-right font-semibold text-prose-800">
                    {row.emergency}
                  </td>
                  <td className="py-1.5 pl-2 text-right font-semibold text-[#243040]">
                    {row.total}{' '}
                    <span className="font-normal text-slate-500">({pct.toFixed(1)}%)</span>
                  </td>
                </tr>
              );
            })}
            {unspecifiedRow && unspecifiedRow.total > 0 && (
              <tr className="text-slate-500">
                <td className="py-1.5 pr-2 font-sans">ยังไม่ระบุ ASA</td>
                <td className="py-1.5 px-2 text-right">{unspecifiedRow.elective}</td>
                <td className="py-1.5 px-2 text-right">{unspecifiedRow.emergency}</td>
                <td className="py-1.5 pl-2 text-right">
                  {unspecifiedRow.total} (
                  {totalCases > 0 ? ((unspecifiedRow.total / totalCases) * 100).toFixed(1) : '0.0'}%)
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {footerSlot}
    </div>
  );
}

export interface AgeBracketItem {
  key: string;
  label: string;
  subtitle: string;
  count: number;
  color: string;
}

interface AgeBracketChartProps {
  brackets: AgeBracketItem[];
  unspecifiedCount: number;
  total: number;
}

export function AgeBracketChart({
  brackets,
  unspecifiedCount,
  total,
}: AgeBracketChartProps) {
  const [chartMode, setChartMode] = useState<'bar' | 'donut'>('bar');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const chartItems = useMemo(() => {
    const list = brackets.map((b) => ({
      ...b,
      shortSub: b.subtitle.split('/')[0].trim(),
    }));
    if (unspecifiedCount > 0) {
      list.push({
        key: 'unspecified',
        label: 'ไม่ระบุ',
        subtitle: 'ไม่ระบุอายุ',
        shortSub: 'ไม่ระบุอายุ',
        count: unspecifiedCount,
        color: '#cbd5e1',
      });
    }
    return list;
  }, [brackets, unspecifiedCount]);

  const donutSegments: DonutSegment[] = useMemo(
    () =>
      chartItems.map((item) => ({
        key: item.key,
        label: item.label,
        subtext: item.shortSub !== item.label ? item.shortSub : undefined,
        value: item.count,
        color: item.color,
      })),
    [chartItems],
  );

  const rawMax = Math.max(1, ...chartItems.map((item) => item.count));
  const { max: yMax, ticks: yTicks } = getIntegerChartAxis(rawMax);

  const svgW = 460;
  const svgH = 216;
  const padLeft = 36;
  const padRight = 14;
  const padTop = 34;
  const padBottom = 46;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;
  const baseY = padTop + plotH;
  const slotW = plotW / Math.max(1, chartItems.length);
  const barW = Math.min(44, Math.max(26, Math.floor(slotW * 0.48)));

  const yForVal = (v: number) => padTop + plotH * (1 - v / yMax);

  const activeItem = hoveredKey
    ? chartItems.find((item) => item.key === hoveredKey) ?? null
    : null;

  return (
    <div className="space-y-3">
      {/* Mode switch & hover readout */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] text-slate-500 min-w-0 truncate">
          {activeItem ? (
            <span className="font-mono tabular-nums text-slate-700">
              <strong className="font-sans text-slate-900">{activeItem.label}</strong> (
              {activeItem.subtitle}):{' '}
              <strong className="text-slate-900">{activeItem.count} ราย</strong> (
              {total > 0 ? ((activeItem.count / total) * 100).toFixed(1) : '0.0'}%)
            </span>
          ) : (
            <span>วางเมาส์บนกราฟเพื่อดูสัดส่วนรายกลุ่มอายุ</span>
          )}
        </div>

        <div className="no-print inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setChartMode('bar')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              chartMode === 'bar'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            กราฟแท่ง
          </button>
          <button
            type="button"
            onClick={() => setChartMode('donut')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              chartMode === 'donut'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            โดนัทสัดส่วน
          </button>
        </div>
      </div>

      {chartMode === 'donut' ? (
        <DonutChart
          segments={donutSegments}
          total={total}
          centerLabel="ผู้ป่วยทั้งหมด"
        />
      ) : (
        <div className="space-y-2.5">
          {/* 100% Stacked Proportion Bar */}
          {total > 0 && (
            <div
              className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex gap-0.5"
              aria-label="แถบสัดส่วนร้อยละแยกตามกลุ่มอายุ"
            >
              {chartItems
                .filter((item) => item.count > 0)
                .map((item) => {
                  const pct = (item.count / total) * 100;
                  const isHovered = hoveredKey === item.key;
                  const isDimmed = hoveredKey !== null && !isHovered;
                  return (
                    <div
                      key={`prop-${item.key}`}
                      title={`${item.label} (${item.subtitle}): ${item.count} ราย (${pct.toFixed(1)}%)`}
                      onMouseEnter={() => setHoveredKey(item.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      className="h-full transition-opacity duration-150 cursor-pointer first:rounded-l-full last:rounded-r-full"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: item.color,
                        opacity: isDimmed ? 0.4 : 1,
                      }}
                    />
                  );
                })}
            </div>
          )}

          {/* SVG Vertical Column Chart */}
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-auto min-w-[320px] max-h-[225px] select-none"
              role="img"
              aria-label="กราฟสัดส่วนผู้ป่วยแยกตามกลุ่มอายุ"
            >
              {yTicks.map((tick, idx) => {
                const y = yForVal(tick);
                const isZero = idx === 0;
                return (
                  <g key={`age-y-${tick}`}>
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
                      fontSize={10}
                      fill="#64748b"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {chartItems.map((item, idx) => {
                const slotLeft = padLeft + idx * slotW;
                const cx = slotLeft + slotW / 2;
                const barX = cx - barW / 2;
                const barTop = yForVal(item.count);
                const barH = item.count > 0 ? Math.max(4, baseY - barTop) : 0;
                const sharePct = total > 0 ? (item.count / total) * 100 : 0;
                const isHovered = hoveredKey === item.key;
                const isDimmed = hoveredKey !== null && !isHovered;

                return (
                  <g
                    key={`age-col-${item.key}`}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredKey(item.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                  >
                    <title>{`${item.label} (${item.subtitle}): ${item.count} ราย (${sharePct.toFixed(1)}%)`}</title>

                    {/* Hover highlight slot */}
                    <rect
                      x={slotLeft + 4}
                      y={padTop - 22}
                      width={slotW - 8}
                      height={plotH + 62}
                      rx={8}
                      fill={isHovered ? '#f8fafc' : 'transparent'}
                    />

                    {/* Bar */}
                    <rect
                      x={barX}
                      y={barH > 0 ? baseY - barH : baseY - 2}
                      width={barW}
                      height={barH > 0 ? barH : 2}
                      rx={5}
                      fill={barH > 0 ? item.color : '#e2e8f0'}
                      opacity={isDimmed ? 0.42 : 1}
                    />

                    {/* Count + % directly above bar */}
                    <text
                      x={cx}
                      y={Math.max(12, (barH > 0 ? baseY - barH : baseY) - 16)}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={700}
                      fill={item.count > 0 ? '#1e293b' : '#94a3b8'}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      opacity={isDimmed ? 0.55 : 1}
                    >
                      {item.count}
                    </text>
                    <text
                      x={cx}
                      y={Math.max(23, (barH > 0 ? baseY - barH : baseY) - 4)}
                      textAnchor="middle"
                      fontSize={9.5}
                      fill="#64748b"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      opacity={isDimmed ? 0.5 : 1}
                    >
                      {sharePct.toFixed(1)}%
                    </text>

                    {/* X-axis Age Bracket & Subtitle */}
                    <text
                      x={cx}
                      y={baseY + 17}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={600}
                      fill="#1e293b"
                    >
                      {item.label}
                    </text>
                    <text
                      x={cx}
                      y={baseY + 32}
                      textAnchor="middle"
                      fontSize={9.5}
                      fill="#64748b"
                    >
                      {item.shortSub}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}
    </div>
  );
}

interface OrganSystemChartProps {
  buckets: OrganSystemBucket[];
  totalPatients: number;
  selectedSystem: OrganSystemKey | null;
  onSelectSystem: (key: OrganSystemKey | null) => void;
}

function getNiceChartMax(rawMax: number): number {
  if (rawMax <= 4) return 4;
  if (rawMax <= 8) return 8;
  if (rawMax <= 10) return 10;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const normalized = rawMax / magnitude;
  let niceNormalized = 10;
  if (normalized <= 1.2) niceNormalized = 1.2;
  else if (normalized <= 1.5) niceNormalized = 1.5;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 2.5) niceNormalized = 2.5;
  else if (normalized <= 3) niceNormalized = 3;
  else if (normalized <= 4) niceNormalized = 4;
  else if (normalized <= 5) niceNormalized = 5;
  else if (normalized <= 6) niceNormalized = 6;
  else if (normalized <= 8) niceNormalized = 8;
  return Math.ceil(niceNormalized * magnitude);
}

export function OrganSystemChart({
  buckets,
  totalPatients,
  selectedSystem,
  onSelectSystem,
}: OrganSystemChartProps) {
  const [sortMode, setSortMode] = useState<'count' | 'standard'>('count');
  const [hoveredKey, setHoveredKey] = useState<OrganSystemKey | null>(null);

  const displayBuckets = useMemo(() => {
    if (sortMode === 'standard') return buckets;
    return [...buckets].sort((a, b) => {
      if (b.patientCount !== a.patientCount) return b.patientCount - a.patientCount;
      return buckets.indexOf(a) - buckets.indexOf(b);
    });
  }, [buckets, sortMode]);

  const topBucket = useMemo(() => {
    const sorted = [...buckets].sort((a, b) => b.patientCount - a.patientCount);
    return sorted[0] ?? buckets[0] ?? null;
  }, [buckets]);

  const activeBucket = useMemo(() => {
    if (hoveredKey) {
      return buckets.find((b) => b.meta.key === hoveredKey) ?? topBucket;
    }
    if (selectedSystem) {
      return buckets.find((b) => b.meta.key === selectedSystem) ?? topBucket;
    }
    return topBucket;
  }, [buckets, hoveredKey, selectedSystem, topBucket]);

  const rawMax = Math.max(1, ...displayBuckets.map((b) => b.patientCount));
  const yMax = getNiceChartMax(rawMax);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => Math.round(yMax * ratio));

  // SVG layout dimensions
  const svgW = 700;
  const svgH = 315;
  const padLeft = 40;
  const padRight = 14;
  const padTop = 34;
  const padBottom = 64;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;
  const colCount = Math.max(1, displayBuckets.length);
  const slotW = plotW / colCount;
  const barW = Math.min(44, Math.max(22, slotW * 0.58));

  const activePct =
    activeBucket && totalPatients > 0
      ? ((activeBucket.patientCount / totalPatients) * 100).toFixed(1)
      : '0.0';
  const activeMaxCondition = Math.max(
    1,
    ...(activeBucket?.conditions.map((c) => c.count) ?? [1]),
  );
  const isShowingSelected =
    activeBucket != null && selectedSystem === activeBucket.meta.key;
  const isHoverPreview =
    hoveredKey != null && hoveredKey !== selectedSystem;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
      {/* Left: 9-System Vertical Column Chart */}
      <div className="lg:col-span-7 flex flex-col justify-between bg-slate-50/60 border border-slate-200/80 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <div className="text-xs font-semibold text-slate-800">
              กราฟเปรียบเทียบจำนวนผู้ป่วยทั้ง 9 ระบบอวัยวะ
            </div>
            <div className="text-[11px] text-slate-500">
              วางเมาส์เพื่อดูรายละเอียดโรคย่อยด้านขวา · คลิกแท่งกราฟเพื่อกรองรายชื่อผู้ป่วย
            </div>
          </div>

          <div className="no-print inline-flex items-center rounded-lg bg-white border border-slate-200 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setSortMode('count')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                sortMode === 'count'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              เรียงมาก → น้อย
            </button>
            <button
              type="button"
              onClick={() => setSortMode('standard')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                sortMode === 'standard'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              มาตรฐาน 1–9
            </button>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full min-w-[540px] h-auto select-none"
            role="img"
            aria-label="กราฟจำนวนผู้ป่วยแยกตาม 9 ระบบอวัยวะมาตรฐานวิสัญญี"
          >
            {/* Horizontal gridlines & Y-axis labels */}
            {yTicks.map((tickVal, idx) => {
              const y = padTop + plotH - (tickVal / yMax) * plotH;
              const isZero = idx === 0;
              return (
                <g key={`ytick-${idx}-${tickVal}`}>
                  <line
                    x1={padLeft}
                    x2={svgW - padRight}
                    y1={y}
                    y2={y}
                    stroke={isZero ? '#cbd5e1' : '#e2e8f0'}
                    strokeWidth={isZero ? 1.2 : 1}
                    strokeDasharray={isZero ? undefined : '3 3'}
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    {tickVal}
                  </text>
                </g>
              );
            })}

            {/* Bars */}
            {displayBuckets.map((bucket, idx) => {
              const { meta, patientCount } = bucket;
              const centerX = padLeft + slotW * idx + slotW / 2;
              const barX = centerX - barW / 2;
              const rawBarH = yMax > 0 ? (patientCount / yMax) * plotH : 0;
              const barH = patientCount > 0 ? Math.max(4, rawBarH) : 0;
              const barY = padTop + plotH - barH;
              const pct =
                totalPatients > 0 ? Math.round((patientCount / totalPatients) * 100) : 0;

              const isSelected = selectedSystem === meta.key;
              const isHovered = hoveredKey === meta.key;
              const isDimmed =
                (selectedSystem != null && !isSelected && !isHovered) ||
                (hoveredKey != null && !isHovered && !isSelected);

              return (
                <g
                  key={meta.key}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredKey(meta.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  onClick={() => onSelectSystem(isSelected ? null : meta.key)}
                >
                  {/* Full-column interactive hit target & hover/selection highlight */}
                  <rect
                    x={padLeft + slotW * idx + 3}
                    y={padTop - 22}
                    width={slotW - 6}
                    height={plotH + 78}
                    rx={8}
                    fill={
                      isSelected
                        ? `${meta.hexColor}14`
                        : isHovered
                        ? '#e2e8f080'
                        : 'transparent'
                    }
                    stroke={isSelected ? meta.hexColor : 'transparent'}
                    strokeWidth={isSelected ? 1.5 : 0}
                  />

                  {/* Zero baseline subtle dot when count is 0 */}
                  {patientCount === 0 ? (
                    <rect
                      x={barX}
                      y={padTop + plotH - 2}
                      width={barW}
                      height={2}
                      rx={1}
                      fill="#cbd5e1"
                    />
                  ) : (
                    <rect
                      x={barX}
                      y={barY}
                      width={barW}
                      height={barH}
                      rx={6}
                      fill={meta.hexColor}
                      opacity={isDimmed ? 0.38 : 1}
                      style={{ transition: 'opacity 150ms ease, y 200ms ease, height 200ms ease' }}
                    />
                  )}

                  {/* Direct count + percentage labels above bar */}
                  <text
                    x={centerX}
                    y={Math.max(14, barY - 14)}
                    textAnchor="middle"
                    className={`text-[11px] font-mono font-bold ${
                      patientCount > 0 ? 'fill-slate-900' : 'fill-slate-400'
                    }`}
                    opacity={isDimmed ? 0.5 : 1}
                  >
                    {patientCount}
                  </text>
                  <text
                    x={centerX}
                    y={Math.max(25, barY - 3)}
                    textAnchor="middle"
                    className="fill-slate-500 text-[9.5px] font-mono"
                    opacity={isDimmed ? 0.45 : 1}
                  >
                    {pct}%
                  </text>

                  {/* X-axis system code */}
                  <text
                    x={centerX}
                    y={padTop + plotH + 18}
                    textAnchor="middle"
                    fill={isSelected || isHovered ? meta.hexColor : '#0f172a'}
                    className="text-[10.5px] font-mono font-bold"
                  >
                    {meta.code}
                  </text>

                  {/* X-axis concise Thai label */}
                  <text
                    x={centerX}
                    y={padTop + plotH + 33}
                    textAnchor="middle"
                    className="fill-slate-500 text-[9.5px]"
                  >
                    {meta.shortThai}
                  </text>

                  {/* Selected indicator dot */}
                  {isSelected && (
                    <circle
                      cx={centerX}
                      cy={padTop + plotH + 45}
                      r={3}
                      fill={meta.hexColor}
                    />
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        <div className="mt-2 pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            * ผู้ป่วย 1 รายอาจมีภาวะมากกว่า 1 ระบบ (นับจำนวนผู้ป่วยไม่ซ้ำรายภายในแต่ละระบบ)
          </span>
          <span className="font-mono tabular-nums text-slate-600">
            ฐานข้อมูล {totalPatients} ราย
          </span>
        </div>
      </div>

      {/* Right: Synchronized Condition Breakdown Horizontal Bar Chart */}
      {activeBucket && (
        <div
          className={`lg:col-span-5 flex flex-col justify-between rounded-xl border bg-white overflow-hidden transition-colors ${
            isShowingSelected
              ? activeBucket.meta.accentSelectedRing
              : activeBucket.meta.accentBorder
          }`}
        >
          <div>
            {/* Active System Header */}
            <div
              className={`px-4 py-3 border-b ${activeBucket.meta.accentBorder} ${activeBucket.meta.accentBg}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-bold text-white shrink-0"
                      style={{ backgroundColor: activeBucket.meta.hexColor }}
                    >
                      {activeBucket.meta.code}
                    </span>
                    <span
                      className={`text-sm font-bold truncate ${activeBucket.meta.accentHeaderText}`}
                    >
                      {activeBucket.meta.title}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {activeBucket.meta.thaiSubtitle}
                  </div>
                </div>
                <div className="text-right shrink-0 font-mono tabular-nums">
                  <div
                    className="text-xl font-bold leading-none"
                    style={{ color: activeBucket.meta.hexColor }}
                  >
                    {activeBucket.patientCount}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    ราย ({activePct}%)
                  </div>
                </div>
              </div>

              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  {isHoverPreview
                    ? 'กำลังดูรายละเอียดจากแท่งกราฟที่ชี้'
                    : isShowingSelected
                    ? 'กำลังกรองผู้ป่วยเฉพาะระบบนี้'
                    : 'เจาะลึกรายการโรค / Problem ที่พบมากที่สุด'}
                </span>
                <span className="font-mono tabular-nums">
                  {activeBucket.conditions.length} รายการย่อย
                </span>
              </div>
            </div>

            {/* Horizontal Bar List of Top Conditions */}
            <div className="p-4 space-y-2.5">
              {activeBucket.conditions.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  ยังไม่พบโรคประจำตัวหรือ Problem List ในระบบนี้
                </div>
              ) : (
                <>
                  {activeBucket.conditions.slice(0, 8).map((cond) => {
                    const barPct = Math.round((cond.count / activeMaxCondition) * 100);
                    const systemSharePct =
                      activeBucket.patientCount > 0
                        ? Math.round((cond.count / activeBucket.patientCount) * 100)
                        : 0;
                    return (
                      <div key={cond.label} className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span
                            className="font-medium text-slate-800 truncate"
                            title={cond.label}
                          >
                            {cond.label}
                          </span>
                          <span className="font-mono tabular-nums text-slate-900 font-semibold whitespace-nowrap shrink-0">
                            {cond.count} ราย{' '}
                            <span className="text-[11px] font-normal text-slate-400">
                              ({systemSharePct}%)
                            </span>
                          </span>
                        </div>
                        <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${Math.max(4, barPct)}%`,
                              backgroundColor: activeBucket.meta.hexColor,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}

                  {activeBucket.conditions.length > 8 && (
                    <div className="pt-1 text-[11px] text-slate-500 text-right">
                      และอีก {activeBucket.conditions.length - 8} รายการย่อย
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Filter Action Footer */}
          <div className="no-print px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              {isShowingSelected
                ? 'ตารางผู้ป่วยด้านล่างกำลังแสดงเฉพาะระบบนี้'
                : 'คลิกเพื่อดูรายชื่อผู้ป่วยในระบบนี้'}
            </span>
            <button
              type="button"
              onClick={() =>
                onSelectSystem(isShowingSelected ? null : activeBucket.meta.key)
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                isShowingSelected
                  ? 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                  : 'text-white hover:opacity-90'
              }`}
              style={
                isShowingSelected
                  ? undefined
                  : { backgroundColor: activeBucket.meta.hexColor }
              }
            >
              {isShowingSelected
                ? 'ล้างตัวกรองระบบนี้'
                : `กรองระบบ ${activeBucket.meta.code}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export interface ComplicationBarItem {
  key: string;
  label: string;
  fullLabel: string;
  count: number;
  sampleDetails: string[];
}

export interface ComplicationCombinedItem {
  key: string;
  label: string;
  fullLabel: string;
  periCount: number;
  postCount: number;
  totalCases: number;
  totalEvents: number;
}

export function getIntegerChartAxis(rawMax: number): { max: number; ticks: number[] } {
  const safeMax = Math.max(1, rawMax);
  const max = getNiceChartMax(safeMax);
  const rawTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(max * r));
  const ticks = Array.from(new Set(rawTicks)).sort((a, b) => a - b);
  return { max, ticks };
}

function truncateChartLabel(text: string, maxChars = 24): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

function splitLabelTwoLines(text: string, maxPerLine = 13): [string, string | null] {
  const clean = text.trim();
  if (clean.length <= maxPerLine) return [clean, null];
  const spaceIdx = clean.lastIndexOf(' ', maxPerLine);
  if (spaceIdx >= 3) {
    const first = clean.slice(0, spaceIdx).trim();
    const rest = clean.slice(spaceIdx + 1).trim();
    return [first, truncateChartLabel(rest, maxPerLine)];
  }
  const slashIdx = clean.lastIndexOf('/', maxPerLine);
  if (slashIdx >= 3) {
    const first = clean.slice(0, slashIdx + 1).trim();
    const rest = clean.slice(slashIdx + 1).trim();
    return [first, truncateChartLabel(rest, maxPerLine)];
  }
  return [
    clean.slice(0, maxPerLine).trim(),
    truncateChartLabel(clean.slice(maxPerLine).trim(), maxPerLine),
  ];
}

interface ComplicationPhaseComparisonChartProps {
  items: ComplicationCombinedItem[];
  totalEvaluated: number;
  activeFilter: { phase: 'peri' | 'post'; key: string } | null;
  onSelectBar: (phase: 'peri' | 'post', key: string) => void;
}

export function ComplicationPhaseComparisonChart({
  items,
  totalEvaluated,
  activeFilter,
  onSelectBar,
}: ComplicationPhaseComparisonChartProps) {
  const [hoveredItem, setHoveredItem] = useState<{
    key: string;
    phase?: 'peri' | 'post';
  } | null>(null);

  const topItems = items.slice(0, 6);
  const rawMax = Math.max(
    1,
    ...topItems.map((it) => Math.max(it.periCount, it.postCount)),
  );
  const { max: yMax, ticks: yTicks } = getIntegerChartAxis(rawMax);

  const svgW = 580;
  const svgH = 228;
  const padLeft = 36;
  const padRight = 14;
  const padTop = 26;
  const padBottom = 50;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;
  const baseY = padTop + plotH;
  const slotW = plotW / Math.max(1, topItems.length);
  const barW = Math.min(24, Math.max(14, Math.floor((slotW - 22) / 2)));
  const barGap = 5;

  const yForVal = (v: number) => padTop + plotH * (1 - v / yMax);

  const activeHoverData = hoveredItem
    ? topItems.find((it) => it.key === hoveredItem.key) ?? null
    : null;

  return (
    <div className="bg-slate-50/50 border border-slate-200/80 rounded-xl p-4 flex flex-col justify-between gap-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-900">
            กราฟเปรียบเทียบภาวะแทรกซ้อนที่พบบ่อย (Peri-op vs Post-op)
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {activeHoverData ? (
              <span className="font-mono tabular-nums text-slate-700">
                <strong className="font-sans">{activeHoverData.fullLabel}:</strong> Peri-op{' '}
                {activeHoverData.periCount} · Post-op {activeHoverData.postCount} ราย
              </span>
            ) : (
              'แสดงสูงสุด 6 อันดับแรก · คลิกแท่งกราฟเพื่อกรองรายชื่อผู้ป่วย'
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-600 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#e4be5b] inline-block" />
            <span>Peri-op</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#c98392] inline-block" />
            <span>Post-op</span>
          </span>
        </div>
      </div>

      {topItems.length === 0 ? (
        <div className="py-10 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-white/70 space-y-1">
          <p className="text-xs font-medium text-slate-700">
            ยังไม่มีข้อมูล Complication สำหรับแสดงกราฟเปรียบเทียบ
          </p>
          <p className="text-[11px] text-slate-500">
            เมื่อบันทึกรายการในแบบฟอร์ม Post-op Evaluation ระบบจะสร้างกราฟให้อัตโนมัติ
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-auto min-w-[400px] max-h-[235px] select-none"
            role="img"
            aria-label="กราฟเปรียบเทียบภาวะแทรกซ้อนช่วง Peri-op และ Post-op"
          >
            {yTicks.map((tick) => {
              const y = yForVal(tick);
              return (
                <g key={`cmp-y-${tick}`}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={padLeft + plotW}
                    y2={y}
                    stroke={tick === 0 ? '#cbd5e1' : '#e2e8f0'}
                    strokeWidth={tick === 0 ? 1.2 : 1}
                    strokeDasharray={tick === 0 ? undefined : '3 3'}
                  />
                  <text
                    x={padLeft - 7}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize={10}
                    fill="#64748b"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {topItems.map((item, idx) => {
              const slotLeft = padLeft + idx * slotW;
              const cx = slotLeft + slotW / 2;
              const periX = cx - barGap / 2 - barW;
              const postX = cx + barGap / 2;
              const periTop = yForVal(item.periCount);
              const postTop = yForVal(item.postCount);
              const periH = item.periCount > 0 ? Math.max(4, baseY - periTop) : 0;
              const postH = item.postCount > 0 ? Math.max(4, baseY - postTop) : 0;

              const isPeriSelected =
                activeFilter?.phase === 'peri' && activeFilter.key === item.key;
              const isPostSelected =
                activeFilter?.phase === 'post' && activeFilter.key === item.key;
              const [line1, line2] = splitLabelTwoLines(item.label, 14);
              const denom = Math.max(1, totalEvaluated);

              return (
                <g key={`cmp-slot-${item.key}`}>
                  {/* Peri-op Bar */}
                  <g
                    className={item.periCount > 0 ? 'cursor-pointer' : ''}
                    onMouseEnter={() => setHoveredItem({ key: item.key, phase: 'peri' })}
                    onMouseLeave={() => setHoveredItem(null)}
                    onClick={() => {
                      if (item.periCount > 0) onSelectBar('peri', item.key);
                    }}
                  >
                    <title>
                      {`${item.fullLabel} — Peri-op: ${item.periCount} ราย (${((item.periCount / denom) * 100).toFixed(1)}%)`}
                    </title>
                    <rect
                      x={periX}
                      y={periH > 0 ? baseY - periH : baseY - 2}
                      width={barW}
                      height={periH > 0 ? periH : 2}
                      rx={3.5}
                      fill={
                        isPeriSelected
                          ? '#4a89b8'
                          : periH > 0
                          ? '#e4be5b'
                          : '#e2e8f0'
                      }
                      stroke={isPeriSelected ? '#255b87' : 'none'}
                      strokeWidth={isPeriSelected ? 1.5 : 0}
                    />
                    {item.periCount > 0 && (
                      <text
                        x={periX + barW / 2}
                        y={Math.max(12, baseY - periH - 5)}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight={700}
                        fill={isPeriSelected ? '#255b87' : '#855e14'}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {item.periCount}
                      </text>
                    )}
                  </g>

                  {/* Post-op Bar */}
                  <g
                    className={item.postCount > 0 ? 'cursor-pointer' : ''}
                    onMouseEnter={() => setHoveredItem({ key: item.key, phase: 'post' })}
                    onMouseLeave={() => setHoveredItem(null)}
                    onClick={() => {
                      if (item.postCount > 0) onSelectBar('post', item.key);
                    }}
                  >
                    <title>
                      {`${item.fullLabel} — Post-op: ${item.postCount} ราย (${((item.postCount / denom) * 100).toFixed(1)}%)`}
                    </title>
                    <rect
                      x={postX}
                      y={postH > 0 ? baseY - postH : baseY - 2}
                      width={barW}
                      height={postH > 0 ? postH : 2}
                      rx={3.5}
                      fill={
                        isPostSelected
                          ? '#4a89b8'
                          : postH > 0
                          ? '#c98392'
                          : '#e2e8f0'
                      }
                      stroke={isPostSelected ? '#255b87' : 'none'}
                      strokeWidth={isPostSelected ? 1.5 : 0}
                    />
                    {item.postCount > 0 && (
                      <text
                        x={postX + barW / 2}
                        y={Math.max(12, baseY - postH - 5)}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight={700}
                        fill={isPostSelected ? '#255b87' : '#7f3849'}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {item.postCount}
                      </text>
                    )}
                  </g>

                  {/* X-axis 1-2 line label */}
                  <text
                    x={cx}
                    y={baseY + 15}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={isPeriSelected || isPostSelected ? 700 : 500}
                    fill={isPeriSelected || isPostSelected ? '#255b87' : '#334155'}
                  >
                    {line1}
                  </text>
                  {line2 && (
                    <text
                      x={cx}
                      y={baseY + 28}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={isPeriSelected || isPostSelected ? 700 : 500}
                      fill={isPeriSelected || isPostSelected ? '#255b87' : '#475569'}
                    >
                      {line2}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}

interface ComplicationHorizontalBarChartProps {
  title: string;
  subtitle: string;
  caseCount: number;
  eventCount: number;
  totalEvaluated: number;
  items: ComplicationBarItem[];
  selectedKey: string | null;
  onSelectKey: (key: string | null) => void;
  accentColor: string;
  topColor: string;
  trackBgColor: string;
  hoverBgColor: string;
  headerTextColor: string;
  emptyTitle: string;
  emptySubtitle: string;
  showAll: boolean;
  onToggleShowAll: () => void;
}

export function ComplicationHorizontalBarChart({
  title,
  subtitle,
  caseCount,
  eventCount,
  totalEvaluated,
  items,
  selectedKey,
  onSelectKey,
  accentColor,
  topColor,
  trackBgColor,
  hoverBgColor,
  headerTextColor,
  emptyTitle,
  emptySubtitle,
  showAll,
  onToggleShowAll,
}: ComplicationHorizontalBarChartProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const visibleItems = showAll ? items : items.slice(0, 10);
  const rawMax = Math.max(1, ...visibleItems.map((it) => it.count));
  const { max: xMax, ticks: xTicks } = getIntegerChartAxis(rawMax);
  const denom = Math.max(1, totalEvaluated);

  const svgW = 540;
  const padLeft = 176;
  const padRight = 90;
  const padTop = 10;
  const padBottom = 26;
  const rowHeight = 31;
  const barHeight = 16;
  const plotW = svgW - padLeft - padRight;
  const plotH = Math.max(1, visibleItems.length) * rowHeight;
  const svgH = padTop + plotH + padBottom;
  const baseBottomY = padTop + plotH;

  const xForVal = (val: number) => padLeft + (val / xMax) * plotW;

  const detailItems = visibleItems.filter((it) => it.sampleDetails.length > 0);

  return (
    <div className="bg-slate-50/40 border border-slate-200/80 rounded-xl p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-slate-200/70">
        <div>
          <h4 className="text-xs font-bold" style={{ color: headerTextColor }}>
            {title}
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
          <strong style={{ color: headerTextColor }}>{caseCount}</strong> ราย · {eventCount} ครั้ง
        </span>
      </div>

      {visibleItems.length === 0 ? (
        <div className="py-9 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-white/70 space-y-1">
          <p className="text-xs font-medium text-slate-700">{emptyTitle}</p>
          <p className="text-[11px] text-slate-500">{emptySubtitle}</p>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-auto min-w-[400px] select-none"
              role="img"
              aria-label={title}
            >
              {/* Vertical gridlines & X-axis scale */}
              {xTicks.map((tick, idx) => {
                const x = xForVal(tick);
                const isZero = idx === 0;
                return (
                  <g key={`h-tick-${tick}`}>
                    <line
                      x1={x}
                      y1={padTop}
                      x2={x}
                      y2={baseBottomY}
                      stroke={isZero ? '#cbd5e1' : '#e2e8f0'}
                      strokeWidth={isZero ? 1.2 : 1}
                      strokeDasharray={isZero ? undefined : '3 3'}
                    />
                    <text
                      x={x}
                      y={baseBottomY + 16}
                      textAnchor="middle"
                      fontSize={10}
                      fill="#64748b"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {/* Horizontal Bars */}
              {visibleItems.map((item, idx) => {
                const rowY = padTop + idx * rowHeight;
                const barY = rowY + (rowHeight - barHeight) / 2;
                const barW = Math.max(4, (item.count / xMax) * plotW);
                const pct = ((item.count / denom) * 100).toFixed(1);
                const isSelected = selectedKey === item.key;
                const isHovered = hoveredKey === item.key;
                const isDimmed =
                  (selectedKey !== null && !isSelected && !isHovered) ||
                  (hoveredKey !== null && !isHovered && !isSelected);
                const barColor = isSelected ? '#4a89b8' : idx === 0 ? topColor : accentColor;

                return (
                  <g
                    key={item.key}
                    role="button"
                    tabIndex={0}
                    aria-label={`${item.fullLabel} ${item.count} ราย (${pct}%)`}
                    className="cursor-pointer focus:outline-none"
                    onMouseEnter={() => setHoveredKey(item.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => onSelectKey(isSelected ? null : item.key)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectKey(isSelected ? null : item.key);
                      }
                    }}
                  >
                    <title>
                      {item.sampleDetails.length > 0
                        ? `${item.fullLabel}: ${item.count} ราย (${pct}%) · ${item.sampleDetails.join(', ')}`
                        : `${item.fullLabel}: ${item.count} ราย (${pct}%)`}
                    </title>

                    {/* Row highlight background */}
                    <rect
                      x={2}
                      y={rowY + 2}
                      width={svgW - 4}
                      height={rowHeight - 4}
                      rx={6}
                      fill={isSelected ? '#f0f7fd' : isHovered ? hoverBgColor : 'transparent'}
                      stroke={isSelected ? '#9bcbf0' : 'transparent'}
                      strokeWidth={1}
                    />

                    {/* Rank + Label */}
                    <text
                      x={8}
                      y={rowY + rowHeight / 2 + 4}
                      fontSize={10.5}
                      fontWeight={700}
                      fill={idx === 0 ? headerTextColor : '#94a3b8'}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {idx + 1}.
                    </text>
                    <text
                      x={27}
                      y={rowY + rowHeight / 2 + 4}
                      fontSize={11}
                      fontWeight={isSelected || idx === 0 ? 600 : 500}
                      fill={isSelected ? '#255b87' : '#1e293b'}
                    >
                      {truncateChartLabel(item.label, 22)}
                    </text>

                    {/* Track & Bar */}
                    <rect
                      x={padLeft}
                      y={barY}
                      width={plotW}
                      height={barHeight}
                      rx={4}
                      fill={trackBgColor}
                      opacity={0.55}
                    />
                    <rect
                      x={padLeft}
                      y={barY}
                      width={barW}
                      height={barHeight}
                      rx={4}
                      fill={barColor}
                      opacity={isDimmed ? 0.42 : 1}
                    />

                    {/* Value Label */}
                    <text
                      x={padLeft + barW + 7}
                      y={rowY + rowHeight / 2 + 4}
                      fontSize={10.5}
                      fontWeight={700}
                      fill={isSelected ? '#255b87' : '#243040'}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      opacity={isDimmed ? 0.55 : 1}
                    >
                      {item.count} ราย ({pct}%)
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {detailItems.length > 0 && (
            <div className="pt-1 border-t border-slate-200/70 space-y-0.5 text-[11px] text-slate-600">
              {detailItems.map((it) => (
                <div key={`detail-${it.key}`} className="truncate">
                  <span className="font-semibold text-slate-700">{it.label}:</span>{' '}
                  {it.sampleDetails.join(', ')}
                </div>
              ))}
            </div>
          )}

          {items.length > 10 && (
            <div className="no-print pt-1 flex justify-end">
              <button
                type="button"
                onClick={onToggleShowAll}
                className="text-xs font-medium text-pblue-800 hover:underline"
              >
                {showAll
                  ? 'แสดงเฉพาะ 10 อันดับแรก'
                  : `ดูทั้งหมด (${items.length} หัวข้อ)`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface OutcomeHorizontalBarChartProps {
  outcomes: { key: string; label: string; count: number }[];
  totalEvaluated: number;
}

export function OutcomeHorizontalBarChart({
  outcomes,
  totalEvaluated,
}: OutcomeHorizontalBarChartProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const rawMax = Math.max(1, ...outcomes.map((o) => o.count));
  const { max: xMax, ticks: xTicks } = getIntegerChartAxis(rawMax);
  const denom = Math.max(1, totalEvaluated);

  const svgW = 540;
  const padLeft = 196;
  const padRight = 88;
  const padTop = 8;
  const padBottom = 24;
  const rowHeight = 30;
  const barHeight = 15;
  const plotW = svgW - padLeft - padRight;
  const plotH = Math.max(1, outcomes.length) * rowHeight;
  const svgH = padTop + plotH + padBottom;
  const baseBottomY = padTop + plotH;

  const xForVal = (val: number) => padLeft + (val / xMax) * plotW;

  return (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-xs font-semibold text-slate-800">
          สรุป OUT COME (เรียงมากสุด → น้อยสุด)
        </div>
        {outcomes.length > 0 && (
          <span className="text-[11px] font-mono tabular-nums text-slate-500">
            {outcomes.length} รายการ
          </span>
        )}
      </div>

      {outcomes.length === 0 ? (
        <div className="py-6 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50 text-xs text-slate-500">
          ยังไม่มีข้อมูล OUT COME ที่บันทึก
        </div>
      ) : (
        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-auto min-w-[380px] select-none"
            role="img"
            aria-label="กราฟสรุป OUT COME หลังการระงับความรู้สึก"
          >
            {xTicks.map((tick, idx) => {
              const x = xForVal(tick);
              const isZero = idx === 0;
              return (
                <g key={`out-tick-${tick}`}>
                  <line
                    x1={x}
                    y1={padTop}
                    x2={x}
                    y2={baseBottomY}
                    stroke={isZero ? '#cbd5e1' : '#e2e8f0'}
                    strokeWidth={isZero ? 1.2 : 1}
                    strokeDasharray={isZero ? undefined : '3 3'}
                  />
                  <text
                    x={x}
                    y={baseBottomY + 15}
                    textAnchor="middle"
                    fontSize={9.5}
                    fill="#64748b"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {outcomes.map((o, idx) => {
              const rowY = padTop + idx * rowHeight;
              const barY = rowY + (rowHeight - barHeight) / 2;
              const barW = Math.max(4, (o.count / xMax) * plotW);
              const pct = ((o.count / denom) * 100).toFixed(1);
              const isHovered = hoveredKey === o.key;
              const isDimmed = hoveredKey !== null && !isHovered;

              return (
                <g
                  key={o.key}
                  onMouseEnter={() => setHoveredKey(o.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                >
                  <title>{`${o.label}: ${o.count} ราย (${pct}%)`}</title>
                  <rect
                    x={2}
                    y={rowY + 2}
                    width={svgW - 4}
                    height={rowHeight - 4}
                    rx={6}
                    fill={isHovered ? '#f0f7fd' : 'transparent'}
                  />
                  <text
                    x={8}
                    y={rowY + rowHeight / 2 + 4}
                    fontSize={11}
                    fontWeight={idx === 0 ? 600 : 500}
                    fill="#334155"
                  >
                    {truncateChartLabel(o.label, 27)}
                  </text>
                  <rect
                    x={padLeft}
                    y={barY}
                    width={plotW}
                    height={barHeight}
                    rx={4}
                    fill="#f1f5f9"
                  />
                  <rect
                    x={padLeft}
                    y={barY}
                    width={barW}
                    height={barHeight}
                    rx={4}
                    fill={idx === 0 ? '#4a89b8' : '#72b1e4'}
                    opacity={isDimmed ? 0.45 : 1}
                  />
                  <text
                    x={padLeft + barW + 7}
                    y={rowY + rowHeight / 2 + 4}
                    fontSize={10.5}
                    fontWeight={700}
                    fill="#243040"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    opacity={isDimmed ? 0.55 : 1}
                  >
                    {o.count} ราย ({pct}%)
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}

interface SeverityLevelColumnChartProps {
  severities: { level: string; count: number }[];
  allLevels: readonly string[];
}

export function SeverityLevelColumnChart({
  severities,
  allLevels,
}: SeverityLevelColumnChartProps) {
  const [hoveredLevel, setHoveredLevel] = useState<string | null>(null);

  const countByLevel = new Map<string, number>();
  severities.forEach((s) => countByLevel.set(s.level, s.count));

  const totalSeverityCases = severities.reduce((sum, s) => sum + s.count, 0);
  const rawMax = Math.max(1, ...severities.map((s) => s.count));
  const { max: yMax, ticks: yTicks } = getIntegerChartAxis(rawMax);

  const svgW = 500;
  const svgH = 188;
  const padLeft = 34;
  const padRight = 14;
  const padTop = 24;
  const padBottom = 34;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;
  const baseY = padTop + plotH;
  const slotW = plotW / Math.max(1, allLevels.length);
  const barW = Math.min(28, Math.max(18, slotW * 0.58));

  const yForVal = (v: number) => padTop + plotH * (1 - v / yMax);

  const getLevelColor = (lv: string) => {
    if (['G', 'H', 'I'].includes(lv)) return { fill: '#c98392', text: '#7f3849' };
    if (['E', 'F'].includes(lv)) return { fill: '#e4be5b', text: '#855e14' };
    return { fill: '#75c69f', text: '#23684c' };
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-xs font-semibold text-slate-800">
          กราฟระดับความรุนแรง (Severity A–I)
        </div>
        <div className="flex items-center gap-2.5 text-[10.5px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-xs bg-[#75c69f] inline-block" />
            <span>A–D</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-xs bg-[#e4be5b] inline-block" />
            <span>E–F</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-xs bg-[#c98392] inline-block" />
            <span>G–I</span>
          </span>
        </div>
      </div>

      {totalSeverityCases === 0 ? (
        <div className="py-6 px-4 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50 text-xs text-slate-500">
          ยังไม่มีการระบุระดับความรุนแรง (A–I)
        </div>
      ) : (
        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-auto min-w-[340px] max-h-[195px] select-none"
            role="img"
            aria-label="กราฟระดับความรุนแรง A ถึง I"
          >
            {yTicks.map((tick, idx) => {
              const y = yForVal(tick);
              const isZero = idx === 0;
              return (
                <g key={`sev-y-${tick}`}>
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

            {allLevels.map((lv, idx) => {
              const count = countByLevel.get(lv) ?? 0;
              const cx = padLeft + idx * slotW + slotW / 2;
              const barX = cx - barW / 2;
              const barTop = yForVal(count);
              const barH = count > 0 ? Math.max(4, baseY - barTop) : 0;
              const palette = getLevelColor(lv);
              const isHovered = hoveredLevel === lv;
              const pct =
                totalSeverityCases > 0 ? ((count / totalSeverityCases) * 100).toFixed(1) : '0.0';

              return (
                <g
                  key={`sev-${lv}`}
                  onMouseEnter={() => setHoveredLevel(lv)}
                  onMouseLeave={() => setHoveredLevel(null)}
                >
                  <title>{`ระดับ ${lv}: ${count} ราย (${pct}%)`}</title>
                  <rect
                    x={padLeft + idx * slotW + 2}
                    y={padTop - 6}
                    width={slotW - 4}
                    height={plotH + 34}
                    rx={6}
                    fill={isHovered ? '#f8fafc' : 'transparent'}
                  />
                  <rect
                    x={barX}
                    y={barH > 0 ? baseY - barH : baseY - 2}
                    width={barW}
                    height={barH > 0 ? barH : 2}
                    rx={4}
                    fill={barH > 0 ? palette.fill : '#e2e8f0'}
                    opacity={hoveredLevel && !isHovered && count > 0 ? 0.5 : 1}
                  />
                  {count > 0 && (
                    <text
                      x={cx}
                      y={Math.max(12, baseY - barH - 5)}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={700}
                      fill={palette.text}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {count}
                    </text>
                  )}
                  <text
                    x={cx}
                    y={baseY + 17}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={count > 0 ? 700 : 500}
                    fill={count > 0 ? palette.text : '#94a3b8'}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {lv}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}

export interface PostponementReasonBarItem {
  key: string;
  label: string;
  shortLabel: string;
  count: number;
  sampleDetails: string[];
}

interface SurgeryPostponementChartProps {
  reasons: PostponementReasonBarItem[];
  totalBase: number;
  totalPostponed: number;
  ratePct: number;
  selectedReasonKey: string | null;
  onSelectReason: (key: string | null) => void;
}

const POSTPONEMENT_PALETTE = [
  '#b78926',
  '#e4be5b',
  '#c98392',
  '#72b1e4',
  '#75c69f',
  '#e898ba',
  '#9bcbf0',
  '#d9a4af',
  '#94a3b8',
];

export function SurgeryPostponementChart({
  reasons,
  totalBase,
  totalPostponed,
  ratePct,
  selectedReasonKey,
  onSelectReason,
}: SurgeryPostponementChartProps) {
  const [chartMode, setChartMode] = useState<'bar' | 'donut'>('bar');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const totalMentions = useMemo(
    () => reasons.reduce((sum, item) => sum + item.count, 0),
    [reasons],
  );

  const donutSegments: DonutSegment[] = useMemo(
    () =>
      reasons.map((item, idx) => ({
        key: item.key,
        label: item.shortLabel || item.label,
        subtext:
          item.shortLabel && item.shortLabel !== item.label ? item.label : undefined,
        value: item.count,
        color: POSTPONEMENT_PALETTE[idx % POSTPONEMENT_PALETTE.length],
      })),
    [reasons],
  );

  const rawMax = Math.max(1, ...reasons.map((r) => r.count));
  const { max: xMax, ticks: xTicks } = getIntegerChartAxis(rawMax);
  const denom = Math.max(1, totalPostponed);

  const svgW = 540;
  const padLeft = 176;
  const padRight = 90;
  const padTop = 10;
  const padBottom = 26;
  const rowHeight = 31;
  const barHeight = 16;
  const plotW = svgW - padLeft - padRight;
  const plotH = Math.max(1, reasons.length) * rowHeight;
  const svgH = padTop + plotH + padBottom;
  const baseBottomY = padTop + plotH;

  const xForVal = (val: number) => padLeft + (val / xMax) * plotW;

  const activeItem =
    (hoveredKey ? reasons.find((r) => r.key === hoveredKey) : null) ??
    (selectedReasonKey && selectedReasonKey !== 'ALL_POSTPONED'
      ? reasons.find((r) => r.key === selectedReasonKey)
      : null) ??
    null;

  const detailItems = reasons.filter((it) => it.sampleDetails.length > 0);

  return (
    <div className="space-y-3">
      {/* Hover readout & mode toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] text-slate-500 min-w-0 truncate">
          {activeItem ? (
            <span className="font-mono tabular-nums text-slate-700">
              <strong className="font-sans text-slate-900">{activeItem.label}</strong>:{' '}
              <strong className="text-amber-900">{activeItem.count} ราย</strong> (
              {Math.round((activeItem.count / denom) * 100)}%)
            </span>
          ) : (
            <span>
              เลื่อนผ่าตัด{' '}
              <strong className="font-mono tabular-nums text-slate-800">
                {totalPostponed} / {totalBase}
              </strong>{' '}
              ราย ({ratePct}%) · คลิกแท่งกราฟเพื่อกรองรายชื่อ
            </span>
          )}
        </div>

        <div className="no-print inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setChartMode('bar')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              chartMode === 'bar'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            กราฟแท่ง
          </button>
          <button
            type="button"
            onClick={() => setChartMode('donut')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              chartMode === 'donut'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            โดนัทสัดส่วน
          </button>
        </div>
      </div>

      {chartMode === 'donut' ? (
        <DonutChart
          segments={donutSegments}
          total={totalMentions}
          centerLabel={
            totalMentions === totalPostponed ? 'เคสเลื่อนผ่าตัด' : 'เหตุผลรวม (ครั้ง)'
          }
        />
      ) : (
        <div className="space-y-2.5">
          {/* 100% Stacked Proportion Strip */}
          {totalMentions > 0 && (
            <div
              className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex gap-0.5"
              aria-label="แถบสัดส่วนเหตุผลการเลื่อนผ่าตัด"
            >
              {reasons.map((item, idx) => {
                const pct = (item.count / totalMentions) * 100;
                const isSelected = selectedReasonKey === item.key;
                const isHovered = hoveredKey === item.key;
                const isDimmed =
                  (selectedReasonKey !== null &&
                    selectedReasonKey !== 'ALL_POSTPONED' &&
                    !isSelected &&
                    !isHovered) ||
                  (hoveredKey !== null && !isHovered && !isSelected);
                const color = isSelected
                  ? '#4a89b8'
                  : POSTPONEMENT_PALETTE[idx % POSTPONEMENT_PALETTE.length];

                return (
                  <button
                    key={`sp-prop-${item.key}`}
                    type="button"
                    title={`${item.label}: ${item.count} ราย (${Math.round((item.count / denom) * 100)}%)`}
                    onMouseEnter={() => setHoveredKey(item.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => onSelectReason(isSelected ? null : item.key)}
                    className="h-full transition-opacity duration-150 cursor-pointer first:rounded-l-full last:rounded-r-full"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: color,
                      opacity: isDimmed ? 0.4 : 1,
                    }}
                    aria-label={`${item.shortLabel || item.label} ${item.count} ราย`}
                  />
                );
              })}
            </div>
          )}

          {/* SVG Horizontal Bar Chart */}
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-auto min-w-[380px] select-none"
              role="img"
              aria-label="กราฟสรุปเหตุผลการเลื่อนวันผ่าตัด"
            >
              {/* Vertical gridlines & X-axis scale */}
              {xTicks.map((tick, idx) => {
                const x = xForVal(tick);
                const isZero = idx === 0;
                return (
                  <g key={`sp-tick-${tick}`}>
                    <line
                      x1={x}
                      y1={padTop}
                      x2={x}
                      y2={baseBottomY}
                      stroke={isZero ? '#cbd5e1' : '#e2e8f0'}
                      strokeWidth={isZero ? 1.2 : 1}
                      strokeDasharray={isZero ? undefined : '3 3'}
                    />
                    <text
                      x={x}
                      y={baseBottomY + 16}
                      textAnchor="middle"
                      fontSize={10}
                      fill="#64748b"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {/* Horizontal Bars */}
              {reasons.map((item, idx) => {
                const rowY = padTop + idx * rowHeight;
                const barY = rowY + (rowHeight - barHeight) / 2;
                const barW = Math.max(4, (item.count / xMax) * plotW);
                const sharePct = Math.round((item.count / denom) * 100);
                const isSelected = selectedReasonKey === item.key;
                const isHovered = hoveredKey === item.key;
                const isDimmed =
                  (selectedReasonKey !== null &&
                    selectedReasonKey !== 'ALL_POSTPONED' &&
                    !isSelected &&
                    !isHovered) ||
                  (hoveredKey !== null && !isHovered && !isSelected);
                const barColor = isSelected
                  ? '#4a89b8'
                  : idx === 0
                  ? '#b78926'
                  : '#e4be5b';
                const displayLabel = item.shortLabel || item.label;

                return (
                  <g
                    key={item.key}
                    role="button"
                    tabIndex={0}
                    aria-label={`${item.label} ${item.count} ราย (${sharePct}%)`}
                    className="cursor-pointer focus:outline-none"
                    onMouseEnter={() => setHoveredKey(item.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => onSelectReason(isSelected ? null : item.key)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectReason(isSelected ? null : item.key);
                      }
                    }}
                  >
                    <title>
                      {item.sampleDetails.length > 0
                        ? `${item.label}: ${item.count} ราย (${sharePct}%) · ${item.sampleDetails.join(', ')}`
                        : `${item.label}: ${item.count} ราย (${sharePct}%)`}
                    </title>

                    {/* Row highlight background */}
                    <rect
                      x={2}
                      y={rowY + 2}
                      width={svgW - 4}
                      height={rowHeight - 4}
                      rx={6}
                      fill={isSelected ? '#f0f7fd' : isHovered ? '#fefaf0' : 'transparent'}
                      stroke={isSelected ? '#9bcbf0' : 'transparent'}
                      strokeWidth={1}
                    />

                    {/* Rank + Short Label */}
                    <text
                      x={8}
                      y={rowY + rowHeight / 2 + 4}
                      fontSize={10.5}
                      fontWeight={700}
                      fill={idx === 0 ? '#926514' : '#94a3b8'}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {idx + 1}.
                    </text>
                    <text
                      x={27}
                      y={rowY + rowHeight / 2 + 4}
                      fontSize={11}
                      fontWeight={isSelected || idx === 0 ? 600 : 500}
                      fill={isSelected ? '#255b87' : '#1e293b'}
                    >
                      {truncateChartLabel(displayLabel, 22)}
                    </text>

                    {/* Track & Bar */}
                    <rect
                      x={padLeft}
                      y={barY}
                      width={plotW}
                      height={barHeight}
                      rx={4}
                      fill="#fcf2d6"
                      opacity={0.7}
                    />
                    <rect
                      x={padLeft}
                      y={barY}
                      width={barW}
                      height={barHeight}
                      rx={4}
                      fill={barColor}
                      opacity={isDimmed ? 0.42 : 1}
                    />

                    {/* Value Label */}
                    <text
                      x={padLeft + barW + 7}
                      y={rowY + rowHeight / 2 + 4}
                      fontSize={10.5}
                      fontWeight={700}
                      fill={isSelected ? '#255b87' : '#243040'}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      opacity={isDimmed ? 0.55 : 1}
                    >
                      {item.count} ราย ({sharePct}%)
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {detailItems.length > 0 && (
            <div className="pt-1.5 border-t border-slate-100 space-y-0.5 text-[11px] text-slate-600">
              {detailItems.map((it) => (
                <div key={`sp-detail-${it.key}`} className="truncate">
                  <span className="font-semibold text-slate-700">
                    {it.shortLabel || it.label}:
                  </span>{' '}
                  {it.sampleDetails.join(', ')}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export interface CancellationReasonBarItem {
  key: string;
  label: string;
  shortLabel: string;
  count: number;
  sampleDetails: string[];
}

interface SurgeryCancellationChartProps {
  reasons: CancellationReasonBarItem[];
  totalCancelled: number;
  selectedReasonKey: string | null;
  onSelectReason: (key: string | null) => void;
}

const CANCELLATION_PALETTE = [
  '#e11d48',
  '#c98392',
  '#fb7185',
  '#e898ba',
  '#be123c',
  '#fda4af',
  '#94a3b8',
];

export function SurgeryCancellationChart({
  reasons,
  totalCancelled,
  selectedReasonKey,
  onSelectReason,
}: SurgeryCancellationChartProps) {
  const [chartMode, setChartMode] = useState<'bar' | 'donut'>('bar');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const totalMentions = useMemo(
    () => reasons.reduce((sum, item) => sum + item.count, 0),
    [reasons],
  );

  const donutSegments: DonutSegment[] = useMemo(
    () =>
      reasons.map((item, idx) => ({
        key: item.key,
        label: item.shortLabel || item.label,
        subtext:
          item.shortLabel && item.shortLabel !== item.label ? item.label : undefined,
        value: item.count,
        color:
          item.key === 'UNSPECIFIED'
            ? '#cbd5e1'
            : CANCELLATION_PALETTE[idx % CANCELLATION_PALETTE.length],
      })),
    [reasons],
  );

  const rawMax = Math.max(1, ...reasons.map((r) => r.count));
  const { max: xMax, ticks: xTicks } = getIntegerChartAxis(rawMax);
  const denom = Math.max(1, totalCancelled);

  const svgW = 540;
  const padLeft = 176;
  const padRight = 92;
  const padTop = 10;
  const padBottom = 26;
  const rowHeight = 31;
  const barHeight = 16;
  const plotW = svgW - padLeft - padRight;
  const plotH = Math.max(1, reasons.length) * rowHeight;
  const svgH = padTop + plotH + padBottom;
  const baseBottomY = padTop + plotH;

  const xForVal = (val: number) => padLeft + (val / xMax) * plotW;

  const activeItem =
    (hoveredKey ? reasons.find((r) => r.key === hoveredKey) : null) ??
    (selectedReasonKey ? reasons.find((r) => r.key === selectedReasonKey) : null) ??
    null;

  const detailItems = reasons.filter((it) => it.sampleDetails.length > 0);

  return (
    <div className="space-y-3">
      {/* Hover readout & mode toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] text-slate-500 min-w-0 truncate">
          {activeItem ? (
            <span className="font-mono tabular-nums text-slate-700">
              <strong className="font-sans text-slate-900">{activeItem.label}</strong>:{' '}
              <strong className="text-rose-800">{activeItem.count} ราย</strong> (
              {Math.round((activeItem.count / denom) * 100)}%)
            </span>
          ) : (
            <span>
              ยกเลิกผ่าตัดรวม{' '}
              <strong className="font-mono tabular-nums text-rose-800">
                {totalCancelled}
              </strong>{' '}
              ราย · คลิกแท่งกราฟเพื่อกรองรายชื่อ
            </span>
          )}
        </div>

        <div className="no-print inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setChartMode('bar')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              chartMode === 'bar'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            กราฟแท่ง
          </button>
          <button
            type="button"
            onClick={() => setChartMode('donut')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              chartMode === 'donut'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            โดนัทสัดส่วน
          </button>
        </div>
      </div>

      {chartMode === 'donut' ? (
        <DonutChart
          segments={donutSegments}
          total={totalMentions}
          centerLabel={
            totalMentions === totalCancelled ? 'เคสยกเลิกผ่าตัด' : 'เหตุผลรวม (ครั้ง)'
          }
        />
      ) : (
        <div className="space-y-2.5">
          {/* 100% Stacked Proportion Strip */}
          {totalMentions > 0 && (
            <div
              className="h-2.5 w-full rounded-full bg-rose-50 overflow-hidden flex gap-0.5"
              aria-label="แถบสัดส่วนเหตุผลการยกเลิกผ่าตัด"
            >
              {reasons.map((item, idx) => {
                const pct = (item.count / totalMentions) * 100;
                const isSelected = selectedReasonKey === item.key;
                const isHovered = hoveredKey === item.key;
                const isDimmed =
                  (selectedReasonKey !== null && !isSelected && !isHovered) ||
                  (hoveredKey !== null && !isHovered && !isSelected);
                const color = isSelected
                  ? '#4a89b8'
                  : item.key === 'UNSPECIFIED'
                  ? '#cbd5e1'
                  : CANCELLATION_PALETTE[idx % CANCELLATION_PALETTE.length];

                return (
                  <button
                    key={`sc-prop-${item.key}`}
                    type="button"
                    title={`${item.label}: ${item.count} ราย (${Math.round((item.count / denom) * 100)}%)`}
                    onMouseEnter={() => setHoveredKey(item.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => onSelectReason(isSelected ? null : item.key)}
                    className="h-full transition-opacity duration-150 cursor-pointer first:rounded-l-full last:rounded-r-full"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: color,
                      opacity: isDimmed ? 0.4 : 1,
                    }}
                    aria-label={`${item.shortLabel || item.label} ${item.count} ราย`}
                  />
                );
              })}
            </div>
          )}

          {/* SVG Horizontal Bar Chart */}
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-auto min-w-[380px] select-none"
              role="img"
              aria-label="กราฟสรุปเหตุผลการยกเลิกผ่าตัด"
            >
              {xTicks.map((tick, idx) => {
                const x = xForVal(tick);
                const isZero = idx === 0;
                return (
                  <g key={`sc-tick-${tick}`}>
                    <line
                      x1={x}
                      y1={padTop}
                      x2={x}
                      y2={baseBottomY}
                      stroke={isZero ? '#cbd5e1' : '#e2e8f0'}
                      strokeWidth={isZero ? 1.2 : 1}
                      strokeDasharray={isZero ? undefined : '3 3'}
                    />
                    <text
                      x={x}
                      y={baseBottomY + 16}
                      textAnchor="middle"
                      fontSize={10}
                      fill="#64748b"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {reasons.map((item, idx) => {
                const rowY = padTop + idx * rowHeight;
                const barY = rowY + (rowHeight - barHeight) / 2;
                const barW = Math.max(4, (item.count / xMax) * plotW);
                const sharePct = Math.round((item.count / denom) * 100);
                const isSelected = selectedReasonKey === item.key;
                const isHovered = hoveredKey === item.key;
                const isDimmed =
                  (selectedReasonKey !== null && !isSelected && !isHovered) ||
                  (hoveredKey !== null && !isHovered && !isSelected);
                const barColor = isSelected
                  ? '#4a89b8'
                  : item.key === 'UNSPECIFIED'
                  ? '#94a3b8'
                  : idx === 0
                  ? '#e11d48'
                  : '#fb7185';
                const displayLabel = item.shortLabel || item.label;

                return (
                  <g
                    key={item.key}
                    role="button"
                    tabIndex={0}
                    aria-label={`${item.label} ${item.count} ราย (${sharePct}%)`}
                    className="cursor-pointer focus:outline-none"
                    onMouseEnter={() => setHoveredKey(item.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => onSelectReason(isSelected ? null : item.key)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectReason(isSelected ? null : item.key);
                      }
                    }}
                  >
                    <title>
                      {item.sampleDetails.length > 0
                        ? `${item.label}: ${item.count} ราย (${sharePct}%) · ${item.sampleDetails.join(', ')}`
                        : `${item.label}: ${item.count} ราย (${sharePct}%)`}
                    </title>

                    <rect
                      x={2}
                      y={rowY + 2}
                      width={svgW - 4}
                      height={rowHeight - 4}
                      rx={6}
                      fill={isSelected ? '#f0f7fd' : isHovered ? '#fff1f2' : 'transparent'}
                      stroke={isSelected ? '#9bcbf0' : 'transparent'}
                      strokeWidth={1}
                    />

                    <text
                      x={8}
                      y={rowY + rowHeight / 2 + 4}
                      fontSize={10.5}
                      fontWeight={700}
                      fill={idx === 0 ? '#be123c' : '#94a3b8'}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {idx + 1}.
                    </text>
                    <text
                      x={27}
                      y={rowY + rowHeight / 2 + 4}
                      fontSize={11}
                      fontWeight={isSelected || idx === 0 ? 600 : 500}
                      fill={isSelected ? '#255b87' : '#1e293b'}
                    >
                      {truncateChartLabel(displayLabel, 22)}
                    </text>

                    <rect
                      x={padLeft}
                      y={barY}
                      width={plotW}
                      height={barHeight}
                      rx={4}
                      fill="#ffe4e6"
                      opacity={0.7}
                    />
                    <rect
                      x={padLeft}
                      y={barY}
                      width={barW}
                      height={barHeight}
                      rx={4}
                      fill={barColor}
                      opacity={isDimmed ? 0.42 : 1}
                    />

                    <text
                      x={padLeft + barW + 7}
                      y={rowY + rowHeight / 2 + 4}
                      fontSize={10.5}
                      fontWeight={700}
                      fill={isSelected ? '#255b87' : '#881337'}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      opacity={isDimmed ? 0.55 : 1}
                    >
                      {item.count} ราย ({sharePct}%)
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {detailItems.length > 0 && (
            <div className="pt-1.5 border-t border-slate-100 space-y-0.5 text-[11px] text-slate-600">
              {detailItems.map((it) => (
                <div key={`sc-detail-${it.key}`} className="truncate">
                  <span className="font-semibold text-slate-700">
                    {it.shortLabel || it.label}:
                  </span>{' '}
                  {it.sampleDetails.join(', ')}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export interface OperationChartItem {
  key: string;
  label: string;
  count: number;
  maxRisk: number;
  avgRisk: number;
  highRiskCount: number;
  highAsaCount: number;
  emergencyCount: number;
  airwayCount: number;
  complicationCount: number;
  rank?: number;
}

interface OperationBreakdownChartProps {
  items: OperationChartItem[];
  totalPatients: number;
  sortBy: 'count' | 'risk';
  selectedKey: string;
  onSelectOperation: (key: string) => void;
  showAll: boolean;
  onToggleShowAll: () => void;
  isFilteredBySearch?: boolean;
}

const OPERATION_DONUT_PALETTE = [
  '#4a89b8',
  '#72b1e4',
  '#75c69f',
  '#e4be5b',
  '#c98392',
  '#e898ba',
  '#9bcbf0',
  '#cbd5e1',
];

export function OperationBreakdownChart({
  items,
  totalPatients,
  sortBy,
  selectedKey,
  onSelectOperation,
  showAll,
  onToggleShowAll,
  isFilteredBySearch = false,
}: OperationBreakdownChartProps) {
  const [chartMode, setChartMode] = useState<'bar' | 'donut'>('bar');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const visibleItems = useMemo(
    () => (showAll || isFilteredBySearch ? items : items.slice(0, 12)),
    [items, showAll, isFilteredBySearch],
  );

  const matchedTotal = useMemo(
    () => items.reduce((sum, item) => sum + item.count, 0),
    [items],
  );

  const countSortedItems = useMemo(
    () =>
      [...items].sort(
        (a, b) => b.count - a.count || a.label.localeCompare(b.label, 'th'),
      ),
    [items],
  );

  const topShareItems = useMemo(() => {
    const head = countSortedItems.slice(0, 7);
    const tail = countSortedItems.slice(7);
    const otherCount = tail.reduce((sum, it) => sum + it.count, 0);
    return { head, tailCount: tail.length, otherCount };
  }, [countSortedItems]);

  const donutSegments: DonutSegment[] = useMemo(() => {
    const segs: DonutSegment[] = topShareItems.head.map((item, idx) => ({
      key: item.key,
      label: truncateChartLabel(item.label, 28),
      subtext:
        item.emergencyCount > 0 || item.highAsaCount > 0
          ? [
              item.emergencyCount > 0 ? `E: ${item.emergencyCount}` : null,
              item.highAsaCount > 0 ? `ASA III–VI: ${item.highAsaCount}` : null,
            ]
              .filter(Boolean)
              .join(' · ')
          : undefined,
      value: item.count,
      color: OPERATION_DONUT_PALETTE[idx % (OPERATION_DONUT_PALETTE.length - 1)],
    }));

    if (topShareItems.otherCount > 0) {
      segs.push({
        key: '__other_ops__',
        label: `หัตถการอื่นๆ (${topShareItems.tailCount} รายการ)`,
        value: topShareItems.otherCount,
        color: '#cbd5e1',
      });
    }
    return segs;
  }, [topShareItems]);

  const rawMax =
    sortBy === 'risk'
      ? 100
      : Math.max(1, ...visibleItems.map((it) => it.count));
  const { max: xMax, ticks: xTicks } =
    sortBy === 'risk'
      ? { max: 100, ticks: [0, 25, 50, 75, 100] }
      : getIntegerChartAxis(rawMax);

  const denom = Math.max(1, totalPatients);
  const svgW = 540;
  const padLeft = 186;
  const padRight = 98;
  const padTop = 8;
  const padBottom = 26;
  const rowHeight = 32;
  const barHeight = 16;
  const plotW = svgW - padLeft - padRight;
  const plotH = Math.max(1, visibleItems.length) * rowHeight;
  const svgH = padTop + plotH + padBottom;
  const baseBottomY = padTop + plotH;

  const xForVal = (val: number) => padLeft + (val / xMax) * plotW;

  const hasSelectedOp = selectedKey !== 'ALL';
  const activeItem =
    (hoveredKey ? items.find((it) => it.key === hoveredKey) : null) ??
    (hasSelectedOp ? items.find((it) => it.key === selectedKey) : null) ??
    null;

  const activeSharePct = activeItem
    ? Math.round((activeItem.count / denom) * 100)
    : 0;

  return (
    <div className="space-y-3">
      {/* Hover/Active clinical readout & chart mode switch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] text-slate-500 min-w-0 truncate">
          {activeItem ? (
            <span className="font-mono tabular-nums text-slate-700">
              <strong className="font-sans text-slate-900">{activeItem.label}</strong>:{' '}
              <strong className="text-pblue-800">{activeItem.count} ราย</strong> (
              {activeSharePct}%) · Risk {activeItem.maxRisk}
            </span>
          ) : (
            <span>
              {sortBy === 'risk'
                ? 'แกนนอนแสดงคะแนนความเสี่ยงสูงสุด (0–100) · คลิกแท่งกราฟเพื่อกรอง'
                : 'คลิกแท่งกราฟหรือแถบสัดส่วนเพื่อกรองเฉพาะการผ่าตัดนั้น'}
            </span>
          )}
        </div>

        <div className="no-print inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setChartMode('bar')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              chartMode === 'bar'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            กราฟแท่ง
          </button>
          <button
            type="button"
            onClick={() => setChartMode('donut')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              chartMode === 'donut'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            โดนัทสัดส่วน
          </button>
        </div>
      </div>

      {chartMode === 'donut' ? (
        <DonutChart
          segments={donutSegments}
          total={matchedTotal}
          centerLabel={isFilteredBySearch ? 'ผลที่ค้นหา' : 'การผ่าตัดรวม'}
          emptyText="ยังไม่มีข้อมูลการผ่าตัด"
        />
      ) : (
        <div className="space-y-2.5">
          {/* 100% Stacked Proportion Strip (Top 7 + Others) */}
          {matchedTotal > 0 && (
            <div
              className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex gap-0.5"
              aria-label="แถบสัดส่วนการผ่าตัดหลัก"
            >
              {topShareItems.head.map((item, idx) => {
                const pct = (item.count / matchedTotal) * 100;
                const isSelected = selectedKey === item.key;
                const isHovered = hoveredKey === item.key;
                const isDimmed =
                  (hasSelectedOp && !isSelected && !isHovered) ||
                  (hoveredKey !== null && !isHovered && !isSelected);
                const color = isSelected
                  ? '#255b87'
                  : OPERATION_DONUT_PALETTE[idx % (OPERATION_DONUT_PALETTE.length - 1)];

                return (
                  <button
                    key={`op-prop-${item.key}`}
                    type="button"
                    title={`${item.label}: ${item.count} ราย (${Math.round((item.count / denom) * 100)}%)`}
                    onMouseEnter={() => setHoveredKey(item.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => onSelectOperation(isSelected ? 'ALL' : item.key)}
                    className="h-full transition-opacity duration-150 cursor-pointer first:rounded-l-full last:rounded-r-full"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: color,
                      opacity: isDimmed ? 0.38 : 1,
                    }}
                    aria-label={`${item.label} ${item.count} ราย`}
                  />
                );
              })}
              {topShareItems.otherCount > 0 && (
                <div
                  title={`หัตถการอื่นๆ (${topShareItems.tailCount} รายการ): ${topShareItems.otherCount} ราย`}
                  className="h-full bg-slate-300 last:rounded-r-full"
                  style={{
                    width: `${(topShareItems.otherCount / matchedTotal) * 100}%`,
                    opacity: hoveredKey !== null || hasSelectedOp ? 0.45 : 0.85,
                  }}
                />
              )}
            </div>
          )}

          {/* SVG Horizontal Bar Chart */}
          <div className="max-h-[430px] overflow-y-auto overflow-x-auto pr-1">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-auto min-w-[400px] select-none"
              role="img"
              aria-label="กราฟสรุปจำนวนและความเสี่ยงการผ่าตัด"
            >
              {/* Vertical gridlines & X-axis ticks */}
              {xTicks.map((tick, idx) => {
                const x = xForVal(tick);
                const isZero = idx === 0;
                return (
                  <g key={`op-tick-${tick}`}>
                    <line
                      x1={x}
                      y1={padTop}
                      x2={x}
                      y2={baseBottomY}
                      stroke={isZero ? '#cbd5e1' : '#e2e8f0'}
                      strokeWidth={isZero ? 1.2 : 1}
                      strokeDasharray={isZero ? undefined : '3 3'}
                    />
                    <text
                      x={x}
                      y={baseBottomY + 16}
                      textAnchor="middle"
                      fontSize={10}
                      fill="#64748b"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {/* Operation Bars */}
              {visibleItems.map((item, idx) => {
                const rank = item.rank ?? idx + 1;
                const rowY = padTop + idx * rowHeight;
                const barY = rowY + (rowHeight - barHeight) / 2;
                const metricVal = sortBy === 'risk' ? item.maxRisk : item.count;
                const barW = Math.max(4, (metricVal / xMax) * plotW);
                const sharePct = Math.round((item.count / denom) * 100);
                const isSelected = selectedKey === item.key;
                const isHovered = hoveredKey === item.key;
                const isDimmed =
                  (hasSelectedOp && !isSelected && !isHovered) ||
                  (hoveredKey !== null && !isHovered && !isSelected);

                const barColor = isSelected
                  ? '#255b87'
                  : sortBy === 'risk'
                  ? item.maxRisk >= 75
                    ? '#c98392'
                    : item.maxRisk >= 50
                    ? '#e4be5b'
                    : '#72b1e4'
                  : rank === 1
                  ? '#4a89b8'
                  : '#72b1e4';

                const trackColor = sortBy === 'risk' ? '#f1f5f9' : '#e8f2fb';
                const metaParts: string[] = [];
                if (item.emergencyCount > 0) metaParts.push(`E: ${item.emergencyCount}`);
                if (item.highAsaCount > 0) metaParts.push(`ASA III–VI: ${item.highAsaCount}`);
                if (item.airwayCount > 0) metaParts.push(`Airway: ${item.airwayCount}`);
                if (item.complicationCount > 0) metaParts.push(`Comp: ${item.complicationCount}`);

                return (
                  <g
                    key={item.key}
                    role="button"
                    tabIndex={0}
                    aria-label={`${item.label} ${item.count} ราย (${sharePct}%)`}
                    className="cursor-pointer focus:outline-none"
                    onMouseEnter={() => setHoveredKey(item.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => onSelectOperation(isSelected ? 'ALL' : item.key)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectOperation(isSelected ? 'ALL' : item.key);
                      }
                    }}
                  >
                    <title>
                      {metaParts.length > 0
                        ? `${item.label}: ${item.count} ราย (${sharePct}%) · Max Risk ${item.maxRisk} · ${metaParts.join(' · ')}`
                        : `${item.label}: ${item.count} ราย (${sharePct}%) · Max Risk ${item.maxRisk}`}
                    </title>

                    {/* Row highlight */}
                    <rect
                      x={2}
                      y={rowY + 2}
                      width={svgW - 4}
                      height={rowHeight - 4}
                      rx={6}
                      fill={isSelected ? '#eff6ff' : isHovered ? '#f4f9fe' : 'transparent'}
                      stroke={isSelected ? '#9bcbf0' : 'transparent'}
                      strokeWidth={1}
                    />

                    {/* Rank + Operation Name */}
                    <text
                      x={8}
                      y={rowY + rowHeight / 2 + 4}
                      fontSize={10.5}
                      fontWeight={700}
                      fill={rank === 1 ? '#255b87' : '#94a3b8'}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {rank}.
                    </text>
                    <text
                      x={29}
                      y={rowY + rowHeight / 2 + 4}
                      fontSize={11}
                      fontWeight={isSelected || rank === 1 ? 600 : 500}
                      fill={isSelected ? '#255b87' : '#1e293b'}
                    >
                      {truncateChartLabel(item.label, 23)}
                    </text>

                    {/* Track & Bar */}
                    <rect
                      x={padLeft}
                      y={barY}
                      width={plotW}
                      height={barHeight}
                      rx={4}
                      fill={trackColor}
                      opacity={0.75}
                    />
                    <rect
                      x={padLeft}
                      y={barY}
                      width={barW}
                      height={barHeight}
                      rx={4}
                      fill={barColor}
                      opacity={isDimmed ? 0.42 : 1}
                    />

                    {/* Value Label */}
                    <text
                      x={padLeft + barW + 7}
                      y={rowY + rowHeight / 2 + 4}
                      fontSize={10.5}
                      fontWeight={700}
                      fill={isSelected ? '#255b87' : '#243040'}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      opacity={isDimmed ? 0.55 : 1}
                    >
                      {sortBy === 'risk'
                        ? `Risk ${item.maxRisk} · ${item.count} ราย`
                        : `${item.count} ราย (${sharePct}%)`}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Active / Hovered Operation Clinical Summary Strip */}
          {activeItem && (
            <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="font-medium text-slate-900 truncate max-w-full">
                {activeItem.label}
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-slate-600">
                <span>
                  จำนวน <strong className="text-slate-900">{activeItem.count}</strong> ราย ({activeSharePct}%)
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span>
                  Max/Avg Risk:{' '}
                  <strong className="text-slate-900">
                    {activeItem.maxRisk}/{activeItem.avgRisk}
                  </strong>
                </span>
                {activeItem.emergencyCount > 0 && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-amber-800">E: {activeItem.emergencyCount}</span>
                  </>
                )}
                {activeItem.highAsaCount > 0 && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span>ASA III–VI: {activeItem.highAsaCount}</span>
                  </>
                )}
                {activeItem.airwayCount > 0 && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-rose-800">Airway: {activeItem.airwayCount}</span>
                  </>
                )}
                {activeItem.complicationCount > 0 && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-rose-800">Comp: {activeItem.complicationCount}</span>
                  </>
                )}
              </div>
            </div>
          )}

          {!isFilteredBySearch && items.length > 12 && (
            <div className="no-print pt-1 flex justify-end">
              <button
                type="button"
                onClick={onToggleShowAll}
                className="text-xs font-medium text-pblue-800 hover:underline whitespace-nowrap shrink-0"
              >
                {showAll
                  ? 'ย่อรายการ (แสดง 12 อันดับแรก)'
                  : `แสดงทั้งหมด (${items.length} หัตถการ)`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export interface AnesthesiaDurationBracketStat {
  key: AnesthesiaDurationBracketKey;
  label: string;
  shortLabel: string;
  rangeHint: string;
  color: string;
  count: number;
  avgMinutes: number | null;
}

export interface AnesthesiaDurationGroupStat {
  key: AnesthesiaDurationDetailGroupKey;
  label: string;
  shortLabel: string;
  subtitle: string;
  accentColor: string;
  badgeClass: string;
  totalGroupCases: number;
  timedCases: number;
  avgMinutes: number | null;
  minMinutes: number | null;
  maxMinutes: number | null;
  brackets: AnesthesiaDurationBracketStat[];
}

interface AnesthesiaDurationBreakdownChartProps {
  groups: AnesthesiaDurationGroupStat[];
  overallTimedCases: number;
  overallAvgMinutes: number | null;
  totalCases: number;
}

export function AnesthesiaDurationBreakdownChart({
  groups,
  overallTimedCases,
  overallAvgMinutes,
  totalCases,
}: AnesthesiaDurationBreakdownChartProps) {
  const [chartMode, setChartMode] = useState<'grouped' | 'stacked' | 'average'>('grouped');
  const [hoveredGroup, setHoveredGroup] = useState<AnesthesiaDurationDetailGroupKey | null>(null);
  const [hoveredBracket, setHoveredBracket] = useState<AnesthesiaDurationBracketKey | null>(null);

  const visibleGroups = groups;

  const scopeSummary = useMemo(() => {
    let totalGroupCases = 0;
    let timedCases = 0;
    let weightedMinutes = 0;
    const bracketTotals: Record<AnesthesiaDurationBracketKey, number> = {
      lt_1_5: 0,
      '1_5_to_2_5': 0,
      '2_5_to_3_5': 0,
      gt_3_5: 0,
    };

    visibleGroups.forEach((grp) => {
      totalGroupCases += grp.totalGroupCases;
      timedCases += grp.timedCases;
      if (grp.avgMinutes !== null && grp.timedCases > 0) {
        weightedMinutes += grp.avgMinutes * grp.timedCases;
      }
      grp.brackets.forEach((br) => {
        bracketTotals[br.key] += br.count;
      });
    });

    return {
      totalGroupCases,
      timedCases,
      avgMinutes: timedCases > 0 ? Math.round(weightedMinutes / timedCases) : null,
      bracketTotals,
    };
  }, [visibleGroups]);

  const activeGroupObj = hoveredGroup
    ? visibleGroups.find((g) => g.key === hoveredGroup) ?? null
    : null;

  const activeBracketDef = hoveredBracket
    ? ANESTHESIA_DURATION_BRACKETS.find((b) => b.key === hoveredBracket) ?? null
    : null;

  // Compute Y-axis scale according to chartMode
  const rawMaxCount = Math.max(
    1,
    ...(chartMode === 'stacked'
      ? visibleGroups.map((g) => g.timedCases)
      : visibleGroups.flatMap((g) => g.brackets.map((b) => b.count))),
  );
  const { max: countYMax, ticks: countYTicks } = getIntegerChartAxis(rawMaxCount);

  const rawMaxAvg = Math.max(
    60,
    ...visibleGroups.map((g) => g.avgMinutes ?? 0),
  );
  const avgYMax = Math.max(60, Math.ceil(rawMaxAvg / 60) * 60);
  const avgYTicks = useMemo(() => {
    const step = avgYMax <= 180 ? 30 : 60;
    const list: number[] = [];
    for (let v = 0; v <= avgYMax; v += step) {
      list.push(v);
    }
    if (list[list.length - 1] !== avgYMax) list.push(avgYMax);
    return list;
  }, [avgYMax]);

  // SVG layout
  const svgW = 680;
  const svgH = 264;
  const padLeft = 48;
  const padRight = 18;
  const padTop = 34;
  const padBottom = 58;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;
  const baseY = padTop + plotH;
  const slotW = plotW / Math.max(1, visibleGroups.length);

  const yForCount = (val: number) =>
    padTop + plotH * (1 - Math.max(0, val) / countYMax);
  const yForMinutes = (min: number) =>
    padTop + plotH * (1 - Math.max(0, min) / avgYMax);

  return (
    <div className="space-y-4">
      {/* Controls & Bracket Legend Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Chart Mode Switcher */}
        <div className="no-print flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setChartMode('grouped')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'grouped'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              แยกช่วงเวลา
            </button>
            <button
              type="button"
              onClick={() => setChartMode('stacked')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'stacked'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              แท่งซ้อนรวม
            </button>
            <button
              type="button"
              onClick={() => setChartMode('average')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'average'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              เวลาเฉลี่ย
            </button>
          </div>
        </div>

        {/* Duration Bracket Legend (or Average Note) */}
        {chartMode !== 'average' ? (
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            {ANESTHESIA_DURATION_BRACKETS.map((br) => {
              const isHighlighted = hoveredBracket === br.key;
              return (
                <button
                  key={br.key}
                  type="button"
                  onMouseEnter={() => setHoveredBracket(br.key)}
                  onMouseLeave={() => setHoveredBracket(null)}
                  className={`inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 transition-colors ${
                    isHighlighted ? 'bg-slate-100 text-slate-900 font-semibold' : ''
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: br.color }}
                  />
                  <span>{br.shortLabel}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="text-xs text-slate-500">
            เปรียบเทียบเวลาการระงับความรู้สึกเฉลี่ย (ชม. / นาที) และช่วงเวลาต่ำสุด–สูงสุด
          </div>
        )}
      </div>

      {/* Scope Summary & Hover Readout Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50/70 border border-slate-200/80 rounded-lg px-3 py-2">
        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-slate-700">
          <span>
            เคสทั้ง 4 กลุ่ม:{' '}
            <strong className="text-slate-900">{scopeSummary.totalGroupCases}</strong> ราย
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span>
            บันทึกเวลาแล้ว:{' '}
            <strong className="text-slate-900">{scopeSummary.timedCases}</strong> ราย
            {overallTimedCases > scopeSummary.timedCases && (
              <span className="font-sans text-slate-500 ml-1">
                (จากทั้งหมดที่บันทึกเวลา {overallTimedCases}/{totalCases} ราย)
              </span>
            )}
          </span>
          {scopeSummary.avgMinutes !== null && (
            <>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span>
                เฉลี่ยรวม:{' '}
                <strong className="text-pblue-800">
                  {formatAnesthesiaDuration(scopeSummary.avgMinutes)}
                </strong>{' '}
                <span className="text-slate-500">({scopeSummary.avgMinutes} นาที)</span>
              </span>
            </>
          )}
        </div>

        <div className="text-[11px] text-slate-600 font-mono tabular-nums">
          {activeGroupObj ? (
            <span>
              <strong className="font-sans text-slate-900">{activeGroupObj.label}:</strong>{' '}
              {activeGroupObj.timedCases}/{activeGroupObj.totalGroupCases} ราย
              {activeGroupObj.avgMinutes !== null && (
                <>
                  {' · '}เฉลี่ย{' '}
                  <strong className="text-pblue-800">
                    {formatAnesthesiaDuration(activeGroupObj.avgMinutes)}
                  </strong>
                </>
              )}
            </span>
          ) : activeBracketDef ? (
            <span>
              <strong className="font-sans text-slate-900">{activeBracketDef.label}</strong> (
              {activeBracketDef.rangeHint}):{' '}
              <strong className="text-slate-900">
                {scopeSummary.bracketTotals[activeBracketDef.key]} ราย
              </strong>
            </span>
          ) : (
            <span className="font-sans text-slate-500">
              วางเมาส์บนแท่งกราฟหรือตารางเพื่อดูรายละเอียด
            </span>
          )}
        </div>
      </div>

      {/* Main Interactive SVG Chart */}
      <div className="overflow-x-auto pb-1">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-auto min-w-[520px] max-h-[285px] select-none"
          role="img"
          aria-label="กราฟจำนวนรายและเวลาเฉลี่ยแยกตามเทคนิคระงับความรู้สึกและช่วงเวลา"
        >
          {chartMode !== 'average' ? (
            <>
              {/* Y-Axis Gridlines (Case Count) */}
              {countYTicks.map((tick, idx) => {
                const y = yForCount(tick);
                const isZero = idx === 0;
                return (
                  <g key={`dur-cnt-y-${tick}`}>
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
                      x={padLeft - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fontSize={10}
                      fill="#64748b"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {/* Y-Axis Unit Label */}
              <text
                x={padLeft - 8}
                y={padTop - 16}
                textAnchor="end"
                fontSize={9.5}
                fill="#64748b"
              >
                ราย
              </text>

              {visibleGroups.map((grp, gIdx) => {
                const slotLeft = padLeft + gIdx * slotW;
                const cx = slotLeft + slotW / 2;
                const isGroupHovered = hoveredGroup === grp.key;
                const isGroupDimmed = hoveredGroup !== null && !isGroupHovered;

                if (chartMode === 'grouped') {
                  const innerPad = Math.min(24, slotW * 0.14);
                  const usableW = Math.max(64, slotW - innerPad * 2);
                  const gap = 5;
                  const barW = Math.min(
                    24,
                    Math.max(12, Math.floor((usableW - gap * 3) / 4)),
                  );
                  const totalBarsW = barW * 4 + gap * 3;
                  const startX = cx - totalBarsW / 2;

                  return (
                    <g
                      key={`grp-grouped-${grp.key}`}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredGroup(grp.key)}
                      onMouseLeave={() => setHoveredGroup(null)}
                    >
                      <rect
                        x={slotLeft + 4}
                        y={padTop - 10}
                        width={slotW - 8}
                        height={plotH + 62}
                        rx={8}
                        fill={isGroupHovered ? '#f8fafc' : 'transparent'}
                        stroke={isGroupHovered ? '#e2e8f0' : 'transparent'}
                        strokeWidth={1}
                      />

                      {grp.brackets.map((br, bIdx) => {
                        const bx = startX + bIdx * (barW + gap);
                        const barTop = yForCount(br.count);
                        const barH = br.count > 0 ? Math.max(4, baseY - barTop) : 0;
                        const isBracketHovered = hoveredBracket === br.key;
                        const isDimmed =
                          isGroupDimmed ||
                          (hoveredBracket !== null && !isBracketHovered);

                        return (
                          <g
                            key={`${grp.key}-${br.key}`}
                            onMouseEnter={() => {
                              setHoveredGroup(grp.key);
                              setHoveredBracket(br.key);
                            }}
                            onMouseLeave={() => setHoveredBracket(null)}
                          >
                            <title>
                              {`${grp.label} · ${br.label}: ${br.count} ราย${
                                br.avgMinutes !== null
                                  ? ` (เฉลี่ย ${formatAnesthesiaDuration(br.avgMinutes)})`
                                  : ''
                              }`}
                            </title>
                            <rect
                              x={bx}
                              y={barH > 0 ? baseY - barH : baseY - 2}
                              width={barW}
                              height={barH > 0 ? barH : 2}
                              rx={3.5}
                              fill={barH > 0 ? br.color : '#e2e8f0'}
                              opacity={isDimmed ? 0.35 : 1}
                            />
                            {br.count > 0 && (
                              <text
                                x={bx + barW / 2}
                                y={Math.max(12, baseY - barH - 5)}
                                textAnchor="middle"
                                fontSize={10}
                                fontWeight={700}
                                fill="#1e293b"
                                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                                opacity={isDimmed ? 0.45 : 1}
                              >
                                {br.count}
                              </text>
                            )}
                          </g>
                        );
                      })}

                      {/* Group X-Axis Label & Avg Duration */}
                      <text
                        x={cx}
                        y={baseY + 18}
                        textAnchor="middle"
                        fontSize={11.5}
                        fontWeight={700}
                        fill="#1e293b"
                      >
                        {grp.label}
                      </text>
                      <text
                        x={cx}
                        y={baseY + 34}
                        textAnchor="middle"
                        fontSize={9.5}
                        fill={grp.avgMinutes !== null ? '#255b87' : '#94a3b8'}
                        fontWeight={grp.avgMinutes !== null ? 600 : 400}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {grp.avgMinutes !== null
                          ? `เฉลี่ย ${formatAnesthesiaDuration(grp.avgMinutes)}`
                          : 'ยังไม่บันทึกเวลา'}
                      </text>
                    </g>
                  );
                }

                // Stacked mode
                const barW = Math.min(54, Math.max(32, slotW * 0.42));
                const bx = cx - barW / 2;
                let cumulativeCount = 0;

                return (
                  <g
                    key={`grp-stacked-${grp.key}`}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredGroup(grp.key)}
                    onMouseLeave={() => setHoveredGroup(null)}
                  >
                    <rect
                      x={slotLeft + 4}
                      y={padTop - 10}
                      width={slotW - 8}
                      height={plotH + 62}
                      rx={8}
                      fill={isGroupHovered ? '#f8fafc' : 'transparent'}
                    />

                    {grp.timedCases === 0 && (
                      <rect
                        x={bx}
                        y={baseY - 2}
                        width={barW}
                        height={2}
                        rx={1}
                        fill="#e2e8f0"
                      />
                    )}

                    {grp.brackets.map((br) => {
                      if (br.count <= 0) return null;
                      const segBottom = yForCount(cumulativeCount);
                      cumulativeCount += br.count;
                      const segTop = yForCount(cumulativeCount);
                      const segH = Math.max(2, segBottom - segTop);
                      const isBracketHovered = hoveredBracket === br.key;
                      const isDimmed =
                        isGroupDimmed ||
                        (hoveredBracket !== null && !isBracketHovered);

                      return (
                        <g
                          key={`${grp.key}-stack-${br.key}`}
                          onMouseEnter={() => {
                            setHoveredGroup(grp.key);
                            setHoveredBracket(br.key);
                          }}
                          onMouseLeave={() => setHoveredBracket(null)}
                        >
                          <title>{`${grp.label} · ${br.label}: ${br.count} ราย`}</title>
                          <rect
                            x={bx}
                            y={segTop}
                            width={barW}
                            height={segH}
                            rx={2}
                            fill={br.color}
                            opacity={isDimmed ? 0.35 : 1}
                            stroke="#ffffff"
                            strokeWidth={1}
                          />
                          {segH >= 15 && (
                            <text
                              x={cx}
                              y={segTop + segH / 2 + 3.5}
                              textAnchor="middle"
                              fontSize={9.5}
                              fontWeight={700}
                              fill="#1e293b"
                              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                            >
                              {br.count}
                            </text>
                          )}
                        </g>
                      );
                    })}

                    <text
                      x={cx}
                      y={Math.max(12, yForCount(grp.timedCases) - 6)}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={700}
                      fill={grp.timedCases > 0 ? '#1e293b' : '#94a3b8'}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {grp.timedCases} ราย
                    </text>

                    <text
                      x={cx}
                      y={baseY + 18}
                      textAnchor="middle"
                      fontSize={11.5}
                      fontWeight={700}
                      fill="#1e293b"
                    >
                      {grp.label}
                    </text>
                    <text
                      x={cx}
                      y={baseY + 34}
                      textAnchor="middle"
                      fontSize={9.5}
                      fill={grp.avgMinutes !== null ? '#255b87' : '#94a3b8'}
                      fontWeight={grp.avgMinutes !== null ? 600 : 400}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {grp.avgMinutes !== null
                        ? `เฉลี่ย ${formatAnesthesiaDuration(grp.avgMinutes)}`
                        : 'ยังไม่บันทึกเวลา'}
                    </text>
                  </g>
                );
              })}
            </>
          ) : (
            <>
              {/* Average Duration Mode (Minutes / Hours) */}
              {avgYTicks.map((tick, idx) => {
                const y = yForMinutes(tick);
                const isZero = idx === 0;
                const tickHrs = tick / 60;
                const tickLabel =
                  tick === 0
                    ? '0'
                    : Number.isInteger(tickHrs)
                    ? `${tickHrs} ชม.`
                    : `${tickHrs.toFixed(1)} ชม.`;
                return (
                  <g key={`dur-avg-y-${tick}`}>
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
                      {tickLabel}
                    </text>
                  </g>
                );
              })}

              {/* Overall Average Reference Line */}
              {overallAvgMinutes !== null && overallAvgMinutes <= avgYMax && (
                <g>
                  <line
                    x1={padLeft}
                    y1={yForMinutes(overallAvgMinutes)}
                    x2={padLeft + plotW}
                    y2={yForMinutes(overallAvgMinutes)}
                    stroke="#4a89b8"
                    strokeWidth={1.25}
                    strokeDasharray="5 4"
                  />
                  <text
                    x={padLeft + plotW - 2}
                    y={yForMinutes(overallAvgMinutes) - 6}
                    textAnchor="end"
                    fontSize={9.5}
                    fontWeight={700}
                    fill="#255b87"
                  >
                    เฉลี่ยรวมทุกเคส: {formatAnesthesiaDuration(overallAvgMinutes)}
                  </text>
                </g>
              )}

              {visibleGroups.map((grp, gIdx) => {
                const slotLeft = padLeft + gIdx * slotW;
                const cx = slotLeft + slotW / 2;
                const barW = Math.min(54, Math.max(30, slotW * 0.4));
                const bx = cx - barW / 2;
                const avgVal = grp.avgMinutes ?? 0;
                const barTop = yForMinutes(avgVal);
                const barH = grp.avgMinutes !== null ? Math.max(4, baseY - barTop) : 0;
                const isGroupHovered = hoveredGroup === grp.key;
                const isDimmed = hoveredGroup !== null && !isGroupHovered;

                return (
                  <g
                    key={`grp-avg-${grp.key}`}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredGroup(grp.key)}
                    onMouseLeave={() => setHoveredGroup(null)}
                  >
                    <title>
                      {grp.avgMinutes !== null
                        ? `${grp.label}: เฉลี่ย ${formatAnesthesiaDuration(grp.avgMinutes)} (${grp.avgMinutes} นาที) · ${grp.timedCases} ราย`
                        : `${grp.label}: ยังไม่มีข้อมูลเวลา`}
                    </title>
                    <rect
                      x={slotLeft + 4}
                      y={padTop - 10}
                      width={slotW - 8}
                      height={plotH + 62}
                      rx={8}
                      fill={isGroupHovered ? '#f8fafc' : 'transparent'}
                    />
                    <rect
                      x={bx}
                      y={barH > 0 ? baseY - barH : baseY - 2}
                      width={barW}
                      height={barH > 0 ? barH : 2}
                      rx={5}
                      fill={barH > 0 ? grp.accentColor : '#e2e8f0'}
                      opacity={isDimmed ? 0.4 : 1}
                    />
                    <text
                      x={cx}
                      y={Math.max(12, (barH > 0 ? baseY - barH : baseY) - 16)}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={700}
                      fill={grp.avgMinutes !== null ? '#1e293b' : '#94a3b8'}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {grp.avgMinutes !== null
                        ? formatAnesthesiaDuration(grp.avgMinutes)
                        : '-'}
                    </text>
                    {grp.avgMinutes !== null && (
                      <text
                        x={cx}
                        y={Math.max(23, (barH > 0 ? baseY - barH : baseY) - 4)}
                        textAnchor="middle"
                        fontSize={9.5}
                        fill="#64748b"
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        ({grp.avgMinutes} น.)
                      </text>
                    )}
                    <text
                      x={cx}
                      y={baseY + 18}
                      textAnchor="middle"
                      fontSize={11.5}
                      fontWeight={700}
                      fill="#1e293b"
                    >
                      {grp.label}
                    </text>
                    <text
                      x={cx}
                      y={baseY + 34}
                      textAnchor="middle"
                      fontSize={9.5}
                      fill="#64748b"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {grp.timedCases}/{grp.totalGroupCases} ราย
                    </text>
                  </g>
                );
              })}
            </>
          )}
        </svg>
      </div>

      {/* Per-Group Cards with Average Duration & 4 Duration Bracket Counts */}
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          visibleGroups.length <= 4 ? 'xl:grid-cols-4' : 'xl:grid-cols-3'
        } gap-3.5`}
      >
        {visibleGroups.map((grp) => {
          const isHovered = hoveredGroup === grp.key;
          return (
            <div
              key={`card-${grp.key}`}
              onMouseEnter={() => setHoveredGroup(grp.key)}
              onMouseLeave={() => setHoveredGroup(null)}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                isHovered
                  ? 'border-pblue-300 bg-pblue-50/25'
                  : 'border-slate-200 bg-slate-50/50'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-bold ${grp.badgeClass}`}
                  >
                    {grp.label}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {grp.timedCases}/{grp.totalGroupCases} ราย
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">{grp.subtitle}</div>

                {/* Average Duration Headline */}
                <div className="mt-2.5 pt-2 border-t border-slate-200/70">
                  {grp.avgMinutes !== null ? (
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-base font-bold font-mono tabular-nums text-[#243040]">
                        {formatAnesthesiaDuration(grp.avgMinutes)}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500">
                        เฉลี่ย {grp.avgMinutes} นาที
                      </span>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400">
                      ยังไม่มีข้อมูลเวลาระงับความรู้สึก
                    </div>
                  )}
                  {grp.minMinutes !== null && grp.maxMinutes !== null && (
                    <div className="text-[10.5px] font-mono tabular-nums text-slate-500 mt-0.5">
                      ช่วง: {formatAnesthesiaDuration(grp.minMinutes)} –{' '}
                      {formatAnesthesiaDuration(grp.maxMinutes)}
                    </div>
                  )}
                </div>
              </div>

              {/* 4 Duration Brackets Breakdown */}
              <div className="space-y-1.5 pt-1 border-t border-slate-200/70">
                {grp.brackets.map((br) => {
                  const pct = grp.timedCases > 0 ? (br.count / grp.timedCases) * 100 : 0;
                  return (
                    <div
                      key={`${grp.key}-card-br-${br.key}`}
                      className="space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="inline-flex items-center gap-1.5 text-slate-700">
                          <span
                            className="w-2 h-2 rounded-xs shrink-0"
                            style={{ backgroundColor: br.color }}
                          />
                          <span>{br.label}</span>
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {br.count} ราย
                          {grp.timedCases > 0 && br.count > 0 && (
                            <span className="font-normal text-slate-500 ml-1">
                              ({pct.toFixed(0)}%)
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="h-1 bg-slate-200/70 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.min(100, pct)}%`,
                            backgroundColor: br.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Exact Cross-Tab Summary Table */}
      <div className="overflow-x-auto border-t border-slate-100 pt-3">
        <table className="w-full text-xs text-left">
          <thead>
            <tr className="text-slate-500 border-b border-pborder">
              <th className="py-1.5 pr-3 font-semibold whitespace-nowrap">
                เทคนิคระงับความรู้สึก
              </th>
              <th className="py-1.5 px-2.5 font-semibold text-right whitespace-nowrap">
                จำนวน (บันทึกเวลา/ทั้งหมด)
              </th>
              <th className="py-1.5 px-2.5 font-semibold text-right whitespace-nowrap text-pblue-800">
                เวลาเฉลี่ย
              </th>
              {ANESTHESIA_DURATION_BRACKETS.map((br) => (
                <th
                  key={`th-${br.key}`}
                  className="py-1.5 px-2.5 font-semibold text-right whitespace-nowrap"
                >
                  <span className="inline-flex items-center justify-end gap-1">
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: br.color }}
                    />
                    <span>{br.shortLabel}</span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
            {visibleGroups.map((grp) => (
              <tr
                key={`row-${grp.key}`}
                onMouseEnter={() => setHoveredGroup(grp.key)}
                onMouseLeave={() => setHoveredGroup(null)}
                className={`transition-colors ${
                  hoveredGroup === grp.key ? 'bg-pblue-50/50' : 'hover:bg-slate-50'
                }`}
              >
                <td className="py-2 pr-3 font-sans font-semibold text-[#243040] whitespace-nowrap">
                  {grp.label}
                  <span className="block text-[10.5px] font-normal text-slate-500">
                    {grp.subtitle}
                  </span>
                </td>
                <td className="py-2 px-2.5 text-right whitespace-nowrap text-slate-800">
                  <strong>{grp.timedCases}</strong>
                  <span className="text-slate-400">/{grp.totalGroupCases} ราย</span>
                </td>
                <td className="py-2 px-2.5 text-right whitespace-nowrap font-semibold text-pblue-800">
                  {grp.avgMinutes !== null
                    ? `${formatAnesthesiaDuration(grp.avgMinutes)} (${grp.avgMinutes} น.)`
                    : '-'}
                </td>
                {grp.brackets.map((br) => (
                  <td
                    key={`cell-${grp.key}-${br.key}`}
                    className={`py-2 px-2.5 text-right whitespace-nowrap ${
                      br.count > 0 ? 'font-semibold text-[#243040]' : 'text-slate-400'
                    }`}
                  >
                    {br.count} ราย
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-300 bg-slate-50/70 font-mono tabular-nums font-semibold text-[#243040]">
              <td className="py-2 pr-3 font-sans">รวมทั้ง 4 กลุ่ม</td>
              <td className="py-2 px-2.5 text-right whitespace-nowrap">
                {scopeSummary.timedCases}
                <span className="font-normal text-slate-500">
                  /{scopeSummary.totalGroupCases} ราย
                </span>
              </td>
              <td className="py-2 px-2.5 text-right whitespace-nowrap text-pblue-800">
                {scopeSummary.avgMinutes !== null
                  ? `${formatAnesthesiaDuration(scopeSummary.avgMinutes)} (${scopeSummary.avgMinutes} น.)`
                  : '-'}
              </td>
              {ANESTHESIA_DURATION_BRACKETS.map((br) => (
                <td key={`ft-${br.key}`} className="py-2 px-2.5 text-right whitespace-nowrap">
                  {scopeSummary.bracketTotals[br.key]} ราย
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

export interface MonthlyDashboardSummaryRow {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  yearCe: string;
  total: number;
  electiveCount: number;
  emergencyCount: number;
  preOpVisited: number;
  preOpPct: number;
  postOpDone: number;
  postOpTarget: number;
  postOpPct: number;
  highRiskAsa: number;
  difficultAirway: number;
  complications: number;
  postponed: number;
  cancelledCount: number;
  timedCases: number;
  avgAnesthesiaMinutes: number | null;
}

interface MonthlyDashboardSummaryChartProps {
  rows: MonthlyDashboardSummaryRow[];
  activeMonth: string;
  onSelectMonth: (monthKey: string) => void;
}

export function MonthlyDashboardSummaryChart({
  rows,
  activeMonth,
  onSelectMonth,
}: MonthlyDashboardSummaryChartProps) {
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [chartMetric, setChartMetric] = useState<'volume' | 'visits' | 'clinical' | 'cancelled'>('volume');
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);

  const availableYears = useMemo(() => {
    const years = Array.from(
      new Set(rows.map((r) => r.yearCe).filter((y) => Boolean(y))),
    ).sort((a, b) => b.localeCompare(a));
    return years;
  }, [rows]);

  const datedRows = useMemo(() => {
    const filteredByYear =
      selectedYear === 'ALL'
        ? rows.filter((r) => r.monthKey !== 'UNDATED')
        : rows.filter((r) => r.yearCe === selectedYear);
    return filteredByYear;
  }, [rows, selectedYear]);

  const undatedRow = useMemo(
    () => rows.find((r) => r.monthKey === 'UNDATED') ?? null,
    [rows],
  );

  // Table shows newest months first (descending) for fast reading, chart shows chronological ascending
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

  const totals = useMemo(() => {
    let total = 0;
    let electiveCount = 0;
    let emergencyCount = 0;
    let preOpVisited = 0;
    let postOpDone = 0;
    let postOpTarget = 0;
    let highRiskAsa = 0;
    let difficultAirway = 0;
    let complications = 0;
    let postponed = 0;
    let cancelledCount = 0;
    let timedCases = 0;
    let weightedDuration = 0;

    tableRows.forEach((r) => {
      total += r.total;
      electiveCount += r.electiveCount;
      emergencyCount += r.emergencyCount;
      preOpVisited += r.preOpVisited;
      postOpDone += r.postOpDone;
      postOpTarget += r.postOpTarget;
      highRiskAsa += r.highRiskAsa;
      difficultAirway += r.difficultAirway;
      complications += r.complications;
      postponed += r.postponed;
      cancelledCount += r.cancelledCount;
      if (r.avgAnesthesiaMinutes !== null && r.timedCases > 0) {
        timedCases += r.timedCases;
        weightedDuration += r.avgAnesthesiaMinutes * r.timedCases;
      }
    });

    return {
      total,
      electiveCount,
      emergencyCount,
      preOpVisited,
      preOpPct: total > 0 ? Math.round((preOpVisited / total) * 1000) / 10 : 0,
      postOpDone,
      postOpTarget,
      postOpPct: postOpTarget > 0 ? Math.round((postOpDone / postOpTarget) * 1000) / 10 : 0,
      highRiskAsa,
      difficultAirway,
      complications,
      postponed,
      cancelledCount,
      timedCases,
      avgAnesthesiaMinutes:
        timedCases > 0 ? Math.round(weightedDuration / timedCases) : null,
    };
  }, [tableRows]);

  const activePoint = useMemo(() => {
    const targetKey = hoveredMonth ?? (activeMonth !== 'ALL' ? activeMonth : null);
    if (!targetKey) return null;
    return rows.find((r) => r.monthKey === targetKey) ?? null;
  }, [hoveredMonth, activeMonth, rows]);

  const rawMaxCount = Math.max(
    1,
    ...(chartMetric === 'volume'
      ? chartRows.map((r) => Math.max(r.electiveCount, r.emergencyCount))
      : chartMetric === 'cancelled'
      ? chartRows.map((r) => r.cancelledCount)
      : chartRows.map((r) => Math.max(r.highRiskAsa, r.complications, r.postponed))),
  );
  const { max: countYMax, ticks: countYTicks } = getIntegerChartAxis(rawMaxCount);
  const pctYTicks = [0, 25, 50, 75, 100];

  const chartHeight = 236;
  const padTop = 30;
  const padRight = 18;
  const padBottom = 50;
  const padLeft = 42;
  const plotH = chartHeight - padTop - padBottom;
  const baseY = padTop + plotH;
  const slotW = Math.max(78, Math.min(118, Math.floor(680 / Math.max(1, chartRows.length))));
  const chartWidth = Math.max(520, padLeft + padRight + chartRows.length * slotW);
  const plotW = chartWidth - padLeft - padRight;

  const yForCount = (v: number) => padTop + plotH * (1 - Math.max(0, v) / countYMax);
  const yForPct = (pct: number) =>
    padTop + plotH * (1 - Math.max(0, Math.min(100, pct)) / 100);

  return (
    <div className="space-y-4">
      {/* Controls & Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="no-print flex flex-wrap items-center gap-2">
          {availableYears.length > 1 && (
            <label className="inline-flex items-center gap-1.5 text-xs">
              <span className="text-slate-500 font-medium">ปี:</span>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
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

          <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setChartMetric('volume')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                chartMetric === 'volume'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              จำนวนผู้ป่วย (Elective / E)
            </button>
            <button
              type="button"
              onClick={() => setChartMetric('visits')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                chartMetric === 'visits'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              อัตราเยี่ยม Pre / Post-op (%)
            </button>
            <button
              type="button"
              onClick={() => setChartMetric('clinical')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                chartMetric === 'clinical'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              เสี่ยงสูง · แทรกซ้อน · เลื่อนผ่าตัด
            </button>
            <button
              type="button"
              onClick={() => setChartMetric('cancelled')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                chartMetric === 'cancelled'
                  ? 'bg-white text-rose-800 shadow-xs'
                  : 'text-slate-600 hover:text-rose-800'
              }`}
            >
              ยอดยกเลิกผ่าตัด ({totals.cancelledCount})
            </button>
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          {chartMetric === 'volume' && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#72b1e4] inline-block" />
                <span>Elective</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#c98392] inline-block" />
                <span>Emergency (E)</span>
              </span>
            </>
          )}
          {chartMetric === 'visits' && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#72b1e4] inline-block" />
                <span>เยี่ยม Pre-op (%)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#75c69f] inline-block" />
                <span>เยี่ยม Post-op (%)</span>
              </span>
            </>
          )}
          {chartMetric === 'clinical' && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#e4be5b] inline-block" />
                <span>ASA III–VI</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#c98392] inline-block" />
                <span>แทรกซ้อน</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#e898ba] inline-block" />
                <span>เลื่อนผ่าตัด</span>
              </span>
            </>
          )}
          {chartMetric === 'cancelled' && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#e11d48] inline-block" />
              <span>ยอดยกเลิกผ่าตัดรายเดือน (ราย · ไม่รวมในหัตถการ)</span>
            </span>
          )}
        </div>
      </div>

      {/* Hover / Active Month Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50/75 border border-slate-200/80 rounded-lg px-3 py-2">
        {activePoint ? (
          <div className="flex flex-wrap items-center gap-2.5 font-mono tabular-nums text-slate-700">
            <strong className="font-sans text-[#243040]">{activePoint.fullLabel}:</strong>
            <span>
              รวม <strong className="text-[#243040]">{activePoint.total}</strong> ราย
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-pblue-800">
              Elective {activePoint.electiveCount} / E {activePoint.emergencyCount}
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span>
              Pre-op{' '}
              <strong className="text-pblue-800">
                {activePoint.preOpVisited}/{activePoint.total} ({activePoint.preOpPct.toFixed(1)}%)
              </strong>
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span>
              Post-op{' '}
              <strong className="text-pgreen-800">
                {activePoint.postOpDone}/{activePoint.postOpTarget} ({activePoint.postOpPct.toFixed(1)}%)
              </strong>
            </span>
            {activePoint.cancelledCount > 0 && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="text-rose-700 font-semibold">
                  ยกเลิกผ่าตัด {activePoint.cancelledCount} ราย (ไม่นับในหัตถการ)
                </span>
              </>
            )}
            {activePoint.avgAnesthesiaMinutes !== null && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span>
                  เฉลี่ย {formatAnesthesiaDuration(activePoint.avgAnesthesiaMinutes)}
                </span>
              </>
            )}
          </div>
        ) : (
          <div className="text-slate-500">
            คลิกแท่งกราฟหรือแถวเดือนด้านล่าง เพื่อกรองดูข้อมูลทั้งแดชบอร์ดเฉพาะเดือนนั้น (เคสยกเลิกผ่าตัดแสดงแยกเป็นยอดยกเลิกเท่านั้น)
          </div>
        )}

        {activeMonth !== 'ALL' && (
          <button
            type="button"
            onClick={() => onSelectMonth('ALL')}
            className="no-print text-[11px] font-medium text-pblue-800 hover:underline whitespace-nowrap shrink-0"
          >
            แสดงทุกเดือน
          </button>
        )}
      </div>

      {/* Monthly SVG Column Chart */}
      {chartRows.length > 0 && (
        <div className="overflow-x-auto pb-1">
          <svg
            viewBox={`0 0 ${chartWidth} ${chartHeight}`}
            className="w-full h-auto min-w-[460px] max-h-[250px] select-none"
            role="img"
            aria-label="กราฟสรุปข้อมูลแดชบอร์ดรายเดือน"
          >
            {(chartMetric === 'visits' ? pctYTicks : countYTicks).map((tick, idx) => {
              const y = chartMetric === 'visits' ? yForPct(tick) : yForCount(tick);
              const isZero = idx === 0;
              return (
                <g key={`mo-y-${tick}`}>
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
                    x={padLeft - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize={10}
                    fill="#64748b"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {chartMetric === 'visits' ? `${tick}%` : tick}
                  </text>
                </g>
              );
            })}

            {chartMetric === 'visits' && (
              <line
                x1={padLeft}
                y1={yForPct(100)}
                x2={padLeft + plotW}
                y2={yForPct(100)}
                stroke="#c98392"
                strokeWidth={1.2}
                strokeDasharray="5 4"
              />
            )}

            {chartRows.map((row, idx) => {
              const slotStart =
                padLeft +
                (plotW - chartRows.length * slotW) / 2 +
                idx * slotW;
              const cx = slotStart + slotW / 2;
              const isSelected = activeMonth === row.monthKey;
              const isHovered = hoveredMonth === row.monthKey;
              const isDimmed = hoveredMonth !== null && !isHovered;

              const series =
                chartMetric === 'volume'
                  ? [
                      {
                        key: 'elective',
                        val: row.electiveCount,
                        yTop: yForCount(row.electiveCount),
                        color: '#72b1e4',
                        textColor: '#255b87',
                        text: String(row.electiveCount),
                      },
                      {
                        key: 'emergency',
                        val: row.emergencyCount,
                        yTop: yForCount(row.emergencyCount),
                        color: '#c98392',
                        textColor: '#7f3849',
                        text: String(row.emergencyCount),
                      },
                    ]
                  : chartMetric === 'visits'
                  ? [
                      {
                        key: 'pre',
                        val: row.preOpPct,
                        yTop: yForPct(row.preOpPct),
                        color: '#72b1e4',
                        textColor: '#255b87',
                        text: formatPctCompact(row.preOpPct),
                      },
                      {
                        key: 'post',
                        val: row.postOpPct,
                        yTop: yForPct(row.postOpPct),
                        color: '#75c69f',
                        textColor: '#23684c',
                        text: formatPctCompact(row.postOpPct),
                      },
                    ]
                  : chartMetric === 'cancelled'
                  ? [
                      {
                        key: 'cancelled',
                        val: row.cancelledCount,
                        yTop: yForCount(row.cancelledCount),
                        color: '#e11d48',
                        textColor: '#9f1239',
                        text: String(row.cancelledCount),
                      },
                    ]
                  : [
                      {
                        key: 'asa',
                        val: row.highRiskAsa,
                        yTop: yForCount(row.highRiskAsa),
                        color: '#e4be5b',
                        textColor: '#785a12',
                        text: String(row.highRiskAsa),
                      },
                      {
                        key: 'comp',
                        val: row.complications,
                        yTop: yForCount(row.complications),
                        color: '#c98392',
                        textColor: '#7f3849',
                        text: String(row.complications),
                      },
                      {
                        key: 'postpone',
                        val: row.postponed,
                        yTop: yForCount(row.postponed),
                        color: '#e898ba',
                        textColor: '#883b5f',
                        text: String(row.postponed),
                      },
                    ];

              const barGap = 4;
              const barW =
                series.length === 1
                  ? Math.min(34, Math.max(20, Math.floor((slotW - 26) / 1.5)))
                  : series.length === 3
                  ? Math.min(18, Math.max(11, Math.floor((slotW - 22) / 3)))
                  : Math.min(24, Math.max(14, Math.floor((slotW - 24) / 2)));
              const totalBarsW = barW * series.length + barGap * (series.length - 1);
              const startX = cx - totalBarsW / 2;

              return (
                <g
                  key={`mo-col-${row.monthKey}`}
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
                    {`${row.fullLabel}: ${row.total} ราย (Elective ${row.electiveCount} · Emergency ${row.emergencyCount}) · Pre-op ${row.preOpVisited}/${row.total} (${row.preOpPct.toFixed(1)}%) · Post-op ${row.postOpDone}/${row.postOpTarget} (${row.postOpPct.toFixed(1)}%)${row.cancelledCount > 0 ? ` · ยกเลิกผ่าตัด ${row.cancelledCount} ราย` : ''}`}
                  </title>

                  <rect
                    x={slotStart + 3}
                    y={padTop - 8}
                    width={slotW - 6}
                    height={plotH + 54}
                    rx={8}
                    fill={isSelected ? '#eff6ff' : isHovered ? '#f8fafc' : 'transparent'}
                    stroke={isSelected ? '#9bcbf0' : 'transparent'}
                    strokeWidth={1}
                  />

                  {series.map((s, sIdx) => {
                    const bx = startX + sIdx * (barW + barGap);
                    const bH = s.val > 0 ? Math.max(3, baseY - s.yTop) : 0;
                    return (
                      <g key={`${row.monthKey}-${s.key}`}>
                        <rect
                          x={bx}
                          y={bH > 0 ? baseY - bH : baseY - 2}
                          width={barW}
                          height={bH > 0 ? bH : 2}
                          rx={3.5}
                          fill={bH > 0 ? s.color : '#e2e8f0'}
                          opacity={isDimmed ? 0.45 : 1}
                        />
                        {(s.val > 0 || chartMetric === 'visits' || chartMetric === 'cancelled') && (
                          <text
                            x={bx + barW / 2}
                            y={Math.max(12, (bH > 0 ? baseY - bH : baseY) - 5)}
                            textAnchor="middle"
                            fontSize={9.5}
                            fontWeight={700}
                            fill={s.val > 0 ? s.textColor : '#94a3b8'}
                            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                            opacity={isDimmed ? 0.5 : 1}
                          >
                            {s.text}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  <text
                    x={cx}
                    y={baseY + 18}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={isSelected ? 700 : 600}
                    fill={isSelected ? '#255b87' : '#1e293b'}
                  >
                    {row.shortLabel}
                  </text>
                  <text
                    x={cx}
                    y={baseY + 33}
                    textAnchor="middle"
                    fontSize={9.5}
                    fill={chartMetric === 'cancelled' && row.cancelledCount > 0 ? '#be123c' : '#64748b'}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {chartMetric === 'cancelled'
                      ? `(${row.cancelledCount} ยกเลิก)`
                      : `(${row.total} ราย)`}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {/* Monthly Summary Table */}
      <div className="overflow-x-auto border-t border-slate-100 pt-3">
        <table className="w-full text-xs text-left">
          <thead>
            <tr className="text-slate-500 border-b border-pborder">
              <th className="py-1.5 pr-3 font-semibold whitespace-nowrap">เดือน / ปี</th>
              <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">ทั้งหมด</th>
              <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">
                Elective / E
              </th>
              <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pblue-800">
                เยี่ยม Pre-op
              </th>
              <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-pgreen-800">
                เยี่ยม Post-op
              </th>
              <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">ASA III–VI</th>
              <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">Airway</th>
              <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">แทรกซ้อน</th>
              <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap">เลื่อนผ่าตัด</th>
              <th className="py-1.5 px-2 font-semibold text-right whitespace-nowrap text-rose-700">
                ยกเลิกผ่าตัด
              </th>
              <th className="py-1.5 pl-2 font-semibold text-right whitespace-nowrap">
                เวลาระงับฯ เฉลี่ย
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-pborder/60 font-mono tabular-nums">
            {tableRows.map((row) => {
              const isSelected = activeMonth === row.monthKey;
              const isHovered = hoveredMonth === row.monthKey;
              return (
                <tr
                  key={`mo-row-${row.monthKey}`}
                  onClick={() => onSelectMonth(isSelected ? 'ALL' : row.monthKey)}
                  onMouseEnter={() => setHoveredMonth(row.monthKey)}
                  onMouseLeave={() => setHoveredMonth(null)}
                  className={`cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-pblue-50 text-pblue-900'
                      : isHovered
                      ? 'bg-slate-50'
                      : 'hover:bg-slate-50/70'
                  }`}
                >
                  <td className="py-2 pr-3 font-sans font-semibold text-[#243040] whitespace-nowrap">
                    <span>{row.fullLabel}</span>
                    {isSelected && (
                      <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded bg-pblue-100 text-[10px] font-semibold text-pblue-800">
                        กำลังดู
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-2 text-right font-bold text-[#243040] whitespace-nowrap">
                    {row.total} ราย
                  </td>
                  <td className="py-2 px-2 text-right whitespace-nowrap">
                    <span className="text-pblue-800">{row.electiveCount}</span>
                    <span className="text-slate-400"> / </span>
                    <span className="text-prose-800">{row.emergencyCount}</span>
                  </td>
                  <td className="py-2 px-2 text-right whitespace-nowrap">
                    <span className="text-slate-600">
                      {row.preOpVisited}/{row.total}
                    </span>{' '}
                    <strong className="text-pblue-800">({row.preOpPct.toFixed(0)}%)</strong>
                  </td>
                  <td className="py-2 px-2 text-right whitespace-nowrap">
                    <span className="text-slate-600">
                      {row.postOpDone}/{row.postOpTarget}
                    </span>{' '}
                    <strong className="text-pgreen-800">({row.postOpPct.toFixed(0)}%)</strong>
                  </td>
                  <td className="py-2 px-2 text-right whitespace-nowrap text-slate-700">
                    {row.highRiskAsa}
                  </td>
                  <td className="py-2 px-2 text-right whitespace-nowrap text-slate-700">
                    {row.difficultAirway}
                  </td>
                  <td
                    className={`py-2 px-2 text-right whitespace-nowrap ${
                      row.complications > 0 ? 'font-semibold text-prose-700' : 'text-slate-400'
                    }`}
                  >
                    {row.complications}
                  </td>
                  <td
                    className={`py-2 px-2 text-right whitespace-nowrap ${
                      row.postponed > 0 ? 'font-semibold text-pyellow-800' : 'text-slate-400'
                    }`}
                  >
                    {row.postponed}
                  </td>
                  <td
                    className={`py-2 px-2 text-right whitespace-nowrap ${
                      row.cancelledCount > 0 ? 'font-semibold text-rose-700' : 'text-slate-400'
                    }`}
                  >
                    {row.cancelledCount}
                  </td>
                  <td className="py-2 pl-2 text-right whitespace-nowrap text-slate-700">
                    {row.avgAnesthesiaMinutes !== null
                      ? formatAnesthesiaDuration(row.avgAnesthesiaMinutes)
                      : '-'}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-300 bg-slate-50/80 font-mono tabular-nums font-semibold text-[#243040]">
              <td className="py-2 pr-3 font-sans">
                รวมทั้งหมด ({tableRows.length} เดือน)
              </td>
              <td className="py-2 px-2 text-right whitespace-nowrap">{totals.total} ราย</td>
              <td className="py-2 px-2 text-right whitespace-nowrap">
                <span className="text-pblue-800">{totals.electiveCount}</span>
                <span className="text-slate-400"> / </span>
                <span className="text-prose-800">{totals.emergencyCount}</span>
              </td>
              <td className="py-2 px-2 text-right whitespace-nowrap">
                <span>
                  {totals.preOpVisited}/{totals.total}
                </span>{' '}
                <strong className="text-pblue-800">({totals.preOpPct.toFixed(0)}%)</strong>
              </td>
              <td className="py-2 px-2 text-right whitespace-nowrap">
                <span>
                  {totals.postOpDone}/{totals.postOpTarget}
                </span>{' '}
                <strong className="text-pgreen-800">({totals.postOpPct.toFixed(0)}%)</strong>
              </td>
              <td className="py-2 px-2 text-right whitespace-nowrap">{totals.highRiskAsa}</td>
              <td className="py-2 px-2 text-right whitespace-nowrap">{totals.difficultAirway}</td>
              <td className="py-2 px-2 text-right whitespace-nowrap">{totals.complications}</td>
              <td className="py-2 px-2 text-right whitespace-nowrap">{totals.postponed}</td>
              <td className="py-2 px-2 text-right whitespace-nowrap text-rose-700">
                {totals.cancelledCount}
              </td>
              <td className="py-2 pl-2 text-right whitespace-nowrap">
                {totals.avgAnesthesiaMinutes !== null
                  ? formatAnesthesiaDuration(totals.avgAnesthesiaMinutes)
                  : '-'}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}




