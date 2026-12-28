import { useEffect, useState } from 'react';

/** Theme, text size and font: remembered in this browser and applied to the page. */
export function useAppearance() {
  const [theme, setTheme] = useState<string>(
    () => localStorage.getItem('forge-theme') ?? 'dark'
  );
  // Text size as a percentage; scales the whole UI (see .app { zoom } in global.css)
  const [fontSize, setFontSize] = useState<string>(() => {
    try { const v = localStorage.getItem('forge-font-size'); return v && ['85', '100', '115', '130', '150'].includes(v) ? v : '100'; } catch { return '100'; }
  });
  const [font, setFont] = useState<string>(
    () => localStorage.getItem('forge-font') ?? 'forge'
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('forge-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.style.setProperty('--ui-zoom', String(Number(fontSize) / 100));
    try { localStorage.setItem('forge-font-size', fontSize); } catch { /* storage unavailable */ }
  }, [fontSize]);

  useEffect(() => {
    document.documentElement.setAttribute('data-font', font);
    localStorage.setItem('forge-font', font);
  }, [font]);

  return { theme, setTheme, fontSize, setFontSize, font, setFont };
}
