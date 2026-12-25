-- 게임 아이콘 파일(icons.json)을 담는 비공개 보관함. 기존 표와 기록은 바뀌지 않는다.
-- 로그인한 사용자는 읽기만 할 수 있고, 올리기·수정·삭제는 대시보드에서만 한다.
-- 이 정책은 로그인한 계정 전체에 적용되므로, 본인만 쓰려면 Supabase 로그인 설정에서 새 가입도 꺼야 한다.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('game-icons', 'game-icons', false, 2097152, ARRAY['application/json'])
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "game_icons_read_signed_in" ON storage.objects;
CREATE POLICY "game_icons_read_signed_in" ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'game-icons');
