import type { FC, ReactNode } from 'react';

interface Props {
  /** Outline colour, by subject */
  tone:     'invention' | 'materials' | 'refining';
  title:    string;
  /** Shown beside the title, so the key figure is readable while closed */
  summary:  ReactNode;
  open:     boolean;
  onToggle: () => void;
  children: ReactNode;
}

/** An outlined, collapsible box in the information panel. */
const CollapseBox: FC<Props> = ({ tone, title, summary, open, onToggle, children }) => (
  <div className={`collapse-box collapse-box-${tone}`}>
    <button type="button" className="collapse-head" aria-expanded={open} onClick={onToggle}>
      <span className="collapse-chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
      <span className="collapse-title">{title}</span>
      <span className="collapse-summary">{summary}</span>
    </button>
    {open && <div className="collapse-body">{children}</div>}
  </div>
);

export default CollapseBox;
