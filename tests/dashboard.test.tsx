// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App';
import { MapleLogProvider, useMapleLog } from '../src/context/MapleLogContext';
import { LocalStorageRepository } from '../src/services/storage';
import { periodKey } from '../src/utils/bosses';
import type { BossClearInsert, HuntingLogInsert } from '../src/types/maple';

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
const tab = (name: string) => [...document.querySelectorAll<HTMLElement>('[role=tab]')].find((t) => t.textContent === name)!;
const openHunting = async () => { await render(); await click(tab('사냥')); };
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

const clearBoss = (at: Date, patch: Partial<BossClearInsert> = {}) => repo.createBossClear({
  character_id: null, boss_name: '스우', difficulty: '하드', crystal_price: 100_000_000, party_size: 1,
  cleared_at: at.toISOString(), period_start: periodKey('weekly', at), ...patch,
});
const plan = (characterId: string, ...names: string[]) => repo.updateSettings({
  boss_plans: { [characterId]: names.map((boss_name) => ({ boss_name, difficulty: '하드', party_size: 1 })) },
});
const checkBox = (name: string) => region('보스 체크').querySelector<HTMLElement>(`[role=checkbox][aria-label="${name}"]`)!;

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
  await openHunting();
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
  await openHunting();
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
  await openHunting();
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

it('전체 탭은 사냥과 보스를 더하고 사냥 탭과 보스 탭은 각각만 계산', async () => {
  await add(new Date(2026, 11, 3), { pure_meso: 300_000_000 });
  await clearBoss(new Date(2026, 11, 4), { party_size: 2 });
  await render();
  const total = () => region('총수익').textContent;
  expect(total()).toContain('3.5억');
  expect(region('재획 기록 내역')).toBeNull();
  await click(tab('사냥'));
  expect(total()).toContain('3억');
  expect(total()).not.toContain('보스');
  await click(tab('보스'));
  expect(total()).toContain('5,000만');
  expect(region('보스 기록 내역').textContent).toContain('하드 스우');
});

it('목표는 사냥과 보스 수익을 더해 계산', async () => {
  await add(new Date(2026, 11, 3));
  await clearBoss(new Date(2026, 11, 4));
  await repo.updateSettings({ monthly_meso_goal: 400_000_000 });
  await render();
  expect(region('이번 달 목표').textContent).toContain('50%');
});

it('보스를 체크하면 내 몫이 저장되고 다시 누르면 취소', async () => {
  const a = await character('가가');
  await plan(a.id, '스우', '데미안');
  await render();
  await click(tab('보스'));
  await click(checkBox('하드 스우'));
  const [saved] = await repo.getBossClears();
  expect(saved).toMatchObject({ character_id: a.id, difficulty: '하드', party_size: 1, period_start: '2026-12-24' });
  expect(checkBox('하드 스우').getAttribute('aria-checked')).toBe('true');
  expect(checkBox('하드 데미안').getAttribute('aria-checked')).toBe('false');
  await click(checkBox('하드 스우'));
  expect(await repo.getBossClears()).toEqual([]);
});

it('파티 인원을 바꾸면 잡은 기록에 반영되고 다음에도 기억', async () => {
  const a = await character('가가');
  await plan(a.id, '스우');
  await render();
  await click(tab('보스'));
  await click(checkBox('하드 스우'));
  await click(document.querySelector<HTMLElement>('[aria-label="하드 스우 파티 인원 늘리기"]')!);
  expect((await repo.getBossClears())[0].party_size).toBe(2);
  expect((await repo.getSettings()).boss_plans[a.id][0].party_size).toBe(2);
});

it('잡을 보스를 골라 저장하면 체크 목록에 나타남', async () => {
  const a = await character('가가');
  await render();
  await click(tab('보스'));
  await click(button('보스 고르기', region('보스 체크')));
  const select = document.querySelector<HTMLSelectElement>('[role=dialog] select[aria-label="윌"]')!;
  await act(async () => { select.value = '하드'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  await click(button('저장', document.querySelector('[role=dialog]')!));
  expect((await repo.getSettings()).boss_plans[a.id]).toEqual([{ boss_name: '윌', difficulty: '하드', party_size: 1 }]);
  expect(checkBox('하드 윌')).toBeTruthy();
});

it('설정에서 고친 결정 가격은 새 기록부터 쓰고 지난 기록은 유지', async () => {
  const a = await character('가가');
  await plan(a.id, '스우', '데미안');
  await render();
  await click(tab('보스'));
  await click(checkBox('하드 스우'));
  const before = (await repo.getBossClears())[0].crystal_price;
  await act(async () => context.setSettingsOpen(true));
  for (const name of ['하드 스우', '하드 데미안']) {
    const el = document.querySelector<HTMLInputElement>(`[aria-label="${name} 결정 가격"]`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '1000');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  await click(button('저장', document.querySelector('[role=dialog]')!));
  expect((await repo.getSettings()).boss_prices).toEqual({ '하드 스우': 1000, '하드 데미안': 1000 });
  await click(checkBox('하드 데미안'));
  expect((await repo.getBossClears()).map((c) => c.crystal_price)).toEqual([before, 1000]);
});

it('가격을 고치지 않은 설정 저장에는 보스 가격을 보내지 않음', async () => {
  await render();
  const update = vi.spyOn(repo, 'updateSettings');
  await act(async () => context.setSettingsOpen(true));
  await click(button('저장', document.querySelector('[role=dialog]')!));
  expect(Object.keys(update.mock.calls[0][0])).not.toContain('boss_prices');
});

it('보스 기록을 못 불러와도 사냥 기록은 쓸 수 있고 이유를 표시', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await add(new Date(2026, 11, 3));
  vi.spyOn(repo, 'getBossClears').mockRejectedValue(new Error('SQL 적용 필요'));
  await render();
  expect(context.loadError).toBeNull();
  expect(region('총수익').textContent).toContain('1억');
  expect(document.querySelector('[role=alert]')!.textContent).toContain('SQL 적용 필요');
  await click(tab('보스'));
  expect(region('보스 체크')).toBeNull();
  expect(document.querySelector('[role=alert]')!.textContent).toContain('SQL 적용 필요');
  await click(tab('사냥'));
  expect(document.querySelector('[role=alert]')).toBeNull();
});

it('기록 추가에서 사냥과 보스를 고름', async () => {
  await character('가가');
  await render();
  const add = () => document.querySelector<HTMLElement>('header [aria-label="기록 추가"]')!;
  await click(add());
  await click(button('보스 기록', document.querySelector('header')!));
  expect(tab('보스').getAttribute('aria-selected')).toBe('true');
  await click(add());
  await click(button('사냥 기록', document.querySelector('header')!));
  expect(context.logForm).not.toBeNull();
});

it('캐릭터를 지워도 보스 기록은 미지정으로 남음', async () => {
  const a = await character('가가');
  await plan(a.id, '스우');
  await clearBoss(new Date(2026, 11, 24), { character_id: a.id });
  await render();
  await act(async () => context.removeCharacter(a.id));
  expect(context.bossClears).toHaveLength(1);
  expect(context.bossClears[0].character_id).toBeNull();
  await click(tab('보스'));
  expect(region('보스 기록 내역').textContent).toContain('미지정');
});
