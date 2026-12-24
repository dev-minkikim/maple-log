import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_SETTINGS,
  type BossClear,
  type BossClearInsert,
  type BossClearUpdate,
  type Character,
  type CharacterInsert,
  type HuntingLog,
  type HuntingLogInsert,
  type HuntingLogUpdate,
  type UserSettings,
  type UserSettingsUpdate,
  type UUID,
} from '../types/maple';
import { isPartySize, normalizeBossPlans } from '../utils/bosses';
import {
  assertValidBossClear,
  assertValidLog,
  assertValidLogPatch,
  DUPLICATE_MESSAGE,
  type GuestLogInsert,
  type MapleLogRepository,
  sortLogsDesc,
} from './storage';

/**
 * Phase 2: Supabase(PostgreSQL) 저장소.
 *
 * - 테이블·컬럼은 types/maple.ts 와 1:1 이므로 row 를 그대로 사용하되,
 *   BIGINT / NUMERIC 이 문자열로 올 가능성에 대비해 숫자 정규화만 거친다.
 * - user_id 는 RLS(auth.uid() = user_id)를 통과하도록 명시적으로 채운다.
 * - PostgREST 기본 max-rows(1000) 를 넘는 기록도 모두 받도록 range 로 페이지네이션한다.
 */

const PAGE_SIZE = 1000;
const INSERT_CHUNK = 500;

export class SupabaseRepository implements MapleLogRepository {
  private readonly db: SupabaseClient;
  private readonly userId: UUID;

  constructor(db: SupabaseClient, userId: UUID) {
    this.db = db;
    this.userId = userId;
  }

  /* ---------------- characters ---------------- */

  async getCharacters(): Promise<Character[]> {
    const { data, error } = await this.db
      .from('characters')
      .select('*')
      .eq('user_id', this.userId)
      .order('updated_at', { ascending: false });
    if (error) throw toError(error, '캐릭터 목록을 불러오지 못했습니다.');
    return (data ?? []).map(normalizeCharacter);
  }

  async upsertCharacter(input: CharacterInsert): Promise<Character> {
    const { data, error } = await this.db
      .from('characters')
      .upsert(
        { ...input, user_id: this.userId, updated_at: new Date().toISOString() },
        { onConflict: 'user_id,ocid' },
      )
      .select('*')
      .single();
    if (error) throw toError(error, '캐릭터를 저장하지 못했습니다.');
    return normalizeCharacter(data);
  }

  async deleteCharacter(id: UUID): Promise<void> {
    // hunting_logs.character_id 는 FK ON DELETE SET NULL 로 DB가 처리
    const { error } = await this.db.from('characters').delete().eq('id', id).eq('user_id', this.userId);
    if (error) throw toError(error, '캐릭터를 삭제하지 못했습니다.');
  }

  /* ---------------- hunting_logs ---------------- */

  /** 한 번에 받는 행 수 제한을 넘는 기록도 모두 받는다 (최신순) */
  private async getAll<T>(table: string, dateColumn: string, normalize: (row: Row) => T, message: string): Promise<T[]> {
    const all: T[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await this.db
        .from(table)
        .select('*')
        .eq('user_id', this.userId)
        .order(dateColumn, { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: true }) // 페이지 경계에서 순서가 흔들리지 않도록 tie-breaker
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw toError(error, message);
      const rows = data ?? [];
      all.push(...rows.map(normalize));
      if (rows.length < PAGE_SIZE) return all;
    }
  }

  async getLogs(): Promise<HuntingLog[]> {
    return sortLogsDesc(await this.getAll('hunting_logs', 'hunted_at', normalizeLog, '재획 기록을 불러오지 못했습니다.'));
  }

  async createLog(input: HuntingLogInsert): Promise<HuntingLog> {
    assertValidLog(input);
    const { data, error } = await this.db
      .from('hunting_logs')
      .insert({ ...input, user_id: this.userId })
      .select('*')
      .single();
    if (error) throw toError(error, '기록을 저장하지 못했습니다.');
    return normalizeLog(data);
  }

