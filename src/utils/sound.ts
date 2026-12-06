/**
 * Web Audio API 합성 알림음.
 *
 * 브라우저 자동재생 정책상 AudioContext는 사용자 제스처(클릭) 안에서 생성/resume 되어야 한다.
 * - 타이머 시작/재개 클릭 시 `initAudio()` 호출
 * - 새로고침으로 running 상태가 복원된 경우엔 `unlockAudioOnNextGesture()`로 다음 클릭/터치 때 잠금 해제
 */

type AudioContextCtor = typeof AudioContext;

let ctx: AudioContext | null = null;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  if (typeof AudioContext !== 'undefined') return AudioContext;
  const w = window as Window & { webkitAudioContext?: AudioContextCtor };
  return w.webkitAudioContext ?? null;
}

/** 사용자 제스처 핸들러 안에서 호출할 것 */
export function initAudio(): void {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return;
  try {
    if (!ctx) ctx = new Ctor();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  } catch {
    ctx = null;
  }
}

export function isAudioReady(): boolean {
  return ctx?.state === 'running';
}

let unlockListenerAttached = false;

/** 다음 사용자 입력 1회에 AudioContext 잠금 해제 */
export function unlockAudioOnNextGesture(): void {
  if (unlockListenerAttached || typeof window === 'undefined' || isAudioReady()) return;
  unlockListenerAttached = true;
  const handler = () => {
    initAudio();
    unlockListenerAttached = false;
    window.removeEventListener('pointerdown', handler);
    window.removeEventListener('keydown', handler);
  };
  window.addEventListener('pointerdown', handler, { once: true });
  window.addEventListener('keydown', handler, { once: true });
}

interface Tone {
  freq: number;
  /** 시작 오프셋 (초) */
  at: number;
  /** 길이 (초) */
  dur: number;
  type?: OscillatorType;
  gain?: number;
}

function playTones(tones: Tone[]): void {
  const audio = ctx;
  if (!audio || audio.state === 'closed') return;
  // suspended 상태에서 바로 스케줄링하면 currentTime이 멈춰 있다가 재개되면서 앞부분이 잘린다
  // → resume 완료 후 그 시점의 currentTime 기준으로 스케줄링
  if (audio.state === 'suspended') {
    audio
      .resume()
      .then(() => scheduleTones(audio, tones))
      .catch(() => undefined);
    return;
  }
  scheduleTones(audio, tones);
}

function scheduleTones(ctx: AudioContext, tones: Tone[]): void {
  if (ctx.state !== 'running') return;
  const now = ctx.currentTime + 0.02;
  for (const t of tones) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = t.type ?? 'sine';
    osc.frequency.setValueAtTime(t.freq, now + t.at);
    const peak = t.gain ?? 0.25;
    // 클릭 노이즈 방지용 짧은 attack/release 엔벨로프
    amp.gain.setValueAtTime(0.0001, now + t.at);
    amp.gain.exponentialRampToValueAtTime(peak, now + t.at + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + t.at + t.dur);
    osc.connect(amp).connect(ctx.destination);
    osc.start(now + t.at);
    osc.stop(now + t.at + t.dur + 0.02);
  }
}

/** 도핑 알림: 삐-삐-삐 3회 */
export function playDopingAlert(): void {
  playTones([
    { freq: 880, at: 0, dur: 0.14, type: 'square', gain: 0.12 },
    { freq: 880, at: 0.22, dur: 0.14, type: 'square', gain: 0.12 },
    { freq: 1175, at: 0.44, dur: 0.22, type: 'square', gain: 0.12 },
  ]);
}

/** 재획 완료 알림: 상승 아르페지오 */
export function playCompleteAlert(): void {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  playTones([
    ...notes.map((freq, i) => ({ freq, at: i * 0.16, dur: 0.3, type: 'triangle' as const, gain: 0.3 })),
    { freq: 1046.5, at: 0.8, dur: 0.6, type: 'triangle', gain: 0.3 },
  ]);
}
