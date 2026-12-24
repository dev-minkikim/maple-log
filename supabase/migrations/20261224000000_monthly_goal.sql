-- 이번 달 목표 수익(메소). 정하지 않으면 NULL이며 기존 행과 권한은 바뀌지 않는다.
-- 타이머 제거 후 쓰지 않는 doping_alert_interval_min, sound_enabled 는 기본값이 있어 그대로 둔다.
ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS monthly_meso_goal BIGINT
  CHECK (monthly_meso_goal BETWEEN 1 AND 9007199254740991);
