import { ClipboardList, Pencil, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useCharacterLogs, useCharacterMap, useFilteredLogs, useMapleLog } from '../context/MapleLogContext';
import { sortLogsDesc } from '../services/storage';
import type { HuntingLog } from '../types/maple';
import {
  calcHourlyProfit,
  calcTotalProfit,
  formatDateTime,
  formatDuration,
  formatMeso,
  formatNumber,
} from '../utils/format';
import { findBests } from '../utils/stats';
import { DeleteButton } from './DashboardParts';
import { ItemIcon } from './GameIcon';

const PAGE_SIZE = 20;

function Rates({ log }: { log: HuntingLog }) {
  const parts: string[] = [];
  const exp = log.exp_gained_percent ?? 0;
  if (exp > 0) parts.push(`경험치 +${formatNumber(exp, 3)}%`);
  if (log.meso_rate) parts.push(`메획 ${log.meso_rate}%`);
  if (log.drop_rate) parts.push(`아획 ${log.drop_rate}%`);
  if (parts.length === 0) return null;
  return (
    <span className="text-[11px] text-slate-500">
      {exp > 0 && <ItemIcon name="exp" className="mr-1 size-4 align-[-0.3em]" />}
      {parts.join(' · ')}
    </span>
  );
}

function RecordBadge() {
  return (
    <span
      data-record
      className="ml-1.5 inline-block rounded-full bg-gradient-to-r from-amber-200 to-amber-400 px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-amber-950"
      title="최고 시급 또는 시간당 최다 조각 기록"
    >
      신기록
    </span>
  );
}

