/**
 * Vercel Serverless Function: GET /api/nexon/character?name={닉네임}
 *
 * - NEXON_OPEN_API_KEY 미설정 → 개발용 Mock 캐릭터 반환 (isMock: true)
 * - 설정 → 넥슨 Open API 호출
 *     1) /maplestory/v1/id               → ocid
 *     2) /maplestory/v1/character/basic  ┐ 병렬
 *        /maplestory/v1/character/stat   ┘ (final_stat 의 "전투력", 실패 시 0)
 * - 에러: 400(닉네임 누락/존재하지 않는 캐릭터) · 429(호출 한도 초과) · 502(키 오류·점검 등 넥슨 API 응답 오류)
 *
 * Vercel Node.js 런타임의 Web 표준 핸들러 시그니처(`export function GET(request: Request)`)를 사용하므로
 * 별도 의존성(@vercel/node)이 필요 없다. 클라이언트 번들과 섞이지 않도록 src/ 를 import 하지 않는다.
 */

const NEXON_BASE = 'https://open.api.nexon.com/maplestory/v1';
const MOCK_OCID_PREFIX = 'mock-';

interface CharacterPayload {
  ocid: string;
  nickname: string;
  worldName: string;
  jobClass: string;
  level: number;
  avatarUrl: string | null;
  combatPower: number;
  isMock: boolean;
}

type ErrorCode = 'BAD_REQUEST' | 'NOT_FOUND' | 'RATE_LIMITED' | 'UPSTREAM_ERROR';

class ProxyError extends Error {
  readonly status: 400 | 429 | 502;
  readonly code: ErrorCode;
  constructor(status: 400 | 429 | 502, code: ErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extraHeaders },
  });
}

function errorResponse(err: ProxyError): Response {
  return json({ error: err.code, message: err.message }, err.status, { 'cache-control': 'no-store' });
}

/* ------------------------------------------------------------------ */
/* Mock (src/services/nexonApi.ts 의 로컬 폴백과 같은 규칙)              */
/* ------------------------------------------------------------------ */

