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
import { generateId, localPrefs, repository, sortLogsDesc, type MapleLogRepository } from '../services/storage';
import { isSameLocalMonth } from '../utils/format';

/* ------------------------------------------------------------------ */
/* Context 값 정의                                                      */
/* ------------------------------------------------------------------ */

interface MapleLogContextValue {
  ready: boolean;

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

  settings: UserSettings;
  updateSettings: (patch: UserSettingsUpdate) => Promise<UserSettings>;

  filter: DashboardFilter;
  setFilter: (patch: Partial<DashboardFilter>) => void;

  toasts: Toast[];
  pushToast: (toast: ToastInput) => string;
  dismissToast: (id: string) => void;

  logForm: LogFormState | null;
  openLogForm: (req?: LogFormRequest) => void;
  closeLogForm: () => void;

  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
}

const MapleLogContext = createContext<MapleLogContextValue | null>(null);

const DEFAULT_TOAST_DURATION = 5000;

/* ------------------------------------------------------------------ */
/* Provider                                                            */
/* ------------------------------------------------------------------ */

export function MapleLogProvider({
  children,
  repo = repository,
}: {
  children: ReactNode;
  /** 테스트·Phase 2 교체용 주입 지점 */
  repo?: MapleLogRepository;
}) {
  const [ready, setReady] = useState(false);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [logs, setLogs] = useState<HuntingLog[]>([]);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [selectedCharacterId, setSelectedCharacterId] = useState<UUID | null>(
    () => localPrefs.getUi().selectedCharacterId,
  );
  const [filter, setFilterState] = useState<DashboardFilter>({ period: 'month', characterId: null });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [logForm, setLogForm] = useState<LogFormState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  /* ---- 초기 로드 ---- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [c, l, s] = await Promise.all([repo.getCharacters(), repo.getLogs(), repo.getSettings()]);
        if (cancelled) return;
        setCharacters(c);
        setLogs(l);
        setSettings(s);
        setSelectedCharacterId((prev) => (prev && c.some((x) => x.id === prev) ? prev : (c[0]?.id ?? null)));
      } catch (err) {
        console.error('[MapleLog] 데이터 로드 실패', err);
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repo]);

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
  // 호출마다 고유 key → 이미 열린 새 기록 모달도 새 prefill 값으로 리마운트
  const openLogForm = useCallback((req: LogFormRequest = {}) => setLogForm({ ...req, key: generateId() }), []);
  const closeLogForm = useCallback(() => setLogForm(null), []);

  const selectedCharacter = useMemo(
    () => characters.find((c) => c.id === selectedCharacterId) ?? null,
    [characters, selectedCharacterId],
  );

  const value = useMemo<MapleLogContextValue>(
    () => ({
      ready,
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

/** 대시보드 공통 필터(기간 + 캐릭터)가 적용된 기록 (최신순) */
export function useFilteredLogs(): HuntingLog[] {
  const { logs, filter } = useMapleLog();
  return useMemo(() => {
    const now = new Date();
    return logs.filter(
      (l) =>
        (filter.characterId === null || l.character_id === filter.characterId) &&
        (filter.period === 'all' || isSameLocalMonth(l.hunted_at, now)),
    );
  }, [logs, filter]);
}

/** 캐릭터 id → Character 조회 맵 */
export function useCharacterMap(): Map<UUID, Character> {
  const { characters } = useMapleLog();
  return useMemo(() => new Map(characters.map((c) => [c.id, c])), [characters]);
}
