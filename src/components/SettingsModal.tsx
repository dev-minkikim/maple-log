import { Bell, Gem, MapPin, Plus, Settings, Trash2, Volume2, X } from 'lucide-react';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useMapleLog } from '../context/MapleLogContext';
import { formatIntegerInput, formatMeso, parseNumberInput } from '../utils/format';
import { initAudio, playDopingAlert } from '../utils/sound';
import Modal from './Modal';

const KNOWN_WORLDS = [
  '스카니아', '베라', '루나', '제니스', '크로아', '유니온', '엘리시움', '이노시스',
  '레드', '오로라', '아케인', '노바', '에오스', '핼리오스', '챌린저스', '리부트',
];
const INTERVAL_PRESETS = [15, 20, 30, 60];

interface WorldRow {
  key: number;
  world: string;
  price: string;
}

function SectionTitle({ icon, title, desc }: { icon: ReactNode; title: string; desc?: string }) {
  return (
    <div className="mb-3">
      <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-100">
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
  const [newGround, setNewGround] = useState('');
  const [interval, setIntervalStr] = useState(String(settings.doping_alert_interval_min));
  const [soundEnabled, setSoundEnabled] = useState(settings.sound_enabled);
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

    const iv = Number(interval);
    if (!Number.isInteger(iv) || iv < 1 || iv > 240) return setError('도핑 알림 주기는 1~240분 사이 정수여야 해요.');

    setSaving(true);
    try {
      await updateSettings({
        default_fragment_price: Math.round(dp),
        world_fragment_prices: worldPrices,
        favorite_grounds: favorites,
        doping_alert_interval_min: iv,
        sound_enabled: soundEnabled,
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
          {error && <p className="mr-auto text-xs text-rose-400">{error}</p>}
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
                  className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-rose-500/10 hover:text-rose-400"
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
              <span key={g} className="chip border-slate-600/60 bg-slate-800/60 pr-1 text-slate-200">
                {g}
                <button
                  type="button"
                  onClick={() => setFavorites((f) => f.filter((x) => x !== g))}
                  className="rounded-full p-0.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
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

        {/* 알림 */}
        <section>
          <SectionTitle
            icon={<Bell className="size-4 text-amber-300" aria-hidden />}
            title="도핑 알림"
            desc="재획 타이머 진행 중 설정한 주기마다 알림이 울려요."
          />
          <label htmlFor="st-interval" className="label">
            알림 주기 (분)
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            {INTERVAL_PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setIntervalStr(String(m))}
                className={`chip ${
                  interval === String(m)
                    ? 'border-maple-erda/70 bg-maple-erda/15 text-purple-200'
                    : 'border-slate-600/60 bg-slate-800/60 text-slate-300 hover:border-slate-500'
                }`}
              >
                {m}분
              </button>
            ))}
            <input
              id="st-interval"
              type="number"
              inputMode="numeric"
              min={1}
              max={240}
              className="input w-20 text-right"
              value={interval}
              onChange={(e) => setIntervalStr(e.target.value)}
            />
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-slate-900/50 px-3 py-2.5">
            <div className="flex items-center gap-2 text-sm text-slate-200">
              <Volume2 className="size-4 text-slate-400" aria-hidden />
              알림음
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="rounded-md px-2 py-1 text-xs text-slate-400 hover:bg-slate-700/60 hover:text-slate-100"
                onClick={() => {
                  initAudio();
                  playDopingAlert();
                }}
              >
                미리 듣기
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={soundEnabled}
                aria-label="알림음 켜기"
                onClick={() => setSoundEnabled((v) => !v)}
                className={`relative h-6 w-11 rounded-full transition ${soundEnabled ? 'bg-maple-orange' : 'bg-slate-600'}`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${
                    soundEnabled ? 'translate-x-5' : ''
                  }`}
                />
              </button>
            </div>
          </div>
        </section>
      </div>
    </Modal>
  );
}
