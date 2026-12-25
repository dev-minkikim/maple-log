import { AlertTriangle, ClipboardList, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useCharacterClears, useCharacterMap, useFilteredClears, useMapleLog } from '../context/MapleLogContext';
import type { BossClear } from '../types/maple';
import { bossKey, bossWeeks, buildChecklist, calcBossShare, periodKey, rankBosses, sumShares, WEEKLY_CRYSTAL_LIMIT } from '../utils/bosses';
import { formatDateTime, formatMeso, formatMesoShort, formatNumber, toLocalDateKey } from '../utils/format';
import { changeRate, isLastMonthToDate } from '../utils/stats';
import BossChecklist from './BossChecklist';
import { CardTitle, DashboardFilters, DeleteButton, Empty, GridLine, Hero, Kpi, niceScale, Tip } from './DashboardParts';
import { BossIcon } from './GameIcon';

const WEEKS = 8;
const TOP_BOSSES = 8;
const PAGE_SIZE = 20;
const DAY_CHECK_MS = 30_000;

/** 화면을 켜둔 채 날짜가 바뀌면 다시 그린다. 목요일 0시에 체크가 새로 시작되도록 한다. */
function useToday(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow((prev) => (toLocalDateKey(prev) === toLocalDateKey(new Date()) ? prev : new Date()));
    }, DAY_CHECK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** 보스 기록만 불러오지 못했을 때의 안내 */
export function BossLoadNotice({ note }: { note: string }) {
  const { bossError, reload } = useMapleLog();
  if (!bossError) return null;
  return (
    <div role="alert" className="card flex flex-wrap items-center gap-3 border-amber-300 bg-amber-50 p-4">
      <AlertTriangle className="size-5 shrink-0 text-amber-600" aria-hidden />
      <div className="min-w-0 flex-1 text-xs text-amber-900">
        <p className="text-sm font-semibold">보스 기록을 불러오지 못했어요. {note}</p>
        <p className="mt-0.5 break-words">{bossError}</p>
      </div>
      <button type="button" className="btn-ghost" onClick={() => void reload()}>
        <RefreshCw className="size-4" aria-hidden /> 다시 시도
      </button>
    </div>
  );
}