export default function LogHistoryTable() {
  const { logs: allLogs, deleteLog, openLogForm, pushToast } = useMapleLog();
  const filtered = useFilteredLogs();
  const characterLogs = useCharacterLogs();
  const recordIds = useMemo(() => {
    if (characterLogs.length < 2) return new Set<string>();
    const best = findBests(characterLogs);
    return new Set([best.hourly?.log.id, best.fragments?.log.id]);
  }, [characterLogs]);
  const characterMap = useCharacterMap();
  const [ground, setGround] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);

  const grounds = useMemo(
    () => [...new Set(filtered.map((l) => l.hunting_ground))].sort((a, b) => a.localeCompare(b, 'ko')),
    [filtered],
  );
  // 필터 변경으로 선택 사냥터가 사라지면 해제
  useEffect(() => {
    if (ground && !grounds.includes(ground)) setGround('');
  }, [ground, grounds]);

  const rows = useMemo(
    () => sortLogsDesc(ground ? filtered.filter((l) => l.hunting_ground === ground) : filtered),
    [filtered, ground],
  );
  const visible = rows.slice(0, limit);

  const onDelete = async (log: HuntingLog) => {
    try {
      await deleteLog(log.id);
      pushToast({ kind: 'info', title: '기록을 삭제했어요', message: `${log.hunting_ground} · ${formatDuration(log.duration_minutes)}` });
    } catch (err) {
      pushToast({ kind: 'error', title: '삭제 실패', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const characterName = (log: HuntingLog) =>
    log.character_id ? (characterMap.get(log.character_id)?.nickname ?? '삭제된 캐릭터') : '미지정';

  return (
    <section className="card p-4 sm:p-5" aria-label="재획 기록 내역">
      <header className="mb-4 flex flex-wrap items-center gap-2">
        <ClipboardList className="size-5 text-maple-orange" aria-hidden />
        <h2 className="text-base font-bold text-slate-900">재획 기록</h2>
        <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-xs text-slate-600">{rows.length}건</span>
        <div className="ml-auto flex items-center gap-2">
          <label htmlFor="ground-filter" className="sr-only">
            사냥터 필터
          </label>
          <select
            id="ground-filter"
            className="input w-auto min-w-32 py-1.5"
            value={ground}
            onChange={(e) => {
              setGround(e.target.value);
              setLimit(PAGE_SIZE);
            }}
            disabled={grounds.length === 0}
          >
            <option value="">전체 사냥터</option>
            {grounds.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>
      </header>

      {rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-200 py-12 text-center">
          <ClipboardList className="size-10 text-slate-500" aria-hidden />
          <div>
            <p className="font-semibold text-slate-600">
              {allLogs.length === 0 ? '아직 재획 기록이 없어요' : '조건에 맞는 기록이 없어요'}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {allLogs.length === 0
                ? '기록을 추가하면 수익 통계가 여기에 나타나요.'
                : '기간·캐릭터·사냥터 필터를 바꿔보세요.'}
            </p>
          </div>
          {allLogs.length === 0 && (
            <button type="button" className="btn-primary" onClick={() => openLogForm()}>
              <Plus className="size-4" aria-hidden /> 첫 기록 추가
            </button>
          )}
        </div>
      ) : (
        <>
          {/* 모바일: 카드 리스트 */}
          <ul className="space-y-2 md:hidden">
            {visible.map((log) => {
              const total = calcTotalProfit(log);
              return (
                <li key={log.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-semibold text-slate-800">{log.hunting_ground}</span>
                        {recordIds.has(log.id) && <RecordBadge />}
                        <span className="text-xs text-slate-500">{formatDuration(log.duration_minutes)}</span>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatDateTime(log.hunted_at)} · {characterName(log)}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="rounded-md p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
                      onClick={() => openLogForm({ editing: log })}
                      aria-label="기록 수정"
                    >
                      <Pencil className="size-4" />
                    </button>
                    <DeleteButton onConfirm={() => onDelete(log)} compact />
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <p className="text-slate-500">
                        <ItemIcon name="meso" className="mr-1 size-4 align-[-0.25em]" />
                        순메소
                      </p>
                      <p className="font-semibold text-orange-700">{formatMeso(log.pure_meso)}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">
                        <ItemIcon name="fragment" className="mr-1 size-4 align-[-0.25em]" />
                        조각
                      </p>
                      <p className="font-semibold text-purple-700">{formatNumber(log.sol_erda_fragments)}개</p>
                    </div>
                    <div>
                      <p className="text-slate-500">시급</p>
                      <p className="font-semibold text-slate-800">{formatMeso(calcHourlyProfit(total, log.duration_minutes))}</p>
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1">
                    <Rates log={log} />
                    <span className="text-xs text-slate-600">
                      실질 <b className="text-slate-900">{formatMeso(total)}</b>
                    </span>
                  </div>
                  {log.memo && <p className="mt-1.5 truncate text-xs text-slate-500">“{log.memo}”</p>}
                </li>
              );
            })}
          </ul>

          {/* 태블릿·데스크톱: 테이블 */}
          <div className="-mx-1 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                  <th className="px-2 py-2 font-medium">일시</th>
                  <th className="px-2 py-2 font-medium">캐릭터</th>
                  <th className="px-2 py-2 font-medium">사냥터</th>
                  <th className="px-2 py-2 text-right font-medium">시간</th>
                  <th className="px-2 py-2 text-right font-medium whitespace-nowrap">
                    <ItemIcon name="meso" className="mr-1 size-4 align-[-0.25em]" />
                    순메소
                  </th>
                  <th className="px-2 py-2 text-right font-medium whitespace-nowrap">
                    <ItemIcon name="fragment" className="mr-1 size-4 align-[-0.25em]" />
                    조각
                  </th>
                  <th className="px-2 py-2 text-right font-medium">실질 수익</th>
                  <th className="px-2 py-2 text-right font-medium">시급</th>
                  <th className="px-2 py-2 font-medium">메모</th>
                  <th className="px-2 py-2">
                    <span className="sr-only">관리</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((log) => {
                  const total = calcTotalProfit(log);
                  return (
                    <tr key={log.id} className="border-b border-slate-200 align-top hover:bg-slate-50">
                      <td className="px-2 py-2.5 whitespace-nowrap text-slate-600">{formatDateTime(log.hunted_at)}</td>
                      <td className="max-w-28 truncate px-2 py-2.5 text-slate-600">{characterName(log)}</td>
                      <td className="px-2 py-2.5">
                        <span className="font-medium text-slate-800">{log.hunting_ground}</span>
                        {recordIds.has(log.id) && <RecordBadge />}
                        <div>
                          <Rates log={log} />
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap text-slate-600">
                        {formatDuration(log.duration_minutes)}
                      </td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap text-orange-700">{formatMeso(log.pure_meso)}</td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap">
                        <span className="text-purple-700">{formatNumber(log.sol_erda_fragments)}개</span>
                        <div className="text-[11px] text-slate-500">@{formatMeso(log.fragment_unit_price)}</div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap text-slate-900">{formatMeso(total)}</td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap text-slate-700">
                        {formatMeso(calcHourlyProfit(total, log.duration_minutes))}
                      </td>
                      <td className="max-w-40 truncate px-2 py-2.5 text-xs text-slate-500" title={log.memo ?? undefined}>
                        {log.memo ?? '-'}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap">
                        <div className="flex justify-end gap-0.5">
                          <button
                            type="button"
                            className="rounded-md p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
                            onClick={() => openLogForm({ editing: log })}
                            aria-label="기록 수정"
                            title="수정"
                          >
                            <Pencil className="size-4" />
                          </button>
                          <DeleteButton onConfirm={() => onDelete(log)} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {rows.length > limit && (
            <button type="button" className="btn-ghost mt-3 w-full" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
              더 보기 ({rows.length - limit}건 남음)
            </button>
          )}
        </>
      )}
    </section>
  );
}
