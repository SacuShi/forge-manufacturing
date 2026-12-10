/**
 * Solar-system box that narrows the list as you type. Typing a system's full name picks it; so does Enter, or
 * leaving the box when only one system matches. Arrow keys move through the list.
 */
import { useState, useRef, useEffect, useId, type FC } from 'react';
import type { SystemSearchResult } from '../types';
import { apiGet } from '../api/client';

interface Props {
  token:       string | null;
  /** The picked system's name, or null when nothing is picked */
  systemName:  string | null;
  /** A system was picked, or (null) the text no longer names one */
  onPick:      (system: SystemSearchResult | null) => void;
  label:       string;
  placeholder?: string;
}

const SystemSearchBox: FC<Props> = ({ token, systemName, onPick, label, placeholder }) => {
  const [typed,   setTyped]   = useState<string | null>(null);   // null = show the picked system's name
  const [results, setResults] = useState<SystemSearchResult[]>([]);
  const [open,    setOpen]    = useState(false);
  const [active,  setActive]  = useState(0);
  const [loading, setLoading] = useState(false);
  const [noMatch, setNoMatch] = useState(false);
  const timer  = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef('');                                     // ignores answers to older keystrokes
  const listId = useId();
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const pick = (s: SystemSearchResult) => {
    latest.current = '';
    setTyped(null);
    setResults([]);
    setOpen(false);
    onPick(s);
  };

  const type = (text: string) => {
    setTyped(text);
    onPick(null);
    setOpen(true);
    setNoMatch(false);
    if (timer.current) clearTimeout(timer.current);
    const q = text.trim();
    latest.current = q;
    if (q.length < 2) { setResults([]); setLoading(false); return; }
    timer.current = setTimeout(async () => {
      setLoading(true);
      let found: SystemSearchResult[] = [];
      try {
        found = await apiGet<SystemSearchResult[]>(`/api/system-search?q=${encodeURIComponent(q)}`, token ?? '');
      } catch { /* shown as no match */ }
      if (latest.current !== q) return;
      setLoading(false);
      setResults(found);
      setActive(0);
      setNoMatch(found.length === 0);
      const exact = found.find((s) => s.system_name.toLowerCase() === q.toLowerCase());
      if (exact) {                                                // picked; the list stays for longer names
        setTyped(null);
        onPick(exact);
      }
    }, 300);
  };

  const listOpen = open && results.length > 0;

  return (
    <>
      <div className="system-search-wrap">
        <input
          type="text"
          className="settings-input"
          placeholder={placeholder ?? 'Type a system name…'}
          value={typed ?? systemName ?? ''}
          onChange={(e) => type(e.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            if (typed !== null && results.length === 1) pick(results[0]);
            else setOpen(false);
          }}
          onKeyDown={(e) => {
            if (!listOpen) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const step = e.key === 'ArrowDown' ? 1 : -1;
              setActive((i) => (i + step + results.length) % results.length);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              pick(results[active]);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setOpen(false);
            }
          }}
          role="combobox"
          aria-expanded={listOpen}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={listOpen ? `${listId}-${active}` : undefined}
          aria-label={label}
          autoComplete="off"
        />
        {loading && <span className="system-search-loading">…</span>}
        {listOpen && (
          <ul className="system-suggestions" id={listId} role="listbox" aria-label="Matching systems">
            {results.map((s, i) => (
              <li
                key={s.system_id}
                id={`${listId}-${i}`}
                className={`system-suggestion-item${i === active ? ' active' : ''}`}
                role="option"
                aria-selected={i === active}
                // keeps focus in the box, so leaving it doesn't beat the click
                onMouseDown={(e) => { e.preventDefault(); pick(s); }}
              >
                {s.system_name}
                <span className="system-suggestion-id"> #{s.system_id}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {noMatch && !systemName && <div className="settings-warn">No systems found — try a different name</div>}
    </>
  );
};

export default SystemSearchBox;
