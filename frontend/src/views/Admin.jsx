import { useMemo, useState } from "react";
import { useApp } from "../context.js";
import { useStorage } from "../hooks/useStorage.js";
import { createPlace, updatePlace, deletePlace, ApiError } from "../lib/api.js";
import { fold } from "../lib/places.js";
import { Button, Empty, IconButton, Notice, Skeletons } from "../components/UI.jsx";
import "./views.css";

const EMPTY_FORM = { name: "", category: "", latitude: "", longitude: "", address: "", hours: "", description: "", photo: "", source: "" };

function formOf(place) {
  return {
    name: place.name ?? "",
    category: place.category ?? "",
    latitude: place.latitude ?? "",
    longitude: place.longitude ?? "",
    address: place.address ?? "",
    hours: place.horaires ?? "",
    description: place.description ?? "",
    photo: place.photos?.[0] ?? place.image ?? "",
    source: place.source ?? "",
  };
}

function Field({ label, children }) {
  return (
    <label className="admin-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function PlaceForm({ form, onChange, categories, onCancel, onSubmit, busy, submitLabel }) {
  const set = (key) => (e) => onChange({ ...form, [key]: e.target.value });
  return (
    <form className="admin-form" onSubmit={onSubmit}>
      <div className="admin-form__grid">
        <Field label="Nom *">
          <input value={form.name} onChange={set("name")} minLength={2} maxLength={200} required />
        </Field>
        <Field label="Catégorie *">
          <input value={form.category} onChange={set("category")} list="admin-categories" minLength={2} maxLength={50} required />
          <datalist id="admin-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Latitude *">
          <input value={form.latitude} onChange={set("latitude")} type="number" step="any" min={-90} max={90} required />
        </Field>
        <Field label="Longitude *">
          <input value={form.longitude} onChange={set("longitude")} type="number" step="any" min={-180} max={180} required />
        </Field>
        <Field label="Adresse">
          <input value={form.address} onChange={set("address")} maxLength={300} />
        </Field>
        <Field label="Horaires">
          <input value={form.hours} onChange={set("hours")} maxLength={300} placeholder="ex. 9h–18h, fermé le lundi" />
        </Field>
        <Field label="Photo (URL)">
          <input value={form.photo} onChange={set("photo")} type="url" placeholder="https://…" />
        </Field>
        <Field label="Source">
          <input value={form.source} onChange={set("source")} maxLength={300} placeholder="ex. Wikipedia ; https://…" />
        </Field>
      </div>
      <Field label="Description">
        <textarea value={form.description} onChange={set("description")} rows={3} maxLength={2000} />
      </Field>
      <div className="admin-form__actions">
        <Button type="submit" disabled={busy}>
          {busy ? "Enregistrement…" : submitLabel}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

function KeyGate({ onUnlock }) {
  const [draft, setDraft] = useState("");
  return (
    <div className="view">
      <header className="view__head">
        <h1>Administration</h1>
      </header>
      <Notice icon="info">
        Réservé à l’équipe du site : saisissez la clé d’administration (celle configurée côté serveur, variable
        <code> ADMIN_KEY</code>) pour ajouter, modifier ou supprimer des lieux.
      </Notice>
      <form
        className="admin-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) onUnlock(draft.trim());
        }}
      >
        <Field label="Clé d’administration">
          <input type="password" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus autoComplete="off" />
        </Field>
        <div className="admin-form__actions">
          <Button type="submit" disabled={!draft.trim()}>
            Se connecter
          </Button>
        </div>
      </form>
    </div>
  );
}

export default function Admin() {
  const a = useApp();
  const [adminKey, setAdminKey] = useStorage("meknes:adminKey:v1", "", (v) => typeof v === "string");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(null); // null | "new" | place.id
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { tone, text }

  const categories = useMemo(() => [...new Set(a.places.map((p) => p.category).filter(Boolean))].sort(), [a.places]);
  const filtered = useMemo(() => {
    const q = fold(search).trim();
    if (!q) return a.places;
    return a.places.filter((p) => fold(p.name).includes(q) || fold(p.category).includes(q));
  }, [a.places, search]);

  if (!adminKey) return <KeyGate onUnlock={setAdminKey} />;

  const startCreate = () => {
    setForm(EMPTY_FORM);
    setEditing("new");
    setNotice(null);
  };
  const startEdit = (place) => {
    setForm(formOf(place));
    setEditing(place.id);
    setNotice(null);
  };
  const cancelEdit = () => {
    setEditing(null);
    setNotice(null);
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      if (editing === "new") {
        await createPlace(form, adminKey, undefined);
        setNotice({ tone: "info", text: `« ${form.name.trim()} » a été ajouté.` });
      } else {
        await updatePlace(editing, form, adminKey, undefined);
        setNotice({ tone: "info", text: `« ${form.name.trim()} » a été modifié.` });
      }
      setEditing(null);
      a.reload();
    } catch (err) {
      const msg = err instanceof ApiError && err.status === 401 ? "Clé d’administration invalide." : err.message;
      setNotice({ tone: "error", text: msg });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (place) => {
    if (!window.confirm(`Supprimer « ${place.name} » ? Cette action est définitive.`)) return;
    setBusy(true);
    setNotice(null);
    try {
      await deletePlace(place.id, adminKey, undefined);
      setNotice({ tone: "info", text: `« ${place.name} » a été supprimé.` });
      a.reload();
    } catch (err) {
      const msg = err instanceof ApiError && err.status === 401 ? "Clé d’administration invalide." : err.message;
      setNotice({ tone: "error", text: msg });
    } finally {
      setBusy(false);
    }
  };

  let list;
  if (a.loading) list = <Skeletons />;
  else if (a.error)
    list = (
      <Empty icon="alert" title="Les lieux sont indisponibles" actions={<Button onClick={a.reload}>Réessayer</Button>}>
        {a.error}
      </Empty>
    );
  else if (!filtered.length)
    list = <Empty icon="search" title="Aucun lieu trouvé">Essayez un autre mot, ou ajoutez un nouveau lieu.</Empty>;
  else
    list = (
      <ul className="admin-list">
        {filtered.map((p) => (
          <li key={p.id} className="admin-row">
            <div className="admin-row__info">
              <strong>{p.name}</strong>
              <span className="admin-row__meta">{p.category}{p.address ? ` · ${p.address}` : ""}</span>
            </div>
            <div className="admin-row__actions">
              <button type="button" className="link" onClick={() => startEdit(p)}>
                Modifier
              </button>
              <IconButton name="trash" label={`Supprimer ${p.name}`} onClick={() => remove(p)} />
            </div>
          </li>
        ))}
      </ul>
    );

  return (
    <div className="view">
      <header className="view__head">
        <div>
          <h1>Administration</h1>
          <p className="view__sub">{a.places.length} lieu{a.places.length > 1 ? "x" : ""} au total.</p>
        </div>
        <button type="button" className="link" onClick={() => setAdminKey("")}>
          Se déconnecter
        </button>
      </header>

      {notice ? <Notice tone={notice.tone} icon={notice.tone === "error" ? "alert" : "check"}>{notice.text}</Notice> : null}

      {editing ? (
        <section aria-labelledby="admin-form-title">
          <h2 className="section-title" id="admin-form-title">
            {editing === "new" ? "Ajouter un lieu" : "Modifier le lieu"}
          </h2>
          <PlaceForm
            form={form}
            onChange={setForm}
            categories={categories}
            onCancel={cancelEdit}
            onSubmit={submit}
            busy={busy}
            submitLabel={editing === "new" ? "Ajouter" : "Enregistrer"}
          />
        </section>
      ) : (
        <>
          <div className="list-head">
            <h2 className="section-title">Lieux</h2>
            <Button icon="plus" onClick={startCreate}>
              Ajouter un lieu
            </Button>
          </div>
          <input
            className="admin-search"
            type="search"
            placeholder="Rechercher un lieu…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Rechercher un lieu"
          />
          {list}
        </>
      )}
    </div>
  );
}
