import type { UUID } from '../types/maple';
import { guestData, type GuestLogInsert, type MapleLogRepository } from './storage';

export interface GuestImportResult {
  characters: number;
  logs: number;
  skippedLogs: number;
  /** 게스트 설정을 계정에 적용했는지 (계정에 이미 설정이 있으면 유지) */
  settingsApplied: boolean;
}

interface SettingsRowAware {
  hasSettingsRow(): Promise<boolean>;
}

function isSettingsRowAware(repo: MapleLogRepository): repo is MapleLogRepository & SettingsRowAware {
  return typeof (repo as Partial<SettingsRowAware>).hasSettingsRow === 'function';
}

/**
 * 게스트(localStorage) 데이터를 로그인 계정 저장소로 이전한다.
 *
 * 1) 캐릭터: ocid 기준 upsert → 로컬 id → 클라우드 id 매핑
 * 2) 기록: character_id 를 새 id 로 바꿔 원본 ID 기준 중복 제외 (fragment_unit_price 스냅샷 그대로 보존)
 * 3) 설정: 계정에 설정 row 가 없을 때만 게스트 설정 적용
 * 4) 모두 성공하면 게스트 데이터 삭제 (중복 이전 방지). 실패 시 게스트 데이터는 그대로 남는다.
 */
export async function importGuestData(local: MapleLogRepository, cloud: MapleLogRepository): Promise<GuestImportResult> {
  const snapshot = guestData.snapshot();
  const [characters, logs, settings] = await Promise.all([local.getCharacters(), local.getLogs(), local.getSettings()]);
  const { hasSettings, unavailable } = guestData.count();
  if (unavailable) throw new Error('기기 데이터를 확인할 수 없어 가져오기를 중단했어요.');

  const idMap = new Map<UUID, UUID>();
  for (const c of characters) {
    const saved = await cloud.upsertCharacter({
      ocid: c.ocid,
      nickname: c.nickname,
      world_name: c.world_name,
      job_class: c.job_class,
      level: c.level,
      avatar_url: c.avatar_url,
      combat_power: c.combat_power,
    });
    idMap.set(c.id, saved.id);
  }

  const inserts: GuestLogInsert[] = logs.map((l) => ({
    guest_log_id: l.id,
    character_id: l.character_id ? (idMap.get(l.character_id) ?? null) : null,
    hunting_ground: l.hunting_ground,
    duration_minutes: l.duration_minutes,
    pure_meso: l.pure_meso,
    sol_erda_fragments: l.sol_erda_fragments,
    fragment_unit_price: l.fragment_unit_price,
    exp_gained_percent: l.exp_gained_percent,
    meso_rate: l.meso_rate,
    drop_rate: l.drop_rate,
    memo: l.memo,
    hunted_at: l.hunted_at,
  }));
  const inserted = inserts.length ? await cloud.bulkCreateLogs(inserts) : [];

  let settingsApplied = false;
  if (hasSettings) {
    const cloudHasSettings = isSettingsRowAware(cloud) ? await cloud.hasSettingsRow() : true;
    if (!cloudHasSettings) {
      // 게스트 시절에 있던 항목만 보낸다: 최신 SQL을 적용하지 않은 DB에서도 가져올 수 있다
      const { default_fragment_price, world_fragment_prices, favorite_grounds, monthly_meso_goal } = settings;
      const base = { default_fragment_price, world_fragment_prices, favorite_grounds };
      await cloud.updateSettings(monthly_meso_goal === null ? base : { ...base, monthly_meso_goal });
      settingsApplied = true;
    }
  }

  guestData.clear(snapshot);
  return {
    characters: characters.length,
    logs: inserted.length,
    skippedLogs: inserts.length - inserted.length,
    settingsApplied,
  };
}
