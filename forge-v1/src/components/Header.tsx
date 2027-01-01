/**
 * FORGE v1.0 — Header component
 *
 * Top 48px application bar. Layout (left → right):
 *
 *   LEFT:
 *     [☰ menu btn (mobile only)]  [◈ FORGE logo]  [F.O.R.G.E. AI toggle]
 *
 *   RIGHT:
 *     [Mfg Location: <system> → One-Time Setup]  [☀/🌙]  [Character pill]  [Logout]
 *
 *   The buy / sell hub selectors live on the pages that use them (HubBar).
 *
 * Security:
 *   - Portrait URL uses numeric characterId only.
 *   - No dangerouslySetInnerHTML.
 */

import type { FC } from 'react';
import type { CharacterInfo } from '../types';
import forgeLogo from '../assets/forge-logo.png';
import RefreshButton from './RefreshButton';

// ── Types ────────────────────────────────────────────────────────────────────

interface HeaderProps {
  character:             CharacterInfo;
  chatOpen:              boolean;
  theme:                 string;
  font:                  string;
  fontSize:              string;
  /**
   * Name of the manufacturing solar system saved in Industry Settings.
   * Null when the user hasn't configured a system yet.
   * Displayed read-only in the header bar so the active setup is always visible.
   */
  mfgSystemName:         string | null;
  onToggleChat:          () => void;
  onMenuToggle:          () => void;
  onThemeChange:         (theme: string) => void;
  onFontChange:          (font: string) => void;
  onFontSizeChange:      (size: string) => void;
  onLogout:              () => void;
  onOpenSettings:        () => void;
  onRefresh:             () => Promise<boolean>;
}

// ── Constants ────────────────────────────────────────────────────────────────

const PORTRAIT_BASE = 'https://images.evetech.net/characters';

// ── Component ────────────────────────────────────────────────────────────────

const Header: FC<HeaderProps> = ({
  character,
  chatOpen,
  theme,
  font,
  fontSize,
  mfgSystemName,
  onToggleChat,
  onMenuToggle,
  onThemeChange,
  onFontChange,
  onFontSizeChange,
  onLogout,
  onOpenSettings,
  onRefresh,
}) => {
  const portraitUrl = `${PORTRAIT_BASE}/${character.characterId}/portrait?size=32`;

  return (
    <header className="header" role="banner">

      {/* ── Left group ──────────────────────────────────────────────────────── */}
      <div className="header-left">

        {/* Mobile menu toggle — hidden on desktop via CSS */}
        <button
          type="button"
          className="menu-btn"
          aria-label="Toggle navigation menu"
          onClick={onMenuToggle}
        >
          ☰
        </button>

        {/* Logo mark with backronym */}
        <div className="forge-logo-container" aria-label="FORGE Manufacturing Intelligence">
          <div className="forge-logo">
            <img src={forgeLogo} alt="" className="forge-icon" width={24} height={24} />
            <span className="forge-text">FORGE</span>
          </div>
          <div className="forge-backronym">
            <span className="forge-letter">F</span>abrication,{' '}
            <span className="forge-letter">O</span>perations,{' '}
            <span className="forge-letter">R</span>esource &{' '}
            <span className="forge-letter">G</span>uidance{' '}
            <span className="forge-letter">E</span>ngine
          </div>
        </div>

        {/* F.O.R.G.E. AI panel toggle */}
        <button
          type="button"
          className={`btn-chat${chatOpen ? ' open' : ''}`}
          aria-pressed={chatOpen}
          aria-label={chatOpen ? 'Close F.O.R.G.E. AI advisor' : 'Open F.O.R.G.E. AI advisor'}
          onClick={onToggleChat}
        >
          Ask F.O.R.G.E. AI
        </button>

      </div>

      {/* ── Right group ─────────────────────────────────────────────────────── */}
      <div className="header-right">

        <RefreshButton onRefresh={onRefresh} />

        {/* Manufacturing location: always visible, and the way into One-Time Setup */}
        <button
          type="button"
          className="mfg-location-display"
          onClick={onOpenSettings}
          title="Open One-Time Setup"
          aria-label={`Manufacturing location: ${mfgSystemName ?? 'not configured'}. Open One-Time Setup`}
        >
          <span className="mfg-location-label">Mfg Location:</span>
          <span className={`mfg-location-value${mfgSystemName ? '' : ' mfg-location-unset'}`}>
            {mfgSystemName ?? 'Not set'}
          </span>
        </button>

        {/* Display controls — theme + font */}
        <div className="header-display-controls">
          <select
            className="market-dropdown"
            value={theme}
            onChange={e => onThemeChange(e.target.value)}
            aria-label="Colour theme"
            title="Switch colour theme"
          >
            <option value="dark">🌙 Dark</option>
            <option value="light">☀️ Light</option>
          </select>

          <select
            className="market-dropdown"
            value={font}
            onChange={e => onFontChange(e.target.value)}
            aria-label="Font"
            title="Switch font"
          >
            <option value="forge">FORGE (mono)</option>
            <option value="inter">Inter</option>
            <option value="roboto">Roboto</option>
            <option value="lexend">Lexend (dyslexia-friendly)</option>
            <option value="droidsans">Droid Sans</option>
            <option value="rajdhani">Rajdhani (sci-fi)</option>
            <option value="orbitron">Orbitron (sci-fi display)</option>
            <option value="sharetechmono">Share Tech Mono</option>
          </select>

          <select
            className="market-dropdown"
            value={fontSize}
            onChange={e => onFontSizeChange(e.target.value)}
            aria-label="Text size"
            title="Text size"
          >
            <option value="85">Text 85%</option>
            <option value="100">Text 100%</option>
            <option value="115">Text 115%</option>
            <option value="130">Text 130%</option>
            <option value="150">Text 150%</option>
          </select>
        </div>

        {/* Character pill */}
        <div className="char-pill" role="status" aria-label={`Logged in as ${character.name}`}>
          <div className="char-pill-avatar">
            <img
              src={portraitUrl}
              alt=""
              width={22}
              height={22}
              crossOrigin="anonymous"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.visibility = 'hidden';
              }}
            />
          </div>
          <span className="char-pill-name">{character.name}</span>
        </div>

        {/* Logout */}
        <button
          type="button"
          className="btn btn-logout"
          aria-label="Log out of FORGE"
          onClick={onLogout}
        >
          Logout
        </button>

      </div>
    </header>
  );
};

export default Header;
