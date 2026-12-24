# SPEC: MapleLog (메이플스토리 재획 기록 웹앱)

## 1. 프로젝트 개요
- **목적:** 메이플스토리 사냥(재획) 시간 측정, 도핑 알림, 메소·솔 에르다 조각 실질 수익 계산 및 통계 시각화
- **UI 컨셉:** 장시간 사냥 중 서브 모니터·모바일에 띄워도 눈이 편한 **다크모드 기본 UI**
  - 배경: `#0F172A`
  - 카드: `#1E293B`
  - 포인트 컬러: 주황 `#F97316` / 에르다 보라 `#A855F7`
- **동작 전략:**
  - **Phase 1 (MVP):** 로그인 없이 `localStorage`에 저장되는 게스트 모드 + 넥슨 API 키 미설정 시 Mock 캐릭터 폴백 지원
  - **Phase 2 (확장):** Supabase 연동(소셜 로그인·클라우드 동기화), Vercel 배포 및 실제 넥슨 Open API 키 연동
  - **로그인 필수:** Phase 2부터 로그인한 사용자만 앱을 사용한다. 로그인 전에는 로그인 화면만 보이고 캐릭터 검색 프록시도 로그인 토큰을 확인한다. Supabase 설정이 없으면 설정 안내를 표시한다.

---

## 2. 기술 스택 및 제약사항
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS
- **UI/차트:** `lucide-react` (아이콘), `recharts` (사냥터 효율 차트)
- **Backend Proxy:** Vercel Serverless Functions (`/api/nexon/character.ts`)
- **Database (Phase 2):** Supabase (PostgreSQL)
- **제약사항:** 상태 관리는 React Context + Custom Hook만 사용하며, 불필요한 외부 상태 관리·UI 프레임워크는 임의로 추가하지 않음

---

## 3. 핵심 기능 명세

### 게스트 저장 및 이전
- 게스트 모드로 새 기록을 만들 수는 없다. 로그인 필수 이전에 기기에 저장된 기록은 지우지 않고 로그인 후 계정으로 가져온다.
- 저장소의 손상된 원본은 자동 삭제하지 않는다. 오류 카드에서 다시 확인하거나 게스트 기록·캐릭터·설정 원문을 JSON으로 내려받고 확인 후 복구한다. 정상 행은 보존하고 중복·오류 행은 제외한다. 파싱할 수 없는 목록과 비정상 설정은 해당 항목 전체의 초기화를 안내한다. 백업 후 데이터가 바뀌면 복구를 중단한다.
- 로그인 중에는 오류 카드를 닫고 클라우드를 계속 사용할 수 있다. 가져오기는 정상 데이터만 가능하며, 재시도 시 원본 ID 기준 중복을 제외하고 새로 삽입된 기록과 건너뛴 기록을 구분해 안내한다.

### 3.1 재획 타이머 & 도핑 알림
- **프리셋:** 1재획(120분), 반재획(60분), 미니(30분), 커스텀(분 단위 입력)
- **상태 머신 & 정확도 보장:**
  - `idle` / `running` / `paused` / `completed` 4단계 상태 지원 (일시정지 시 누적 시간 `accumulatedMs` 보존, 재개 시 `startedAt` 갱신)
  - 브라우저 탭 비활성화 시 `setInterval` 지연을 막기 위해 `Date.now()` 기준 경과 시간(`accumulatedMs + (Date.now() - startedAt)`) 계산 방식 사용
  - 실행 중인 타이머 상태를 `localStorage`에 영속화해 새로고침 후에도 경과 시간 복원
- **도핑 리마인더:** 설정 주기(기본 30분) 경과마다 Web Audio API 합성 비프음 재생 + 화면 상단 토스트 알림("경쿠·익골·MVP 기상 확인")
  - 브라우저 자동재생 정책 대응을 위해 타이머 **시작 클릭(사용자 제스처)** 시 `AudioContext` 초기화 및 `resume()` 수행
  - `lastAlertStep`으로 알림 회차를 추적해 백그라운드 복귀 시 밀린 알림이 연달아 울리지 않고 최신 1회만 발동
  - 목표 시간 완료 시점과 도핑 알림 주기가 겹칠 경우 도핑 알림은 생략하고 종료 알림만 재생
