import type { BossClear, BossPlanEntry, UUID } from '../types/maple';
import { startOfWeek, toLocalDateKey } from './format';

/**
 * 주간·월간 보스와 강렬한 힘의 결정 가격(메소).
 *
 * 2026-10-22 업데이트 기준. 넥슨 Open API에는 결정 가격이 없어 표로 둔다.
 * 게임 업데이트로 가격이 바뀌면 여기를 고치고, 그전에는 설정에서 직접 고친 값(boss_prices)을 쓴다.
 * 가격을 확인하지 못한 보스는 null 이다.
 */
export type BossCycle = 'weekly' | 'monthly';

export interface BossDef {
  name: string;
  cycle: BossCycle;
  /** [난이도, 결정 가격] 쉬운 순서 */
  difficulties: readonly (readonly [string, number | null])[];
}

const weekly = (name: string, ...difficulties: [string, number | null][]): BossDef => ({ name, cycle: 'weekly', difficulties });

export const BOSSES: readonly BossDef[] = [
  weekly('자쿰', ['카오스', 4_040_000]),
  weekly('블러디퀸', ['카오스', 4_070_000]),
  weekly('반반', ['카오스', 4_070_000]),
  weekly('피에르', ['카오스', 4_080_000]),
  weekly('매그너스', ['하드', 4_280_000]),
  weekly('벨룸', ['카오스', 4_640_000]),
  weekly('파풀라투스', ['카오스', 6_550_000]),
  weekly('스우', ['노멀', 8_350_000], ['하드', 48_900_000], ['익스트림', 545_000_000]),
  weekly('데미안', ['노멀', 8_750_000], ['하드', 46_400_000]),
  weekly('가디언 엔젤 슬라임', ['노멀', 12_700_000], ['카오스', 71_300_000]),
  weekly('루시드', ['이지', 14_900_000], ['노멀', 17_800_000], ['하드', 59_700_000]),
  weekly('윌', ['이지', 16_100_000], ['노멀', 20_500_000], ['하드', 73_200_000]),
  weekly('더스크', ['노멀', 22_000_000], ['카오스', 66_300_000]),
  weekly('듄켈', ['노멀', 23_700_000], ['하드', 89_600_000]),
  weekly('진 힐라', ['노멀', 67_600_000], ['하드', 100_000_000]),
  weekly('선택받은 세렌', ['노멀', 167_000_000], ['하드', 302_000_000], ['익스트림', 1_840_000_000]),
  weekly('감시자 칼로스', ['이지', 238_000_000], ['노멀', 479_000_000], ['카오스', 1_230_000_000], ['익스트림', 4_104_000_000]),
  weekly('최초의 대적자', ['이지', 261_000_000], ['노멀', 532_000_000], ['하드', 1_390_000_000], ['익스트림', 4_712_000_000]),
  weekly('카링', ['이지', 320_000_000], ['노멀', 593_000_000], ['하드', 1_560_000_000], ['익스트림', 4_845_000_000]),
  weekly('벨로나', ['이지', 396_000_000], ['노멀', 824_000_000], ['하드', 2_950_000_000]),
  weekly('찬란한 흉성', ['노멀', 576_000_000], ['하드', 2_678_000_000]),
  weekly('림보', ['노멀', 995_000_000], ['하드', 2_385_000_000], ['익스트림', 7_500_000_000]),
  weekly('발드릭스', ['노멀', 1_320_000_000], ['하드', 3_078_000_000], ['익스트림', 9_600_000_000]),
  weekly('유피테르', ['노멀', 1_560_000_000], ['하드', 5_387_000_000]),
  weekly('하보크', ['노멀', null], ['하드', null]),
  { name: '검은 마법사', cycle: 'monthly', difficulties: [['하드', 465_000_000], ['익스트림', 5_680_000_000]] },
];

/** 메이플ID당 일주일에 팔 수 있는 결정 수 (매주 목요일 초기화) */
export const WEEKLY_CRYSTAL_LIMIT = 90;
export const MAX_PARTY_SIZE = 6;

const BY_NAME = new Map(BOSSES.map((b) => [b.name, b]));

/** 화면 이름이자 boss_prices 의 키. 예: "하드 스우" */
export const bossKey = (name: string, difficulty: string) => `${difficulty} ${name}`;

/** 직접 고친 가격 → 기본 가격 순. 모르면 null */
export function crystalPrice(overrides: Record<string, number>, name: string, difficulty: string): number | null {
  return (
    overrides[bossKey(name, difficulty)] ?? BY_NAME.get(name)?.difficulties.find(([d]) => d === difficulty)?.[1] ?? null
  );
}

/** 내 몫 = 결정 가격 ÷ 파티 인원 (소수점 버림) */
export function calcBossShare(c: Pick<BossClear, 'crystal_price' | 'party_size'>): number {
  return Math.floor(c.crystal_price / c.party_size);
}

export function sumShares(clears: readonly BossClear[]): number {
  return clears.reduce((acc, c) => acc + calcBossShare(c), 0);
}

