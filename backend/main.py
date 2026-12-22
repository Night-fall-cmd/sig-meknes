import base64
import binascii
import hashlib
import hmac
import json
import os
import re
import secrets
import time
import unicodedata
import uuid
from pathlib import Path
from typing import Literal

import httpx
import psycopg
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from psycopg.rows import dict_row
from pydantic import BaseModel, Field

from itineraire import SCHEMA_GEMINI, repondre_itineraire, veut_itineraire

# ---------------------------------------------------------------------------
# Configuration (valeurs lues dans le fichier .env via Docker Compose)
# ---------------------------------------------------------------------------
DATABASE_URL = os.environ["DATABASE_URL"]
OSRM_URL = os.environ.get("OSRM_URL", "http://osrm:5000").rstrip("/")
OSRM_FOOT_URL = os.environ.get("OSRM_FOOT_URL", "http://osrm-foot:5000").rstrip("/")
OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://host.docker.internal:11434").rstrip("/")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "mistral")
ADMIN_KEY = os.environ.get("ADMIN_KEY", "")
CORS_ORIGINS = [o.strip() for o in os.environ.get(
    "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o.strip()]

# Chatbot : "gemini" (par défaut) ou "ollama" (local). CHAT_MOCK=1 renvoie une réponse bidon.
LLM_PROVIDER = os.environ.get("LLM_PROVIDER", "gemini").lower()
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
CHAT_MOCK = os.environ.get("CHAT_MOCK") == "1"
UPLOAD_DIR = Path(os.environ.get("ADMIN_UPLOAD_DIR", "uploads"))
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MAX_UPLOAD_BYTES = 8 * 1024 * 1024
ALLOWED_UPLOAD_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif"}

TAGS = [
    {"name": "Sites", "description": "Lecture et export des sites touristiques (GeoJSON)."},
    {"name": "Recherche", "description": "Recherche par texte, tolérante aux accents et aux fautes."},
    {"name": "Itinéraire", "description": "Calcul d'itinéraire en voiture ou à pied via OSRM."},
    {"name": "Chatbot", "description": "Guide virtuel : FAQ, puis Gemini ou Ollama avec le contexte des sites."},
    {"name": "Administration", "description": "Ajout, modification et suppression de sites. Nécessite une session administrateur Bearer."},
    {"name": "Système", "description": "Vérification de l'état de l'API."},
]

app = FastAPI(
    title="SIG Touristique Meknès",
    description="API de la plateforme touristique de Meknès : sites, recherche, itinéraires et chatbot.",
    version="0.3.0",
    openapi_tags=TAGS,
)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")


# ---------------------------------------------------------------------------
# Base de données
# ---------------------------------------------------------------------------
def connexion():
    return psycopg.connect(DATABASE_URL, row_factory=dict_row)


COLONNES = ("id, nom, categorie, adresse, horaires, description, photos, source, "
            "ST_AsGeoJSON(geom)::json AS geometry")
PROPRIETES = ("id", "nom", "categorie", "adresse", "horaires", "description", "photos", "source")


def feature(ligne: dict, score: float | None = None) -> dict:
    proprietes = {k: ligne[k] for k in PROPRIETES}
    if score is not None:
        proprietes["score"] = round(score, 2)
    return {"type": "Feature", "geometry": ligne["geometry"], "properties": proprietes}


def collection(lignes: list[dict]) -> dict:
    return {"type": "FeatureCollection", "features": [feature(r, r.get("score")) for r in lignes]}


# Petit cache en mémoire des sites pour le chatbot (SIG-29) : évite de relire la table à chaque question.
_CACHE_POI = {"t": 0.0, "lignes": []}
_CACHE_DUREE_S = 60


def lignes_poi() -> list[dict]:
    if time.time() - _CACHE_POI["t"] > _CACHE_DUREE_S:
        with connexion() as conn:
            _CACHE_POI["lignes"] = conn.execute(
                "SELECT id, nom, categorie, adresse, horaires, description, "
                "ST_Y(geom) AS lat, ST_X(geom) AS lng FROM poi ORDER BY id").fetchall()
        _CACHE_POI["t"] = time.time()
    return _CACHE_POI["lignes"]


def vider_cache_poi():
    _CACHE_POI["t"] = 0.0


# ---------------------------------------------------------------------------
# Sites (SIG-12 et SIG-13)
# ---------------------------------------------------------------------------
@app.get("/pois", tags=["Sites"], summary="Liste des sites")
def liste_pois(
    categorie: str | None = Query(None, description="Filtre par catégorie, ex. Monument"),
    bbox: str | None = Query(None, description="Zone de la carte : minLon,minLat,maxLon,maxLat"),
):
    """Renvoie les sites en GeoJSON. Les filtres `categorie` et `bbox` sont optionnels."""
    sql = f"SELECT {COLONNES} FROM poi WHERE TRUE"
    params: list = []
    if categorie:
        sql += " AND categorie = %s"
        params.append(categorie)
    if bbox:
        try:
            min_lon, min_lat, max_lon, max_lat = (float(x) for x in bbox.split(","))
        except ValueError:
            raise HTTPException(422, "bbox doit être : minLon,minLat,maxLon,maxLat")
        sql += " AND geom && ST_MakeEnvelope(%s, %s, %s, %s, 4326)"
        params += [min_lon, min_lat, max_lon, max_lat]
    sql += " ORDER BY id"
    with connexion() as conn:
        return collection(conn.execute(sql, params).fetchall())


@app.get("/pois/{poi_id}", tags=["Sites"], summary="Détail d'un site")
def detail_poi(poi_id: int):
    with connexion() as conn:
        ligne = conn.execute(f"SELECT {COLONNES} FROM poi WHERE id = %s", [poi_id]).fetchone()
    if ligne is None:
        raise HTTPException(404, "Site introuvable")
    return feature(ligne)


class PoiIn(BaseModel):
    nom: str = Field(min_length=2, max_length=200)
    categorie: str = Field(min_length=2, max_length=50)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    adresse: str | None = None
    horaires: str | None = None
    description: str | None = None
    photos: list[str] = []
    source: str | None = None


ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60


class AdminLoginIn(BaseModel):
    key: str = Field(min_length=1, max_length=512)


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _issue_admin_token() -> str:
    expires = int(time.time()) + ADMIN_SESSION_TTL_SECONDS
    payload = _b64url(str(expires).encode("ascii"))
    signature = _b64url(hmac.new(ADMIN_KEY.encode("utf-8"), payload.encode("ascii"), hashlib.sha256).digest())
    return f"{payload}.{signature}"


def _valid_admin_token(token: str) -> bool:
    if not ADMIN_KEY or "." not in token:
        return False
    payload, supplied = token.split(".", 1)
    expected = _b64url(hmac.new(ADMIN_KEY.encode("utf-8"), payload.encode("ascii"), hashlib.sha256).digest())
    if not secrets.compare_digest(supplied, expected):
        return False
    try:
        expires = int(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)).decode("ascii"))
    except (ValueError, UnicodeDecodeError, binascii.Error):
        return False
    return int(time.time()) < expires


