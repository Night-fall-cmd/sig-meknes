import { starPath } from "../lib/icons.js";
import { IconButton, Icon } from "./UI.jsx";
import "./Header.css";

const STAR = starPath(16, 16, 11.5);

export function Brand({ onClick }) {
  return (
    <a className="brand" href="#explore" onClick={onClick}>
      <svg className="brand__mark" viewBox="0 0 32 32" width="36" height="36" aria-hidden="true">
        <rect width="32" height="32" rx="10" className="brand__tile" />
        <path d={STAR} className="brand__star" />
        <circle cx="16" cy="16" r="3.2" className="brand__eye" />
      </svg>
      <span className="brand__text">
        <strong>Meknès Explorer</strong>
        <small>La ville, autrement.</small>
      </span>
    </a>
  );
}

export default function Header({ theme, onToggleTheme, onLanguage, onHome, children }) {
  return (
    <header className="topbar">
      <Brand onClick={onHome} />
      <div className="topbar__search">{children}</div>
      <div className="topbar__actions">
        <IconButton
          name={theme === "dark" ? "sun" : "moon"}
          label={theme === "dark" ? "Passer au thème clair" : "Passer au thème sombre"}
          onClick={onToggleTheme}
        />
        <button type="button" className="lang" onClick={onLanguage} aria-label="FR, changer de langue">
          <Icon name="globe" size={18} />
          FR
        </button>
      </div>
    </header>
  );
}
