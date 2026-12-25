import { ChevronLeft, ChevronRight, Trophy } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useCharacterLogs, useFilteredLogs, useMapleLog } from '../context/MapleLogContext';
import type { HuntingLog, PeriodFilter } from '../types/maple';
import { formatDuration, formatMesoShort, formatNumber, summarizeLogs, toLocalDateKey } from '../utils/format';
import {
  changeRate,
  compareRates,
  findBests,
  hourlyExp,
  lastMonthToDate,
  monthStart,
  rankGrounds,
  type GroundStat,
} from '../utils/stats';
import {
  CardTitle,
  DashboardFilters,
  Empty,
  formatDateKey,
  formatRate,
  Hero,
  Kpi,
  Segmented,
  ShareBar,
  Swatch,
  Tip,
  TimelineChart,
} from './DashboardParts';

const TOP_GROUNDS = 10;

const formatExp = (value: number | null) => (value === null ? '-' : `${formatNumber(value, 3)}%`);
const formatFragments = (value: number) => `${formatNumber(value, 1)}개`;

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
  'bg-gradient-to-br from-amber-200 to-amber-500 text-amber-950 shadow-md shadow-amber-500/40',
  'bg-gradient-to-br from-zinc-100 to-zinc-400 text-zinc-900',
  'bg-gradient-to-br from-orange-200 to-orange-500 text-orange-950',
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
              <span className={`flex size-7 items-center justify-center rounded-full text-sm font-extrabold ${MEDALS[i] ?? 'bg-slate-100 text-slate-600'}`}>
                {i + 1}
              </span>
              <b className="truncate text-slate-900" title={`${g.ground} · ${g.count}회 · ${formatDuration(g.minutes)}`}>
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
              <b className="text-right text-slate-900">
                {metric === 'profit' ? formatMesoShort(valueOf(g)) : metric === 'exp' ? formatExp(g.expPerHour) : formatFragments(valueOf(g))}
              </b>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-3 text-[13px] text-slate-500">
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
  { label: '0분', cls: 'bg-slate-100 text-slate-500' },
  { label: '1~59분', cls: 'bg-[#E4D2FB] text-slate-800' },
  { label: '60~119분', cls: 'bg-[#BD8CF5] text-slate-900' },
  { label: '120분+', cls: 'bg-[#7E22CE] text-white' },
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
      className="flex size-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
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
          <span className="flex items-center gap-1 text-sm font-semibold text-slate-700">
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
          <span key={w} className="text-slate-500">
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
                <b className="block text-slate-900">{formatDateKey(key)}</b>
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
      <footer className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-2 text-xs text-slate-500">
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
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Trophy className="size-5 text-amber-600" aria-hidden />
          인생 재획
        </h3>
        <p className="text-[13px] text-slate-500">전체 기간 최고 기록</p>
      </header>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {items.map(([label, value, sub]) => (
          <div key={label} className="card-gold p-4">
            <p className="text-sm font-semibold text-slate-600">{label}</p>
            <p className="my-0.5 text-[clamp(1.25rem,2.3vw,1.6rem)] font-bold text-slate-900">{value ?? '-'}</p>
            <p className="text-[13px] break-keep text-slate-500">{sub ?? '아직 기록이 없어요'}</p>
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
        <p className="py-6 text-center text-sm text-slate-500">기록에 메획과 아획을 적으면 세팅별로 비교해드려요.</p>
      ) : (
        <table className="w-full table-fixed text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-[13px] text-slate-500">
              <th className="w-[28%] py-2 text-left font-semibold">메획 / 아획</th>
              <th className="py-2 text-right font-semibold">시간당 순메소</th>
              <th className="py-2 pl-3 text-right font-semibold">시간당 조각</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.mesoRate}/${r.dropRate}`} className="border-b border-slate-200 last:border-0">
                <td className="py-2.5 break-keep">
                  <b className="text-slate-900">
                    {rate(r.mesoRate)} / {rate(r.dropRate)}
                  </b>
                  <span className="block text-[13px] text-slate-500">{r.count}회</span>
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
/* 사냥 탭 대시보드                                                      */
/* ------------------------------------------------------------------ */

export default function HuntingDashboard() {
  const { logs: allLogs, filter, characters, selectedCharacter } = useMapleLog();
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
    <section className="space-y-4" aria-label="사냥 대시보드">
      <DashboardFilters logs={allLogs} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Hero title="사냥 수익" total={s.totalProfit} rate={profitRate}>
          <ShareBar
            parts={[
              { label: '순메소', value: s.totalMeso, swatch: 'bg-chart-meso', icon: 'meso' },
              { label: '조각', value: s.totalFragmentValue, swatch: 'bg-maple-erda', icon: 'fragment' },
            ]}
          />
        </Hero>
        <div className="grid grid-cols-2 gap-3">
          <Kpi
            icon="meso"
            label="평균 시급"
            value={s.count > 0 ? formatMesoShort(s.weightedHourlyProfit) : '-'}
            sub={s.count > 0 && hourlyRate !== null ? `지난달보다 ${formatRate(hourlyRate)}` : '총수익 ÷ 총시간'}
          />
          <Kpi
            icon="fragment"
            label="솔 에르다 조각"
            value={`${formatNumber(s.totalFragments)}개`}
            sub={s.totalMinutes > 0 ? `시간당 ${formatFragments(s.totalFragments / (s.totalMinutes / 60))}` : '기록 없음'}
          />
          <Kpi
            icon="exp"
            label="시간당 경험치"
            value={formatExp(hourlyExp(expLogs))}
            sub={expName ? `${expName} 기준` : '경험치를 적은 기록 기준'}
          />
          <Kpi label="사냥 시간" value={formatDuration(s.totalMinutes)} sub={`${formatNumber(s.count)}회 기록`} />
        </div>
      </div>
      <TimelineChart logs={logs} showHours />
      <div className="grid gap-4 lg:grid-cols-2">
        <GroundRanking logs={logs} expLogs={expLogs} expName={expName} />
        <Heatmap logs={logs} period={filter.period} />
      </div>
      <HallOfFame logs={characterLogs} />
      <RateComparison logs={logs} />
    </section>
  );
}