@app.post("/admin/login", tags=["Administration"], summary="Ouvrir une session administrateur")
def connexion_admin(credentials: AdminLoginIn):
    if not ADMIN_KEY:
        raise HTTPException(503, "L'accès administrateur n'est pas configuré sur le serveur.")
    if not secrets.compare_digest(credentials.key, ADMIN_KEY):
        raise HTTPException(401, "Identifiants administrateur invalides.")
    return {"access_token": _issue_admin_token(), "token_type": "bearer", "expires_in": ADMIN_SESSION_TTL_SECONDS}


def verifier_cle(authorization: str | None = Header(None, alias="Authorization")):
    """Protège les opérations d'administration avec un jeton signé à durée limitée."""
    if not ADMIN_KEY:
        raise HTTPException(403, "Modifications désactivées : ADMIN_KEY n'est pas configurée.")
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token or not _valid_admin_token(token):
        raise HTTPException(401, "Session administrateur invalide ou expirée.")


@app.get("/admin/verify", tags=["Administration"], summary="Vérifier la session administrateur",
         dependencies=[Depends(verifier_cle)])
def verifier_admin():
    return {"authenticated": True}


class AdminContentIn(BaseModel):
    hero_title: str = Field(default="Meknès Explorer.", max_length=200)
    hero_subtitle: str = Field(default="Toute la ville, une seule carte.", max_length=300)
    hero_description: str = Field(default="", max_length=2000)
    contact_email: str = Field(default="", max_length=320)
    footer_text: str = Field(default="", max_length=500)


