import { Gem, MapPin, Plus, Settings, Swords, Trash2, X } from 'lucide-react';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useMapleLog } from '../context/MapleLogContext';
import { BOSSES, bossKey } from '../utils/bosses';
import { formatIntegerInput, formatMeso, parseNumberInput } from '../utils/format';
import Modal from './Modal';

const KNOWN_WORLDS = [
  '스카니아', '베라', '루나', '제니스', '크로아', '유니온', '엘리시움', '이노시스',
  '레드', '오로라', '아케인', '노바', '에오스', '핼리오스', '챌린저스', '리부트',
];

const CRYSTALS = BOSSES.flatMap((b) =>
  b.difficulties.map(([difficulty, price]) => ({ key: bossKey(b.name, difficulty), price })),
);

interface WorldRow {
  key: number;
  world: string;
  price: string;
}

function SectionTitle({ icon, title, desc }: { icon: ReactNode; title: string; desc?: string }) {
  return (
    <div className="mb-3">
      <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
        {icon}
        {title}
      </h3>
      {desc && <p className="mt-0.5 text-xs text-slate-500">{desc}</p>}
    </div>
  );
}

export default function SettingsModal() {
  const { ready, loadError, settings, characters, updateSettings, setSettingsOpen, pushToast } = useMapleLog();
  const blocked = !ready || Boolean(loadError);
  const close = () => setSettingsOpen(false);

  const [defaultPrice, setDefaultPrice] = useState(formatIntegerInput(String(settings.default_fragment_price)));
  const [worldRows, setWorldRows] = useState<WorldRow[]>(() =>
    Object.entries(settings.world_fragment_prices).map(([world, price], i) => ({
      key: i,
      world,
      price: formatIntegerInput(String(price)),
    })),
  );
  const [favorites, setFavorites] = useState<string[]>(settings.favorite_grounds);
  const [bossPrices, setBossPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      CRYSTALS.map(({ key, price }) => [key, formatIntegerInput(String(settings.boss_prices[key] ?? price ?? ''))]),
    ),
  );
  const [newGround, setNewGround] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const worldOptions = useMemo(() => {
    const set = new Set([...characters.map((c) => c.world_name), ...KNOWN_WORLDS]);
    return [...set];
  }, [characters]);

  const addWorldRow = () => {
    const used = new Set(worldRows.map((r) => r.world));
    const suggestion = characters.map((c) => c.world_name).find((w) => !used.has(w)) ?? '';
    setWorldRows((rows) => [...rows, { key: Date.now(), world: suggestion, price: '' }]);
  };

  const addGround = (e?: FormEvent) => {
    e?.preventDefault();
    const g = newGround.trim();
    if (!g) return;
    if (!favorites.includes(g)) setFavorites((f) => [...f, g]);
    setNewGround('');
  };

  const onSave = async () => {
    if (blocked || saving) return;
    setError(null);
    const dp = parseNumberInput(defaultPrice);
    if (dp === null || !Number.isSafeInteger(dp) || dp <= 0) return setError('기본 조각 단가를 입력해주세요.');

    const worldPrices: Record<string, number> = {};
    for (const row of worldRows) {
      const w = row.world.trim();
      const p = parseNumberInput(row.price);
      if (!w && p === null) continue;
      if (!w) return setError('월드 이름이 비어 있는 단가가 있어요.');
      if (p === null || !Number.isSafeInteger(p) || p <= 0) return setError(`${w} 월드 단가를 확인해주세요.`);
      if (worldPrices[w] !== undefined) return setError(`${w} 월드가 중복되었어요.`);
      worldPrices[w] = Math.round(p);
    }

    // 기본 가격과 다른 값만 저장한다. 비우면 기본 가격으로 돌아간다
    const bossOverrides: Record<string, number> = {};
    for (const { key, price } of CRYSTALS) {
      const p = parseNumberInput(bossPrices[key]);
      if (p === null || p === price) continue;
      if (!Number.isSafeInteger(p) || p <= 0) return setError(`${key} 결정 가격을 확인해주세요.`);
      bossOverrides[key] = p;
    }
    const pricesChanged = CRYSTALS.some(({ key }) => bossOverrides[key] !== settings.boss_prices[key]);

    setSaving(true);
    try {
      await updateSettings({
        default_fragment_price: Math.round(dp),
        world_fragment_prices: worldPrices,
        favorite_grounds: favorites,
        ...(pricesChanged && { boss_prices: bossOverrides }),
      });
      pushToast({ kind: 'success', title: '설정을 저장했어요' });
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={close}
      title="설정"
      icon={<Settings className="size-5 text-maple-orange" aria-hidden />}
      footer={
        <>
          {error && <p className="mr-auto text-xs text-rose-700">{error}</p>}
          <button type="button" className="btn-ghost" onClick={close}>
            취소
          </button>
          <button type="button" className="btn-primary min-w-20" onClick={onSave} disabled={saving || blocked}>
            저장
          </button>
        </>
      }
    >
      <div className="space-y-6">
        {/* 조각 단가 */}
        <section>
          <SectionTitle
            icon={<Gem className="size-4 text-maple-erda" aria-hidden />}
            title="솔 에르다 조각 단가"
            desc="기록 시 선택한 캐릭터의 월드 단가가 우선 적용되고, 없으면 기본 단가를 사용해요."
          />
          <label htmlFor="st-default" className="label">
            기본 단가 (메소)
          </label>
          <input
            id="st-default"
            inputMode="numeric"
            className="input text-right"
            value={defaultPrice}
            onChange={(e) => setDefaultPrice(formatIntegerInput(e.target.value))}
          />
          <p className="mt-1 text-right text-xs text-slate-500">{formatMeso(parseNumberInput(defaultPrice) ?? 0)} 메소</p>

          <div className="mt-3 space-y-2">
            {worldRows.map((row) => (
              <div key={row.key} className="flex items-center gap-2">
                <input
                  aria-label="월드"
                  list="st-worlds"
                  className="input w-32 shrink-0"
                  placeholder="월드"
                  value={row.world}
                  onChange={(e) =>
                    setWorldRows((rows) => rows.map((r) => (r.key === row.key ? { ...r, world: e.target.value } : r)))
                  }
                />
                <input
                  aria-label={`${row.world || '월드'} 단가`}
                  inputMode="numeric"
                  className="input text-right"
                  placeholder="단가"
                  value={row.price}
                  onChange={(e) =>
                    setWorldRows((rows) =>
                      rows.map((r) => (r.key === row.key ? { ...r, price: formatIntegerInput(e.target.value) } : r)),
                    )
                  }
                />
                <button
                  type="button"
                  className="shrink-0 rounded-lg p-2 text-slate-500 hover:bg-rose-500/10 hover:text-rose-700"
                  onClick={() => setWorldRows((rows) => rows.filter((r) => r.key !== row.key))}
                  aria-label={`${row.world || '월드'} 단가 삭제`}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
            <datalist id="st-worlds">
              {worldOptions.map((w) => (
                <option key={w} value={w} />
              ))}
            </datalist>
            <button type="button" className="btn-ghost w-full border-dashed text-xs" onClick={addWorldRow}>
              <Plus className="size-4" aria-hidden /> 월드별 단가 추가
            </button>
          </div>
        </section>

        {/* 보스 결정 가격 */}
        <section>
          <SectionTitle
            icon={<Swords className="size-4 text-chart-boss" aria-hidden />}
            title="보스 결정 가격"
            desc="게임 업데이트로 가격이 바뀌면 여기서 고쳐주세요. 이미 저장한 기록의 가격은 바뀌지 않아요."
          />
          <details className="rounded-lg border border-slate-300">
            <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold text-slate-700 select-none">가격표 열기</summary>
            <div className="space-y-2 border-t border-slate-200 p-3">
              <p className="text-xs text-slate-500">비워두면 기본 가격을 써요.</p>
              {CRYSTALS.map(({ key, price }) => (
                <div key={key} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 break-keep text-slate-700">{key}</span>
                  <input
                    aria-label={`${key} 결정 가격`}
                    inputMode="numeric"
                    className="input w-40 shrink-0 text-right"
                    placeholder={price === null ? '가격 미정' : formatIntegerInput(String(price))}
                    value={bossPrices[key]}
                    onChange={(e) => setBossPrices((p) => ({ ...p, [key]: formatIntegerInput(e.target.value) }))}
                  />
                </div>
              ))}
            </div>
          </details>
        </section>

        {/* 즐겨찾기 사냥터 */}
        <section>
          <SectionTitle
            icon={<MapPin className="size-4 text-maple-orange" aria-hidden />}
            title="자주 가는 사냥터"
            desc="기록 입력 시 빠른 태그 버튼으로 표시돼요."
          />
          <div className="mb-2 flex flex-wrap gap-1.5">
            {favorites.length === 0 && <span className="text-xs text-slate-500">등록된 사냥터가 없어요.</span>}
            {favorites.map((g) => (
              <span key={g} className="chip border-slate-300 bg-slate-50 pr-1 text-slate-700">
                {g}
                <button
                  type="button"
                  onClick={() => setFavorites((f) => f.filter((x) => x !== g))}
                  className="rounded-full p-0.5 text-slate-500 hover:bg-rose-100 hover:text-rose-700"
                  aria-label={`${g} 삭제`}
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              aria-label="사냥터 추가"
              className="input"
              placeholder="사냥터 이름"
              maxLength={40}
              value={newGround}
              onChange={(e) => setNewGround(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) addGround();
              }}
            />
            <button type="button" className="btn-ghost shrink-0" onClick={() => addGround()} disabled={!newGround.trim()}>
              <Plus className="size-4" aria-hidden /> 추가
            </button>
          </div>
        </section>
      </div>
    </Modal>
  );
}
