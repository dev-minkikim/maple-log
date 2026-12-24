import type { BossClear, HuntingLog, PeriodFilter } from '../types/maple';
import { sumShares } from './bosses';
import { calcFragmentValue, calcHourlyProfit, calcTotalProfit, isSameLocalMonth, toLocalDateKey } from './format';

/** 대시보드 통계 계산. 날짜는 모두 사용자 로컬 시간 기준이다. */

/** 전체 기간이 이 일수를 넘으면 날짜 대신 월별로 묶는다 */
const MAX_DAILY_BUCKETS = 62;
const DAY_MS = 86_400_000;

type Logs = readonly HuntingLog[];

const sum = <T>(items: readonly T[], pick: (item: T) => number): number => items.reduce((acc, x) => acc + pick(x), 0);
const minutesOf = (logs: Logs) => sum(logs, (l) => l.duration_minutes);

function groupBy<T, K>(items: readonly T[], keyOf: (item: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = map.get(key);
    if (group) group.push(item);
    else map.set(key, [item]);
  }
  return map;
}

/* ---------------- 기간 ---------------- */

/** 기준 날짜가 속한 달에서 offset 만큼 떨어진 달의 1일 */
export function monthStart(ref: Date, offset = 0): Date {
  return new Date(ref.getFullYear(), ref.getMonth() + offset, 1);
}

export function isInPeriod(iso: string, period: PeriodFilter, now: Date): boolean {
  return period === 'all' || isSameLocalMonth(iso, monthStart(now, period === 'lastMonth' ? -1 : 0));
}

/** 지난달 1일부터 오늘과 같은 날짜까지인지. 이번 달과 같은 길이로 비교할 때 쓴다. */
export function isLastMonthToDate(iso: string, now: Date): boolean {
  return isInPeriod(iso, 'lastMonth', now) && new Date(iso).getDate() <= now.getDate();
}

export function logsInPeriod(logs: Logs, period: PeriodFilter, now: Date): HuntingLog[] {
  return logs.filter((l) => isInPeriod(l.hunted_at, period, now));
}

export function lastMonthToDate(logs: Logs, now: Date): HuntingLog[] {
  return logs.filter((l) => isLastMonthToDate(l.hunted_at, now));
}

/** 증감률(%). 비교할 값이 없으면 null */
export function changeRate(current: number, previous: number): number | null {
  return previous > 0 ? (current / previous - 1) * 100 : null;
}

/* ---------------- 날짜별 수익 ---------------- */

export interface TimelineBucket {
  /** 일별 "YYYY-MM-DD", 월별 "YYYY-MM" */
  key: string;
  date: Date;
  meso: number;
  fragmentValue: number;
  minutes: number;
  grounds: string[];
  /** 보스 결정 수익 (내 몫) */
  boss: number;
  bossCount: number;
}

export interface Timeline {
  unit: 'day' | 'month';
  buckets: TimelineBucket[];
}

export function buildTimeline(logs: Logs, period: PeriodFilter, now: Date, clears: readonly BossClear[] = []): Timeline {
  let start = monthStart(now, period === 'lastMonth' ? -1 : 0);
  let end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
  if (period === 'all') {
    const times = [...logs.map((l) => l.hunted_at), ...clears.map((c) => c.cleared_at)].map((iso) => new Date(iso).getTime());
    if (times.length === 0) return { unit: 'day', buckets: [] };
    start = new Date(times.reduce((a, b) => Math.min(a, b)));
    end = new Date(times.reduce((a, b) => Math.max(a, b), now.getTime()));
  }
  const unit = dayNumber(end) - dayNumber(start) < MAX_DAILY_BUCKETS ? 'day' : 'month';
  const keyOf = (d: Date) => toLocalDateKey(d).slice(0, unit === 'day' ? 10 : 7);
  const groups = groupBy(logs, (l) => keyOf(new Date(l.hunted_at)));
  const bossGroups = groupBy(clears, (c) => keyOf(new Date(c.cleared_at)));

  const buckets: TimelineBucket[] = [];
  const lastKey = keyOf(end);
  for (let i = 0; ; i++) {
    const date =
      unit === 'day' ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + i) : monthStart(start, i);
    const key = keyOf(date);
    const group = groups.get(key) ?? [];
    const bosses = bossGroups.get(key) ?? [];
    buckets.push({
      key,
      date,
      meso: sum(group, (l) => l.pure_meso),
      fragmentValue: sum(group, calcFragmentValue),
      minutes: minutesOf(group),
      grounds: [...new Set(group.map((l) => l.hunting_ground))],
      boss: sumShares(bosses),
      bossCount: bosses.length,
    });
    if (key >= lastKey) return { unit, buckets };
  }
}

/* ---------------- 효율 ---------------- */

/** 시간당 경험치(%). 경험치를 적은 기록만 계산하고 하나도 없으면 null */
export function hourlyExp(logs: Logs): number | null {
  const withExp = logs.filter((l) => l.exp_gained_percent !== null);
  if (withExp.length === 0) return null;
  return calcHourlyProfit(sum(withExp, (l) => l.exp_gained_percent ?? 0), minutesOf(withExp));
}

export interface GroundStat {
  ground: string;
  count: number;
  minutes: number;
  mesoPerHour: number;
  fragmentValuePerHour: number;
  fragmentsPerHour: number;
  expPerHour: number | null;
}

