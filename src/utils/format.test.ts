import { describe, expect, it } from 'vitest';
import { formatMesoShort, parseKoreanMeso } from './format';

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

describe('formatMesoShort', () => {
  it.each([
    [0, '0'],
    [9_999, '9,999'],
    [78_506_000, '7,850만'],
    [99_999_999, '9,999만'],
    [145_000_000, '1.45억'],
    [300_000_000, '3억'],
    [4_985_000_000, '49.85억'],
    [11_360_000_000, '113.6억'],
    [1_250_000_000_000, '1.25조'],
  ])('%d → %s', (value, expected) => {
    expect(formatMesoShort(value)).toBe(expected);
  });
});
