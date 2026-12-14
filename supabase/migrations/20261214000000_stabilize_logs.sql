-- 기존 행에 위반이 있으면 전체 변경을 롤백한다. 원본을 확인하고 정정한 뒤 재실행한다.
BEGIN;
ALTER TABLE public.characters ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.hunting_logs
  ALTER COLUMN user_id SET NOT NULL,
  ADD COLUMN IF NOT EXISTS guest_log_id UUID,
  ALTER COLUMN exp_gained_percent TYPE NUMERIC(7, 3);

-- 일반 기록의 guest_log_id는 NULL이므로 여러 건을 저장할 수 있다.
CREATE UNIQUE INDEX IF NOT EXISTS hunting_logs_guest_identity
  ON public.hunting_logs (user_id, guest_log_id);

ALTER TABLE public.hunting_logs DROP CONSTRAINT IF EXISTS hunting_logs_valid_values;
ALTER TABLE public.hunting_logs ADD CONSTRAINT hunting_logs_valid_values CHECK (
  hunting_ground ~ '[^[:space:]]'
  AND duration_minutes BETWEEN 1 AND 1440
  AND pure_meso BETWEEN 0 AND 9007199254740991
  AND sol_erda_fragments >= 0
  AND fragment_unit_price BETWEEN 0 AND 9007199254740991
  AND exp_gained_percent BETWEEN 0 AND 9999.999
  AND meso_rate BETWEEN 0 AND 1000
  AND drop_rate BETWEEN 0 AND 1000
);
ALTER TABLE public.user_settings DROP CONSTRAINT IF EXISTS user_settings_valid_values;
ALTER TABLE public.user_settings ADD CONSTRAINT user_settings_valid_values CHECK (
  doping_alert_interval_min BETWEEN 1 AND 240
  AND default_fragment_price BETWEEN 1 AND 9007199254740991
);
COMMIT;
