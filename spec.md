# SPEC: MapleLog (메이플스토리 재획·보스 기록 웹앱)

## 1. 프로젝트 개요
- **목적:** 메이플스토리 사냥(재획)과 보스 처치 기록, 메소·솔 에르다 조각·보스 결정 수익 계산 및 통계 시각화. 사냥 시간을 재는 타이머는 제공하지 않는다
- **UI 컨셉:** 화려하지만 숫자가 가장 먼저 읽히는 **밝은 UI**
  - 배경: `#F7F4FF` (연보라, 위쪽에 살구색·보라색 빛)
  - 카드: 흰색
  - 포인트 컬러: 주황 `#EA580C`(메소, 차트는 `#EA6A12`) / 에르다 보라 `#A855F7`(조각) / 청록 `#0D9488`(보스 결정)
  - 흰 글자가 올라가는 버튼과 본문 글자는 명암비 4.5 이상을 지킨다
  - 빛나는 테두리는 총수익·최고 기록 카드에만 사용
- **동작 전략:**
  - **Phase 1 (MVP):** 로그인 없이 `localStorage`에 저장되는 게스트 모드 + 넥슨 API 키 미설정 시 Mock 캐릭터 폴백 지원
  - **Phase 2 (확장):** Supabase 연동(소셜 로그인·클라우드 동기화), Vercel 배포 및 실제 넥슨 Open API 키 연동
  - **로그인 필수:** Phase 2부터 로그인한 사용자만 앱을 사용한다. 로그인 전에는 로그인 화면만 보이고 캐릭터 검색 프록시도 로그인 토큰을 확인한다. Supabase 설정이 없으면 설정 안내를 표시한다.

---

## 2. 기술 스택 및 제약사항
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS
- **UI/차트:** `lucide-react` (아이콘). 차트는 라이브러리 없이 HTML/CSS로 그린다
- **Backend Proxy:** Vercel Serverless Functions (`/api/nexon/character.ts`)
- **Database (Phase 2):** Supabase (PostgreSQL)
- **제약사항:** 상태 관리는 React Context + Custom Hook만 사용하며, 불필요한 외부 상태 관리·UI 프레임워크는 임의로 추가하지 않음

---

## 3. 핵심 기능 명세

### 게스트 저장 및 이전
- 게스트 모드로 새 기록을 만들 수는 없다. 로그인 필수 이전에 기기에 저장된 기록은 지우지 않고 로그인 후 계정으로 가져온다.
- 저장소의 손상된 원본은 자동 삭제하지 않는다. 오류 카드에서 다시 확인하거나 게스트 기록·캐릭터·설정 원문을 JSON으로 내려받고 확인 후 복구한다. 정상 행은 보존하고 중복·오류 행은 제외한다. 파싱할 수 없는 목록과 비정상 설정은 해당 항목 전체의 초기화를 안내한다. 백업 후 데이터가 바뀌면 복구를 중단한다.
- 로그인 중에는 오류 카드를 닫고 클라우드를 계속 사용할 수 있다. 가져오기는 정상 데이터만 가능하며, 재시도 시 원본 ID 기준 중복을 제외하고 새로 삽입된 기록과 건너뛴 기록을 구분해 안내한다.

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
  - 경험치 %: 화면 맨 아래 경험치 바 → **고정 픽셀 폰트 견본 비교** (`mapleHudFont.ts`). 위에 밝은 창이 겹칠 수 있으므로 여러 줄을 읽어 `[57.151%]` 형식에 맞는 줄을 쓰고, 값이 엇갈리면 비움
  - 솔 에르다 조각 수: 솔 에르다 창의 `/1000` 게이지 글자를 찾아 오른쪽 숫자 → 견본 비교
  - 레벨: 왼쪽 아래 `Lv.` → `tesseract.js` (레벨업 감지용)
  - 찍은 시각: 파일명
- 기록 값 = 끝 − 시작
  - `pure_meso`, `sol_erda_fragments`: 차이
  - `exp_gained_percent`: 레벨업 시 (레벨 차 × 100) + 끝 % − 시작 %. 한쪽이라도 레벨이 미확인되면 경험치 바 차이가 0 이상일 때만 그 차이를 입력하고 레벨업 보정 누락을 경고한다.
  - `duration_minutes`: 파일명 시각 차이
  - `hunted_at`: 시작 스샷 시각
