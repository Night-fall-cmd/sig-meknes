import { useEffect, useRef } from "react";
import { Icon } from "./UI.jsx";
import "./Panel.css";

export const TABS = [
  { key: "discover", hash: "explore", label: "Découvrir", icon: "compass" },
  { key: "route", hash: "route", label: "Itinéraire", icon: "route" },
  { key: "guide", hash: "ai", label: "Guide IA", icon: "sparkles" },
  { key: "saved", hash: "saved", label: "Favoris", icon: "heart" },
];

// The same four destinations render as tabs on desktop and as a bottom bar on phones (CSS picks one).
export function NavTabs({ variant, view, counts, onNavigate }) {
  return (
    <nav className={`navtabs navtabs--${variant}`} aria-label={variant === "bottom" ? "Navigation mobile" : "Navigation principale"}>
      {TABS.map((t) => {
        const n = counts[t.key] ?? 0;
        return (
          <a
            key={t.key}
            href={`#${t.hash}`}
            aria-current={view === t.key ? "page" : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              onNavigate(t);
            }}
          >
            <span className="navtabs__icon">
              <Icon name={t.icon} size={22} />
              {n > 0 ? (
                <b className="badge" aria-hidden="true">
                  {n}
                </b>
              ) : null}
            </span>
            <span className="navtabs__label">{t.label}</span>
            {n > 0 ? <span className="sr-only">{`, ${n}`}</span> : null}
          </a>
        );
      })}
    </nav>
  );
}

export default function Panel({ sheet, isMobile, view, placeId, counts, onNavigate, children }) {
  const scroll = useRef(null);
  const first = useRef(true);
  // New screen: back to the top, and keyboard focus follows so the user is not left on a vanished button.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    scroll.current?.scrollTo({ top: 0 });
    scroll.current?.focus({ preventScroll: true });
  }, [view, placeId]);

  const style = isMobile
    ? { transform: `translateY(${sheet.height - sheet.visible}px)`, "--sheet-pad": `${sheet.height - sheet.visible}px` }
    : undefined;

  return (
    <aside className="panel" ref={sheet.panelRef} style={style} data-snap={sheet.snap} aria-label="Panneau d’exploration">
      <button
        type="button"
        className="panel__grip"
        aria-label={sheet.snap === "full" ? "Réduire le panneau" : "Agrandir le panneau"}
        aria-expanded={sheet.snap !== "peek"}
        {...sheet.handle}
      >
        <span />
      </button>
      <NavTabs variant="panel" view={view} counts={counts} onNavigate={onNavigate} />
      <div className="panel__scroll" id="main-content" ref={scroll} tabIndex={-1} data-peek={sheet.snap === "peek" || undefined}>
        {children}
      </div>
    </aside>
  );
}
