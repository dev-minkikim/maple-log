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

---

## 2. 기술 스택 및 제약사항
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS
- **UI/차트:** `lucide-react` (아이콘), `recharts` (사냥터 효율 차트)
- **Backend Proxy:** Vercel Serverless Functions (`/api/nexon/character.ts`)
- **Database (Phase 2):** Supabase (PostgreSQL)
- **제약사항:** 상태 관리는 React Context + Custom Hook만 사용하며, 불필요한 외부 상태 관리·UI 프레임워크는 임의로 추가하지 않음

---

## 3. 핵심 기능 명세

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
- **종료 연동:** 타이머 완료 또는 수동 종료 시 `[이 시간으로 재획 기록하기]` 클릭 → 기록 폼의 소요 시간 자동 입력

### 3.2 재획 기록 & 실질 수익 자동 계산
- **입력 항목:** 캐릭터 선택, 사냥터명(자주 가는 사냥터 빠른 태그 버튼), 소요 시간(분), 순메소, 솔 에르다 조각 개수, 경험치 증가량(`%`, 선택), 메획/아획(%), 한 줄 메모
- **시세 반영 로직:**
  - 설정에서 기본 조각 단가(`default_fragment_price`, 예: 10,000,000 메소) 및 서버(월드)별 조각 단가(`world_fragment_prices`) 지정 가능 (선택 캐릭터의 월드 단가 우선 적용, 미설정 시 기본 단가 폴백)
  - 각 기록 저장 시점의 `fragment_unit_price`를 함께 스냅샷 저장해 추후 시세가 변해도 과거 수익이 왜곡되지 않도록 처리
  - $\text{총 실질 수익} = \text{순메소} + (\text{조각 개수} \times \text{기록 당시 조각 단가})$
  - $\text{시간당 수익(시급)} = \frac{\text{총 실질 수익}}{\text{소요 시간} / 60}$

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
     - `400`: 닉네임 누락 또는 존재하지 않는 캐릭터
     - `429`: 넥슨 API 호출 한도 초과
     - `502`: 넥슨 API 응답 오류
3. **로컬 개발 폴백 (`src/services/nexonApi.ts`):**
   - 일반 `vite dev` 환경 등 서버리스 프록시가 없는 상태에서 호출 실패(404/네트워크 오류) 시 로컬 Mock 캐릭터(`isMock: true`)로 자동 폴백하며, UI에 `Mock` 배지를 표시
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

-- 2. 재획 기록 로그
CREATE TABLE hunting_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  character_id UUID REFERENCES characters(id) ON DELETE SET NULL,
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

-- 3. 유저 기본 설정
CREATE TABLE user_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  default_fragment_price BIGINT NOT NULL DEFAULT 10000000,
  world_fragment_prices JSONB NOT NULL DEFAULT '{}'::jsonb,
  favorite_grounds TEXT[] DEFAULT ARRAY['아르테리아', '카르시온', '오디움', '도원경'],
  doping_alert_interval_min INT NOT NULL DEFAULT 30,
  sound_enabled BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX idx_hunting_logs_user_date ON hunting_logs(user_id, hunted_at DESC);
```

- **보안 정책 (Phase 2):** 모든 테이블에 Supabase RLS(Row Level Security)를 활성화하고 `auth.uid() = user_id` 조건으로 본인 데이터만 조회·수정·삭제할 수 있도록 제한한다.

---

## 5. 폴더 구조

```text
maple-log/
├── spec.md
├── api/
│   └── nexon/
│       └── character.ts        # Vercel Serverless API 프록시
└── src/
    ├── types/maple.ts          # 도메인 타입 (DB 스키마와 1:1 매핑)
    ├── context/
    │   └── MapleLogContext.tsx # 전역 상태 및 저장소 연동 컨텍스트
    ├── utils/
    │   ├── format.ts           # 억/만 단위 메소 포맷터 및 수익 계산
    │   └── sound.ts            # Web Audio API 도핑 알림음
    ├── services/
    │   ├── storage.ts          # LocalStorage 저장소 (추후 Supabase 교체용 인터페이스)
    │   └── nexonApi.ts         # 프록시 호출 및 로컬 Mock 폴백 클라이언트
    ├── hooks/
    │   └── useJaehoekTimer.ts  # Date.now() 기반 정밀 타이머 훅 (상태 영속화 포함)
    └── components/
        ├── CharacterHeader.tsx # 캐릭터 검색 및 프로필 카드
        ├── TimerPanel.tsx      # 재획 타이머 & 도핑 알림 컨트롤
        ├── LogFormModal.tsx    # 재획 기록 입력 모달
        ├── SettingsModal.tsx   # 서버별/기본 조각 단가, 즐겨찾기, 알림 설정 모달
        ├── ToastContainer.tsx  # 도핑/완료/저장 토스트 알림
        ├── DashboardStats.tsx  # 필터, KPI 카드, 잔디 히트맵, Recharts 차트
        └── LogHistoryTable.tsx # 재획 기록 내역 테이블
```