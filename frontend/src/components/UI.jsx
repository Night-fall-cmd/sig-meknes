import { Component, useEffect, useRef, useState } from "react";
import { iconInner } from "../lib/icons.js";
import { metaOf } from "../lib/places.js";
import "./UI.css";

export function Icon({ name, size = 20, strokeWidth = 1.8, filled = false, className = "" }) {
  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: iconInner(name) }}
    />
  );
}

export function Button({ variant = "primary", icon, className = "", children, ...props }) {
  return (
    <button type="button" className={`btn btn--${variant} ${className}`} {...props}>
      {icon ? <Icon name={icon} size={18} /> : null}
      {children}
    </button>
  );
}

// 44px hit area always; `compact` shrinks only the visible circle (used inside list rows).
export function IconButton({ name, label, active = false, compact = false, className = "", ...props }) {
  return (
    <button
      type="button"
      className={`icon-btn ${compact ? "icon-btn--compact" : ""} ${active ? "is-active" : ""} ${className}`}
      aria-label={label}
      title={label}
      {...props}
    >
      <Icon name={name} size={compact ? 18 : 20} filled={active && name === "heart"} />
    </button>
  );
}

export function Chip({ active = false, icon, count, children, className = "", ...props }) {
  return (
    <button type="button" className={`chip ${active ? "is-active" : ""} ${className}`} aria-pressed={active} {...props}>
      {icon ? <Icon name={icon} size={16} /> : null}
      <span>{children}</span>
      {count != null ? <small className="chip__count">{count}</small> : null}
    </button>
  );
}

function PhotoInner({ place, className, label }) {
  const [failed, setFailed] = useState(false);
  const meta = metaOf(place.category);
  if (place.image && !failed)
    return (
      <img
        className={`photo ${className}`}
        src={place.image}
        alt={place.name}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
      />
    );
  return (
    <div className={`photo photo--ph ${className}`} style={{ "--ph": meta.color }} role="img" aria-label={`${place.name}, photo à venir`}>
      <Icon name={meta.icon} size={label ? 34 : 24} strokeWidth={1.5} />
      {label ? <span>Photo à venir</span> : null}
    </div>
  );
}
// Keyed by the image URL so a new photo resets the "failed to load" state without an effect.
export const Photo = ({ place, className = "", label = false }) => (
  <PhotoInner key={place.image} place={place} className={className} label={label} />
);

export function Notice({ tone = "info", icon = "info", children }) {
  return (
    <div className={`notice notice--${tone}`} role={tone === "error" ? "alert" : undefined}>
      <Icon name={icon} size={18} />
      <div>{children}</div>
    </div>
  );
}

export function Empty({ icon = "info", title, children, actions }) {
  return (
    <div className="empty">
      <span className="empty__icon">
        <Icon name={icon} size={26} strokeWidth={1.5} />
      </span>
      <h2>{title}</h2>
      {children ? <p>{children}</p> : null}
      {actions ? <div className="empty__actions">{actions}</div> : null}
    </div>
  );
}

export function Skeletons({ count = 4 }) {
  return (
    <div className="skeletons" role="status" aria-label="Chargement des lieux">
      {Array.from({ length: count }, (_, i) => (
        <div className="skeleton" key={i}>
          <span />
          <div>
            <i />
            <i />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Modal({ title, children, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current,
      previous = document.activeElement;
    el.showModal();
    return () => {
      el.close();
      previous?.focus?.();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="modal__inner">
        <div className="modal__head">
          <h2 id="modal-title">{title}</h2>
          <IconButton name="close" label="Fermer" onClick={onClose} />
        </div>
        {children}
      </div>
    </dialog>
  );
}

export class ErrorBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="crash" role="alert">
        <h1>Une erreur est survenue</h1>
        <p>La carte n’a pas pu s’afficher. Rechargez la page pour reprendre votre découverte de Meknès.</p>
        <button type="button" className="btn btn--primary" onClick={() => location.reload()}>
          Recharger la page
        </button>
      </div>
    );
  }
}
