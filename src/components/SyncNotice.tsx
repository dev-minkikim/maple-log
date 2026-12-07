import { AlertTriangle, CloudUpload, Loader2, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useMapleLog } from '../context/MapleLogContext';
import { guestData } from '../services/storage';

/** 데이터 로드 오류 + (로그인 시) 게스트 기록 가져오기 안내 */
export default function SyncNotice() {
  const { storageMode, loadError, reload, importGuestData, pushToast } = useMapleLog();
  const [guestCount, setGuestCount] = useState(() => guestData.count());
  const [dismissed, setDismissed] = useState(false);
  const [importing, setImporting] = useState(false);
  const [retrying, setRetrying] = useState(false);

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
        message: `캐릭터 ${r.characters}개 · 기록 ${r.logs}건${r.settingsApplied ? ' · 설정' : ''}`,
      });
    } catch (err) {
      pushToast({
        kind: 'error',
        title: '가져오기 실패',
        message: `${err instanceof Error ? err.message : String(err)} (이 기기의 게스트 기록은 그대로 남아 있어요)`,
        durationMs: 10_000,
      });
    } finally {
      setImporting(false);
    }
  };

  const onRetry = async () => {
    setRetrying(true);
    await reload();
    setRetrying(false);
  };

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
