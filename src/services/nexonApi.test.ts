import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCharacter, createMockCharacter } from './nexonApi';

afterEach(() => vi.unstubAllGlobals());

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