  async bulkCreateLogs(inputs: GuestLogInsert[]): Promise<HuntingLog[]> {
    inputs.forEach(assertValidLog);
    const created: HuntingLog[] = [];
    for (let i = 0; i < inputs.length; i += INSERT_CHUNK) {
      const chunk = inputs.slice(i, i + INSERT_CHUNK).map((l) => ({ ...l, user_id: this.userId }));
      const { data, error } = await this.db.from('hunting_logs')
        .upsert(chunk, { onConflict: 'user_id,guest_log_id', ignoreDuplicates: true })
        .select('*');
      if (error) throw toError(error, '기록을 일괄 저장하지 못했습니다.');
      created.push(...(data ?? []).map(normalizeLog));
    }
    return created;
  }

  async updateLog(id: UUID, patch: HuntingLogUpdate): Promise<HuntingLog> {
    assertValidLogPatch(patch);
    // HuntingLogUpdate 타입에는 id / user_id / created_at 이 없어 변경 불가
    const { data, error } = await this.db
      .from('hunting_logs')
      .update(patch)
      .eq('id', id)
      .eq('user_id', this.userId)
      .select('*')
      .single();
    if (error) throw toError(error, '기록을 수정하지 못했습니다.');
    return normalizeLog(data);
  }

  async deleteLog(id: UUID): Promise<void> {
    const { error } = await this.db.from('hunting_logs').delete().eq('id', id).eq('user_id', this.userId);
    if (error) throw toError(error, '기록을 삭제하지 못했습니다.');
  }

  /* ---------------- boss_clears ---------------- */

  getBossClears(): Promise<BossClear[]> {
    return this.getAll('boss_clears', 'cleared_at', normalizeBossClear, '보스 기록을 불러오지 못했습니다.');
  }

  async createBossClear(input: BossClearInsert): Promise<BossClear> {
    assertValidBossClear(input);
    const { data, error } = await this.db
      .from('boss_clears')
      .insert({ ...input, user_id: this.userId })
      .select('*')
      .single();
    if (error) throw toError(error, '보스 기록을 저장하지 못했습니다.');
    return normalizeBossClear(data);
  }

  async updateBossClear(id: UUID, patch: BossClearUpdate): Promise<BossClear> {
    if (!isPartySize(patch.party_size)) throw new Error('파티 인원을 확인해주세요.');
    const { data, error } = await this.db
      .from('boss_clears')
      .update({ party_size: patch.party_size })
      .eq('id', id)
      .eq('user_id', this.userId)
      .select('*')
      .single();
    if (error) throw toError(error, '보스 기록을 수정하지 못했습니다.');
    return normalizeBossClear(data);
  }

  async deleteBossClear(id: UUID): Promise<void> {
    const { error } = await this.db.from('boss_clears').delete().eq('id', id).eq('user_id', this.userId);
    if (error) throw toError(error, '보스 기록을 삭제하지 못했습니다.');
  }

  /* ---------------- user_settings ---------------- */

  /** 설정 row 존재 여부 (게스트 설정 이전 시 덮어쓰기 판단용) */
  async hasSettingsRow(): Promise<boolean> {
    const { data, error } = await this.db.from('user_settings').select('user_id').eq('user_id', this.userId).maybeSingle();
    if (error) throw toError(error, '설정을 확인하지 못했습니다.');
    return data !== null;
  }

  async getSettings(): Promise<UserSettings> {
    const { data, error } = await this.db.from('user_settings').select('*').eq('user_id', this.userId).maybeSingle();
    if (error) throw toError(error, '설정을 불러오지 못했습니다.');
    // row 가 없으면 DB 기본값과 동일한 값을 반환 (첫 저장 시 upsert 로 생성)
    return data ? normalizeSettings(data) : { ...DEFAULT_SETTINGS, user_id: this.userId };
  }

  async updateSettings(patch: UserSettingsUpdate): Promise<UserSettings> {
    // 바꾼 항목만 보낸다: 나머지는 기존 값(첫 저장이면 DB 기본값)이 유지된다
    const { data, error } = await this.db
      .from('user_settings')
      .upsert({ ...patch, user_id: this.userId }, { onConflict: 'user_id' })
      .select('*')
      .single();
    if (error) throw toError(error, '설정을 저장하지 못했습니다.');
    return normalizeSettings(data);
  }
}

