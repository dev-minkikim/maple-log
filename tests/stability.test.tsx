// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App';
import { MapleLogProvider, useMapleLog } from '../src/context/MapleLogContext';
import { LocalStorageRepository, localRepository, localPrefs, STORAGE_KEYS } from '../src/services/storage';
import { readScreenSnapshot, type ScreenSnapshot } from '../src/utils/huntScreenOcr';

vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'test' }, configured: true }) }));
vi.mock('../src/services/supabaseClient', () => ({ supabase: null, enabledOAuthProviders: [] }));
vi.mock('../src/components/DashboardStats', () => ({ default: () => null }));
vi.mock('../src/utils/huntScreenOcr', async importOriginal => ({
  ...await importOriginal<typeof import('../src/utils/huntScreenOcr')>(),
  readScreenSnapshot: vi.fn(),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

let root: Root;
let repo: LocalStorageRepository;
let context: ReturnType<typeof useMapleLog>;
function Probe() {
  context = useMapleLog();
  return <App />;
}
function render() {
  return act(async () => { root.render(<MapleLogProvider repo={repo}><Probe /></MapleLogProvider>); });
}
const input = (id: string) => document.querySelector<HTMLInputElement>('#' + id)!;
const button = (text: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === text)!;
const click = (text: string) => act(async () => { button(text).click(); });
const fill = (id: string, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(id), value);
  input(id).dispatchEvent(new Event('input', { bubbles: true }));
});
const upload = (names: string[]) => act(async () => {
  const el = document.querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(el, 'files', { configurable: true, value: names.map(n => new File([''], n, { type: 'image/jpeg' })) });
  el.dispatchEvent(new Event('change', { bubbles: true }));
});
const snap = (meso: number): ScreenSnapshot => ({
  engine: 'local', rawText: '', meso, expPercent: meso ? 56.484 : 56.476,
  capturedAt: new Date(2026, 11, 9, 22, meso ? 33 : 30).getTime(),
});
const pair = ['Maple_261209_223032.jpg', 'image.jpg'];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  localStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
  repo = new LocalStorageRepository();
  vi.mocked(readScreenSnapshot).mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('수정 폼에서 명시적인 0과 미입력 값을 구분해 저장', async () => {
  const record = await repo.createLog({
    character_id: null, hunting_ground: '도원경', duration_minutes: 60, pure_meso: 0,
    sol_erda_fragments: 0, fragment_unit_price: 0, exp_gained_percent: 0, meso_rate: null,
    drop_rate: 0, memo: null, hunted_at: new Date().toISOString(),
  });
  await render();
  await act(async () => context.openLogForm({ editing: record }));
  for (const id of ['lf-meso', 'lf-unit', 'lf-frag', 'lf-exp', 'lf-drop-rate']) {
    expect(input(id).value).toBe('0');
  }
  expect(input('lf-meso-rate').value).toBe('');
  await fill('lf-memo', '메모');
  await click('수정 저장');
  expect((await repo.getLogs())[0]).toMatchObject({ exp_gained_percent: 0, meso_rate: null, drop_rate: 0, memo: '메모' });
});

it('게스트 손상 시 백업과 명시적 확인 후에만 정상 기록을 남기고 다시 로드', async () => {
  repo = localRepository;
  const record = await repo.createLog({
    character_id: null, hunting_ground: '도원경', duration_minutes: 60, pure_meso: 0,
    sol_erda_fragments: 0, fragment_unit_price: 0, exp_gained_percent: 0, meso_rate: null,
    drop_rate: 0, memo: null, hunted_at: new Date().toISOString(),
  });
  const raw = JSON.stringify([record, { ...record, id: 'legacy', duration_minutes: 1441 }]);
  localStorage.setItem(STORAGE_KEYS.logs, raw);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  await render();
  expect(context.loadError).toBeTruthy();
  expect(button('백업 확인 후 복구')).toBeUndefined();
  await click('원본 JSON 백업');
  expect(download).toHaveBeenCalledOnce();
  expect(document.body.textContent).toContain('기록 1건 유지');
  await click('백업 확인 후 복구');
  expect(localStorage.getItem(STORAGE_KEYS.logs)).toBe(raw);
  confirm.mockReturnValue(true);
  await click('백업 확인 후 복구');
  expect(context.loadError).toBeNull();
  expect(context.logs).toEqual([record]);
});

it.each(['닫기', '다시 확인'])('클라우드 모드에서 손상 게스트 배너 %s는 클라우드와 원본을 변경하지 않음', async action => {
  vi.spyOn(repo, 'getLogs').mockResolvedValue([]);
  const cloudWrite = vi.spyOn(repo, 'bulkCreateLogs');
  localStorage.setItem(STORAGE_KEYS.logs, 'broken');
  await render();
  expect(context.storageMode).toBe('cloud');
  expect(context.loadError).toBeNull();
  expect(document.querySelector('[role=alert]')?.classList.contains('card')).toBe(true);
  expect(button('원본 JSON 백업')).toBeTruthy();
  if (action === '다시 확인') {
    await click('다시 확인');
    expect(document.body.textContent).toContain('아직 읽을 수 없어요');
    localStorage.setItem(STORAGE_KEYS.logs, '[]');
  }
  await click(action);
  expect(document.querySelector('[role=alert]')).toBeNull();
  expect(localStorage.getItem(STORAGE_KEYS.logs)).toBe(action === '닫기' ? 'broken' : '[]');
  expect(cloudWrite).not.toHaveBeenCalled();
});

it('이전 결과는 새로 저장된 행과 중복을 구분', async () => {
  await localRepository.bulkCreateLogs(Array.from({ length: 3 }, () => ({
    character_id: null, hunting_ground: '도원경', duration_minutes: 60, pure_meso: 1,
    sol_erda_fragments: 0, fragment_unit_price: 0, exp_gained_percent: null, meso_rate: null,
    drop_rate: null, memo: null, hunted_at: new Date().toISOString(),
  })));
  const original = await localRepository.getLogs();
  vi.spyOn(repo, 'getLogs').mockResolvedValue([]);
  vi.spyOn(repo, 'bulkCreateLogs').mockResolvedValue(original.slice(0, 1));
  await render();
  await click('계정으로 가져오기');
  expect(context.toasts.at(-1)?.message).toContain('새 기록 1건 · 중복 2건 건너뜀');
});

it('설정 로드 중 및 실패 시 설정 열기와 저장 차단', async () => {
  const pending = deferred<never>();
  vi.spyOn(repo, 'getSettings').mockReturnValue(pending.promise);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const update = vi.spyOn(repo, 'updateSettings');
  await render();
  const disabled = () => document.querySelector<HTMLButtonElement>('button[aria-label="설정"]')!.disabled;
  expect(disabled()).toBe(true);
  await act(async () => { pending.reject(new Error('network')); });
  expect(context.loadError).toBe('network');
  expect(disabled()).toBe(true);
  await act(async () => context.setSettingsOpen(true));
  expect(button('저장').disabled).toBe(true);
  await click('저장');
  expect(update).not.toHaveBeenCalled();
});

it('완료 알림은 클릭할 때의 캐릭터와 완료 시점의 120분을 사용하고 새 타이머를 초기화하지 않음', async () => {
  vi.useFakeTimers();
  const ch = await repo.upsertCharacter({ nickname: '테스트', ocid: 'real', world_name: '베라', job_class: '렌', avatar_url: null, combat_power: 1, level: 291 });
  await render();
  await click('시작');
  const first = localPrefs.getTimer()!;
  await act(async () => {
    vi.setSystemTime(Date.now() + 120 * 60_000);
    window.dispatchEvent(new Event('focus'));
  });
  await click('초기화');
  const next = await act(async () => context.saveCharacter({
    nickname: '두번째', ocid: 'second', world_name: '베라', job_class: '렌', avatar_url: null, combat_power: 2, level: 292,
  }));
  expect(next.id).not.toBe(ch.id);
  await click('시작');
  const second = localPrefs.getTimer()!;
  expect(second.sessionId).not.toBe(first.sessionId);
  await click('이 시간으로 기록하기');
  expect(input('lf-duration').value).toBe('120');
  expect(input('lf-character').value).toBe(next.id);
  expect(context.logForm?.prefill?.hunted_at).toBe(new Date(first.sessionStartedAt!).toISOString());
  await fill('lf-ground', '도원경');
  await click('기록 저장');
  expect(context.logs).toHaveLength(1);
  expect(localPrefs.getTimer()).toEqual(second);
});

it('완료 후 삭제된 캐릭터의 ID가 남아 있어도 미지정으로 기록', async () => {
  vi.useFakeTimers();
  const ch = await repo.upsertCharacter({ nickname: '테스트', ocid: 'real', world_name: '베라', job_class: '렌', avatar_url: null, combat_power: 1, level: 291 });
  await render();
  await click('시작');
  await act(async () => {
    vi.setSystemTime(Date.now() + 120 * 60_000);
    window.dispatchEvent(new Event('focus'));
  });
  await act(async () => context.removeCharacter(ch.id));
  await act(async () => context.selectCharacter(ch.id));
  await click('이 시간으로 기록하기');
  expect(context.logForm?.prefill?.character_id).toBeNull();
});

it('중복 열기 요청은 기존 입력과 key를 지키고 안내를 한 번 표시', async () => {
  await render();
  await act(async () => context.openLogForm());
  const key = context.logForm!.key;
  await fill('lf-ground', '작성 중');
  await act(async () => context.openLogForm({ prefill: { hunting_ground: '다른 요청' } }));
  expect(context.logForm?.key).toBe(key);
  expect(input('lf-ground').value).toBe('작성 중');
  expect(context.toasts.filter(t => t.title.includes('이미 기록'))).toHaveLength(1);
});

it('기록 쓰기 실패 시 모달, 입력값, 완료 타이머 유지', async () => {
  await render();
  await click('시작');
  await click('종료');
  const completed = localPrefs.getTimer();
  await click('이 시간으로 재획 기록하기');
  await fill('lf-ground', '도원경');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  await click('기록 저장');
  expect(input('lf-ground').value).toBe('도원경');
  expect(context.logs).toHaveLength(0);
  expect(localStorage.getItem(STORAGE_KEYS.logs)).toBeNull();
  expect(localPrefs.getTimer()).toEqual(completed);
  expect(context.toasts.at(-1)?.title).toBe('저장 실패');
});

it('저장 중 취소, ESC, 배경 클릭 차단과 이전 key 닫기 무시', async () => {
  const pending = deferred<never>();
  vi.spyOn(repo, 'createLog').mockReturnValue(pending.promise);
  await render();
  await act(async () => context.openLogForm({ prefill: { hunting_ground: '도원경', duration_minutes: 60 } }));
  const key = context.logForm!.key;
  await click('기록 저장');
  expect(button('취소').disabled).toBe(true);
  expect(document.querySelector<HTMLButtonElement>('[aria-label="닫기"]')!.disabled).toBe(true);
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    (document.querySelector('[role=dialog]')!.previousElementSibling as HTMLElement).click();
  });
  expect(context.logForm?.key).toBe(key);
  await act(async () => { pending.reject(new Error('network')); });
  await click('취소');
  await act(async () => context.openLogForm());
  await act(async () => context.closeLogForm(key));
  expect(context.logForm).not.toBeNull();
});

