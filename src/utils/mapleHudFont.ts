/**
 * 메이플스토리 HUD 고정 픽셀 폰트 인식기 (경험치 바 · 솔 에르다 조각 창 숫자)
 *
 * 일반 OCR 은 9px 남짓한 테두리 글씨에서 6/8 등을 자주 헷갈리므로,
 * 실제 스샷에서 뜬 글자 견본(비트맵)과 픽셀 단위로 비교해 읽는다.
 *  - 흰 글씨만 남기기: min(R,G,B) > threshold (노란 경험치 바·보라 게이지 위에서도 글씨만 남음)
 *  - 글자 높이만큼의 행 띠에서 빈 열로 글자를 나누고, 견본과 해밍 거리로 분류
 *  - 견본과 충분히 가깝지 않은 글자는 '?' → 호출부에서 해당 값은 "읽지 못함" 처리 (틀린 값을 넣지 않음)
 *
 * 순수 함수만 둔다 (브라우저 API 없음 → vitest 에서 직접 테스트).
 * 견본은 1366×768 스샷 기준. 다른 해상도·UI 크기는 그 해상도 스샷으로 견본을 추가해야 한다.
 */

export interface Bitmap {
  w: number;
  h: number;
  /** 1 = 글씨 픽셀 */
  data: Uint8Array;
}

export interface Glyph {
  /** 비트맵 안에서 글자의 왼쪽 x */
  x: number;
  w: number;
  /** 행 비트를 '/' 로 이은 문자열 (예: ".#./##./.#.") */
  bits: string;
}

export interface HudFont {
  /** 글자 높이 (행 수) */
  height: number;
  /** min(R,G,B) 이 값보다 크면 글씨 */
  threshold: number;
  /**
   * 허용 거리 (다른 픽셀 수). 고정 픽셀 폰트라 실제 스샷 글자는 견본과 0px 차이.
   * 크게 잡으면 일부가 가려진 글자가 비슷한 숫자(예: 조각 창 8 과 6·9 는 2px 차이)로 조용히 통과하므로 1로 둔다.
   */
  maxDistance: number;
  glyphs: Record<string, string[]>;
}

export interface Recognized {
  text: string;
  glyphs: Array<Glyph & { ch: string; distance: number }>;
}

/** RGBA 픽셀 → 흰 글씨 비트맵 */
export function binarizeWhite(rgba: ArrayLike<number>, w: number, h: number, threshold: number): Bitmap {
  const data = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < data.length; i++, j += 4) {
    data[i] = Math.min(rgba[j], rgba[j + 1], rgba[j + 2]) > threshold ? 1 : 0;
  }
  return { w, h, data };
}

export function bitmapFromRows(rows: string[]): Bitmap {
  const h = rows.length;
  const w = rows[0]?.length ?? 0;
  const data = new Uint8Array(w * h);
  rows.forEach((r, y) => {
    for (let x = 0; x < w; x++) data[y * w + x] = r[x] === '#' ? 1 : 0;
  });
  return { w, h, data };
}

/** 글씨 픽셀 합이 가장 큰 height 행 띠의 시작 y (띠가 비어 있으면 -1) */
export function findTextBand(bm: Bitmap, height: number): number {
  const rowSum = new Array<number>(bm.h).fill(0);
  for (let y = 0; y < bm.h; y++) for (let x = 0; x < bm.w; x++) rowSum[y] += bm.data[y * bm.w + x];
  let best = 0;
  let top = -1;
  for (let y = 0; y + height <= bm.h; y++) {
    let s = 0;
    for (let k = 0; k < height; k++) s += rowSum[y + k];
    if (s > best) {
      best = s;
      top = y;
    }
  }
  return top;
}

