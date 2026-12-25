import type { ReactNode } from 'react';
import { useGameIcons } from '../context/GameIconsContext';
import type { ItemIconName } from '../services/gameIcons';

/** 보스 얼굴. 이미지가 없는 보스는 첫 글자로 보여준다. 옆에 항상 이름이 있으므로 화면 낭독기는 읽지 않는다. */
export function BossIcon({ name, className = 'size-9' }: { name: string; className?: string }) {
  const src = useGameIcons().bosses[name];
  if (src) return <img src={src} alt="" className={`shrink-0 rounded-[10px] ${className}`} />;
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-chart-boss to-slate-600 text-base font-extrabold text-white ${className}`}
      aria-hidden
    >
      {name.charAt(0)}
    </span>
  );
}

/** 메소·조각·경험치·결정 그림. 이미지가 없으면 fallback(기본은 아무것도 없음)을 보여준다. */
export function ItemIcon({
  name,
  className = 'size-5',
  fallback = null,
}: {
  name: ItemIconName;
  className?: string;
  fallback?: ReactNode;
}) {
  const src = useGameIcons().items[name];
  if (!src) return fallback;
  return <img src={src} alt="" className={`inline-block shrink-0 object-contain ${className}`} />;
}
