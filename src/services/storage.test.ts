import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { importGuestData } from './migration';
import { SupabaseRepository } from './supabaseRepository';
import type { HuntingLogInsert } from '../types/maple';
import { guestData, prepareGuestRecovery, localPrefs, localRepository, STORAGE_KEYS, type GuestLogInsert } from './storage';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  };
}

const log: HuntingLogInsert = {
  character_id: null, hunting_ground: '도원경', duration_minutes: 60, pure_meso: 123,
  sol_erda_fragments: 0, fragment_unit_price: 10000, exp_gained_percent: 0.008,
  meso_rate: null, drop_rate: null, memo: null, hunted_at: new Date().toISOString(),
};
const character = {
  ocid: 'a', nickname: '테스트', level: 291, job_class: '렌', world_name: '베라', avatar_url: null, combat_power: 0,
};

describe('영속 데이터 보호', () => {
  beforeEach(() => { vi.stubGlobal('localStorage', memoryStorage()); });

  it('저장소 접근 차단 시 게스트 상태 확인과 기기 설정은 안전하게 폴백', async () => {
    localStorage.getItem = () => { throw new DOMException('blocked', 'SecurityError'); };
    expect(guestData.count().unavailable).toBe(true);
    expect(localPrefs.getTimer()).toBeNull();
    expect(localPrefs.getUi()).toEqual({ selectedCharacterId: null });
    await expect(localRepository.getLogs()).rejects.toThrow('읽을 수 없습니다');
  });

  it('캐릭터 삭제 두 번째 쓰기 실패 시 기록 연결 복원', async () => {
    const saved = await localRepository.upsertCharacter(character);
    await localRepository.createLog({ ...log, character_id: saved.id });
    const set = localStorage.setItem;
    localStorage.setItem = (key, value) => {
      if (key === STORAGE_KEYS.characters) throw new Error('quota');
      set(key, value);
    };
    await expect(localRepository.deleteCharacter(saved.id)).rejects.toThrow('저장');
    expect((await localRepository.getLogs())[0].character_id).toBe(saved.id);
    expect(await localRepository.getCharacters()).toEqual([saved]);
  });

  it('저장 실패는 전파하고 UI와 타이머는 계속 동작', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem = () => { throw new DOMException('quota', 'QuotaExceededError'); };
    await expect(localRepository.createLog(log)).rejects.toThrow('저장');
    await expect(localRepository.upsertCharacter(character)).rejects.toThrow('저장');
    await expect(localRepository.updateSettings({ sound_enabled: false })).rejects.toThrow('저장');
    expect(() => localPrefs.setUi({ selectedCharacterId: 'test' })).not.toThrow();
    expect(() => localPrefs.setTimer({
      sessionId: null, status: 'idle', targetMs: 60000, accumulatedMs: 0, startedAt: null,
      sessionStartedAt: null, lastAlertStep: 0, endedManually: false,
    })).not.toThrow();
    warn.mockRestore();
  });

  it.each([STORAGE_KEYS.logs, STORAGE_KEYS.characters, STORAGE_KEYS.settings])('손상된 %s 원본과 나머지 키 보존', async key => {
    await localRepository.upsertCharacter(character);
    await localRepository.createLog(log);
    localStorage.setItem(key, '{bad');
    const snapshot = guestData.snapshot();
    const db = { from: vi.fn() };
    await expect(importGuestData(localRepository, new SupabaseRepository(db as unknown as SupabaseClient, 'a'))).rejects.toThrow();
    expect(db.from).not.toHaveBeenCalled();
    expect(guestData.snapshot()).toEqual(snapshot);
    expect(guestData.count().unavailable).toBe(true);
  });

  it('문제 행 격리 전 원문 보존, 이전 차단, 정상 행만 명시적으로 복구', async () => {
    const row = await localRepository.createLog(log);
    const raw = JSON.stringify([row, { ...row, id: 'legacy', duration_minutes: 1500 }, null, row]);
    localStorage.setItem(STORAGE_KEYS.logs, raw);
    localStorage.setItem(STORAGE_KEYS.settings, '{"doping_alert_interval_min":0}');
    localStorage.setItem('sb-auth-token', 'secret');
    const plan = prepareGuestRecovery();
    expect(JSON.parse(plan.backup)[STORAGE_KEYS.logs]).toBe(raw);
    expect(plan.backup).not.toContain('secret');
    expect(plan.summary).toContain('기록 1건 유지');
    expect(plan.summary).toContain('3건 제외');
    expect(plan.summary).toContain('설정 전체 초기화');
    await expect(importGuestData(localRepository, localRepository)).rejects.toThrow();
    expect(localStorage.getItem(STORAGE_KEYS.logs)).toBe(raw);
    plan.apply();
    expect(await localRepository.getLogs()).toEqual([row]);
    expect(guestData.count()).toMatchObject({ unavailable: false, hasSettings: false });
  });

  it('깨진 JSON 백업 후 원본이 바뀌면 복구 중지', async () => {
    localStorage.setItem(STORAGE_KEYS.logs, '{bad');
    const plan = prepareGuestRecovery();
    expect(JSON.parse(plan.backup)[STORAGE_KEYS.logs]).toBe('{bad');
    localStorage.setItem(STORAGE_KEYS.logs, '[]');
    expect(() => plan.apply()).toThrow('백업 후');
    expect(localStorage.getItem(STORAGE_KEYS.logs)).toBe('[]');
  });

  it('다른 탭의 추가 기록이 있으면 일괄 삭제하지 않음', async () => {
    await localRepository.createLog(log);
    const snapshot = guestData.snapshot();
    await localRepository.createLog(log);
    expect(() => guestData.clear(snapshot)).toThrow('변경');
    expect(await localRepository.getLogs()).toHaveLength(2);
  });

  it('두 번째 묶음이 실패해도 재시도 후 501건만 남음', async () => {
    const rows = await localRepository.bulkCreateLogs(Array.from({ length: 501 }, () => log));
    const saved = new Set<string>();
    let calls = 0;
    const db = { from: () => ({
      upsert: (chunk: GuestLogInsert[], options: unknown) => ({
        select: () => {
          expect(options).toEqual({ onConflict: 'user_id,guest_log_id', ignoreDuplicates: true });
          if (++calls === 2) throw new Error('network');
          const data = chunk.filter(row => !saved.has(row.guest_log_id));
          data.forEach(row => saved.add(row.guest_log_id));
          return { data, error: null };
        },
      }),
    }) };
    const cloud = new SupabaseRepository(db as unknown as SupabaseClient, 'user');
    await expect(importGuestData(localRepository, cloud)).rejects.toThrow('network');
    expect(saved.size).toBe(500);
    expect(guestData.count().logs).toBe(501);
    expect(await importGuestData(localRepository, cloud)).toMatchObject({ logs: 1, skippedLogs: 500 });
    expect(saved).toEqual(new Set(rows.map(row => row.id)));
    expect(guestData.count().logs).toBe(0);
  });

  it.each([
    { duration_minutes: 1441 }, { hunting_ground: '  ' }, { sol_erda_fragments: -1 },
    { pure_meso: Number.MAX_SAFE_INTEGER + 1 }, { fragment_unit_price: -1 }, { meso_rate: 1001 },
    { drop_rate: -1 }, { exp_gained_percent: 0.0001 }, { hunted_at: 'bad' },
  ])('두 저장소 모두 잘못된 값 %o 쓰기 전 거부', async patch => {
    const db = { from: vi.fn() };
    const cloud = new SupabaseRepository(db as unknown as SupabaseClient, 'a');
    const original = await localRepository.createLog(log);
    for (const repo of [localRepository, cloud]) {
      await expect(repo.createLog({ ...log, ...patch })).rejects.toThrow();
      await expect(repo.updateLog(original.id, patch)).rejects.toThrow();
    }
    expect(db.from).not.toHaveBeenCalled();
    expect(await localRepository.getLogs()).toEqual([original]);
  });
});

describe('localPrefs.setUi 병합 저장', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  it('ocrMode 저장 후 selectedCharacterId 만 바꿔도 ocrMode 유지', () => {
    localPrefs.setUi({ ocrMode: 'vision' });
    localPrefs.setUi({ selectedCharacterId: 'abc' });
    expect(localPrefs.getUi()).toEqual({ selectedCharacterId: 'abc', ocrMode: 'vision' });
  });

  it('기존 형식 { selectedCharacterId } 만 저장돼 있어도 그대로 읽힘', () => {
    localStorage.setItem(STORAGE_KEYS.ui, JSON.stringify({ selectedCharacterId: 'old' }));
    expect(localPrefs.getUi()).toEqual({ selectedCharacterId: 'old' });
  });

  it('저장값이 없거나 깨졌으면 기본값', () => {
    expect(localPrefs.getUi()).toEqual({ selectedCharacterId: null });
    localStorage.setItem(STORAGE_KEYS.ui, '{broken');
    expect(localPrefs.getUi()).toEqual({ selectedCharacterId: null });
  });
});
