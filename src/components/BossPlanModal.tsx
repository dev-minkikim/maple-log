import { Swords } from 'lucide-react';
import { useState } from 'react';
import { useMapleLog } from '../context/MapleLogContext';
import type { BossPlanEntry, Character } from '../types/maple';
import { BOSSES, calcBossShare, crystalPrice, type BossCycle } from '../utils/bosses';
import { formatMeso, formatMesoShort } from '../utils/format';
import { BossIcon } from './GameIcon';
import Modal from './Modal';

const SECTIONS: { cycle: BossCycle; title: string }[] = [
  { cycle: 'weekly', title: '주간 보스 (매주 목요일 초기화)' },
  { cycle: 'monthly', title: '월간 보스 (매월 1일 초기화)' },
];

/** 캐릭터가 잡을 보스와 난이도를 고른다. 파티 인원은 체크 목록에서 바꾼다. */
export default function BossPlanModal({ character, onClose }: { character: Character; onClose: () => void }) {
  const { characters, settings, updateSettings } = useMapleLog();
  const current = settings.boss_plans[character.id] ?? [];
  const [picked, setPicked] = useState<Record<string, string>>(() =>
    Object.fromEntries(current.map((e) => [e.boss_name, e.difficulty])),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const entries: BossPlanEntry[] = BOSSES.filter((b) => picked[b.name]).map((b) => ({
    boss_name: b.name,
    difficulty: picked[b.name],
    party_size: current.find((e) => e.boss_name === b.name)?.party_size ?? 1,
  }));
  const expected = entries.reduce((acc, e) => {
    const price = crystalPrice(settings.boss_prices, e.boss_name, e.difficulty);
    return acc + (price === null ? 0 : calcBossShare({ crystal_price: price, party_size: e.party_size }));
  }, 0);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      // 지운 캐릭터의 목록은 함께 정리한다
      const kept = Object.entries(settings.boss_plans).filter(([id]) => characters.some((c) => c.id === id));
      await updateSettings({ boss_plans: { ...Object.fromEntries(kept), [character.id]: entries } });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      locked={saving}
      onClose={onClose}
      title={`잡을 보스 고르기 · ${character.nickname}`}
      icon={<Swords className="size-5 text-chart-boss" aria-hidden />}
      footer={
        <>
          <p className={`mr-auto text-xs ${error ? 'text-rose-700' : 'text-slate-600'}`} role={error ? 'alert' : undefined}>
            {error ?? `${entries.length}마리 · 모두 잡으면 ${formatMesoShort(expected)}`}
          </p>
          <button type="button" className="btn-ghost" onClick={onClose} disabled={saving}>
            취소
          </button>
          <button type="button" className="btn-primary min-w-20" onClick={() => void save()} disabled={saving}>
            저장
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {SECTIONS.map(({ cycle, title }) => (
          <section key={cycle}>
            <h3 className="mb-2 text-sm font-bold text-slate-800">{title}</h3>
            <ul className="divide-y divide-slate-200">
              {BOSSES.filter((b) => b.cycle === cycle).map((b) => (
                <li key={b.name} className="flex items-center gap-3 py-1.5">
                  <BossIcon name={b.name} />
                  <span className={`min-w-0 flex-1 text-sm ${picked[b.name] ? 'font-bold text-slate-900' : 'text-slate-600'}`}>
                    {b.name}
                  </span>
                  <select
                    aria-label={b.name}
                    className="input w-48 shrink-0"
                    value={picked[b.name] ?? ''}
                    onChange={(e) => setPicked((p) => ({ ...p, [b.name]: e.target.value }))}
                  >
                    <option value="">안 잡음</option>
                    {b.difficulties.map(([difficulty]) => {
                      const price = crystalPrice(settings.boss_prices, b.name, difficulty);
                      return (
                        <option key={difficulty} value={difficulty}>
                          {difficulty} · {price === null ? '가격 미정' : formatMeso(price)}
                        </option>
                      );
                    })}
                  </select>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
