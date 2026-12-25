import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type BossClear } from '../types/maple';
import {
  BOSSES,
  bossKey,
  bossWeeks,
  buildChecklist,
  calcBossShare,
  crystalPrice,
  groupClearsByDay,
  normalizeBossPlans,
  periodKey,
  rankBosses,
  sumShares,
} from './bosses';

const clear = (at: Date, patch: Partial<BossClear> = {}): BossClear => ({
  id: String(at.getTime()) + (patch.boss_name ?? ''), user_id: null, character_id: 'a', boss_name: '스우', difficulty: '하드',
  crystal_price: 100, party_size: 1, cleared_at: at.toISOString(), period_start: periodKey('weekly', at),
  created_at: at.toISOString(), ...patch,
});
const plans = (...entries: [string, string, number][]) => ({
  a: entries.map(([boss_name, difficulty, party_size]) => ({ boss_name, difficulty, party_size })),
});

describe('초기화 주기', () => {
  it('주간은 목요일 0시에 새로 시작', () => {
    expect(periodKey('weekly', new Date(2026, 11, 23, 23, 59))).toBe('2026-12-17');
    expect(periodKey('weekly', new Date(2026, 11, 24, 0, 0))).toBe('2026-12-24');
    expect(periodKey('weekly', new Date(2027, 0, 1))).toBe('2026-12-31');
  });
  it('월간은 매월 1일에 새로 시작', () => {
    expect(periodKey('monthly', new Date(2026, 11, 31, 23, 59))).toBe('2026-12-01');
    expect(periodKey('monthly', new Date(2027, 0, 1))).toBe('2027-01-01');
  });
});

describe('결정 가격', () => {
  it('파티 인원으로 나누고 소수점은 버림', () => {
    expect(calcBossShare({ crystal_price: 100, party_size: 3 })).toBe(33);
  });
  it('직접 고친 가격을 기본 가격보다 먼저 씀', () => {
    expect(crystalPrice({}, '스우', '하드')).toBeGreaterThan(0);
    expect(crystalPrice({ [bossKey('스우', '하드')]: 7 }, '스우', '하드')).toBe(7);
    expect(crystalPrice({}, '없는 보스', '하드')).toBeNull();
  });
  it('보스 이름이 겹치지 않고 가격은 비었거나 양의 정수', () => {
    expect(new Set(BOSSES.map((b) => b.name)).size).toBe(BOSSES.length);
    for (const b of BOSSES) for (const [, price] of b.difficulties) {
      expect(price === null || (Number.isSafeInteger(price) && price > 0)).toBe(true);
    }
  });
});

describe('보스 체크 목록', () => {
  const now = new Date(2026, 11, 24, 12);
  it('이번 주에 잡은 보스만 체크하고 지난주 기록은 빼기', () => {
    const plan = plans(['스우', '하드', 1], ['데미안', '하드', 2]);
    const rows = buildChecklist(plan, [clear(new Date(2026, 11, 23)), clear(now, { boss_name: '데미안' })], {}, 'a', now);
    expect(rows.map((r) => [r.boss_name, r.clear !== null])).toEqual([['스우', false], ['데미안', true]]);
  });
  it('체크한 보스는 저장된 난이도, 가격, 인원으로 표시', () => {
    const rows = buildChecklist(plans(['스우', '하드', 1]), [clear(now, { difficulty: '노멀', crystal_price: 90, party_size: 2 })], {}, 'a', now);
    expect(rows[0]).toMatchObject({ difficulty: '노멀', price: 90, party_size: 2, share: 45 });
  });
  it('월간 보스는 주가 바뀌어도 그달에는 체크 유지', () => {
    const at = new Date(2026, 11, 3);
    const saved = clear(at, { boss_name: '검은 마법사', period_start: periodKey('monthly', at) });
    const plan = plans(['검은 마법사', '하드', 1]);
    expect(buildChecklist(plan, [saved], {}, 'a', now)[0].clear).toBe(saved);
    expect(buildChecklist(plan, [saved], {}, 'a', new Date(2027, 0, 1))[0].clear).toBeNull();
  });
  it('다른 캐릭터의 기록은 섞이지 않고 가격을 모르면 몫도 비움', () => {
    const rows = buildChecklist(plans(['하보크', '노멀', 1]), [clear(now, { boss_name: '하보크', character_id: 'b' })], {}, 'a', now);
    expect(rows[0]).toMatchObject({ clear: null, price: null, share: null });
  });
});

describe('보스 통계', () => {
  const now = new Date(2026, 11, 24, 12);
  const list = [
    clear(now, { crystal_price: 300, party_size: 2 }),
    clear(new Date(2026, 11, 23), { crystal_price: 200 }),
    clear(new Date(2026, 11, 23), { boss_name: '윌', crystal_price: 500 }),
  ];
  it('내 몫만 합산', () => expect(sumShares(list)).toBe(850));
  it('주별로 목요일 기준으로 묶고 기록이 없는 주도 표시', () => {
    const weeks = bossWeeks(list, now, 3);
    expect(weeks.map((w) => [w.key, w.count, w.value])).toEqual([
      ['2026-12-10', 0, 0], ['2026-12-17', 2, 700], ['2026-12-24', 1, 150],
    ]);
  });
  it('보스와 난이도별 합계가 큰 순서', () => {
    expect(rankBosses(list)).toEqual([
      { name: '윌', label: '하드 윌', count: 1, value: 500 }, { name: '스우', label: '하드 스우', count: 2, value: 350 },
    ]);
  });
  it('같은 날 같은 캐릭터의 기록을 한 줄로 묶음', () => {
    const groups = groupClearsByDay(list);
    expect(groups.map((g) => [g.clears.length, g.value, g.clears[0].boss_name])).toEqual([[1, 150, '스우'], [2, 700, '윌']]);
  });
});

it('저장된 보스 목록에서 잘못된 항목은 버림', () => {
  const ok = { boss_name: '스우', difficulty: '하드', party_size: 2 };
  expect(normalizeBossPlans({ a: [ok, { ...ok, party_size: 0 }, null, { boss_name: '윌' }], b: 'x' })).toEqual({ a: [ok] });
  expect(normalizeBossPlans(null)).toEqual({});
  expect(DEFAULT_SETTINGS.boss_plans).toEqual({});
});
