import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_BASE64_LENGTH, normalizeGeminiResult, POST } from '../../api/ocr/snapshot';

const SUPABASE_URL = 'https://example-project.supabase.co';
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function req(body: unknown, token: string | null = 'good-token'): Request {
  return new Request('http://localhost/api/ocr/snapshot', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const okBody = { imageBase64: PNG_1PX, mimeType: 'image/png' };

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function geminiRes(payload: unknown): Response {
  return jsonRes({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] });
}

/** fetch mock: Supabase /auth/v1/user 와 Gemini 를 URL 로 구분 */
function mockFetch({ auth, gemini }: { auth?: () => Response | Promise<Response>; gemini?: () => Response | Promise<Response> }) {
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(`${SUPABASE_URL}/auth/v1/user`)) return (auth ?? (() => jsonRes({ id: 'user-1' })))();
    if (url.includes('generativelanguage.googleapis.com')) {
      return (gemini ?? (() => geminiRes({ meso: 82363410, fragments: 24, expPercent: 56.476, level: 291, rawText: 'ok' })))();
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

async function bodyOf(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

describe('POST /api/ocr/snapshot', () => {
  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
    vi.stubEnv('GEMINI_MODEL', '');
    vi.stubEnv('SUPABASE_URL', SUPABASE_URL);
    vi.stubEnv('SUPABASE_ANON_KEY', 'anon-key');
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('사용자별 1분 12회 제한, 다른 사용자와 다음 구간은 허용', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(2_000_000_000_000);
    try {
      let id = 'limited';
      const gemini = vi.fn(() => geminiRes({}));
      mockFetch({ auth: () => jsonRes({ id }), gemini });
      for (let n = 0; n < 12; n++) expect((await POST(req(okBody))).status).toBe(200);
      expect((await POST(req(okBody, 'refreshed-token'))).status).toBe(429);
      expect(gemini).toHaveBeenCalledTimes(12);
      id = 'other';
      expect((await POST(req(okBody))).status).toBe(200);
      id = 'limited';
      now.mockReturnValue(2_000_000_060_000);
      expect((await POST(req(okBody))).status).toBe(200);
    } finally {
      now.mockRestore();
    }
  });

  it.each([5000, 20000])('외부 요청 %i ms 타임아웃 시 502', async timeout => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms =>
      ms === timeout ? AbortSignal.abort(new DOMException('timeout', 'TimeoutError')) : new AbortController().signal);
    try {
      vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
        init.signal?.throwIfAborted();
        return jsonRes({ id: 'timeout-user' });
      });
      expect((await POST(req(okBody))).status).toBe(502);
      expect(timeoutSpy).toHaveBeenCalledWith(timeout);
    } finally {
      timeoutSpy.mockRestore();
    }
  });

  it('GEMINI_API_KEY 미설정 → 503 NOT_CONFIGURED', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const fetchMock = mockFetch({});
    const res = await POST(req(okBody));
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await bodyOf(res)).toEqual({
      error: 'NOT_CONFIGURED',
      configured: false,
      message: 'GEMINI_API_KEY가 설정되지 않았습니다.',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Supabase 설정 누락 → 503', async () => {
    vi.stubEnv('SUPABASE_URL', '');
    mockFetch({});
    const res = await POST(req(okBody));
    expect(res.status).toBe(503);
    expect((await bodyOf(res)).error).toBe('NOT_CONFIGURED');
  });

  it('VITE_ 접두사 Supabase 값도 사용', async () => {
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_ANON_KEY', '');
    vi.stubEnv('VITE_SUPABASE_URL', SUPABASE_URL);
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    mockFetch({});
    expect((await POST(req(okBody))).status).toBe(200);
  });

  it('토큰 없음 → 401 (Gemini 호출 안 함)', async () => {
    const fetchMock = mockFetch({});
    const res = await POST(req(okBody, null));
    expect(res.status).toBe(401);
    expect((await bodyOf(res)).error).toBe('UNAUTHORIZED');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('무효 토큰 → 401', async () => {
    mockFetch({ auth: () => jsonRes({ msg: 'invalid JWT' }, 401) });
    expect((await POST(req(okBody, 'bad'))).status).toBe(401);
  });

  it('Supabase 인증 서버 오류 → 502', async () => {
    mockFetch({ auth: () => jsonRes({}, 500) });
    expect((await POST(req(okBody))).status).toBe(502);
    mockFetch({
      auth: () => {
        throw new TypeError('network');
      },
    });
    expect((await POST(req(okBody))).status).toBe(502);
  });

  it.each([
    ['필드 누락', { mimeType: 'image/png' }],
    ['허용 안 된 mimeType', { imageBase64: PNG_1PX, mimeType: 'image/gif' }],
    ['3.5MB 초과', { imageBase64: 'A'.repeat(MAX_BASE64_LENGTH + 4), mimeType: 'image/png' }],
    ['Base64 형식 오류', { imageBase64: '<<not base64>>', mimeType: 'image/png' }],
    ['JSON 아님', '{oops'],
  ])('%s → 400', async (_label, body) => {
    mockFetch({});
    const res = await POST(req(body));
    expect(res.status).toBe(400);
    expect((await bodyOf(res)).error).toBe('BAD_REQUEST');
  });

  it('정상 → 정규화 결과, 키는 헤더로만 전달, 기본 모델', async () => {
    const fetchMock = mockFetch({});
    const res = await POST(req(okBody));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await bodyOf(res)).toEqual({ meso: 82363410, fragments: 24, expPercent: 56.476, level: 291, rawText: 'ok' });

    const geminiCall = fetchMock.mock.calls.find(([u]) => String(u).includes('generativelanguage'));
    expect(geminiCall).toBeDefined();
    const [url, init] = geminiCall as unknown as [string, RequestInit];
    expect(url).toContain('/models/gemini-2.5-flash:generateContent');
    expect(url).not.toContain('test-gemini-key');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-gemini-key');
    const sent = JSON.parse(String(init.body)) as {
      generationConfig: { responseMimeType: string };
      contents: Array<{ parts: Array<{ inlineData?: { mimeType: string; data: string } }> }>;
    };
    expect(sent.generationConfig.responseMimeType).toBe('application/json');
    expect(sent.contents[0].parts[1].inlineData).toEqual({ mimeType: 'image/png', data: PNG_1PX });
  });

  it('GEMINI_MODEL 지정 시 해당 모델 사용', async () => {
    vi.stubEnv('GEMINI_MODEL', 'gemini-custom');
    const fetchMock = mockFetch({});
    await POST(req(okBody));
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/models/gemini-custom:generateContent'))).toBe(true);
  });

  it('범위 밖 값은 null', async () => {
    mockFetch({ gemini: () => geminiRes({ meso: -1, fragments: -3, expPercent: 123.4, level: 999, rawText: 'x' }) });
    expect(await bodyOf(await POST(req(okBody)))).toEqual({
      meso: null,
      fragments: null,
      expPercent: null,
      level: null,
      rawText: 'x',
    });
  });

  it('Gemini 429 → 429, 5xx → 502 (원문 에러 미노출)', async () => {
    mockFetch({ gemini: () => jsonRes({ error: { message: 'quota for project secret-123' } }, 429) });
    const r429 = await POST(req(okBody));
    expect(r429.status).toBe(429);
    expect(JSON.stringify(await bodyOf(r429))).not.toContain('secret-123');

    mockFetch({ gemini: () => jsonRes({ error: { message: 'internal secret-456' } }, 500) });
    const r502 = await POST(req(okBody));
    expect(r502.status).toBe(502);
    expect(JSON.stringify(await bodyOf(r502))).not.toContain('secret-456');
  });

  it('Gemini 응답이 JSON 이 아니면 502', async () => {
    mockFetch({ gemini: () => jsonRes({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] }) });
    expect((await POST(req(okBody))).status).toBe(502);
  });
});

describe('normalizeGeminiResult', () => {
  it('문자열 숫자·소수 반올림', () => {
    expect(normalizeGeminiResult({ meso: '82,363,410', fragments: '24', expPercent: 56.4761, level: 291.2, rawText: 'r' })).toEqual({
      meso: 82363410,
      fragments: 24,
      expPercent: 56.476,
      level: 291,
      rawText: 'r',
    });
  });

  it('잘못된 입력은 모두 null', () => {
    expect(normalizeGeminiResult(null)).toEqual({ meso: null, fragments: null, expPercent: null, level: null, rawText: '' });
  });
});