def assurer_table_contenu(conn):
    conn.execute("""
        CREATE TABLE IF NOT EXISTS admin_content (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            content JSONB NOT NULL DEFAULT '{}'::jsonb,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    """)


@app.post("/admin/media", tags=["Administration"], summary="Téléverser une image",
          dependencies=[Depends(verifier_cle)])
async def televerser_media(request: Request):
    content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    extension = ALLOWED_UPLOAD_TYPES.get(content_type)
    if not extension:
        raise HTTPException(415, "Format non accepté. Utilisez JPG, PNG, WEBP ou GIF.")
    contenu = await request.body()
    if not contenu:
        raise HTTPException(400, "Le fichier est vide.")
    if len(contenu) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Image trop volumineuse (maximum 8 Mo).")
    nom = f"{uuid.uuid4().hex}{extension}"
    (UPLOAD_DIR / nom).write_bytes(contenu)
    return {"url": f"/api/uploads/{nom}", "filename": nom}


@app.get("/admin/content", tags=["Administration"], summary="Lire le contenu du site",
         dependencies=[Depends(verifier_cle)])
def lire_contenu_admin():
    with connexion() as conn:
        assurer_table_contenu(conn)
        ligne = conn.execute("SELECT content FROM admin_content WHERE id = 1").fetchone()
    return ligne["content"] if ligne else {}


@app.get("/site-content", tags=["Sites"], summary="Lire le contenu public du site")
def lire_contenu_public():
    with connexion() as conn:
        assurer_table_contenu(conn)
        ligne = conn.execute("SELECT content FROM admin_content WHERE id = 1").fetchone()
    return ligne["content"] if ligne else {}


@app.put("/admin/content", tags=["Administration"], summary="Mettre à jour le contenu du site",
         dependencies=[Depends(verifier_cle)])
def modifier_contenu_admin(contenu: AdminContentIn):
    donnees = contenu.model_dump()
    with connexion() as conn:
        assurer_table_contenu(conn)
        conn.execute("""
            INSERT INTO admin_content (id, content, updated_at)
            VALUES (1, %s::jsonb, NOW())
            ON CONFLICT (id) DO UPDATE SET content = EXCLUDED.content, updated_at = NOW()
        """, [json.dumps(donnees, ensure_ascii=False)])
    return donnees


def champs(p: PoiIn) -> list:
    return [p.nom, p.categorie, p.adresse, p.horaires, p.description, p.photos, p.source,
            p.longitude, p.latitude]


@app.post("/pois", status_code=201, tags=["Administration"], summary="Ajouter un site",
          dependencies=[Depends(verifier_cle)])
def creer_poi(poi: PoiIn):
    sql = """INSERT INTO poi (id, nom, categorie, adresse, horaires, description, photos, source, geom)
             VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM poi), %s, %s, %s, %s, %s, %s, %s,
                     ST_SetSRID(ST_MakePoint(%s, %s), 4326))
             RETURNING id"""
    try:
        with connexion() as conn:
            nouvel_id = conn.execute(sql, champs(poi)).fetchone()["id"]
            ligne = conn.execute(f"SELECT {COLONNES} FROM poi WHERE id = %s", [nouvel_id]).fetchone()
    except psycopg.errors.UniqueViolation:
        raise HTTPException(409, "Un site avec ce nom existe déjà.")
    vider_cache_poi()
    return feature(ligne)


