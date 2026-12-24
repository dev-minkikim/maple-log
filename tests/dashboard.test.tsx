// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App';
import { MapleLogProvider, useMapleLog } from '../src/context/MapleLogContext';
import { LocalStorageRepository } from '../src/services/storage';
import type { HuntingLogInsert } from '../src/types/maple';

vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'test' }, configured: true }) }));
vi.mock('../src/services/supabaseClient', () => ({ supabase: null, enabledOAuthProviders: [] }));

let root: Root;
let repo: LocalStorageRepository;
let context: ReturnType<typeof useMapleLog>;
function Probe() {
  context = useMapleLog();
  return <App />;
}
const render = () => act(async () => { root.render(<MapleLogProvider repo={repo}><Probe /></MapleLogProvider>); });
const region = (name: string) => document.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;
const button = (text: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
const click = (el: HTMLElement) => act(async () => { el.click(); });
const fill = (id: string, value: string) => act(async () => {
  const el = document.querySelector<HTMLInputElement>('#' + id)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const add = (at: Date, patch: Partial<HuntingLogInsert> = {}) => repo.createLog({
  character_id: null, hunting_ground: '사냥터 A', duration_minutes: 60, pure_meso: 100_000_000, sol_erda_fragments: 0,
  fragment_unit_price: 0, exp_gained_percent: null, meso_rate: null, drop_rate: null, memo: null,
  hunted_at: at.toISOString(), ...patch,
});
const character = (nickname: string) => repo.upsertCharacter({
  nickname, ocid: nickname, world_name: '베라', job_class: '렌', avatar_url: null, combat_power: 1, level: 280,
});

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 12) });
  localStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
  repo = new LocalStorageRepository();
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('타이머 화면과 도핑 알림 설정이 없음', async () => {
  await render();
  expect(region('재획 타이머')).toBeNull();
  await act(async () => context.setSettingsOpen(true));
  expect(document.body.textContent).not.toMatch(/타이머|도핑|알림음/);
});

it('기간과 캐릭터를 바꾸면 총수익이 바뀌고 캐릭터 카드는 선택 캐릭터도 바꿈', async () => {
  const a = await character('가가');
  const b = await character('나나');
  await add(new Date(2026, 11, 3), { character_id: a.id });
  await add(new Date(2026, 11, 4), { character_id: b.id, pure_meso: 200_000_000 });
  await add(new Date(2026, 10, 5), { pure_meso: 600_000_000 });
  await render();
  const total = () => region('총수익').textContent;
  expect(total()).toContain('3억');
  expect(total()).toContain('50%');
  await click(button('가가', region('캐릭터 필터')));
  expect(total()).toContain('1억');
  expect(context.selectedCharacterId).toBe(a.id);
  await click(button('전체 캐릭터', region('캐릭터 필터')));
  await click(button('지난달', region('기간')));
  expect(total()).toContain('6억');
  await click(button('전체', region('기간')));
  expect(total()).toContain('9억');
});

it('사냥터 순위 기준을 바꾸면 순서가 바뀜', async () => {
  await add(new Date(2026, 11, 3));
  await add(new Date(2026, 11, 4), { hunting_ground: '사냥터 B', pure_meso: 1, sol_erda_fragments: 5 });
  await render();
  const order = () => [...region('사냥터 순위').querySelectorAll('li')].map((li) => li.textContent!.match(/사냥터 [AB]/)![0]);
  expect(order()).toEqual(['사냥터 A', '사냥터 B']);
  await click(button('조각', region('사냥터 순위')));
  expect(order()).toEqual(['사냥터 B', '사냥터 A']);
});

it('목표를 정하면 저장되고 캐릭터 필터와 상관없이 이번 달 전체로 계산', async () => {
  const a = await character('가가');
  await add(new Date(2026, 11, 3), { character_id: a.id });
  await add(new Date(2026, 11, 4), { pure_meso: 200_000_000 });
  await render();
  await click(button('목표 정하기'));
  await fill('goal-input', '6억');
  await click(button('저장', region('이번 달 목표')));
  expect((await repo.getSettings()).monthly_meso_goal).toBe(600_000_000);
  await click(button('가가', region('캐릭터 필터')));
  expect(region('이번 달 목표').textContent).toContain('50%');
});

it('목표 저장에 실패하면 입력을 유지하고 이유를 표시', async () => {
  await add(new Date(2026, 11, 3));
  vi.spyOn(repo, 'updateSettings').mockRejectedValue(new Error('SQL 적용 필요'));
  await render();
  await click(button('목표 정하기'));
  await fill('goal-input', '6억');
  await click(button('저장', region('이번 달 목표')));
  expect(document.querySelector<HTMLInputElement>('#goal-input')!.value).toBe('6억');
  expect(region('이번 달 목표').textContent).toContain('SQL 적용 필요');
});

it('최고 기록을 넘긴 새 기록만 신기록으로 알리고 목록에 표시', async () => {
  await add(new Date(2026, 11, 3));
  await render();
  const save = async (meso: string) => {
    await act(async () => context.openLogForm({ prefill: { hunting_ground: '사냥터 A', duration_minutes: 60 } }));
    await fill('lf-meso', meso);
    await click(button('기록 저장'));
    return context.toasts.at(-1)!.title;
  };
  expect(await save('300000000')).toContain('신기록');
  expect(await save('100')).not.toContain('신기록');
  expect(region('재획 기록 내역').querySelectorAll('tbody tr [data-record]')).toHaveLength(1);
});

it('기록이 하나도 없으면 빈 차트 대신 첫 기록 안내만 표시', async () => {
  await render();
  expect(region('총수익')).toBeNull();
  expect(button('첫 기록 추가')).toBeTruthy();
});
