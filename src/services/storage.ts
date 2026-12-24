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

/**
 * 저장소 추상화.
 *
 * 모든 메서드는 Promise를 반환하며 메서드 이름·시그니처는 Supabase 테이블 연산에 대응한다.
 *   getCharacters      → select * from characters order by updated_at desc
 *   upsertCharacter    → upsert characters on conflict (user_id, ocid)
 *   deleteCharacter    → delete from characters (hunting_logs.character_id → NULL)
 *   getLogs            → select * from hunting_logs order by hunted_at desc
 *   createLog / updateLog / deleteLog
 *   bulkCreateLogs     → 게스트 기록 이전 (클라우드에서는 원본 ID 중복 제외)
 *   getBossClears / createBossClear / updateBossClear / deleteBossClear → boss_clears
 *   getSettings / updateSettings → user_settings (없으면 기본값)
 *
 * 구현체
 *   - LocalStorageRepository (이 파일): 게스트 모드
 *   - SupabaseRepository (supabaseRepository.ts): 로그인 시 클라우드 동기화
 * 어떤 구현을 쓸지는 AuthContext의 세션 상태에 따라 main.tsx 의 DataProvider 가 결정한다.
 */
export type GuestLogInsert = HuntingLogInsert & { guest_log_id: UUID };

export interface MapleLogRepository {
  getCharacters(): Promise<Character[]>;
  upsertCharacter(input: CharacterInsert): Promise<Character>;
  deleteCharacter(id: UUID): Promise<void>;

  getLogs(): Promise<HuntingLog[]>;
  createLog(input: HuntingLogInsert): Promise<HuntingLog>;
  bulkCreateLogs(inputs: GuestLogInsert[]): Promise<HuntingLog[]>;
  updateLog(id: UUID, patch: HuntingLogUpdate): Promise<HuntingLog>;
  deleteLog(id: UUID): Promise<void>;

  getBossClears(): Promise<BossClear[]>;
  createBossClear(input: BossClearInsert): Promise<BossClear>;
  updateBossClear(id: UUID, patch: BossClearUpdate): Promise<BossClear>;
  deleteBossClear(id: UUID): Promise<void>;

  getSettings(): Promise<UserSettings>;
  updateSettings(patch: UserSettingsUpdate): Promise<UserSettings>;
}

/* ------------------------------------------------------------------ */
/* 공통 유틸                                                             */
/* ------------------------------------------------------------------ */

/** crypto.randomUUID는 보안 컨텍스트(https/localhost)에서만 존재 → LAN IP 접속 대비 폴백 */
export function generateId(): UUID {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const KEY_PREFIX = 'maplelog:v1:';
export const STORAGE_KEYS = {
  characters: `${KEY_PREFIX}characters`,
  logs: `${KEY_PREFIX}hunting_logs`,
  bossClears: `${KEY_PREFIX}boss_clears`,
  settings: `${KEY_PREFIX}user_settings`,
  ui: `${KEY_PREFIX}ui`,
} as const;

const GUEST_KEYS = [STORAGE_KEYS.logs, STORAGE_KEYS.characters, STORAGE_KEYS.settings] as const;
type GuestKey = typeof GUEST_KEYS[number];

function validRows(key: typeof STORAGE_KEYS.logs | typeof STORAGE_KEYS.characters, rows: unknown[]): unknown[] {
  const ids = new Set<string>();
  return rows.filter(row => {
    if (!row || typeof row !== 'object' || !('id' in row) || typeof row.id !== 'string' || !row.id || ids.has(row.id)) return false;
    if (key === STORAGE_KEYS.logs) {
      try {
        assertValidLog(row as HuntingLog);
      } catch {
        return false;
      }
    } else {
      const c = row as Character;
      if (![c.ocid, c.nickname, c.world_name, c.job_class].every(v => typeof v === 'string' && v) ||
          !Number.isInteger(c.level)) return false;
    }
    ids.add(row.id);
    return true;
  });
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    const value = JSON.parse(raw);
    if (key === STORAGE_KEYS.logs || key === STORAGE_KEYS.characters) {
      if (!Array.isArray(value) || validRows(key, value).length !== value.length) throw new Error('목록 형식 오류');
    } else if (key === STORAGE_KEYS.settings) {
      assertValidSettings(value);
    }
    return value as T;
  } catch (cause) {
    if (key === STORAGE_KEYS.ui) return fallback;
    throw new Error(`기기 데이터를 읽을 수 없습니다 (${key}). 원본을 확인해주세요.`, { cause });
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    throw new Error('기기에 저장하지 못했어요. 브라우저 저장 권한과 여유 공간을 확인해주세요.', { cause: err });
  }
}