- **종료 연동:** 타이머 완료 또는 수동 종료 시 `[이 시간으로 재획 기록하기]` 클릭 → 완료 세션의 소요 시간과 시작 시각 자동 입력. 캐릭터는 클릭 시점의 현재 목록에서 선택된 캐릭터를 사용하고 없으면 미지정. 새 타이머는 이전 세션 저장으로 초기화하지 않는다. 이미 열린 기록 창은 유지하고 안내를 표시한다.

### 3.2 재획 기록 & 실질 수익 자동 계산
- **입력 항목:** 캐릭터 선택, 사냥터명(자주 가는 사냥터 빠른 태그 버튼), 소요 시간(분), 순메소, 솔 에르다 조각 개수, 경험치 증가량(`%`, 선택), 메획/아획(%), 한 줄 메모
- **시세 반영 로직:**
  - 설정에서 기본 조각 단가(`default_fragment_price`, 예: 10,000,000 메소) 및 서버(월드)별 조각 단가(`world_fragment_prices`) 지정 가능 (선택 캐릭터의 월드 단가 우선 적용, 미설정 시 기본 단가 폴백)
  - 각 기록 저장 시점의 `fragment_unit_price`를 함께 스냅샷 저장해 추후 시세가 변해도 과거 수익이 왜곡되지 않도록 처리
  - $\text{총 실질 수익} = \text{순메소} + (\text{조각 개수} \times \text{기록 당시 조각 단가})$
  - $\text{시간당 수익(시급)} = \frac{\text{총 실질 수익}}{\text{소요 시간} / 60}$

### 3.2.1 시작·끝 스샷 자동 입력 (OCR)
- 새 기록 추가 모달 상단 패널에 **시작 스샷 / 끝 스샷** 두 칸. 붙여넣기(Ctrl+V)·드래그·클릭 업로드, 2장 모두 촬영 시각이 있을 때만 시각순으로 배치하고 수동 교환 지원
- 재획 시작·끝에 인벤토리 창을 연 상태로 게임 스샷(PrtSc → `Maple_YYMMDD_HHMMSS.jpg`)을 찍어 올린다
- 스샷 한 장에서 읽는 값과 방식
  - 인벤 메소: 금화(주황) + 흰 칸을 색으로 찾아 그 칸만 `tesseract.js`로 인식 ("8236만 3410")
  - 경험치 %: 화면 맨 아래 경험치 바 → **고정 픽셀 폰트 견본 비교** (`mapleHudFont.ts`)
  - 솔 에르다 조각 수: 솔 에르다 창의 `/1000` 게이지 글자를 찾아 오른쪽 숫자 → 견본 비교
  - 레벨: 왼쪽 아래 `Lv.` → `tesseract.js` (레벨업 감지용)
  - 찍은 시각: 파일명
- 기록 값 = 끝 − 시작
  - `pure_meso`, `sol_erda_fragments`: 차이
  - `exp_gained_percent`: 레벨업 시 (레벨 차 × 100) + 끝 % − 시작 %. 한쪽이라도 레벨이 미확인되면 경험치 바 차이가 0 이상일 때만 그 차이를 입력하고 레벨업 보정 누락을 경고한다.
  - `duration_minutes`: 파일명 시각 차이
  - `hunted_at`: 시작 스샷 시각
- **읽지 못한 값은 비워 두고 직접 입력** 안내 (견본과 맞지 않는 글자가 있으면 틀린 값을 넣지 않음). 특히 경험치는 못 읽으면 수기 입력
- 견본은 1366×768 기준. 다른 해상도·UI 크기는 그 해상도 스샷으로 견본 추가 필요. 조각 창 숫자 6·8 견본은 아직 없음 (허용 거리 1px·동점 시 `?` 로 다른 숫자 오인 방지)
- 인식 모드 (기기별 기억, 게스트는 항상 로컬)
  - `로컬 무료`(기본): 위 방식
  - AI 모드 선택만 기기에 저장한다. 저장된 AI 모드·빈 슬롯에서의 전환·기존 이미지 재분석 모두 기록 창별 첫 전송 전에 동의를 받는다. 취소 시 로컬을 유지하며 창을 닫거나 로컬 전환 시 동의가 만료된다.
  - `AI 정밀`(로그인 필요): `POST /api/ocr/snapshot` → Gemini. 실패(401/429/502/503, 404·비JSON, 네트워크)는 안내와 함께 로컬로 자동 폴백
