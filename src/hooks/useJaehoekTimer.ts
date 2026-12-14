import { useCallback, useEffect, useRef, useState } from 'react';
import type { PersistedTimerState, TimerStatus } from '../types/maple';
import { generateId, localPrefs } from '../services/storage';
import { initAudio, playCompleteAlert, playDopingAlert, unlockAudioOnNextGesture } from '../utils/sound';

const MINUTE = 60_000;
const TICK_MS = 250;

export const TIMER_PRESETS = [
  { key: 'full', label: '1재획', minutes: 120 },
  { key: 'half', label: '반재획', minutes: 60 },
  { key: 'mini', label: '미니', minutes: 30 },
] as const;

function makeIdle(targetMs = 120 * MINUTE): PersistedTimerState {
  return {
    sessionId: null,
    status: 'idle',
    targetMs,
    accumulatedMs: 0,
    startedAt: null,
    sessionStartedAt: null,
    lastAlertStep: 0,
    endedManually: false,
  };
}

const STATUSES: readonly TimerStatus[] = ['idle', 'running', 'paused', 'completed'];

function loadPersisted(): PersistedTimerState {
  const raw = localPrefs.getTimer();
  if (
    !raw ||
    !STATUSES.includes(raw.status) ||
    !Number.isFinite(raw.targetMs) ||
    raw.targetMs <= 0 ||
    !Number.isFinite(raw.accumulatedMs)
  ) {
    return makeIdle();
  }
  // 세션 ID 도입 전 저장된 타이머도 복원한다.
  raw.sessionId = raw.status === 'idle' ? null : raw.sessionId || generateId();
  if (raw.status === 'running' && typeof raw.startedAt !== 'number') {
    // 손상된 상태 → 일시정지로 보정
    return { ...raw, status: 'paused', startedAt: null };
  }
  return { ...makeIdle(), ...raw };
}

/** Date.now() 기준 경과 시간: accumulatedMs + (now - startedAt) */
function computeElapsed(s: PersistedTimerState, now: number): number {
  if (s.status === 'running' && s.startedAt !== null) {
    return s.accumulatedMs + Math.max(0, now - s.startedAt);
  }
  return s.accumulatedMs;
}

export interface TimerCompleteInfo {
  sessionId: string;
  elapsedMs: number;
  sessionStartedAt: number | null;
}

export interface UseJaehoekTimerOptions {
  dopingIntervalMin: number;
  soundEnabled: boolean;
  /** 도핑 알림 발동 (step = 몇 번째 주기인지) */
  onDopingAlert?: (step: number) => void;
  /** 목표 시간 도달로 완료됨 (수동 종료 시에는 호출되지 않음) */
  onComplete?: (info: TimerCompleteInfo) => void;
}

