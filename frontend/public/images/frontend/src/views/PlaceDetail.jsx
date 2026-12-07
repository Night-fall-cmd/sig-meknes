import { useMemo } from "react";
import { formatDistance, hoursInfo, metaOf, nearestPlaces, parseSources, publicDescription, distanceKm } from "../lib/places.js";
import { useApp } from "../context.js";
import { Button, Empty, Icon, IconButton, Photo, Skeletons } from "../components/UI.jsx";
import "./views.css";

export default function PlaceDetail() {
  const a = useApp();
  const place = a.byId.get(a.placeId);
  const near = useMemo(
    () => (place ? nearestPlaces(a.places, place, { limit: 3, exclude: place.id }) : []),
    [a.places, place],
  );

  if (!place)
    return (
      <div className="view">
        <button type="button" className="back" onClick={() => a.back()}>
          <Icon name="chevronLeft" size={18} />
          Retour
        </button>
        {a.loading ? (
          <Skeletons count={2} />
        ) : (
          <Empty icon="pin" title="Lieu introuvable" actions={<Button onClick={() => a.navigate("explore", { replace: true })}>Voir tous les lieux</Button>}>
            Ce lien ne correspond à aucun lieu connu. Retrouvez-les tous sur la carte.
          </Empty>
        )}
      </div>
    );

  const meta = metaOf(place.category);
  const hours = hoursInfo(place);
  const description = publicDescription(place);
  const sources = parseSources(place.source).slice(0, 4);
  const saved = a.favSet.has(place.id);
  const inRoute = a.stopSet.has(place.id);
  const fromMe = a.origin ? distanceKm(a.origin, place) : null;

  return (
    <article className="view detail">
      <button type="button" className="back" onClick={() => a.back()}>
        <Icon name="chevronLeft" size={18} />
        Retour
      </button>

      <div className="detail__photo">
        <Photo place={place} label />
      </div>

      <header className="detail__head">
        <span className="tag" style={{ "--cat": meta.color }}>
          <Icon name={meta.icon} size={14} strokeWidth={2.2} />
          {place.category}
        </span>
        <h1>{place.name}</h1>
        <p className="detail__addr">
          <Icon name="pin" size={16} />
          {place.address || "Meknès, Maroc"}
        </p>
      </header>

      <div className="detail__actions">
        <Button icon={inRoute ? "check" : "plus"} disabled={inRoute} onClick={() => a.addStop(place)}>
          {inRoute ? "Dans l’itinéraire" : "Ajouter à l’itinéraire"}
        </Button>
        <IconButton
          name="heart"
          label={saved ? "Retirer des favoris" : "Enregistrer dans les favoris"}
          active={saved}
          aria-pressed={saved}
          onClick={() => a.toggleSave(place)}
        />
        <IconButton
          name="share"
          label="Partager ce lieu"
          onClick={() => a.share({ url: `${location.origin}${location.pathname}#detail/${encodeURIComponent(place.id)}`, title: place.name })}
        />
      </div>
      <div className="detail__secondary">
        <button type="button" className="link" onClick={() => a.showOnMap(place)}>
          <Icon name="locate" size={16} />
          Voir sur la carte
        </button>
        <button type="button" className="link" onClick={() => a.askGuide(`Que découvrir autour de ${place.name} ?`)}>
          <Icon name="sparkles" size={16} />
          Que voir autour ?
        </button>
      </div>

      <dl className="facts">
        <div>
          <dt>
            <Icon name="clock" size={16} />
            Horaires
          </dt>
          <dd className={hours.warn ? "is-warn" : ""}>
            {hours.warn ? <Icon name="alert" size={16} /> : null}
            <span>{hours.text}</span>
          </dd>
        </div>
        {fromMe != null && Number.isFinite(fromMe) ? (
          <div>
            <dt>
              <Icon name="locate" size={16} />
              Depuis votre position
            </dt>
            <dd>
              <span>{formatDistance(fromMe)} à vol d’oiseau</span>
            </dd>
          </div>
        ) : null}
      </dl>

      <section>
        <h2 className="section-title">À propos</h2>
        <p className="prose">{description || "La description de ce lieu arrive bientôt."}</p>
      </section>

      {near.length ? (
        <section>
          <h2 className="section-title">À proximité</h2>
          <ul className="nearby">
            {near.map(({ place: n, km }) => (
              <li key={n.id}>
                <button type="button" onClick={() => a.openPlace(n)}>
                  <span className="nearby__dot" style={{ background: metaOf(n.category).color }}>
                    <Icon name={metaOf(n.category).icon} size={14} strokeWidth={2.2} />
                  </span>
                  <span className="nearby__name">{n.name}</span>
                  <small>{formatDistance(km)}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {sources.length ? (
        <p className="sources">
          Sources :{" "}
          {sources.map((s, i) => (
            <span key={s.label}>
              {i ? ", " : ""}
              {s.url ? (
                <a href={s.url} target="_blank" rel="noopener noreferrer">
                  {s.label}
                </a>
              ) : (
                s.label
              )}
            </span>
          ))}
        </p>
      ) : null}
    </article>
  );
}
