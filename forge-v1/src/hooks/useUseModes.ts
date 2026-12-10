/** Which pages are in "use in further manufacturing" mode, remembered in this browser. */

import { useState } from 'react';

const KEY = 'forge-use-mode';

function load(): Record<string, boolean> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' ? v as Record<string, boolean> : {};
  } catch {
    return {};
  }
}

export function useUseModes() {
  const [modes, setModes] = useState(load);
  const setMode = (tab: string, using: boolean) => {
    const next = { ...modes, [tab]: using };
    setModes(next);
    localStorage.setItem(KEY, JSON.stringify(next));
  };
  return [modes, setMode] as const;
}