@app.put("/pois/{poi_id}", tags=["Administration"], summary="Modifier un site",
         dependencies=[Depends(verifier_cle)])
def modifier_poi(poi_id: int, poi: PoiIn):
    sql = """UPDATE poi SET nom=%s, categorie=%s, adresse=%s, horaires=%s, description=%s,
                    photos=%s, source=%s, geom=ST_SetSRID(ST_MakePoint(%s, %s), 4326)
             WHERE id = %s RETURNING id"""
    try:
        with connexion() as conn:
            if conn.execute(sql, champs(poi) + [poi_id]).fetchone() is None:
                raise HTTPException(404, "Site introuvable")
            ligne = conn.execute(f"SELECT {COLONNES} FROM poi WHERE id = %s", [poi_id]).fetchone()
    except psycopg.errors.UniqueViolation:
        raise HTTPException(409, "Un autre site porte déjà ce nom.")
    vider_cache_poi()
    return feature(ligne)


@app.delete("/pois/{poi_id}", status_code=204, tags=["Administration"],
            summary="Supprimer un site", dependencies=[Depends(verifier_cle)])
def supprimer_poi(poi_id: int):
    with connexion() as conn:
        if conn.execute("DELETE FROM poi WHERE id = %s RETURNING id", [poi_id]).fetchone() is None:
            raise HTTPException(404, "Site introuvable")
    vider_cache_poi()
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Export (SIG-32)
# ---------------------------------------------------------------------------
@app.get("/export", tags=["Sites"], summary="Exporter tous les sites en GeoJSON")
def export():
    """Télécharge le jeu de données complet (fichier poi.geojson)."""
    with connexion() as conn:
        data = collection(conn.execute(f"SELECT {COLONNES} FROM poi ORDER BY id").fetchall())
    return Response(json.dumps(data, ensure_ascii=False), media_type="application/geo+json",
                    headers={"Content-Disposition": 'attachment; filename="poi.geojson"'})


# ---------------------------------------------------------------------------
# Recherche (SIG-14)
# ---------------------------------------------------------------------------
SQL_RECHERCHE = f"""
SELECT * FROM (
  SELECT {COLONNES},
         GREATEST(
           word_similarity(unaccent(%(q)s::text), unaccent(nom)),
           similarity(unaccent(%(q)s::text), unaccent(nom)),
           CASE WHEN unaccent(description) ILIKE '%%' || unaccent(%(q)s::text) || '%%' THEN 0.4 ELSE 0 END,
           CASE WHEN unaccent(categorie) ILIKE '%%' || unaccent(%(q)s::text) || '%%' THEN 0.4 ELSE 0 END
         ) AS score
  FROM poi
  WHERE (%(categorie)s::text IS NULL OR categorie = %(categorie)s::text)
) t
WHERE score >= 0.3
ORDER BY score DESC, nom
LIMIT %(limite)s
"""


@app.get("/search", tags=["Recherche"], summary="Rechercher un site")
def recherche(
    q: str = Query(..., min_length=2, max_length=100, description="Texte cherché, ex. mausolee"),
    categorie: str | None = Query(None, description="Limiter à une catégorie"),
    limite: int = Query(10, ge=1, le=50),
):
    """Recherche dans le nom, la description et la catégorie. Ignore les accents et tolère les fautes.
    Les résultats sont triés du plus pertinent au moins pertinent (champ `score`).
    Nécessite les extensions PostgreSQL pg_trgm et unaccent (voir init.sql)."""
    with connexion() as conn:
        lignes = conn.execute(SQL_RECHERCHE, {"q": q.strip(), "categorie": categorie,
                                              "limite": limite}).fetchall()
    return collection(lignes)


