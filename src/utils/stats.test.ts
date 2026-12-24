import { describe, expect, it } from 'vitest';
import type { BossClear, HuntingLog } from '../types/maple';
import {
  buildTimeline,
  changeRate,
  compareRates,
  findBests,
  findNewRecords,
  goalProgress,
  hourlyExp,
  lastMonthToDate,
  logsInPeriod,
  rankGrounds,
} from './stats';

let seq = 0;
function log(at: Date, patch: Partial<HuntingLog> = {}): HuntingLog {
  return {
    id: String(++seq), user_id: null, character_id: null, hunting_ground: '가', duration_minutes: 60, pure_meso: 100,
    sol_erda_fragments: 0, fragment_unit_price: 10, exp_gained_percent: null, meso_rate: null, drop_rate: null,
    memo: null, hunted_at: at.toISOString(), created_at: at.toISOString(), ...patch,
  };
}
const day = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);
const ids = (logs: HuntingLog[]) => logs.map((l) => l.id);

describe('기간', () => {
  const now = day(2027, 1, 15);
  const thisMonth = log(day(2027, 1, 1, 0));
  const lastMonthEarly = log(day(2026, 12, 15, 23));
  const lastMonthLate = log(day(2026, 12, 16, 0));
  const older = log(day(2026, 1, 10));
  const all = [thisMonth, lastMonthEarly, lastMonthLate, older];

  it('해가 바뀌어도 이번 달, 지난달, 전체를 로컬 날짜로 나눔', () => {
    expect(ids(logsInPeriod(all, 'month', now))).toEqual(ids([thisMonth]));
    expect(ids(logsInPeriod(all, 'lastMonth', now))).toEqual(ids([lastMonthEarly, lastMonthLate]));
    expect(logsInPeriod(all, 'all', now)).toHaveLength(4);
  });

  it('31일에도 지난달을 한 달 전으로 계산', () => {
    expect(ids(logsInPeriod([log(day(2027, 2, 20)), log(day(2027, 3, 1))], 'lastMonth', day(2027, 3, 31)))).toHaveLength(1);
  });

  it('지난달 비교는 오늘과 같은 날짜까지만 포함', () => {
    expect(ids(lastMonthToDate(all, now))).toEqual(ids([lastMonthEarly]));
  });

  it('증감률은 비교할 값이 없으면 null', () => {
    expect(changeRate(150, 100)).toBe(50);
    expect(changeRate(50, 100)).toBe(-50);
    expect(changeRate(50, 0)).toBeNull();
  });
});

describe('날짜별 수익', () => {
  it('보스 수익은 내 몫으로 같은 날짜에 더하고, 전체 기간은 보스 기록부터 시작', () => {
    const boss = (at: Date): BossClear => ({
      id: String(++seq), user_id: null, character_id: null, boss_name: '스우', difficulty: '하드', crystal_price: 101,
      party_size: 2, cleared_at: at.toISOString(), period_start: '2026-12-17', created_at: at.toISOString(),
    });
    const now = day(2026, 12, 24);
    const t = buildTimeline([log(day(2026, 12, 22))], 'all', now, [boss(day(2026, 12, 20)), boss(day(2026, 12, 22))]);
    expect(t.buckets.map((b) => b.boss)).toEqual([50, 0, 50, 0, 0]);
    expect(t.buckets[2]).toMatchObject({ meso: 100, bossCount: 1 });
  });

  it('이번 달은 기록이 없는 날까지 한 칸씩, 같은 날은 합산', () => {
    const t = buildTimeline(
      [log(day(2026, 12, 3)), log(day(2026, 12, 3, 20), { sol_erda_fragments: 2 })], 'month', day(2026, 12, 24));
    expect(t.unit).toBe('day');
    expect(t.buckets).toHaveLength(31);
    expect(t.buckets[2]).toMatchObject({ key: '2026-12-03', meso: 200, fragmentValue: 20, minutes: 120, grounds: ['가'] });
    expect(t.buckets[3]).toMatchObject({ meso: 0, minutes: 0, grounds: [] });
  });

  it('전체 기간은 첫 기록부터, 길면 월별로 묶음', () => {
    const now = day(2026, 12, 24);
    const short = buildTimeline([log(day(2026, 12, 20))], 'all', now);
    expect([short.unit, short.buckets.length]).toEqual(['day', 5]);
    const long = buildTimeline([log(day(2025, 11, 30)), log(day(2026, 12, 1))], 'all', now);
    expect(long.unit).toBe('month');
    expect(long.buckets).toHaveLength(14);
    expect(long.buckets[0]).toMatchObject({ key: '2025-11', meso: 100 });
    expect(long.buckets[13]).toMatchObject({ key: '2026-12', meso: 100 });
    expect(buildTimeline([], 'all', now).buckets).toEqual([]);
  });
});

