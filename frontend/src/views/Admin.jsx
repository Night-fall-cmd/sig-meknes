import { useEffect, useMemo, useState } from "react";
import { API_BASE } from "../lib/api.js";
import { Icon } from "../components/UI.jsx";
import "./admin.css";

const EMPTY = { nom: "", categorie: "Monument", latitude: "", longitude: "", adresse: "", horaires: "", description: "", photos: [], source: "" };
const DEFAULT_CONTENT = { hero_title: "Meknès Explorer.", hero_subtitle: "Toute la ville, une seule carte.", hero_description: "Découvrez les monuments, la culture et les trésors de Meknès.", contact_email: "", footer_text: "Meknès Explorer · Projet SIG touristique de Meknès." };

async function api(path, token, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) },
  });
  if (!response.ok) {
    let message = `Erreur ${response.status}`;
    try { message = (await response.json()).detail || message; } catch {}
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
}

function AdminLogin({ onLogin, error, busy, theme, onToggleTheme }) {
  const [key, setKey] = useState("");
  return <main className="admin-login">
    <div className="admin-login__card">
      <button className="admin-outline admin-login__theme" type="button" onClick={onToggleTheme}><Icon name={theme === "dark" ? "sun" : "moon"} size={16}/>{theme === "dark" ? "Mode clair" : "Mode sombre"}</button>
      <img className="admin-login__logo" src={theme === "dark" ? "/brand/meknes-explorer-dark.png" : "/brand/meknes-explorer-light.png"} alt="Meknès Explorer — plateforme touristique SIG"/>
      <p className="admin-eyebrow">MEKNÈS EXPLORER · ESPACE PRIVÉ</p>
      <h1>Administration</h1>
      <p className="admin-muted">Accès réservé aux personnes autorisées. Utilisez votre identifiant administrateur.</p>
      <form onSubmit={e => { e.preventDefault(); onLogin(key); }}>
        <label>Clé administrateur</label>
        <input autoComplete="current-password" type="password" value={key} onChange={e=>setKey(e.target.value)} placeholder="Mot de passe administrateur" required/>
        {error && <p className="admin-error">{error}</p>}
        <button className="admin-primary" disabled={busy || !key.trim()}>{busy ? "Vérification…" : "Se connecter"} <Icon name="navigation" size={17}/></button>
      </form>
      <button className="admin-backlink" onClick={()=>{ location.href="/"; }}>← Retour au site public</button>
    </div>
  </main>;
}