- **읽지 못한 값은 비워 두고 직접 입력** 안내 (견본과 맞지 않는 글자가 있으면 틀린 값을 넣지 않음). 특히 경험치는 못 읽으면 수기 입력
- 견본은 1366×768 기준. 다른 해상도·UI 크기는 그 해상도 스샷으로 견본 추가 필요 (허용 거리 1px·동점 시 `?` 로 다른 숫자 오인 방지)
- 인식 모드 (기기별 기억, 게스트는 항상 로컬)
  - `로컬 무료`(기본): 위 방식
  - AI 모드 선택만 기기에 저장한다. 저장된 AI 모드·빈 슬롯에서의 전환·기존 이미지 재분석 모두 기록 창별 첫 전송 전에 동의를 받는다. 취소 시 로컬을 유지하며 창을 닫거나 로컬 전환 시 동의가 만료된다.
  - `AI 정밀`(로그인 필요): `POST /api/ocr/snapshot` → Gemini. 실패(401/429/502/503, 404·비JSON, 네트워크)는 안내와 함께 로컬로 자동 폴백
- 자동 입력된 필드는 주황 테두리 + "자동 입력됨 — 숫자 확인" 배지, 직접 수정하면 강조 해제. 직접 수정한 칸은 재분석 시에도 유지. 사진 제거 시 처음 값 복원. 경험치 차이는 소수점 셋째 자리까지 보존

### 3.3 통계 대시보드
- **탭:** `전체`(사냥 + 보스, 기본) / `사냥` / `보스`. 상단의 `기록 추가`는 사냥 기록과 보스 기록 중에서 고른다.
- **공통 필터:** 기간(`이번 달` / `지난달` / `전체`)과 캐릭터 카드(`전체 캐릭터` / 특정 캐릭터). 세 탭과 기록 리스트가 같은 필터를 공유하고, 카드의 금액은 보고 있는 탭의 수익이다. 캐릭터 카드를 누르면 새 기록의 기본 캐릭터도 바뀐다.

#### 전체 탭
- **총수익:** 순메소·조각·보스 결정 비중과 지난달 같은 기간 대비 증감. 보스 기록을 불러오지 못하면 증감을 숨기고 안내한다.
- **핵심 숫자 (4개):** 사냥 수익, 보스 수익, 사냥 시간, 잡은 보스
- **이번 달 목표:** 계정마다 목표 금액 하나. 필터와 상관없이 모든 캐릭터의 이번 달 사냥 + 보스 수익으로 달성률과 오늘을 포함한 남은 날의 하루 몫을 보여준다.
- **날짜별 수익**(보스 포함), **캐릭터별 수익**, **최근 기록**(사냥 기록과 하루치 보스 기록)

#### 사냥 탭
- **사냥 수익:** 순메소와 조각 환산 비중. `이번 달`에서는 지난달 1일부터 같은 날짜까지의 수익과 비교한다.
- **핵심 숫자 (4개):** 평균 시급, 솔 에르다 조각, 시간당 경험치, 사냥 시간
  - 평균은 모두 **가중 평균**(총량 ÷ 총시간)이다: $\text{평균 시급} = \frac{\sum \text{총 실질 수익}}{\sum \text{소요 시간(분)} / 60}$
  - 경험치는 레벨마다 1%의 크기가 달라 한 캐릭터로만 계산하며, 경험치를 적지 않은 기록은 뺀다.
- **날짜별 수익:** 순메소와 조각 환산을 쌓은 막대와 사냥 시간 막대를 따로 그린다. 전체 기간이 62일을 넘으면 월별로 묶는다.
- **사냥터 순위:** 시간당 총수익·조각·경험치 기준 상위 10곳
- **재획 잔디:** 사용자 로컬 날짜 기준 하루 사냥 시간을 4단계로 표시 (0분 / 1~59분 / 60~119분 / 120분 이상)
- **인생 재획:** 고른 캐릭터의 전체 기간 최고 시급, 하루 최고 수익, 시간당 최다 조각, 최장 연속 사냥일. 새 기록이 앞의 세 기록을 넘기면 저장할 때 신기록으로 알린다. 저장할 때는 모든 캐릭터의 기록과 비교하고 첫 기록은 제외한다. 하루 최고 수익은 다른 날의 최고 기록을 처음 넘을 때만 알린다.
- **메획·아획별 효율:** 메획/아획 조합별 시간당 순메소와 조각
- **기록 리스트:** 최신순 테이블, 사냥터 필터, 수정/삭제, 최고 시급·시간당 최다 조각 기록에 `신기록` 배지