it('촬영 시각 없는 두 번째 파일은 순서 유지, 분석 중 수동값 보호, 삭제 시 타이머 값 복원', async () => {
  await render();
  await act(async () => context.openLogForm({ prefill: { duration_minutes: 120 } }));
  const initialDate = input('lf-date').value;
  const done = deferred<ScreenSnapshot>();
  const read = vi.mocked(readScreenSnapshot).mockResolvedValueOnce(snap(0)).mockReturnValueOnce(done.promise);
  await upload(pair);
  expect(read.mock.calls.map(([file]) => (file as File).name)).toEqual(pair);
  expect(button('분석 중').disabled).toBe(true);
  await fill('lf-meso', '12345');
  await act(async () => { done.resolve(snap(900)); });
  expect(input('lf-duration').value).toBe('3');
  expect(input('lf-exp').value).toBe('0.008');
  expect(input('lf-meso').value).toBe('12,345');
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="끝 스샷 지우기"]')!.click());
  expect(input('lf-duration').value).toBe('120');
  expect(input('lf-date').value).toBe(initialDate);
  expect(input('lf-exp').value).toBe('');
  expect(input('lf-meso').value).toBe('12,345');
});

it.each(['저장된 모드', '빈 슬롯 전환'])('%s에서 첫 업로드 전 전송 동의 취소 시 두 장 모두 로컬로 분석', async initial => {
  if (initial === '저장된 모드') localPrefs.setUi({ ocrMode: 'vision' });
  await render();
  await act(async () => context.openLogForm());
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const read = vi.mocked(readScreenSnapshot).mockResolvedValue(snap(0));
  if (initial === '빈 슬롯 전환') await click('AI 정밀');
  expect(confirm).not.toHaveBeenCalled();
  await upload(pair);
  expect(confirm).toHaveBeenCalledOnce();
  expect(confirm.mock.invocationCallOrder[0]).toBeLessThan(read.mock.invocationCallOrder[0]);
  expect(read.mock.calls.map(call => call[1])).toEqual(['local', 'local']);
  expect(localPrefs.getUi().ocrMode).toBe('local');
  expect(button('로컬 무료').getAttribute('aria-checked')).toBe('true');
});

