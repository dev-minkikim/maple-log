# MapleLog (Phase 1 MVP)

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

## 배포 (Vercel)

1. Vercel 프로젝트 환경변수에 `NEXON_OPEN_API_KEY` 설정 (`.env.example` 참고)
2. `api/nexon/character.ts`는 Web 표준 핸들러(`export function GET(request)`)라 추가 의존성이 없습니다.

## 구조 메모

| 경로 | 역할 |
| --- | --- |
| `src/types/maple.ts` | `characters` / `hunting_logs` / `user_settings` 스키마와 1:1 대응 (snake_case 그대로) |
| `src/services/storage.ts` | `MapleLogRepository` 인터페이스 + `LocalStorageRepository`. Phase 2에서 Supabase 구현체로 `repository` export만 교체 |
| `src/context/MapleLogContext.tsx` | 전역 상태 (Context + `useMapleLog` / `useFilteredLogs` 훅) |
| `src/hooks/useJaehoekTimer.ts` | `Date.now()` 기반 상태 머신 타이머, localStorage 영속화, 도핑 회차(`lastAlertStep`) 관리 |
| `api/nexon/character.ts` | 넥슨 Open API 프록시 (400 / 429 / 502 규격) |

- Mock 여부는 DB 컬럼을 늘리지 않도록 `ocid`의 `mock-` 접두사로 판별합니다.
- 타이머·선택 캐릭터는 기기 로컬 상태라 저장소 인터페이스 밖(`localPrefs`)에서 관리합니다.