#### 보스 탭
- **보스 수익:** 내 몫의 합. 이번 주 결정 수를 주간 판매 한도 90개와 비교한다 (모든 캐릭터 합계).
- **핵심 숫자 (4개):** 이번 주 보스 수익, 남은 보스, 잡은 보스, 가장 비싼 내 몫
- **보스 체크:** 캐릭터마다 잡을 보스와 난이도를 골라두고(`boss_plans`) 매주 체크한다. 파티 인원(1~6)은 기억한다. 주간 보스는 목요일 0시, 월간 보스는 매월 1일에 새로 시작한다. 체크를 풀면 기록을 지운다.
- $\text{내 몫} = \lfloor \text{결정 가격} \div \text{파티 인원} \rfloor$. 체크할 때의 가격을 기록에 저장한다.
- **결정 가격:** 앱의 기본 가격표를 쓰고, 설정에서 고친 값(`boss_prices`)이 있으면 그 값을 쓴다. 가격을 모르는 보스는 가격을 입력해야 체크할 수 있다.
- **주별 보스 수익**(최근 8주), **보스별 수익**(상위 8개), **보스 기록** 리스트(삭제 가능)
- **게임 아이콘:** 보스·메소·조각·경험치·결정 이미지는 Supabase 비공개 보관함에서 로그인 후 불러온다. 이미지가 없으면 보스는 첫 글자로 보여준다. 이미지는 공개 저장소에 넣지 않는다.
- 넥슨 API로 처치한 보스를 불러오는 기능은 API 키를 연결한 뒤에 추가한다.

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
  favorite_grounds TEXT[] DEFAULT ARRAY['아르테리아', '카르시온', '오디움', '도원경', '탈라하트'],
  doping_alert_interval_min INT NOT NULL DEFAULT 30, -- 사용하지 않음 (타이머 제거 전 설정)
  sound_enabled BOOLEAN NOT NULL DEFAULT true,       -- 사용하지 않음 (타이머 제거 전 설정)
  monthly_meso_goal BIGINT CHECK (monthly_meso_goal BETWEEN 1 AND 9007199254740991),
  boss_prices JSONB NOT NULL DEFAULT '{}'::jsonb,    -- 고친 결정 가격 {"하드 스우": 가격}
  boss_plans JSONB NOT NULL DEFAULT '{}'::jsonb      -- 캐릭터별 잡을 보스 {캐릭터 id: [...]}
);

-- 4. 보스 처치 기록 (한 캐릭터가 같은 보스를 한 주기에 한 번만)
CREATE TABLE boss_clears (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  character_id UUID REFERENCES characters(id) ON DELETE SET NULL,
  boss_name TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  crystal_price BIGINT NOT NULL,
  party_size INT NOT NULL CHECK (party_size BETWEEN 1 AND 6),
  cleared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  period_start DATE NOT NULL,                        -- 주간은 목요일, 월간은 1일
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (user_id, character_id, boss_name, period_start)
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
    │   ├── bosses.ts           # 보스 목록·결정 가격, 내 몫·체크 목록 계산
    │   ├── format.ts           # 억/만 단위 메소 포맷터·파서 및 수익 계산
    │   ├── huntScreenOcr.ts    # 시작·끝 스샷 → 메소·조각·경험치·레벨 인식, 차이 계산
    │   ├── mapleHudFont.ts     # 경험치 바·조각 창 고정 픽셀 폰트 견본 비교
    │   └── stats.ts            # 대시보드 통계 계산
    ├── services/
    │   ├── storage.ts          # LocalStorage 저장소 (추후 Supabase 교체용 인터페이스)
    │   └── nexonApi.ts         # 프록시 호출 및 로컬 Mock 폴백 클라이언트
    └── components/
        ├── AuthGate.tsx        # 로그인 전 앱 차단
        ├── LoginScreen.tsx     # 로그인 화면, Supabase 설정 안내
        ├── CharacterHeader.tsx # 캐릭터 검색 및 프로필 카드
        ├── LogFormModal.tsx    # 재획 기록 입력 모달
        ├── HuntScreenshotPanel.tsx # 시작·끝 스샷 업로드·자동 입력 패널
        ├── SettingsModal.tsx   # 조각 단가, 보스 결정 가격, 즐겨찾기 설정 모달
        ├── ToastContainer.tsx  # 저장/안내/오류 토스트 알림
        ├── DashboardParts.tsx  # 세 탭이 함께 쓰는 필터, 카드, 차트
        ├── TotalDashboard.tsx  # 전체 탭
        ├── HuntingDashboard.tsx # 사냥 탭: 사냥터 순위, 잔디, 최고 기록
        ├── BossDashboard.tsx   # 보스 탭: 요약, 주별·보스별 수익, 기록
        ├── BossChecklist.tsx   # 이번 주 보스 체크
        ├── BossPlanModal.tsx   # 잡을 보스 고르기
        ├── GoalCard.tsx        # 이번 달 목표
        └── LogHistoryTable.tsx # 재획 기록 내역 테이블
```