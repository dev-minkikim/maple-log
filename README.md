# MapleLog

메이플스토리 재획 타이머 · 도핑 알림 · 실질 수익(순메소 + 솔 에르다 조각) 기록/통계 웹앱. 명세는 [`spec.md`](./spec.md).

## 실행

```bash
npm install
npm run dev        # http://localhost:5173 (LAN 모바일 접속 가능: server.host = true)
npm run typecheck  # tsc --noEmit (src + api + vite.config)
npm run build      # 타입 검사 + 프로덕션 빌드
```

- `vite dev`에는 서버리스 함수가 없으므로 캐릭터 검색은 자동으로 **Mock 캐릭터**로 폴백되고 UI에 `Mock` 배지가 표시됩니다.
- 실제 프록시까지 로컬에서 돌리려면 `vercel dev`를 사용하세요 (`NEXON_OPEN_API_KEY` 미설정 시 프록시도 Mock 반환).

## Phase 2: Supabase 연동 (로그인 · 클라우드 동기화)

`.env.local`에 Supabase 값이 없으면 지금처럼 **게스트 모드(localStorage)** 로만 동작합니다. 값을 넣으면 헤더에 로그인 버튼이 생기고, 로그인 시 데이터가 Supabase에 저장됩니다.

1. [supabase.com](https://supabase.com)에서 프로젝트 생성
2. **SQL Editor**에 `supabase/migrations/20261207000000_init.sql` 전체를 붙여넣고 Run
   (테이블 3개 + RLS 정책. 여러 번 실행해도 안전)
3. **Project Settings → API**의 Project URL과 Publishable(anon) key를 `.env.local`에 입력
   ```bash
   cp .env.example .env.local
   # VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   # VITE_SUPABASE_ANON_KEY=sb_publishable_...   (service_role / secret 키는 절대 넣지 말 것)
   ```
4. **Authentication → URL Configuration**
   - Site URL: 배포 주소 (예: `https://maple-log.vercel.app`)
   - Redirect URLs: `http://localhost:5173/**`, 배포 주소 `/**` 추가
5. **Authentication → Providers**
   - Email: 기본 활성화 → 이메일 매직 링크 로그인은 바로 사용 가능
   - Google / 카카오 등: 각 개발자 콘솔에서 OAuth 앱을 만들고 콜백 URL에 `https://<project-ref>.supabase.co/auth/v1/callback` 등록 후 Client ID/Secret 입력
   - 사용할 제공자를 `VITE_AUTH_PROVIDERS=google,kakao` 처럼 지정 (기본 `google`)
6. Vercel 환경변수에도 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_AUTH_PROVIDERS` 추가 후 재배포

> Supabase 기본 메일 발송은 시간당 발송량 제한이 낮습니다. 실사용 시 Authentication → SMTP Settings에서 자체 SMTP 연결을 권장합니다.

**동작 방식**
- 로그인 시 `SupabaseRepository`, 비로그인 시 `LocalStorageRepository` (`src/main.tsx`의 `DataProvider`)
- 로그인 후 이 기기에 게스트 기록이 있으면 "계정으로 가져오기" 배너 표시 → 캐릭터 id를 새 id로 매핑해 이전하고, 성공하면 게스트 데이터 삭제
- 1,000건이 넘는 기록도 페이지 단위로 모두 불러옴 (PostgREST max-rows 대응)
- 타이머 상태는 기기별로 유지 (클라우드 동기화 대상 아님)

## 배포 (Vercel)

1. Vercel 프로젝트 환경변수에 `NEXON_OPEN_API_KEY` (서버 전용) 및 Supabase 값 설정 (`.env.example` 참고)
2. `api/nexon/character.ts`는 Web 표준 핸들러(`export function GET(request)`)라 추가 의존성이 없습니다.

## 구조 메모

| 경로 | 역할 |
| --- | --- |
| `src/types/maple.ts` | `characters` / `hunting_logs` / `user_settings` 스키마와 1:1 대응 (snake_case 그대로) |
| `src/services/storage.ts` | `MapleLogRepository` 인터페이스 + `LocalStorageRepository`(게스트) |
| `src/services/supabaseRepository.ts` | Supabase 구현체 (로그인 시) |
| `src/services/migration.ts` | 게스트 → 계정 데이터 이전 |
| `src/context/AuthContext.tsx` | Supabase Auth 세션 (OAuth · 이메일 매직 링크) |
| `supabase/migrations/*.sql` | 스키마 + RLS |
| `src/context/MapleLogContext.tsx` | 전역 상태 (Context + `useMapleLog` / `useFilteredLogs` 훅) |
| `src/hooks/useJaehoekTimer.ts` | `Date.now()` 기반 상태 머신 타이머, localStorage 영속화, 도핑 회차(`lastAlertStep`) 관리 |
| `api/nexon/character.ts` | 넥슨 Open API 프록시 (400 / 429 / 502 규격) |

- Mock 여부는 DB 컬럼을 늘리지 않도록 `ocid`의 `mock-` 접두사로 판별합니다.
- 타이머·선택 캐릭터는 기기 로컬 상태라 저장소 인터페이스 밖(`localPrefs`)에서 관리합니다.
