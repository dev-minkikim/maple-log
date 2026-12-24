import type { HuntingLog, UserSettings } from '../types/maple';

const EOK = 100_000_000; // 억
const MAN = 10_000; // 만
const JO = 1_000_000_000_000; // 조

const numberFmt = new Intl.NumberFormat('ko-KR');

/** 1234567 → "1,234,567" */
export function formatNumber(value: number, maxFractionDigits = 0): string {
  if (!Number.isFinite(value)) return '0';
  return value.toLocaleString('ko-KR', { maximumFractionDigits: maxFractionDigits });
}

/**
 * 메소를 억/만 단위로 읽기 쉽게 포맷한다. (만 미만 버림)
 *   12_3456_7890 → "12억 3,456만"
 *   5_0000_0000  → "5억"
 *   3_4567       → "3만"
 *   9_999        → "9,999"
 */
export function formatMeso(value: number, withUnit = false): string {
  if (!Number.isFinite(value) || value === 0) return withUnit ? '0 메소' : '0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.floor(Math.abs(value));
  let text: string;
  if (abs < MAN) {
    text = numberFmt.format(abs);
  } else {
    const eok = Math.floor(abs / EOK);
    const man = Math.floor((abs % EOK) / MAN);
    const parts: string[] = [];
    if (eok > 0) parts.push(`${numberFmt.format(eok)}억`);
    if (man > 0) parts.push(`${numberFmt.format(man)}만`);
    text = parts.join(' ');
  }
  return `${sign}${text}${withUnit ? ' 메소' : ''}`;
}

/**
 * 대시보드의 큰 숫자·차트용 축약 포맷. 유효 숫자만 남기고 버림한다.
 *   49_8500_0000 → "49.85억", 113_6000_0000 → "113.6억", 7850_6000 → "7,850만"
 */
export function formatMesoShort(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.floor(Math.abs(value));
  const sign = value < 0 ? '-' : '';
  if (abs < MAN) return `${sign}${numberFmt.format(abs)}`;
  if (abs < EOK) return `${sign}${numberFmt.format(Math.floor(abs / MAN))}만`;
  const [unit, name] = abs < JO ? [EOK, '억'] : [JO, '조'];
  const digits = abs / unit < 100 ? 100 : 10;
  return `${sign}${formatNumber(Math.floor(abs / (unit / digits)) / digits, 2)}${name}`;
}

/** 분 → "2시간 30분" / "45분" */
export function formatDuration(totalMinutes: number): string {
  const m = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}분`;
  if (rest === 0) return `${numberFmt.format(h)}시간`;
  return `${numberFmt.format(h)}시간 ${rest}분`;
}

/** "1,234,000" / "1234000" → 1234000. 빈 값이나 잘못된 값은 null */
export function parseNumberInput(raw: string): number | null {
  const cleaned = raw.replace(/[,\s]/g, '');
  if (cleaned === '') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** 입력 중인 정수 문자열에 콤마 삽입 */
export function formatIntegerInput(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '');
  if (digits === '') return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

const KOREAN_UNIT: Record<string, number> = { 조: JO, 억: EOK, 만: MAN };

/**
 * 한글 단위가 섞인 메소 문자열 → 정수. 숫자를 찾지 못하면 null
 *   "1억 2,345만"        → 123450000
 *   "1억 2,345만 6,789"  → 123456789
 *   "1.5억" → 150000000, "123,456,789" → 123456789, "2,345만" → 23450000
 */
export function parseKoreanMeso(raw: string): number | null {
  const text = raw.replace(/\s+/g, '');
  const re = /(\d[\d,]*(?:\.\d+)?)(조|억|만)?/g;
  let total = 0;
  let found = false;
  let lastUnit = Infinity;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const n = Number(m[1].replace(/,/g, ''));
    if (!Number.isFinite(n)) continue;
    const unit = m[2] ? KOREAN_UNIT[m[2]] : 1;
    // 큰 단위 → 작은 단위 순서만 하나의 금액으로 인정 ("3만 1억" 같은 역순은 거기서 끊음)
    if (found && unit >= lastUnit) break;
    total += n * unit;
    lastUnit = unit;
    found = true;
    if (unit === 1) break;
  }
  return found ? Math.round(total) : null;
}

/* ------------------------------------------------------------------ */
/* 날짜                                                                  */
/* ------------------------------------------------------------------ */

/** 사용자 로컬 타임존 기준 "YYYY-MM-DD" */
export function toLocalDateKey(input: Date | string | number): string {
  const d = input instanceof Date ? input : new Date(input);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** <input type="datetime-local"> 값 ("YYYY-MM-DDTHH:mm") */
export function toDateTimeLocalValue(input: Date | string | number): string {
  const d = input instanceof Date ? input : new Date(input);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${toLocalDateKey(d)}T${hh}:${mm}`;
}

