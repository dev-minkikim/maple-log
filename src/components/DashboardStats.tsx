import { ChevronLeft, ChevronRight, Trophy, Users } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useCharacterLogs, useFilteredLogs, useMapleLog } from '../context/MapleLogContext';
import type { HuntingLog, PeriodFilter } from '../types/maple';
import {
  calcTotalProfit,
  formatDuration,
  formatMesoShort,
  formatNumber,
  summarizeLogs,
  toLocalDateKey,
} from '../utils/format';
import {
  buildTimeline,
  changeRate,
  compareRates,
  findBests,
  hourlyExp,
  lastMonthToDate,
  logsInPeriod,
  monthStart,
  rankGrounds,
  type GroundStat,
  type TimelineBucket,
} from '../utils/stats';
import { CharacterAvatar } from './CharacterHeader';
import GoalCard from './GoalCard';

const PERIODS: { value: PeriodFilter; label: string }[] = [
  { value: 'month', label: '이번 달' },
  { value: 'lastMonth', label: '지난달' },
  { value: 'all', label: '전체' },
];
const TOP_GROUNDS = 10;

const formatExp = (value: number | null) => (value === null ? '-' : `${formatNumber(value, 3)}%`);
const formatFragments = (value: number) => `${formatNumber(value, 1)}개`;
const formatDateKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return d ? `${m}월 ${d}일` : `${y}년 ${m}월`;
};

/* ------------------------------------------------------------------ */
/* 공통 조각                                                            */
/* ------------------------------------------------------------------ */

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="inline-flex rounded-xl border border-slate-700 bg-slate-900 p-0.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-10 rounded-[10px] px-3 text-sm font-semibold transition ${
            value === o.value ? 'bg-slate-700 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 부모(group)에 마우스를 올리거나 포커스하면 뜨는 설명. 화면 끝에서는 안쪽으로 붙인다. */
function Tip({ position, children }: { position: number; children: ReactNode }) {
  const align = position < 0.3 ? 'left-0' : position > 0.7 ? 'right-0' : 'left-1/2 -translate-x-1/2';
  return (
    <span
      role="tooltip"
      className={`pointer-events-none absolute bottom-full z-20 mb-1.5 hidden w-max max-w-44 rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-left text-xs leading-relaxed font-normal text-slate-200 shadow-xl group-hover:block group-focus:block ${align}`}
    >
      {children}
    </span>
  );
}

function CardTitle({ children, side }: { children: ReactNode; side?: ReactNode }) {
  return (
    <header className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h3 className="text-base font-bold text-slate-50">{children}</h3>
      {side}
    </header>
  );
}

function Swatch({ className }: { className: string }) {
  return <i className={`mr-1.5 inline-block size-2.5 rounded-sm ${className}`} aria-hidden />;
}

function Empty() {
  return <p className="py-10 text-center text-sm text-slate-400">이 기간에는 기록이 없어요.</p>;
}

/* ------------------------------------------------------------------ */
/* 캐릭터 카드 (필터)                                                    */
/* ------------------------------------------------------------------ */

