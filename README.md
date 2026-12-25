# MapleLog

메이플스토리 재획·보스 기록과 수익(순메소 + 솔 에르다 조각 + 보스 결정) 통계 웹앱. 명세는 [`spec.md`](./spec.md).

## 실행

```bash
npm install
npm run dev        # http://localhost:5173 (LAN 모바일 접속 가능: server.host = true)
npm run typecheck  # tsc --noEmit (src + api + vite.config)
npm run build      # 타입 검사 + 프로덕션 빌드
npm test           # Vitest (저장소·이전·프록시·통계·OCR·React 회귀 테스트)
```

- `vite dev`에는 서버리스 함수가 없으므로 캐릭터 검색은 자동으로 **Mock 캐릭터**로 폴백되고 UI에 `Mock` 배지가 표시됩니다. 정보 갱신에서는 같은 OCID의 Mock만 로컬 폴백을 허용합니다. 실제 캐릭터 갱신에 실패하면 기존 정보를 유지합니다. 이 로컬 폴백은 개발 서버 전용이며, 배포 빌드에서는 프록시 장애 시 오류를 안내하고 캐릭터를 등록하지 않습니다.
- 실제 프록시까지 로컬에서 돌리려면 `vercel dev`를 사용하세요 (로그인 필요, `NEXON_OPEN_API_KEY` 미설정 시 프록시도 Mock 반환).

## Phase 2: Supabase 연동 (로그인 · 클라우드 동기화)

**로그인해야 앱을 쓸 수 있습니다.** 로그인 전에는 로그인 화면만 보이고, 데이터는 Supabase에 저장됩니다. `.env.local`에 Supabase 값이 없으면 앱 대신 설정 안내 화면이 나옵니다.

