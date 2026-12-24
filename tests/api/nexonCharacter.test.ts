import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../../api/nexon/character';

const request = () => new Request('http://localhost/api/nexon/character?name=%ED%85%8C%EC%8A%A4%ED%8A%B8');
const nexonError = (status: number, name: string) => Response.json({ error: { name, message: 'upstream detail' } }, { status });

beforeEach(() => vi.stubEnv('NEXON_OPEN_API_KEY', 'test-key'));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('넥슨 오류 구분', () => {
  it.each(['OPENAPI00003', 'OPENAPI00004'])('닉네임 조회의 %s 는 존재하지 않는 캐릭터', async (code) => {
    vi.stubGlobal('fetch', async () => nexonError(400, code));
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
    vi.stubGlobal('fetch', async () => nexonError(status, code));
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
    vi.stubGlobal('fetch', async () => respond());
    const res = await GET(request());
    expect(res.status).toBe(502);
    expect((await res.json()).message).toContain('넥슨 API 응답 오류');
  });

  it('호출 한도 초과는 429', async () => {
    vi.stubGlobal('fetch', async () => nexonError(429, 'OPENAPI00007'));
    expect((await GET(request())).status).toBe(429);
  });

  it('ocid 를 얻은 뒤의 식별자 오류는 캐릭터 없음이 아니라 502', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.includes('/id?') ? Response.json({ ocid: 'real' }) : nexonError(400, 'OPENAPI00003'));
    expect((await GET(request())).status).toBe(502);
  });
});