# ---------------------------------------------------------------------------
# Itinéraire (SIG-15)
# ---------------------------------------------------------------------------
@app.get("/route", tags=["Itinéraire"], summary="Calculer un itinéraire")
def itineraire(
    from_lat: float = Query(..., ge=-90, le=90, description="Latitude du départ"),
    from_lng: float = Query(..., ge=-180, le=180, description="Longitude du départ"),
    to_lat: float = Query(..., ge=-90, le=90, description="Latitude de l'arrivée"),
    to_lng: float = Query(..., ge=-180, le=180, description="Longitude de l'arrivée"),
    mode: Literal["driving", "walking"] = Query("driving", description="Mode de transport : driving ou walking"),
):
    """Renvoie la distance, la durée et le tracé (GeoJSON LineString, longitude en premier)."""
    # OSRM attend : longitude,latitude. Un moteur (graphe) par mode : voiture et piéton.
    base, profil = (OSRM_URL, "driving") if mode == "driving" else (OSRM_FOOT_URL, "foot")
    url = f"{base}/route/v1/{profil}/{from_lng},{from_lat};{to_lng},{to_lat}"
    try:
        reponse = httpx.get(url, params={"overview": "full", "geometries": "geojson"}, timeout=10)
    except httpx.HTTPError:
        raise HTTPException(
            503, f"Service d'itinéraire {'à pied' if mode == 'walking' else 'en voiture'} indisponible. Réessayez plus tard."
        )
    donnees = reponse.json() if reponse.headers.get("content-type", "").startswith("application/json") else {}
    if reponse.status_code != 200 or donnees.get("code") != "Ok" or not donnees.get("routes"):
        raise HTTPException(404, "Aucun itinéraire trouvé entre ces deux points.")
    route = donnees["routes"][0]
    return {
        "distance_m": round(route["distance"]),
        "distance_km": round(route["distance"] / 1000, 1),
        "duree_s": round(route["duration"]),
        "duree_min": max(1, round(route["duration"] / 60)),
        "geometry": route["geometry"],
        "mode": mode,
    }


# ---------------------------------------------------------------------------
# Chatbot (SIG-16, SIG-25, SIG-26, SIG-31)
# ---------------------------------------------------------------------------
PROMPT_SYSTEME = (
    "Tu es un guide touristique de Meknès, au Maroc. Tu réponds en français, de façon courte "
    "et chaleureuse. Tu parles uniquement de Meknès et de ses environs (monuments, musées, "
    "restaurants, hôtels, déplacements). Si tu n'es pas sûr d'une information, par exemple des "
    "horaires ou des prix, dis-le et conseille de vérifier sur place. N'invente jamais de lieu."
)


class MessageChat(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=2000)


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    historique: list[MessageChat] = Field(default=[], max_length=20)
    itineraire_actuel: list[int] = Field(default=[], max_length=25)


