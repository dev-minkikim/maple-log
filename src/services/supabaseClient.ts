import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

/** 환경변수가 없으면 null → 로그인할 수 없으므로 앱 대신 설정 안내 화면을 보여준다 */
export const supabase: SupabaseClient | null =
  url && key
    ? createClient(url, key, {
        auth: {
          flowType: 'pkce',
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null;

export const isSupabaseConfigured = supabase !== null;

export type OAuthProviderId = 'google' | 'kakao' | 'discord' | 'github' | 'apple' | 'twitch';

export const OAUTH_PROVIDER_LABEL: Record<OAuthProviderId, string> = {
  google: 'Google',
  kakao: '카카오',
  discord: 'Discord',
  github: 'GitHub',
  apple: 'Apple',
  twitch: 'Twitch',
};

/** VITE_AUTH_PROVIDERS="google,kakao" → 알려진 제공자만 필터링 */
export const enabledOAuthProviders: OAuthProviderId[] = (import.meta.env.VITE_AUTH_PROVIDERS ?? 'google')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter((s): s is OAuthProviderId => s in OAUTH_PROVIDER_LABEL);