describe('효율', () => {
  const at = day(2026, 12, 1);

  it('사냥터는 총량 나누기 총시간으로 계산하고 경험치 미입력 기록은 경험치에서만 제외', () => {
    const [b, a] = rankGrounds([
      log(at, { duration_minutes: 30, pure_meso: 100, exp_gained_percent: 1 }),
      log(at, { duration_minutes: 90, pure_meso: 100, sol_erda_fragments: 4 }),
      log(at, { hunting_ground: '나', pure_meso: 900 }),
    ]);
    expect(a).toMatchObject({ ground: '가', count: 2, mesoPerHour: 100, fragmentValuePerHour: 20, fragmentsPerHour: 2, expPerHour: 2 });
    expect(b).toMatchObject({ ground: '나', expPerHour: null });
  });

  it('시간당 경험치는 0과 미입력을 구분', () => {
    expect(hourlyExp([log(at, { exp_gained_percent: 0 })])).toBe(0);
    expect(hourlyExp([log(at)])).toBeNull();
  });

  it('메획·아획 조합별로 묶고 둘 다 없는 기록은 제외', () => {
    const rows = compareRates([
      log(at, { meso_rate: 200, drop_rate: 100, pure_meso: 300 }),
      log(at, { meso_rate: 200, drop_rate: 100, pure_meso: 100 }),
      log(at, { meso_rate: 240, drop_rate: null, pure_meso: 500, sol_erda_fragments: 3 }),
      log(at),
    ]);
    expect(rows).toEqual([
      { mesoRate: 240, dropRate: null, count: 1, mesoPerHour: 500, fragmentsPerHour: 3 },
      { mesoRate: 200, dropRate: 100, count: 2, mesoPerHour: 200, fragmentsPerHour: 0 },
    ]);
  });
});

describe('최고 기록', () => {
  const prev = [
    log(day(2026, 11, 29), { pure_meso: 500 }),
    log(day(2026, 11, 30), { duration_minutes: 30, pure_meso: 400, sol_erda_fragments: 1 }),
    log(day(2026, 12, 1), { pure_meso: 100, sol_erda_fragments: 3 }),
    log(day(2026, 12, 5), { pure_meso: 300 }),
    log(day(2026, 12, 5, 20), { pure_meso: 300 }),
  ];

  it('시급, 시간당 조각, 하루 수익, 연속 사냥일', () => {
    const best = findBests(prev);
    expect(best.hourly).toMatchObject({ value: 820, log: prev[1] });
    expect(best.fragments).toMatchObject({ value: 3, log: prev[2] });
    expect(best.day).toEqual({ key: '2026-12-05', profit: 600 });
    expect(best.streak).toBe(3);
  });

  it('기록이 없거나 조각을 얻은 적이 없으면 비움', () => {
    expect(findBests([])).toEqual({ hourly: null, fragments: null, day: null, streak: 0 });
    expect(findBests([log(day(2026, 12, 1))]).fragments).toBeNull();
  });

  it('이미 최고 수익인 날에 더한 기록은 하루 최고 수익으로 다시 알리지 않음', () => {
    expect(findNewRecords(prev, log(day(2026, 12, 5, 22), { pure_meso: 50 }))).toEqual([]);
  });

  it('기존 기록을 넘긴 항목만 신기록', () => {
    const at = day(2026, 12, 24);
    expect(findNewRecords(prev, log(at, { pure_meso: 900 })).map((r) => r.kind)).toEqual(['hourly', 'day']);
    expect(findNewRecords(prev, log(at, { sol_erda_fragments: 4 })).map((r) => r.kind)).toEqual(['fragments']);
    expect(findNewRecords(prev, log(day(2026, 11, 29, 20), { pure_meso: 200 }))).toEqual([{ kind: 'day', value: 700 }]);
    expect(findNewRecords(prev, log(at, { pure_meso: 600 }))).toEqual([]);
    expect(findNewRecords([], log(at))).toEqual([]);
  });
});

describe('이번 달 목표', () => {
  it('오늘을 포함한 남은 날로 하루 몫 계산', () => {
    expect(goalProgress(300, 1000, day(2026, 12, 25))).toEqual({ percent: 30, left: 700, daysLeft: 7, perDay: 100 });
    expect(goalProgress(300, 1000, day(2026, 12, 31, 23))).toMatchObject({ daysLeft: 1, perDay: 700 });
    expect(goalProgress(1500, 1000, day(2026, 12, 25))).toMatchObject({ percent: 150, left: 0, perDay: 0 });
  });
});
