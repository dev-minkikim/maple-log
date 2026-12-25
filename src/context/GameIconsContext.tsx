import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { loadGameIcons, NO_ICONS, type GameIcons } from '../services/gameIcons';
import { supabase } from '../services/supabaseClient';

const GameIconsContext = createContext<GameIcons>(NO_ICONS);

/** 로그인해야 읽을 수 있으므로 AuthGate 안에서만 쓴다 */
export function GameIconsProvider({ children }: { children: ReactNode }) {
  const [icons, setIcons] = useState(NO_ICONS);
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void loadGameIcons(supabase).then((next) => {
      if (active) setIcons(next);
    });
    return () => {
      active = false;
    };
  }, []);
  return <GameIconsContext.Provider value={icons}>{children}</GameIconsContext.Provider>;
}

export const useGameIcons = () => useContext(GameIconsContext);
