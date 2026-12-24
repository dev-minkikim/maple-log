import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCharacter, createMockCharacter } from './nexonApi';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('배포 환경', () => {
  it.each([
    () => new Response('timeout', { status: 504, headers: { 'content-type': 'text/plain' } }),
    () => new Response('', { status: 404 }),
    () => Promise.reject(new TypeError('network')),
  ])('프록시 장애 시 최초 검색도 Mock 으로 대체하지 않는다', async respond => {
    vi.stubEnv('DEV', false);
    vi.stubGlobal('fetch', respond);
    await expect(fetchCharacter('테스트')).rejects.toThrow('불러오지 못했습니다');
  });

  it('키 미설정 프록시가 보낸 Mock 응답은 그대로 허용한다', async () => {
    vi.stubEnv('DEV', false);
    const mock = createMockCharacter('테스트');
    vi.stubGlobal('fetch', () => Response.json(mock));
    expect(await fetchCharacter('테스트')).toEqual(mock);
  });
});

describe('캐릭터 갱신', () => {
  it('네트워크 장애 시 최초 검색만 Mock 허용', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')));
    expect((await fetchCharacter('테스트')).isMock).toBe(true);
    await expect(fetchCharacter('테스트', undefined, 'real')).rejects.toThrow();
  });

  it.each([
    () => new Response('<html>', { headers: { 'content-type': 'text/html' } }),
    () => new Response('', { status: 404 }),
    () => Promise.reject(new TypeError('network')),
  ])('로컬 폴백은 같은 Mock 캐릭터 갱신만 허용', async respond => {
    vi.stubGlobal('fetch', respond);
    const original = createMockCharacter('테스트');
    await expect(fetchCharacter(' 테스트 ', undefined, original.ocid)).resolves.toEqual(original);
    await expect(fetchCharacter('다른이름', undefined, original.ocid)).rejects.toThrow('달라');
    await expect(fetchCharacter('테스트', undefined, 'real')).rejects.toThrow('중단');
  });

  it.each([
    () => new Response('no proxy', { status: 404 }),
    () => Response.json(createMockCharacter('테스트')),
    () => Response.json({ ...createMockCharacter('테스트'), ocid: 'another', isMock: false }),
    () => Response.json({ ...createMockCharacter('테스트'), ocid: 'real' }),
  ])('프록시 실패, Mock 또는 OCID 불일치 거부', async respond => {
    vi.stubGlobal('fetch', respond);
    await expect(fetchCharacter('테스트', undefined, 'real')).rejects.toThrow();
  });

  it('같은 실제 캐릭터 갱신 허용', async () => {
    const result = { ...createMockCharacter('테스트'), ocid: 'real', isMock: false };
    vi.stubGlobal('fetch', () => Response.json(result));
    expect(await fetchCharacter('테스트', undefined, 'real')).toEqual(result);
  });
});
