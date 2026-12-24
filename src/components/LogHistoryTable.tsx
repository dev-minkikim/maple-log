import { ClipboardList, Pencil, Plus, Trash2 } from 'lucide-react';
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

const PAGE_SIZE = 20;

function DeleteButton({ onConfirm, compact = false }: { onConfirm: () => void; compact?: boolean }) {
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
        armed ? 'bg-rose-600 text-white' : 'text-slate-400 hover:bg-rose-500/10 hover:text-rose-400'
      }`}
      aria-label={armed ? '삭제 확인' : '기록 삭제'}
      title={armed ? '한 번 더 누르면 삭제됩니다' : '삭제'}
    >
      <Trash2 className="size-4" aria-hidden />
      {armed ? '삭제' : compact ? null : <span className="sr-only">삭제</span>}
    </button>
  );
}

function Rates({ log }: { log: HuntingLog }) {
  const parts: string[] = [];
  if (log.exp_gained_percent != null && log.exp_gained_percent > 0) parts.push(`경험치 +${formatNumber(log.exp_gained_percent, 3)}%`);
  if (log.meso_rate) parts.push(`메획 ${log.meso_rate}%`);
  if (log.drop_rate) parts.push(`아획 ${log.drop_rate}%`);
  if (parts.length === 0) return null;
  return <span className="text-[11px] text-slate-500">{parts.join(' · ')}</span>;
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
        <h2 className="text-base font-bold text-slate-50">재획 기록</h2>
        <span className="rounded-full bg-slate-700/60 px-2 py-0.5 text-xs text-slate-300">{rows.length}건</span>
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
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-700 py-12 text-center">
          <ClipboardList className="size-10 text-slate-600" aria-hidden />
          <div>
            <p className="font-semibold text-slate-300">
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
                <li key={log.id} className="rounded-xl border border-slate-700/60 bg-slate-900/40 p-3">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-semibold text-slate-100">{log.hunting_ground}</span>
                        {recordIds.has(log.id) && <RecordBadge />}
                        <span className="text-xs text-slate-400">{formatDuration(log.duration_minutes)}</span>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatDateTime(log.hunted_at)} · {characterName(log)}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="rounded-md p-1 text-slate-400 hover:bg-slate-700/60 hover:text-slate-100"
                      onClick={() => openLogForm({ editing: log })}
                      aria-label="기록 수정"
                    >
                      <Pencil className="size-4" />
                    </button>
                    <DeleteButton onConfirm={() => onDelete(log)} compact />
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <p className="text-slate-500">순메소</p>
                      <p className="font-semibold text-orange-200">{formatMeso(log.pure_meso)}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">조각</p>
                      <p className="font-semibold text-purple-200">{formatNumber(log.sol_erda_fragments)}개</p>
                    </div>
                    <div>
                      <p className="text-slate-500">시급</p>
                      <p className="font-semibold text-slate-100">{formatMeso(calcHourlyProfit(total, log.duration_minutes))}</p>
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1">
                    <Rates log={log} />
                    <span className="text-xs text-slate-300">
                      실질 <b className="text-slate-50">{formatMeso(total)}</b>
                    </span>
                  </div>
                  {log.memo && <p className="mt-1.5 truncate text-xs text-slate-400">“{log.memo}”</p>}
                </li>
              );
            })}
          </ul>

          {/* 태블릿·데스크톱: 테이블 */}
          <div className="-mx-1 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-slate-700 text-left text-xs text-slate-400">
                  <th className="px-2 py-2 font-medium">일시</th>
                  <th className="px-2 py-2 font-medium">캐릭터</th>
                  <th className="px-2 py-2 font-medium">사냥터</th>
                  <th className="px-2 py-2 text-right font-medium">시간</th>
                  <th className="px-2 py-2 text-right font-medium">순메소</th>
                  <th className="px-2 py-2 text-right font-medium">조각</th>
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
                    <tr key={log.id} className="border-b border-slate-800 align-top hover:bg-slate-800/40">
                      <td className="px-2 py-2.5 whitespace-nowrap text-slate-300">{formatDateTime(log.hunted_at)}</td>
                      <td className="max-w-28 truncate px-2 py-2.5 text-slate-300">{characterName(log)}</td>
                      <td className="px-2 py-2.5">
                        <span className="font-medium text-slate-100">{log.hunting_ground}</span>
                        {recordIds.has(log.id) && <RecordBadge />}
                        <div>
                          <Rates log={log} />
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap text-slate-300">
                        {formatDuration(log.duration_minutes)}
                      </td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap text-orange-200">{formatMeso(log.pure_meso)}</td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap">
                        <span className="text-purple-200">{formatNumber(log.sol_erda_fragments)}개</span>
                        <div className="text-[11px] text-slate-500">@{formatMeso(log.fragment_unit_price)}</div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap text-slate-50">{formatMeso(total)}</td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap text-slate-200">
                        {formatMeso(calcHourlyProfit(total, log.duration_minutes))}
                      </td>
                      <td className="max-w-40 truncate px-2 py-2.5 text-xs text-slate-400" title={log.memo ?? undefined}>
                        {log.memo ?? '-'}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap">
                        <div className="flex justify-end gap-0.5">
                          <button
                            type="button"
                            className="rounded-md p-1 text-slate-400 hover:bg-slate-700/60 hover:text-slate-100"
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