function writePreference(key: typeof STORAGE_KEYS.ui, value: unknown): void {
  try {
    writeJson(key, value);
  } catch (err) {
    console.warn('[MapleLog] localStorage 저장 실패', err);
  }
}

/**
 * ISO 문자열 → epoch ms. 문자열 비교는 "Z" vs "+00:00", 가변 소수초(Supabase) 혼재 시 순서가 어긋나므로
 * 항상 숫자로 비교한다. 파싱 불가 값은 0.
 */
export function toEpoch(iso: string | null | undefined): number {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? 0 : t;
}

/** hunted_at 최신순 → 같으면 created_at 최신순 */
export function compareLogsDesc(a: HuntingLog, b: HuntingLog): number {
  return toEpoch(b.hunted_at) - toEpoch(a.hunted_at) || toEpoch(b.created_at) - toEpoch(a.created_at);
}

export function sortLogsDesc(logs: readonly HuntingLog[]): HuntingLog[] {
  return [...logs].sort(compareLogsDesc);
}

function assertValidSettings(value: Partial<UserSettings>): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('설정 형식 오류');
  const prices = value.world_fragment_prices;
  if (('default_fragment_price' in value && !integer(value.default_fragment_price, 1, Number.MAX_SAFE_INTEGER)) ||
      (value.monthly_meso_goal != null && !integer(value.monthly_meso_goal, 1, Number.MAX_SAFE_INTEGER)) ||
      ('favorite_grounds' in value && (!Array.isArray(value.favorite_grounds) ||
        !value.favorite_grounds.every(ground => typeof ground === 'string'))) ||
      ('world_fragment_prices' in value && (!prices || typeof prices !== 'object' || Array.isArray(prices) ||
        !Object.values(prices).every(price => integer(price, 1, Number.MAX_SAFE_INTEGER))))) {
    throw new Error('단가, 목표와 즐겨찾기 설정을 확인해주세요.');
  }
}

function normalizeSettings(raw: Partial<UserSettings> | null): UserSettings {
  // 예전 버전이 남긴 항목(타이머 알림 등)은 옮기지 않는다
  return {
    user_id: raw?.user_id ?? null,
    default_fragment_price: raw?.default_fragment_price ?? DEFAULT_SETTINGS.default_fragment_price,
    monthly_meso_goal: raw?.monthly_meso_goal ?? null,
    world_fragment_prices: { ...(raw?.world_fragment_prices ?? DEFAULT_SETTINGS.world_fragment_prices) },
    favorite_grounds: [...(raw?.favorite_grounds ?? DEFAULT_SETTINGS.favorite_grounds)],
    boss_prices: { ...raw?.boss_prices },
    boss_plans: normalizeBossPlans(raw?.boss_plans),
  };
}

/* ------------------------------------------------------------------ */
/* Phase 1: LocalStorage 구현                                           */
/* ------------------------------------------------------------------ */

export class LocalStorageRepository implements MapleLogRepository {
  /** 게스트 모드 */
  private readonly userId: UUID | null = null;

  async getCharacters(): Promise<Character[]> {
    const list = readJson<Character[]>(STORAGE_KEYS.characters, []);
    return [...list].sort((a, b) => toEpoch(b.updated_at) - toEpoch(a.updated_at));
  }

