import { AlertTriangle, ImagePlus, Loader2, RotateCcw, ScanText, Sparkles, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { localPrefs } from '../services/storage';
import { supabase } from '../services/supabaseClient';
import { formatMeso, formatNumber } from '../utils/format';
import {
  diffSnapshots,
  isAbortError,
  parseCaptureTime,
  readScreenSnapshot,
  type HuntDiff,
  type OcrMode,
  type OcrProgress,
  type ScreenSnapshot,
} from '../utils/huntScreenOcr';

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const ENGINE_LABEL: Record<OcrMode, string> = { local: '로컬 무료', vision: 'AI 정밀' };
type SlotKey = 'start' | 'end';
const SLOT_LABEL: Record<SlotKey, string> = { start: '시작 스샷', end: '끝 스샷' };
const SLOTS: SlotKey[] = ['start', 'end'];

type SlotStatus =
  | { kind: 'idle' }
  | { kind: 'running'; progress: OcrProgress }
  | { kind: 'done'; snapshot: ScreenSnapshot }
  | { kind: 'error'; message: string };

interface SlotState {
  file: File | null;
  url: string | null;
  status: SlotStatus;
}
type Slots = Record<SlotKey, SlotState>;

const EMPTY_SLOT: SlotState = { file: null, url: null, status: { kind: 'idle' } };

function imageFiles(list: FileList | DataTransferItemList | null | undefined): File[] {
  if (!list) return [];
  const out: File[] = [];
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (entry instanceof File) {
      if (entry.type.startsWith('image/')) out.push(entry);
    } else if (entry.kind === 'file' && entry.type.startsWith('image/')) {
      const f = entry.getAsFile();
      if (f) out.push(f);
    }
  }
  return out;
}

const timeFmt = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

function SnapshotSummary({ s }: { s: ScreenSnapshot }) {
  const item = (label: string, value: string | undefined) => (
    <span className={value === undefined ? 'text-rose-300/80' : 'text-slate-300'}>
      {label} {value ?? '못 읽음'}
    </span>
  );
  return (
    <p className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px]">
      {item('메소', s.meso !== undefined ? formatNumber(s.meso) : undefined)}
      {item('조각', s.fragments !== undefined ? `${s.fragments}개` : undefined)}
      {item('경험치', s.expPercent !== undefined ? `${s.expPercent}%` : undefined)}
      {item('Lv.', s.level !== undefined ? String(s.level) : undefined)}
      {s.capturedAt !== undefined && <span className="text-slate-500">{timeFmt.format(s.capturedAt)}</span>}
    </p>
  );
}

/**
 * 재획 시작·끝 게임 스샷 2장 → 순메소·조각·경험치·소요 시간 자동 입력 패널.
 * 결과는 onExtracted 로만 모달에 전달한다.
 * - 붙여넣기(Ctrl+V)·드롭·파일 선택은 빈 칸부터 채움. 2장을 한 번에 고르면 찍은 시각 순으로 배치
 * - 새 이미지·모드 변경·언마운트 시 해당 칸의 이전 분석은 취소하고 결과를 무시
 */
