/**
 * Vercel Serverless Function: POST /api/ocr/snapshot
 *
 * 메이플스토리 게임 화면 스크린샷 한 장을 Gemini Vision 으로 읽어
 * 인벤토리 메소 · 솔 에르다 조각 수 · 경험치(%) · 레벨을 돌려준다. (재획 시작·끝 두 장의 차이는 클라이언트가 계산)
 *
 * 요청:  Authorization: Bearer <Supabase access_token>
 *        { "imageBase64": string, "mimeType": "image/png" | "image/jpeg" | "image/webp" }
 * 응답:  { meso, fragments, expPercent, level, rawText }  (찾지 못한 값은 null)
 *
 * 처리 순서: 키 확인(503) → 로그인 토큰 검증(401/502/503) → 입력 검증(400) → Gemini 호출(429/502)
 * - 공개 엔드포인트로 Gemini 한도를 소진당하지 않도록 로그인 사용자만 허용한다.
 * - POST 외 메서드는 Vercel 런타임 기본 405 처리에 맡긴다.
 * - 클라이언트 번들과 섞이지 않도록 src/ 를 import 하지 않는다.
 */

import { ProxyError, verifyUser } from '../_auth.js';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = 'gemini-2.5-flash';
/** Vercel 요청 본문 4.5MB 제한에서 JSON 래핑 여유분을 뺀 Base64 길이 상한 (클라이언트와 같은 값) */
export const MAX_BASE64_LENGTH = 3_500_000;
const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_RAW_TEXT = 4000;

export interface SnapshotOcrPayload {
  meso: number | null;
  fragments: number | null;
  expPercent: number | null;
  level: number | null;
  rawText: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function errorResponse(err: ProxyError): Response {
  const body: Record<string, unknown> = { error: err.code, message: err.message };
  if (err.code === 'NOT_CONFIGURED') body.configured = false;
  return json(body, err.status);
}

/* ------------------------------------------------------------------ */
/* 사용자별 호출 한도                                                   */
/* ------------------------------------------------------------------ */

// 서버리스 인스턴스 단위 제한. 여러 인스턴스 사이의 합산 한도는 별도 저장소가 필요하다.
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 12;
const limits = new Map<string, { until: number; count: number }>();
let nextCleanup = 0;

function checkQuota(userId: string) {
  const now = Date.now();
  if (now >= nextCleanup) {
    for (const [id, entry] of limits) if (entry.until <= now) limits.delete(id);
    nextCleanup = now + WINDOW_MS;
  }
  const entry = limits.get(userId);
  if (!entry || entry.until <= now) {
    limits.set(userId, { count: 1, until: now + WINDOW_MS });
    return;
  }
  if (entry.count >= MAX_REQUESTS) {
    throw new ProxyError(429, 'RATE_LIMITED', 'AI 분석 호출 한도를 초과했습니다. 잠시 후 다시 시도해주세요.');
  }
  entry.count++;
}

/* ------------------------------------------------------------------ */
/* 입력 검증                                                            */
/* ------------------------------------------------------------------ */

async function readInput(request: Request): Promise<{ imageBase64: string; mimeType: string }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ProxyError(400, 'BAD_REQUEST', '요청 본문이 올바른 JSON이 아닙니다.');
  }
  const { imageBase64, mimeType } = (body ?? {}) as { imageBase64?: unknown; mimeType?: unknown };
  if (typeof imageBase64 !== 'string' || !imageBase64 || typeof mimeType !== 'string' || !mimeType) {
    throw new ProxyError(400, 'BAD_REQUEST', 'imageBase64와 mimeType이 필요합니다.');
  }
  if (!ALLOWED_MIME.has(mimeType)) {
    throw new ProxyError(400, 'BAD_REQUEST', 'PNG, JPEG, WebP 이미지만 지원합니다.');
  }
  // data URL 로 보내도 허용
  const data = imageBase64.replace(/^data:[^;,]+;base64,/, '');
  if (data.length > MAX_BASE64_LENGTH) {
    throw new ProxyError(400, 'BAD_REQUEST', '이미지가 너무 큽니다.');
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    throw new ProxyError(400, 'BAD_REQUEST', '이미지 데이터(Base64) 형식이 올바르지 않습니다.');
  }
  return { imageBase64: data, mimeType };
}

/* ------------------------------------------------------------------ */
/* Gemini                                                               */
/* ------------------------------------------------------------------ */

