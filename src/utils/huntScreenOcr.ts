/**
 * 재획 시작·끝 게임 스크린샷 → 순메소 / 솔 에르다 조각 / 경험치(%) / 소요 시간
 *
 * 스샷 한 장(ScreenSnapshot)에서 읽는 값
 *  - 메소     : 인벤토리 창의 금화 + 흰 칸을 색으로 찾아 그 칸만 tesseract 로 인식 ("8236만 3410")
 *  - 경험치 % : 화면 맨 아래 경험치 바 → 고정 픽셀 폰트 견본 비교 (mapleHudFont)
 *  - 조각 수  : 솔 에르다 창의 "/1000" 게이지 글자를 찾아 그 오른쪽 숫자 → 견본 비교
 *  - 레벨     : 왼쪽 아래 "Lv.291" → tesseract (레벨업 감지용)
 *  - 찍은 시각: 게임 스샷 파일명 Maple_YYMMDD_HHMMSS
 * 두 장의 차이(diffSnapshots)로 기록 값을 만든다. 읽지 못한 값은 비워 두고 직접 입력하게 한다.
 *
 * 모드
 *  - local  : 위 방식 (무료, 기본)
 *  - vision : /api/ocr/snapshot (Gemini). 실패하면 안내와 함께 local 로 자동 폴백
 *
 * 주의: 모듈 최상단에서 document / Image / canvas 등 브라우저 API에 접근하지 않는다 (vitest Node 환경 import 보장).
 */
import type Tesseract from 'tesseract.js';
import { parseKoreanMeso } from './format';
import {
  binarizeWhite,
  EXP_FONT,
  findTextBand,
  parseExpPercent,
  recognizeBand,
  WIDGET_FONT,
  type Bitmap,
} from './mapleHudFont';

export type OcrMode = 'local' | 'vision';

export interface OcrProgress {
  /** 0 ~ 100 */
  percent: number;
  stage: string;
}

/** 스샷 한 장에서 읽은 값 (찾지 못한 값은 undefined) */
export interface ScreenSnapshot {
  meso?: number;
  fragments?: number;
  expPercent?: number;
  level?: number;
  /** 파일명에서 읽은 찍은 시각 (epoch ms) */
  capturedAt?: number;
  /** 디버그용 인식 원문 */
  rawText: string;
  engine: OcrMode;
  warning?: string;
}

/** 시작·끝 차이 → 기록 폼에 넣을 값 */
export interface HuntDiff {
  /** 시작 스샷을 찍은 시각 (epoch ms) → 사냥 일시 */
  startedAt?: number;
  durationMinutes?: number;
  pureMeso?: number;
  solErdaFragments?: number;
  expGainedPercent?: number;
  /** 사용자 안내 (읽지 못한 값, 레벨업 포함 등) */
  notes: string[];
  /** 시각상 순서가 반대라 바꿔서 계산했는지 */
  swapped: boolean;
}

export interface ReadOptions {
  onProgress?: (p: OcrProgress) => void;
  signal?: AbortSignal;
  /** vision 모드: 분석 직전에 supabase.auth.getSession() 으로 받은 최신 토큰 */
  accessToken?: string;
}

/** api/ocr/snapshot.ts 의 MAX_BASE64_LENGTH 와 같은 값 (Vercel 4.5MB 본문 제한 - JSON 여유분) */
export const MAX_VISION_BASE64_LENGTH = 3_500_000;
const MAX_CANVAS_PIXELS = 16_777_216;

/* ================================================================== */
/* 1. 순수 함수                                                          */
/* ================================================================== */

/** "Maple_261209_223032.jpg" → 2026-12-09 22:30:32 (로컬 시각, epoch ms) */
export function parseCaptureTime(fileName: string | undefined): number | undefined {
  const m = /Maple_(\d{2})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/i.exec(fileName ?? '');
  if (!m) return undefined;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  const date = new Date(2000 + y, mo - 1, d, h, mi, s);
  // 2월 30일 같은 잘못된 날짜 거르기
  if (date.getMonth() !== mo - 1 || date.getDate() !== d || h > 23 || mi > 59 || s > 59) return undefined;
  return date.getTime();
}