export default function Admin({ onExit }) {
  const [token, setToken] = useState(() => sessionStorage.getItem("meknes:admin-session") || "");
  const [theme, setTheme] = useState(() => localStorage.getItem("meknes:admin-theme") || "dark");
  const [loginError, setLoginError] = useState("");
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState("places");
  const [places, setPlaces] = useState([]);
  const [content, setContent] = useState(DEFAULT_CONTENT);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [photoText, setPhotoText] = useState("");
  const [uploadPlaceId, setUploadPlaceId] = useState("");
  const [uploading, setUploading] = useState(false);

  const load = async (sessionToken) => {
    setLoading(true); setError("");
    try {
      const [geo, page] = await Promise.all([api("/pois", sessionToken), api("/admin/content", sessionToken)]);
      setPlaces((geo.features || []).map(f => ({...f.properties, latitude: f.geometry.coordinates[1], longitude: f.geometry.coordinates[0]})));
      setContent({...DEFAULT_CONTENT, ...(page || {})});
    } catch(e) {
      setError(e.message);
      if (e.message.toLowerCase().includes("session") || /401|403/.test(e.message)) {
        sessionStorage.removeItem("meknes:admin-session"); setToken(""); setLoginError("Votre session a expiré. Veuillez vous reconnecter.");
      }
    } finally { setLoading(false); }
  };
  const login = async secret => {
    setBusy(true); setLoginError("");
    try {
      const response = await fetch(`${API_BASE}/admin/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: secret }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || "Connexion impossible.");
      sessionStorage.setItem("meknes:admin-session", result.access_token);
      setToken(result.access_token);
      await load(result.access_token);
    } catch(e) { setLoginError(e.message); }
    finally { setBusy(false); }
  };
  const logout = () => { sessionStorage.removeItem("meknes:admin-session"); setToken(""); setPlaces([]); setSection("places"); setLoginError(""); };

  useEffect(() => { if (token) load(token); }, []);
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("meknes:admin-theme", theme);
  }, [theme]);
  const toggleTheme = () => setTheme(current => current === "dark" ? "light" : "dark");
  const categories = useMemo(()=>[...new Set(places.map(p=>p.categorie).filter(Boolean))].sort(),[places]);
  const filtered = useMemo(()=>places.filter(p=>(p.nom||"").toLowerCase().includes(search.toLowerCase()) || (p.categorie||"").toLowerCase().includes(search.toLowerCase())),[places,search]);
  const startNew = () => { setEditing("new"); setForm({...EMPTY}); setPhotoText(""); };
  const startEdit = p => { setEditing(p.id); setForm({...p, photos:p.photos||[]}); setPhotoText((p.photos||[]).join("\n")); };
  const savePlace = async e => {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    const payload = {...form, latitude:Number(form.latitude), longitude:Number(form.longitude), photos:photoText.split("\n").map(x=>x.trim()).filter(Boolean)};
    try {
      const result = await api(editing==="new" ? "/pois" : `/pois/${editing}`, token, {method:editing==="new"?"POST":"PUT",body:JSON.stringify(payload)});
      setEditing(null); await load(token); setNotice(editing==="new"?"Lieu ajouté avec succès.":"Lieu modifié avec succès.");
    } catch(e) { setError(e.message); } finally { setBusy(false); }
  };
  const removePlace = async p => {
    if (!confirm(`Supprimer « ${p.nom} » ? Cette action est définitive.`)) return;
    try { await api(`/pois/${p.id}`,token,{method:"DELETE"}); await load(token); setNotice("Lieu supprimé."); }
    catch(e){setError(e.message);}
  };
  const uploadMedia = async event => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
      setError("Format non accepté. Utilisez JPG, PNG, WEBP ou GIF."); return;
    }
    if (file.size > 8 * 1024 * 1024) { setError("Image trop volumineuse (maximum 8 Mo)."); return; }
    const targetId = uploadPlaceId || String(places[0]?.id || "");
    const target = places.find(p => String(p.id) === targetId);
    if (!target) { setError("Choisissez d’abord le lieu auquel associer cette image."); return; }
    setUploading(true); setError(""); setNotice("");
    try {
      const response = await fetch(`${API_BASE}/admin/media`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": file.type }, body: file });
      if (!response.ok) {
        let message = `Erreur ${response.status}`;
        try { message = (await response.json()).detail || message; } catch {}
        throw new Error(message);
      }
      const uploaded = await response.json();
      await api(`/pois/${target.id}`, token, { method: "PUT", body: JSON.stringify({ ...target, photos: [...(target.photos || []), uploaded.url] }) });
      await load(token);
      setNotice(`Image téléversée et associée à « ${target.nom} ».`);
    } catch (e) { setError(e.message); }
    finally { setUploading(false); }
  };
  const saveContent = async e => {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try { await api("/admin/content",token,{method:"PUT",body:JSON.stringify(content)}); setNotice("Contenu du site enregistré."); }
    catch(e){setError(e.message);} finally{setBusy(false);}
  };
  if (!token) return <AdminLogin onLogin={login} error={loginError} busy={busy} theme={theme} onToggleTheme={toggleTheme}/>;
  return <div className="admin-shell">
    <aside className="admin-sidebar">
      <a className="admin-brand" href="/"><img className="admin-brand__logo" src={theme === "dark" ? "/brand/meknes-explorer-mark-dark.png" : "/brand/meknes-explorer-mark.png"} alt="Meknès Explorer"/><span><b>Meknès</b><small>EXPLORER · ADMIN</small></span></a>
      <p className="admin-nav-label">GESTION DU SITE</p>
      {[
        ["places","pin","Lieux touristiques"],["content","list","Contenu du site"],["media","globe","Médiathèque"],["categories","list","Catégories"]
      ].map(([id,icon,label])=><button key={id} className={`admin-nav ${section===id?"active":""}`} onClick={()=>{setSection(id);setEditing(null);setError("");}}><Icon name={icon} size={18}/>{label}</button>)}
      <div className="admin-sidebar__bottom">
        <div className="admin-user"><span className="admin-avatar">A</span><span><b>Administrateur</b><small>Accès sécurisé</small></span></div>
        <button className="admin-nav" onClick={logout}><Icon name="external" size={18}/>Déconnexion</button>
        <button className="admin-nav" onClick={()=>{ location.href="/"; }}><Icon name="external" size={18}/>Voir le site public</button>
      </div>
    </aside>
    <main className="admin-main">
      <header className="admin-topbar"><div><p className="admin-eyebrow">ESPACE D’ADMINISTRATION</p><h1>{({places:"Lieux touristiques",content:"Contenu du site",media:"Médiathèque",categories:"Catégories"})[section]}</h1></div><div className="admin-topbar__actions"><button className="admin-outline admin-theme-toggle" onClick={toggleTheme} aria-label={theme === "dark" ? "Activer le thème clair" : "Activer le thème sombre"}><Icon name={theme === "dark" ? "sun" : "moon"} size={17}/><span>{theme === "dark" ? "Mode clair" : "Mode sombre"}</span></button><button className="admin-outline" onClick={()=>load(token)}><Icon name="refresh" size={16}/> Actualiser</button></div></header>
      {error && <div className="admin-alert">{error}</div>}
      {notice && <div className="admin-notice">{notice}</div>}
      {loading ? <div className="admin-empty">Chargement des données…</div> : <>
        {section==="places" && <section className="admin-section">
          <div className="admin-toolbar"><div><h2>Votre patrimoine, en un seul endroit</h2><p>{places.length} lieu(x) enregistré(s)</p></div><button className="admin-primary" onClick={startNew}><Icon name="plus" size={17}/> Ajouter un lieu</button></div>
          {editing!==null ? <form className="admin-form-card" onSubmit={savePlace}>
            <div className="admin-form-head"><h2>{editing==="new"?"Ajouter un lieu":"Modifier le lieu"}</h2><button type="button" className="admin-icon-btn" onClick={()=>setEditing(null)}><Icon name="close"/></button></div>
            <div className="admin-form-grid">
              {[["nom","Nom du lieu"],["categorie","Catégorie"],["latitude","Latitude"],["longitude","Longitude"],["adresse","Adresse"],["horaires","Horaires"]].map(([name,label])=><label key={name}>{label}<input required={["nom","categorie","latitude","longitude"].includes(name)} type={["latitude","longitude"].includes(name)?"number":"text"} step="any" value={form[name]??""} onChange={e=>setForm({...form,[name]:e.target.value})}/></label>)}
              <label className="wide">Description<textarea rows="3" value={form.description||""} onChange={e=>setForm({...form,description:e.target.value})}/></label>
              <label className="wide">Photos — une URL par ligne<textarea rows="3" value={photoText} onChange={e=>setPhotoText(e.target.value)} placeholder="https://…"/></label>
              <label className="wide">Source / lien d’information<input value={form.source||""} onChange={e=>setForm({...form,source:e.target.value})}/></label>
            </div>
            <div className="admin-form-actions"><button type="button" className="admin-outline" onClick={()=>setEditing(null)}>Annuler</button><button className="admin-primary" disabled={busy}>{busy?"Enregistrement…":"Enregistrer"}</button></div>
          </form> : <>
            <div className="admin-search"><Icon name="search" size={18}/><input placeholder="Rechercher un lieu ou une catégorie…" value={search} onChange={e=>setSearch(e.target.value)}/></div>
            <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Lieu</th><th>Catégorie</th><th>Coordonnées</th><th>Photos</th><th></th></tr></thead><tbody>
              {filtered.map(p=><tr key={p.id}><td><b>{p.nom}</b><small>{p.adresse||"Adresse non renseignée"}</small></td><td><span className="admin-pill">{p.categorie}</span></td><td>{Number(p.latitude).toFixed(4)}, {Number(p.longitude).toFixed(4)}</td><td>{(p.photos||[]).length}</td><td className="admin-actions"><button title="Modifier" onClick={()=>startEdit(p)}><Icon name="info" size={17}/></button><button title="Supprimer" onClick={()=>removePlace(p)}><Icon name="trash" size={17}/></button></td></tr>)}
              {!filtered.length&&<tr><td colSpan="5" className="admin-empty">Aucun lieu trouvé.</td></tr>}
            </tbody></table></div>
          </>}
        </section>}
        {section==="content" && <form className="admin-form-card admin-content-form" onSubmit={saveContent}>
          <div><h2>Personnaliser la page d’accueil</h2><p>Ces informations sont enregistrées côté serveur.</p></div>
          { [["hero_title","Titre principal"],["hero_subtitle","Sous-titre"],["hero_description","Description"],["contact_email","E-mail de contact"],["footer_text","Texte du pied de page"]].map(([k,label])=><label key={k}>{label}{k==="hero_description"||k==="footer_text"?<textarea rows="3" value={content[k]||""} onChange={e=>setContent({...content,[k]:e.target.value})}/>:<input value={content[k]||""} onChange={e=>setContent({...content,[k]:e.target.value})}/>}</label>)}
          <div className="admin-form-actions"><button className="admin-primary" disabled={busy}>{busy?"Enregistrement…":"Enregistrer le contenu"}</button></div>
        </form>}
        {section==="categories" && <section className="admin-section"><div className="admin-toolbar"><div><h2>Catégories des lieux</h2><p>Les catégories sont définies depuis les fiches des lieux.</p></div></div><div className="admin-category-grid">{categories.map(c=><div className="admin-category" key={c}><Icon name="list" size={19}/><b>{c}</b><span>{places.filter(p=>p.categorie===c).length} lieu(x)</span></div>)}</div><p className="admin-help">Pour renommer une catégorie, modifiez la catégorie des lieux concernés dans « Lieux touristiques ».</p></section>}
        {section==="media" && <section className="admin-section"><div className="admin-toolbar"><div><h2>Bibliothèque d’images</h2><p>Téléversez une image et associez-la directement à un lieu.</p></div></div><div className="admin-upload-card"><label>Associer l’image à<select value={uploadPlaceId || String(places[0]?.id || "")} onChange={e=>setUploadPlaceId(e.target.value)}>{places.map(p=><option key={p.id} value={p.id}>{p.nom}</option>)}</select></label><label className="admin-upload-button"><Icon name="plus" size={18}/>{uploading?"Téléversement…":"Choisir une image"}<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={uploading || !places.length} onChange={uploadMedia}/></label><small>JPG, PNG, WEBP ou GIF · 8 Mo maximum</small></div><div className="admin-media-grid">{places.flatMap(p=>(p.photos||[]).map((url,i)=><article className="admin-media" key={`${p.id}-${i}`}><img src={url} alt={p.nom} onError={e=>{e.currentTarget.style.opacity=".25"}}/><div><b>{p.nom}</b><small title={url}>{url}</small><button className="admin-text-btn" onClick={()=>{setSection("places");startEdit(p);}}>Modifier la fiche</button></div></article>))}</div>{!places.some(p=>p.photos?.length)&&<p className="admin-empty">Aucune photo n’est encore associée aux lieux.</p>}<p className="admin-help">Les images téléversées sont enregistrées dans le dossier backend/uploads et leurs URL sont ajoutées à la fiche du lieu sélectionné.</p></section>}
      </>}
    </main>
  </div>;
}