1. [supabase.com](https://supabase.com)에서 프로젝트 생성
2. **SQL Editor**에서 `supabase/migrations/`의 SQL 파일을 날짜 순서대로 실행하세요.
   - 신규 DB는 `20261207000000_init.sql`, `20261214000000_stabilize_logs.sql`, `20261224000000_monthly_goal.sql`, `20261224010000_boss_records.sql`을 차례로 실행합니다.
   - 이미 쓰고 있는 DB는 **앱 배포 전** 아직 실행하지 않은 파일만 실행합니다. 기존 행이 제약에 맞지 않으면 변경이 롤백됩니다. 해당 행을 확인하고 정정한 후 재시도하세요.
   - 새 이전 작업은 원본 ID를 보존해 재시도 시 중복을 건너뜁니다. 기존 버전으로 이전된 행의 원본 ID는 복원되지 않습니다.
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
- `AuthGate`가 로그인한 사용자에게만 앱을 보여주고, `src/main.tsx`의 `DataProvider`가 `SupabaseRepository`를 연결
- 캐릭터 검색 프록시(`/api/nexon/character`)도 로그인 토큰을 확인하므로 로그인 없이 넥슨 키 한도를 쓸 수 없음
- 가입은 기본적으로 누구나 가능. 혼자 쓰려면 Supabase의 Authentication 설정에서 새 사용자 가입을 끔
- 로그인 후 이 기기에 예전 게스트 기록이 있으면 "계정으로 가져오기" 배너 표시 → 캐릭터 id를 새 id로 매핑해 이전하고, 성공하면 게스트 데이터 삭제
- 1,000건이 넘는 기록도 페이지 단위로 모두 불러옴 (PostgREST max-rows 대응)
- 게스트 이전 결과에는 새로 저장한 기록 수와 중복으로 건너뛴 수가 표시됩니다.
- 이번 달 목표(`monthly_meso_goal`)는 `20261224000000_monthly_goal.sql`을 적용해야 저장됩니다. 적용 전에도 기록과 다른 설정은 그대로 쓸 수 있습니다.
- 보스 기록은 `20261224010000_boss_records.sql`을 적용해야 쓸 수 있습니다. 적용 전에는 전체·보스 탭에 안내가 나오고 사냥 기록은 그대로 쓸 수 있습니다.

### 게스트 데이터 백업과 복구

기기 데이터 오류가 있으면 계정으로 가져오기가 중단됩니다. 로그인한 상태에서는 오류 카드를 닫고 클라우드를 계속 사용할 수 있습니다.

1. 브라우저 저장 권한을 확인하고 **다시 확인**을 누릅니다.
2. **원본 JSON 백업**으로 기기의 기록·캐릭터·설정 원문을 내려받습니다. 손상된 JSON도 원문 문자열로 보존합니다. 메모가 포함될 수 있으니 안전하게 보관하세요.
3. 파일 저장 여부와 화면의 변경 내역을 확인하고 **백업 확인 후 복구**를 누릅니다. 정상 행은 유지하고 오류 행과 ID 중복 행은 제외합니다. 목록 전체를 읽을 수 없거나 설정이 잘못된 경우 해당 항목 전체가 초기화됩니다. 취소하면 원본은 유지됩니다.
4. 백업 후 원본이 바뀌면 새로 백업해야 합니다. 백업 파일 자동 가져오기는 지원하지 않습니다.

## 보스 기록과 결정 가격

- 보스 탭에서 캐릭터마다 잡을 보스와 난이도를 한 번 고르면, 매주 체크만 하면 됩니다. 주간 보스는 목요일 0시, 월간 보스(검은 마법사)는 매월 1일에 체크가 새로 시작되고 지난 기록은 남습니다. 날짜는 기기의 시간대를 따릅니다.
- 내 몫은 결정 가격 ÷ 파티 인원(소수점 버림)입니다. 체크할 때의 가격을 함께 저장하므로 나중에 가격을 바꿔도 지난 기록은 그대로입니다.
- 결정 가격을 알려주는 넥슨 API가 없어 기본 가격표를 `src/utils/bosses.ts`에 둡니다. 게임 업데이트로 바뀌면 설정의 **보스 결정 가격**에서 고칩니다.
  - 넥슨 공지로 확인한 가격은 익스트림 카링과 하드 유피테르입니다. 나머지는 서로 일치하는 비공식 자료 두 곳을 따랐습니다.
  - 하보크는 가격을 확인하지 못해 비워 두었습니다. 설정에서 입력해야 체크할 수 있습니다.
- 일간 보스와 지난주에 체크하지 못한 보스를 뒤늦게 추가하는 기능은 없습니다.

## 게임 아이콘과 접근 제한

- 보스·메소·솔 에르다 조각·경험치·결정 이미지는 넥슨 저작물이라 이 저장소에 넣지 않습니다. Supabase 비공개 보관함 `game-icons`에 `icons.json` 파일 하나로 올리며, 로그인해야 읽을 수 있습니다. 보관함과 읽기 규칙은 `supabase/migrations/20261225000000_game_icons_bucket.sql`로 만듭니다.
- 파일 형식은 `{ "bosses": { "보스 이름": "data:image/png;base64,…" }, "items": { "meso", "fragment", "exp", "crystal" } }`입니다. 보스 이름은 `src/utils/bosses.ts`와 같아야 합니다.
- 파일이나 이미지가 없으면 보스는 첫 글자로, 나머지는 이미지 없이 보여줍니다.
- 본인만 쓰려면 Supabase 대시보드의 로그인 설정에서 **Allow new users to sign up**을 꺼야 합니다. 켜져 있으면 새로 가입한 사람도 앱과 이미지를 볼 수 있습니다.

## 시작·끝 스샷 자동 입력 (OCR)

재획 시작과 끝에 **인벤토리 창을 연 상태로** 게임 스샷(PrtSc)을 찍고, 기록 추가 창 맨 위 두 칸에 올리면 순메소·솔 에르다 조각·경험치(%)·소요 시간·사냥 일시가 채워집니다. (끝 − 시작)

- **로컬 무료** (기본)
  - 메소: 인벤 금화 옆 칸을 찾아 `tesseract.js`로 인식 (첫 사용 때 한국어 언어 데이터 수 MB를 CDN에서 받아 캐시)
  - 경험치·조각: 게임 고정 픽셀 폰트 견본 비교 (`src/utils/mapleHudFont.ts`) — 일반 OCR보다 정확
  - 소요 시간: 게임 스샷 파일명(`Maple_YYMMDD_HHMMSS`)의 시각 차이
  - **못 읽은 값은 비워 두고 직접 입력**하도록 안내 (틀린 값을 넣지 않음)
  - 견본은 1366×768 기준. 다른 해상도는 그 해상도 스샷으로 견본을 추가해야 합니다.
- 자동 입력은 수동 편집한 값을 유지하며, 사진을 지우면 처음 값으로 돌아갑니다. 경험치 차이는 소수점 셋째 자리까지 저장합니다. 레벨을 확인하지 못하면 경험치 바가 감소하지 않은 경우에만 차이를 입력하고 경고합니다. 레벨업했다면 한 번당 100%를 더해 직접 수정하세요.
- **AI 정밀** (로그인 필요): `/api/ocr/snapshot` → Google Gemini. 스크린샷이 Google로 전송됩니다.
  - Vercel 환경변수 `GEMINI_API_KEY` (선택 `GEMINI_MODEL`, 기본 `gemini-2.5-flash`)
  - 각 기록 창에서 첫 전송 전에 동의를 묻습니다. 저장된 AI 모드나 사진을 올리기 전 선택한 AI 모드에도 적용됩니다. 취소하면 로컬로 처리합니다. 동의 후 같은 창에서 추가한 사진과 재분석도 전송됩니다. 로컬로 전환하거나 창을 닫으면 동의가 만료됩니다.
  - 인스턴스별로 사용자당 1분에 12장까지 분석합니다. 인스턴스 재시작 시 초기화되며 전체 서비스의 합산 제한은 아닙니다. 인증 요청은 5초, Gemini 요청은 20초 후 중단합니다.
  - 프록시가 Supabase로 로그인 토큰을 검증하므로 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`(또는 `SUPABASE_URL` / `SUPABASE_ANON_KEY`)도 서버 환경변수로 필요
  - Gemini 무료 등급은 입력 데이터가 Google 서비스 개선에 쓰일 수 있습니다
  - 키가 없거나 `vite dev`(서버리스 함수 없음)에서는 안내와 함께 로컬 인식으로 자동 폴백
- 인식 기준 스샷: `tests/fixtures/hunt-screens/` (`Maple_*.jpg` + 정답 `*.expected.json`)
- `api/` 안의 `.ts`는 `_`로 시작하는 파일(`api/_auth.ts`)을 빼고 모두 Vercel 함수로 배포되므로 테스트 파일은 `tests/api/`에 둡니다.

## 배포 (Vercel)

1. Vercel 프로젝트 환경변수에 `NEXON_OPEN_API_KEY` (서버 전용) 및 Supabase 값 설정 (`.env.example` 참고)
2. `api/nexon/character.ts`는 Web 표준 핸들러(`export function GET(request)`)라 추가 의존성이 없습니다.

## 구조 메모

| 경로 | 역할 |
| --- | --- |
| `src/types/maple.ts` | `characters` / `hunting_logs` / `boss_clears` / `user_settings` 스키마와 1:1 대응 (snake_case 그대로) |
| `src/services/storage.ts` | `MapleLogRepository` 인터페이스 + `LocalStorageRepository`(로그인 필수 이전의 기기 기록 읽기·이전용) |
| `src/services/supabaseRepository.ts` | Supabase 구현체 |
| `src/services/migration.ts` | 게스트 → 계정 데이터 이전 |
| `src/components/AuthGate.tsx` | 로그인 전 앱 차단, 로그인·설정 안내 화면 |
| `src/context/AuthContext.tsx` | Supabase Auth 세션 (OAuth · 이메일 매직 링크) |
| `supabase/migrations/*.sql` | 스키마 + RLS |
| `src/context/MapleLogContext.tsx` | 전역 상태 (Context + `useMapleLog` / `useFilteredLogs` 훅) |
| `src/utils/stats.ts` | 대시보드 계산 (기간, 날짜별 수익, 순위, 최고 기록, 목표) |
| `src/utils/bosses.ts` | 보스 목록과 기본 결정 가격, 내 몫·주간 체크 계산 |
| `src/components/DashboardParts.tsx` | 세 탭이 함께 쓰는 필터·카드·차트 (차트는 HTML/CSS로 직접 그림) |
| `src/services/gameIcons.ts` | 비공개 보관함에서 게임 아이콘 불러오기 (화면 조각은 `src/components/GameIcon.tsx`) |
| `src/components/TotalDashboard.tsx` | 전체 탭 (사냥 + 보스) |
| `src/components/HuntingDashboard.tsx` | 사냥 탭 |
| `src/components/BossDashboard.tsx` | 보스 탭. 체크 목록은 `BossChecklist.tsx`, 보스 선택은 `BossPlanModal.tsx` |
| `src/components/GoalCard.tsx` | 이번 달 목표 입력과 달성률 |
| `api/_auth.ts` | 프록시 공통 로그인 확인 (함수로 배포되지 않음) |
| `api/nexon/character.ts` | 넥슨 Open API 프록시 (400 / 401 / 429 / 502 / 503 규격) |
| `api/ocr/snapshot.ts` | 게임 스샷 Gemini 프록시 (400 / 401 / 429 / 502 / 503 규격) |
| `src/utils/huntScreenOcr.ts` | 스샷 한 장 → 메소·조각·경험치·레벨·시각, 시작·끝 차이 계산, AI 호출/폴백 |
| `src/utils/mapleHudFont.ts` | 경험치 바·조각 창 고정 픽셀 폰트 견본 비교 |
| `src/components/HuntScreenshotPanel.tsx` | 시작·끝 두 칸 업로드, 모드 토글, 진행률, 원본 텍스트 |

- Mock 여부는 DB 컬럼을 늘리지 않도록 `ocid`의 `mock-` 접두사로 판별합니다.
- 선택 캐릭터는 기기 로컬 상태라 저장소 인터페이스 밖(`localPrefs`)에서 관리합니다.