  async upsertCharacter(input: CharacterInsert): Promise<Character> {
    const list = readJson<Character[]>(STORAGE_KEYS.characters, []);
    const now = new Date().toISOString();
    const idx = list.findIndex((c) => c.ocid === input.ocid && c.user_id === this.userId);
    let saved: Character;
    if (idx >= 0) {
      saved = { ...list[idx], ...input, updated_at: now };
      list[idx] = saved;
    } else {
      saved = { id: generateId(), user_id: this.userId, ...input, updated_at: now };
      list.push(saved);
    }
    writeJson(STORAGE_KEYS.characters, list);
    return saved;
  }

  async deleteCharacter(id: UUID): Promise<void> {
    const list = readJson<Character[]>(STORAGE_KEYS.characters, []);
    const logs = readJson<HuntingLog[]>(STORAGE_KEYS.logs, []);
    const unlink = logs.some((l) => l.character_id === id);
    if (unlink) {
      writeJson(STORAGE_KEYS.logs, logs.map((l) => l.character_id === id ? { ...l, character_id: null } : l));
    }
    try {
      writeJson(STORAGE_KEYS.characters, list.filter((c) => c.id !== id));
    } catch (err) {
      if (unlink) writeJson(STORAGE_KEYS.logs, logs);
      throw err;
    }
    const clears = readJson<BossClear[]>(STORAGE_KEYS.bossClears, []);
    if (clears.some((c) => c.character_id === id)) {
      writeJson(STORAGE_KEYS.bossClears, clears.map((c) => c.character_id === id ? { ...c, character_id: null } : c));
    }
  }

  async getLogs(): Promise<HuntingLog[]> {
    return sortLogsDesc(readJson<HuntingLog[]>(STORAGE_KEYS.logs, []));
  }

  async createLog(input: HuntingLogInsert): Promise<HuntingLog> {
    assertValidLog(input);
    const logs = readJson<HuntingLog[]>(STORAGE_KEYS.logs, []);
    const log: HuntingLog = {
      ...input,
      id: generateId(),
      user_id: this.userId,
      created_at: new Date().toISOString(),
    };
    logs.push(log);
    writeJson(STORAGE_KEYS.logs, logs);
    return log;
  }

  async bulkCreateLogs(inputs: HuntingLogInsert[]): Promise<HuntingLog[]> {
    inputs.forEach(assertValidLog);
    const logs = readJson<HuntingLog[]>(STORAGE_KEYS.logs, []);
    const now = new Date().toISOString();
    const created = inputs.map((input) => ({ ...input, id: generateId(), user_id: this.userId, created_at: now }));
    writeJson(STORAGE_KEYS.logs, [...logs, ...created]);
    return created;
  }

  async updateLog(id: UUID, patch: HuntingLogUpdate): Promise<HuntingLog> {
    const logs = readJson<HuntingLog[]>(STORAGE_KEYS.logs, []);
    const idx = logs.findIndex((l) => l.id === id);
    if (idx < 0) throw new Error('수정할 기록을 찾을 수 없습니다.');
    const updated: HuntingLog = { ...logs[idx], ...patch, id, user_id: logs[idx].user_id, created_at: logs[idx].created_at };
    assertValidLog(updated);
    logs[idx] = updated;
    writeJson(STORAGE_KEYS.logs, logs);
    return updated;
  }

  async deleteLog(id: UUID): Promise<void> {
    const logs = readJson<HuntingLog[]>(STORAGE_KEYS.logs, []);
    writeJson(
      STORAGE_KEYS.logs,
      logs.filter((l) => l.id !== id),
    );
  }

  async getBossClears(): Promise<BossClear[]> {
    return readJson<BossClear[]>(STORAGE_KEYS.bossClears, []);
  }

  async createBossClear(input: BossClearInsert): Promise<BossClear> {
    assertValidBossClear(input);
    const clears = await this.getBossClears();
    const duplicate = clears.some((c) => c.character_id !== null && c.character_id === input.character_id &&
      c.boss_name === input.boss_name && c.period_start === input.period_start);
    if (duplicate) throw new Error(DUPLICATE_MESSAGE);
    const clear: BossClear = { ...input, id: generateId(), user_id: this.userId, created_at: new Date().toISOString() };
    writeJson(STORAGE_KEYS.bossClears, [...clears, clear]);
    return clear;
  }

