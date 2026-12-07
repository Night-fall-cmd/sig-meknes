import { memo } from "react";
import { formatDistance, metaOf } from "../lib/places.js";
import { Icon, IconButton, Photo } from "./UI.jsx";
import "./PlaceCard.css";

function Actions({ place, saved, inRoute, onSave, onAdd }) {
  return (
    <div className="card-actions">
      {onAdd ? (
        <IconButton
          compact
          name={inRoute ? "check" : "plus"}
          label={inRoute ? `${place.name} est dans l’itinéraire` : `Ajouter ${place.name} à l’itinéraire`}
          active={inRoute}
          disabled={inRoute}
          onClick={() => onAdd(place)}
        />
      ) : null}
      {onSave ? (
        <IconButton
          compact
          name="heart"
          label={saved ? `Retirer ${place.name} des favoris` : `Enregistrer ${place.name} dans les favoris`}
          active={saved}
          aria-pressed={saved}
          onClick={() => onSave(place)}
        />
      ) : null}
    </div>
  );
}

// variant="row": compact list item. variant="feature": arch-framed photo card for the editorial picks.
function PlaceCard({ place, variant = "row", selected = false, saved = false, inRoute = false, distance = null, onOpen, onSave, onAdd, onHover }) {
  const meta = metaOf(place.category);
  if (variant === "feature")
    return (
      <article className="feature">
        <button type="button" className="feature__main" onClick={() => onOpen(place)}>
          <span className="feature__arch">
            <Photo place={place} />
          </span>
          <span className="feature__body">
            <span className="feature__cat" style={{ "--cat": meta.color }}>
              {place.category}
            </span>
            <strong>{place.name}</strong>
          </span>
        </button>
      </article>
    );
  return (
    <article
      className="row"
      data-selected={selected || undefined}
      onMouseEnter={() => onHover?.(place.id)}
      onMouseLeave={() => onHover?.(null)}
    >
      <button type="button" className="row__main" onClick={() => onOpen(place)}>
        <span className="row__thumb">
          <Photo place={place} />
        </span>
        <span className="row__text">
          <span className="row__cat" style={{ "--cat": meta.color }}>
            <Icon name={meta.icon} size={13} strokeWidth={2.2} />
            {place.category}
          </span>
          <strong className="row__name">{place.name}</strong>
          <span className="row__sub">{distance != null && Number.isFinite(distance) ? `À ${formatDistance(distance)}` : place.address || "Meknès"}</span>
        </span>
      </button>
      <Actions place={place} saved={saved} inRoute={inRoute} onSave={onSave} onAdd={onAdd} />
    </article>
  );
}

export default memo(PlaceCard);
