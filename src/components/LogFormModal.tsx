import { Coins, Gem, NotebookPen, Sparkles } from 'lucide-react';
import { useCallback, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMapleLog } from '../context/MapleLogContext';
import type { HuntDiff } from '../utils/huntScreenOcr';
import type { HuntingLogInsert, LogFormState } from '../types/maple';
import {
  calcHourlyProfit,
  calcTotalProfit,
  formatIntegerInput,
  formatMeso,
  formatMesoShort,
  formatNumber,
  parseNumberInput,
  resolveFragmentPrice,
  toDateTimeLocalValue,
  type FragmentPriceSource,
} from '../utils/format';
import { findNewRecords, type NewRecord } from '../utils/stats';
import HuntScreenshotPanel from './HuntScreenshotPanel';
import Modal from './Modal';

interface FormState {
  character_id: string;
  hunting_ground: string;
  duration_minutes: string;
  pure_meso: string;
  sol_erda_fragments: string;
  fragment_unit_price: string;
  exp_gained_percent: string;
  meso_rate: string;
  drop_rate: string;
  memo: string;
  hunted_at: string;
}

type Errors = Partial<Record<keyof FormState, string>>;

/** OCR 로 자동 입력될 수 있는 필드 */
type AutoField = 'hunted_at' | 'duration_minutes' | 'pure_meso' | 'sol_erda_fragments' | 'exp_gained_percent';
const AUTO_INPUT_CLASS = 'border-maple-orange! ring-1 ring-maple-orange/30';

const intToInput = (n: number | null | undefined) => (n == null ? '' : formatIntegerInput(String(Math.round(n))));
const numToInput = (n: number | null | undefined) => (n == null ? '' : String(n));

