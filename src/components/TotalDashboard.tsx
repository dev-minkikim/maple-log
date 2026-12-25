import { ClipboardList, NotebookPen, Plus, Swords } from 'lucide-react';
import { useMemo } from 'react';
import {
  useCharacterClears,
  useCharacterLogs,
  useCharacterMap,
  useFilteredClears,
  useFilteredLogs,
  useMapleLog,
} from '../context/MapleLogContext';
import { bossKey, groupClearsByDay, sumShares } from '../utils/bosses';
import { calcTotalProfit, formatDuration, formatMesoShort, formatNumber, summarizeLogs } from '../utils/format';
import { changeRate, isInPeriod, isLastMonthToDate, lastMonthToDate } from '../utils/stats';
import { BossLoadNotice } from './BossDashboard';
import { CardTitle, DashboardFilters, Empty, Hero, Kpi, ShareBar, TimelineChart } from './DashboardParts';
import { BossIcon, ItemIcon } from './GameIcon';
import GoalCard from './GoalCard';

const RECENT = 8;

const shortDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

/** 고른 기간의 캐릭터별 사냥 + 보스 수익. 비교가 목적이라 캐릭터 필터와 상관없이 모두 보여준다. */
function CharacterIncome() {
  const { logs, bossClears, characters, filter } = useMapleLog();
  const rows = useMemo(() => {
    const now = new Date();
    const known = new Set(characters.map((c) => c.id));
    const groups = [...characters.map((c) => ({ id: c.id as string | null, name: c.nickname })), { id: null, name: '미지정' }];
    return groups
      .map(({ id, name }) => {
        const mine = (characterId: string | null) => (id === null ? !characterId || !known.has(characterId) : characterId === id);
        const s = summarizeLogs(logs.filter((l) => mine(l.character_id) && isInPeriod(l.hunted_at, filter.period, now)));
        const boss = sumShares(bossClears.filter((c) => mine(c.character_id) && isInPeriod(c.cleared_at, filter.period, now)));
        return { name, hunting: s.totalProfit, meso: s.totalMeso, fragments: s.totalFragmentValue, boss, total: s.totalProfit + boss };
      })
      .filter((r) => r.total > 0)
      .sort((a, b) => b.total - a.total);
  }, [logs, bossClears, characters, filter.period]);

  return (
    <section className="card p-4 sm:p-5" aria-label="캐릭터별 수익">
      <CardTitle>캐릭터별 수익</CardTitle>
      {rows.length === 0 ? (
        <Empty />
      ) : (
        <ol className="space-y-4">
          {rows.map((r) => (
            <li key={r.name} className="text-sm">
              <p className="mb-1 flex justify-between gap-3">
                <b className="truncate text-slate-900">{r.name}</b>
                <b className="text-slate-900">{formatMesoShort(r.total)}</b>
              </p>
              <span className="flex h-4 gap-0.5" style={{ width: `${(r.total / rows[0].total) * 100}%` }} aria-hidden>
                {r.meso > 0 && <i className="rounded-sm bg-chart-meso" style={{ flexGrow: r.meso / r.total }} />}
                {r.fragments > 0 && <i className="rounded-sm bg-maple-erda" style={{ flexGrow: r.fragments / r.total }} />}
                {r.boss > 0 && <i className="rounded-sm bg-chart-boss" style={{ flexGrow: r.boss / r.total }} />}
              </span>
              <p className="mt-1 text-[13px] text-slate-500">
                사냥 {formatMesoShort(r.hunting)} · 보스 {formatMesoShort(r.boss)}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** 사냥 기록과 하루치 보스 기록을 섞은 최근 목록 */
function RecentActivity() {
  const logs = useFilteredLogs();
  const clears = useFilteredClears();
  const characterMap = useCharacterMap();
  const rows = useMemo(() => {
    const name = (id: string | null) => (id && characterMap.get(id)?.nickname) || '미지정';
    return [
      ...logs.slice(0, RECENT).map((l) => ({
        key: l.id,
        boss: null,
        at: l.hunted_at,
        title: l.hunting_ground,
        sub: `사냥 · ${name(l.character_id)} · ${formatDuration(l.duration_minutes)}`,
        value: calcTotalProfit(l),
      })),
      ...groupClearsByDay(clears).slice(0, RECENT).map((g) => ({
        key: g.key,
        boss: g.clears[0].boss_name,
        at: g.at,
        title: bossKey(g.clears[0].boss_name, g.clears[0].difficulty) + (g.clears.length > 1 ? ` 외 ${g.clears.length - 1}마리` : ''),
        sub: `보스 · ${name(g.characterId)}`,
        value: g.value,
      })),
    ]
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .slice(0, RECENT);
  }, [logs, clears, characterMap]);

  return (
    <section className="card p-4 sm:p-5" aria-label="최근 기록">
      <CardTitle>최근 기록</CardTitle>
      {rows.length === 0 ? (
        <Empty />
      ) : (
        <ul className="divide-y divide-slate-200">
          {rows.map((r) => (
            <li key={r.key} className="flex items-center gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
              <span className="w-10 shrink-0 text-slate-500">{shortDate(r.at)}</span>
              {r.boss ? (
                <BossIcon name={r.boss} />
              ) : (
                <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-orange-100">
                  <ItemIcon name="meso" className="size-6" fallback={<NotebookPen className="size-5 text-maple-orange" aria-hidden />} />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <b className="block truncate text-slate-900">{r.title}</b>
                <span className="block truncate text-[13px] text-slate-500">{r.sub}</span>
              </span>
              <b className="shrink-0 text-slate-900">{formatMesoShort(r.value)}</b>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function TotalDashboard({ onAddBoss }: { onAddBoss: () => void }) {
  const { logs: allLogs, bossClears, bossError, loadError, filter, openLogForm } = useMapleLog();
  const logs = useFilteredLogs();
  const clears = useFilteredClears();
  const characterLogs = useCharacterLogs();
  const characterClears = useCharacterClears();

  const hunting = summarizeLogs(logs);
  const boss = sumShares(clears);
  const total = hunting.totalProfit + boss;
  const share = (value: number) => `총수익의 ${formatNumber(total > 0 ? (value / total) * 100 : 0)}%`;
  const now = new Date();
  // 보스 기록을 못 불러왔으면 비교가 틀어지므로 증감률을 숨긴다
  const rate =
    filter.period === 'month' && !bossError
      ? changeRate(
          total,
          summarizeLogs(lastMonthToDate(characterLogs, now)).totalProfit +
            sumShares(characterClears.filter((c) => isLastMonthToDate(c.cleared_at, now))),
        )
      : null;

  const notice = <BossLoadNotice note="지금은 사냥 수익만 보여요." />;
  if (allLogs.length === 0 && bossClears.length === 0) {
    if (loadError) return null;
    return (
      <>
        {notice}
        <section className="card flex flex-col items-center gap-4 px-4 py-14 text-center" aria-label="첫 기록 안내">
          <ClipboardList className="size-10 text-slate-400" aria-hidden />
          <div>
            <p className="font-semibold text-slate-800">아직 기록이 없어요</p>
            <p className="mt-1 text-sm text-slate-500">사냥이나 보스를 기록하면 수익 통계가 여기에 나타나요.</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="btn-primary" onClick={() => openLogForm()}>
              <Plus className="size-4" aria-hidden /> 첫 기록 추가
            </button>
            <button type="button" className="btn-ghost" onClick={onAddBoss}>
              <Swords className="size-4" aria-hidden /> 보스 체크하기
            </button>
          </div>
        </section>
      </>
    );
  }

  return (
    <section className="space-y-4" aria-label="전체 대시보드">
      {notice}
      <DashboardFilters logs={allLogs} clears={bossClears} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Hero title="총수익" total={total} rate={rate}>
          <ShareBar
            parts={[
              { label: '순메소', value: hunting.totalMeso, swatch: 'bg-chart-meso', icon: 'meso' },
              { label: '조각', value: hunting.totalFragmentValue, swatch: 'bg-maple-erda', icon: 'fragment' },
              { label: '보스 결정', value: boss, swatch: 'bg-chart-boss', icon: 'crystal' },
            ]}
          />
        </Hero>
        <div className="grid grid-cols-2 gap-3">
          <Kpi icon="meso" label="사냥 수익" value={formatMesoShort(hunting.totalProfit)} sub={share(hunting.totalProfit)} />
          <Kpi icon="crystal" label="보스 수익" value={formatMesoShort(boss)} sub={share(boss)} />
          <Kpi
            label="사냥 시간"
            value={formatDuration(hunting.totalMinutes)}
            sub={hunting.count > 0 ? `평균 시급 ${formatMesoShort(hunting.weightedHourlyProfit)}` : '기록 없음'}
          />
          <Kpi label="잡은 보스" value={`${formatNumber(clears.length)}마리`} sub="고른 기간" />
        </div>
      </div>
      <GoalCard />
      <TimelineChart logs={logs} clears={clears} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CharacterIncome />
        <RecentActivity />
      </div>
    </section>
  );
}