/** 해당 시각이 속한 초기화 주기의 첫날 "YYYY-MM-DD". 주간은 목요일, 월간은 1일 */
export function periodKey(cycle: BossCycle, at: Date): string {
  return toLocalDateKey(cycle === 'weekly' ? startOfWeek(at) : new Date(at.getFullYear(), at.getMonth(), 1));
}

/* ---------------- 체크 목록 ---------------- */

export interface ChecklistRow extends BossPlanEntry {
  cycle: BossCycle;
  price: number | null;
  share: number | null;
  /** 이번 주기에 잡은 기록. 없으면 null */
  clear: BossClear | null;
}

/** 캐릭터가 잡기로 한 보스와 이번 주(월간 보스는 이번 달) 처치 여부 */
export function buildChecklist(
  plans: Record<UUID, BossPlanEntry[]>,
  clears: readonly BossClear[],
  prices: Record<string, number>,
  characterId: UUID,
  now: Date,
): ChecklistRow[] {
  const mine = clears.filter((c) => c.character_id === characterId);
  return (plans[characterId] ?? []).flatMap((entry) => {
    const boss = BY_NAME.get(entry.boss_name);
    if (!boss) return [];
    const period = periodKey(boss.cycle, now);
    const clear = mine.find((c) => c.boss_name === entry.boss_name && c.period_start === period) ?? null;
    const { difficulty, party_size } = clear ?? entry;
    const price = clear ? clear.crystal_price : crystalPrice(prices, entry.boss_name, difficulty);
    return [{
      boss_name: entry.boss_name,
      difficulty,
      party_size,
      cycle: boss.cycle,
      price,
      share: price === null ? null : calcBossShare({ crystal_price: price, party_size }),
      clear,
    }];
  });
}

/* ---------------- 통계 ---------------- */

export interface BossWeek {
  key: string;
  date: Date;
  count: number;
  value: number;
}

/** 이번 주까지 최근 weeks 주의 보스 수익 */
export function bossWeeks(clears: readonly BossClear[], now: Date, weeks: number): BossWeek[] {
  const current = startOfWeek(now);
  return Array.from({ length: weeks }, (_, i) => {
    const date = new Date(current.getFullYear(), current.getMonth(), current.getDate() - 7 * (weeks - 1 - i));
    const key = toLocalDateKey(date);
    const group = clears.filter((c) => periodKey('weekly', new Date(c.cleared_at)) === key);
    return { key, date, count: group.length, value: sumShares(group) };
  });
}

export interface BossStat {
  /** 난이도를 뺀 보스 이름 */
  name: string;
  label: string;
  count: number;
  value: number;
}

export function rankBosses(clears: readonly BossClear[]): BossStat[] {
  const map = new Map<string, BossStat>();
  for (const c of clears) {
    const label = bossKey(c.boss_name, c.difficulty);
    const stat = map.get(label) ?? { name: c.boss_name, label, count: 0, value: 0 };
    stat.count += 1;
    stat.value += calcBossShare(c);
    map.set(label, stat);
  }
  return [...map.values()].sort((a, b) => b.value - a.value);
}

export interface BossDayGroup {
  key: string;
  characterId: UUID | null;
  /** 묶음에서 가장 늦은 처치 시각 */
  at: string;
  /** 내 몫이 큰 순서 */
  clears: BossClear[];
  value: number;
}

/** 같은 날 같은 캐릭터가 잡은 보스를 한 줄로 묶는다 (최신순) */
export function groupClearsByDay(clears: readonly BossClear[]): BossDayGroup[] {
  const map = new Map<string, BossDayGroup>();
  for (const c of clears) {
    const key = `${toLocalDateKey(c.cleared_at)}/${c.character_id}`;
    const group = map.get(key) ?? { key, characterId: c.character_id, at: c.cleared_at, clears: [], value: 0 };
    if (Date.parse(c.cleared_at) > Date.parse(group.at)) group.at = c.cleared_at;
    group.clears.push(c);
    group.value += calcBossShare(c);
    map.set(key, group);
  }
  for (const g of map.values()) g.clears.sort((a, b) => calcBossShare(b) - calcBossShare(a));
  return [...map.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/* ---------------- 저장된 값 확인 ---------------- */

export function normalizeBossPlans(raw: unknown): Record<UUID, BossPlanEntry[]> {
  const plans: Record<UUID, BossPlanEntry[]> = {};
  if (!raw || typeof raw !== 'object') return plans;
  for (const [characterId, entries] of Object.entries(raw)) {
    if (!Array.isArray(entries)) continue;
    plans[characterId] = entries.flatMap((e: Partial<BossPlanEntry> | null) =>
      e && typeof e.boss_name === 'string' && typeof e.difficulty === 'string' && isPartySize(e.party_size)
        ? [{ boss_name: e.boss_name, difficulty: e.difficulty, party_size: e.party_size }]
        : [],
    );
  }
  return plans;
}

export function isPartySize(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MAX_PARTY_SIZE;
}
