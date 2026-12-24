import { describe, expect, it } from 'vitest';
import {
  diffSnapshots,
  findGaugeAnchor,
  parseCaptureTime,
  parseLevelText,
  parseMesoText,
  readFragmentsNearAnchor,
  type ScreenSnapshot,
} from './huntScreenOcr';
import {
  bitmapFromRows,
  classifyGlyph,
  EXP_FONT,
  glyphDistance,
  findTextBand,
  parseExpPercent,
  readExpBar,
  recognizeBand,
  WIDGET_FONT,
  type HudFont,
} from './mapleHudFont';

/* ------------------------------------------------------------------ */
/* 견본 글자로 비트맵 그리기 (실제 스샷에서 뜬 견본 그대로)                 */
/* ------------------------------------------------------------------ */
function render(items: Array<[string, number]>, font: HudFont, width: number, top = 2): string[] {
  const h = font.height + top + 2;
  const rows = Array.from({ length: h }, () => Array<string>(width).fill('.'));
  for (const [ch, x0] of items) {
    const glyph = font.glyphs[ch]?.[0];
    if (!glyph) throw new Error(`견본 없음: ${ch}`);
    glyph.split('/').forEach((r, y) => {
      for (let x = 0; x < r.length; x++) rows[top + y][x0 + x] = r[x];
    });
  }
  return rows.map((r) => r.join(''));
}

/** 글자들을 1칸 간격으로 이어 그리기 */
function renderText(text: string, font: HudFont): string[] {
  const items: Array<[string, number]> = [];
  let x = 1;
  for (const ch of text) {
    items.push([ch, x]);
    x += font.glyphs[ch][0].split('/')[0].length + 1;
  }
  return render(items, font, x + 1);
}

const snap = (s: Partial<ScreenSnapshot>): ScreenSnapshot => ({ rawText: '', engine: 'local', ...s });
const at = (iso: string) => new Date(iso).getTime();

describe('경험치 바 (고정 폰트 견본 비교)', () => {
  it('실제 스샷 견본으로 그린 경험치 바를 그대로 읽음', () => {
    const bm = bitmapFromRows(renderText('182,834,467,399,207[56.476%]|', EXP_FONT));
    const top = findTextBand(bm, EXP_FONT.height);
    const { text } = recognizeBand(bm, top, EXP_FONT);
    expect(text.replace(/[.,]/g, '·')).toBe('182·834·467·399·207[56·476%]|');
    expect(parseExpPercent(text)).toBe(56.476);
  });

  it('견본에 없는 모양은 ? → 경험치 null (틀린 값을 넣지 않음)', () => {
    const rows = renderText('[56.476%]', EXP_FONT);
    // '5' 자리를 꽉 찬 블록으로 망가뜨림
    const broken = rows.map((r, y) => (y >= 2 && y < 9 ? r.slice(0, 4) + '#####' + r.slice(9) : r));
    const bm = bitmapFromRows(broken);
    const { text } = recognizeBand(bm, findTextBand(bm, EXP_FONT.height), EXP_FONT);
    expect(text).toContain('?');
    expect(parseExpPercent(text)).toBeNull();
    expect(readExpBar(bm).value).toBeNull();
  });

  it('바로 위에 밝은 창이 겹쳐도 경험치 형식이 맞는 줄을 읽음', () => {
    const rows = renderText('3,155,453,029,146[57.151%]', EXP_FONT);
    const width = rows[0].length;
    const bm = bitmapFromRows(rows.map((r, y) => (y < 2 ? '#'.repeat(width) : r)));
    // 흰 픽셀이 가장 많은 띠는 글자 줄(y=2)이 아니라 밝은 창 쪽
    expect(findTextBand(bm, EXP_FONT.height)).not.toBe(2);
    expect(readExpBar(bm).value).toBe(57.151);
  });

  it('줄마다 다른 경험치가 읽히면 어느 쪽인지 알 수 없으므로 null', () => {
    const bm = bitmapFromRows([...renderText('[56.476%]', EXP_FONT), ...renderText('[57.151%]', EXP_FONT)]);
    expect(readExpBar(bm).value).toBeNull();
  });
});

