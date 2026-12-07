import {
  DEFAULT_SETTINGS,
  type Character,
  type CharacterInsert,
  type HuntingLog,
  type HuntingLogInsert,
  type HuntingLogUpdate,
  type PersistedTimerState,
  type UserSettings,
  type UserSettingsUpdate,
  type UUID,
} from '../types/maple';

/**
 * 저장소 추상화.
 *
 * 모든 메서드는 Promise를 반환하며 메서드 이름·시그니처는 Supabase 테이블 연산에 대응한다.
 *   getCharacters      → select * from characters order by updated_at desc
 *   upsertCharacter    → upsert characters on conflict (user_id, ocid)
 *   deleteCharacter    → delete from characters (hunting_logs.character_id → NULL)
 *   getLogs            → select * from hunting_logs order by hunted_at desc
 *   createLog / updateLog / deleteLog
 *   bulkCreateLogs     → insert into hunting_logs values (...), (...)  (게스트 기록 이전용)
 *   getSettings / updateSettings → user_settings (없으면 기본값)
 *
 * 구현체
 *   - LocalStorageRepository (이 파일): 게스트 모드
 *   - SupabaseRepository (supabaseRepository.ts): 로그인 시 클라우드 동기화
 * 어떤 구현을 쓸지는 AuthContext의 세션 상태에 따라 main.tsx 의 DataProvider 가 결정한다.
 */
export interface MapleLogRepository {
  getCharacters(): Promise<Character[]>;
  upsertCharacter(input: CharacterInsert): Promise<Character>;
  deleteCharacter(id: UUID): Promise<void>;

  getLogs(): Promise<HuntingLog[]>;
  createLog(input: HuntingLogInsert): Promise<HuntingLog>;
  bulkCreateLogs(inputs: HuntingLogInsert[]): Promise<HuntingLog[]>;
  updateLog(id: UUID, patch: HuntingLogUpdate): Promise<HuntingLog>;
  deleteLog(id: UUID): Promise<void>;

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
  settings: `${KEY_PREFIX}user_settings`,
  timer: `${KEY_PREFIX}timer`,
  ui: `${KEY_PREFIX}ui`,
} as const;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    // 용량 초과·프라이빗 모드 등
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

function normalizeSettings(raw: Partial<UserSettings> | null): UserSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...(raw ?? {}),
    world_fragment_prices: { ...(raw?.world_fragment_prices ?? DEFAULT_SETTINGS.world_fragment_prices) },
    favorite_grounds: [...(raw?.favorite_grounds ?? DEFAULT_SETTINGS.favorite_grounds)],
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
    writeJson(
      STORAGE_KEYS.characters,
      list.filter((c) => c.id !== id),
    );
    // ON DELETE SET NULL
    const logs = readJson<HuntingLog[]>(STORAGE_KEYS.logs, []);
    if (logs.some((l) => l.character_id === id)) {
      writeJson(
        STORAGE_KEYS.logs,
        logs.map((l) => (l.character_id === id ? { ...l, character_id: null } : l)),
      );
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

  async getSettings(): Promise<UserSettings> {
    return normalizeSettings(readJson<Partial<UserSettings> | null>(STORAGE_KEYS.settings, null));
  }

  async updateSettings(patch: UserSettingsUpdate): Promise<UserSettings> {
    const current = await this.getSettings();
    const next = normalizeSettings({ ...current, ...patch, user_id: this.userId });
    writeJson(STORAGE_KEYS.settings, next);
    return next;
  }
}

/** DB CHECK 제약과 동일한 검증 */
export function assertValidLog(log: HuntingLogInsert): void {
  if (!log.hunting_ground.trim()) throw new Error('사냥터를 입력해주세요.');
  if (!Number.isInteger(log.duration_minutes) || log.duration_minutes <= 0) {
    throw new Error('소요 시간은 1분 이상의 정수여야 합니다.');
  }
}

/** 게스트 모드 저장소 (로그인 전 / Supabase 미설정 시) */
export const localRepository: MapleLogRepository = new LocalStorageRepository();

/** 이 기기에 남아 있는 게스트 데이터 (로그인 후 계정으로 가져오기 대상) */
export const guestData = {
  count(): { characters: number; logs: number; hasSettings: boolean } {
    return {
      characters: readJson<Character[]>(STORAGE_KEYS.characters, []).length,
      logs: readJson<HuntingLog[]>(STORAGE_KEYS.logs, []).length,
      hasSettings: localStorage.getItem(STORAGE_KEYS.settings) !== null,
    };
  },
  isEmpty(): boolean {
    const c = guestData.count();
    return c.characters === 0 && c.logs === 0;
  },
  clear(): void {
    for (const key of [STORAGE_KEYS.characters, STORAGE_KEYS.logs, STORAGE_KEYS.settings]) {
      try {
        localStorage.removeItem(key);
      } catch {
        /* noop */
      }
    }
  },
};

/* ------------------------------------------------------------------ */
/* 기기 로컬 전용 상태 (DB 동기화 대상 아님)                              */
/* ------------------------------------------------------------------ */

export interface UiPrefs {
  selectedCharacterId: UUID | null;
}

export const localPrefs = {
  getUi(): UiPrefs {
    return readJson<UiPrefs>(STORAGE_KEYS.ui, { selectedCharacterId: null });
  },
  setUi(prefs: UiPrefs): void {
    writeJson(STORAGE_KEYS.ui, prefs);
  },
  getTimer(): PersistedTimerState | null {
    return readJson<PersistedTimerState | null>(STORAGE_KEYS.timer, null);
  },
  setTimer(state: PersistedTimerState): void {
    writeJson(STORAGE_KEYS.timer, state);
  },
  clearTimer(): void {
    try {
      localStorage.removeItem(STORAGE_KEYS.timer);
    } catch {
      /* noop */
    }
  },
};
