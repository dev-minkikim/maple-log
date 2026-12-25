import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * 게임 아이콘 모음. 넥슨 저작물이라 공개 저장소에 넣지 않고 Supabase 비공개 보관함에 파일 하나로 둔다.
 * 파일 형식: { "bosses": { "보스 이름": "data:image/png;base64,…" }, "items": { "meso": "…" } }
 */
const BUCKET = 'game-icons';
const FILE = 'icons.json';
const PNG_PREFIX = 'data:image/png;base64,';

export const ITEM_ICONS = ['meso', 'fragment', 'exp', 'crystal'] as const;
export type ItemIconName = (typeof ITEM_ICONS)[number];

export interface GameIcons {
  bosses: Readonly<Record<string, string>>;
  items: Readonly<Partial<Record<ItemIconName, string>>>;
}

export const NO_ICONS: GameIcons = { bosses: {}, items: {} };

/** PNG 이미지인 항목만 남긴다 */
function pngEntries(raw: unknown): [string, string][] {
  if (!raw || typeof raw !== 'object') return [];
  return Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].startsWith(PNG_PREFIX));
}

export function parseGameIcons(raw: unknown): GameIcons {
  if (!raw || typeof raw !== 'object') return NO_ICONS;
  const { bosses, items } = raw as { bosses?: unknown; items?: unknown };
  const known: readonly string[] = ITEM_ICONS;
  return {
    bosses: Object.fromEntries(pngEntries(bosses)),
    items: Object.fromEntries(pngEntries(items).filter(([name]) => known.includes(name))),
  };
}

/** 아이콘은 꾸밈이므로 불러오지 못해도 앱을 막지 않고 빈 모음을 돌려준다 */
export async function loadGameIcons(client: Pick<SupabaseClient, 'storage'>): Promise<GameIcons> {
  try {
    const { data, error } = await client.storage.from(BUCKET).download(FILE);
    if (error) throw error;
    return parseGameIcons(JSON.parse(await data.text()));
  } catch (err) {
    console.warn('게임 아이콘을 불러오지 못했습니다.', err);
    return NO_ICONS;
  }
}
