// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BossIcon, ItemIcon } from '../src/components/GameIcon';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { GameIconsProvider } from '../src/context/GameIconsContext';
import { loadGameIcons, NO_ICONS, parseGameIcons } from '../src/services/gameIcons';

const PNG = 'data:image/png;base64,AAAA';
const mock = vi.hoisted(() => ({ download: vi.fn(), from: vi.fn(), signInWithOtp: vi.fn() }));
vi.mock('../src/services/supabaseClient', () => ({
  isSupabaseConfigured: true,
  supabase: {
    storage: { from: mock.from },
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signInWithOtp: mock.signInWithOtp,
    },
  },
}));
const client = { storage: { from: mock.from } } as unknown as Parameters<typeof loadGameIcons>[0];
const file = (body: string) => ({ data: { text: async () => body }, error: null });

let root: Root;
const render = (node: ReactNode) => act(async () => { root.render(node); });

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  mock.from.mockReturnValue({ download: mock.download });
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
});
afterEach(async () => {
  await act(async () => root.unmount());
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('PNG 이미지와 아는 항목만 남김', () => {
  expect(parseGameIcons({ bosses: { 스우: PNG, 윌: 'https://example.com/a.png', 루시드: 1 }, items: { meso: PNG, other: PNG } }))
    .toEqual({ bosses: { 스우: PNG }, items: { meso: PNG } });
  for (const raw of [null, 'x', {}, { bosses: null, items: 3 }]) expect(parseGameIcons(raw)).toEqual(NO_ICONS);
});

it('파일이 없거나 깨져도 오류 없이 빈 모음', async () => {
  mock.download.mockResolvedValueOnce({ data: null, error: new Error('Object not found') });
  expect(await loadGameIcons(client)).toEqual(NO_ICONS);
  mock.download.mockResolvedValueOnce(file('{'));
  expect(await loadGameIcons(client)).toEqual(NO_ICONS);
});

it('불러온 보스는 이미지로, 없는 보스는 첫 글자로 보여줌', async () => {
  mock.download.mockResolvedValue(file(JSON.stringify({ bosses: { 스우: PNG }, items: { meso: PNG } })));
  await render(
    <GameIconsProvider>
      <BossIcon name="스우" />
      <BossIcon name="하보크" />
      <ItemIcon name="meso" />
      <ItemIcon name="exp" fallback={<i>대체</i>} />
    </GameIconsProvider>,
  );
  expect(document.querySelectorAll(`img[src="${PNG}"]`)).toHaveLength(2);
  expect(document.body.textContent).toBe('하대체');
});

let auth: ReturnType<typeof useAuth>;
function Probe() {
  auth = useAuth();
  return <p>{auth.authError}</p>;
}

it('등록되지 않은 이메일은 새로 가입시키지 않고 안내', async () => {
  mock.signInWithOtp.mockResolvedValue({ error: { code: 'otp_disabled', status: 422, message: 'Signups not allowed for otp' } });
  await render(<AuthProvider><Probe /></AuthProvider>);
  await expect(auth.signInWithEmail('a@example.com')).rejects.toThrow('가입할 수 없는 앱이에요');
  expect(mock.signInWithOtp.mock.calls[0][0].options.shouldCreateUser).toBe(false);
});

it('가입이 막힌 채 돌아온 로그인 오류를 안내로 바꿈', async () => {
  window.history.replaceState(null, '', '/?error_code=signup_disabled&error_description=Signups+not+allowed');
  await render(<AuthProvider><Probe /></AuthProvider>);
  expect(document.body.textContent).toContain('가입할 수 없는 앱이에요');
});