it('AI 동의는 같은 창에서만 유지하고 로컬 전환 또는 모달 닫기 시 만료', async () => {
  localPrefs.setUi({ ocrMode: 'vision' });
  await render();
  await act(async () => context.openLogForm());
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  const read = vi.mocked(readScreenSnapshot).mockResolvedValue(snap(0));
  await upload(pair.slice(0, 1));
  await upload(pair.slice(1));
  await click('다시 분석');
  expect(confirm).toHaveBeenCalledOnce();
  expect(read.mock.calls.map(call => call[1])).toEqual(['vision','vision','vision','vision']);
  await click('로컬 무료');
  await click('AI 정밀');
  expect(confirm).toHaveBeenCalledTimes(2);
  await click('취소');
  await act(async () => context.openLogForm());
  await upload(pair);
  expect(confirm).toHaveBeenCalledTimes(3);
});

it('시간순 정렬, 수동 교환 시 재전송 없음, AI 전환은 동의해야 전송', async () => {
  await render();
  await act(async () => context.openLogForm());
  const read = vi.mocked(readScreenSnapshot).mockResolvedValueOnce(snap(0)).mockResolvedValueOnce(snap(900)).mockResolvedValue(snap(0));
  await upload(['Maple_261209_223358.jpg', pair[0]]);
  expect((read.mock.calls[0][0] as File).name).toBe(pair[0]);
  expect(input('lf-meso').value).toBe('900');
  await click('시작 ↔ 끝 바꾸기');
  expect(input('lf-meso').value).toBe('');
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  await click('AI 정밀');
  expect(confirm).toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(2);
  confirm.mockReturnValue(true);
  await click('AI 정밀');
  expect(read.mock.calls.map(call => call[1])).toEqual(['local','local','vision','vision']);
});