describe('견본 오분류 방지', () => {
  const fonts = [
    ['경험치 바', EXP_FONT],
    ['조각 창', WIDGET_FONT],
  ] as const;
  const sameKind = (a: string, b: string) => a === b || (',.'.includes(a) && ',.'.includes(b));

  it.each(fonts)('%s: 모든 견본은 자기 글자로 읽힘', (_name, font) => {
    for (const [ch, samples] of Object.entries(font.glyphs)) {
      for (const bits of samples) {
        const r = classifyGlyph(bits, font);
        expect(sameKind(r.ch, ch), `${ch} → ${r.ch}`).toBe(true);
      }
    }
  });

  it.each(fonts)('%s: 서로 다른 숫자 견본은 허용 거리 2배 이상 떨어져 있음', (_name, font) => {
    const digits = Object.entries(font.glyphs).filter(([c]) => /\d/.test(c));
    for (const [a, as] of digits)
      for (const [b, bs] of digits) {
        if (a === b) continue;
        for (const x of as) for (const y of bs) expect(glyphDistance(x, y), `${a}-${b}`).toBeGreaterThanOrEqual(font.maxDistance * 2);
      }
  });

  it.each(fonts)('%s: 0~9 견본이 모두 있음', (_name, font) => {
    for (const d of '0123456789') expect(font.glyphs[d]?.length, d).toBeGreaterThan(0);
  });

  it.each([
    ['6', '8'],
    ['8', '9'],
  ])('조각 창: %s·%s 사이 애매한 모양은 ?', (a, b) => {
    const p = WIDGET_FONT.glyphs[a][0];
    const q = WIDGET_FONT.glyphs[b][0];
    const i = [...p].findIndex((c, k) => c !== '/' && c !== q[k]);
    const mid = p.slice(0, i) + q[i] + p.slice(i + 1);
    expect(glyphDistance(mid, p)).toBe(1);
    expect(glyphDistance(mid, q)).toBe(1);
    expect(classifyGlyph(mid, WIDGET_FONT).ch).toBe('?');
  });

  it('경험치 바: 두 숫자 사이 애매한 모양(8과 9에 1px씩)은 ?', () => {
    const e = EXP_FONT.glyphs['8'][0];
    const n = EXP_FONT.glyphs['9'][0];
    const i = [...e].findIndex((c, k) => c !== '/' && c !== n[k]);
    const mid = e.slice(0, i) + n[i] + e.slice(i + 1);
    expect(glyphDistance(mid, e)).toBe(1);
    expect(glyphDistance(mid, n)).toBe(1);
    expect(classifyGlyph(mid, EXP_FONT).ch).toBe('?');
  });
});

describe('parseExpPercent', () => {
  it.each([
    ['182,834,467,399,207[56,476%]|', 56.476],
    ['182,834,467,399,207[56.476%]', 56.476],
    ['1,234[0.008%]', 0.008],
    ['[100%]', 100],
  ])('%s → %d', (text, expected) => {
    expect(parseExpPercent(text)).toBe(expected);
  });

  it.each([['[5?.476%]'], ['56.476%'], ['[1234.5%]'], ['']])('%s → null', (text) => {
    expect(parseExpPercent(text)).toBeNull();
  });
});

describe('솔 에르다 조각 창', () => {
  // 실제 스샷과 같은 배치: "370/1000" 게이지 + 오른쪽 조각 수
  const layout = (frag: Array<[string, number]>) =>
    render(
      [
        ['3', 11],
        ['7', 17],
        ['0', 23],
        ['/', 30],
        ['1', 38],
        ['0', 43],
        ['0', 49],
        ['0', 55],
        ...frag,
      ],
      WIDGET_FONT,
      140,
    );

  it('"/1000" 게이지를 찾아 오른쪽 조각 수를 읽음', () => {
    const bm = bitmapFromRows(layout([['2', 100], ['4', 106]]));
    const anchor = findGaugeAnchor(bm);
    expect(anchor).toEqual({ x: 30, y: 2 });
    expect(readFragmentsNearAnchor(bm, anchor!)).toEqual({ value: 24, text: '24' });
  });

  it.each([
    ['6', 316],
    ['8', 318],
  ])('%s이 들어간 조각 수를 읽음', (last, value) => {
    const bm = bitmapFromRows(layout([['3', 97], ['1', 104], [last, 109]]));
    expect(readFragmentsNearAnchor(bm, findGaugeAnchor(bm)!)).toEqual({ value, text: String(value) });
  });

  it('조각 숫자 중 견본에 없는 모양이 있으면 값 없음', () => {
    const rows = layout([['2', 100], ['4', 106]]);
    const broken = rows.map((r, y) => (y >= 2 && y < 7 ? r.slice(0, 106) + '#####' + r.slice(111) : r));
    const bm = bitmapFromRows(broken);
    const r = readFragmentsNearAnchor(bm, findGaugeAnchor(bm)!);
    expect(r.value).toBeUndefined();
  });

  it('게이지가 없으면 null', () => {
    expect(findGaugeAnchor(bitmapFromRows(render([['2', 10], ['4', 16]], WIDGET_FONT, 40)))).toBeNull();
  });
});