function WeeklyChart({ clears, now }: { clears: BossClear[]; now: Date }) {
  const weeks = useMemo(() => bossWeeks(clears, now, WEEKS), [clears, now]);
  const { top, ticks } = niceScale(Math.max(...weeks.map((w) => w.value), 1));
  const short = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;
  return (
    <section className="card p-4 sm:p-5" aria-label="주별 보스 수익">
      <CardTitle side={<p className="text-[13px] text-slate-500">최근 {WEEKS}주 · 목요일에 새로 시작</p>}>주별 보스 수익</CardTitle>
      {weeks.every((w) => w.count === 0) ? (
        <p className="py-10 text-center text-sm text-slate-500">최근 {WEEKS}주 동안 잡은 보스가 없어요.</p>
      ) : (
        <>
          <div className="relative ml-13 h-52">
            {ticks.map((v) => (
              <GridLine key={v} at={(v / top) * 100} label={formatMesoShort(v)} />
            ))}
            <div className="absolute inset-0 flex">
              {weeks.map((w, i) => {
                const end = new Date(w.date.getFullYear(), w.date.getMonth(), w.date.getDate() + 6);
                const title = `${short(w.date)} ~ ${short(end)}`;
                return (
                  <button
                    key={w.key}
                    type="button"
                    className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end rounded outline-none hover:bg-slate-900/5 focus-visible:ring-2 focus-visible:ring-maple-orange"
                    aria-label={`${title}, 보스 ${w.count}마리, ${formatMesoShort(w.value)}`}
                  >
                    <i className="w-3/5 max-w-9 rounded-t bg-chart-boss" style={{ height: `${(w.value / top) * 100}%` }} />
                    <Tip position={i / weeks.length}>
                      <b className="block text-slate-900">{title}</b>
                      보스 {w.count}마리
                      <br />
                      {formatMesoShort(w.value)}
                    </Tip>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="mt-1 ml-13 flex h-5 text-xs text-slate-500" aria-hidden>
            {weeks.map((w, i) => (
              <span key={w.key} className={`flex w-0 flex-1 justify-center whitespace-nowrap ${(weeks.length - 1 - i) % 2 ? 'max-sm:invisible' : ''}`}>
                {i === weeks.length - 1 ? '이번 주' : short(w.date)}
              </span>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function BossRanking({ clears }: { clears: BossClear[] }) {
  const rows = useMemo(() => rankBosses(clears).slice(0, TOP_BOSSES), [clears]);
  return (
    <section className="card p-4 sm:p-5" aria-label="보스별 수익">
      <CardTitle>보스별 수익</CardTitle>
      {rows.length === 0 ? (
        <Empty />
      ) : (
        <ol className="space-y-3">
          {rows.map((r) => (
            <li key={r.label} className="grid grid-cols-[2.25rem_minmax(0,1.1fr)_minmax(0,1fr)_4.25rem] items-center gap-3 text-sm">
              <BossIcon name={r.name} />
              <span className="min-w-0">
                <b className="block leading-snug break-keep text-slate-900">{r.label}</b>
                <span className="text-[13px] text-slate-500">{r.count}번 처치</span>
              </span>
              <i className="block h-4 rounded-r bg-chart-boss" style={{ width: `${(r.value / rows[0].value) * 100}%` }} aria-hidden />
              <b className="text-right text-slate-900">{formatMesoShort(r.value)}</b>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function BossHistory({ clears }: { clears: BossClear[] }) {
  const { deleteBossClear, pushToast } = useMapleLog();
  const characterMap = useCharacterMap();
  const [limit, setLimit] = useState(PAGE_SIZE);

  const onDelete = async (c: BossClear) => {
    try {
      await deleteBossClear(c.id);
      pushToast({ kind: 'info', title: '보스 기록을 삭제했어요', message: bossKey(c.boss_name, c.difficulty) });
    } catch (err) {
      pushToast({ kind: 'error', title: '삭제 실패', message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <section className="card p-4 sm:p-5" aria-label="보스 기록 내역">
      <header className="mb-3 flex items-center gap-2">
        <ClipboardList className="size-5 text-chart-boss" aria-hidden />
        <h2 className="text-base font-bold text-slate-900">보스 기록</h2>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{clears.length}건</span>
      </header>
      {clears.length === 0 ? (
        <Empty />
      ) : (
        <>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="hidden py-2 pr-2 text-left font-medium sm:table-cell">일시</th>
                <th className="py-2 pr-2 text-left font-medium">보스</th>
                <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">결정 가격</th>
                <th className="px-2 py-2 text-right font-medium">파티</th>
                <th className="px-2 py-2 text-right font-medium">내 몫</th>
                <th>
                  <span className="sr-only">관리</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {clears.slice(0, limit).map((c) => (
                <tr key={c.id} className="border-b border-slate-200 last:border-0">
                  <td className="hidden py-2.5 pr-2 whitespace-nowrap text-slate-600 sm:table-cell">{formatDateTime(c.cleared_at)}</td>
                  <td className="py-2.5 pr-2">
                    <span className="flex items-center gap-2.5">
                      <BossIcon name={c.boss_name} />
                      <span className="min-w-0">
                        <span className="font-medium break-keep text-slate-800">{bossKey(c.boss_name, c.difficulty)}</span>
                        <span className="block text-[13px] text-slate-500">
                          <span className="sm:hidden">{formatDateTime(c.cleared_at)} · </span>
                          {(c.character_id && characterMap.get(c.character_id)?.nickname) || '미지정'}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td className="hidden px-2 py-2.5 text-right whitespace-nowrap text-slate-600 sm:table-cell">{formatMeso(c.crystal_price)}</td>
                  <td className="px-2 py-2.5 text-right whitespace-nowrap text-slate-600">{c.party_size}인</td>
                  <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">{formatMeso(calcBossShare(c))}</td>
                  <td className="py-2 text-right whitespace-nowrap">
                    <DeleteButton onConfirm={() => void onDelete(c)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {clears.length > limit && (
            <button type="button" className="btn-ghost mt-3 w-full" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
              더 보기 ({clears.length - limit}건 남음)
            </button>
          )}
        </>
      )}
    </section>
  );
}

export default function BossDashboard() {
  const { bossClears, bossError, characters, filter, settings } = useMapleLog();
  const now = useToday();
  const clears = useFilteredClears();
  const characterClears = useCharacterClears();

  if (bossError) return <BossLoadNotice note="사냥 기록은 그대로 쓸 수 있어요." />;

  const total = sumShares(clears);
  const rate =
    filter.period === 'month'
      ? changeRate(total, sumShares(characterClears.filter((c) => isLastMonthToDate(c.cleared_at, now))))
      : null;
  const thisWeek = (list: BossClear[]) =>
    list.filter((c) => periodKey('weekly', new Date(c.cleared_at)) === periodKey('weekly', now));
  const sold = thisWeek(bossClears).length;
  const week = thisWeek(characterClears);
  const plan = characters
    .filter((c) => filter.characterId === null || c.id === filter.characterId)
    .flatMap((c) => buildChecklist(settings.boss_plans, bossClears, settings.boss_prices, c.id, now));
  const left = plan.filter((r) => !r.clear);
  const best = clears.reduce<BossClear | null>((a, b) => (!a || calcBossShare(b) > calcBossShare(a) ? b : a), null);

  return (
    <section className="space-y-4" aria-label="보스 대시보드">
      <DashboardFilters clears={bossClears} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Hero title="보스 수익" total={total} rate={rate}>
          <p className="mb-2 flex flex-wrap justify-between gap-x-4 text-sm text-slate-600">
            <span>
              이번 주 결정{' '}
              <b className="text-slate-900">
                {sold}개 / {WEEKLY_CRYSTAL_LIMIT}개
              </b>
            </span>
            <span>모든 캐릭터 합계</span>
          </p>
          <div
            className="h-4 overflow-hidden rounded-full border border-slate-200 bg-white"
            role="progressbar"
            aria-label="이번 주 결정 수"
            aria-valuemin={0}
            aria-valuemax={WEEKLY_CRYSTAL_LIMIT}
            aria-valuenow={Math.min(sold, WEEKLY_CRYSTAL_LIMIT)}
          >
            <i className="block h-full rounded-full bg-chart-boss" style={{ width: `${Math.min(100, (sold / WEEKLY_CRYSTAL_LIMIT) * 100)}%` }} />
          </div>
          {sold > WEEKLY_CRYSTAL_LIMIT && (
            <p className="mt-2 text-[13px] text-rose-700">일주일에 팔 수 있는 {WEEKLY_CRYSTAL_LIMIT}개를 넘었어요. 넘은 만큼은 실제 수익과 다를 수 있어요.</p>
          )}
        </Hero>
        <div className="grid grid-cols-2 gap-3">
          <Kpi icon="crystal" label="이번 주 보스 수익" value={formatMesoShort(sumShares(week))} sub={`${week.length}마리 처치`} />
          <Kpi
            label="남은 보스"
            value={plan.length > 0 ? `${left.length}마리` : '-'}
            sub={
              plan.length === 0
                ? '잡을 보스를 골라주세요'
                : left.length > 0
                  ? `다 잡으면 +${formatMesoShort(left.reduce((acc, r) => acc + (r.share ?? 0), 0))}`
                  : '모두 잡았어요'
            }
          />
          <Kpi label="잡은 보스" value={`${formatNumber(clears.length)}마리`} sub="고른 기간" />
          <Kpi
            label="가장 비싼 내 몫"
            value={best ? formatMesoShort(calcBossShare(best)) : '-'}
            sub={best ? bossKey(best.boss_name, best.difficulty) : '기록 없음'}
          />
        </div>
      </div>
      <BossChecklist now={now} />
      <div className="grid gap-4 lg:grid-cols-2">
        <WeeklyChart clears={characterClears} now={now} />
        <BossRanking clears={clears} />
      </div>
      <BossHistory clears={clears} />
    </section>
  );
}