const closers: [string, () => void][] = [
  ['배경 클릭', () => document.querySelector<HTMLElement>('[role=dialog]')!.previousElementSibling!.dispatchEvent(new MouseEvent('click', { bubbles: true }))],
  ['ESC', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
  ['X 버튼', () => document.querySelector<HTMLButtonElement>('[aria-label="닫기"]')!.click()],
];

it.each(closers)('%s: 작성한 내용이 있으면 확인 후에만 닫힘', async (_name, close) => {
  await render();
  await act(async () => context.openLogForm());
  await act(async () => close());
  expect(context.logForm).toBeNull();

  await act(async () => context.openLogForm());
  await fill('lf-memo', '작성 중');
  await act(async () => close());
  expect(context.logForm).not.toBeNull();
  await click('계속 작성');
  expect(input('lf-memo').value).toBe('작성 중');
  await act(async () => close());
  await click('버리고 닫기');
  expect(context.logForm).toBeNull();
});

it('스샷만 올린 상태에서도 닫기 전에 확인', async () => {
  vi.mocked(readScreenSnapshot).mockResolvedValue(snap(0));
  await render();
  await act(async () => context.openLogForm());
  await upload(['image.jpg']);
  await act(async () => closers[0][1]());
  expect(button('버리고 닫기')).toBeTruthy();
  expect(context.logForm).not.toBeNull();
});

it('기록 창을 열면 저장·안내 알림만 정리하고 나머지 알림은 유지', async () => {
  await render();
  await act(async () => {
    for (const kind of ['success', 'info', 'doping', 'complete', 'error'] as const) context.pushToast({ kind, title: kind });
  });
  await act(async () => context.openLogForm());
  expect(context.toasts.map(t => t.kind)).toEqual(['doping', 'complete', 'error']);
});
