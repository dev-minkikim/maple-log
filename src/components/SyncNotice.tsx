import { AlertTriangle, CloudUpload, Loader2, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useMapleLog } from '../context/MapleLogContext';
import { guestData, prepareGuestRecovery } from '../services/storage';

/** 데이터 로드 오류 + (로그인 시) 게스트 기록 가져오기 안내 */
export default function SyncNotice() {
  const { storageMode, loadError, reload, importGuestData, pushToast } = useMapleLog();
  const [guestCount, setGuestCount] = useState(() => guestData.count());
  const [dismissed, setDismissed] = useState(false);
  const [importing, setImporting] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const [recovery, setRecovery] = useState<ReturnType<typeof prepareGuestRecovery> | null>(null);
  const [problem, setProblem] = useState('');

  const showImport =
    storageMode === 'cloud' && !loadError && !dismissed && (guestCount.characters > 0 || guestCount.logs > 0);

  const onImport = async () => {
    setImporting(true);
    try {
      const r = await importGuestData();
      setGuestCount(guestData.count());
      pushToast({
        kind: 'success',
        title: '게스트 기록을 계정으로 가져왔어요',
        message: `캐릭터 ${r.characters}개 · 새 기록 ${r.logs}건${r.skippedLogs ? ` · 중복 ${r.skippedLogs}건 건너뜀` : ''}${r.settingsApplied ? ' · 설정' : ''}`,
      });
    } catch (err) {
      setGuestCount(guestData.count());
      pushToast({
        kind: 'error',
        title: '가져오기 실패',
        message: err instanceof Error ? err.message : String(err),
        durationMs: 10_000,
      });
    } finally {
      setImporting(false);
    }
  };

  const onRetry = async () => {
    setRecovery(null);
    setRetrying(true);
    try {
      const count = guestData.count();
      setGuestCount(count);
      setProblem(count.unavailable ? '아직 읽을 수 없어요. 브라우저 저장 권한도 확인해주세요.' : '');
      if (loadError) await reload();
    } finally {
      setRetrying(false);
    }
  };

  const downloadBackup = () => {
    setProblem('');
    setRecovery(null);
    try {
      const plan = prepareGuestRecovery();
      const url = URL.createObjectURL(new Blob([plan.backup], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `maplelog-guest-${Date.now()}.json`;
      try {
        link.click();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setRecovery(plan);
    } catch {
      setProblem('백업할 수 없어요. 브라우저 저장 권한과 다운로드 설정을 확인해주세요.');
    }
  };

  const recover = async () => {
    if (!recovery?.summary || !window.confirm(
      `백업 JSON 파일이 저장됐는지 확인해주세요. 다음 변경은 되돌릴 수 없습니다.\n${recovery.summary}\n복구할까요?`
    )) return;
    try {
      recovery.apply();
      await onRetry();
    } catch (err) {
      setRecovery(null);
      setProblem(err instanceof Error ? err.message : '복구에 실패했어요. 다시 확인해주세요.');
    }
  };

  const guestProblem = storageMode === 'guest' ? Boolean(loadError) : !loadError && guestCount.unavailable && !dismissed;
  if (guestProblem) {
    return (
      <div role="alert" className="card flex flex-wrap items-start gap-3 border-rose-500/40 bg-rose-950/40 p-4">
        <AlertTriangle className="size-5 shrink-0 text-rose-400" aria-hidden />
        <div className="min-w-0 flex-1 space-y-2 text-xs text-rose-200">
          <p className="text-sm font-semibold text-rose-100">이 기기의 게스트 데이터를 읽을 수 없어요</p>
          <p>{storageMode === 'cloud' && '계정으로 가져오기를 중단했어요. '}저장 권한을 확인하고 다시 확인해주세요. 문제가 계속되면 원본 JSON을 백업하고 복구할 항목을 확인하세요.</p>
          {recovery?.summary && <p>{recovery.summary} · 제외된 데이터는 백업 파일에만 남습니다.</p>}
          {problem && <p>{problem}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-ghost" onClick={onRetry} disabled={retrying}>
              <RefreshCw className="size-4" aria-hidden /> 다시 확인
            </button>
            <button type="button" className="btn-ghost" onClick={downloadBackup} disabled={retrying}>원본 JSON 백업</button>
            {recovery?.summary && (
              <button type="button" className="btn-danger" onClick={recover} disabled={retrying}>백업 확인 후 복구</button>
            )}
            {storageMode === 'cloud' && (
              <button type="button" className="btn-ghost" onClick={() => { setRecovery(null); setDismissed(true); }}>닫기</button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div role="alert" className="card flex flex-wrap items-center gap-3 border-rose-500/40 bg-rose-950/40 p-4">
        <AlertTriangle className="size-5 shrink-0 text-rose-400" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-rose-100">
            {storageMode === 'cloud' ? '클라우드 데이터를 불러오지 못했어요' : '데이터를 불러오지 못했어요'}
          </p>
          <p className="mt-0.5 text-xs break-words text-rose-200/80">{loadError}</p>
        </div>
        <button type="button" className="btn-ghost" onClick={onRetry} disabled={retrying}>
          {retrying ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RefreshCw className="size-4" aria-hidden />}
          다시 시도
        </button>
      </div>
    );
  }

  if (!showImport) return null;

  return (
    <div className="card flex flex-wrap items-center gap-3 border-maple-erda/40 bg-purple-950/30 p-4">
      <CloudUpload className="size-5 shrink-0 text-maple-erda" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-purple-100">이 기기에 게스트 기록이 남아 있어요</p>
        <p className="mt-0.5 text-xs text-purple-200/80">
          캐릭터 {guestCount.characters}개 · 기록 {guestCount.logs}건을 계정으로 가져올까요? 가져온 뒤 이 기기의 게스트 데이터는
          삭제됩니다.
        </p>
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn-ghost" onClick={() => setDismissed(true)} disabled={importing}>
          나중에
        </button>
        <button type="button" className="btn-erda" onClick={onImport} disabled={importing}>
          {importing && <Loader2 className="size-4 animate-spin" aria-hidden />}
          계정으로 가져오기
        </button>
      </div>
    </div>
  );
}