/** 행 띠 [top, top+height) 안에서 빈 열 기준으로 글자 분리 */
export function segmentGlyphs(bm: Bitmap, top: number, height: number, x0 = 0, x1 = bm.w): Glyph[] {
  const colOn = (x: number) => {
    for (let y = top; y < top + height; y++) if (bm.data[y * bm.w + x]) return true;
    return false;
  };
  const glyphs: Glyph[] = [];
  for (let x = Math.max(0, x0); x < Math.min(bm.w, x1); ) {
    if (!colOn(x)) {
      x++;
      continue;
    }
    let e = x;
    while (e + 1 < x1 && colOn(e + 1)) e++;
    const rows: string[] = [];
    for (let y = top; y < top + height; y++) {
      let r = '';
      for (let c = x; c <= e; c++) r += bm.data[y * bm.w + c] ? '#' : '.';
      rows.push(r);
    }
    glyphs.push({ x, w: e - x + 1, bits: rows.join('/') });
    x = e + 1;
  }
  return glyphs;
}

/** 두 글자 비트맵의 거리 (폭이 다르면 차이 열 수 × 높이를 더함) */
export function glyphDistance(a: string, b: string): number {
  const ra = a.split('/');
  const rb = b.split('/');
  if (ra.length !== rb.length) return Number.POSITIVE_INFINITY;
  const wa = ra[0].length;
  const wb = rb[0].length;
  let d = Math.abs(wa - wb) * ra.length;
  const w = Math.min(wa, wb);
  for (let y = 0; y < ra.length; y++) for (let x = 0; x < w; x++) if (ra[y][x] !== rb[y][x]) d++;
  return d;
}

/** 쉼표·마침표는 견본이 같을 수 있지만 형식으로 판단하므로(parseExpPercent) 서로 동점이어도 된다 */
const INTERCHANGEABLE = ',.';

export function classifyGlyph(bits: string, font: HudFont): { ch: string; distance: number } {
  // 글자별 최소 거리
  const best = new Map<string, number>();
  for (const [c, samples] of Object.entries(font.glyphs)) {
    for (const s of samples) {
      const d = glyphDistance(bits, s);
      if (d < (best.get(c) ?? Number.POSITIVE_INFINITY)) best.set(c, d);
    }
  }
  let ch = '?';
  let distance = Number.POSITIVE_INFINITY;
  for (const [c, d] of best) {
    if (d < distance) {
      distance = d;
      ch = c;
    }
  }
  if (distance > font.maxDistance) return { ch: '?', distance };
  // 다른 글자와 동점이면 어느 쪽인지 알 수 없음 → '?'
  for (const [c, d] of best) {
    if (c !== ch && d === distance && !(INTERCHANGEABLE.includes(c) && INTERCHANGEABLE.includes(ch))) {
      return { ch: '?', distance };
    }
  }
  return { ch, distance };
}

/** 비트맵의 행 띠를 읽어 문자열로 */
export function recognizeBand(bm: Bitmap, top: number, font: HudFont, x0 = 0, x1 = bm.w): Recognized {
  const glyphs = segmentGlyphs(bm, top, font.height, x0, x1).map((g) => ({ ...g, ...classifyGlyph(g.bits, font) }));
  return { text: glyphs.map((g) => g.ch).join(''), glyphs };
}

/**
 * 경험치 바 문자열 → %  ("182,834,467,399,207[56,476%][" → 56.476)
 * 쉼표·마침표는 1~2px 차이라 헷갈리므로 형식으로 판단: 괄호 안 마지막 구분자 = 소수점.
 * 괄호 안에 읽지 못한 글자('?')가 있으면 null.
 */
