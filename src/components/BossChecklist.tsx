import { Check, ListChecks, Minus, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useMapleLog } from '../context/MapleLogContext';
import { bossKey, buildChecklist, MAX_PARTY_SIZE, periodKey, type ChecklistRow } from '../utils/bosses';
import { formatMesoShort, startOfWeek } from '../utils/format';
import BossPlanModal from './BossPlanModal';
import { CardTitle } from './DashboardParts';
import { BossIcon } from './GameIcon';

const dayFmt = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });

/** 이번 주 보스 처치 체크. 캐릭터 필터가 전체면 여기서 캐릭터를 고른다. */
export default function BossChecklist({ now }: { now: Date }) {
  const {
    characters,
    filter,
    selectedCharacter,
    selectCharacter,
    bossClears,
    settings,
    createBossClear,
    updateBossClear,
    deleteBossClear,
    updateSettings,
    pushToast,
  } = useMapleLog();
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);

  const character = characters.find((c) => c.id === filter.characterId) ?? selectedCharacter;
  const rows = character ? buildChecklist(settings.boss_plans, bossClears, settings.boss_prices, character.id, now) : [];
  const done = rows.filter((r) => r.clear);
  const from = startOfWeek(now);
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 6);

  const run = async (task: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await task();
    } catch (err) {
      pushToast({ kind: 'error', title: '저장 실패', message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (row: ChecklistRow) =>
    run(async () => {
      if (row.clear) return deleteBossClear(row.clear.id);
      if (!character || row.price === null) return;
      const at = new Date();
      return createBossClear({
        character_id: character.id,
        boss_name: row.boss_name,
        difficulty: row.difficulty,
        crystal_price: row.price,
        party_size: row.party_size,
        cleared_at: at.toISOString(),
        period_start: periodKey(row.cycle, at),
      });
    });

  /** 이미 잡은 보스면 기록을 고치고, 다음 주에도 쓰도록 목록에 기억한다 */
  const changeParty = (row: ChecklistRow, party_size: number) =>
    run(async () => {
      if (!character) return;
      if (row.clear) await updateBossClear(row.clear.id, { party_size });
      const plan = settings.boss_plans[character.id].map((e) => (e.boss_name === row.boss_name ? { ...e, party_size } : e));
      await updateSettings({ boss_plans: { ...settings.boss_plans, [character.id]: plan } });
    });

  return (
    <section className="card p-4 sm:p-5" aria-label="보스 체크">
      <CardTitle
        side={
          character && (
            <button type="button" className="btn-ghost min-h-10" onClick={() => setPicking(true)}>
              <ListChecks className="size-4" aria-hidden /> 보스 고르기
            </button>
          )
        }
      >
        이번 주 보스 체크
        <span className="mt-0.5 block text-[13px] font-normal text-slate-500">
          {dayFmt.format(from)} ~ {dayFmt.format(to)}
        </span>
      </CardTitle>

      {!character ? (
        <p className="py-8 text-center text-sm text-slate-500">위에서 닉네임을 검색해 캐릭터를 먼저 등록해주세요.</p>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            {filter.characterId === null && characters.length > 1 && (
              <select
                aria-label="체크할 캐릭터"
                className="input w-auto min-w-40"
                value={character.id}
                onChange={(e) => selectCharacter(e.target.value)}
              >
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nickname}
                  </option>
                ))}
              </select>
            )}
            {rows.length > 0 && (
              <p className="text-sm text-slate-600">
                <b className="text-slate-900">
                  {character.nickname} {done.length} / {rows.length}
                </b>{' '}
                완료 · {formatMesoShort(done.reduce((acc, r) => acc + (r.share ?? 0), 0))}
              </p>
            )}
          </div>
          {rows.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-slate-600">
              <p>한 번만 골라두면 매주 체크만 하면 돼요.</p>
              <button type="button" className="btn-primary" onClick={() => setPicking(true)}>
                잡을 보스 고르기
              </button>
            </div>
          ) : (
            <ul className="grid gap-2 lg:grid-cols-2">
              {rows.map((row) => (
                <BossRow key={row.boss_name} row={row} busy={busy} onToggle={() => void toggle(row)} onParty={(n) => void changeParty(row, n)} />
              ))}
            </ul>
          )}
          <p className="mt-3 text-[13px] text-slate-500">
            내 몫 = 결정 가격 ÷ 파티 인원. 게임 업데이트로 가격이 바뀌면 설정에서 고칠 수 있어요.
          </p>
        </>
      )}
      {picking && character && <BossPlanModal character={character} onClose={() => setPicking(false)} />}
    </section>
  );
}

function BossRow({
  row,
  busy,
  onToggle,
  onParty,
}: {
  row: ChecklistRow;
  busy: boolean;
  onToggle: () => void;
  onParty: (size: number) => void;
}) {
  const label = bossKey(row.boss_name, row.difficulty);
  const checked = row.clear !== null;
  const priceText = row.price === null ? '가격 미정 · 설정에서 입력' : `결정 ${formatMesoShort(row.price)}`;
  const stepper = (delta: number, name: string, icon: ReactNode) => {
    const next = row.party_size + delta;
    return (
      <button
        type="button"
        className="flex h-10 w-8 items-center sm:w-9 justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:cursor-default disabled:opacity-40"
        aria-label={`${label} 파티 인원 ${name}`}
        disabled={busy || next < 1 || next > MAX_PARTY_SIZE}
        onClick={() => onParty(next)}
      >
        {icon}
      </button>
    );
  };

  return (
    <li
      className={`flex items-center gap-2 rounded-xl border py-1 pr-2 pl-1 transition sm:pr-3 ${
        checked ? 'border-teal-500 bg-teal-50' : 'border-slate-200 bg-white'
      }`}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={label}
        disabled={busy || (!checked && row.price === null)}
        onClick={onToggle}
        className="flex min-h-13 min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 sm:gap-2.5 sm:px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-maple-orange disabled:cursor-default"
      >
        <span
          className={`flex size-6 shrink-0 items-center justify-center rounded-md border-2 ${
            checked ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-400 bg-white'
          }`}
        >
          {checked && <Check className="size-4" strokeWidth={3} aria-hidden />}
        </span>
        <BossIcon name={row.boss_name} className="size-8 sm:size-11" />
        <span className="min-w-0">
          <b className="block text-sm leading-snug break-keep text-slate-900">{label}</b>
          <span className="block text-[13px] break-keep text-slate-500">
            {priceText}
            {row.cycle === 'monthly' && (checked ? ' · 이번 달 완료' : ' · 월간')}
          </span>
        </span>
      </button>
      {/* 좁은 화면에서는 보스 이름이 잘 보이도록 내 몫을 인원 아래에 둔다 */}
      <span className="flex shrink-0 flex-col items-end sm:flex-row sm:items-center">
        <span className="flex items-center text-[13px] text-slate-600">
          {stepper(-1, '줄이기', <Minus className="size-4" aria-hidden />)}
          <span className="w-7 text-center sm:w-8">{row.party_size}인</span>
          {stepper(1, '늘리기', <Plus className="size-4" aria-hidden />)}
        </span>
        <b className={`text-right text-sm sm:w-20 ${checked ? 'text-teal-800' : 'text-slate-500'}`}>
          {row.share === null ? '-' : formatMesoShort(row.share)}
        </b>
      </span>
    </li>
  );
}
