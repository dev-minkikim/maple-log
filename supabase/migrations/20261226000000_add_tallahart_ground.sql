-- 자주 가는 사냥터 기본 목록에 탈라하트 추가
ALTER TABLE public.user_settings
  ALTER COLUMN favorite_grounds
  SET DEFAULT ARRAY['아르테리아', '카르시온', '오디움', '도원경', '탈라하트'];

-- 이미 저장된 목록에도 추가 (이미 있으면 건너뜀)
UPDATE public.user_settings
SET favorite_grounds = array_append(favorite_grounds, '탈라하트')
WHERE NOT ('탈라하트' = ANY(favorite_grounds));
