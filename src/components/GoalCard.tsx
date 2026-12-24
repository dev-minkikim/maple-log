import { Pencil, Target } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useMapleLog } from '../context/MapleLogContext';
import { formatMeso, formatMesoShort, formatNumber, parseKoreanMeso, summarizeLogs } from '../utils/format';
import { goalProgress, logsInPeriod } from '../utils/stats';

/** 계정 전체의 이번 달 목표. 기간·캐릭터 필터와 상관없이 이번 달 모든 기록으로 계산한다. */
export default function GoalCard() {
  const { logs, settings, updateSettings } = useMapleLog();
  const goal = settings.monthly_meso_goal;
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const now = new Date();
  const earned = useMemo(() => summarizeLogs(logsInPeriod(logs, 'month', new Date())).totalProfit, [logs]);
  const parsed = draft === null ? null : parseKoreanMeso(draft);

  const save = async (value: number | null) => {
    setSaving(true);
    setError(null);
    try {
      await updateSettings({ monthly_meso_goal: value });
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (parsed === null || parsed <= 0 || !Number.isSafeInteger(parsed)) setError('목표 금액을 확인해주세요.');
    else void save(parsed);
  };
  const cancel = () => {
    setDraft(null);
    setError(null);
  };

  const content = () => {
    if (draft !== null) {
      return (
        <form onSubmit={onSubmit}>
          <label htmlFor="goal-input" className="mb-1.5 block text-sm font-semibold text-slate-300">
            {now.getMonth() + 1}월 목표 (메소)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="goal-input"
              className="input max-w-56 min-w-0 flex-1 text-base!"
              placeholder="억·만 단위로 입력"
              autoComplete="off"
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button type="submit" className="btn-primary min-h-10" disabled={saving}>
              저장
            </button>
            <button type="button" className="btn-ghost min-h-10" disabled={saving} onClick={cancel}>
              취소
            </button>
            {goal !== null && (
              <button type="button" className="btn min-h-10 text-slate-300 hover:text-rose-300" disabled={saving} onClick={() => void save(null)}>
                목표 없애기
              </button>
            )}
          </div>
          <p className={`mt-1.5 text-[13px] ${error ? 'text-rose-300' : 'text-slate-400'}`} role={error ? 'alert' : undefined}>
            {error ?? (parsed ? `${formatMeso(parsed)} 메소` : '모든 캐릭터의 이번 달 수익으로 계산해요.')}
          </p>
        </form>
      );
    }
    if (goal === null) {
      return (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-sm text-slate-300">
            <Target className="size-5 text-maple-orange" aria-hidden />
            이번 달 목표를 정하면 하루에 얼마씩 벌면 되는지 알려드려요.
          </p>
          <button type="button" className="btn-ghost min-h-10" onClick={() => setDraft('')}>
            목표 정하기
          </button>
        </div>
      );
    }
    const p = goalProgress(earned, goal, now);
    return (
      <div className="grid items-center gap-x-6 gap-y-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div>
          <p className="flex items-center gap-1 text-sm font-semibold text-slate-300">
            {now.getMonth() + 1}월 목표 {formatMesoShort(goal)}
            <button
              type="button"
              className="flex size-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-700/60 hover:text-white"
              aria-label="목표 수정"
              onClick={() => setDraft(formatNumber(goal))}
            >
              <Pencil className="size-4" aria-hidden />
            </button>
          </p>
          <p className="text-2xl font-extrabold text-slate-50">{formatNumber(Math.floor(p.percent))}% 달성</p>
        </div>
        <div>
          <div
            className="h-4.5 overflow-hidden rounded-full border border-slate-700 bg-slate-900"
            role="progressbar"
            aria-label="목표 달성률"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, Math.floor(p.percent))}
          >
            <i className="goal-fill block h-full rounded-full" style={{ width: `${Math.min(100, p.percent)}%` }} />
          </div>
          <p className="mt-2 text-sm break-keep text-slate-300">
            {p.left > 0
              ? `오늘 포함 ${p.daysLeft}일 동안 하루 ${formatMesoShort(p.perDay)}씩 벌면 목표를 채워요.`
              : '이번 달 목표를 달성했어요!'}
            <span className="text-slate-400"> 모든 캐릭터 합계</span>
          </p>
        </div>
      </div>
    );
  };

  return (
    <section className="card p-4 sm:p-5" aria-label="이번 달 목표">
      {content()}
    </section>
  );
}
