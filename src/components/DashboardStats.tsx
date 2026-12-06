import { BarChart3, CalendarDays, ChevronLeft, ChevronRight, Clock, Coins, Gem, TrendingUp } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useFilteredLogs, useMapleLog } from '../context/MapleLogContext';
import type { HuntingLog, PeriodFilter } from '../types/maple';
import {
  calcFragmentValue,
  calcHourlyProfit,
  formatDuration,
  formatMeso,
  formatMesoCompact,
  formatNumber,
  summarizeLogs,
  toLocalDateKey,
} from '../utils/format';

/* ------------------------------------------------------------------ */
/* 필터 바                                                              */
/* ------------------------------------------------------------------ */

function FilterBar() {
  const { filter, setFilter, characters } = useMapleLog();
  const periods: { value: PeriodFilter; label: string }[] = [
    { value: 'month', label: '이번 달' },
    { value: 'all', label: '전체' },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex rounded-lg border border-slate-700/70 bg-slate-900/60 p-0.5" role="radiogroup" aria-label="기간">
        {periods.map((p) => (
          <button
            key={p.value}
            type="button"
            role="radio"
            aria-checked={filter.period === p.value}
            onClick={() => setFilter({ period: p.value })}
            className={`rounded-md px-3 py-1.5 text-sm font-semibold transition ${
              filter.period === p.value ? 'bg-maple-orange text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <label htmlFor="filter-character" className="sr-only">
        캐릭터 필터
      </label>
      <select
        id="filter-character"
        className="input w-auto min-w-36 py-1.5"
        value={filter.characterId ?? ''}
        onChange={(e) => setFilter({ characterId: e.target.value || null })}
      >
        <option value="">전체 캐릭터</option>
        {characters.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nickname}
          </option>
        ))}
      </select>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* KPI 카드                                                             */
/* ------------------------------------------------------------------ */

function KpiCard({
  icon,
  label,
  value,
  unit,
  sub,
  accent,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  unit?: string;
  sub?: string;
  accent: string;
}) {
  return (
    <div className="card relative overflow-hidden p-4">
      <div className={`absolute inset-x-0 top-0 h-0.5 ${accent}`} aria-hidden />
      <p className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
        {icon}
        {label}
      </p>
      <p className="mt-2 text-lg leading-tight font-bold break-keep text-slate-50 sm:text-xl">
        {value}
        {unit && <span className="ml-1 text-xs font-medium text-slate-400">{unit}</span>}
      </p>
      {sub && <p className="mt-1 text-[11px] text-slate-500">{sub}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 잔디 히트맵                                                          */
/* ------------------------------------------------------------------ */

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** 0분 / 1~59분 / 60~119분 / 120분 이상 */
function heatLevel(minutes: number): 0 | 1 | 2 | 3 {
  if (minutes <= 0) return 0;
  if (minutes < 60) return 1;
  if (minutes < 120) return 2;
  return 3;
}

const HEAT_CLASS = [
  'bg-slate-700/40 text-slate-500',
  'bg-maple-erda/30 text-purple-100',
  'bg-maple-erda/60 text-white',
  'bg-maple-erda text-white shadow-[0_0_10px_rgba(168,85,247,0.45)]',
] as const;

interface DayTotal {
  minutes: number;
  count: number;
  profit: number;
}

function Heatmap({ logs, period }: { logs: HuntingLog[]; period: PeriodFilter }) {
  const today = new Date();
  const [cursor, setCursor] = useState(() => ({ y: today.getFullYear(), m: today.getMonth() }));
  // '이번 달' 필터에서는 이번 달로 고정
  const view = period === 'month' ? { y: today.getFullYear(), m: today.getMonth() } : cursor;
  const todayKey = toLocalDateKey(today);

  const totals = useMemo(() => {
    const map = new Map<string, DayTotal>();
    for (const l of logs) {
      const key = toLocalDateKey(l.hunted_at); // 사용자 로컬 날짜 기준
      const t = map.get(key) ?? { minutes: 0, count: 0, profit: 0 };
      t.minutes += l.duration_minutes;
      t.count += 1;
      t.profit += l.pure_meso + calcFragmentValue(l);
      map.set(key, t);
    }
    return map;
  }, [logs]);

  const firstWeekday = new Date(view.y, view.m, 1).getDay();
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  let monthMinutes = 0;
  let activeDays = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const t = totals.get(toLocalDateKey(new Date(view.y, view.m, d)));
    if (t) {
      monthMinutes += t.minutes;
      activeDays += 1;
    }
  }

  const move = (delta: number) =>
    setCursor((c) => {
      const d = new Date(c.y, c.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });

  return (
    <div className="card p-4 sm:p-5">
      <header className="mb-3 flex items-center gap-2">
        <CalendarDays className="size-5 text-maple-erda" aria-hidden />
        <h3 className="flex-1 text-sm font-bold text-slate-100">재획 잔디</h3>
        {period === 'all' && (
          <button
            type="button"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-700/60 hover:text-slate-100"
            onClick={() => move(-1)}
            aria-label="이전 달"
          >
            <ChevronLeft className="size-4" />
          </button>
        )}
        <span className="min-w-20 text-center text-sm font-semibold tabular-nums text-slate-200">
          {view.y}. {String(view.m + 1).padStart(2, '0')}
        </span>
        {period === 'all' && (
          <button
            type="button"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-700/60 hover:text-slate-100"
            onClick={() => move(1)}
            aria-label="다음 달"
          >
            <ChevronRight className="size-4" />
          </button>
        )}
      </header>

      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium text-slate-500">
        {WEEKDAYS.map((w, i) => (
          <div key={w} className={i === 0 ? 'text-rose-400/70' : i === 6 ? 'text-sky-400/70' : ''}>
            {w}
          </div>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1" role="grid" aria-label="일별 재획 시간">
        {cells.map((day, idx) => {
          if (day === null) return <div key={`blank-${idx}`} aria-hidden />;
          const key = toLocalDateKey(new Date(view.y, view.m, day));
          const t = totals.get(key);
          const minutes = t?.minutes ?? 0;
          const col = idx % 7;
          const tipAlign = col <= 1 ? 'left-0' : col >= 5 ? 'right-0' : 'left-1/2 -translate-x-1/2';
          const label = `${view.m + 1}월 ${day}일 · ${minutes > 0 ? `${formatDuration(minutes)} (${t?.count}회)` : '기록 없음'}`;
          return (
            <button
              key={key}
              type="button"
              aria-label={label}
              data-level={heatLevel(minutes)}
              className={`group relative flex aspect-square items-center justify-center rounded-md text-[11px] font-semibold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-maple-orange ${
                HEAT_CLASS[heatLevel(minutes)]
              } ${key === todayKey ? 'ring-1 ring-maple-orange' : ''}`}
            >
              {day}
              <span
                role="tooltip"
                className={`pointer-events-none absolute bottom-full z-20 mb-1.5 hidden w-max max-w-[11rem] rounded-lg border border-slate-600 bg-slate-950 px-2.5 py-1.5 text-left text-[11px] leading-relaxed font-normal text-slate-200 shadow-xl group-hover:block group-focus:block ${tipAlign}`}
              >
                <b className="block font-semibold text-slate-50">
                  {view.m + 1}월 {day}일
                </b>
                {minutes > 0 ? (
                  <>
                    {formatDuration(minutes)} · {t?.count}회
                    <br />
                    수익 {formatMeso(t?.profit ?? 0)}
                  </>
                ) : (
                  '기록 없음'
                )}
              </span>
            </button>
          );
        })}
      </div>

      <footer className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <span>
          {activeDays}일 사냥 · 총 {formatDuration(monthMinutes)}
        </span>
        <span className="flex items-center gap-1">
          {['0분', '1~59분', '60~119분', '120분+'].map((txt, i) => (
            <span key={txt} className="flex items-center gap-0.5">
              <span className={`inline-block size-2.5 rounded-sm ${HEAT_CLASS[i].split(' ')[0]}`} aria-hidden />
              <span className="mr-1">{txt}</span>
            </span>
          ))}
        </span>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 사냥터 효율 차트                                                      */
/* ------------------------------------------------------------------ */

interface GroundStat {
  ground: string;
  mesoPerHour: number;
  fragPerHour: number;
  totalPerHour: number;
  minutes: number;
  count: number;
}

const COLOR_MESO = '#F97316';
const COLOR_FRAG = '#A855F7';

function buildGroundStats(logs: HuntingLog[]): GroundStat[] {
  const map = new Map<string, { meso: number; frag: number; minutes: number; count: number }>();
  for (const l of logs) {
    const g = map.get(l.hunting_ground) ?? { meso: 0, frag: 0, minutes: 0, count: 0 };
    g.meso += l.pure_meso;
    g.frag += calcFragmentValue(l);
    g.minutes += l.duration_minutes;
    g.count += 1;
    map.set(l.hunting_ground, g);
  }
  // 사냥터별 가중 평균: Σ수익 ÷ (Σ시간 / 60)
  return [...map.entries()]
    .map(([ground, g]) => {
      const mesoPerHour = calcHourlyProfit(g.meso, g.minutes);
      const fragPerHour = calcHourlyProfit(g.frag, g.minutes);
      return { ground, mesoPerHour, fragPerHour, totalPerHour: mesoPerHour + fragPerHour, minutes: g.minutes, count: g.count };
    })
    .sort((a, b) => b.totalPerHour - a.totalPerHour)
    .slice(0, 10);
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: unknown }> }) {
  const d = payload?.[0]?.payload as GroundStat | undefined;
  if (!active || !d) return null;
  return (
    <div className="rounded-lg border border-slate-600 bg-slate-950/95 px-3 py-2 text-xs text-slate-200 shadow-xl">
      <p className="mb-1 font-semibold text-slate-50">{d.ground}</p>
      <p className="flex justify-between gap-4">
        <span className="text-orange-300">순메소/h</span>
        <span className="tabular-nums">{formatMeso(d.mesoPerHour)}</span>
      </p>
      <p className="flex justify-between gap-4">
        <span className="text-purple-300">조각 환산/h</span>
        <span className="tabular-nums">{formatMeso(d.fragPerHour)}</span>
      </p>
      <p className="mt-1 flex justify-between gap-4 border-t border-slate-700 pt-1 font-semibold">
        <span>합계/h</span>
        <span className="tabular-nums">{formatMeso(d.totalPerHour)}</span>
      </p>
      <p className="mt-1 text-[10px] text-slate-500">
        {d.count}회 · {formatDuration(d.minutes)}
      </p>
    </div>
  );
}

function GroundChart({ logs }: { logs: HuntingLog[] }) {
  const data = useMemo(() => buildGroundStats(logs), [logs]);
  const height = Math.max(180, data.length * 44 + 60);

  return (
    <div className="card flex flex-col p-4 sm:p-5">
      <header className="mb-3 flex items-center gap-2">
        <BarChart3 className="size-5 text-maple-orange" aria-hidden />
        <h3 className="flex-1 text-sm font-bold text-slate-100">사냥터별 시간당 수익</h3>
        <span className="text-[11px] text-slate-500">가중 평균 · 상위 10곳</span>
      </header>
      {data.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-10 text-center text-sm text-slate-500">
          <BarChart3 className="size-8 text-slate-600" aria-hidden />
          표시할 기록이 없어요.
        </div>
      ) : (
        <div style={{ height }} className="w-full" data-testid="ground-chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 4 }} barCategoryGap="22%">
              <CartesianGrid horizontal={false} stroke="#334155" strokeDasharray="3 3" />
              <XAxis
                type="number"
                tickFormatter={(v: number) => formatMesoCompact(v)}
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                axisLine={{ stroke: '#475569' }}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="ground"
                width={78}
                tick={{ fill: '#CBD5E1', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v: string) => (v.length > 6 ? `${v.slice(0, 6)}…` : v)}
              />
              <Tooltip
                cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                content={({ active, payload }) => <ChartTooltip active={active} payload={payload} />}
              />
              <Legend
                verticalAlign="top"
                height={28}
                iconType="circle"
                iconSize={8}
                formatter={(value: string) => <span className="text-xs text-slate-300">{value}</span>}
              />
              <Bar dataKey="mesoPerHour" name="순메소" stackId="profit" fill={COLOR_MESO} />
              <Bar dataKey="fragPerHour" name="조각 환산" stackId="profit" fill={COLOR_FRAG} radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 대시보드                                                             */
/* ------------------------------------------------------------------ */

export default function DashboardStats() {
  const { filter } = useMapleLog();
  const logs = useFilteredLogs();
  const s = useMemo(() => summarizeLogs(logs), [logs]);

  return (
    <section className="space-y-4" aria-label="통계 대시보드">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-50">
          <TrendingUp className="size-5 text-maple-orange" aria-hidden />
          통계
        </h2>
        <FilterBar />
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard
          icon={<Clock className="size-3.5" aria-hidden />}
          label="총 재획 시간"
          value={formatDuration(s.totalMinutes)}
          sub={`${s.count}회 · ${formatNumber(s.totalMinutes / 120, 1)}재획`}
          accent="bg-sky-400"
        />
        <KpiCard
          icon={<Coins className="size-3.5" aria-hidden />}
          label="누적 실질 수익"
          value={formatMeso(s.totalProfit)}
          unit="메소"
          sub={`순메소 ${formatMesoCompact(s.totalMeso)} + 조각 ${formatMesoCompact(s.totalFragmentValue)}`}
          accent="bg-maple-orange"
        />
        <KpiCard
          icon={<TrendingUp className="size-3.5" aria-hidden />}
          label="평균 시간당 수익"
          value={s.totalMinutes > 0 ? formatMeso(s.weightedHourlyProfit) : '-'}
          unit={s.totalMinutes > 0 ? '메소/h' : undefined}
          sub="가중 평균 (총 수익 ÷ 총 시간)"
          accent="bg-amber-300"
        />
        <KpiCard
          icon={<Gem className="size-3.5" aria-hidden />}
          label="총 획득 조각"
          value={formatNumber(s.totalFragments)}
          unit="개"
          sub={`환산 ${formatMeso(s.totalFragmentValue)} 메소`}
          accent="bg-maple-erda"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Heatmap logs={logs} period={filter.period} />
        <GroundChart logs={logs} />
      </div>
    </section>
  );
}
