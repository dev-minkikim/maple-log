import type { HuntingLogInsert, UUID } from '../types/maple';
import { guestData, type MapleLogRepository } from './storage';

export interface GuestImportResult {
  characters: number;
  logs: number;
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
 * 2) 기록: character_id 를 새 id 로 바꿔 일괄 insert (fragment_unit_price 스냅샷 그대로 보존)
 * 3) 설정: 계정에 설정 row 가 없을 때만 게스트 설정 적용
 * 4) 모두 성공하면 게스트 데이터 삭제 (중복 이전 방지). 실패 시 게스트 데이터는 그대로 남는다.
 */
export async function importGuestData(local: MapleLogRepository, cloud: MapleLogRepository): Promise<GuestImportResult> {
  const [characters, logs, settings] = await Promise.all([local.getCharacters(), local.getLogs(), local.getSettings()]);
  const { hasSettings } = guestData.count();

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

  const inserts: HuntingLogInsert[] = logs.map((l) => ({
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
  if (inserts.length > 0) await cloud.bulkCreateLogs(inserts);

  let settingsApplied = false;
  if (hasSettings) {
    const cloudHasSettings = isSettingsRowAware(cloud) ? await cloud.hasSettingsRow() : true;
    if (!cloudHasSettings) {
      const { user_id: _ignored, ...rest } = settings;
      void _ignored;
      await cloud.updateSettings(rest);
      settingsApplied = true;
    }
  }

  guestData.clear();
  return { characters: characters.length, logs: inserts.length, settingsApplied };
}
