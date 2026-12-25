import { Globe2, Loader2, RefreshCw, Search, Swords, Trash2, UserRound } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMapleLog } from '../context/MapleLogContext';
import { fetchCharacter, NexonApiError } from '../services/nexonApi';
import { characterInsertFromApi, isMockCharacter, type Character } from '../types/maple';
import { formatMeso } from '../utils/format';

function MockBadge() {
  return (
    <span
      className="rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-amber-800"
      title="넥슨 API 키가 없거나 프록시에 연결할 수 없어 생성된 개발용 Mock 캐릭터입니다."
    >
      Mock
    </span>
  );
}

export function CharacterAvatar({ character, size = 'lg' }: { character: Character; size?: 'sm' | 'lg' }) {
  const [broken, setBroken] = useState(false);
  const cls = size === 'lg' ? 'size-20 sm:size-24' : 'size-10';
  if (character.avatar_url && !broken) {
    // 넥슨 캐릭터 그림은 투명 여백이 넓어서, 캐릭터가 있는 가운데만 확대해 보여준다
    return (
      <div className={`${cls} relative shrink-0 overflow-hidden rounded-xl bg-slate-100`}>
        <img
          src={character.avatar_url}
          alt={`${character.nickname} 아바타`}
          className="absolute top-[-87%] left-[-63%] size-[240%] max-w-none"
          onError={() => setBroken(true)}
        />
      </div>
    );
  }
  return (
    <div className={`${cls} flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-maple-orange/30 to-maple-erda/30`}>
      <UserRound className={size === 'lg' ? 'size-10 text-slate-600' : 'size-5 text-slate-600'} aria-hidden />
    </div>
  );
}

export default function CharacterHeader() {
  const { selectedCharacter, saveCharacter, removeCharacter, pushToast } = useMapleLog();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);
  const busy = loading || refreshing;

  useEffect(() => setConfirmDelete(false), [selectedCharacter?.id]);
  // 모바일(Safari 등)은 버튼 클릭 시 포커스가 잡히지 않아 onBlur가 오지 않으므로 3초 후 자동 해제
  useEffect(() => {
    if (!confirmDelete) return;
    const t = setTimeout(() => setConfirmDelete(false), 3000);
    return () => clearTimeout(t);
  }, [confirmDelete]);

  const lookup = async (name: string, expectedOcid?: string) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const res = await fetchCharacter(name, ac.signal, expectedOcid);
    const saved = await saveCharacter(characterInsertFromApi(res));
    return { saved, isMock: res.isMock };
  };

  const handleError = (err: unknown) => {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    pushToast({
      kind: 'error',
      title: '캐릭터 조회 실패',
      message: err instanceof NexonApiError || err instanceof Error ? err.message : '알 수 없는 오류가 발생했습니다.',
    });
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const name = query.trim();
    if (!name || busy) return;
    setLoading(true);
    try {
      const { saved, isMock } = await lookup(name);
      setQuery('');
      pushToast({
        kind: isMock ? 'info' : 'success',
        title: `${saved.nickname} 캐릭터를 불러왔어요`,
        message: isMock ? 'API 프록시를 사용할 수 없어 Mock 데이터로 등록했습니다.' : `${saved.world_name} · Lv.${saved.level}`,
      });
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  };

  const onRefresh = async () => {
    if (!selectedCharacter || busy) return;
    setRefreshing(true);
    try {
      await lookup(selectedCharacter.nickname, selectedCharacter.ocid);
      pushToast({ kind: 'success', title: '캐릭터 정보를 갱신했어요' });
    } catch (err) {
      handleError(err);
    } finally {
      setRefreshing(false);
    }
  };

  const onDelete = async () => {
    if (!selectedCharacter) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    const name = selectedCharacter.nickname;
    setConfirmDelete(false);
    try {
      await removeCharacter(selectedCharacter.id);
      pushToast({ kind: 'info', title: `${name} 캐릭터를 삭제했어요`, message: '기존 기록은 "캐릭터 미지정"으로 유지됩니다.' });
    } catch (err) {
      pushToast({ kind: 'error', title: '캐릭터 삭제 실패', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const c = selectedCharacter;

  return (
    <section className="card p-4 sm:p-5" aria-label="캐릭터">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
        {/* 프로필 */}
        <div className="flex min-w-0 flex-1 items-center gap-4">
          {c ? (
            <>
              {/* key: 캐릭터·이미지가 바뀌면 리마운트해 이전 이미지의 broken 상태를 초기화 */}
              <CharacterAvatar key={c.avatar_url ?? c.id} character={c} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-xl font-bold text-slate-900">{c.nickname}</h2>
                  {isMockCharacter(c) && <MockBadge />}
                </div>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-slate-500">
                  <span className="font-semibold text-orange-700">Lv.{c.level}</span>
                  <span>{c.job_class}</span>
                  <span className="inline-flex items-center gap-1">
                    <Globe2 className="size-3.5" aria-hidden />
                    {c.world_name}
                  </span>
                </p>
                <p className="mt-1 inline-flex items-center gap-1 text-sm text-slate-600">
                  <Swords className="size-3.5 text-maple-erda" aria-hidden />
                  전투력 <span className="font-semibold text-slate-800">{formatMeso(c.combat_power)}</span>
                </p>
              </div>
              <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                <button type="button" className="btn-ghost px-2.5!" onClick={onRefresh} disabled={busy} title="정보 갱신">
                  <RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden />
                  <span className="sr-only">정보 갱신</span>
                </button>
                <button
                  type="button"
                  className={confirmDelete ? 'btn-danger px-2.5! text-xs' : 'btn-ghost px-2.5!'}
                  onClick={onDelete}
                  onBlur={() => setConfirmDelete(false)}
                  title="캐릭터 삭제"
                >
                  <Trash2 className="size-4" aria-hidden />
                  {confirmDelete ? '삭제 확인' : <span className="sr-only">캐릭터 삭제</span>}
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-3 text-slate-500">
              <div className="flex size-14 items-center justify-center rounded-xl bg-slate-100">
                <UserRound className="size-7" aria-hidden />
              </div>
              <div>
                <p className="font-semibold text-slate-700">등록된 캐릭터가 없어요</p>
                <p className="text-sm">닉네임을 검색해 캐릭터를 등록하세요.</p>
              </div>
            </div>
          )}
        </div>

        {/* 검색 */}
        <form onSubmit={onSubmit} className="flex w-full gap-2 lg:w-80" role="search">
          <label htmlFor="character-search" className="sr-only">
            캐릭터 닉네임
          </label>
          <input
            id="character-search"
            className="input"
            placeholder="캐릭터 닉네임 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={12}
            autoComplete="off"
          />
          <button type="submit" className="btn-primary shrink-0" disabled={busy || !query.trim()}>
            {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Search className="size-4" aria-hidden />}
            검색
          </button>
        </form>
      </div>
    </section>
  );
}