export function isSameLocalMonth(input: string | Date, ref: Date = new Date()): boolean {
  const d = input instanceof Date ? input : new Date(input);
  return d.getFullYear() === ref.getFullYear() && d.getMonth() === ref.getMonth();
}

/** 결정 판매와 주간 보스가 초기화되는 목요일 0시 */
export function startOfWeek(at: Date): Date {
  const sinceThursday = (at.getDay() + 3) % 7;
  return new Date(at.getFullYear(), at.getMonth(), at.getDate() - sinceThursday);
}

const dateTimeFmt = new Intl.DateTimeFormat('ko-KR', {
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** "12. 6. (일) 21:30" */
export function formatDateTime(iso: string): string {
  return dateTimeFmt.format(new Date(iso));
}

/* ------------------------------------------------------------------ */
/* 수익 계산                                                             */
/* ------------------------------------------------------------------ */

type ProfitFields = Pick<HuntingLog, 'pure_meso' | 'sol_erda_fragments' | 'fragment_unit_price'>;

/** 조각 환산 메소 = 조각 개수 × 기록 당시 단가 */
export function calcFragmentValue(log: ProfitFields): number {
  return log.sol_erda_fragments * log.fragment_unit_price;
}

/** 총 실질 수익 = 순메소 + 조각 개수 × 기록 당시 조각 단가 */
export function calcTotalProfit(log: ProfitFields): number {
  return log.pure_meso + calcFragmentValue(log);
}

/** 시간당 수익 = 총 실질 수익 / (소요 시간 / 60) */
export function calcHourlyProfit(totalProfit: number, durationMinutes: number): number {
  if (durationMinutes <= 0) return 0;
  return totalProfit / (durationMinutes / 60);
}

export interface LogSummary {
  count: number;
  totalMinutes: number;
  totalMeso: number;
  totalFragmentValue: number;
  totalProfit: number;
  totalFragments: number;
  /** 가중 평균 시급 = Σ총 실질 수익 / (Σ소요 시간 / 60) */
  weightedHourlyProfit: number;
}

export function summarizeLogs(logs: readonly HuntingLog[]): LogSummary {
  let totalMinutes = 0;
  let totalMeso = 0;
  let totalFragmentValue = 0;
  let totalFragments = 0;
  for (const log of logs) {
    totalMinutes += log.duration_minutes;
    totalMeso += log.pure_meso;
    totalFragmentValue += calcFragmentValue(log);
    totalFragments += log.sol_erda_fragments;
  }
  const totalProfit = totalMeso + totalFragmentValue;
  return {
    count: logs.length,
    totalMinutes,
    totalMeso,
    totalFragmentValue,
    totalProfit,
    totalFragments,
    weightedHourlyProfit: calcHourlyProfit(totalProfit, totalMinutes),
  };
}

export type FragmentPriceSource = 'world' | 'default';

/** 월드 단가 → 기본 단가 순으로 조각 단가 결정 */
export function resolveFragmentPrice(
  settings: Pick<UserSettings, 'default_fragment_price' | 'world_fragment_prices'>,
  worldName: string | null | undefined,
): { price: number; source: FragmentPriceSource } {
  if (worldName) {
    const worldPrice = settings.world_fragment_prices[worldName];
    if (typeof worldPrice === 'number' && Number.isFinite(worldPrice) && worldPrice > 0) {
      return { price: worldPrice, source: 'world' };
    }
  }
  return { price: settings.default_fragment_price, source: 'default' };
}