- 자동 입력된 필드는 주황 테두리 + "자동 입력됨 — 숫자 확인" 배지, 직접 수정하면 강조 해제. 직접 수정한 칸은 재분석 시에도 유지. 사진 제거 시 타이머 초기값 복원. 경험치 차이는 소수점 셋째 자리까지 보존

### 3.3 통계 대시보드
- **공통 필터:** 대시보드 상단에 기간 필터(`이번 달` / `전체`)와 캐릭터 필터(`전체 캐릭터` / 특정 캐릭터)를 배치하며, 상단 요약 카드·차트·기록 리스트가 동일한 필터 기준을 공유
- **상단 요약 카드 (4개):** 선택 필터 기준 총 재획 시간, 누적 실질 수익, 평균 시간당 수익, 총 획득 조각 수
  - 평균 시간당 수익은 단순 평균이 아닌 **가중 평균** 적용: $\text{평균 시간당 수익} = \frac{\sum \text{총 실질 수익}}{\sum \text{소요 시간(분)} / 60}$
- **월간 재획 히트맵 (잔디 캘린더):** 사용자 로컬 날짜(`YYYY-MM-DD`) 기준으로 `hunted_at`의 사냥 시간을 합산해 4단계 농도 표시 (0분 / 1~59분 / 60~119분 / 120분 이상)
- **사냥터 효율 비교 차트:** 사냥터별 총 수익 ÷ 총 시간 기준(가중 평균) 시간당 순메소 vs 조각 환산 수익 누적 막대 그래프 (`Recharts`)
- **기록 리스트:** 최신순 테이블, 사냥터 필터, 수정/삭제 기능

### 3.4 넥슨 Open API 캐릭터 연동 구조
프론트엔드 API 키 노출 방지 및 CORS 회피를 위해 반드시 서버리스 프록시를 경유한다.

1. **Client 요청:** `GET /api/nexon/character?name={닉네임}`
2. **Serverless Proxy (`/api/nexon/character.ts`):**
   - 환경변수 `NEXON_OPEN_API_KEY`가 없으면 개발용 Mock 캐릭터 JSON 반환 (`isMock: true`)
   - 키가 존재하면 넥슨 Open API 순차·병렬 호출:
     - Step 1: `GET https://open.api.nexon.com/maplestory/v1/id?character_name={encodedName}` → `ocid` 추출
     - Step 2 (병렬):
       - `GET https://open.api.nexon.com/maplestory/v1/character/basic?ocid={ocid}` (레벨, 직업, 월드, 아바타 이미지)
       - `GET https://open.api.nexon.com/maplestory/v1/character/stat?ocid={ocid}` (`final_stat` 배열에서 `전투력` 추출; 항목 미존재 또는 파싱 불가 시 `0` 처리)
   - 헤더: `x-nxopen-api-key: process.env.NEXON_OPEN_API_KEY`
   - **에러 응답 규격:**
     - `400`: 닉네임 누락 또는 존재하지 않는 캐릭터 (닉네임 조회의 `OPENAPI00003`·`OPENAPI00004`)
     - `429`: 넥슨 API 호출 한도 초과
     - `502`: 넥슨 API 응답 오류. 키 오류·데이터 준비 중·점검은 넥슨 오류 코드로 구분해 원인을 안내
3. **로컬 개발 폴백 (`src/services/nexonApi.ts`):**
   - 일반 `vite dev` 환경 등 서버리스 프록시가 없는 상태에서 호출 실패(404/네트워크 오류) 시 로컬 Mock 캐릭터(`isMock: true`)로 자동 폴백하며, UI에 `Mock` 배지를 표시. 갱신 시 OCID와 Mock 여부가 모두 일치해야 하며 실제 캐릭터는 Mock으로 대체할 수 없다. 배포 빌드에서는 폴백하지 않고 오류를 안내한다
4. **Client 응답 포맷:**
```json
{
  "ocid": "string",
  "nickname": "string",
  "worldName": "string",
  "jobClass": "string",
  "level": 285,
  "avatarUrl": "https://...",
  "combatPower": 150000000,
  "isMock": false
}
```

---

## 4. 데이터베이스 스키마 (PostgreSQL / Supabase 기준)