  async updateBossClear(id: UUID, patch: BossClearUpdate): Promise<BossClear> {
    const clears = await this.getBossClears();
    const current = clears.find((c) => c.id === id);
    if (!current) throw new Error('수정할 기록을 찾을 수 없습니다.');
    const updated = { ...current, party_size: patch.party_size };
    assertValidBossClear(updated);
    writeJson(STORAGE_KEYS.bossClears, clears.map((c) => (c.id === id ? updated : c)));
    return updated;
  }

  async deleteBossClear(id: UUID): Promise<void> {
    writeJson(STORAGE_KEYS.bossClears, (await this.getBossClears()).filter((c) => c.id !== id));
  }

  async getSettings(): Promise<UserSettings> {
    return normalizeSettings(readJson<Partial<UserSettings> | null>(STORAGE_KEYS.settings, null));
  }

  async updateSettings(patch: UserSettingsUpdate): Promise<UserSettings> {
    const current = await this.getSettings();
    const next = normalizeSettings({ ...current, ...patch, user_id: this.userId });
    assertValidSettings(next);
    writeJson(STORAGE_KEYS.settings, next);
    return next;
  }
}

function integer(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

/** 부분 수정에서도 전달된 필드를 DB 요청 전에 검증한다. */
export function assertValidLogPatch(log: HuntingLogUpdate): void {
  if ('hunting_ground' in log && (typeof log.hunting_ground !== 'string' || !log.hunting_ground.trim()))
    throw new Error('사냥터를 입력해주세요.');
  if ('duration_minutes' in log && !integer(log.duration_minutes, 1, 1440))
    throw new Error('소요 시간은 1~1,440분 사이 정수여야 합니다.');
  if ('pure_meso' in log && !integer(log.pure_meso, 0, Number.MAX_SAFE_INTEGER))
    throw new Error('순메소는 0 이상의 안전한 정수여야 합니다.');
  if ('sol_erda_fragments' in log && !integer(log.sol_erda_fragments, 0, 2147483647))
    throw new Error('조각 수를 확인해주세요.');
  if ('fragment_unit_price' in log && !integer(log.fragment_unit_price, 0, Number.MAX_SAFE_INTEGER))
    throw new Error('조각 단가를 확인해주세요.');
  const exp = log.exp_gained_percent;
  if ('exp_gained_percent' in log && exp !== null &&
      (typeof exp !== 'number' || !Number.isFinite(exp) || exp < 0 || exp > 9999.999 || Math.round(exp * 1000) / 1000 !== exp))
    throw new Error('경험치는 0~9999.999 사이 소수점 세 자리까지 입력해주세요.');
  for (const key of ['meso_rate', 'drop_rate'] as const) {
    if (key in log && log[key] !== null && !integer(log[key], 0, 1000))
      throw new Error('메획과 아획은 0~1000 사이 정수여야 합니다.');
  }
  if ('hunted_at' in log && (typeof log.hunted_at !== 'string' || !Number.isFinite(Date.parse(log.hunted_at))))
    throw new Error('사냥 일시를 확인해주세요.');
}

export function assertValidLog(log: HuntingLogInsert): void {
  for (const key of ['hunting_ground', 'duration_minutes', 'pure_meso', 'sol_erda_fragments', 'fragment_unit_price', 'hunted_at'] as const) {
    if (!(key in log)) throw new Error('필수 기록 항목이 누락되었습니다.');
  }
  assertValidLogPatch(log);
}

export const DUPLICATE_MESSAGE = '이미 저장된 기록이에요. 새로고침해서 확인해주세요.';

export function assertValidBossClear(clear: BossClearInsert): void {
  if (!clear.boss_name.trim() || !clear.difficulty.trim()) throw new Error('보스와 난이도를 확인해주세요.');
  if (!integer(clear.crystal_price, 1, Number.MAX_SAFE_INTEGER)) throw new Error('결정 가격을 확인해주세요.');
  if (!isPartySize(clear.party_size)) throw new Error('파티 인원을 확인해주세요.');
  if (!Number.isFinite(Date.parse(clear.cleared_at)) || !/^\d{4}-\d{2}-\d{2}$/.test(clear.period_start))
    throw new Error('처치 날짜를 확인해주세요.');
}

/** 게스트 모드 저장소 (로그인 전 / Supabase 미설정 시) */
export const localRepository = new LocalStorageRepository();

/** 이 기기에 남아 있는 게스트 데이터 (로그인 후 계정으로 가져오기 대상) */
export const guestData = {
  snapshot(): (string | null)[] {
    return GUEST_KEYS.map(key => localStorage.getItem(key));
  },
  count() {
    try {
      return {
        characters: readJson<Character[]>(STORAGE_KEYS.characters, []).length,
        logs: readJson<HuntingLog[]>(STORAGE_KEYS.logs, []).length,
        hasSettings: readJson<UserSettings | null>(STORAGE_KEYS.settings, null) !== null,
        unavailable: false,
      };
    } catch {
      return { characters: 0, logs: 0, hasSettings: false, unavailable: true };
    }
  },
  clear(snapshot: (string | null)[]): void {
    if (guestData.snapshot().some((raw, i) => raw !== snapshot[i])) {
      throw new Error('이전 중 기기 데이터가 변경되었어요. 다시 가져와 주세요.');
    }
    if (guestData.count().unavailable) throw new Error('손상된 기기 데이터는 삭제할 수 없어요.');
    for (const key of GUEST_KEYS) {
      localStorage.removeItem(key);
    }
  },
};

/** 복구 전 원문과 변경 내역을 먼저 보여준다. 백업에는 인증 정보를 포함하지 않는다. */
export function prepareGuestRecovery() {
  const snapshot = guestData.snapshot();
  const changes: { key: GuestKey; replacement: unknown[] | null; description: string }[] = [];
  const labels = { [STORAGE_KEYS.logs]: '기록', [STORAGE_KEYS.characters]: '캐릭터', [STORAGE_KEYS.settings]: '설정' };
  GUEST_KEYS.forEach((key, i) => {
    const raw = snapshot[i];
    if (raw === null) return;
    try {
      const value = JSON.parse(raw);
      if (key === STORAGE_KEYS.settings) {
        assertValidSettings(value);
      } else if (Array.isArray(value)) {
        const rows = validRows(key, value);
        if (rows.length !== value.length) {
          changes.push({
            key,
            replacement: rows,
            description: `${labels[key]} ${rows.length}건 유지, 오류·중복 ${value.length - rows.length}건 제외`,
          });
        }
      } else {
        throw new Error('목록 형식 오류');
      }
    } catch {
      changes.push({ key, replacement: null, description: `읽을 수 없는 게스트 ${labels[key]} 전체 초기화` });
    }
  });
  return {
    backup: JSON.stringify(Object.fromEntries(GUEST_KEYS.map((key, i) => [key, snapshot[i]])), null, 2),
    summary: changes.map(change => change.description).join(' · '),
    apply() {
      if (guestData.snapshot().some((value, i) => value !== snapshot[i])) {
        throw new Error('백업 후 기기 데이터가 바뀌었어요. 다시 확인하고 백업해주세요.');
      }
      for (const { key, replacement } of changes) {
        if (replacement === null) localStorage.removeItem(key);
        else writeJson(key, replacement);
      }
    },
  };
}

/* ------------------------------------------------------------------ */
/* 기기 로컬 전용 상태 (DB 동기화 대상 아님)                              */
/* ------------------------------------------------------------------ */

export interface UiPrefs {
  selectedCharacterId: UUID | null;
  /** 시작·끝 스샷 OCR 인식 모드 (기기별 기억) */
  ocrMode?: 'local' | 'vision';
}

export const localPrefs = {
  getUi(): UiPrefs {
    const stored = readJson<Partial<UiPrefs> | null>(STORAGE_KEYS.ui, null);
    return { selectedCharacterId: null, ...(stored && typeof stored === 'object' ? stored : {}) };
  },
  /** 기존 값과 병합해 저장 (한 항목만 바꿔도 다른 항목이 지워지지 않도록) */
  setUi(patch: Partial<UiPrefs>): void {
    writePreference(STORAGE_KEYS.ui, { ...localPrefs.getUi(), ...patch });
  },
};