# --- FAQ (SIG-25) : réponses instantanées, sans appeler le modèle -----------
# Les motifs sont appliqués sur le texte sans accents, en minuscules.
FAQ = [
    (r"^(bonjour|salut|salam|hello|bonsoir)$",
     "Bonjour ! Je suis votre guide de Meknès. Posez-moi une question sur les monuments, restaurants ou hôtels."),
    (r"^(merci|shukran|merci beaucoup)$",
     "Avec plaisir ! N'hésitez pas si vous avez d'autres questions."),
    (r"\b(comment|ou|aller|arriver)\b.*\b(gare|train|oncf)\b|\b(gare|train|oncf)\b.*\b(horaires?|ou|comment)\b",
     "La gare de Meknès El Amir Abdelkader est dans la nouvelle ville (avenue Amir Abdelkader). "
     "Vérifiez les horaires sur oncf-voyages.ma."),
    (r"\bvolubilis\b.*\b(distance|loin|aller|comment|ou)\b|\b(comment|aller)\b.*\bvolubilis\b",
     "Volubilis est à environ 30 km de Meknès. On s'y rend en taxi, en voiture ou avec une excursion. "
     "Vérifiez les horaires sur place."),
    (r"\bfes\b.*\b(loin|distance|aller|comment)\b|\b(comment|aller)\b.*\bfes\b",
     "Fès est à environ 60 km de Meknès, accessible en train ou en grand taxi."),
    (r"\b(meilleure|quand|saison|periode)\b.*\b(visiter|aller|partir|voyage)\b",
     "Le printemps et l'automne sont généralement les plus agréables. L'été peut être très chaud."),
    (r"\b(monnaie|argent|dirham|dirhams|mad|change|distributeur|atm)\b",
     "La monnaie est le dirham marocain (MAD). Prévoyez un peu d'espèces pour les souks et les petits restaurants."),
    (r"\b(langue|parle|arabe|francais|anglais)\b.*\b(on|ici|maroc|meknes)\b",
     "On parle arabe (darija) et berbère, et le français est très répandu. "
     "L'anglais se comprend dans les lieux touristiques."),
    (r"\b(taxi|taxis|transport|transports|bus|se deplacer|circuler)\b",
     "Les petits taxis circulent en ville, les grands taxis relient les villes proches. "
     "Demandez toujours le tarif ou le compteur avant de monter."),
    (r"\b(parking|garer|stationnement)\b",
     "Le stationnement est plus simple dans la nouvelle ville. Près de la médina et de la place El Hedim, "
     "il y a souvent des gardiens de parking."),
    (r"\b(mosquee|mosquees)\b.*\b(visiter|entrer|interieur|non musulman)\b",
     "La plupart des mosquées ne se visitent pas de l'intérieur pour les non-musulmans. "
     "Vous pouvez admirer leur extérieur. Renseignez-vous sur place."),
    (r"\b(tenue|s habiller|short|shorts|vetement|vetements)\b",
     "Privilégiez une tenue décontractée et respectueuse (épaules et genoux couverts), "
     "surtout près des lieux religieux."),
    (r"\b(photo|photos|photographier)\b",
     "Les photos sont en général possibles dans les lieux publics. Demandez toujours l'accord avant "
     "de photographier des personnes, et renseignez-vous dans les lieux religieux."),
    (r"\b(securite|dangereux|danger|arnaque|arnaques)\b",
     "Meknès est une ville accueillante. Comme partout, restez attentif dans les souks, "
     "négociez les prix avant d'acheter et méfiez-vous des faux guides."),
    (r"\b(souk|souks|marchander|negocier)\b",
     "Dans les souks, on marchande avec le sourire : commencez bas et restez courtois. "
     "Les souks sont autour de la place El Hedim."),
    (r"\b(artisanat|damasquinage|souvenir|souvenirs)\b",
     "Meknès est connue pour le damasquinage. Allez voir les souks de la médina "
     "ou le centre artisanal de la Nouvelle Mellah."),
    (r"\b(hammam|hammams)\b",
     "Pour un hammam, renseignez-vous dans votre riad ou hôtel : ils vous orienteront "
     "vers un hammam traditionnel ou un spa."),
    (r"\b(wifi|internet|sim)\b",
     "Le wifi est disponible dans la plupart des hôtels et riads. "
     "Une carte SIM locale s'achète facilement avec un passeport."),
    (r"\b(combien de temps|duree|jours)\b.*\b(visiter|meknes)\b",
     "Une journée suffit pour les incontournables (Bab Mansour, place El Hedim, médina). "
     "Comptez 2 à 3 jours avec Volubilis et Moulay Idriss."),
]


def plier(t: str) -> str:
    """Minuscules, sans accents ni ponctuation."""
    t = unicodedata.normalize("NFD", t).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9 ]", " ", t)


def repondre_faq(question: str) -> str | None:
    q = re.sub(r"\s+", " ", plier(question)).strip()
    for motif, reponse in FAQ:
        if re.search(motif, q):
            return reponse
    return None


# --- Contexte des sites (SIG-26) : RAG simple --------------------------------
MOTS_VIDES = {"dans", "pour", "avec", "quel", "quelle", "quels", "quoi", "meknes", "voir",
              "faire", "peut", "veux", "cherche", "autour", "pres", "visiter", "ville",
              "decouvrir", "conseille", "recommande", "moi", "bien"}