export function useJaehoekTimer({ dopingIntervalMin, soundEnabled, onDopingAlert, onComplete }: UseJaehoekTimerOptions) {
  const [state, setState] = useState<PersistedTimerState>(loadPersisted);
  const stateRef = useRef(state);
  const [now, setNow] = useState(() => Date.now());

  // 최신 옵션을 ref로 보관 (interval 콜백의 stale closure 방지)
  const optsRef = useRef({ dopingIntervalMin, soundEnabled, onDopingAlert, onComplete });
  optsRef.current = { dopingIntervalMin, soundEnabled, onDopingAlert, onComplete };

  const intervalMs = Math.max(1, Math.floor(dopingIntervalMin)) * MINUTE;

  /** 상태 변경의 단일 진입점: ref · React state · localStorage 동기화 */
  const commit = useCallback((next: PersistedTimerState) => {
    stateRef.current = next;
    setState(next);
    localPrefs.setTimer(next);
  }, []);

  /**
   * 경과 시간 검사 → 완료/도핑 알림 판정.
   * 부수효과(소리·콜백)를 setState 업데이터 밖에서 실행해 StrictMode 이중 호출에도 1회만 발동한다.
   */
  const check = useCallback(() => {
    const s = stateRef.current;
    if (s.status !== 'running') return;
    const t = Date.now();
    setNow(t);
    const elapsed = computeElapsed(s, t);
    const { dopingIntervalMin: intervalMin, soundEnabled: sound, onDopingAlert: onAlert, onComplete: onDone } =
      optsRef.current;
    const stepMs = Math.max(1, Math.floor(intervalMin)) * MINUTE;

    // 1) 목표 도달 → 종료 알림만 (같은 시점의 도핑 알림은 생략)
    if (elapsed >= s.targetMs) {
      commit({
        ...s,
        status: 'completed',
        accumulatedMs: s.targetMs,
        startedAt: null,
        lastAlertStep: Math.max(s.lastAlertStep, Math.floor(s.targetMs / stepMs)),
        endedManually: false,
      });
      if (sound) playCompleteAlert();
      onDone?.({ sessionId: s.sessionId!, elapsedMs: s.targetMs, sessionStartedAt: s.sessionStartedAt });
      return;
    }

    // 2) 도핑 주기 경과 → 밀린 회차가 여러 개여도 최신 1회만 발동
    const step = Math.floor(elapsed / stepMs);
    if (step > s.lastAlertStep) {
      commit({ ...s, lastAlertStep: step });
      if (sound) playDopingAlert();
      onAlert?.(step);
    }
  }, [commit]);

  /* running 중 주기 검사 + 탭 복귀 시 즉시 검사 */
  useEffect(() => {
    if (state.status !== 'running') return;
    check();
    const id = window.setInterval(check, TICK_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
    };
  }, [state.status, check]);

  /* 새로고침으로 running/paused 복원 시 다음 사용자 입력에서 오디오 잠금 해제 */
  useEffect(() => {
    if (stateRef.current.status === 'running' || stateRef.current.status === 'paused') {
      unlockAudioOnNextGesture();
    }
  }, []);

  /* 진행 중 도핑 주기가 바뀌면 현재 회차를 기준점으로 재설정 (설정 직후 알림 폭주 방지) */
  const prevIntervalRef = useRef(intervalMs);
  useEffect(() => {
    if (prevIntervalRef.current === intervalMs) return;
    prevIntervalRef.current = intervalMs;
    const s = stateRef.current;
    if (s.status === 'running' || s.status === 'paused') {
      commit({ ...s, lastAlertStep: Math.floor(computeElapsed(s, Date.now()) / intervalMs) });
    }
  }, [intervalMs, commit]);

  /* ---- 액션 (모두 사용자 제스처 핸들러에서 호출) ---- */

  const setTargetMinutes = useCallback(
    (minutes: number) => {
      const s = stateRef.current;
      if (s.status !== 'idle' || !Number.isFinite(minutes) || minutes <= 0) return;
      commit({ ...s, targetMs: Math.round(minutes * MINUTE) });
    },
    [commit],
  );

  const start = useCallback(
    (minutes?: number) => {
      initAudio(); // 자동재생 정책: 클릭 제스처 안에서 AudioContext 생성/resume
      const s = stateRef.current;
      if (s.status === 'running') return;
      const targetMs = minutes && minutes > 0 ? Math.round(minutes * MINUTE) : s.targetMs;
      const t = Date.now();
      setNow(t);
      commit({
        sessionId: generateId(),
        status: 'running',
        targetMs,
        accumulatedMs: 0,
        startedAt: t,
        sessionStartedAt: t,
        lastAlertStep: 0,
        endedManually: false,
      });
    },
    [commit],
  );

  const pause = useCallback(() => {
    check(); // 일시정지 직전까지의 알림/완료 판정
    const s = stateRef.current;
    if (s.status !== 'running') return;
    const t = Date.now();
    setNow(t);
    commit({ ...s, status: 'paused', accumulatedMs: computeElapsed(s, t), startedAt: null });
  }, [check, commit]);

  const resume = useCallback(() => {
    initAudio();
    const s = stateRef.current;
    if (s.status !== 'paused') return;
    const t = Date.now();
    setNow(t);
    commit({ ...s, status: 'running', startedAt: t });
  }, [commit]);

  /** 수동 종료 → completed (경과 시간 보존) */
  const stop = useCallback(() => {
    check();
    const s = stateRef.current;
    if (s.status !== 'running' && s.status !== 'paused') return;
    const t = Date.now();
    setNow(t);
    commit({
      ...s,
      status: 'completed',
      accumulatedMs: Math.min(computeElapsed(s, t), s.targetMs),
      startedAt: null,
      endedManually: true,
    });
  }, [check, commit]);

  const reset = useCallback(() => {
    commit(makeIdle(stateRef.current.targetMs));
  }, [commit]);

  const resetCompleted = useCallback((sessionId: string) => {
    const current = stateRef.current;
    if (current.status === 'completed' && current.sessionId === sessionId) reset();
  }, [reset]);

  const elapsedMs = Math.min(computeElapsed(state, now), state.targetMs);
  const remainingMs = Math.max(0, state.targetMs - elapsedMs);
  const progress = state.targetMs > 0 ? elapsedMs / state.targetMs : 0;
  const msToNextAlert = intervalMs - (elapsedMs % intervalMs);
  const nextAlertInMs =
    (state.status === 'running' || state.status === 'paused') && msToNextAlert < remainingMs ? msToNextAlert : null;

  return {
    sessionId: state.sessionId,
    resetCompleted,
    status: state.status,
    targetMs: state.targetMs,
    elapsedMs,
    remainingMs,
    progress,
    nextAlertInMs,
    sessionStartedAt: state.sessionStartedAt,
    endedManually: state.endedManually,
    lastAlertStep: state.lastAlertStep,
    /** 기록 폼에 넣을 소요 시간(분, 최소 1) */
    durationMinutes: Math.max(1, Math.round(elapsedMs / MINUTE)),
    setTargetMinutes,
    start,
    pause,
    resume,
    stop,
    reset,
  };
}

export type JaehoekTimer = ReturnType<typeof useJaehoekTimer>;
