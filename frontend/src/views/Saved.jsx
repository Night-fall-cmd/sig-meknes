import { useState } from "react";
import { useApp } from "../context.js";
import PlaceCard from "../components/PlaceCard.jsx";
import { Button, Chip, Empty, IconButton, Skeletons } from "../components/UI.jsx";
import "./views.css";

export default function Saved() {
  const a = useApp();
  const [tab, setTab] = useState("places");
  return (
    <div className="view">
      <header className="view__head">
        <div>
          <h1>Favoris</h1>
          <p className="view__sub">Vos coups de cœur, sur cet appareil. Aucun compte requis.</p>
        </div>
      </header>

      <div className="segment" role="group" aria-label="Type de favoris">
        <Chip active={tab === "places"} count={a.favorites.length} onClick={() => setTab("places")}>
          Lieux
        </Chip>
        <Chip active={tab === "trips"} count={a.trips.length} onClick={() => setTab("trips")}>
          Parcours
        </Chip>
      </div>

      {tab === "places" ? (
        a.loading ? (
          <Skeletons count={3} />
        ) : a.favorites.length ? (
          <div className="list">
            {a.favorites.map((p) => (
              <PlaceCard
                key={p.id}
                place={p}
                saved
                inRoute={a.stopSet.has(p.id)}
                onOpen={a.openPlace}
                onSave={a.toggleSave}
                onAdd={a.addStop}
                onHover={a.setHoverId}
              />
            ))}
          </div>
        ) : (
          <Empty icon="heart" title="Gardez vos découvertes" actions={<Button onClick={() => a.navigate("explore")}>Découvrir des lieux</Button>}>
            Touchez le cœur d’un lieu pour le retrouver ici.
          </Empty>
        )
      ) : a.trips.length ? (
        <ul className="trips">
          {a.trips.map((t) => (
            <li key={t.id} className="trip">
              <div>
                <strong>{t.name}</strong>
                <small>{t.stopIds.length} étapes</small>
              </div>
              <Button variant="secondary" onClick={() => a.loadTrip(t)}>
                Reprendre
              </Button>
              <IconButton compact name="trash" label={`Supprimer le parcours ${t.name}`} onClick={() => a.removeTrip(t)} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon="route" title="Votre prochain parcours" actions={<Button onClick={() => a.navigate("route")}>Créer un itinéraire</Button>}>
          Choisissez vos étapes, puis enregistrez votre balade pour la retrouver ici.
        </Empty>
      )}
    </div>
  );
}