function CharacterCards() {
  const { logs, characters, filter, setFilter, selectCharacter } = useMapleLog();
  const profits = useMemo(() => {
    const map = new Map<string | null, number>();
    for (const l of logsInPeriod(logs, filter.period, new Date())) {
      const profit = calcTotalProfit(l);
      map.set(l.character_id, (map.get(l.character_id) ?? 0) + profit);
    }
    return map;
  }, [logs, filter.period]);
  if (characters.length === 0) return null;

  const total = [...profits.values()].reduce((a, b) => a + b, 0);
  const card = (active: boolean) =>
    `flex min-h-16 items-center gap-2.5 rounded-2xl border px-3 py-2 text-left transition ${
      active
        ? 'border-orange-400 bg-orange-500/15 shadow-[0_0_22px_rgba(234,106,18,0.25)]'
        : 'border-slate-700 bg-slate-900/70 hover:border-slate-600'
    }`;

  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4" role="group" aria-label="캐릭터 필터">
      <button
        type="button"
        aria-pressed={filter.characterId === null}
        className={card(filter.characterId === null)}
        onClick={() => setFilter({ characterId: null })}
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-maple-erda/70 to-maple-orange/70">
          <Users className="size-5 text-white" aria-hidden />
        </span>
        <span className="min-w-0">
          <b className="block truncate text-sm text-slate-50">전체 캐릭터</b>
          <span className="block text-[13px] text-slate-300">{formatMesoShort(total)}</span>
        </span>
      </button>
      {characters.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={filter.characterId === c.id}
          className={card(filter.characterId === c.id)}
          onClick={() => {
            setFilter({ characterId: c.id });
            selectCharacter(c.id);
          }}
        >
          <CharacterAvatar key={c.avatar_url ?? c.id} character={c} size="sm" />
          <span className="min-w-0">
            <b className="block truncate text-sm text-slate-50">{c.nickname}</b>
            <span className="block truncate text-[13px] text-slate-300">
              {/* 좁은 화면에서는 수익이 잘리지 않도록 레벨을 숨긴다 */}
              <span className="hidden sm:inline">Lv.{c.level} · </span>
              {formatMesoShort(profits.get(c.id) ?? 0)}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 총수익 · 핵심 숫자                                                    */
/* ------------------------------------------------------------------ */

const arrow = (rate: number) => `${rate < 0 ? '▼' : '▲'} ${formatNumber(Math.abs(rate))}%`;

function Hero({ logs, period, profitRate }: { logs: HuntingLog[]; period: PeriodFilter; profitRate: number | null }) {
  const s = summarizeLogs(logs);
  const mesoShare = s.totalProfit > 0 ? (s.totalMeso / s.totalProfit) * 100 : 0;
  return (
    <section className="card-hero flex flex-col justify-between gap-5 p-4 sm:p-5" aria-label="총수익">
      <div>
        <p className="text-sm font-semibold text-slate-300">
          {period === 'all' ? '전체 기간' : PERIODS.find((p) => p.value === period)?.label} 총수익
        </p>
        <p
          className="mt-1 text-[clamp(2.4rem,6.5vw,4.25rem)] leading-none font-extrabold tracking-tight text-slate-50"
          title={`${formatNumber(s.totalProfit)} 메소`}
        >
          {formatMesoShort(s.totalProfit)}
        </p>
        <p className="mt-3">
          {profitRate !== null ? (
            <span
              className={`rounded-full px-2.5 py-1 text-[13px] font-bold ${
                profitRate < 0 ? 'bg-rose-500/20 text-rose-200' : 'bg-emerald-500/20 text-emerald-200'
              }`}
            >
              {arrow(profitRate)} 지난달 같은 기간보다
            </span>
          ) : (
            <span className="text-[13px] text-slate-300">{formatNumber(s.totalProfit)} 메소</span>
          )}
        </p>
      </div>
      <div>
        {s.totalProfit > 0 && (
          <div className="mb-2 flex h-4 gap-0.5" aria-hidden>
            {s.totalMeso > 0 && <i className="rounded bg-chart-meso" style={{ width: `${mesoShare}%` }} />}
            {s.totalFragmentValue > 0 && <i className="flex-1 rounded bg-maple-erda" />}
          </div>
        )}
        <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-300">
          <span>
            <Swatch className="bg-chart-meso" />
            순메소 <b className="text-slate-50">{formatMesoShort(s.totalMeso)}</b> {formatNumber(mesoShare)}%
          </span>
          <span>
            <Swatch className="bg-maple-erda" />
            조각 <b className="text-slate-50">{formatMesoShort(s.totalFragmentValue)}</b>{' '}
            {formatNumber(s.totalProfit > 0 ? 100 - Math.round(mesoShare) : 0)}%
          </span>
        </p>
      </div>
    </section>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card flex flex-col justify-between gap-1 p-4">
      <p className="text-sm font-semibold text-slate-300">{label}</p>
      <p className="text-[clamp(1.3rem,2.5vw,1.75rem)] leading-tight font-bold tracking-tight text-slate-50">{value}</p>
      <p className="text-[13px] text-slate-400">{sub}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 날짜별 수익                                                          */
/* ------------------------------------------------------------------ */

/** 1·2·5 단위로 떨어지는 눈금 간격 (최대 5칸) */
function niceStep(max: number): number {
  const base = 10 ** Math.floor(Math.log10(max / 4.5));
  return [1, 2, 5, 10].map((n) => n * base).find((step) => max / step <= 4.5) ?? base * 10;
}

function GridLine({ at, label }: { at: number; label: string }) {
  return (
    <div className="absolute inset-x-0 border-t border-slate-700/60" style={{ bottom: `${at}%` }} aria-hidden>
      <span className="absolute right-full mr-2 -translate-y-1/2 text-xs whitespace-nowrap text-slate-400">{label}</span>
    </div>
  );
}

function TimelineChart({ logs, period }: { logs: HuntingLog[]; period: PeriodFilter }) {
  const { unit, buckets } = useMemo(() => buildTimeline(logs, period, new Date()), [logs, period]);
  const maxProfit = Math.max(...buckets.map((b) => b.meso + b.fragmentValue), 1);
  const step = niceStep(maxProfit);
  const lines = Math.ceil(maxProfit / step);
  const top = step * lines;
  const topHours = Math.max(2, Math.ceil(Math.max(...buckets.map((b) => b.minutes)) / 120) * 2);

  const labelEvery = unit === 'day' && buckets.length <= 31 ? 5 : Math.ceil(buckets.length / 6);
  const axisLabel = ({ date }: TimelineBucket) => {
    const month = date.getMonth() + 1;
    if (unit === 'month') return `${String(date.getFullYear()).slice(2)}.${month}`;
    return period === 'all' ? `${month}/${date.getDate()}` : `${date.getDate()}일`;
  };

  return (
    <section className="card p-4 sm:p-5" aria-label="날짜별 수익">
      <CardTitle
        side={
          <p className="flex gap-4 text-sm text-slate-300">
            <span>
              <Swatch className="bg-chart-meso" />
              순메소
            </span>
            <span>
              <Swatch className="bg-maple-erda" />
              조각 환산
            </span>
          </p>
        }
      >
        {unit === 'month' ? '월별 수익' : '날짜별 수익'}
      </CardTitle>
      {logs.length === 0 ? (
        <Empty />
      ) : (
        <>
          <div className="relative ml-13 h-52">
            {Array.from({ length: lines + 1 }, (_, i) => (
              <GridLine key={i} at={(i / lines) * 100} label={formatMesoShort(i * step)} />
            ))}
            <div className="absolute inset-0 flex gap-0.5">
              {buckets.map((b, i) => {
                const profit = b.meso + b.fragmentValue;
                const title = formatDateKey(b.key);
                return (
                  <button
                    key={b.key}
                    type="button"
                    className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5 rounded outline-none hover:bg-white/5 focus-visible:bg-white/10 focus-visible:ring-2 focus-visible:ring-maple-orange"
                    aria-label={b.minutes > 0 ? `${title}, 총수익 ${formatMesoShort(profit)}, ${formatDuration(b.minutes)}` : `${title}, 기록 없음`}
                  >
                    {b.fragmentValue > 0 && (
                      <i className="w-4/5 max-w-5 shrink-0 rounded-t bg-maple-erda" style={{ height: `${(b.fragmentValue / top) * 100}%` }} />
                    )}
                    {b.meso > 0 && (
                      <i
                        className={`w-4/5 max-w-5 shrink-0 bg-chart-meso ${b.fragmentValue > 0 ? '' : 'rounded-t'}`}
                        style={{ height: `${(b.meso / top) * 100}%` }}
                      />
                    )}
                    <Tip position={i / buckets.length}>
                      <b className="block text-slate-50">{title}</b>
                      {b.minutes > 0 ? (
                        <>
                          총수익 {formatMesoShort(profit)}
                          <br />
                          순메소 {formatMesoShort(b.meso)}
                          <br />
                          조각 {formatMesoShort(b.fragmentValue)}
                          <br />
                          {formatDuration(b.minutes)} · {b.grounds.join(', ')}
                        </>
                      ) : (
                        '기록 없음'
                      )}
                    </Tip>
                  </button>
                );
              })}
            </div>
          </div>
          <p className="mt-5 mb-3 text-[13px] text-slate-400">사냥 시간</p>
          <div className="relative ml-13 h-14" aria-hidden>
            <GridLine at={0} label="0" />
            <GridLine at={100} label={`${topHours}시간`} />
            <div className="absolute inset-0 flex items-end gap-0.5">
              {buckets.map((b) => (
                <span key={b.key} className="flex h-full min-w-0 flex-1 items-end justify-center">
                  <i className="w-4/5 max-w-5 rounded-t bg-slate-500" style={{ height: `${(b.minutes / 60 / topHours) * 100}%` }} />
                </span>
              ))}
            </div>
          </div>
          <div className="mt-1 ml-13 flex h-5 gap-0.5 text-xs text-slate-400" aria-hidden>
            {buckets.map((b, i) => {
              // 마지막 칸의 글자가 카드 밖으로 나가지 않게 생략한다
              const show = i % labelEvery === 0 && (buckets.length <= 6 || i < buckets.length - 1);
              return (
                <span key={b.key} className="flex w-0 flex-1 justify-center whitespace-nowrap">
                  {show && axisLabel(b)}
                </span>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 사냥터 순위                                                          */
/* ------------------------------------------------------------------ */

type Metric = 'profit' | 'fragments' | 'exp';
const METRICS: { value: Metric; label: string }[] = [
  { value: 'profit', label: '총수익' },
  { value: 'fragments', label: '조각' },
  { value: 'exp', label: '경험치' },
];
const METRIC_VALUE: Record<Metric, (g: GroundStat) => number> = {
  profit: (g) => g.mesoPerHour + g.fragmentValuePerHour,
  fragments: (g) => g.fragmentsPerHour,
  exp: (g) => g.expPerHour ?? 0,
};
const MEDALS = [
  'bg-gradient-to-br from-amber-200 to-amber-600 text-amber-950 shadow-[0_0_14px_rgba(255,207,90,0.5)]',
  'bg-gradient-to-br from-zinc-100 to-zinc-400 text-zinc-900',
  'bg-gradient-to-br from-orange-300 to-orange-800 text-orange-950',
];

function GroundRanking({ logs, expLogs, expName }: { logs: HuntingLog[]; expLogs: HuntingLog[]; expName: string | null }) {
  const [metric, setMetric] = useState<Metric>('profit');
  const valueOf = METRIC_VALUE[metric];
  const rows = useMemo(
    () =>
      rankGrounds(metric === 'exp' ? expLogs : logs)
        .filter((g) => metric !== 'exp' || g.expPerHour !== null)
        .sort((a, b) => METRIC_VALUE[metric](b) - METRIC_VALUE[metric](a))
        .slice(0, TOP_GROUNDS),
    [logs, expLogs, metric],
  );
  const max = Math.max(...rows.map(valueOf), Number.MIN_VALUE);
  const width = (value: number) => ({ width: `${(value / max) * 100}%` });

  return (
    <section className="card p-4 sm:p-5" aria-label="사냥터 순위">
      <CardTitle side={<Segmented label="순위 기준" options={METRICS} value={metric} onChange={setMetric} />}>사냥터 순위</CardTitle>
      {rows.length === 0 ? (
        <Empty />
      ) : (
        <ol className="space-y-3">
          {rows.map((g, i) => (
            <li key={g.ground} className="grid grid-cols-[1.75rem_4.75rem_minmax(0,1fr)_4.25rem] items-center gap-2 text-sm">
              <span className={`flex size-7 items-center justify-center rounded-full text-sm font-extrabold ${MEDALS[i] ?? 'bg-slate-800 text-slate-300'}`}>
                {i + 1}
              </span>
              <b className="truncate text-slate-50" title={`${g.ground} · ${g.count}회 · ${formatDuration(g.minutes)}`}>
                {g.ground}
              </b>
              <span className="flex h-4 gap-0.5" aria-hidden>
                {metric === 'profit' ? (
                  <>
                    {g.mesoPerHour > 0 && (
                      <i className={`bg-chart-meso ${g.fragmentValuePerHour > 0 ? '' : 'rounded-r'}`} style={width(g.mesoPerHour)} />
                    )}
                    {g.fragmentValuePerHour > 0 && <i className="rounded-r bg-maple-erda" style={width(g.fragmentValuePerHour)} />}
                  </>
                ) : (
                  <i className={`rounded-r ${metric === 'exp' ? 'bg-chart-exp' : 'bg-maple-erda'}`} style={width(valueOf(g))} />
                )}
              </span>
              <b className="text-right text-slate-50">
                {metric === 'profit' ? formatMesoShort(valueOf(g)) : metric === 'exp' ? formatExp(g.expPerHour) : formatFragments(valueOf(g))}
              </b>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-3 text-[13px] text-slate-400">
        시간당 평균 · 상위 {TOP_GROUNDS}곳{metric === 'exp' && expName ? ` · ${expName} 기준` : ''}
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 재획 잔디                                                            */
/* ------------------------------------------------------------------ */

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const HEAT = [
  { label: '0분', cls: 'bg-slate-800 text-slate-400' },
  { label: '1~59분', cls: 'bg-[#5b2f93] text-white' },
  { label: '60~119분', cls: 'bg-[#8440c9] text-white' },
  { label: '120분+', cls: 'bg-[#c58bff] text-[#1b0b33]' },
];

function heatLevel(minutes: number): number {
  if (minutes <= 0) return 0;
  if (minutes < 60) return 1;
  return minutes < 120 ? 2 : 3;
}

function Heatmap({ logs, period }: { logs: HuntingLog[]; period: PeriodFilter }) {
  const today = new Date();
  const [offset, setOffset] = useState(0);
  // 전체 기간에서만 달을 넘겨볼 수 있다
  const view = monthStart(today, period === 'all' ? offset : period === 'lastMonth' ? -1 : 0);
  const days = useMemo(() => {
    const map = new Map<string, HuntingLog[]>();
    for (const l of logs) {
      const key = toLocalDateKey(l.hunted_at);
      map.set(key, [...(map.get(key) ?? []), l]);
    }
    return map;
  }, [logs]);

  const month = Array.from({ length: new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate() }, (_, i) => {
    const key = toLocalDateKey(new Date(view.getFullYear(), view.getMonth(), i + 1));
    return { key, summary: summarizeLogs(days.get(key) ?? []) };
  });
  const active = month.filter((d) => d.summary.count > 0);
  const nav = (delta: number, label: string, icon: ReactNode) => (
    <button
      type="button"
      className="flex size-9 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-700/60 hover:text-white"
      onClick={() => setOffset((o) => o + delta)}
      aria-label={label}
    >
      {icon}
    </button>
  );

  return (
    <section className="card p-4 sm:p-5" aria-label="재획 잔디">
      <CardTitle
        side={
          <span className="flex items-center gap-1 text-sm font-semibold text-slate-200">
            {period === 'all' && nav(-1, '이전 달', <ChevronLeft className="size-4" />)}
            {view.getFullYear()}년 {view.getMonth() + 1}월
            {period === 'all' && nav(1, '다음 달', <ChevronRight className="size-4" />)}
          </span>
        }
      >
        재획 잔디
      </CardTitle>
      <div className="grid grid-cols-7 gap-1 text-center text-[13px]">
        {WEEKDAYS.map((w) => (
          <span key={w} className="text-slate-400">
            {w}
          </span>
        ))}
        {Array.from({ length: view.getDay() }, (_, i) => (
          <span key={i} aria-hidden />
        ))}
        {month.map(({ key, summary }, i) => {
          const text = summary.count > 0 ? `${formatDuration(summary.totalMinutes)} · ${summary.count}회` : '기록 없음';
          return (
            <button
              key={key}
              type="button"
              aria-label={`${formatDateKey(key)} · ${text}`}
              className={`group relative h-10 rounded-lg font-semibold outline-none focus-visible:ring-2 focus-visible:ring-maple-orange ${
                HEAT[heatLevel(summary.totalMinutes)].cls
              } ${key === toLocalDateKey(today) ? 'ring-1 ring-maple-orange' : ''}`}
            >
              {i + 1}
              <Tip position={((view.getDay() + i) % 7) / 6}>
                <b className="block text-slate-50">{formatDateKey(key)}</b>
                {text}
                {summary.count > 0 && (
                  <>
                    <br />
                    수익 {formatMesoShort(summary.totalProfit)}
                  </>
                )}
              </Tip>
            </button>
          );
        })}
      </div>
      <footer className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-2 text-xs text-slate-400">
        <span>
          {active.length}일 사냥 · 총 {formatDuration(active.reduce((acc, d) => acc + d.summary.totalMinutes, 0))}
        </span>
        <span className="flex flex-wrap gap-x-2.5">
          {HEAT.map((h) => (
            <span key={h.label}>
              <Swatch className={h.cls} />
              {h.label}
            </span>
          ))}
        </span>
      </footer>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 인생 재획 · 메획/아획                                                 */
/* ------------------------------------------------------------------ */

function HallOfFame({ logs }: { logs: HuntingLog[] }) {
  const best = useMemo(() => findBests(logs), [logs]);
  const where = (log: HuntingLog) => `${log.hunting_ground} · ${formatDateKey(toLocalDateKey(log.hunted_at))}`;
  const items = [
    ['최고 시급', best.hourly && formatMesoShort(best.hourly.value), best.hourly && where(best.hourly.log)],
    ['하루 최고 수익', best.day && formatMesoShort(best.day.profit), best.day && formatDateKey(best.day.key)],
    ['시간당 최다 조각', best.fragments && formatFragments(best.fragments.value), best.fragments && where(best.fragments.log)],
    ['최장 연속 사냥', best.streak > 0 ? `${best.streak}일` : null, best.streak > 0 ? '하루도 안 쉰 기록' : null],
  ];
  return (
    <section aria-label="인생 재획">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-50">
          <Trophy className="size-5 text-amber-300" aria-hidden />
          인생 재획
        </h3>
        <p className="text-[13px] text-slate-400">전체 기간 최고 기록</p>
      </header>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {items.map(([label, value, sub]) => (
          <div key={label} className="card-gold p-4">
            <p className="text-sm font-semibold text-slate-300">{label}</p>
            <p className="my-0.5 text-[clamp(1.25rem,2.3vw,1.6rem)] font-bold text-slate-50">{value ?? '-'}</p>
            <p className="text-[13px] break-keep text-slate-400">{sub ?? '아직 기록이 없어요'}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function RateComparison({ logs }: { logs: HuntingLog[] }) {
  const rows = useMemo(() => compareRates(logs), [logs]);
  const maxMeso = Math.max(...rows.map((r) => r.mesoPerHour), 1);
  const maxFragments = Math.max(...rows.map((r) => r.fragmentsPerHour), 1);
  const rate = (v: number | null) => (v === null ? '미입력' : `${v}%`);
  const bar = (share: number, cls: string, text: string) => (
    <div className="grid grid-cols-[minmax(0,1fr)_4rem] items-center gap-2 text-right">
      <i className={`block h-3 rounded-r ${cls}`} style={{ width: `${share * 100}%` }} aria-hidden />
      {text}
    </div>
  );
  return (
    <section className="card p-4 sm:p-5" aria-label="메획·아획별 효율">
      <CardTitle>메획·아획별 효율</CardTitle>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-400">기록에 메획과 아획을 적으면 세팅별로 비교해드려요.</p>
      ) : (
        <table className="w-full table-fixed text-sm">
          <thead>
            <tr className="border-b border-slate-700 text-[13px] text-slate-400">
              <th className="w-[28%] py-2 text-left font-semibold">메획 / 아획</th>
              <th className="py-2 text-right font-semibold">시간당 순메소</th>
              <th className="py-2 pl-3 text-right font-semibold">시간당 조각</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.mesoRate}/${r.dropRate}`} className="border-b border-slate-700/50 last:border-0">
                <td className="py-2.5 break-keep">
                  <b className="text-slate-50">
                    {rate(r.mesoRate)} / {rate(r.dropRate)}
                  </b>
                  <span className="block text-[13px] text-slate-400">{r.count}회</span>
                </td>
                <td>{bar(r.mesoPerHour / maxMeso, 'bg-chart-meso', formatMesoShort(r.mesoPerHour))}</td>
                <td className="pl-3">{bar(r.fragmentsPerHour / maxFragments, 'bg-maple-erda', formatFragments(r.fragmentsPerHour))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 대시보드                                                             */
/* ------------------------------------------------------------------ */

export default function DashboardStats() {
  const { logs: allLogs, filter, setFilter, characters, selectedCharacter } = useMapleLog();
  const logs = useFilteredLogs();
  const characterLogs = useCharacterLogs();
  const s = useMemo(() => summarizeLogs(logs), [logs]);

  const { profitRate, hourlyRate } = useMemo(() => {
    if (filter.period !== 'month') return { profitRate: null, hourlyRate: null };
    const previous = summarizeLogs(lastMonthToDate(characterLogs, new Date()));
    return {
      profitRate: changeRate(s.totalProfit, previous.totalProfit),
      hourlyRate: changeRate(s.weightedHourlyProfit, previous.weightedHourlyProfit),
    };
  }, [filter.period, characterLogs, s]);

  // 레벨마다 1%의 크기가 달라 경험치는 한 캐릭터로만 계산한다
  const expCharacter = characters.find((c) => c.id === filter.characterId) ?? selectedCharacter;
  const expLogs = useMemo(
    () => (expCharacter ? logs.filter((l) => l.character_id === expCharacter.id) : logs),
    [logs, expCharacter],
  );
  const expName = expCharacter?.nickname ?? null;

  if (allLogs.length === 0) return null;

  return (
    <section className="space-y-4" aria-label="통계 대시보드">
      <Segmented label="기간" options={PERIODS} value={filter.period} onChange={(period) => setFilter({ period })} />
      <CharacterCards />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Hero logs={logs} period={filter.period} profitRate={profitRate} />
        <div className="grid grid-cols-2 gap-3">
          <Kpi
            label="평균 시급"
            value={s.count > 0 ? formatMesoShort(s.weightedHourlyProfit) : '-'}
            sub={s.count > 0 && hourlyRate !== null ? `지난달보다 ${arrow(hourlyRate)}` : '총수익 ÷ 총시간'}
          />
          <Kpi
            label="솔 에르다 조각"
            value={`${formatNumber(s.totalFragments)}개`}
            sub={s.totalMinutes > 0 ? `시간당 ${formatFragments(s.totalFragments / (s.totalMinutes / 60))}` : '기록 없음'}
          />
          <Kpi label="시간당 경험치" value={formatExp(hourlyExp(expLogs))} sub={expName ? `${expName} 기준` : '경험치를 적은 기록 기준'} />
          <Kpi label="사냥 시간" value={formatDuration(s.totalMinutes)} sub={`${formatNumber(s.count)}회 기록`} />
        </div>
      </div>
      <GoalCard />
      <TimelineChart logs={logs} period={filter.period} />
      <div className="grid gap-4 lg:grid-cols-2">
        <GroundRanking logs={logs} expLogs={expLogs} expName={expName} />
        <Heatmap logs={logs} period={filter.period} />
      </div>
      <HallOfFame logs={characterLogs} />
      <RateComparison logs={logs} />
    </section>
  );
}
