import { Bell, BellOff, FlaskConical, NotebookPen, Pause, Play, RotateCcw, Square, Timer } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapleLog } from '../context/MapleLogContext';
import { TIMER_PRESETS, useJaehoekTimer, type TimerCompleteInfo } from '../hooks/useJaehoekTimer';
import type { TimerStatus } from '../types/maple';
import { formatClock, formatDuration } from '../utils/format';

const STATUS_LABEL: Record<TimerStatus, { text: string; cls: string }> = {
  idle: { text: '대기', cls: 'bg-slate-700/60 text-slate-300' },
  running: { text: '사냥 중', cls: 'bg-emerald-500/15 text-emerald-300' },
  paused: { text: '일시정지', cls: 'bg-amber-500/15 text-amber-300' },
  completed: { text: '종료', cls: 'bg-maple-orange/15 text-orange-300' },
};

const RING_R = 88;
const RING_C = 2 * Math.PI * RING_R;
const DEFAULT_TITLE = 'MapleLog · 재획 기록';

export default function TimerPanel() {
  const { ready, loadError, settings, pushToast, openLogForm, selectedCharacter, setSettingsOpen } = useMapleLog();

  // selectedCharacter는 현재 캐릭터 목록에서 선택 ID를 찾은 결과다.
  const currentCharacterId = useRef<string | null>(null);
  currentCharacterId.current = selectedCharacter?.id ?? null;
  const resetCompletedRef = useRef<(id: string) => void>(() => undefined);

  const onDopingAlert = useCallback(
    (step: number) => {
      pushToast({
        kind: 'doping',
        title: `도핑 확인 · ${step}회차 (${formatDuration(step * settings.doping_alert_interval_min)} 경과)`,
        message: '경쿠·익골·MVP 기상 확인',
        durationMs: 12_000,
      });
    },
    [pushToast, settings.doping_alert_interval_min],
  );

  const recordAction = ({ sessionId, elapsedMs, sessionStartedAt }: TimerCompleteInfo) => {
    const prefill = {
      duration_minutes: Math.max(1, Math.round(elapsedMs / 60_000)),
      hunted_at: new Date(sessionStartedAt ?? Date.now()).toISOString(),
    };
    return () => openLogForm({
      prefill: { ...prefill, character_id: currentCharacterId.current },
      onSaved: () => resetCompletedRef.current(sessionId),
    });
  };

  const onComplete = (info: TimerCompleteInfo) => {
    pushToast({
      kind: 'complete',
      title: '재획 완료!',
      message: '수고하셨어요. 이번 사냥 결과를 기록해보세요.',
      durationMs: 20_000,
      action: { label: '이 시간으로 기록하기', onClick: recordAction(info) },
    });
  };

  const timer = useJaehoekTimer({
    dopingIntervalMin: settings.doping_alert_interval_min,
    soundEnabled: settings.sound_enabled,
    onDopingAlert,
    onComplete,
  });

  resetCompletedRef.current = timer.resetCompleted;
  const openRecord = () => {
    if (timer.sessionId) recordAction({
      sessionId: timer.sessionId,
      elapsedMs: timer.elapsedMs,
      sessionStartedAt: timer.sessionStartedAt,
    })();
  };

  /* 커스텀 프리셋 */
  const targetMinutes = Math.round(timer.targetMs / 60_000);
  const isPreset = TIMER_PRESETS.some((p) => p.minutes === targetMinutes);
  const [customMode, setCustomMode] = useState(!isPreset);
  const [customInput, setCustomInput] = useState(String(isPreset ? 90 : targetMinutes));

  const applyCustom = (raw: string) => {
    setCustomInput(raw);
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= 1440) timer.setTargetMinutes(n);
  };
  const customValid = (() => {
    const n = Number(customInput);
    return Number.isInteger(n) && n >= 1 && n <= 1440;
  })();

  /* 탭 제목에 남은 시간 표시 */
  useEffect(() => {
    if (timer.status === 'running') document.title = `⏱ ${formatClock(timer.remainingMs, 'ceil')} · MapleLog`;
    else if (timer.status === 'paused') document.title = `⏸ ${formatClock(timer.remainingMs, 'ceil')} · MapleLog`;
    else if (timer.status === 'completed') document.title = `✅ 재획 종료 · MapleLog`;
    else document.title = DEFAULT_TITLE;
  }, [timer.status, timer.remainingMs]);
  useEffect(() => () => void (document.title = DEFAULT_TITLE), []);

  const status = STATUS_LABEL[timer.status];
  const editable = timer.status === 'idle';
  const dashOffset = RING_C * (1 - Math.min(1, timer.progress));

  return (
    <section className="card p-4 sm:p-5" aria-label="재획 타이머">
      <header className="mb-4 flex items-center gap-2">
        <Timer className="size-5 text-maple-orange" aria-hidden />
        <h2 className="flex-1 text-base font-bold text-slate-50">재획 타이머</h2>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${status.cls}`}>{status.text}</span>
      </header>

      {/* 프리셋 */}
      <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="목표 시간">
        {TIMER_PRESETS.map((p) => {
          const active = !customMode && targetMinutes === p.minutes;
          return (
            <button
              key={p.key}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={!editable}
              onClick={() => {
                setCustomMode(false);
                timer.setTargetMinutes(p.minutes);
              }}
              className={`rounded-lg border px-1 py-2 text-center transition disabled:cursor-not-allowed ${
                active
                  ? 'border-maple-orange bg-maple-orange/15 text-orange-200'
                  : 'border-slate-600/60 bg-slate-800/50 text-slate-300 hover:border-slate-500 disabled:opacity-40'
              }`}
            >
              <span className="block text-sm font-bold">{p.label}</span>
              <span className="block text-[11px] text-slate-400">{p.minutes}분</span>
            </button>
          );
        })}
        <button
          type="button"
          role="radio"
          aria-checked={customMode}
          disabled={!editable}
          onClick={() => {
            setCustomMode(true);
            applyCustom(customInput);
          }}
          className={`rounded-lg border px-1 py-2 text-center transition disabled:cursor-not-allowed ${
            customMode
              ? 'border-maple-orange bg-maple-orange/15 text-orange-200'
              : 'border-slate-600/60 bg-slate-800/50 text-slate-300 hover:border-slate-500 disabled:opacity-40'
          }`}
        >
          <span className="block text-sm font-bold">커스텀</span>
          <span className="block text-[11px] text-slate-400">직접 입력</span>
        </button>
      </div>
      {customMode && editable && (
        <div className="mt-2 flex items-center gap-2">
          <label htmlFor="custom-minutes" className="text-xs text-slate-400">
            목표 시간
          </label>
          <input
            id="custom-minutes"
            type="number"
            inputMode="numeric"
            min={1}
            max={1440}
            className={`input w-24 text-right ${customValid ? '' : 'border-rose-500!'}`}
            value={customInput}
            onChange={(e) => applyCustom(e.target.value)}
          />
          <span className="text-xs text-slate-400">분</span>
        </div>
      )}

      {/* 링 시계 */}
      <div className="relative mx-auto my-5 aspect-square w-full max-w-[240px]">
        <svg viewBox="0 0 200 200" className="size-full -rotate-90" aria-hidden>
          <circle cx="100" cy="100" r={RING_R} fill="none" stroke="rgb(51 65 85 / 0.6)" strokeWidth="10" />
          <circle
            cx="100"
            cy="100"
            r={RING_R}
            fill="none"
            stroke={timer.status === 'completed' ? '#A855F7' : '#F97316'}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={RING_C}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 250ms linear' }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[11px] font-medium tracking-wider text-slate-400">
            {timer.status === 'completed' ? '총 사냥 시간' : '남은 시간'}
          </span>
          <span
            className="font-mono text-4xl font-bold tabular-nums text-slate-50 sm:text-[2.6rem]"
            aria-live="off"
            data-testid="timer-clock"
          >
            {timer.status === 'completed' ? formatClock(timer.elapsedMs) : formatClock(timer.remainingMs, 'ceil')}
          </span>
          <span className="mt-1 text-xs text-slate-400">
            경과 {formatClock(timer.elapsedMs)} / {formatDuration(targetMinutes)}
          </span>
        </div>
      </div>

      {/* 도핑 정보 */}
      <div className="mb-4 flex items-center justify-between gap-2 rounded-xl bg-slate-900/50 px-3 py-2 text-xs">
        <span className="inline-flex items-center gap-1.5 text-purple-200">
          <FlaskConical className="size-4 text-maple-erda" aria-hidden />
          {timer.nextAlertInMs !== null ? (
            <>
              다음 도핑 <b className="font-mono tabular-nums">{formatClock(timer.nextAlertInMs, 'ceil')}</b>
            </>
          ) : (
            <>도핑 주기 {settings.doping_alert_interval_min}분</>
          )}
        </span>
        <button
          type="button"
          disabled={!ready || Boolean(loadError)}
          onClick={() => setSettingsOpen(true)}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-slate-400 hover:bg-slate-700/60 hover:text-slate-200"
          title="알림 설정"
        >
          {settings.sound_enabled ? <Bell className="size-3.5" aria-hidden /> : <BellOff className="size-3.5" aria-hidden />}
          알림음 {settings.sound_enabled ? 'On' : 'Off'}
        </button>
      </div>

      {/* 컨트롤 */}
      <div className="grid grid-cols-2 gap-2">
        {timer.status === 'idle' && (
          <button
            type="button"
            className="btn-primary col-span-2 py-3 text-base"
            onClick={() => timer.start(targetMinutes)}
            disabled={customMode && !customValid}
          >
            <Play className="size-5" aria-hidden /> 시작
          </button>
        )}
        {timer.status === 'running' && (
          <>
            <button type="button" className="btn-ghost py-3" onClick={timer.pause}>
              <Pause className="size-5" aria-hidden /> 일시정지
            </button>
            <button type="button" className="btn-danger py-3" onClick={timer.stop}>
              <Square className="size-4" aria-hidden /> 종료
            </button>
          </>
        )}
        {timer.status === 'paused' && (
          <>
            <button type="button" className="btn-primary py-3" onClick={timer.resume}>
              <Play className="size-5" aria-hidden /> 재개
            </button>
            <button type="button" className="btn-danger py-3" onClick={timer.stop}>
              <Square className="size-4" aria-hidden /> 종료
            </button>
          </>
        )}
        {timer.status === 'completed' && (
          <>
            <button type="button" className="btn-erda col-span-2 py-3 text-base" onClick={openRecord}>
              <NotebookPen className="size-5" aria-hidden /> 이 시간으로 재획 기록하기
            </button>
            <p className="col-span-2 -mt-0.5 text-center text-xs text-slate-400">
              {timer.endedManually ? '수동 종료' : '목표 달성'} · 소요 시간 {formatDuration(timer.durationMinutes)}이 자동 입력됩니다
            </p>
            <button type="button" className="btn-ghost col-span-2" onClick={timer.reset}>
              <RotateCcw className="size-4" aria-hidden /> 초기화
            </button>
          </>
        )}
      </div>
    </section>
  );
}
