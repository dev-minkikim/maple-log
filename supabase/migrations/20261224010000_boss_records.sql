-- 보스 처치 기록(boss_clears)과 결정 가격·캐릭터별 보스 목록 설정. 기존 행과 권한은 바뀌지 않는다.
BEGIN;

CREATE TABLE IF NOT EXISTS public.boss_clears (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  character_id UUID REFERENCES public.characters(id) ON DELETE SET NULL,
  boss_name TEXT NOT NULL CHECK (boss_name ~ '[^[:space:]]'),
  difficulty TEXT NOT NULL CHECK (difficulty ~ '[^[:space:]]'),
  -- 처치 시점의 결정 가격 (파티로 나누기 전)
  crystal_price BIGINT NOT NULL CHECK (crystal_price BETWEEN 1 AND 9007199254740991),
  party_size INT NOT NULL CHECK (party_size BETWEEN 1 AND 6),
  cleared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- 초기화 주기의 첫날: 주간 보스는 목요일, 월간 보스는 1일
  period_start DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- 한 캐릭터는 같은 보스를 주기마다 한 번만 잡을 수 있다
  UNIQUE (user_id, character_id, boss_name, period_start)
);

CREATE INDEX IF NOT EXISTS idx_boss_clears_user_date ON public.boss_clears (user_id, cleared_at DESC);
CREATE INDEX IF NOT EXISTS idx_boss_clears_character ON public.boss_clears (character_id);

ALTER TABLE public.boss_clears ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "boss_clears_select_own" ON public.boss_clears;
DROP POLICY IF EXISTS "boss_clears_insert_own" ON public.boss_clears;
DROP POLICY IF EXISTS "boss_clears_update_own" ON public.boss_clears;
DROP POLICY IF EXISTS "boss_clears_delete_own" ON public.boss_clears;
CREATE POLICY "boss_clears_select_own" ON public.boss_clears
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
-- character_id 는 NULL 이거나 본인 캐릭터여야 함 (hunting_logs 와 동일)
CREATE POLICY "boss_clears_insert_own" ON public.boss_clears
  FOR INSERT TO authenticated WITH CHECK (
    (select auth.uid()) = user_id
    AND (
      character_id IS NULL
      OR EXISTS (SELECT 1 FROM public.characters c WHERE c.id = character_id AND c.user_id = (select auth.uid()))
    )
  );
CREATE POLICY "boss_clears_update_own" ON public.boss_clears
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK (
    (select auth.uid()) = user_id
    AND (
      character_id IS NULL
      OR EXISTS (SELECT 1 FROM public.characters c WHERE c.id = character_id AND c.user_id = (select auth.uid()))
    )
  );
CREATE POLICY "boss_clears_delete_own" ON public.boss_clears
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

REVOKE ALL ON public.boss_clears FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.boss_clears TO authenticated;

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS boss_prices JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS boss_plans JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMIT;
