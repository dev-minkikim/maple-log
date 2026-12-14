/**
 * 도메인 타입 정의.
 *
 * `Character`, `HuntingLog`, `UserSettings` 는 spec.md 4장의 PostgreSQL(Supabase) 스키마와
 * 컬럼명을 따라 snake_case를 유지한다. 게스트의 user_id는 null이며,
 * 이전 중복 방지용 guest_log_id는 전송 시에만 추가한다.
 *
 * - UUID / TIMESTAMPTZ  → string (ISO 8601)
 * - BIGINT / INT / NUMERIC → number (메소는 최대 수조 단위로 Number.MAX_SAFE_INTEGER 이내)
 * - JSONB → Record<string, number>
 * - TEXT[] → string[]
 */

export type UUID = string;
/** ISO 8601 문자열 (TIMESTAMPTZ) */
export type Timestamp = string;

/* ------------------------------------------------------------------ */
/* 1. characters                                                       */
/* ------------------------------------------------------------------ */
export interface Character {
  id: UUID;
  /** Phase 1 게스트 모드에서는 null */
  user_id: UUID | null;
  ocid: string;
  nickname: string;
  world_name: string;
  job_class: string;
  level: number;
  avatar_url: string | null;
  combat_power: number;
  updated_at: Timestamp;
}

/** INSERT/UPSERT 페이로드 (DB 기본값이 채워지는 컬럼 제외) */
export type CharacterInsert = Omit<Character, 'id' | 'user_id' | 'updated_at'>;

/* ------------------------------------------------------------------ */
/* 2. hunting_logs                                                     */
/* ------------------------------------------------------------------ */
export interface HuntingLog {
  id: UUID;
  user_id: UUID | null;
  /** ON DELETE SET NULL */
  character_id: UUID | null;
  hunting_ground: string;
  /** > 0 */
  duration_minutes: number;
  pure_meso: number;
  sol_erda_fragments: number;
  /** 기록 저장 시점의 조각 단가 스냅샷 */
  fragment_unit_price: number;
  /** NUMERIC(7,3), 선택 입력 */
  exp_gained_percent: number | null;
  meso_rate: number | null;
  drop_rate: number | null;
  memo: string | null;
  hunted_at: Timestamp;
  created_at: Timestamp;
}

export type HuntingLogInsert = Omit<HuntingLog, 'id' | 'user_id' | 'created_at'>;
export type HuntingLogUpdate = Partial<HuntingLogInsert>;

/* ------------------------------------------------------------------ */
/* 3. user_settings                                                    */
/* ------------------------------------------------------------------ */
export interface UserSettings {
  user_id: UUID | null;
  default_fragment_price: number;
  /** { "스카니아": 9800000, ... } */
  world_fragment_prices: Record<string, number>;
  favorite_grounds: string[];
  doping_alert_interval_min: number;
  sound_enabled: boolean;
}

export type UserSettingsUpdate = Partial<Omit<UserSettings, 'user_id'>>;

export const DEFAULT_SETTINGS: UserSettings = {
  user_id: null,
  default_fragment_price: 10_000_000,
  world_fragment_prices: {},
  favorite_grounds: ['아르테리아', '카르시온', '오디움', '도원경'],
  doping_alert_interval_min: 30,
  sound_enabled: true,
};

/* ------------------------------------------------------------------ */
/* 넥슨 프록시 응답 (`GET /api/nexon/character?name=`)                 */
/* ------------------------------------------------------------------ */
export interface NexonCharacterResponse {
  ocid: string;
  nickname: string;
  worldName: string;
  jobClass: string;
  level: number;
  avatarUrl: string | null;
  combatPower: number;
  isMock: boolean;
}

export interface NexonErrorResponse {
  error: string;
  message: string;
}

/** Mock 캐릭터는 ocid가 이 접두사로 시작한다 (DB에 is_mock 컬럼이 없으므로 ocid로 판별). */
export const MOCK_OCID_PREFIX = 'mock-';

export function isMockCharacter(c: Pick<Character, 'ocid'>): boolean {
  return c.ocid.startsWith(MOCK_OCID_PREFIX);
}

export function characterInsertFromApi(res: NexonCharacterResponse): CharacterInsert {
  return {
    ocid: res.ocid,
    nickname: res.nickname,
    world_name: res.worldName,
    job_class: res.jobClass,
    level: res.level,
    avatar_url: res.avatarUrl,
    combat_power: res.combatPower,
  };
}

/* ------------------------------------------------------------------ */
/* UI 전용 타입                                                         */
/* ------------------------------------------------------------------ */
export type TimerStatus = 'idle' | 'running' | 'paused' | 'completed';

export interface PersistedTimerState {
  sessionId: UUID | null;
  status: TimerStatus;
  targetMs: number;
  /** 일시정지 전까지 누적된 시간 */
  accumulatedMs: number;
  /** running 상태일 때 마지막 (재)시작 시각 (epoch ms) */
  startedAt: number | null;
  /** 세션 최초 시작 시각 (기록의 hunted_at 으로 사용) */
  sessionStartedAt: number | null;
  /** 마지막으로 발동한 도핑 알림 회차 */
  lastAlertStep: number;
  /** completed 상태가 목표 도달이 아닌 수동 종료로 생겼는지 */
  endedManually: boolean;
}

export type PeriodFilter = 'month' | 'all';

export interface DashboardFilter {
  period: PeriodFilter;
  /** null = 전체 캐릭터 */
  characterId: UUID | null;
}

export type ToastKind = 'doping' | 'complete' | 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface Toast {
  id: string;
  kind: ToastKind;
  title: string;
  message?: string;
  action?: ToastAction;
  durationMs: number;
}

export type ToastInput = Omit<Toast, 'id' | 'durationMs'> & { durationMs?: number };

/** 기록 모달 열기 옵션 */
export interface LogFormRequest {
  /** 수정 대상. 없으면 새 기록 추가 */
  editing?: HuntingLog;
  /** 새 기록일 때 미리 채울 값 */
  prefill?: Partial<HuntingLogInsert>;
  /** 저장 성공 후 콜백 (예: 타이머 초기화) */
  onSaved?: (log: HuntingLog) => void;
}

/** 열린 기록 모달 상태: openLogForm 호출마다 새 key가 부여돼 모달이 리마운트된다 */
export interface LogFormState extends LogFormRequest {
  key: string;
}