const MOCK_WORLDS = ['스카니아', '베라', '루나', '제니스', '크로아', '유니온', '엘리시움', '리부트'];
const MOCK_JOBS = ['아크메이지(불,독)', '비숍', '나이트로드', '보우마스터', '히어로', '카데나', '아델', '칼리', '호영', '렌'];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mockCharacter(nickname: string): CharacterPayload {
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
/* Nexon Open API                                                      */
/* ------------------------------------------------------------------ */

interface NexonIdResponse {
  ocid?: string;
}

interface NexonBasicResponse {
  character_name?: string;
  world_name?: string;
  character_class?: string;
  character_level?: number;
  character_image?: string;
}

interface NexonStatResponse {
  final_stat?: Array<{ stat_name?: string; stat_value?: string | number | null }>;
}

/** 넥슨 오류 코드별 안내 (https://openapi.nexon.com/ko/guide/request-api/) */
const NEXON_ERROR_MESSAGE: Record<string, string> = {
  OPENAPI00002: '넥슨 API 권한이 없습니다. API 키 설정을 확인해주세요.',
  OPENAPI00005: '넥슨 API 키가 올바르지 않습니다. API 키 설정을 확인해주세요.',
  OPENAPI00009: '넥슨에서 데이터를 준비 중입니다. 잠시 후 다시 시도해주세요.',
  OPENAPI00010: '게임 점검 중입니다. 점검이 끝난 뒤 다시 시도해주세요.',
  OPENAPI00011: '넥슨 API 점검 중입니다. 잠시 후 다시 시도해주세요.',
};
/** 닉네임 조회 단계에서만 "존재하지 않는 캐릭터"로 보는 코드 (유효하지 않은 식별자·파라미터) */
const NOT_FOUND_CODES = new Set(['OPENAPI00003', 'OPENAPI00004']);

async function callNexon<T>(path: string, apiKey: string, isLookup = false): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${NEXON_BASE}${path}`, {
      headers: { 'x-nxopen-api-key': apiKey, accept: 'application/json' },
    });
  } catch {
    throw new ProxyError(502, 'UPSTREAM_ERROR', '넥슨 API에 연결할 수 없습니다.');
  }

  if (res.status === 429) {
    throw new ProxyError(429, 'RATE_LIMITED', '넥슨 API 호출 한도를 초과했습니다. 잠시 후 다시 시도해주세요.');
  }
  if (!res.ok) {
    // 400 에는 잘못된 키·점검 등도 섞여 있으므로 상태가 아니라 오류 코드로 구분한다
    const body = (await res.json().catch(() => null)) as { error?: { name?: string } } | null;
    const code = body?.error?.name ?? '';
    if (isLookup && NOT_FOUND_CODES.has(code)) {
      throw new ProxyError(400, 'NOT_FOUND', '존재하지 않는 캐릭터입니다.');
    }
    throw new ProxyError(502, 'UPSTREAM_ERROR', NEXON_ERROR_MESSAGE[code] ?? `넥슨 API 응답 오류 (${res.status})`);
  }

  try {
    return (await res.json()) as T;
  } catch {
    throw new ProxyError(502, 'UPSTREAM_ERROR', '넥슨 API 응답을 해석할 수 없습니다.');
  }
}

/** final_stat 배열에서 전투력 안전 추출 ("1,234,567" / 숫자 / 누락 → 0) */
function parseCombatPower(stat: NexonStatResponse | null): number {
  const entry = stat?.final_stat?.find((s) => s?.stat_name === '전투력');
  if (!entry || entry.stat_value == null) return 0;
  const n = Number(String(entry.stat_value).replace(/[,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

async function fetchFromNexon(nickname: string, apiKey: string): Promise<CharacterPayload> {
  const idRes = await callNexon<NexonIdResponse>(`/id?character_name=${encodeURIComponent(nickname)}`, apiKey, true);
  const ocid = idRes.ocid;
  if (!ocid) throw new ProxyError(400, 'NOT_FOUND', '존재하지 않는 캐릭터입니다.');

  const q = `?ocid=${encodeURIComponent(ocid)}`;
  const [basic, stat] = await Promise.all([
    callNexon<NexonBasicResponse>(`/character/basic${q}`, apiKey),
    // 전투력은 부가 정보: 실패해도 0 처리 (단, 호출 한도 초과는 그대로 전달)
    callNexon<NexonStatResponse>(`/character/stat${q}`, apiKey).catch((err: unknown) => {
      if (err instanceof ProxyError && err.status === 429) throw err;
      return null;
    }),
  ]);

  return {
    ocid,
    nickname: basic.character_name ?? nickname,
    worldName: basic.world_name ?? '알 수 없음',
    jobClass: basic.character_class ?? '알 수 없음',
    level: Number.isFinite(Number(basic.character_level)) ? Number(basic.character_level) : 0,
    avatarUrl: basic.character_image || null,
    combatPower: parseCombatPower(stat),
    isMock: false,
  };
}

/* ------------------------------------------------------------------ */
/* Handler                                                             */
/* ------------------------------------------------------------------ */

export async function GET(request: Request): Promise<Response> {
  const name = new URL(request.url).searchParams.get('name')?.trim() ?? '';
  if (!name) {
    return errorResponse(new ProxyError(400, 'BAD_REQUEST', '닉네임(name)을 입력해주세요.'));
  }

  const apiKey = process.env.NEXON_OPEN_API_KEY;
  if (!apiKey) {
    return json(mockCharacter(name), 200, { 'cache-control': 'no-store' });
  }

  try {
    const payload = await fetchFromNexon(name, apiKey);
    // 넥슨 데이터는 수 분 단위로 갱신되므로 짧게 CDN 캐시
    return json(payload, 200, { 'cache-control': 's-maxage=300, stale-while-revalidate=600' });
  } catch (err) {
    if (err instanceof ProxyError) return errorResponse(err);
    return errorResponse(new ProxyError(502, 'UPSTREAM_ERROR', '넥슨 API 처리 중 알 수 없는 오류가 발생했습니다.'));
  }
}