const PROMPT = `이 이미지는 메이플스토리 게임 화면 스크린샷이다. 화면에 보이는 값만 읽어서 JSON으로 답하라.
- meso: 인벤토리 창 아래쪽 금화 아이콘 옆의 보유 메소. 정수로 환산 (예: "8236만 3410" → 82363410). 메이플포인트(P 아이콘)는 쓰지 말 것
- fragments: 솔 에르다 창에서 "숫자/1000" 게이지 오른쪽에 있는 솔 에르다 조각 개수 정수. 게이지 숫자(예: 370/1000)는 쓰지 말 것
- expPercent: 화면 맨 아래 경험치 바의 대괄호 안 퍼센트 (예: "182,834,467,399,207 [56.476%]" → 56.476). 소수점 셋째 자리까지
- level: 화면 왼쪽 아래 내 캐릭터 레벨 (예: "Lv.291" → 291). 다른 캐릭터 이름표의 레벨은 쓰지 말 것
- rawText: 위 값을 읽은 근거 텍스트를 줄 단위로
보이지 않거나 확실하지 않은 값은 null로 둔다. 추측하지 말 것.`;

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    meso: { type: 'NUMBER', nullable: true },
    fragments: { type: 'NUMBER', nullable: true },
    expPercent: { type: 'NUMBER', nullable: true },
    level: { type: 'NUMBER', nullable: true },
    rawText: { type: 'STRING' },
  },
  required: ['meso', 'fragments', 'expPercent', 'level', 'rawText'],
};

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
}

async function callGemini(apiKey: string, model: string, imageBase64: string, mimeType: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      signal: AbortSignal.timeout(20_000),
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: PROMPT }, { inlineData: { mimeType, data: imageBase64 } }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA },
      }),
    });
  } catch {
    throw new ProxyError(502, 'UPSTREAM_ERROR', 'AI 분석 서버에 연결할 수 없습니다.');
  }

  // Gemini 원문 에러(키·프로젝트 정보가 섞일 수 있음)는 클라이언트에 노출하지 않는다
  if (res.status === 429) {
    throw new ProxyError(429, 'RATE_LIMITED', 'AI 분석 호출 한도를 초과했습니다. 잠시 후 다시 시도해주세요.');
  }
  if (!res.ok) throw new ProxyError(502, 'UPSTREAM_ERROR', `AI 분석 서버 오류 (${res.status})`);

  let data: GeminiResponse;
  try {
    data = (await res.json()) as GeminiResponse;
  } catch {
    throw new ProxyError(502, 'UPSTREAM_ERROR', 'AI 분석 응답을 해석할 수 없습니다.');
  }
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ProxyError(502, 'UPSTREAM_ERROR', 'AI 분석 응답을 해석할 수 없습니다.');
  }
}

/** 숫자 또는 "1,234" 문자열 → number, 그 외 null */
function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim()) {
    const n = Number(v.replace(/[,\s]/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Gemini 응답 정규화 (범위 밖 → null) */
export function normalizeGeminiResult(raw: unknown): SnapshotOcrPayload {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const int = (v: unknown, min: number, max: number) => {
    const n = toNumber(v);
    if (n === null) return null;
    const i = Math.round(n);
    return i >= min && i <= max && Number.isSafeInteger(i) ? i : null;
  };
  const e = toNumber(r.expPercent);
  const exp = e === null ? null : Math.round(e * 1000) / 1000;

  return {
    meso: int(r.meso, 0, Number.MAX_SAFE_INTEGER),
    fragments: int(r.fragments, 0, 1_000_000),
    expPercent: exp !== null && exp >= 0 && exp <= 100 ? exp : null,
    level: int(r.level, 1, 300),
    rawText: typeof r.rawText === 'string' ? r.rawText.slice(0, MAX_RAW_TEXT) : '',
  };
}

/* ------------------------------------------------------------------ */
/* Handler                                                             */
/* ------------------------------------------------------------------ */

export async function POST(request: Request): Promise<Response> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return errorResponse(new ProxyError(503, 'NOT_CONFIGURED', 'GEMINI_API_KEY가 설정되지 않았습니다.'));
  }

  try {
    const userId = await verifyUser(request);
    const { imageBase64, mimeType } = await readInput(request);
    checkQuota(userId);
    const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
    const result = await callGemini(apiKey, model, imageBase64, mimeType);
    return json(normalizeGeminiResult(result));
  } catch (err) {
    if (err instanceof ProxyError) return errorResponse(err);
    return errorResponse(new ProxyError(502, 'UPSTREAM_ERROR', 'AI 분석 처리 중 알 수 없는 오류가 발생했습니다.'));
  }
}