/** 사냥터별 가중 평균(총량 / 총시간), 시간당 총수익이 높은 순 */
export function rankGrounds(logs: Logs): GroundStat[] {
  return [...groupBy(logs, (l) => l.hunting_ground)]
    .map(([ground, group]) => {
      const minutes = minutesOf(group);
      return {
        ground,
        count: group.length,
        minutes,
        mesoPerHour: calcHourlyProfit(sum(group, (l) => l.pure_meso), minutes),
        fragmentValuePerHour: calcHourlyProfit(sum(group, calcFragmentValue), minutes),
        fragmentsPerHour: calcHourlyProfit(sum(group, (l) => l.sol_erda_fragments), minutes),
        expPerHour: hourlyExp(group),
      };
    })
    .sort((a, b) => b.mesoPerHour + b.fragmentValuePerHour - (a.mesoPerHour + a.fragmentValuePerHour));
}

export interface RateStat {
  mesoRate: number | null;
  dropRate: number | null;
  count: number;
  mesoPerHour: number;
  fragmentsPerHour: number;
}

/** 메획·아획 조합별 시간당 순메소와 조각. 둘 다 적지 않은 기록은 뺀다. */
export function compareRates(logs: Logs): RateStat[] {
  const withRate = logs.filter((l) => l.meso_rate !== null || l.drop_rate !== null);
  return [...groupBy(withRate, (l) => `${l.meso_rate}/${l.drop_rate}`).values()]
    .map((group) => ({
      mesoRate: group[0].meso_rate,
      dropRate: group[0].drop_rate,
      count: group.length,
      mesoPerHour: calcHourlyProfit(sum(group, (l) => l.pure_meso), minutesOf(group)),
      fragmentsPerHour: calcHourlyProfit(sum(group, (l) => l.sol_erda_fragments), minutesOf(group)),
    }))
    .sort((a, b) => b.mesoPerHour - a.mesoPerHour);
}

/* ---------------- 최고 기록 ---------------- */

const profitPerHour = (l: HuntingLog) => calcHourlyProfit(calcTotalProfit(l), l.duration_minutes);
const fragmentsPerHour = (l: HuntingLog) => calcHourlyProfit(l.sol_erda_fragments, l.duration_minutes);

/** 로컬 날짜의 일련번호 (서머타임과 무관하게 하루 차이를 1로 계산) */
function dayNumber(d: Date): number {
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}

export interface BestLog {
  log: HuntingLog;
  value: number;
}

export interface Bests {
  hourly: BestLog | null;
  fragments: BestLog | null;
  day: { key: string; profit: number } | null;
  /** 하루도 쉬지 않고 사냥한 최장 일수 */
  streak: number;
}

function bestBy(logs: Logs, valueOf: (log: HuntingLog) => number): BestLog | null {
  let best: BestLog | null = null;
  for (const log of logs) {
    const value = valueOf(log);
    if (value > (best?.value ?? 0)) best = { log, value };
  }
  return best;
}

export function findBests(logs: Logs): Bests {
  let day: Bests['day'] = null;
  for (const [key, group] of groupBy(logs, (l) => toLocalDateKey(l.hunted_at))) {
    const profit = sum(group, calcTotalProfit);
    if (profit > (day?.profit ?? 0)) day = { key, profit };
  }
  const days = [...new Set(logs.map((l) => dayNumber(new Date(l.hunted_at))))].sort((a, b) => a - b);
  let streak = 0;
  let run = 0;
  days.forEach((d, i) => {
    run = i > 0 && d === days[i - 1] + 1 ? run + 1 : 1;
    streak = Math.max(streak, run);
  });
  return { hourly: bestBy(logs, profitPerHour), fragments: bestBy(logs, fragmentsPerHour), day, streak };
}

export interface NewRecord {
  kind: 'hourly' | 'day' | 'fragments';
  value: number;
}

/** 새로 저장한 기록이 이전 최고 기록을 넘긴 항목. 첫 기록은 비교 대상이 없어 제외한다. */
export function findNewRecords(previous: Logs, saved: HuntingLog): NewRecord[] {
  if (previous.length === 0) return [];
  const best = findBests(previous);
  const savedDay = toLocalDateKey(saved.hunted_at);
  const [sameDay, otherDays] = [true, false].map((same) =>
    previous.filter((l) => (toLocalDateKey(l.hunted_at) === savedDay) === same),
  );
  const dayBefore = sum(sameDay, calcTotalProfit);
  const bestOther = findBests(otherDays).day?.profit ?? 0;
  const candidates: (NewRecord & { before: number })[] = [
    { kind: 'hourly', value: profitPerHour(saved), before: best.hourly?.value ?? 0 },
    // 이미 최고였던 날에 더할 때마다 알리지 않도록, 다른 날의 최고 기록을 처음 넘을 때만 센다
    { kind: 'day', value: dayBefore + calcTotalProfit(saved), before: dayBefore > bestOther ? Infinity : bestOther },
    { kind: 'fragments', value: fragmentsPerHour(saved), before: best.fragments?.value ?? 0 },
  ];
  return candidates.filter((c) => c.value > c.before).map(({ kind, value }) => ({ kind, value }));
}

/* ---------------- 목표 ---------------- */

export interface GoalProgress {
  percent: number;
  left: number;
  /** 오늘을 포함해 이번 달에 남은 날 */
  daysLeft: number;
  perDay: number;
}

export function goalProgress(earned: number, goal: number, now: Date): GoalProgress {
  const left = Math.max(0, goal - earned);
  const daysLeft = dayNumber(monthStart(now, 1)) - dayNumber(now);
  return { percent: (earned / goal) * 100, left, daysLeft, perDay: left / daysLeft };
}
