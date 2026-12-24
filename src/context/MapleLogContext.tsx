import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_SETTINGS,
  type BossClear,
  type BossClearInsert,
  type BossClearUpdate,
  type Character,
  type CharacterInsert,
  type DashboardFilter,
  type HuntingLog,
  type HuntingLogInsert,
  type HuntingLogUpdate,
  type LogFormRequest,
  type LogFormState,
  type Toast,
  type ToastInput,
  type UserSettings,
  type UserSettingsUpdate,
  type UUID,
} from '../types/maple';
import { generateId, localPrefs, localRepository, sortLogsDesc, type MapleLogRepository } from '../services/storage';
import { importGuestData, type GuestImportResult } from '../services/migration';
import { isInPeriod, logsInPeriod } from '../utils/stats';

export type StorageMode = 'guest' | 'cloud';

/* ------------------------------------------------------------------ */
/* Context 값 정의                                                      */
/* ------------------------------------------------------------------ */

interface MapleLogContextValue {
  ready: boolean;
  /** guest = localStorage, cloud = Supabase */
  storageMode: StorageMode;
  /** 데이터 로드 실패 메시지 (DB 미구성·네트워크 오류 등) */
  loadError: string | null;
  reload: () => Promise<void>;
  /** 게스트 데이터를 현재(클라우드) 저장소로 이전 */
  importGuestData: () => Promise<GuestImportResult>;

  characters: Character[];
  selectedCharacterId: UUID | null;
  selectedCharacter: Character | null;
  selectCharacter: (id: UUID | null) => void;
  saveCharacter: (input: CharacterInsert) => Promise<Character>;
  removeCharacter: (id: UUID) => Promise<void>;

  logs: HuntingLog[];
  createLog: (input: HuntingLogInsert) => Promise<HuntingLog>;
  updateLog: (id: UUID, patch: HuntingLogUpdate) => Promise<HuntingLog>;
  deleteLog: (id: UUID) => Promise<void>;

  /** 보스 처치 기록 (최신순) */
  bossClears: BossClear[];
  /** 보스 기록만 불러오지 못한 이유. 사냥 기록은 그대로 쓸 수 있다 */
  bossError: string | null;
  createBossClear: (input: BossClearInsert) => Promise<BossClear>;
  updateBossClear: (id: UUID, patch: BossClearUpdate) => Promise<BossClear>;
  deleteBossClear: (id: UUID) => Promise<void>;

  settings: UserSettings;
  updateSettings: (patch: UserSettingsUpdate) => Promise<UserSettings>;

  filter: DashboardFilter;
  setFilter: (patch: Partial<DashboardFilter>) => void;

  toasts: Toast[];
  pushToast: (toast: ToastInput) => string;
  dismissToast: (id: string) => void;

  logForm: LogFormState | null;
  openLogForm: (req?: LogFormRequest) => void;
  closeLogForm: (key: string) => void;

  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
}

const MapleLogContext = createContext<MapleLogContextValue | null>(null);

const DEFAULT_TOAST_DURATION = 5000;

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
const sortClearsDesc = (clears: BossClear[]) =>
  [...clears].sort((a, b) => Date.parse(b.cleared_at) - Date.parse(a.cleared_at));

/* ------------------------------------------------------------------ */
/* Provider                                                            */
/* ------------------------------------------------------------------ */

