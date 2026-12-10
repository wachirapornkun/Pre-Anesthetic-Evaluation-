export interface ThaiPublicHolidayEntry {
  dateIso: string; // YYYY-MM-DD (CE)
  day: number;
  name: string;
}

export interface ThaiOfficialMonthWorkdaysInfo {
  monthKey: string;
  calendarDays: number;
  weekdaysCount: number;
  weekdayHolidays: ThaiPublicHolidayEntry[];
  allHolidaysInMonth: ThaiPublicHolidayEntry[];
  officialWorkdays: number;
}

/**
 * Explicit Official Thai Government Holidays (วันหยุดราชการไทย)
 * Includes Cabinet special holidays & substitution holidays; excludes May 1 (Labour Day, private sector only).
 */
const EXPLICIT_GOV_HOLIDAYS_BY_YEAR: Record<number, Record<string, string>> = {
  2024: {
    '2024-01-01': 'วันขึ้นปีใหม่',
    '2024-02-26': 'ชดเชยวันมาฆบูชา (24 ก.พ.)',
    '2024-04-08': 'ชดเชยวันจักรี (6 เม.ย.)',
    '2024-04-12': 'วันหยุดราชการกรณีพิเศษ (มติ ครม.)',
    '2024-04-15': 'วันสงกรานต์',
    '2024-04-16': 'ชดเชยวันสงกรานต์',
    '2024-05-06': 'ชดเชยวันฉัตรมงคล (4 พ.ค.)',
    '2024-05-10': 'วันพืชมงคล',
    '2024-05-22': 'วันวิสาขบูชา',
    '2024-06-03': 'วันเฉลิมฯ พระบรมราชินี',
    '2024-07-22': 'ชดเชยวันเข้าพรรษา (21 ก.ค.)',
    '2024-07-29': 'ชดเชยวันเฉลิมฯ ร.10 (28 ก.ค.)',
    '2024-08-12': 'วันแม่แห่งชาติ',
    '2024-10-14': 'ชดเชยวันนวมินทรมหาราช (13 ต.ค.)',
    '2024-10-23': 'วันปิยมหาราช',
    '2024-12-05': 'วันพ่อแห่งชาติ / วันชาติ',
    '2024-12-10': 'วันรัฐธรรมนูญ',
    '2024-12-30': 'วันหยุดราชการกรณีพิเศษ (มติ ครม.)',
    '2024-12-31': 'วันสิ้นปี',
  },
  2025: {
    '2025-01-01': 'วันขึ้นปีใหม่',
    '2025-02-12': 'วันมาฆบูชา',
    '2025-04-07': 'ชดเชยวันจักรี (6 เม.ย.)',
    '2025-04-14': 'วันสงกรานต์',
    '2025-04-15': 'วันสงกรานต์',
    '2025-04-16': 'ชดเชยวันสงกรานต์',
    '2025-05-05': 'ชดเชยวันฉัตรมงคล (4 พ.ค.)',
    '2025-05-09': 'วันพืชมงคล',
    '2025-05-12': 'ชดเชยวันวิสาขบูชา (11 พ.ค.)',
    '2025-06-02': 'วันหยุดราชการกรณีพิเศษ (มติ ครม.)',
    '2025-06-03': 'วันเฉลิมฯ พระบรมราชินี',
    '2025-07-10': 'วันอาสาฬหบูชา',
    '2025-07-11': 'วันเข้าพรรษา',
    '2025-07-28': 'วันเฉลิมฯ ร.10',
    '2025-08-11': 'วันหยุดราชการกรณีพิเศษ (มติ ครม.)',
    '2025-08-12': 'วันแม่แห่งชาติ',
    '2025-10-13': 'วันนวมินทรมหาราช',
    '2025-10-23': 'วันปิยมหาราช',
    '2025-12-05': 'วันพ่อแห่งชาติ / วันชาติ',
    '2025-12-10': 'วันรัฐธรรมนูญ',
    '2025-12-31': 'วันสิ้นปี',
  },
  2026: {
    '2026-01-01': 'วันขึ้นปีใหม่',
    '2026-01-02': 'วันหยุดราชการกรณีพิเศษ (มติ ครม.)',
    '2026-03-03': 'วันมาฆบูชา',
    '2026-04-06': 'วันจักรี',
    '2026-04-13': 'วันสงกรานต์',
    '2026-04-14': 'วันสงกรานต์',
    '2026-04-15': 'วันสงกรานต์',
    '2026-05-04': 'วันฉัตรมงคล',
    '2026-05-13': 'วันพืชมงคล',
    '2026-06-01': 'ชดเชยวันวิสาขบูชา (31 พ.ค.)',
    '2026-06-03': 'วันเฉลิมฯ พระบรมราชินี',
    '2026-07-28': 'วันเฉลิมฯ ร.10',
    '2026-07-29': 'วันอาสาฬหบูชา',
    '2026-07-30': 'วันเข้าพรรษา',
    '2026-08-12': 'วันแม่แห่งชาติ',
    '2026-10-13': 'วันนวมินทรมหาราช',
    '2026-10-23': 'วันปิยมหาราช',
    '2026-12-07': 'ชดเชยวันพ่อแห่งชาติ (5 ธ.ค.)',
    '2026-12-10': 'วันรัฐธรรมนูญ',
    '2026-12-16': 'วันหยุดราชการกรณีพิเศษ (พระราชพิธีถวายพระเพลิงฯ)',
    '2026-12-31': 'วันสิ้นปี',
  },
  2027: {
    '2027-01-01': 'วันขึ้นปีใหม่',
    '2027-02-22': 'ชดเชยวันมาฆบูชา (21 ก.พ.)',
    '2027-04-06': 'วันจักรี',
    '2027-04-13': 'วันสงกรานต์',
    '2027-04-14': 'วันสงกรานต์',
    '2027-04-15': 'วันสงกรานต์',
    '2027-05-04': 'วันฉัตรมงคล',
    '2027-05-20': 'วันวิสาขบูชา',
    '2027-06-03': 'วันเฉลิมฯ พระบรมราชินี',
    '2027-07-19': 'วันเข้าพรรษา / ชดเชยวันอาสาฬหบูชา (18 ก.ค.)',
    '2027-07-28': 'วันเฉลิมฯ ร.10',
    '2027-08-12': 'วันแม่แห่งชาติ',
    '2027-10-13': 'วันนวมินทรมหาราช',
    '2027-10-25': 'ชดเชยวันปิยมหาราช (23 ต.ค.)',
    '2027-12-06': 'ชดเชยวันพ่อแห่งชาติ (5 ธ.ค.)',
    '2027-12-10': 'วันรัฐธรรมนูญ',
    '2027-12-31': 'วันสิ้นปี',
  },
};