def contexte_poi(question: str, n: int = 4) -> str:
    """Retrouve les sites dont le nom ou la catégorie correspondent à la question."""
    mots = {m.rstrip("s") for m in plier(question).split() if len(m) > 3 and m not in MOTS_VIDES}
    if not mots:
        return ""
    scorees = []
    for l in lignes_poi():
        vocab = {m.rstrip("s") for m in plier(f"{l['nom']} {l['categorie']}").split()}
        score = len(mots & vocab)
        if score:
            scorees.append((score, l))
    scorees.sort(key=lambda x: -x[0])
    blocs = []
    for _, l in scorees[:n]:
        desc = "" if (l["description"] or "").startswith("À rédiger") else (l["description"] or "")
        blocs.append(f"- {l['nom']} ({l['categorie']}) | adresse : {l['adresse'] or 'non précisée'} "
                     f"| horaires : {l['horaires'] or 'non précisés'} | {desc}")
    return "\n".join(blocs)


# --- Fournisseurs de modèle --------------------------------------------------
def appeler_gemini(systeme: str, historique: list, message: str, json_mode: bool = False) -> str:
    if not GEMINI_API_KEY:
        raise HTTPException(503, "Clé Gemini absente : ajoutez GEMINI_API_KEY dans .env.")
    contents = [{"role": "user" if m.role == "user" else "model",
                 "parts": [{"text": m.content}]} for m in historique[-6:]]
    while contents and contents[0]["role"] == "model":  # Gemini doit commencer par "user"
        contents.pop(0)
    contents.append({"role": "user", "parts": [{"text": message}]})
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    gen_config: dict = {"maxOutputTokens": 1500 if json_mode else 800}
    if json_mode:
        gen_config["responseMimeType"] = "application/json"
        gen_config["responseSchema"] = SCHEMA_GEMINI
    try:
        r = httpx.post(url, headers={"x-goog-api-key": GEMINI_API_KEY}, timeout=30, json={
            "systemInstruction": {"parts": [{"text": systeme}]},
            "contents": contents,
            "generationConfig": gen_config,
        })
    except httpx.TimeoutException:
        raise HTTPException(504, "Le guide met trop de temps à répondre. Réessayez.")
    except httpx.HTTPError:
        raise HTTPException(503, "Le guide virtuel est indisponible pour le moment.")
    if r.status_code == 429:
        raise HTTPException(429, "Trop de demandes, réessayez dans un instant.")
    if r.status_code != 200:
        raise HTTPException(502, "Le modèle n'a pas pu répondre (vérifiez la clé et le nom du modèle).")
    try:
        parts = r.json()["candidates"][0]["content"]["parts"]
        texte = "".join(p.get("text", "") for p in parts if not p.get("thought")).strip()
    except (KeyError, IndexError):
        texte = ""
    if not texte:
        raise HTTPException(502, "Réponse vide du modèle. Reformulez votre question.")
    return texte


def appeler_ollama(systeme: str, historique: list, message: str, json_mode: bool = False) -> str:
    messages = [{"role": "system", "content": systeme}]
    messages += [m.model_dump() for m in historique[-6:]]
    messages.append({"role": "user", "content": message})
    payload: dict = {
        "model": OLLAMA_MODEL,
        "messages": messages,
        "stream": False,
        "keep_alive": "30m",
        "options": {"num_predict": 600 if json_mode else 300},
    }
    if json_mode:
        payload["format"] = "json"
    try:
        reponse = httpx.post(f"{OLLAMA_URL}/api/chat", json=payload, timeout=120)
    except httpx.TimeoutException:
        raise HTTPException(504, "Le guide met trop de temps à répondre. Réessayez.")
    except httpx.HTTPError:
        raise HTTPException(503, "Le guide virtuel est indisponible pour le moment.")
    if reponse.status_code != 200:
        raise HTTPException(502, "Le modèle n'a pas pu répondre (modèle absent ou erreur Ollama).")
    texte = reponse.json().get("message", {}).get("content", "").strip()
    if not texte:
        raise HTTPException(502, "Réponse vide du modèle. Reformulez votre question.")
    return texte


