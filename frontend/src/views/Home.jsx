import { useMemo } from "react";
import { useApp } from "../context.js";
import { Button, Icon } from "../components/UI.jsx";
import { categoryOf } from "../lib/places.js";
import "./views.css";

const FEATURES = [
  { icon: "compass", title: "Découvrir", text: "Parcourez monuments, musées, restaurants et hébergements sur la carte.", hash: "explore" },
  { icon: "route", title: "Itinéraire", text: "Composez une balade étape par étape et calculez le trajet.", hash: "route" },
  { icon: "sparkles", title: "Guide IA", text: "Posez vos questions à un guide virtuel qui connaît Meknès.", hash: "ai" },
  { icon: "heart", title: "Favoris", text: "Enregistrez vos lieux et parcours préférés, sans compte.", hash: "saved" },
];

const CONTACTS = [
  { label: "Signaler un problème", email: "zakaryae.azmi1@gmail.com" },
  { label: "Nous contacter", email: "souf.lam200@gmail.com" },
];

export default function Home() {
  const a = useApp();
  const categoryCount = useMemo(() => new Set(a.places.map((p) => categoryOf(p.category))).size, [a.places]);

  return (
    <div className="view home">
      <header className="hero">
        <h1>
          Meknès Explorer.
          <br />
          Toute la ville, une seule carte.
        </h1>
        <p>
          Une plateforme SIG touristique pour découvrir Meknès : monuments, culture, restaurants et
          hébergements, des balades sur mesure, et un guide IA pour répondre à vos questions.
        </p>
        <div className="hero__actions">
          <Button variant="solid" icon="compass" onClick={() => a.navigate("explore")}>
            Découvrir la ville
          </Button>
          <Button variant="glass" icon="sparkles" onClick={() => a.navigate("ai")}>
            Parler au guide
          </Button>
        </div>
      </header>

      {!a.loading && !a.error && a.places.length ? (
        <dl className="stats" aria-label="En chiffres">
          <div className="stat">
            <dt>Lieux à explorer</dt>
            <dd>{a.places.length}</dd>
          </div>
          <div className="stat">
            <dt>Catégories</dt>
            <dd>{categoryCount}</dd>
          </div>
        </dl>
      ) : null}

      <section aria-labelledby="home-features-title">
        <h2 className="section-title" id="home-features-title">
          Ce que vous pouvez faire
        </h2>
        <div className="home__features">
          {FEATURES.map((f) => (
            <button key={f.hash} type="button" className="home__feature" onClick={() => a.navigate(f.hash)}>
              <span className="home__feature-icon">
                <Icon name={f.icon} size={20} />
              </span>
              <strong>{f.title}</strong>
              <span>{f.text}</span>
            </button>
          ))}
        </div>
      </section>

      <footer className="home__footer">
        <h2 className="section-title">Un problème, une question ?</h2>
        <p>Écrivez-nous, nous répondons dès que possible.</p>
        <ul className="home__contacts">
          {CONTACTS.map((c) => (
            <li key={c.email}>
              <Icon name="info" size={16} />
              <span>
                {c.label} :{" "}
                <a className="link" href={`mailto:${c.email}`}>
                  {c.email}
                </a>
              </span>
            </li>
          ))}
        </ul>
        <p className="hint">
          Meknès Explorer · Projet SIG touristique de Meknès ·{" "}
          <a className="link" href="#admin">
            Administration
          </a>
        </p>
      </footer>
    </div>
  );
}
