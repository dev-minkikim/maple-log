import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../../api/nexon/character';

const SUPABASE_URL = 'https://example-project.supabase.co';
const request = (token: string | null = 'good-token') =>
  new Request('http://localhost/api/nexon/character?name=%ED%85%8C%EC%8A%A4%ED%8A%B8', {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
const nexonError = (status: number, name: string) => Response.json({ error: { name, message: 'upstream detail' } }, { status });

/** 로그인 확인 요청은 auth, 넥슨 요청은 nexon 이 응답한다 */
function mockFetch(nexon: (url: string) => Response, auth: () => Response = () => Response.json({ id: 'user-1' })) {
  const nexonFetch = vi.fn(nexon);
  vi.stubGlobal('fetch', async (url: string) =>
    url.startsWith(`${SUPABASE_URL}/auth/v1/user`) ? auth() : nexonFetch(url));
  return nexonFetch;
}

beforeEach(() => {
  vi.stubEnv('NEXON_OPEN_API_KEY', 'test-key');
  vi.stubEnv('SUPABASE_URL', SUPABASE_URL);
  vi.stubEnv('SUPABASE_ANON_KEY', 'anon-key');
  vi.stubEnv('VITE_SUPABASE_URL', '');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('넥슨 오류 구분', () => {
  it.each(['OPENAPI00003', 'OPENAPI00004'])('닉네임 조회의 %s 는 존재하지 않는 캐릭터', async (code) => {
    mockFetch(() => nexonError(400, code));
    const res = await GET(request());
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'NOT_FOUND', message: '존재하지 않는 캐릭터입니다.' });
  });

  it.each([
    [403, 'OPENAPI00002', 'API 키'],
    [400, 'OPENAPI00005', 'API 키'],
    [400, 'OPENAPI00009', '데이터를 준비 중'],
    [400, 'OPENAPI00010', '게임 점검 중'],
    [503, 'OPENAPI00011', 'API 점검 중'],
  ])('%s %s 는 원인을 안내하는 502', async (status, code, text) => {
    mockFetch(() => nexonError(status, code));
    const res = await GET(request());
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toBe('UPSTREAM_ERROR');
    expect(body.message).toContain(text);
  });

  it.each([
    () => nexonError(400, 'OPENAPI99999'),
    () => new Response('<html>', { status: 400 }),
    () => Response.json(null, { status: 404 }),
  ])('알 수 없는 오류를 캐릭터 없음으로 단정하지 않는다', async (respond) => {
    mockFetch(() => respond());
    const res = await GET(request());
    expect(res.status).toBe(502);
    expect((await res.json()).message).toContain('넥슨 API 응답 오류');
  });

  it('호출 한도 초과는 429', async () => {
    mockFetch(() => nexonError(429, 'OPENAPI00007'));
    expect((await GET(request())).status).toBe(429);
  });

  it('ocid 를 얻은 뒤의 식별자 오류는 캐릭터 없음이 아니라 502', async () => {
    mockFetch((url) =>
      url.includes('/id?') ? Response.json({ ocid: 'real' }) : nexonError(400, 'OPENAPI00003'));
    expect((await GET(request())).status).toBe(502);
  });
});

describe('로그인 확인', () => {
  const nexonOk = (url: string) =>
    url.includes('/id?') ? Response.json({ ocid: 'real' }) : Response.json({ character_name: '테스트', character_level: 280 });

  it('로그인한 사용자는 조회할 수 있고 공용 캐시에 남기지 않는다', async () => {
    mockFetch(nexonOk);
    const res = await GET(request());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ocid: 'real', level: 280, isMock: false });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('토큰이 없으면 401, 넥슨은 호출하지 않는다', async () => {
    const nexon = mockFetch(nexonOk);
    const res = await GET(request(null));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'UNAUTHORIZED', message: '로그인이 필요합니다.' });
    expect(nexon).not.toHaveBeenCalled();
  });

  it('만료된 토큰은 401, 넥슨은 호출하지 않는다', async () => {
    const nexon = mockFetch(nexonOk, () => Response.json({}, { status: 401 }));
    expect((await GET(request('expired'))).status).toBe(401);
    expect(nexon).not.toHaveBeenCalled();
  });

  it('Supabase 설정이 없으면 503, 넥슨은 호출하지 않는다', async () => {
    vi.stubEnv('SUPABASE_URL', '');
    const nexon = mockFetch(nexonOk);
    expect((await GET(request())).status).toBe(503);
    expect(nexon).not.toHaveBeenCalled();
  });

  it('넥슨 키가 없을 때의 Mock 도 로그인이 필요하다', async () => {
    vi.stubEnv('NEXON_OPEN_API_KEY', '');
    mockFetch(nexonOk);
    expect((await GET(request(null))).status).toBe(401);
    expect(await (await GET(request())).json()).toMatchObject({ isMock: true });
  });
});