```sql
-- 1. 등록 캐릭터
CREATE TABLE characters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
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

-- 2. 재획 기록 로그
CREATE TABLE hunting_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  guest_log_id UUID,
  character_id UUID REFERENCES characters(id) ON DELETE SET NULL,
  hunting_ground TEXT NOT NULL,
  duration_minutes INT NOT NULL CHECK (duration_minutes BETWEEN 1 AND 1440),
  pure_meso BIGINT NOT NULL DEFAULT 0,
  sol_erda_fragments INT NOT NULL DEFAULT 0,
  fragment_unit_price BIGINT NOT NULL DEFAULT 0,
  exp_gained_percent NUMERIC(7, 3) DEFAULT 0,
  meso_rate INT DEFAULT 0,
  drop_rate INT DEFAULT 0,
  memo TEXT,
  hunted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 3. 유저 기본 설정
CREATE TABLE user_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  default_fragment_price BIGINT NOT NULL DEFAULT 10000000,
  world_fragment_prices JSONB NOT NULL DEFAULT '{}'::jsonb,
  favorite_grounds TEXT[] DEFAULT ARRAY['아르테리아', '카르시온', '오디움', '도원경'],
  doping_alert_interval_min INT NOT NULL DEFAULT 30,
  sound_enabled BOOLEAN NOT NULL DEFAULT true
);

CREATE UNIQUE INDEX hunting_logs_guest_identity ON hunting_logs(user_id, guest_log_id);
CREATE INDEX idx_hunting_logs_user_date ON hunting_logs(user_id, hunted_at DESC);
```

- 실제 스키마와 세부 CHECK 제약은 `supabase/migrations/`의 SQL을 순서대로 적용한 결과를 따른다.
- **보안 정책 (Phase 2):** 모든 테이블에 Supabase RLS(Row Level Security)를 활성화하고 `auth.uid() = user_id` 조건으로 본인 데이터만 조회·수정·삭제할 수 있도록 제한한다.

---

## 5. 폴더 구조

```text
maple-log/
├── spec.md
├── api/
│   ├── _auth.ts                # 프록시 공통 로그인 확인 (함수로 배포되지 않음)
│   ├── nexon/
│   │   └── character.ts        # Vercel Serverless API 프록시
│   └── ocr/
│       └── snapshot.ts         # 게임 스샷 Gemini 프록시 (로그인 사용자만)
├── tests/
│   ├── api/                    # 서버리스 핸들러 테스트 (api/ 밖에 둬야 함수로 배포되지 않음)
│   └── fixtures/hunt-screens/  # 실제 게임 스샷 + 정답(*.expected.json)
└── src/
    ├── types/maple.ts          # 도메인 타입 (DB 스키마와 1:1 매핑)
    ├── context/
    │   └── MapleLogContext.tsx # 전역 상태 및 저장소 연동 컨텍스트
    ├── utils/
    │   ├── format.ts           # 억/만 단위 메소 포맷터·파서 및 수익 계산
    │   ├── huntScreenOcr.ts    # 시작·끝 스샷 → 메소·조각·경험치·레벨 인식, 차이 계산
    │   ├── mapleHudFont.ts     # 경험치 바·조각 창 고정 픽셀 폰트 견본 비교
    │   └── sound.ts            # Web Audio API 도핑 알림음
    ├── services/
    │   ├── storage.ts          # LocalStorage 저장소 (추후 Supabase 교체용 인터페이스)
    │   └── nexonApi.ts         # 프록시 호출 및 로컬 Mock 폴백 클라이언트
    ├── hooks/
    │   └── useJaehoekTimer.ts  # Date.now() 기반 정밀 타이머 훅 (상태 영속화 포함)
    └── components/
        ├── AuthGate.tsx        # 로그인 전 앱 차단
        ├── LoginScreen.tsx     # 로그인 화면, Supabase 설정 안내
        ├── CharacterHeader.tsx # 캐릭터 검색 및 프로필 카드
        ├── TimerPanel.tsx      # 재획 타이머 & 도핑 알림 컨트롤
        ├── LogFormModal.tsx    # 재획 기록 입력 모달
        ├── HuntScreenshotPanel.tsx # 시작·끝 스샷 업로드·자동 입력 패널
        ├── SettingsModal.tsx   # 서버별/기본 조각 단가, 즐겨찾기, 알림 설정 모달
        ├── ToastContainer.tsx  # 도핑/완료/저장 토스트 알림
        ├── DashboardStats.tsx  # 필터, KPI 카드, 잔디 히트맵, Recharts 차트
        └── LogHistoryTable.tsx # 재획 기록 내역 테이블
```