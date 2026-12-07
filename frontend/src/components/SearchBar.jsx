import { useDeferredValue, useId, useMemo, useRef, useState } from "react";
import { filterPlaces, ALL, highlightRanges, metaOf } from "../lib/places.js";
import { useVoice } from "../hooks/useVoice.js";
import { Icon, IconButton } from "./UI.jsx";
import "./SearchBar.css";

function Highlight({ text, query }) {
  const ranges = highlightRanges(text, query);
  if (!ranges.length) return text;
  const chars = Array.from(text);
  const parts = [];
  let at = 0;
  ranges.forEach(([s, e], i) => {
    if (s > at) parts.push(chars.slice(at, s).join(""));
    parts.push(<mark key={i}>{chars.slice(s, e).join("")}</mark>);
    at = e;
  });
  if (at < chars.length) parts.push(chars.slice(at).join(""));
  return parts;
}

// Combobox with live suggestions. Enter on a suggestion opens it, Enter elsewhere shows all results.
export default function SearchBar({ value, onChange, onSubmit, onPick, places, placeholder = "Rechercher un lieu…" }) {
  const uid = useId();
  const listId = `${uid}-list`;
  const wrap = useRef(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const voice = useVoice((text) => {
    onChange(text);
    setOpen(true);
  });
  const query = useDeferredValue(value);
  const matches = useMemo(() => (query.trim() ? filterPlaces(places, query, ALL) : []), [places, query]);
  const shown = matches.slice(0, 6);
  const rows = shown.length + (matches.length > shown.length ? 1 : 0);
  const showList = open && value.trim().length > 0;

  const pick = (i) => {
    setOpen(false);
    setActive(-1);
    if (i >= 0 && i < shown.length) onPick(shown[i]);
    else onSubmit();
  };
  const onKeyDown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!rows) return;
      e.preventDefault();
      setOpen(true);
      setActive((a) => (e.key === "ArrowDown" ? (a + 1) % rows : (a - 1 + rows) % rows));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(active);
    } else if (e.key === "Escape") {
      if (open) setOpen(false);
      else onChange("");
    }
  };

  return (
    <div
      className="search"
      ref={wrap}
      onBlur={(e) => !wrap.current.contains(e.relatedTarget) && setOpen(false)}
    >
      <div className="search__field">
        <Icon name="search" size={20} className="search__icon" />
        <input
          type="text"
          name="q"
          role="combobox"
          aria-label="Rechercher un lieu"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${uid}-opt-${active}` : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        {value ? <IconButton name="close" label="Effacer la recherche" compact onClick={() => onChange("")} /> : null}
        {voice.supported ? (
          <IconButton
            name="mic"
            label={voice.listening ? "Arrêter la dictée" : "Recherche vocale"}
            active={voice.listening}
            compact
            aria-pressed={voice.listening}
            onClick={voice.start}
          />
        ) : null}
      </div>

      {showList ? (
        <ul className="search__list" id={listId} role="listbox" aria-label="Suggestions">
          {shown.map((p, i) => (
            <li
              key={p.id}
              id={`${uid}-opt-${i}`}
              role="option"
              aria-selected={active === i}
              className={active === i ? "is-active" : ""}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
              onMouseEnter={() => setActive(i)}
            >
              <span className="search__dot" style={{ background: metaOf(p.category).color }}>
                <Icon name={metaOf(p.category).icon} size={14} strokeWidth={2.2} />
              </span>
              <span className="search__name">
                <Highlight text={p.name} query={query} />
              </span>
              <small>{p.category}</small>
            </li>
          ))}
          {matches.length > shown.length ? (
            <li
              id={`${uid}-opt-${shown.length}`}
              role="option"
              aria-selected={active === shown.length}
              className={`search__all ${active === shown.length ? "is-active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(shown.length)}
            >
              Afficher les {matches.length} résultats
            </li>
          ) : null}
          {matches.length === 0 ? (
            <li className="search__none" role="presentation">
              Aucun lieu ne correspond à « {value.trim()} ».
            </li>
          ) : null}
        </ul>
      ) : null}
      {voice.message ? (
        <p className="search__voice" role="status">
          {voice.message}
        </p>
      ) : null}
    </div>
  );
}