def appeler_llm(systeme: str, historique: list, message: str, json_mode: bool = False) -> tuple[str, str]:
    if LLM_PROVIDER == "ollama":
        return appeler_ollama(systeme, historique, message, json_mode), OLLAMA_MODEL
    return appeler_gemini(systeme, historique, message, json_mode), GEMINI_MODEL


@app.post("/chat", tags=["Chatbot"], summary="Poser une question au guide")
def chat(demande: ChatIn):
    """Répond via le générateur d'itinéraire, la FAQ ou le modèle (Gemini ou Ollama, selon LLM_PROVIDER)
    avec le contexte des sites de la base."""
    if veut_itineraire(demande.message, bool(demande.itineraire_actuel)):
        return repondre_itineraire(
            demande.message,
            demande.historique,
            demande.itineraire_actuel,
            lignes_poi(),
            appeler_llm,
            mock=CHAT_MOCK,
        )
    faq = repondre_faq(demande.message)
    if faq:
        return {"reponse": faq, "modele": "faq"}
    if CHAT_MOCK:
        return {"reponse": "(Mode test) Bab Mansour est la porte monumentale de Meknès.", "modele": "mock"}

    systeme = PROMPT_SYSTEME
    ctx = contexte_poi(demande.message)
    if ctx:
        systeme += ("\n\nLieux de notre base (utilise ces informations pour les détails, "
                    "sans rien inventer ; rappelle de vérifier les horaires) :\n" + ctx)

    texte, modele = appeler_llm(systeme, demande.historique, demande.message)
    return {"reponse": texte, "modele": modele}


# ---------------------------------------------------------------------------
# Système
# ---------------------------------------------------------------------------
@app.get("/", tags=["Système"], include_in_schema=False)
def racine():
    return {"message": "API SIG Meknès en marche", "documentation": "/docs"}


def etat_ollama() -> str:
    try:
        r = httpx.get(f"{OLLAMA_URL}/api/tags", timeout=2)
        noms = [m["name"] for m in r.json().get("models", [])]
        return "ok" if any(n.startswith(OLLAMA_MODEL) for n in noms) else "modèle absent"
    except Exception:
        return "indisponible"


def etat_llm() -> dict:
    if CHAT_MOCK:
        return {"llm": "mock"}
    if LLM_PROVIDER == "ollama":
        return {"llm": "ollama", "llm_modele": OLLAMA_MODEL, "llm_etat": etat_ollama()}
    return {"llm": "gemini", "llm_modele": GEMINI_MODEL,
            "llm_etat": "clé présente" if GEMINI_API_KEY else "clé absente"}


def etat_osrm() -> dict:
    """Sonde rapide des deux moteurs d'itinéraire (ne bloque jamais /health plus de ~3 s)."""
    etat = {}
    for nom, base, profil in (("driving", OSRM_URL, "driving"), ("walking", OSRM_FOOT_URL, "foot")):
        try:
            r = httpx.get(f"{base}/nearest/v1/{profil}/-5.5646,33.8926", timeout=1.5)
            etat[nom] = "ok" if r.status_code == 200 else "erreur"
        except httpx.HTTPError:
            etat[nom] = "indisponible"
    return {"osrm": etat}


@app.get("/health", tags=["Système"], summary="État de l'API et de la base")
def sante():
    llm = {**etat_llm(), **etat_osrm()}
    try:
        with connexion() as conn:
            version = conn.execute("SELECT PostGIS_Version() AS v").fetchone()["v"]
            nombre = conn.execute("SELECT COUNT(*) AS n FROM poi").fetchone()["n"]
        return {"api": "ok", "db": "ok", "postgis": version, "sites": nombre, **llm}
    except Exception as e:
        return {"api": "ok", "db": "erreur", "detail": str(e), **llm}