/* ------------------------------------------------------------------ */
/* row 정규화                                                           */
/* ------------------------------------------------------------------ */

type Row = Record<string, unknown>;

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function normalizeCharacter(r: Row): Character {
  return {
    id: String(r.id),
    user_id: strOrNull(r.user_id),
    ocid: String(r.ocid),
    nickname: String(r.nickname),
    world_name: String(r.world_name),
    job_class: String(r.job_class),
    level: num(r.level),
    avatar_url: strOrNull(r.avatar_url),
    combat_power: num(r.combat_power),
    updated_at: String(r.updated_at ?? new Date().toISOString()),
  };
}

function normalizeLog(r: Row): HuntingLog {
  return {
    id: String(r.id),
    user_id: strOrNull(r.user_id),
    character_id: strOrNull(r.character_id),
    hunting_ground: String(r.hunting_ground),
    duration_minutes: num(r.duration_minutes),
    pure_meso: num(r.pure_meso),
    sol_erda_fragments: num(r.sol_erda_fragments),
    fragment_unit_price: num(r.fragment_unit_price),
    exp_gained_percent: numOrNull(r.exp_gained_percent),
    meso_rate: numOrNull(r.meso_rate),
    drop_rate: numOrNull(r.drop_rate),
    memo: strOrNull(r.memo),
    hunted_at: String(r.hunted_at),
    created_at: String(r.created_at ?? r.hunted_at),
  };
}

function normalizeBossClear(r: Row): BossClear {
  return {
    id: String(r.id),
    user_id: strOrNull(r.user_id),
    character_id: strOrNull(r.character_id),
    boss_name: String(r.boss_name),
    difficulty: String(r.difficulty),
    crystal_price: num(r.crystal_price),
    party_size: num(r.party_size, 1),
    cleared_at: String(r.cleared_at),
    period_start: String(r.period_start),
    created_at: String(r.created_at ?? r.cleared_at),
  };
}

/** JSONB { 이름: 가격 } 에서 숫자로 읽을 수 있는 값만 남긴다 */
function normalizePrices(raw: unknown): Record<string, number> {
  const prices: Record<string, number> = {};
  if (raw && typeof raw === 'object') {
    for (const [name, price] of Object.entries(raw)) {
      const n = num(price, NaN);
      if (Number.isFinite(n)) prices[name] = n;
    }
  }
  return prices;
}

function normalizeSettings(r: Row): UserSettings {
  return {
    user_id: strOrNull(r.user_id),
    default_fragment_price: num(r.default_fragment_price, DEFAULT_SETTINGS.default_fragment_price),
    world_fragment_prices: normalizePrices(r.world_fragment_prices),
    favorite_grounds: Array.isArray(r.favorite_grounds) ? r.favorite_grounds.map(String) : [...DEFAULT_SETTINGS.favorite_grounds],
    monthly_meso_goal: numOrNull(r.monthly_meso_goal),
    boss_prices: normalizePrices(r.boss_prices),
    boss_plans: normalizeBossPlans(r.boss_plans),
  };
}

/** PostgREST 오류 → 사용자에게 보여줄 메시지 */
function toError(err: PostgrestError, fallback: string): Error {
  console.error('[MapleLog/Supabase]', err);
  if (err.code === 'PGRST205' || err.code === '42P01') {
    return new Error('DB 테이블이 없습니다. supabase/migrations 의 SQL을 Supabase 프로젝트에 적용했는지 확인해주세요.');
  }
  if (err.code === 'PGRST204' || err.code === '42703') {
    return new Error('DB에 새 항목이 없습니다. supabase/migrations 의 최신 SQL을 Supabase 프로젝트에 적용해주세요.');
  }
  if (err.code === '42501') return new Error('권한이 없습니다. 다시 로그인해주세요.');
  if (err.code === '23505') return new Error(DUPLICATE_MESSAGE);
  if (err.code === '23514') return new Error('입력값이 DB 제약 조건을 만족하지 않습니다.');
  if (err.code === 'PGRST301' || /JWT/i.test(err.message)) return new Error('로그인 세션이 만료되었습니다. 다시 로그인해주세요.');
  return new Error(`${fallback} (${err.message})`);
}
