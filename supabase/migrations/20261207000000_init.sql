-- =====================================================================
-- MapleLog Phase 2 — 초기 스키마 (spec.md 4장과 동일) + RLS
--
-- 적용 방법 (둘 중 하나)
--   1) Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여넣고 Run
--   2) Supabase CLI: `supabase link --project-ref <ref>` 후 `supabase db push`
-- =====================================================================

-- 1. 등록 캐릭터 -------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.characters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  ocid TEXT NOT NULL,
  nickname TEXT NOT NULL,
  world_name TEXT NOT NULL,
  job_class TEXT NOT NULL,
  level INT NOT NULL,
  avatar_url TEXT,
  combat_power BIGINT DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (user_id, ocid)
);

-- 2. 재획 기록 로그 ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hunting_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  character_id UUID REFERENCES public.characters(id) ON DELETE SET NULL,
  hunting_ground TEXT NOT NULL,
  duration_minutes INT NOT NULL CHECK (duration_minutes > 0),
  pure_meso BIGINT NOT NULL DEFAULT 0,
  sol_erda_fragments INT NOT NULL DEFAULT 0,
  fragment_unit_price BIGINT NOT NULL DEFAULT 0,
  exp_gained_percent NUMERIC(6, 2) DEFAULT 0,
  meso_rate INT DEFAULT 0,
  drop_rate INT DEFAULT 0,
  memo TEXT,
  hunted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 3. 유저 기본 설정 ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  default_fragment_price BIGINT NOT NULL DEFAULT 10000000,
  world_fragment_prices JSONB NOT NULL DEFAULT '{}'::jsonb,
  favorite_grounds TEXT[] DEFAULT ARRAY['아르테리아', '카르시온', '오디움', '도원경'],
  doping_alert_interval_min INT NOT NULL DEFAULT 30,
  sound_enabled BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX IF NOT EXISTS idx_hunting_logs_user_date ON public.hunting_logs (user_id, hunted_at DESC);
-- ON DELETE SET NULL 처리 및 캐릭터별 필터용
CREATE INDEX IF NOT EXISTS idx_hunting_logs_character ON public.hunting_logs (character_id);

-- =====================================================================
-- Row Level Security: auth.uid() = user_id 인 행만 조회·수정·삭제
-- (select auth.uid()) 형태는 행마다 함수를 재평가하지 않도록 하는 Supabase 권장 패턴
-- =====================================================================
ALTER TABLE public.characters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hunting_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

-- characters
DROP POLICY IF EXISTS "characters_select_own" ON public.characters;
DROP POLICY IF EXISTS "characters_insert_own" ON public.characters;
DROP POLICY IF EXISTS "characters_update_own" ON public.characters;
DROP POLICY IF EXISTS "characters_delete_own" ON public.characters;
CREATE POLICY "characters_select_own" ON public.characters
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "characters_insert_own" ON public.characters
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "characters_update_own" ON public.characters
  FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "characters_delete_own" ON public.characters
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- hunting_logs: character_id 는 NULL 이거나 본인 캐릭터여야 함 (타인 캐릭터 id 연결 방지)
DROP POLICY IF EXISTS "hunting_logs_select_own" ON public.hunting_logs;
DROP POLICY IF EXISTS "hunting_logs_insert_own" ON public.hunting_logs;
DROP POLICY IF EXISTS "hunting_logs_update_own" ON public.hunting_logs;
DROP POLICY IF EXISTS "hunting_logs_delete_own" ON public.hunting_logs;
CREATE POLICY "hunting_logs_select_own" ON public.hunting_logs
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "hunting_logs_insert_own" ON public.hunting_logs
  FOR INSERT TO authenticated WITH CHECK (
    (select auth.uid()) = user_id
    AND (
      character_id IS NULL
      OR EXISTS (SELECT 1 FROM public.characters c WHERE c.id = character_id AND c.user_id = (select auth.uid()))
    )
  );
CREATE POLICY "hunting_logs_update_own" ON public.hunting_logs
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND (
      character_id IS NULL
      OR EXISTS (SELECT 1 FROM public.characters c WHERE c.id = character_id AND c.user_id = (select auth.uid()))
    )
  );
CREATE POLICY "hunting_logs_delete_own" ON public.hunting_logs
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- user_settings
DROP POLICY IF EXISTS "user_settings_select_own" ON public.user_settings;
DROP POLICY IF EXISTS "user_settings_insert_own" ON public.user_settings;
DROP POLICY IF EXISTS "user_settings_update_own" ON public.user_settings;
DROP POLICY IF EXISTS "user_settings_delete_own" ON public.user_settings;
CREATE POLICY "user_settings_select_own" ON public.user_settings
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "user_settings_insert_own" ON public.user_settings
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "user_settings_update_own" ON public.user_settings
  FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "user_settings_delete_own" ON public.user_settings
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

-- =====================================================================
-- Data API 권한: 로그인 사용자만 접근 (익명 키 단독으로는 아무것도 못 함)
-- =====================================================================
-- 프로젝트 생성 시 "Grant API access to new tables automatically" 를 끈 경우에도 동작하도록 명시
GRANT USAGE ON SCHEMA public TO authenticated;
REVOKE ALL ON public.characters, public.hunting_logs, public.user_settings FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.characters, public.hunting_logs, public.user_settings TO authenticated;
