import { MOCK_OCID_PREFIX, type NexonCharacterResponse, type NexonErrorResponse } from '../types/maple';

const ENDPOINT = '/api/nexon/character';

export class NexonApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'NexonApiError';
    this.status = status;
  }
}

/* ------------------------------------------------------------------ */
/* Mock                                                                */
/* ------------------------------------------------------------------ */

const MOCK_WORLDS = ['스카니아', '베라', '루나', '제니스', '크로아', '유니온', '엘리시움', '리부트'];
const MOCK_JOBS = ['아크메이지(불,독)', '비숍', '나이트로드', '보우마스터', '히어로', '카데나', '아델', '칼리', '호영', '렌'];

/** 닉네임 기반 결정적 해시 (같은 닉네임은 항상 같은 Mock 결과) */
function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createMockCharacter(name: string): NexonCharacterResponse {
  const nickname = name.trim();
  const h = hashString(nickname);
  return {
    ocid: `${MOCK_OCID_PREFIX}${h.toString(16)}`,
    nickname,
    worldName: MOCK_WORLDS[h % MOCK_WORLDS.length],
    jobClass: MOCK_JOBS[(h >>> 4) % MOCK_JOBS.length],
    level: 260 + ((h >>> 8) % 31),
    avatarUrl: null,
    combatPower: 30_000_000 + ((h >>> 12) % 270_000_000),
    isMock: true,
  };
}

/* ------------------------------------------------------------------ */
/* 프록시 호출                                                          */
/* ------------------------------------------------------------------ */

function isCharacterResponse(value: unknown): value is NexonCharacterResponse {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.ocid === 'string' && typeof v.nickname === 'string' && typeof v.level === 'number';
}

/**
 * 캐릭터 조회.
 * - 프록시 정상 응답 → 그대로 반환 (키 미설정 시 프록시가 isMock: true 반환)
 * - 400 / 429 / 502 → NexonApiError (사용자에게 노출할 오류)
 * - 404 / 네트워크 오류 / JSON 아닌 응답(로컬 vite dev 의 SPA 폴백 등) → 로컬 Mock 폴백
 */
export async function fetchCharacter(name: string, signal?: AbortSignal): Promise<NexonCharacterResponse> {
  const trimmed = name.trim();
  if (!trimmed) throw new NexonApiError(400, '닉네임을 입력해주세요.');

  let res: Response;
  try {
    res = await fetch(`${ENDPOINT}?name=${encodeURIComponent(trimmed)}`, {
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return createMockCharacter(trimmed);
  }

  const isJson = (res.headers.get('content-type') ?? '').includes('application/json');

  if (res.status === 404 || !isJson) {
    return createMockCharacter(trimmed);
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return createMockCharacter(trimmed);
  }

  if (res.ok && isCharacterResponse(body)) return body;

  const message =
    (body as Partial<NexonErrorResponse> | null)?.message ??
    (res.status === 429
      ? '넥슨 API 호출 한도를 초과했습니다. 잠시 후 다시 시도해주세요.'
      : res.status === 400
        ? '존재하지 않는 캐릭터입니다.'
        : '넥슨 API 응답에 문제가 발생했습니다.');
  throw new NexonApiError(res.ok ? 502 : res.status, message);
}
