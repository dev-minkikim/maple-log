/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Supabase 프로젝트 URL (https://<ref>.supabase.co) */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase 공개 키 (Publishable key `sb_publishable_…` 또는 legacy anon key) */
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** 로그인 화면에 표시할 OAuth 제공자 (쉼표 구분, 기본 "google") */
  readonly VITE_AUTH_PROVIDERS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
