import { Trash2, Users } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useMapleLog } from '../context/MapleLogContext';
import type { ItemIconName } from '../services/gameIcons';
import type { BossClear, HuntingLog, PeriodFilter } from '../types/maple';
import { calcBossShare } from '../utils/bosses';
import { calcTotalProfit, formatDuration, formatMesoShort, formatNumber } from '../utils/format';
import { buildTimeline, isInPeriod, type TimelineBucket } from '../utils/stats';
import { CharacterAvatar } from './CharacterHeader';
import { ItemIcon } from './GameIcon';

/** 전체·사냥·보스 탭이 함께 쓰는 필터, 카드, 차트 */

const PERIODS: { value: PeriodFilter; label: string }[] = [
  { value: 'month', label: '이번 달' },
  { value: 'lastMonth', label: '지난달' },
  { value: 'all', label: '전체' },
];

export const formatDateKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return d ? `${m}월 ${d}일` : `${y}년 ${m}월`;
};
export const formatRate = (rate: number) => `${rate < 0 ? '▼' : '▲'} ${formatNumber(Math.abs(rate))}%`;

/* ------------------------------------------------------------------ */
/* 공통 조각                                                            */
/* ------------------------------------------------------------------ */

export function Segmented<T extends string>({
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
    <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-10 rounded-[10px] px-3 text-sm font-semibold transition ${
            value === o.value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 부모(group)에 마우스를 올리거나 포커스하면 뜨는 설명. 화면 끝에서는 안쪽으로 붙인다. */
export function Tip({ position, children }: { position: number; children: ReactNode }) {
  const align = position < 0.3 ? 'left-0' : position > 0.7 ? 'right-0' : 'left-1/2 -translate-x-1/2';
  return (
    <span
      role="tooltip"
      className={`pointer-events-none absolute bottom-full z-20 mb-1.5 hidden w-max max-w-44 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-xs leading-relaxed font-normal text-slate-700 shadow-xl group-hover:block group-focus:block ${align}`}
    >
      {children}
    </span>
  );
}

export function CardTitle({ children, side }: { children: ReactNode; side?: ReactNode }) {
  return (
    <header className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h3 className="text-base font-bold text-slate-900">{children}</h3>
      {side}
    </header>
  );
}

export function Swatch({ className }: { className: string }) {
  return <i className={`mr-1.5 inline-block size-2.5 rounded-sm ${className}`} aria-hidden />;
}

export function Empty() {
  return <p className="py-10 text-center text-sm text-slate-500">이 기간에는 기록이 없어요.</p>;
}

/** 한 번 더 눌러야 지워지는 삭제 버튼 */
export function DeleteButton({ onConfirm, compact = false }: { onConfirm: () => void; compact?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      onClick={() => (armed ? onConfirm() : setArmed(true))}
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold transition ${
        armed ? 'bg-rose-600 text-white' : 'text-slate-500 hover:bg-rose-500/10 hover:text-rose-700'
      }`}
      aria-label={armed ? '삭제 확인' : '기록 삭제'}
      title={armed ? '한 번 더 누르면 삭제됩니다' : '삭제'}
    >
      <Trash2 className="size-4" aria-hidden />
      {armed ? '삭제' : compact ? null : <span className="sr-only">삭제</span>}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* 기간·캐릭터 필터                                                      */
/* ------------------------------------------------------------------ */

/** 캐릭터 카드의 금액은 넘겨받은 기록(사냥, 보스 또는 둘 다)으로 계산한다 */
export function DashboardFilters({ logs = [], clears = [] }: { logs?: HuntingLog[]; clears?: BossClear[] }) {
  const { characters, filter, setFilter, selectCharacter } = useMapleLog();
  const incomes = useMemo(() => {
    const now = new Date();
    const map = new Map<string | null, number>();
    const add = (id: string | null, at: string, value: number) => {
      if (isInPeriod(at, filter.period, now)) map.set(id, (map.get(id) ?? 0) + value);
    };
    for (const l of logs) add(l.character_id, l.hunted_at, calcTotalProfit(l));
    for (const c of clears) add(c.character_id, c.cleared_at, calcBossShare(c));
    return map;
  }, [logs, clears, filter.period]);

  const total = [...incomes.values()].reduce((a, b) => a + b, 0);
  const card = (active: boolean) =>
    `flex min-h-16 items-center gap-2.5 rounded-2xl border px-3 py-2 text-left transition ${
      active ? 'border-orange-400 bg-orange-50 shadow-md shadow-orange-500/15' : 'border-slate-200 bg-white hover:border-slate-300'
    }`;

  return (
    <>
      <Segmented label="기간" options={PERIODS} value={filter.period} onChange={(period) => setFilter({ period })} />
      {characters.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4" role="group" aria-label="캐릭터 필터">
          <button
            type="button"
            aria-pressed={filter.characterId === null}
            className={card(filter.characterId === null)}
            onClick={() => setFilter({ characterId: null })}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-maple-erda to-maple-orange">
              <Users className="size-5 text-white" aria-hidden />
            </span>
            <span className="min-w-0">
              <b className="block truncate text-sm text-slate-900">전체 캐릭터</b>
              <span className="block text-[13px] text-slate-600">{formatMesoShort(total)}</span>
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
                <b className="block truncate text-sm text-slate-900">{c.nickname}</b>
                <span className="block truncate text-[13px] text-slate-600">
                  {/* 좁은 화면에서는 수익이 잘리지 않도록 레벨을 숨긴다 */}
                  <span className="hidden sm:inline">Lv.{c.level} · </span>
                  {formatMesoShort(incomes.get(c.id) ?? 0)}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 총수익 · 핵심 숫자                                                    */
/* ------------------------------------------------------------------ */

export function Hero({
  title,
  total,
  rate,
  children,
}: {
  title: string;
  total: number;
  /** 지난달 같은 기간 대비 증감률. 비교하지 않으면 null */
  rate: number | null;
  children: ReactNode;
}) {
  const { filter } = useMapleLog();
  return (
    <section className="card-hero flex flex-col justify-between gap-5 p-4 sm:p-5" aria-label="총수익">
      <div>
        <p className="text-sm font-semibold text-slate-600">
          {filter.period === 'all' ? '전체 기간' : PERIODS.find((p) => p.value === filter.period)?.label} {title}
        </p>
        <p
          className="mt-1 flex items-center gap-3 text-[clamp(2.4rem,6.5vw,4.25rem)] leading-none font-extrabold tracking-tight text-slate-900"
          title={`${formatNumber(total)} 메소`}
        >
          <ItemIcon name="meso" className="size-[0.8em]" />
          {formatMesoShort(total)}
        </p>
        <p className="mt-3">
          {rate !== null ? (
            <span
              className={`rounded-full px-2.5 py-1 text-[13px] font-bold ${
                rate < 0 ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {formatRate(rate)} 지난달 같은 기간보다
            </span>
          ) : (
            <span className="text-[13px] text-slate-600">{formatNumber(total)} 메소</span>
          )}
        </p>
      </div>
      <div>{children}</div>
    </section>
  );
}

/** 총수익이 무엇으로 이루어졌는지 보여주는 막대와 범례 */
export function ShareBar({ parts }: { parts: { label: string; value: number; swatch: string; icon: ItemIconName }[] }) {
  const total = parts.reduce((acc, p) => acc + p.value, 0);
  return (
    <>
      {total > 0 && (
        <div className="mb-2 flex h-4 gap-0.5" aria-hidden>
          {parts.map((p) => p.value > 0 && <i key={p.label} className={`rounded ${p.swatch}`} style={{ flexGrow: p.value / total }} />)}
        </div>
      )}
      <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
        {parts.map((p) => (
          <span key={p.label}>
            <Swatch className={p.swatch} />
            <ItemIcon name={p.icon} className="mr-1 size-5 align-[-0.3em]" />
            {p.label} <b className="text-slate-900">{formatMesoShort(p.value)}</b>{' '}
            {formatNumber(total > 0 ? (p.value / total) * 100 : 0)}%
          </span>
        ))}
      </p>
    </>
  );
}

export function Kpi({ label, value, sub, icon }: { label: string; value: string; sub: string; icon?: ItemIconName }) {
  return (
    <div className="card flex flex-col justify-between gap-1 p-4">
      <p className="flex min-h-7 items-center gap-1.5 text-sm font-semibold break-keep text-slate-600">
        {icon && <ItemIcon name={icon} className="size-7" />}
        {label}
      </p>
      <p className="text-[clamp(1.3rem,2.5vw,1.75rem)] leading-tight font-bold tracking-tight text-slate-900">{value}</p>
      <p className="text-[13px] break-keep text-slate-500">{sub}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 차트                                                                */
/* ------------------------------------------------------------------ */

/** 0부터 max 를 넘는 값까지 1·2·5 단위로 떨어지는 눈금 (최대 5칸) */
export function niceScale(max: number): { top: number; ticks: number[] } {
  const base = 10 ** Math.floor(Math.log10(max / 4.5));
  const step = [1, 2, 5, 10].map((n) => n * base).find((n) => max / n <= 4.5) ?? base * 10;
  const lines = Math.ceil(max / step);
  return { top: step * lines, ticks: Array.from({ length: lines + 1 }, (_, i) => i * step) };
}

export function GridLine({ at, label }: { at: number; label: string }) {
  return (
    <div className="absolute inset-x-0 border-t border-slate-200" style={{ bottom: `${at}%` }} aria-hidden>
      <span className="absolute right-full mr-2 -translate-y-1/2 text-xs whitespace-nowrap text-slate-500">{label}</span>
    </div>
  );
}

const SERIES = [
  { key: 'meso', label: '순메소', swatch: 'bg-chart-meso' },
  { key: 'fragmentValue', label: '조각 환산', swatch: 'bg-maple-erda' },
  { key: 'boss', label: '보스 결정', swatch: 'bg-chart-boss' },
] as const;

/** 날짜별 수익. clears 를 넘기면 보스 수익을 쌓고, showHours 면 아래에 사냥 시간을 그린다 */
export function TimelineChart({
  logs,
  clears,
  showHours = false,
}: {
  logs: HuntingLog[];
  clears?: BossClear[];
  showHours?: boolean;
}) {
  const { period } = useMapleLog().filter;
  const { unit, buckets } = useMemo(() => buildTimeline(logs, period, new Date(), clears), [logs, clears, period]);
  const series = SERIES.filter((s) => s.key !== 'boss' || clears);
  const totalOf = (b: TimelineBucket) => b.meso + b.fragmentValue + b.boss;
  const { top, ticks } = niceScale(Math.max(...buckets.map(totalOf), 1));
  const topHours = Math.max(2, Math.ceil(Math.max(...buckets.map((b) => b.minutes)) / 120) * 2);

  const labelEvery = unit === 'day' && buckets.length <= 31 ? 5 : Math.ceil(buckets.length / 6);
  const axisLabel = ({ date }: TimelineBucket) => {
    const month = date.getMonth() + 1;
    if (unit === 'month') return `${String(date.getFullYear()).slice(2)}.${month}`;
    return period === 'all' ? `${month}/${date.getDate()}` : `${date.getDate()}일`;
  };
  /** 막대에 마우스를 올렸을 때와 화면 낭독기가 읽는 내용 */
  const details = (b: TimelineBucket) => [
    `총수익 ${formatMesoShort(totalOf(b))}`,
    ...(b.minutes > 0
      ? [
          `순메소 ${formatMesoShort(b.meso)}`,
          `조각 ${formatMesoShort(b.fragmentValue)}`,
          `사냥 ${formatDuration(b.minutes)} · ${b.grounds.join(', ')}`,
        ]
      : []),
    ...(b.bossCount > 0 ? [`보스 ${formatMesoShort(b.boss)} · ${b.bossCount}마리`] : []),
  ];

  return (
    <section className="card p-4 sm:p-5" aria-label="날짜별 수익">
      <CardTitle
        side={
          <p className="flex flex-wrap gap-x-4 text-sm text-slate-600">
            {series.map((s) => (
              <span key={s.key}>
                <Swatch className={s.swatch} />
                {s.label}
              </span>
            ))}
          </p>
        }
      >
        {unit === 'month' ? '월별 수익' : '날짜별 수익'}
      </CardTitle>
      {logs.length === 0 && !clears?.length ? (
        <Empty />
      ) : (
        <>
          <div className="relative ml-13 h-52">
            {ticks.map((value) => (
              <GridLine key={value} at={(value / top) * 100} label={formatMesoShort(value)} />
            ))}
            <div className="absolute inset-0 flex gap-0.5">
              {buckets.map((b, i) => {
                const title = formatDateKey(b.key);
                const lines = b.minutes > 0 || b.bossCount > 0 ? details(b) : ['기록 없음'];
                // 위에서부터 그리므로 보스, 조각, 메소 순서로 쌓는다
                const stack = series.filter((s) => b[s.key] > 0).reverse();
                return (
                  <button
                    key={b.key}
                    type="button"
                    className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5 rounded outline-none hover:bg-slate-900/5 focus-visible:bg-slate-900/5 focus-visible:ring-2 focus-visible:ring-maple-orange"
                    aria-label={`${title}, ${lines.join(', ')}`}
                  >
                    {stack.map((s, n) => (
                      <i
                        key={s.key}
                        className={`w-4/5 max-w-5 shrink-0 ${s.swatch} ${n === 0 ? 'rounded-t' : ''}`}
                        style={{ height: `${(b[s.key] / top) * 100}%` }}
                      />
                    ))}
                    <Tip position={i / buckets.length}>
                      <b className="block text-slate-900">{title}</b>
                      {lines.map((line) => (
                        <span key={line} className="block">
                          {line}
                        </span>
                      ))}
                    </Tip>
                  </button>
                );
              })}
            </div>
          </div>
          {showHours && (
            <>
              <p className="mt-5 mb-3 text-[13px] text-slate-500">사냥 시간</p>
              <div className="relative ml-13 h-14" aria-hidden>
                <GridLine at={0} label="0" />
                <GridLine at={100} label={`${topHours}시간`} />
                <div className="absolute inset-0 flex items-end gap-0.5">
                  {buckets.map((b) => (
                    <span key={b.key} className="flex h-full min-w-0 flex-1 items-end justify-center">
                      <i className="w-4/5 max-w-5 rounded-t bg-slate-400" style={{ height: `${(b.minutes / 60 / topHours) * 100}%` }} />
                    </span>
                  ))}
                </div>
              </div>
            </>
          )}
          <div className="mt-1 ml-13 flex h-5 gap-0.5 text-xs text-slate-500" aria-hidden>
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