describe('텍스트 파서', () => {
  it('parseCaptureTime: 게임 스샷 파일명', () => {
    expect(parseCaptureTime('Maple_261209_223032.jpg')).toBe(new Date(2026, 11, 9, 22, 30, 32).getTime());
    expect(parseCaptureTime('Maple_261231_235959.png')).toBe(new Date(2026, 11, 31, 23, 59, 59).getTime());
    expect(parseCaptureTime('Maple_260230_120000.jpg')).toBeUndefined(); // 2월 30일
    expect(parseCaptureTime('image.png')).toBeUndefined();
    expect(parseCaptureTime(undefined)).toBeUndefined();
  });

  it.each([
    ['8236만 3410', 82363410],
    ['8735만 5842', 87355842],
    ['1억 2345만 6789', 123456789],
    ['5000', 5000],
  ])('parseMesoText %s → %d', (text, expected) => {
    expect(parseMesoText(text)).toBe(expected);
  });

  it.each(['1.5억', '3만 1억', '1억 2억', '1,23', '10?00', '3만 1 2'])('잘못된 금액 %s 거부', text => {
    expect(parseMesoText(text)).toBeUndefined();
  });

  it('조 단위와 쉼표', () => expect(parseMesoText('1조 2억 3,000만 5')).toBe(1000230000005));

  it('parseMesoText: 숫자 없으면 undefined', () => {
    expect(parseMesoText('')).toBeUndefined();
  });

  it.each([
    ['v.291 로밍기', 291],
    ['Lv.275 닉네임', 275],
    ['[\\. 291 로밀기', 291],
  ])('parseLevelText %s → %d', (text, expected) => {
    expect(parseLevelText(text)).toBe(expected);
  });

  it('parseLevelText: 범위 밖·없음 → undefined', () => {
    expect(parseLevelText('Lv.999')).toBeUndefined();
    expect(parseLevelText('로밍기')).toBeUndefined();
  });
});

describe('diffSnapshots', () => {
  const start = snap({ meso: 82363410, fragments: 24, expPercent: 56.476, level: 291, capturedAt: at('2026-12-09T22:30:32') });
  const end = snap({ meso: 87355842, fragments: 24, expPercent: 56.484, level: 291, capturedAt: at('2026-12-09T22:33:58') });

  it('실제 스샷 두 장: 3분 · 4,992,432 메소 · 조각 0 · 0.008%', () => {
    expect(diffSnapshots(start, end)).toEqual({
      startedAt: at('2026-12-09T22:30:32'),
      durationMinutes: 3,
      pureMeso: 4992432,
      solErdaFragments: 0,
      expGainedPercent: 0.008,
      notes: [],
      swapped: false,
    });
  });

  it('24시간 초과는 비우고 경고', () => {
    const diff = (sec: number) => diffSnapshots(snap({ capturedAt: 0 }), snap({ capturedAt: sec * 1000 }));
    expect(diff(86400).durationMinutes).toBe(1440);
    expect(diff(86401).durationMinutes).toBeUndefined();
    expect(diff(86401).notes.join()).toContain('24시간');
  });

  it('찍은 시각이 반대면 바꿔서 계산', () => {
    const d = diffSnapshots(end, start);
    expect(d.swapped).toBe(true);
    expect(d.pureMeso).toBe(4992432);
    expect(d.notes[0]).toContain('바꿔서');
  });

  it('레벨업: (레벨 차 × 100) + 끝 % − 시작 %', () => {
    const d = diffSnapshots(snap({ ...start, level: 290, expPercent: 95.5 }), snap({ ...end, level: 291, expPercent: 3.25 }));
    expect(d.expGainedPercent).toBe(7.75);
    expect(d.notes.some((n) => n.includes('레벨업 1회'))).toBe(true);
  });

  it('경험치를 못 읽으면 비우고 직접 입력 안내', () => {
    const d = diffSnapshots(snap({ ...start, expPercent: undefined }), end);
    expect(d.expGainedPercent).toBeUndefined();
    expect(d.notes).toContain('경험치를 읽지 못했어요. 직접 입력해주세요.');
    expect(d.pureMeso).toBe(4992432); // 다른 값은 그대로
  });

  it.each([[280, undefined], [undefined, 281], [undefined, undefined]])(
    '레벨 %s → %s 미확인 시 경험치 차이와 레벨업 보정 경고를 함께 표시', (first, last) => {
      const result = diffSnapshots(snap({ level: first, expPercent: 10 }), snap({ level: last, expPercent: 50 }));
      expect(result.expGainedPercent).toBe(40);
      expect(result.notes.join()).toContain('1회당 100%');
    },
  );

  it('두 레벨이 확인되면 실제 레벨업 포함', () => {
    const result = diffSnapshots(snap({ level: 280, expPercent: 10 }), snap({ level: 281, expPercent: 50 }));
    expect(result.expGainedPercent).toBe(140);
    expect(result.notes.join()).not.toContain('레벨을 확인하지 못해');
  });

  it('레벨을 모르는데 경험치가 줄면 비움', () => {
    const d = diffSnapshots(snap({ ...start, level: undefined }), snap({ ...end, level: undefined, expPercent: 3 }));
    expect(d.expGainedPercent).toBeUndefined();
  });

  it('메소가 줄면 비우고 안내', () => {
    const d = diffSnapshots(start, snap({ ...end, meso: 1 }));
    expect(d.pureMeso).toBeUndefined();
    expect(d.notes.some((n) => n.includes('메소'))).toBe(true);
  });

  it('찍은 시각을 모르면 소요 시간은 비움', () => {
    const d = diffSnapshots(snap({ ...start, capturedAt: undefined }), end);
    expect(d.durationMinutes).toBeUndefined();
    expect(d.notes.some((n) => n.includes('소요 시간'))).toBe(true);
  });
});