export function MapleLogProvider({
  children,
  repo = localRepository,
}: {
  children: ReactNode;
  /** 저장소 주입 지점: 게스트(localRepository) 또는 로그인 시 SupabaseRepository */
  repo?: MapleLogRepository;
}) {
  const storageMode: StorageMode = repo === localRepository ? 'guest' : 'cloud';
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [logs, setLogs] = useState<HuntingLog[]>([]);
  const [bossClears, setBossClears] = useState<BossClear[]>([]);
  const [bossError, setBossError] = useState<string | null>(null);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [selectedCharacterId, setSelectedCharacterId] = useState<UUID | null>(
    () => localPrefs.getUi().selectedCharacterId,
  );
  const [filter, setFilterState] = useState<DashboardFilter>({ period: 'month', characterId: null });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [logForm, setLogForm] = useState<LogFormState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  /* ---- 로드 ---- */
  const loadSeq = useRef(0);
  const reload = useCallback(async () => {
    const seq = ++loadSeq.current; // 늦게 도착한 이전 요청 결과 무시
    try {
      const [c, l, s, boss] = await Promise.all([
        repo.getCharacters(),
        repo.getLogs(),
        repo.getSettings(),
        // 보스 테이블이 없는 DB에서도 사냥 기록은 쓸 수 있도록 오류를 따로 다룬다
        repo.getBossClears().then(
          (rows) => ({ rows, error: null }),
          (err: unknown) => ({ rows: [], error: errorMessage(err) }),
        ),
      ]);
      if (seq !== loadSeq.current) return;
      setCharacters(c);
      setLogs(l);
      setSettings(s);
      setBossClears(sortClearsDesc(boss.rows));
      setBossError(boss.error);
      setLoadError(null);
      setSelectedCharacterId((prev) => (prev && c.some((x) => x.id === prev) ? prev : (c[0]?.id ?? null)));
    } catch (err) {
      console.error('[MapleLog] 데이터 로드 실패', err);
      if (seq === loadSeq.current) setLoadError(errorMessage(err));
    } finally {
      if (seq === loadSeq.current) setReady(true);
    }
  }, [repo]);

  useEffect(() => {
    void reload();
    return () => {
      loadSeq.current++; // 언마운트·저장소 교체 시 진행 중 결과 폐기
    };
  }, [reload]);

  const importGuest = useCallback(async () => {
    if (repo === localRepository) throw new Error('로그인 후에 가져올 수 있어요.');
    const result = await importGuestData(localRepository, repo);
    await reload();
    return result;
  }, [repo, reload]);

  useEffect(() => {
    if (ready) localPrefs.setUi({ selectedCharacterId });
  }, [ready, selectedCharacterId]);

  /* ---- 토스트 ---- */
  const toastTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = toastTimers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimers.current.delete(id);
    }
  }, []);

  const pushToast = useCallback(
    (input: ToastInput) => {
      const toast: Toast = { ...input, id: generateId(), durationMs: input.durationMs ?? DEFAULT_TOAST_DURATION };
      setToasts((prev) => [...prev.slice(-4), toast]);
      if (toast.durationMs > 0) {
        toastTimers.current.set(
          toast.id,
          setTimeout(() => dismissToast(toast.id), toast.durationMs),
        );
      }
      return toast.id;
    },
    [dismissToast],
  );

  useEffect(() => {
    const timers = toastTimers.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  /* ---- 캐릭터 ---- */
  const charactersRef = useRef(characters);
  charactersRef.current = characters;

  const selectCharacter = useCallback((id: UUID | null) => setSelectedCharacterId(id), []);

  const saveCharacter = useCallback(
    async (input: CharacterInsert) => {
      const saved = await repo.upsertCharacter(input);
      setCharacters((prev) => [saved, ...prev.filter((c) => c.id !== saved.id)]);
      setSelectedCharacterId(saved.id);
      return saved;
    },
    [repo],
  );

  const removeCharacter = useCallback(
    async (id: UUID) => {
      await repo.deleteCharacter(id);
      const remaining = charactersRef.current.filter((c) => c.id !== id);
      setCharacters((prev) => prev.filter((c) => c.id !== id));
      setSelectedCharacterId((sel) => (sel === id ? (remaining[0]?.id ?? null) : sel));
      setLogs((prev) => prev.map((l) => (l.character_id === id ? { ...l, character_id: null } : l)));
      setBossClears((prev) => prev.map((c) => (c.character_id === id ? { ...c, character_id: null } : c)));
      setFilterState((f) => (f.characterId === id ? { ...f, characterId: null } : f));
    },
    [repo],
  );

  /* ---- 기록 ---- */
  const createLog = useCallback(
    async (input: HuntingLogInsert) => {
      const log = await repo.createLog(input);
      setLogs((prev) => sortLogsDesc([log, ...prev]));
      return log;
    },
    [repo],
  );

  const updateLog = useCallback(
    async (id: UUID, patch: HuntingLogUpdate) => {
      const log = await repo.updateLog(id, patch);
      setLogs((prev) => sortLogsDesc(prev.map((l) => (l.id === id ? log : l))));
      return log;
    },
    [repo],
  );

  const deleteLog = useCallback(
    async (id: UUID) => {
      await repo.deleteLog(id);
      setLogs((prev) => prev.filter((l) => l.id !== id));
    },
    [repo],
  );

  /* ---- 보스 기록 ---- */
  const createBossClear = useCallback(
    async (input: BossClearInsert) => {
      const clear = await repo.createBossClear(input);
      setBossClears((prev) => sortClearsDesc([clear, ...prev]));
      return clear;
    },
    [repo],
  );

  const updateBossClear = useCallback(
    async (id: UUID, patch: BossClearUpdate) => {
      const clear = await repo.updateBossClear(id, patch);
      setBossClears((prev) => prev.map((c) => (c.id === id ? clear : c)));
      return clear;
    },
    [repo],
  );

  const deleteBossClear = useCallback(
    async (id: UUID) => {
      await repo.deleteBossClear(id);
      setBossClears((prev) => prev.filter((c) => c.id !== id));
    },
    [repo],
  );

  /* ---- 설정 ---- */
  const updateSettings = useCallback(
    async (patch: UserSettingsUpdate) => {
      const next = await repo.updateSettings(patch);
      setSettings(next);
      return next;
    },
    [repo],
  );

  /* ---- 필터 / 모달 ---- */
  const setFilter = useCallback((patch: Partial<DashboardFilter>) => setFilterState((f) => ({ ...f, ...patch })), []);
  // 토스트 등에서 새 요청이 와도 작성·저장 중인 폼을 교체하지 않는다.
  const activeFormKey = useRef<string | null>(null);
  const openLogForm = useCallback((req: LogFormRequest = {}) => {
    if (activeFormKey.current !== null) {
      pushToast({ kind: 'info', title: '이미 기록 작성 창이 열려 있어요', message: '현재 기록을 저장하거나 닫은 뒤 다시 시도해주세요.' });
      return;
    }
    const key = generateId();
    activeFormKey.current = key;
    // 지난 저장·안내 알림이 새 기록 창을 가리지 않도록 정리한다. 오류 알림은 남긴다.
    setToasts((prev) => prev.filter((t) => t.kind !== 'success' && t.kind !== 'info'));
    setLogForm({ ...req, key });
  }, [pushToast]);
  const closeLogForm = useCallback((key: string) => {
    if (activeFormKey.current !== key) return;
    activeFormKey.current = null;
    setLogForm(null);
  }, []);

  const selectedCharacter = useMemo(
    () => characters.find((c) => c.id === selectedCharacterId) ?? null,
    [characters, selectedCharacterId],
  );

  const value = useMemo<MapleLogContextValue>(
    () => ({
      ready,
      storageMode,
      loadError,
      reload,
      importGuestData: importGuest,
      characters,
      selectedCharacterId,
      selectedCharacter,
      selectCharacter,
      saveCharacter,
      removeCharacter,
      logs,
      createLog,
      updateLog,
      deleteLog,
      bossClears,
      bossError,
      createBossClear,
      updateBossClear,
      deleteBossClear,
      settings,
      updateSettings,
      filter,
      setFilter,
      toasts,
      pushToast,
      dismissToast,
      logForm,
      openLogForm,
      closeLogForm,
      settingsOpen,
      setSettingsOpen,
    }),
    [
      ready,
      storageMode,
      loadError,
      reload,
      importGuest,
      characters,
      selectedCharacterId,
      selectedCharacter,
      selectCharacter,
      saveCharacter,
      removeCharacter,
      logs,
      createLog,
      updateLog,
      deleteLog,
      bossClears,
      bossError,
      createBossClear,
      updateBossClear,
      deleteBossClear,
      settings,
      updateSettings,
      filter,
      setFilter,
      toasts,
      pushToast,
      dismissToast,
      logForm,
      openLogForm,
      closeLogForm,
      settingsOpen,
    ],
  );

  return <MapleLogContext.Provider value={value}>{children}</MapleLogContext.Provider>;
}

/* ------------------------------------------------------------------ */
/* Hooks                                                               */
/* ------------------------------------------------------------------ */

export function useMapleLog(): MapleLogContextValue {
  const ctx = useContext(MapleLogContext);
  if (!ctx) throw new Error('useMapleLog은 MapleLogProvider 안에서 사용해야 합니다.');
  return ctx;
}

/** 캐릭터 필터만 적용된 전체 기간 기록 (최신순) */
export function useCharacterLogs(): HuntingLog[] {
  const { logs, filter } = useMapleLog();
  return useMemo(
    () => (filter.characterId === null ? logs : logs.filter((l) => l.character_id === filter.characterId)),
    [logs, filter.characterId],
  );
}

/** 대시보드 공통 필터(기간 + 캐릭터)가 적용된 기록 (최신순) */
export function useFilteredLogs(): HuntingLog[] {
  const { filter } = useMapleLog();
  const logs = useCharacterLogs();
  return useMemo(() => logsInPeriod(logs, filter.period, new Date()), [logs, filter.period]);
}

/** 캐릭터 필터만 적용된 전체 기간 보스 기록 (최신순) */
export function useCharacterClears(): BossClear[] {
  const { bossClears, filter } = useMapleLog();
  return useMemo(
    () => (filter.characterId === null ? bossClears : bossClears.filter((c) => c.character_id === filter.characterId)),
    [bossClears, filter.characterId],
  );
}

/** 대시보드 공통 필터(기간 + 캐릭터)가 적용된 보스 기록 (최신순) */
export function useFilteredClears(): BossClear[] {
  const { filter } = useMapleLog();
  const clears = useCharacterClears();
  return useMemo(() => {
    const now = new Date();
    return clears.filter((c) => isInPeriod(c.cleared_at, filter.period, now));
  }, [clears, filter.period]);
}

/** 캐릭터 id → Character 조회 맵 */
export function useCharacterMap(): Map<UUID, Character> {
  const { characters } = useMapleLog();
  return useMemo(() => new Map(characters.map((c) => [c.id, c])), [characters]);
}