export function parseExpPercent(text: string): number | null {
  const m = /\[([0-9.,?]+)%/.exec(text);
  if (!m || m[1].includes('?')) return null;
  const inner = m[1];
  const sep = Math.max(inner.lastIndexOf('.'), inner.lastIndexOf(','));
  const intPart = (sep >= 0 ? inner.slice(0, sep) : inner).replace(/[.,]/g, '');
  const frac = sep >= 0 ? inner.slice(sep + 1) : '';
  if (!/^\d{1,3}$/.test(intPart) || (frac && !/^\d{1,4}$/.test(frac))) return null;
  const n = Number(`${intPart}${frac ? `.${frac}` : ''}`);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

/**
 * 경험치 바 영역 비트맵 → %
 * 바로 위에 체력 창·퀵슬롯처럼 밝은 창이 겹치면 흰 픽셀이 가장 많은 띠가 글자 줄이 아닐 수 있으므로,
 * 모든 행 띠를 읽어 경험치 형식에 맞는 줄을 쓴다. 줄마다 다른 값이 나오면 알 수 없으므로 null.
 */
export function readExpBar(bm: Bitmap): { value: number | null; text: string } {
  const hits: Array<{ value: number; text: string }> = [];
  for (let top = 0; top + EXP_FONT.height <= bm.h; top++) {
    const { text } = recognizeBand(bm, top, EXP_FONT);
    const value = parseExpPercent(text);
    if (value !== null) hits.push({ value, text });
  }
  if (hits.length > 0) {
    const same = hits.every((h) => h.value === hits[0].value);
    return { value: same ? hits[0].value : null, text: same ? hits[0].text : hits.map((h) => h.text).join(' / ') };
  }
  const top = findTextBand(bm, EXP_FONT.height);
  return { value: null, text: top >= 0 ? recognizeBand(bm, top, EXP_FONT).text : '' };
}

/* ------------------------------------------------------------------ */
/* 견본 (1366×768 스샷에서 추출)                                         */
/*   경험치: 0-9 , . [ ] % | (| 는 바 끝 커서)                            */
/*   조각 창: 0-9 /                                                    */
/* ------------------------------------------------------------------ */

export const EXP_FONT: HudFont = {
  height: 7,
  threshold: 120,
  maxDistance: 1,
  glyphs: {
    "%": [
      ".#....#/#.#..#./.#..#../...#.../..#..#./.#..#.#/#....#.",
    ],
    ",": [
      "../../../../../.#/#.",
      "././././././#",
    ],
    ".": [
      "././././././#",
    ],
    "0": [
      ".###./#...#/#...#/#...#/#...#/#...#/.###.",
      ".###./#...#/#.#.#/#...#/#...#/#...#/.###.",
    ],
    "1": [
      ".#/##/.#/.#/.#/.#/.#",
    ],
    "2": [
      ".###./#...#/....#/...#./..#../.#.../#####",
    ],
    "3": [
      ".###./#...#/....#/..##./....#/#...#/.###.",
    ],
    "4": [
      "...#./..##./.#.#./#..#./#####/...#./...#.",
    ],
    "5": [
      "#####/#..../#..../.###./....#/#...#/.###.",
    ],
    "6": [
      ".###./#...#/#..../####./#...#/#...#/.###.",
    ],
    "7": [
      "#####/....#/....#/...#./...#./..#../..#..",
    ],
    "8": [
      ".###./#...#/#...#/.###./#...#/#...#/.###.",
    ],
    "9": [
      ".###./#...#/#...#/.####/....#/#...#/.###.",
    ],
    "[": [
      "##/#./#./#./#./#./##",
    ],
    "]": [
      "##/.#/.#/.#/.#/.#/##",
    ],
    "|": [
      "#./##/##/##/##/##/#.",
    ],
  },
};

export const WIDGET_FONT: HudFont = {
  height: 5,
  threshold: 150,
  maxDistance: 1,
  glyphs: {
    "/": [
      "....#/...#./..#../.#.../#....",
    ],
    "0": [
      ".###./#...#/#...#/#...#/.###.",
    ],
    "1": [
      "##/.#/.#/.#/.#",
    ],
    "2": [
      "####./....#/.####/#..../#####",
    ],
    "3": [
      "####./....#/.####/....#/####.",
    ],
    "4": [
      "#...#/#...#/#####/....#/....#",
    ],
    "5": [
      "#####/#..../####./....#/####.",
    ],
    "6": [
      ".###./#..../####./#...#/.###.",
    ],
    "7": [
      "####/...#/...#/..#./..#.",
    ],
    "8": [
      ".###./#...#/.###./#...#/.###.",
    ],
    "9": [
      ".###./#...#/.####/....#/.###.",
    ],
  },
};
