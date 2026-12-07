import { useMemo } from "react";
import { pickFeatured } from "../lib/places.js";
import { useApp } from "../context.js";
import PlaceCard from "../components/PlaceCard.jsx";
import { Button, Chip, Empty, Notice, Skeletons } from "../components/UI.jsx";
import "./views.css";

const RADII = [
  [1, "1 km"],
  [3, "3 km"],
  [null, "Toute la ville"],
];
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function Hero({ onRoute, onGuide }) {
  return (
    <header className="hero">
      <h1>
        Une ville impériale.
        <br />
        Mille façons de la découvrir.
      </h1>
      <p>Choisissez un lieu sur la carte, composez une balade ou demandez conseil au guide.</p>
      <div className="hero__actions">
        <Button variant="solid" icon="route" onClick={onRoute}>
          Composer une balade
        </Button>
        <Button variant="glass" icon="sparkles" onClick={onGuide}>
          Demander au guide
        </Button>
      </div>
    </header>
  );
}

export default function Discover() {
  const a = useApp();
  const featured = useMemo(() => pickFeatured(a.places), [a.places]);
  const count = a.filtered.length;

  let list;
  if (a.loading) list = <Skeletons />;
  else if (a.error)
    list = (
      <Empty icon="alert" title="Les lieux sont indisponibles" actions={<Button onClick={a.reload}>Réessayer</Button>}>
        {a.error}
      </Empty>
    );
  else if (!count)
    list = (
      <Empty icon="search" title="Aucun lieu trouvé" actions={<Button variant="secondary" onClick={a.resetFilters}>Effacer les filtres</Button>}>
        Essayez un autre mot, vérifiez l’orthographe ou élargissez la catégorie.
      </Empty>
    );
  else
    list = (
      <div className="list">
        {a.filtered.map((p) => (
          <PlaceCard
            key={p.id}
            place={p}
            selected={a.selectedId === p.id}
            saved={a.favSet.has(p.id)}
            inRoute={a.stopSet.has(p.id)}
            distance={a.distances?.get(p.id) ?? null}
            onOpen={a.openPlace}
            onSave={a.toggleSave}
            onAdd={a.addStop}
            onHover={a.setHoverId}
          />
        ))}
      </div>
    );

  return (
    <div className="view">
      {a.filtersActive ? (
        <header className="view__head">
          <h1>Résultats</h1>
          <button type="button" className="link" onClick={a.resetFilters}>
            Effacer les filtres
          </button>
        </header>
      ) : (
        <Hero onRoute={() => a.navigate("route")} onGuide={() => a.navigate("ai")} />
      )}

      {!a.filtersActive && featured.length ? (
        <section aria-labelledby="featured-title">
          <h2 className="section-title" id="featured-title">
            Pour commencer
          </h2>
          <div className="carousel">
            {featured.map((p) => (
              <PlaceCard key={p.id} variant="feature" place={p} onOpen={a.openPlace} />
            ))}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="list-title">
        <div className="list-head">
          <h2 className="section-title" id="list-title">
            {a.filtersActive ? plural(count, "lieu", "lieux") : "Tous les lieux"}
          </h2>
          <Chip icon="locate" active={Boolean(a.nearby)} onClick={a.toggleNearby}>
            Autour de moi
          </Chip>
        </div>
        {a.nearby ? (
          <div className="radii" role="group" aria-label="Rayon de recherche">
            {RADII.map(([r, label]) => (
              <Chip key={label} active={a.nearby.radius === r} onClick={() => a.setRadius(r)}>
                {label}
              </Chip>
            ))}
          </div>
        ) : null}
        {a.nearby && !a.origin ? <p className="hint">Autorisez la localisation pour trier les lieux selon votre distance.</p> : null}
        {list}
      </section>

      <Notice icon="clock">Les horaires sont à confirmer avant votre visite.</Notice>
    </div>
  );
}