const FIXED_ANNUAL_GOV_HOLIDAYS: Array<{ month: number; day: number; name: string }> = [
  { month: 1, day: 1, name: 'วันขึ้นปีใหม่' },
  { month: 4, day: 6, name: 'วันจักรี' },
  { month: 4, day: 13, name: 'วันสงกรานต์' },
  { month: 4, day: 14, name: 'วันสงกรานต์' },
  { month: 4, day: 15, name: 'วันสงกรานต์' },
  { month: 5, day: 4, name: 'วันฉัตรมงคล' },
  { month: 6, day: 3, name: 'วันเฉลิมฯ พระบรมราชินี' },
  { month: 7, day: 28, name: 'วันเฉลิมฯ ร.10' },
  { month: 8, day: 12, name: 'วันแม่แห่งชาติ' },
  { month: 10, day: 13, name: 'วันนวมินทรมหาราช' },
  { month: 10, day: 23, name: 'วันปิยมหาราช' },
  { month: 12, day: 5, name: 'วันพ่อแห่งชาติ / วันชาติ' },
  { month: 12, day: 10, name: 'วันรัฐธรรมนูญ' },
  { month: 12, day: 31, name: 'วันสิ้นปี' },
];

function toIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function buildFallbackHolidaysForYear(yearCe: number): Record<string, string> {
  const map: Record<string, string> = {};
  const addWithSubstitution = (month: number, day: number, name: string) => {
    const dt = new Date(yearCe, month - 1, day);
    const dow = dt.getDay();
    if (dow !== 0 && dow !== 6) {
      const iso = toIsoDate(yearCe, month, day);
      if (!map[iso]) map[iso] = name;
      return;
    }
    // Find next Monday (or next available weekday if Monday is already a holiday)
    const sub = new Date(dt);
    while (sub.getDay() === 0 || sub.getDay() === 6 || map[toIsoDate(sub.getFullYear(), sub.getMonth() + 1, sub.getDate())]) {
      sub.setDate(sub.getDate() + 1);
    }
    const subIso = toIsoDate(sub.getFullYear(), sub.getMonth() + 1, sub.getDate());
    map[subIso] = `ชดเชย${name}`;
  };

  for (const h of FIXED_ANNUAL_GOV_HOLIDAYS) {
    addWithSubstitution(h.month, h.day, h.name);
  }
  return map;
}

export function getGovHolidaysMapForYear(yearCe: number): Record<string, string> {
  if (EXPLICIT_GOV_HOLIDAYS_BY_YEAR[yearCe]) {
    return EXPLICIT_GOV_HOLIDAYS_BY_YEAR[yearCe];
  }
  return buildFallbackHolidaysForYear(yearCe);
}

/**
 * Calculates Thai official government working days in a month (Mon–Fri minus Thai government holidays & substitutions).
 */
export function getThaiOfficialMonthWorkdays(monthKey: string): ThaiOfficialMonthWorkdaysInfo | null {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return null;
  const yearCe = Number(m[1]);
  const monthNum = Number(m[2]);
  if (!Number.isFinite(yearCe) || !Number.isFinite(monthNum) || monthNum < 1 || monthNum > 12) {
    return null;
  }

  const calendarDays = new Date(yearCe, monthNum, 0).getDate();
  const yearHolidays = getGovHolidaysMapForYear(yearCe);

  let weekdaysCount = 0;
  const weekdayHolidays: ThaiPublicHolidayEntry[] = [];
  const allHolidaysInMonth: ThaiPublicHolidayEntry[] = [];

  for (let d = 1; d <= calendarDays; d += 1) {
    const dt = new Date(yearCe, monthNum - 1, d);
    const dow = dt.getDay();
    const isWeekday = dow !== 0 && dow !== 6;
    const iso = toIsoDate(yearCe, monthNum, d);
    const holidayName = yearHolidays[iso];

    if (isWeekday) {
      weekdaysCount += 1;
    }
    if (holidayName) {
      const entry: ThaiPublicHolidayEntry = {
        dateIso: iso,
        day: d,
        name: holidayName,
      };
      allHolidaysInMonth.push(entry);
      if (isWeekday) {
        weekdayHolidays.push(entry);
      }
    }
  }

  return {
    monthKey,
    calendarDays,
    weekdaysCount,
    weekdayHolidays,
    allHolidaysInMonth,
    officialWorkdays: Math.max(1, weekdaysCount - weekdayHolidays.length),
  };
}
