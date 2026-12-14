import { describe, expect, it } from 'vitest';
import { parseKoreanMeso } from './format';

describe('parseKoreanMeso', () => {
  it.each([
    ['1억 2,345만', 123450000],
    ['1억 2,345만 6,789', 123456789],
    ['8236만 3410', 82363410],
    ['123,456,789', 123456789],
    ['2,345만', 23450000],
    ['3억', 300000000],
    ['1.5억', 150000000],
    ['1조 2억', 1000200000000],
  ])('%s → %d', (raw, expected) => {
    expect(parseKoreanMeso(raw)).toBe(expected);
  });

  it('숫자가 없으면 null', () => {
    expect(parseKoreanMeso('메소')).toBeNull();
    expect(parseKoreanMeso('')).toBeNull();
  });
});