export default function HuntScreenshotPanel({ onExtracted, onRunningChange }: {
  onExtracted: (diff: HuntDiff | null) => void;
  onRunningChange: (running: boolean) => void;
}) {
  const { user } = useAuth();
  const loggedIn = Boolean(user);
  const [savedMode, setSavedMode] = useState<OcrMode>(() => localPrefs.getUi().ocrMode ?? 'local');
  const mode: OcrMode = loggedIn && savedMode === 'vision' ? 'vision' : 'local';
  // 기기에는 선호 모드만 저장한다. 동의는 현재 기록 창과 계정에서만 유효하다.
  const consentFor = useRef<string | null>(null);
  const chooseMode = useCallback((requested: OcrMode, hasImages: boolean): OcrMode => {
    let next = user ? requested : 'local';
    if (next === 'vision' && user && hasImages && consentFor.current !== user.id) {
      if (window.confirm('이 기록 창에서 AI 정밀로 분석할 스크린샷을 Google Gemini로 전송할까요? 이후 추가하는 사진도 포함됩니다. 채팅과 개인정보를 확인해주세요.')) {
        consentFor.current = user.id;
      } else {
        next = 'local';
      }
    }
    if (next === 'local') consentFor.current = null;
    if (next !== mode) {
      setSavedMode(next);
      localPrefs.setUi({ ocrMode: next });
    }
    return next;
  }, [mode, user]);

  const [slots, setSlots] = useState<Slots>({ start: EMPTY_SLOT, end: EMPTY_SLOT });
  const [dragOver, setDragOver] = useState<SlotKey | null>(null);
  const [coarse] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches);

  const inputRef = useRef<HTMLInputElement>(null);
  const pickTarget = useRef<SlotKey | null>(null);
  const requestIds = useRef<Record<SlotKey, number>>({ start: 0, end: 0 });
  const aborts = useRef<Record<SlotKey, AbortController | null>>({ start: null, end: null });
  /** 칸별 파일 (분석·재분석용, setState 와 별도로 즉시 반영) */
  const filesRef = useRef<Record<SlotKey, File | null>>({ start: null, end: null });
  /** 칸별 미리보기 URL (해제용) */
  const urlsRef = useRef<Record<SlotKey, string | null>>({ start: null, end: null });
  const onExtractedRef = useRef(onExtracted);
  onExtractedRef.current = onExtracted;
  const [manualOrder, setManualOrder] = useState(false);

  const updateSlot = (key: SlotKey, patch: Partial<SlotState>) =>
    setSlots((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  const analyze = useCallback(async (key: SlotKey, file: File, runMode: OcrMode) => {
    // 실제 분석 직전에도 현재 계정의 동의가 없는 요청은 로컬로 제한한다.
    if (!user || consentFor.current !== user.id) runMode = 'local';
    aborts.current[key]?.abort();
    const controller = new AbortController();
    aborts.current[key] = controller;
    const id = ++requestIds.current[key];
    const isCurrent = () => id === requestIds.current[key] && !controller.signal.aborted;

    updateSlot(key, { status: { kind: 'running', progress: { percent: 0, stage: '준비 중' } } });
    try {
      // 만료 직전 토큰을 보내지 않도록 분석 직전에 최신 세션을 받는다
      const accessToken =
        runMode === 'vision' ? ((await supabase?.auth.getSession())?.data.session?.access_token ?? undefined) : undefined;
      if (!isCurrent()) return;
      const snapshot = await readScreenSnapshot(file, runMode, {
        signal: controller.signal,
        accessToken,
        onProgress: (progress) => {
          if (isCurrent()) updateSlot(key, { status: { kind: 'running', progress } });
        },
      });
      if (!isCurrent()) return;
      updateSlot(key, { status: { kind: 'done', snapshot } });
    } catch (err) {
      if (isAbortError(err) || !isCurrent()) return;
      updateSlot(key, { status: { kind: 'error', message: err instanceof Error ? err.message : String(err) } });
    }
  }, [user]);

  /** 칸 비우기: 진행 중 분석 취소 + 미리보기 URL 해제 */
  const releaseSlot = (key: SlotKey) => {
    requestIds.current[key]++;
    aborts.current[key]?.abort();
    const url = urlsRef.current[key];
    if (url) URL.revokeObjectURL(url);
    urlsRef.current[key] = null;
    filesRef.current[key] = null;
  };

  /** 칸에 이미지 넣기. 상태는 함수형으로만 갱신해 다른 칸의 분석 상태를 덮어쓰지 않는다 */
  const setFile = useCallback(
    (key: SlotKey, file: File, runMode: OcrMode) => {
      releaseSlot(key);
      setManualOrder(false);
      if (file.size > MAX_FILE_BYTES) {
        updateSlot(key, { ...EMPTY_SLOT, status: { kind: 'error', message: '이미지가 너무 커요 (최대 25MB).' } });
        return;
      }
      const url = URL.createObjectURL(file);
      urlsRef.current[key] = url;
      filesRef.current[key] = file;
      setSlots((prev) => ({ ...prev, [key]: { file, url, status: { kind: 'idle' } } }));
      void analyze(key, file, runMode);
    },
    [analyze],
  );

  /** 여러 장 받기: 지정 칸 또는 빈 칸부터. 2장이면 찍은 시각 순으로 시작/끝 */
  const acceptFiles = useCallback(
    (files: File[], target: SlotKey | null) => {
      const imgs = files.filter((f) => f.type.startsWith('image/'));
      if (imgs.length === 0) return;
      const runMode = chooseMode(mode, imgs.slice(0, 2).some(file => file.size <= MAX_FILE_BYTES));
      if (imgs.length >= 2) {
        const [a, b] = imgs;
        const first = parseCaptureTime(a.name);
        const second = parseCaptureTime(b.name);
        const reverse = first !== undefined && second !== undefined && first > second;
        setFile('start', reverse ? b : a, runMode);
        setFile('end', reverse ? a : b, runMode);
        return;
      }
      const cur = filesRef.current;
      const key: SlotKey = target ?? (!cur.start ? 'start' : 'end');
      setFile(key, imgs[0], runMode);
    },
    [chooseMode, mode, setFile],
  );

  const anyRunning = SLOTS.some((k) => slots[k].status.kind === 'running');
  useLayoutEffect(() => onRunningChange(anyRunning), [anyRunning, onRunningChange]);

  // 두 칸 중 하나라도 바뀌면 이전 결과를 폼에서도 무효화한다.
  const diff = useMemo(() => {
    const s = slots.start.status;
    const e = slots.end.status;
    return s.kind === 'done' && e.kind === 'done'
      ? diffSnapshots(s.snapshot, e.snapshot, !manualOrder)
      : null;
  }, [slots.start.status, slots.end.status, manualOrder]);
  useLayoutEffect(() => onExtractedRef.current(diff), [diff]);

  // 언마운트: 진행 중 분석 취소 + 미리보기 URL 해제
  useEffect(() => () => SLOTS.forEach(releaseSlot), []);

  /** 두 칸 다시 분석 */
  const reanalyzeAll = (requested: OcrMode) => {
    const runMode = chooseMode(requested, SLOTS.some(k => filesRef.current[k] !== null));
    if (requested !== mode && runMode === mode) return; // 전환 취소 시 기존 로컬 결과 유지
    for (const k of SLOTS) {
      const f = filesRef.current[k];
      if (f) void analyze(k, f, runMode);
    }
  };

  // Ctrl+V: 이미지가 있을 때만 가로채기 (텍스트 붙여넣기는 그대로)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const data = e.clipboardData;
      const files = imageFiles(data?.files);
      const list = files.length ? files : imageFiles(data?.items);
      if (list.length === 0) return;
      e.preventDefault();
      acceptFiles(list, null);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [acceptFiles]);

  const changeMode = (next: OcrMode) => {
    if (next === mode || (next === 'vision' && !loggedIn)) return;
    reanalyzeAll(next);
  };

  const clearSlot = (key: SlotKey) => {
    releaseSlot(key);
    setManualOrder(false);
    setSlots((prev) => ({ ...prev, [key]: EMPTY_SLOT }));
  };

  const onDrop = (key: SlotKey) => (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragOver(null);
    acceptFiles(imageFiles(e.dataTransfer.files), e.dataTransfer.files.length >= 2 ? null : key);
  };

  const anyFile = Boolean(slots.start.file || slots.end.file);
  const swapSlots = () => {
    if (anyRunning) return;
    // 이미 계산한 결과와 미리보기 소유권도 함께 옮겨 재전송을 피한다.
    const { start, end } = slots;
    filesRef.current = { start: end.file, end: start.file };
    urlsRef.current = { start: end.url, end: start.url };
    setManualOrder(true);
    setSlots({ start: end, end: start });
  };
  const results = diff
    ? [
        diff.durationMinutes !== undefined && `시간 ${diff.durationMinutes}분`,
        diff.pureMeso !== undefined && `순메소 ${formatMeso(diff.pureMeso)}`,
        diff.solErdaFragments !== undefined && `조각 ${diff.solErdaFragments}개`,
        diff.expGainedPercent !== undefined && `경험치 ${diff.expGainedPercent}%`,
      ].filter((v): v is string => Boolean(v))
    : [];
  const warnings = SLOTS.map((k) => {
    const st = slots[k].status;
    return st.kind === 'done' ? st.snapshot.warning : undefined;
  }).filter((w, i, arr): w is string => Boolean(w) && arr.indexOf(w) === i);

  return (
    <section
      className="col-span-2 rounded-xl border border-slate-700/60 bg-slate-900/40 p-3 sm:col-span-6"
      aria-label="재획 시작·끝 스샷으로 자동 입력"
      data-testid="ocr-panel"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <ScanText className="size-4 text-maple-orange" aria-hidden />
        <h3 className="flex-1 text-sm font-semibold text-slate-100">시작·끝 스샷으로 자동 입력</h3>
        <div role="radiogroup" aria-label="인식 모드" className="flex rounded-lg border border-slate-700 p-0.5 text-xs">
          {(['local', 'vision'] as const).map((m) => {
            const disabled = m === 'vision' && !loggedIn;
            const active = mode === m;
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                title={disabled ? '로그인 필요' : undefined}
                onClick={() => changeMode(m)}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                  active ? 'bg-maple-orange/20 font-semibold text-orange-200' : 'text-slate-400 hover:text-slate-200'
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                {m === 'vision' && <Sparkles className="size-3" aria-hidden />}
                {ENGINE_LABEL[m]}
              </button>
            );
          })}
        </div>
      </div>

      <p className="mb-2 text-[11px] text-slate-500">
        인벤토리 창을 연 상태로 재획 시작·끝에 게임 스샷(PrtSc)을 찍어 올리면 순메소·조각·경험치·시간을 계산해요.
        {mode === 'vision' ? (
          <span className="text-purple-300/90"> 이 창에서 처음 전송할 때 동의를 묻습니다. 동의 후 추가한 사진도 Google Gemini로 전송됩니다.</span>
        ) : (
          <span>
            {' '}경험치·조각은 1366×768 화면 기준이라, 다른 해상도에서는 비워질 수 있어요(직접 입력
            {loggedIn ? ' 또는 AI 정밀' : ', AI 정밀은 로그인 후 사용 가능'}).
          </span>
        )}
      </p>

      <div className="grid grid-cols-2 gap-2">
        {SLOTS.map((key) => {
          const slot = slots[key];
          const st = slot.status;
          return (
            <div key={key} className="min-w-0" data-testid={`ocr-slot-${key}`}>
              <p className="mb-1 text-[11px] font-medium text-slate-400">{SLOT_LABEL[key]}</p>
              {slot.url ? (
                <div className="relative">
                  <img
                    src={slot.url}
                    alt={`${SLOT_LABEL[key]} 미리보기`}
                    className="h-24 w-full rounded-lg border border-slate-700 bg-black object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => clearSlot(key)}
                    className="absolute -right-1.5 -top-1.5 rounded-full border border-slate-600 bg-slate-800 p-0.5 text-slate-300 hover:text-white"
                    aria-label={`${SLOT_LABEL[key]} 지우기`}
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    pickTarget.current = key;
                    inputRef.current?.click();
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOver !== key) setDragOver(key);
                  }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={onDrop(key)}
                  className={`flex h-24 w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-2 text-center text-[11px] transition ${
                    dragOver === key
                      ? 'border-maple-orange bg-maple-orange/10 text-orange-200'
                      : 'border-slate-600 text-slate-400 hover:border-slate-500 hover:text-slate-300'
                  }`}
                >
                  <ImagePlus className="size-5" aria-hidden />
                  {coarse ? '탭해서 스샷 선택' : '붙여넣기 (Ctrl+V) · 드래그 · 클릭'}
                </button>
              )}

              {st.kind === 'running' && (
                <div className="mt-1.5" role="status" aria-live="polite">
                  <div className="mb-0.5 flex items-center justify-between text-[10px] text-slate-400">
                    <span className="flex items-center gap-1 truncate">
                      <Loader2 className="size-3 shrink-0 animate-spin" aria-hidden />
                      {st.progress.stage}
                    </span>
                    <span>{st.progress.percent}%</span>
                  </div>
                  <div className="h-1 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-maple-orange transition-[width] duration-300"
                      style={{ width: `${st.progress.percent}%` }}
                    />
                  </div>
                </div>
              )}
              {st.kind === 'done' && (
                <div className="mt-1.5">
                  <SnapshotSummary s={st.snapshot} />
                </div>
              )}
              {st.kind === 'error' && <p className="mt-1.5 text-[11px] text-rose-300">{st.message}</p>}
            </div>
          );
        })}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          acceptFiles(files, files.length >= 2 ? null : pickTarget.current);
          e.target.value = ''; // 같은 파일 다시 선택 허용
        }}
      />

      {warnings.map((w) => (
        <p
          key={w}
          className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {w}
        </p>
      ))}

      {diff && (
        <div className="mt-2 space-y-1" data-testid="ocr-result">
          {results.length > 0 && (
            <p className="text-xs text-emerald-300">계산 결과 {results.join(' · ')} · 직접 입력한 값은 유지됩니다. 숫자를 확인해주세요.</p>
          )}
          {diff.notes.map((n) => (
            <p key={n} className="text-[11px] text-amber-200">
              · {n}
            </p>
          ))}
        </div>
      )}
      {!diff && anyFile && !anyRunning && (slots.start.file === null || slots.end.file === null) && (
        <p className="mt-2 text-[11px] text-slate-500">
          {slots.start.file ? '끝 스샷도 올려주세요.' : '시작 스샷도 올려주세요.'}
        </p>
      )}

      {slots.start.file && slots.end.file && (
        <button type="button" disabled={anyRunning} className="btn-ghost mt-2 mr-2 text-xs" onClick={swapSlots}>
          시작 ↔ 끝 바꾸기
        </button>
      )}

      {anyFile && !anyRunning && (
        <button
          type="button"
          onClick={() => reanalyzeAll(mode)}
          className="mt-2 inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
        >
          <RotateCcw className="size-3" aria-hidden />
          다시 분석
        </button>
      )}

      {SLOTS.some((k) => slots[k].status.kind === 'done') && (
        <details className="mt-2 text-[11px] text-slate-500">
          <summary className="cursor-pointer select-none hover:text-slate-300">
            인식 원본 보기 · 엔진:{' '}
            {SLOTS.map((k) => {
              const st = slots[k].status;
              return st.kind === 'done' ? ENGINE_LABEL[st.snapshot.engine] : null;
            })
              .filter(Boolean)
              .filter((v, i, a) => a.indexOf(v) === i)
              .join(', ')}
          </summary>
          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-black/40 p-2 font-mono text-[11px] text-slate-400">
            {SLOTS.map((k) => {
              const st = slots[k].status;
              return st.kind === 'done' ? `[${SLOT_LABEL[k]}]\n${st.snapshot.rawText || '(없음)'}` : null;
            })
              .filter(Boolean)
              .join('\n\n')}
          </pre>
        </details>
      )}
    </section>
  );
}
