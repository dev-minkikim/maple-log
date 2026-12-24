// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AuthGate from '../src/components/AuthGate';
import { STORAGE_KEYS } from '../src/services/storage';

const auth = vi.hoisted(() => ({
  configured: true, loading: false, user: null as { id: string } | null, authError: null as string | null,
  clearAuthError: vi.fn(), signInWithProvider: vi.fn(), signInWithEmail: vi.fn(), signOut: vi.fn(),
}));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../src/services/supabaseClient', () => ({
  supabase: {}, enabledOAuthProviders: ['google'], OAUTH_PROVIDER_LABEL: { google: 'Google' },
}));

let root: Root;
const render = () => act(async () => { root.render(<AuthGate><p>앱 내용</p></AuthGate>); });
const text = () => document.body.textContent ?? '';

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
  Object.assign(auth, { configured: true, loading: false, user: null, authError: null });
  vi.clearAllMocks();
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it('로그인 전에는 로그인 화면만 보이고 앱을 띄우지 않음', async () => {
  await render();
  expect(text()).toContain('Google로 계속하기');
  expect(text()).not.toContain('앱 내용');
});

it('로그인 확인 중에는 로그인 화면과 앱 모두 보이지 않음', async () => {
  auth.loading = true;
  await render();
  expect(document.querySelector('[aria-label="로그인 상태 확인 중"]')).toBeTruthy();
  expect(text()).not.toContain('Google로 계속하기');
  expect(text()).not.toContain('앱 내용');
});

it('Supabase 설정이 없으면 게스트로 열지 않고 설정 안내', async () => {
  auth.configured = false;
  await render();
  expect(text()).toContain('로그인 설정이 필요해요');
  expect(text()).not.toContain('Google로 계속하기');
  expect(text()).not.toContain('앱 내용');
});

it('로그인하면 앱을 보여주고 로그아웃하면 로그인 화면으로 돌아감, 기기 기록은 유지', async () => {
  localStorage.setItem(STORAGE_KEYS.logs, '[]');
  auth.user = { id: 'user-1' };
  await render();
  expect(text()).toContain('앱 내용');
  auth.user = null;
  await render();
  expect(text()).toContain('Google로 계속하기');
  expect(text()).not.toContain('앱 내용');
  expect(localStorage.getItem(STORAGE_KEYS.logs)).toBe('[]');
});

it('로그인 실패 사유를 로그인 화면에 표시', async () => {
  auth.authError = '링크가 만료되었습니다';
  await render();
  expect(document.querySelector('[role=alert]')?.textContent).toContain('링크가 만료되었습니다');
});
