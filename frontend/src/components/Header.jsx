import { IconButton, Icon } from "./UI.jsx";
import "./Header.css";

export function Brand({ onClick, theme }) {
  return (
    <a className="brand" href="#home" onClick={onClick}>
      <img className="brand__logo" src={theme === "dark" ? "/brand/meknes-explorer-dark.png" : "/brand/meknes-explorer-light.png"} alt="Meknès Explorer — GIS Tourism Platform" />
    </a>
  );
}

export default function Header({ theme, onToggleTheme, onLanguage, onHome, children }) {
  return (
    <header className="topbar">
      <Brand onClick={onHome} theme={theme} />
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