function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
  className = '',
  autoFilled = false,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
  autoFilled?: boolean;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="label">
        {label}
      </label>
      {children}
      {/* 좁은 칸에서도 라벨이 꺾이지 않도록 배지는 입력칸 아래 */}
      {autoFilled && !error && (
        <span className="mt-1 inline-block rounded-full bg-maple-orange/15 px-1.5 py-0.5 text-[10px] font-medium text-orange-200">
          자동 입력됨 — 숫자 확인
        </span>
      )}
      {error ? (
        <p className="mt-1 text-xs text-rose-400">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

function recordLabel({ kind, value }: NewRecord): string {
  if (kind === 'fragments') return `시간당 최다 조각 ${formatNumber(value, 1)}개`;
  return `${kind === 'hourly' ? '최고 시급' : '하루 최고 수익'} ${formatMesoShort(value)}`;
}

export default function LogFormModal({ request }: { request: LogFormState }) {
  const { characters, logs, settings, selectedCharacterId, createLog, updateLog, closeLogForm, pushToast } = useMapleLog();
  const editing = request.editing;

  const worldOf = (characterId: string) => characters.find((c) => c.id === characterId)?.world_name ?? null;

  // 새 기록: prefill에 character_id 키가 있으면(null 포함) 그 값, 없으면 현재 선택 캐릭터
  const initialCharacterId =
    request.prefill && 'character_id' in request.prefill
      ? (request.prefill.character_id ?? '')
      : (selectedCharacterId ?? '');

  const [priceSource, setPriceSource] = useState<FragmentPriceSource | 'snapshot' | 'manual'>(() => {
    if (editing) return 'snapshot';
    if (request.prefill?.fragment_unit_price != null) return 'manual';
    return resolveFragmentPrice(settings, worldOf(initialCharacterId)).source;
  });

  const [baseForm, setForm] = useState<FormState>(() => {
    if (editing) {
      return {
        character_id: editing.character_id ?? '',
        hunting_ground: editing.hunting_ground,
        duration_minutes: String(editing.duration_minutes),
        pure_meso: intToInput(editing.pure_meso),
        sol_erda_fragments: numToInput(editing.sol_erda_fragments),
        fragment_unit_price: intToInput(editing.fragment_unit_price),
        exp_gained_percent: numToInput(editing.exp_gained_percent),
        meso_rate: numToInput(editing.meso_rate),
        drop_rate: numToInput(editing.drop_rate),
        memo: editing.memo ?? '',
        hunted_at: toDateTimeLocalValue(editing.hunted_at),
      };
    }
    const p = request.prefill ?? {};
    const { price } = resolveFragmentPrice(settings, worldOf(initialCharacterId));
    return {
      character_id: initialCharacterId,
      hunting_ground: p.hunting_ground ?? '',
      duration_minutes: p.duration_minutes ? String(p.duration_minutes) : '',
      pure_meso: intToInput(p.pure_meso),
      sol_erda_fragments: numToInput(p.sol_erda_fragments),
      fragment_unit_price: intToInput(p.fragment_unit_price ?? price),
      exp_gained_percent: numToInput(p.exp_gained_percent),
      meso_rate: numToInput(p.meso_rate),
      drop_rate: numToInput(p.drop_rate),
      memo: p.memo ?? '',
      hunted_at: toDateTimeLocalValue(p.hunted_at ?? new Date()),
    };
  });
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  // 직접 쓴 값과 처음 채워진 값은 원본에 유지한다. OCR은 화면에 덧씌우는 임시 값이다.
  const manual = useRef(new Set<keyof FormState>());
  const [ocrValues, setOcrValues] = useState<Partial<Pick<FormState, AutoField>>>({});
  const [analyzing, setAnalyzing] = useState(false);
  const form = { ...baseForm, ...ocrValues };

  const [initialForm] = useState(baseForm);
  const usedScreenshot = useRef(false);
  const [confirmingClose, setConfirmingClose] = useState(false);
  const onAnalyzingChange = useCallback((running: boolean) => {
    if (running) usedScreenshot.current = true;
    setAnalyzing(running);
  }, []);
  /** 배경 클릭·ESC·X: 작성한 내용이 있으면 닫기 전에 확인한다 */
  const requestClose = () => {
    const edited = (Object.keys(baseForm) as (keyof FormState)[]).some((key) => baseForm[key] !== initialForm[key]);
    if (edited || usedScreenshot.current) setConfirmingClose(true);
    else closeLogForm(request.key);
  };
  const autoFilled = new Set(Object.keys(ocrValues));

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    manual.current.add(key);
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
    if (autoFilled.has(key)) {
      setOcrValues(prev => {
        const next = { ...prev };
        delete next[key as AutoField];
        return next;
      });
    }
  };

  const onOcrExtracted = (r: HuntDiff | null) => {
    if (!r) {
      setOcrValues(prev => Object.keys(prev).length ? {} : prev);
      return;
    }
    const patch: Partial<Pick<FormState, AutoField>> = {};
    if (r.startedAt !== undefined) patch.hunted_at = toDateTimeLocalValue(r.startedAt);
    if (r.durationMinutes !== undefined) patch.duration_minutes = String(r.durationMinutes);
    if (r.pureMeso !== undefined) patch.pure_meso = formatIntegerInput(String(r.pureMeso));
    if (r.solErdaFragments !== undefined) patch.sol_erda_fragments = String(r.solErdaFragments);
    if (r.expGainedPercent !== undefined) patch.exp_gained_percent = String(r.expGainedPercent);
    for (const key of Object.keys(patch) as AutoField[]) {
      if (manual.current.has(key)) delete patch[key];
    }
    setOcrValues(patch);
    setErrors((e) => {
      const next = { ...e };
      for (const key of Object.keys(patch) as AutoField[]) delete next[key];
      return next;
    });
  };
  const autoCls = (k: AutoField) => (autoFilled.has(k) ? ` ${AUTO_INPUT_CLASS}` : '');

  /** 캐릭터 선택 → 해당 월드 단가 → 기본 단가 순으로 자동 채움 */
  const onCharacterChange = (characterId: string) => {
    const { price, source } = resolveFragmentPrice(settings, worldOf(characterId));
    setForm((f) => ({ ...f, character_id: characterId, fragment_unit_price: formatIntegerInput(String(price)) }));
    setPriceSource(source);
  };

  const parsed = useMemo(() => {
    const duration = parseNumberInput(form.duration_minutes) ?? 0;
    const meso = parseNumberInput(form.pure_meso) ?? 0;
    const frags = parseNumberInput(form.sol_erda_fragments) ?? 0;
    const unit = parseNumberInput(form.fragment_unit_price) ?? 0;
    const total = calcTotalProfit({ pure_meso: meso, sol_erda_fragments: frags, fragment_unit_price: unit });
    return { duration, meso, frags, unit, total, hourly: calcHourlyProfit(total, duration) };
  }, [form.duration_minutes, form.pure_meso, form.sol_erda_fragments, form.fragment_unit_price]);

  const validate = (): Errors => {
    const e: Errors = {};
    if (!form.hunting_ground.trim()) e.hunting_ground = '사냥터를 입력해주세요.';
    const d = parseNumberInput(form.duration_minutes);
    if (d === null || !Number.isInteger(d) || d <= 0) e.duration_minutes = '1분 이상의 정수로 입력해주세요.';
    else if (d > 1440) e.duration_minutes = '최대 1,440분(24시간)까지 입력할 수 있어요.';
    const f = parseNumberInput(form.sol_erda_fragments);
    if (f !== null && (!Number.isInteger(f) || f < 0)) e.sol_erda_fragments = '0 이상의 정수로 입력해주세요.';
    const exp = parseNumberInput(form.exp_gained_percent);
    if (exp !== null && (exp < 0 || exp > 9999.999 || Math.round(exp * 1000) / 1000 !== exp))
      e.exp_gained_percent = '0 ~ 9999.999 사이 소수점 세 자리까지 입력해주세요.';
    for (const k of ['meso_rate', 'drop_rate'] as const) {
      const v = parseNumberInput(form[k]);
      if (v !== null && (!Number.isInteger(v) || v < 0 || v > 1000)) e[k] = '0 ~ 1000 정수';
    }
    if (!form.hunted_at || Number.isNaN(new Date(form.hunted_at).getTime())) e.hunted_at = '날짜를 확인해주세요.';
    return e;
  };

  const onSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (saving || analyzing) return;
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length > 0) return;

    const exp = parseNumberInput(form.exp_gained_percent);
    const payload: HuntingLogInsert = {
      character_id: form.character_id || null,
      hunting_ground: form.hunting_ground.trim(),
      duration_minutes: parsed.duration,
      pure_meso: Math.round(parsed.meso),
      sol_erda_fragments: Math.round(parsed.frags),
      // 저장 시점 단가 스냅샷
      fragment_unit_price: Math.round(parsed.unit),
      exp_gained_percent: exp === null ? null : Math.round(exp * 1000) / 1000,
      meso_rate: parseNumberInput(form.meso_rate),
      drop_rate: parseNumberInput(form.drop_rate),
      memo: form.memo.trim() || null,
      hunted_at: new Date(form.hunted_at).toISOString(),
    };

    setSaving(true);
    try {
      const saved = editing ? await updateLog(editing.id, payload) : await createLog(payload);
      const records = editing ? [] : findNewRecords(logs, saved);
      const summary = `${saved.hunting_ground} · 실질 수익 ${formatMeso(calcTotalProfit(saved))} 메소`;
      pushToast({
        kind: 'success',
        title: records.length > 0 ? '신기록 달성! 재획 기록을 저장했어요' : editing ? '기록을 수정했어요' : '재획 기록을 저장했어요',
        message: [...records.map(recordLabel), summary].join(' · '),
      });
      closeLogForm(request.key);
    } catch (err) {
      pushToast({ kind: 'error', title: '저장 실패', message: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  };

  const priceHint = (() => {
    const world = worldOf(form.character_id);
    if (priceSource === 'manual') return '직접 입력한 단가 (캐릭터를 바꾸면 시세 재적용)';
    if (priceSource === 'snapshot') return '기록 당시 단가 (캐릭터를 바꾸면 현재 시세로 재적용)';
    if (priceSource === 'world') return `${world} 월드 단가 적용`;
    return world ? `${world} 월드 단가 미설정 → 기본 단가 적용` : '기본 단가 적용';
  })();

  return (
    <Modal
      open
      locked={saving}
      onClose={requestClose}
      title={editing ? '재획 기록 수정' : '재획 기록 추가'}
      icon={<NotebookPen className="size-5 text-maple-orange" aria-hidden />}
      maxWidth="sm:max-w-2xl"
      footer={confirmingClose && !saving ? (
        <>
          <p role="alert" className="mr-auto text-sm text-amber-200">작성 중인 내용이 사라져요. 닫을까요?</p>
          <button type="button" className="btn-danger shrink-0 whitespace-nowrap" onClick={() => closeLogForm(request.key)}>
            버리고 닫기
          </button>
          <button type="button" className="btn-primary shrink-0 whitespace-nowrap" autoFocus onClick={() => setConfirmingClose(false)}>
            계속 작성
          </button>
        </>
      ) : (
        <>
          <button type="button" className="btn-ghost" disabled={saving} onClick={() => closeLogForm(request.key)}>
            취소
          </button>
          <button type="submit" form="log-form" className="btn-primary min-w-24" disabled={saving || analyzing}>
            {analyzing ? '분석 중' : editing ? '수정 저장' : '기록 저장'}
          </button>
        </>
      )}
    >
      <form id="log-form" onSubmit={onSubmit} noValidate className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-6">
        {!editing && <HuntScreenshotPanel onExtracted={onOcrExtracted} onRunningChange={onAnalyzingChange} />}

        <Field label="캐릭터" htmlFor="lf-character" className="col-span-2 sm:col-span-3">
          <select
            id="lf-character"
            className="input"
            value={form.character_id}
            onChange={(e) => onCharacterChange(e.target.value)}
          >
            <option value="">캐릭터 미지정</option>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nickname} ({c.world_name} · Lv.{c.level})
              </option>
            ))}
          </select>
        </Field>

        <Field
          label="사냥 일시"
          htmlFor="lf-date"
          error={errors.hunted_at}
          className="col-span-2 sm:col-span-3"
          autoFilled={autoFilled.has('hunted_at')}
        >
          <input
            id="lf-date"
            type="datetime-local"
            className={`input${autoCls('hunted_at')}`}
            value={form.hunted_at}
            onChange={(e) => set('hunted_at', e.target.value)}
          />
        </Field>

        <Field label="사냥터 *" htmlFor="lf-ground" error={errors.hunting_ground} className="col-span-2 sm:col-span-6">
          <input
            id="lf-ground"
            className="input"
            placeholder="예: 아르테리아"
            value={form.hunting_ground}
            onChange={(e) => set('hunting_ground', e.target.value)}
            maxLength={40}
            autoComplete="off"
          />
          {settings.favorite_grounds.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5" aria-label="자주 가는 사냥터">
              {settings.favorite_grounds.map((g) => {
                const active = form.hunting_ground.trim() === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => set('hunting_ground', g)}
                    className={`chip ${
                      active
                        ? 'border-maple-orange/70 bg-maple-orange/15 text-orange-200'
                        : 'border-slate-600/60 bg-slate-800/60 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
          )}
        </Field>

        <Field
          label="소요 시간 (분) *"
          htmlFor="lf-duration"
          error={errors.duration_minutes}
          className="col-span-1 sm:col-span-2"
          autoFilled={autoFilled.has('duration_minutes')}
        >
          <input
            id="lf-duration"
            type="number"
            inputMode="numeric"
            min={1}
            className={`input text-right${autoCls('duration_minutes')}`}
            value={form.duration_minutes}
            onChange={(e) => set('duration_minutes', e.target.value)}
          />
        </Field>

        <Field
          label="순메소"
          htmlFor="lf-meso"
          className="col-span-1 sm:col-span-4"
          autoFilled={autoFilled.has('pure_meso')}
          hint={parsed.meso > 0 ? `${formatMeso(parsed.meso)} 메소` : '재획 종료 시점 메소 - 시작 메소'}
        >
          <input
            id="lf-meso"
            inputMode="numeric"
            className={`input text-right${autoCls('pure_meso')}`}
            placeholder="0"
            value={form.pure_meso}
            onChange={(e) => set('pure_meso', formatIntegerInput(e.target.value))}
          />
        </Field>

        <Field
          label="솔 에르다 조각 (개)"
          htmlFor="lf-frag"
          error={errors.sol_erda_fragments}
          className="col-span-1 sm:col-span-2"
          autoFilled={autoFilled.has('sol_erda_fragments')}
        >
          <input
            id="lf-frag"
            type="number"
            inputMode="numeric"
            min={0}
            className={`input text-right${autoCls('sol_erda_fragments')}`}
            placeholder="0"
            value={form.sol_erda_fragments}
            onChange={(e) => set('sol_erda_fragments', e.target.value)}
          />
        </Field>

        <Field label="조각 단가 (메소)" htmlFor="lf-unit" className="col-span-1 sm:col-span-4" hint={priceHint}>
          <input
            id="lf-unit"
            inputMode="numeric"
            className="input text-right"
            value={form.fragment_unit_price}
            onChange={(e) => {
              set('fragment_unit_price', formatIntegerInput(e.target.value));
              setPriceSource('manual');
            }}
          />
        </Field>

        <Field
          label="경험치 증가 (%)"
          htmlFor="lf-exp"
          error={errors.exp_gained_percent}
          className="col-span-2 sm:col-span-2"
          autoFilled={autoFilled.has('exp_gained_percent')}
        >
          <input
            id="lf-exp"
            type="number"
            inputMode="decimal"
            step="0.001"
            min={0}
            className={`input text-right${autoCls('exp_gained_percent')}`}
            placeholder="선택"
            value={form.exp_gained_percent}
            onChange={(e) => set('exp_gained_percent', e.target.value)}
          />
        </Field>
        <Field label="메획 (%)" htmlFor="lf-meso-rate" error={errors.meso_rate} className="col-span-1 sm:col-span-2">
          <input
            id="lf-meso-rate"
            type="number"
            inputMode="numeric"
            min={0}
            className="input text-right"
            placeholder="선택"
            value={form.meso_rate}
            onChange={(e) => set('meso_rate', e.target.value)}
          />
        </Field>
        <Field label="아획 (%)" htmlFor="lf-drop-rate" error={errors.drop_rate} className="col-span-1 sm:col-span-2">
          <input
            id="lf-drop-rate"
            type="number"
            inputMode="numeric"
            min={0}
            className="input text-right"
            placeholder="선택"
            value={form.drop_rate}
            onChange={(e) => set('drop_rate', e.target.value)}
          />
        </Field>

        <Field label="한 줄 메모" htmlFor="lf-memo" className="col-span-2 sm:col-span-6">
          <input
            id="lf-memo"
            className="input"
            placeholder="예: 썬데이 메이플, 경뿌 받음"
            maxLength={100}
            value={form.memo}
            onChange={(e) => set('memo', e.target.value)}
          />
        </Field>

        {/* 실시간 수익 미리보기 */}
        <div className="col-span-2 grid grid-cols-3 gap-2 rounded-xl border border-slate-700/60 bg-slate-900/50 p-3 sm:col-span-6">
          <div>
            <p className="flex items-center gap-1 text-[11px] text-slate-400">
              <Gem className="size-3 text-maple-erda" aria-hidden />
              조각 환산
            </p>
            <p className="mt-0.5 text-sm font-semibold text-purple-200">
              {formatMeso(parsed.frags * parsed.unit)}
            </p>
          </div>
          <div>
            <p className="flex items-center gap-1 text-[11px] text-slate-400">
              <Coins className="size-3 text-maple-orange" aria-hidden />
              총 실질 수익
            </p>
            <p className="mt-0.5 text-sm font-semibold text-slate-50">{formatMeso(parsed.total)}</p>
          </div>
          <div>
            <p className="flex items-center gap-1 text-[11px] text-slate-400">
              <Sparkles className="size-3 text-amber-300" aria-hidden />
              시간당 수익
            </p>
            <p className="mt-0.5 text-sm font-semibold text-orange-200">
              {parsed.duration > 0 ? formatMeso(parsed.hourly) : '-'}
            </p>
          </div>
          {parsed.frags > 0 && (
            <p className="col-span-3 text-[11px] text-slate-500">
              조각 {formatNumber(parsed.frags)}개 × {formatMeso(parsed.unit)} 메소 (저장 시 단가 고정)
            </p>
          )}
        </div>
      </form>
    </Modal>
  );
}