/** 인벤 메소 칸 OCR 문자열 → 정수 ("8236만 3410" → 82363410) */
export function parseMesoText(text: string): number | undefined {
  // 전체 문자열이 정수 또는 내림차순 한글 단위여야 한다. 소수점과 불명확한 글자를 지우지 않는다.
  const cleaned = text.trim();
  const number = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)`;
  const amount = new RegExp(`^(?:${number}\\s*조\\s*)?(?:${number}\\s*억\\s*)?(?:${number}\\s*만\\s*)?(?:${number})?$`);
  if (!cleaned || !amount.test(cleaned)) return undefined;
  const n = parseKoreanMeso(cleaned);
  return n !== null && Number.isSafeInteger(n) ? n : undefined;
}

/** 왼쪽 아래 레벨 OCR 문자열 → 레벨 ("v.291 로밍기" / "Lv.291" → 291) */
export function parseLevelText(text: string): number | undefined {
  const m = /(?:L?[vV][.,]?|\.)\s*(\d{1,3})/.exec(text) ?? /(\d{3})/.exec(text);
  const n = m ? Number(m[1]) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 300 ? n : undefined;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** 시작·끝 스냅샷 차이 계산. 찍은 시각이 반대면 바꿔서 계산한다. */
export function diffSnapshots(first: ScreenSnapshot, second: ScreenSnapshot, autoSort = true): HuntDiff {
  const swapped = autoSort && first.capturedAt !== undefined && second.capturedAt !== undefined && second.capturedAt < first.capturedAt;
  const [start, end] = swapped ? [second, first] : [first, second];
  const out: HuntDiff = { notes: [], swapped };
  if (swapped) out.notes.push('찍은 시각 기준으로 시작·끝을 바꿔서 계산했어요.');

  if (start.capturedAt !== undefined) out.startedAt = start.capturedAt;

  // 소요 시간
  if (start.capturedAt !== undefined && end.capturedAt !== undefined) {
    const sec = (end.capturedAt - start.capturedAt) / 1000;
    if (sec > 86400) out.notes.push('스샷 간격이 24시간을 초과해요. 사진과 소요 시간을 확인해주세요.');
    else if (sec <= 0) out.notes.push('끝 시각이 시작 시각보다 늦어야 해요. 스샷 순서를 확인해주세요.');
    else out.durationMinutes = Math.max(1, Math.round(sec / 60));
  } else {
    out.notes.push('찍은 시각을 알 수 없어 소요 시간은 직접 입력해주세요. (게임 스샷 파일 Maple_…jpg를 올리면 자동 계산돼요)');
  }

  // 순메소
  if (start.meso !== undefined && end.meso !== undefined) {
    const d = end.meso - start.meso;
    if (d >= 0) out.pureMeso = d;
    else out.notes.push('끝 메소가 시작보다 적어요. 사냥 중 메소를 썼다면 직접 입력해주세요.');
  } else {
    out.notes.push('메소를 읽지 못했어요. 인벤토리 창이 보이게 찍어주세요.');
  }

  // 솔 에르다 조각
  if (start.fragments !== undefined && end.fragments !== undefined) {
    const d = end.fragments - start.fragments;
    if (d >= 0) out.solErdaFragments = d;
    else out.notes.push('끝 조각 수가 시작보다 적어요. 조각 수는 직접 입력해주세요.');
  } else {
    out.notes.push('솔 에르다 조각 수를 읽지 못했어요. 직접 입력해주세요.');
  }

  // 경험치 %
  if (start.expPercent !== undefined && end.expPercent !== undefined) {
    const levelUps = start.level !== undefined && end.level !== undefined ? end.level - start.level : null;
    if (levelUps !== null && levelUps < 0) {
      out.notes.push('끝 레벨이 시작보다 낮아요. 경험치는 직접 입력해주세요.');
    } else if (levelUps !== null && levelUps > 0) {
      out.expGainedPercent = round3(levelUps * 100 + end.expPercent - start.expPercent);
      out.notes.push(`레벨업 ${levelUps}회를 포함한 경험치예요. (레벨당 100%로 계산)`);
    } else if (end.expPercent >= start.expPercent) {
      out.expGainedPercent = round3(end.expPercent - start.expPercent);
      if (levelUps === null) {
        out.notes.push('레벨을 확인하지 못해 경험치 바 차이만 계산했어요. 레벨업했다면 1회당 100%를 더해 직접 수정해주세요.');
      }
    } else {
      out.notes.push('경험치가 줄었어요(레벨업 확인 불가). 경험치는 직접 입력해주세요.');
    }
  } else {
    out.notes.push('경험치를 읽지 못했어요. 직접 입력해주세요.');
  }
  return out;
}

/* ---------- 조각 창 위치 찾기: "/1000" 게이지 글자를 앵커로 ---------- */

/** "/1000" 각 글자의 앵커 내 x 위치 (1366×768 스샷 기준) */
const ANCHOR_LAYOUT: Array<[string, number]> = [
  ['/', 0],
  ['1', 8],
  ['0', 13],
  ['0', 19],
  ['0', 25],
];
/** 앵커 왼쪽 끝 기준 조각 숫자 탐색 구간 */
const FRAGMENT_SEARCH_X: [number, number] = [55, 115];

interface AnchorTemplate {
  w: number;
  h: number;
  ink: Array<[number, number]>;
  blank: Array<[number, number]>;
}

let anchorTemplate: AnchorTemplate | null = null;
function getAnchorTemplate(): AnchorTemplate {
  if (anchorTemplate) return anchorTemplate;
  const h = WIDGET_FONT.height;
  let w = 0;
  const cells = new Map<string, number>();
  for (const [ch, x0] of ANCHOR_LAYOUT) {
    const rows = WIDGET_FONT.glyphs[ch][0].split('/');
    w = Math.max(w, x0 + rows[0].length);
    rows.forEach((r, y) => {
      for (let x = 0; x < r.length; x++) cells.set(`${x0 + x},${y}`, r[x] === '#' ? 1 : 0);
    });
  }
  const ink: Array<[number, number]> = [];
  const blank: Array<[number, number]> = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) (cells.get(`${x},${y}`) === 1 ? ink : blank).push([x, y]);
  anchorTemplate = { w, h, ink, blank };
  return anchorTemplate;
}

/** 비트맵에서 "/1000" 앵커 위치 찾기 (가장 잘 맞는 곳, 허용 오차 이내) */
export function findGaugeAnchor(bm: Bitmap, tolerance = 6): { x: number; y: number } | null {
  const t = getAnchorTemplate();
  let best: { x: number; y: number; d: number } | null = null;
  for (let y = 0; y + t.h <= bm.h; y++) {
    for (let x = 0; x + t.w <= bm.w; x++) {
      let d = 0;
      // 글씨 픽셀부터 확인 → 대부분 위치에서 바로 탈락
      for (const [dx, dy] of t.ink) {
        if (!bm.data[(y + dy) * bm.w + x + dx] && ++d > tolerance) break;
      }
      if (d > tolerance) continue;
      for (const [dx, dy] of t.blank) {
        if (bm.data[(y + dy) * bm.w + x + dx] && ++d > tolerance) break;
      }
      if (d <= tolerance && (!best || d < best.d)) best = { x, y, d };
    }
  }
  return best ? { x: best.x, y: best.y } : null;
}

/** 앵커 오른쪽의 조각 숫자 읽기 (모든 글자가 견본과 맞아야 함) */
export function readFragmentsNearAnchor(bm: Bitmap, anchor: { x: number; y: number }): { value?: number; text: string } {
  const r = recognizeBand(bm, anchor.y, WIDGET_FONT, anchor.x + FRAGMENT_SEARCH_X[0], anchor.x + FRAGMENT_SEARCH_X[1]);
  const text = r.text;
  if (!/^\d{1,5}$/.test(text)) return { text };
  return { value: Number(text), text };
}

/* ================================================================== */
/* 2. 브라우저 유틸 (함수 안에서만 브라우저 API 사용)                     */
/* ================================================================== */

function abortError(): DOMException {
  return new DOMException('분석이 취소되었습니다.', 'AbortError');
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function progressReporter(cb?: (p: OcrProgress) => void) {
  let last = 0;
  return (percent: number, stage: string) => {
    last = Math.max(last, Math.min(100, Math.round(percent)));
    cb?.({ percent: last, stage });
  };
}

function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

type Drawable = ImageBitmap | HTMLImageElement;

async function loadImage(file: Blob): Promise<Drawable> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      /* <img> 폴백 */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error('이미지를 읽을 수 없어요. PNG·JPG 스크린샷인지 확인해주세요.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function sizeOf(img: Drawable): { w: number; h: number } {
  return 'naturalWidth' in img ? { w: img.naturalWidth, h: img.naturalHeight } : { w: img.width, h: img.height };
}

function releaseImage(img: Drawable): void {
  if ('close' in img) img.close();
}

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('이 브라우저에서는 이미지 처리를 할 수 없어요.');
  return { canvas, ctx };
}

/* ---------- 메소 칸 찾기: 금화(주황) 바로 오른쪽에 이어지는 긴 흰 칸 ---------- */

interface MesoBox {
  x0: number;
  x1: number;
  /** 흰 칸의 위·아래 경계 (포함) */
  y0: number;
  y1: number;
}

/** 글자 사이 빈틈 허용치: 이보다 길게 흰색이 끊기면 칸이 끝난 것으로 본다 (옆 메이플포인트 칸과 분리) */
const MESO_MAX_GAP = 14;
const isWhiteAt = (rgba: ArrayLike<number>, w: number, x: number, y: number) => {
  const k = (y * w + x) * 4;
  return Math.min(rgba[k], rgba[k + 1], rgba[k + 2]) >= 232;
};

function isCoinPixel(r: number, g: number, b: number): boolean {
  return r > 200 && g > 110 && g < 235 && b < 120 && r - b > 110;
}

/** 이미지에서 메소 칸 위치 찾기 (금화 오른쪽으로 가장 길게 이어지는 흰 칸) */
export function findMesoBox(rgba: ArrayLike<number>, w: number, h: number): MesoBox | null {
  let best: { x0: number; x1: number; y: number; len: number } | null = null;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w - 100; x++) {
      const i = row + x * 4;
      if (!isCoinPixel(rgba[i], rgba[i + 1], rgba[i + 2])) continue;
      // 금화 오른쪽 4~24px 안에서 흰 칸 시작
      for (let s = x + 4; s < Math.min(w, x + 24); s++) {
        const j = row + s * 4;
        if (Math.min(rgba[j], rgba[j + 1], rgba[j + 2]) < 240) continue;
        // 흰 칸 끝(e = 마지막 흰 픽셀) 찾기.
        //  - 글씨(어두운 픽셀)는 MESO_MAX_GAP 미만이면 칸 안으로 허용
        //  - 칸 테두리·바깥 배경(중간 회색)이 3px 이상 이어지면 칸이 끝난 것 (옆 메이플포인트 칸과 분리)
        let e = s;
        let dark = 0;
        let mid = 0;
        for (let q = s + 1; q < w; q++) {
          const k = row + q * 4;
          const v = Math.min(rgba[k], rgba[k + 1], rgba[k + 2]);
          if (v >= 240) {
            e = q;
            dark = mid = 0;
            continue;
          }
          dark++;
          mid = v >= 150 ? mid + 1 : 0;
          if (mid >= 3 || dark >= MESO_MAX_GAP) break;
        }
        const len = e - s + 1;
        if (len >= 100 && (!best || len > best.len)) best = { x0: s, x1: e, y, len };
        break;
      }
      x += 3;
    }
  }
  if (!best) return null;
  // 칸의 위·아래 경계: 금화 테두리에 걸리지 않도록 금화와 숫자 사이 흰 여백 열에서 위아래로
  const cx = Math.min(best.x1, best.x0 + 15);
  let y0 = best.y;
  let y1 = best.y;
  while (y0 > 0 && isWhiteAt(rgba, w, cx, y0 - 1) && best.y - y0 < 30) y0--;
  while (y1 + 1 < h && isWhiteAt(rgba, w, cx, y1 + 1) && y1 - best.y < 30) y1++;
  return { x0: best.x0, x1: best.x1, y0, y1 };
}

/* ---------- tesseract (메소·레벨 전용, 지연 로드 + 싱글톤 + 직렬화) ---------- */

type TesseractWorker = Tesseract.Worker;
type LoggerMessage = Tesseract.LoggerMessage;

let workerPromise: Promise<TesseractWorker> | null = null;
/** 엔진 로딩 진행률 구독자 (2장을 동시에 읽어도 두 칸 모두 갱신되도록 집합) */
const workerListeners = new Set<(m: LoggerMessage) => void>();
let languageReady = false;
/** setParameters + recognize 가 다른 작업과 섞이지 않도록 직렬화 */
let ocrQueue: Promise<unknown> = Promise.resolve();

function getWorker(): Promise<TesseractWorker> {
  if (!workerPromise) {
    const p = (async () => {
      const mod = await import('tesseract.js');
      const T = (mod as unknown as { default?: typeof Tesseract }).default ?? (mod as unknown as typeof Tesseract);
      const worker = await T.createWorker(['kor', 'eng'], 1 /* OEM.LSTM_ONLY */, {
        logger: (m) => {
          for (const fn of workerListeners) fn(m);
        },
      });
      languageReady = true;
      return worker;
    })();
    workerPromise = p;
    p.catch(() => {
      if (workerPromise === p) workerPromise = null;
    });
  }
  return workerPromise;
}

function ocrLine(canvas: HTMLCanvasElement, whitelist: string): Promise<string> {
  const job = ocrQueue.then(async () => {
    const worker = await getWorker();
    await worker.setParameters({
      tessedit_pageseg_mode: '7' as Tesseract.PSM, // 한 줄
      tessedit_char_whitelist: whitelist,
      user_defined_dpi: '300',
    });
    const res = await worker.recognize(canvas);
    return (res.data.text ?? '').trim();
  });
  ocrQueue = job.catch(() => {});
  return job;
}

/**
 * 원본 일부를 scale 배 확대한 그레이스케일 캔버스 ('white': 밝은 글씨 → 어둡게 반전).
 * OCR 은 글자 둘레에 여백이 있어야 잘 읽으므로 pad(원본 px) 만큼 흰 여백을 붙인다.
 */
function cropGray(
  src: HTMLCanvasElement,
  x: number,
  y: number,
  w: number,
  h: number,
  scale: number,
  mode: 'gray' | 'white',
  pad = 0,
): HTMLCanvasElement {
  const P = Math.round(pad * scale);
  const { canvas, ctx } = makeCanvas(Math.round(w * scale) + P * 2, Math.round(h * scale) + P * 2);
  ctx.fillStyle = mode === 'white' ? '#000' : '#fff'; // 반전 후 흰색이 되도록
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, x, y, w, h, P, P, Math.round(w * scale), Math.round(h * scale));
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const v = mode === 'white' ? 255 - Math.min(p[i], p[i + 1], p[i + 2]) : (p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000;
    p[i] = p[i + 1] = p[i + 2] = v;
  }
  ctx.putImageData(d, 0, 0);
  return canvas;
}

/* ================================================================== */
/* 3. Mode A: local                                                     */
/* ================================================================== */

async function readLocal(file: Blob, options: ReadOptions, warning?: string): Promise<ScreenSnapshot> {
  const { signal } = options;
  const report = progressReporter(options.onProgress);
  throwIfAborted(signal);

  const onWorkerLog = (m: LoggerMessage) => {
    if (m.status.includes('traineddata') || m.status.includes('language')) {
      report(30 + m.progress * 40, languageReady ? '언어 데이터 불러오는 중' : '언어 데이터 내려받는 중 (첫 1회)');
    } else if (!languageReady) report(20 + m.progress * 10, '엔진 불러오는 중');
  };
  workerListeners.add(onWorkerLog);
  try {
    return await readLocalInner(file, options, report, warning);
  } finally {
    workerListeners.delete(onWorkerLog);
  }
}

async function readLocalInner(
  file: Blob,
  options: ReadOptions,
  report: ReturnType<typeof progressReporter>,
  warning?: string,
): Promise<ScreenSnapshot> {
  const { signal } = options;
  report(2, '이미지 읽는 중');

  const workerP = getWorker(); // 메소·레벨용 엔진을 미리 불러오기
  workerP.catch(() => {});

  const img = await raceAbort(loadImage(file), signal);
  const { w: W, h: H } = sizeOf(img);
  if (W * H > MAX_CANVAS_PIXELS) {
    releaseImage(img);
    throw new Error('이미지가 너무 커요. 게임 스샷 원본을 올려주세요.');
  }
  const { canvas, ctx } = makeCanvas(W, H);
  ctx.drawImage(img, 0, 0);
  releaseImage(img);
  const rgba = ctx.getImageData(0, 0, W, H).data;
  const lines: string[] = [];
  const snap: ScreenSnapshot = { rawText: '', engine: 'local' };

  try {
    // 경험치 바: 맨 아래 14행, 가운데 ±220px
    report(8, '경험치 읽는 중');
    {
      const x0 = Math.max(0, Math.round(W / 2 - 220));
      const w = Math.min(W - x0, 440);
      const y0 = Math.max(0, H - 14);
      const strip = ctx.getImageData(x0, y0, w, H - y0).data;
      const bm = binarizeWhite(strip, w, H - y0, EXP_FONT.threshold);
      const top = findTextBand(bm, EXP_FONT.height);
      const text = top >= 0 ? recognizeBand(bm, top, EXP_FONT).text : '';
      const exp = parseExpPercent(text);
      if (exp !== null) snap.expPercent = exp;
      lines.push(`경험치 바: ${text || '(없음)'}`);
    }

    // 조각 창: "/1000" 앵커 → 오른쪽 숫자
    report(12, '조각 수 읽는 중');
    {
      const bm = binarizeWhite(rgba, W, H, WIDGET_FONT.threshold);
      const anchor = findGaugeAnchor(bm);
      if (anchor) {
        const r = readFragmentsNearAnchor(bm, anchor);
        if (r.value !== undefined) snap.fragments = r.value;
        lines.push(`조각 창: 게이지 @${anchor.x},${anchor.y} → ${r.text || '(없음)'}`);
      } else {
        lines.push('조각 창: 찾지 못함');
      }
    }

    // 메소 칸 위치
    const box = findMesoBox(rgba, W, H);
    throwIfAborted(signal);

    // tesseract: 엔진 준비 대기
    report(20, languageReady ? '메소 읽는 중' : '엔진 불러오는 중');
    try {
      await raceAbort(workerP, signal);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) throw abortError();
      report(100, '일부 인식 완료');
      return {
        ...snap,
        rawText: lines.join('\n'),
        warning: [warning, 'OCR 엔진을 불러오지 못했어요. 메소와 레벨은 직접 확인해주세요.'].filter(Boolean).join(' '),
      };
    }

    report(75, '메소 읽는 중');
    if (box) {
      const crop = cropGray(canvas, box.x0 + 2, box.y0, Math.max(1, box.x1 - box.x0 - 1), box.y1 - box.y0 + 1, 4, 'gray', 8);
      const text = await raceAbort(ocrLine(crop, '0123456789만억조,. '), signal);
      const meso = parseMesoText(text);
      if (meso !== undefined) snap.meso = meso;
      lines.push(`메소: ${text || '(없음)'} @${box.x0}-${box.x1},${box.y0}-${box.y1}`);
    } else {
      lines.push('메소: 인벤토리 메소 칸을 찾지 못함');
    }

    report(90, '레벨 읽는 중');
    {
      const crop = cropGray(canvas, 0, Math.max(0, H - 40), Math.min(W, 200), 28, 4, 'white');
      const text = await raceAbort(ocrLine(crop, ''), signal);
      const level = parseLevelText(text);
      if (level !== undefined) snap.level = level;
      lines.push(`레벨: ${text || '(없음)'}`);
    }
  } finally {
    canvas.width = canvas.height = 0;
  }

  report(100, '완료');
  snap.rawText = lines.join('\n');
  if (warning) snap.warning = warning;
  return snap;
}

/* ================================================================== */
/* 4. Mode B: vision (/api/ocr/snapshot → Gemini)                       */
/* ================================================================== */

function base64LengthOf(bytes: number): number {
  return Math.ceil(bytes / 3) * 4;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^;,]*;base64,/, ''));
    reader.onerror = () => reject(new Error('이미지를 읽을 수 없어요.'));
    reader.readAsDataURL(blob);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** 이 오류로 vision 이 실패하면 안내 문구와 함께 local 로 폴백 */
class VisionFallback extends Error {}

const VISION_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);

/** 화질 우선: 원본이 상한 이내면 그대로, 넘으면 WebP(0.92) → 단계 축소 (JPEG 재인코딩 안 함) */
async function encodeForVision(file: Blob, signal?: AbortSignal): Promise<{ imageBase64: string; mimeType: string }> {
  if (VISION_MIME.has(file.type) && base64LengthOf(file.size) <= MAX_VISION_BASE64_LENGTH) {
    return { imageBase64: await blobToBase64(file), mimeType: file.type };
  }
  const img = await loadImage(file);
  try {
    const { w, h } = sizeOf(img);
    for (let scale = Math.min(1, Math.sqrt(MAX_CANVAS_PIXELS / (w * h))); scale >= 0.3; scale *= 0.85) {
      throwIfAborted(signal);
      const { canvas, ctx } = makeCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = (await canvasToBlob(canvas, 'image/webp', 0.92)) ?? (await canvasToBlob(canvas, 'image/png'));
      canvas.width = canvas.height = 0;
      if (blob && VISION_MIME.has(blob.type) && base64LengthOf(blob.size) <= MAX_VISION_BASE64_LENGTH) {
        return { imageBase64: await blobToBase64(blob), mimeType: blob.type };
      }
    }
  } finally {
    releaseImage(img);
  }
  throw new VisionFallback('이미지가 너무 커서 AI로 보낼 수 없어 로컬 인식으로 분석했어요.');
}

interface VisionPayload {
  meso: number | null;
  fragments: number | null;
  expPercent: number | null;
  level: number | null;
  rawText: string;
}

const VISION_FALLBACK_MESSAGE: Record<number, string> = {
  401: '로그인이 만료돼 로컬 인식으로 분석했어요. 다시 로그인하면 AI 정밀 인식을 쓸 수 있어요.',
  429: 'AI 정밀 인식 호출 한도를 초과해 로컬 인식으로 분석했어요. 잠시 후 다시 시도해주세요.',
  502: 'AI 분석 서버 오류로 로컬 인식으로 분석했어요.',
  503: 'AI 정밀 인식이 아직 설정되지 않아 로컬 인식으로 분석했어요.',
};

async function readVision(file: Blob, options: ReadOptions): Promise<ScreenSnapshot> {
  const { signal } = options;
  const report = progressReporter(options.onProgress);
  report(5, '이미지 준비 중');
  const body = await encodeForVision(file, signal);
  report(25, 'AI 분석 중');

  let res: Response;
  try {
    res = await fetch('/api/ocr/snapshot', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        authorization: `Bearer ${options.accessToken}`,
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (isAbortError(err) || signal?.aborted) throw abortError();
    throw new VisionFallback('AI 분석 서버에 연결하지 못해 로컬 인식으로 분석했어요.');
  }

  const isJson = (res.headers.get('content-type') ?? '').includes('application/json');
  if (res.status === 404 || !isJson) {
    throw new VisionFallback('AI 정밀 인식은 배포 환경에서만 동작해요. 로컬 인식으로 분석했어요.');
  }
  if (!res.ok) {
    throw new VisionFallback(VISION_FALLBACK_MESSAGE[res.status] ?? `AI 정밀 인식에 실패해(${res.status}) 로컬 인식으로 분석했어요.`);
  }
  let data: VisionPayload;
  try {
    data = (await res.json()) as VisionPayload;
  } catch {
    throw new VisionFallback('AI 응답을 해석하지 못해 로컬 인식으로 분석했어요.');
  }
  report(100, '완료');

  const snap: ScreenSnapshot = { rawText: typeof data.rawText === 'string' ? data.rawText : '', engine: 'vision' };
  if (typeof data.meso === 'number') snap.meso = data.meso;
  if (typeof data.fragments === 'number') snap.fragments = data.fragments;
  if (typeof data.expPercent === 'number') snap.expPercent = data.expPercent;
  if (typeof data.level === 'number') snap.level = data.level;
  return snap;
}

/* ================================================================== */
/* 5. 공통 진입점                                                        */
/* ================================================================== */

export async function readScreenSnapshot(file: File | Blob, mode: OcrMode, options: ReadOptions = {}): Promise<ScreenSnapshot> {
  throwIfAborted(options.signal);
  const capturedAt = parseCaptureTime(file instanceof File ? file.name : undefined);
  const withTime = (s: ScreenSnapshot): ScreenSnapshot => (capturedAt !== undefined ? { ...s, capturedAt } : s);

  if (mode === 'local') return withTime(await readLocal(file, options));
  if (!options.accessToken) {
    return withTime(await readLocal(file, options, '로그인하면 AI 정밀 인식을 쓸 수 있어요. 로컬 인식으로 분석했어요.'));
  }
  try {
    return withTime(await readVision(file, options));
  } catch (err) {
    if (isAbortError(err)) throw err;
    if (err instanceof VisionFallback) return withTime(await readLocal(file, options, err.message));
    throw err;
  }
}
