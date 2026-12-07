import { useMemo, useState } from "react";
import { ROUTE_PRESETS, formatDistance, formatDuration, googleMapsUrl, resolvePreset } from "../lib/places.js";
import { useApp } from "../context.js";
import SearchBar from "../components/SearchBar.jsx";
import { Button, Icon, IconButton, Notice } from "../components/UI.jsx";
import "./views.css";

function Stat({ label, value }) {
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Leg({ leg }) {
  return (
    <span className="leg">
      <Icon name="car" size={14} />
      {formatDistance(leg.distance / 1000)}
      <span className="leg__sep" aria-hidden="true" />
      <Icon name="clock" size={14} />
      {formatDuration(leg.duration)}
    </span>
  );
}

function Presets({ places, onPick }) {
  return (
    <div className="presets">
      <h2 className="section-title">Idées de balades</h2>
      <ul>
        {ROUTE_PRESETS.map((preset) => {
          const stops = resolvePreset(preset, places);
          if (stops.length < 2) return null;
          return (
            <li key={preset.id}>
              <button type="button" onClick={() => onPick(stops, preset.label)}>
                <strong>{preset.label}</strong>
                <small>{stops.length} étapes : {stops.slice(0, 3).map((s) => s.name.replace(/\s*\(.*\)/, "")).join(", ")}…</small>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function Itinerary() {
  const a = useApp();
  const [query, setQuery] = useState("");
  const { plan, stops, originStop } = a;
  const candidates = useMemo(() => a.places.filter((p) => !a.stopSet.has(p.id)), [a.places, a.stopSet]);
  const mapsUrl = googleMapsUrl(originStop ? [originStop, ...stops] : stops);
  const legOffset = originStop ? 0 : 1; // leg i joins point i and i+1 of the routed list
  const legFor = (stopIndex) => plan.route?.legs?.[stopIndex - legOffset];
  const middle = Math.max(0, stops.length + (originStop ? 1 : 0) - 2);
  const addPicked = (p) => {
    a.addStop(p);
    setQuery("");
  };

  return (
    <div className="view">
      <header className="view__head">
        <div>
          <h1>Ma balade</h1>
          <p className="view__sub">
            {stops.length ? `${stops.length} ${stops.length === 1 ? "étape" : "étapes"}` : "Aucune étape pour l’instant"}
          </p>
        </div>
        <div className="view__tools">
          <IconButton name="share" label="Partager l’itinéraire" disabled={!stops.length} onClick={a.shareRoute} />
          <IconButton name="trash" label="Vider l’itinéraire" disabled={!stops.length} onClick={a.clearStops} />
        </div>
      </header>

      <div className="picker">
        <SearchBar value={query} onChange={setQuery} onSubmit={() => {}} onPick={addPicked} places={candidates} placeholder="Ajouter une étape…" />
      </div>

      <label className="switch">
        <input
          type="checkbox"
          role="switch"
          checked={a.useOrigin}
          disabled={a.locating}
          onChange={(e) => a.setUseOrigin(e.target.checked)}
        />
        <span className="switch__track" aria-hidden="true" />
        <span>Partir de ma position</span>
      </label>

      {stops.length ? (
        <ol className="stops">
          {originStop ? (
            <li className="stop stop--origin">
              <span className="stop__num" aria-hidden="true">
                <Icon name="locate" size={16} />
              </span>
              <div className="stop__body">
                <strong>Ma position</strong>
                <small>Point de départ</small>
              </div>
            </li>
          ) : null}
          {stops.map((p, i) => {
            const leg = originStop || i > 0 ? legFor(i) : null;
            return (
              <li className="stop" key={p.id}>
                <span className="stop__num" aria-hidden="true">
                  {i + 1}
                </span>
                <div className="stop__body">
                  <button type="button" className="link link--strong" onClick={() => a.openPlace(p)}>
                    {p.name}
                  </button>
                  {leg ? <Leg leg={leg} /> : <small>{i === 0 && !originStop ? "Départ" : p.address || "Meknès"}</small>}
                </div>
                <div className="stop__ctrl">
                  <IconButton compact name="arrowUp" label={`Monter ${p.name}`} disabled={i === 0} onClick={() => a.moveStop(i, -1)} />
                  <IconButton compact name="arrowDown" label={`Descendre ${p.name}`} disabled={i === stops.length - 1} onClick={() => a.moveStop(i, 1)} />
                  <IconButton compact name="close" label={`Retirer ${p.name} de l’itinéraire`} onClick={() => a.removeStop(p.id)} />
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <Presets places={a.places} onPick={a.loadPreset} />
      )}

      {stops.length === 1 && !originStop ? <Notice icon="info">Ajoutez une deuxième étape pour calculer le trajet.</Notice> : null}

      {plan.status === "loading" ? (
        <div className="summary summary--loading" role="status">
          <span className="spinner" aria-hidden="true" />
          Calcul du trajet…
        </div>
      ) : null}

      {plan.status === "ready" ? (
        <section className="summary" aria-label="Résumé du trajet">
          <dl className="stats">
            <Stat label="Distance" value={formatDistance(plan.route.distance / 1000)} />
            <Stat label="Durée en voiture" value={formatDuration(plan.route.duration)} />
          </dl>
          <p className="hint">Hors temps de visite. Le tracé suit les routes carrossables.</p>
        </section>
      ) : null}

      {plan.status === "error" ? (
        <div className="summary summary--error" role="alert">
          <strong>Le calcul est indisponible</strong>
          <p>{plan.error}</p>
          {a.straightKm != null ? <p>En attendant, vos étapes sont reliées en pointillés : {formatDistance(a.straightKm)} à vol d’oiseau.</p> : null}
          <Button variant="secondary" icon="refresh" onClick={plan.retry}>
            Réessayer
          </Button>
        </div>
      ) : null}

      {mapsUrl ? (
        <div className="walk">
          <a className="btn btn--secondary" href={mapsUrl} target="_blank" rel="noopener noreferrer">
            <Icon name="walk" size={18} />
            Ouvrir à pied dans Google Maps
            <Icon name="external" size={16} />
          </a>
          {middle > 3 ? <p className="hint">Sur mobile, Google Maps peut ne garder que 3 étapes intermédiaires.</p> : null}
        </div>
      ) : null}

      {stops.length ? (
        <div className="view__foot">
          <Button variant="secondary" icon="heart" onClick={a.saveTrip}>
            Enregistrer ce parcours
          </Button>
          <button type="button" className="link" onClick={() => a.askGuide(`Quel détour me conseilles-tu après ${stops[stops.length - 1].name} ?`)}>
            <Icon name="sparkles" size={16} />
            Une idée de détour ?
          </button>
        </div>
      ) : null}
    </div>
  );
}
