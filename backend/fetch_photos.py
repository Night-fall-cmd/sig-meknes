"""Remplit automatiquement les photos des sites depuis Wikimedia Commons.

Pour chaque site de la table poi dont la liste `photos` est vide :
  1. cherche des images sur Wikimedia Commons ("<nom> Meknès") ;
  2. écarte les cartes, logos, drapeaux, images trop petites ou sans rapport avec le nom ;
  3. télécharge la meilleure dans backend/uploads/ (ou garde seulement son URL avec --urls-only) ;
  4. ajoute l'URL dans poi.photos, comme le fait la Médiathèque de l'administration.

Il écrit aussi :
  - backend/photos_report.csv  : ce qui a été choisi pour chaque site, à relire ;
  - uploads/credits.json       : auteur et licence de chaque image (obligation de citer la source).

Utilisation, depuis la racine du projet, avec Docker Compose lancé :
    docker compose exec backend python fetch_photos.py --dry-run     # simulation, rien n'est modifié
    docker compose exec backend python fetch_photos.py               # exécution réelle
    docker compose exec backend python fetch_photos.py --help        # toutes les options

Définissez PHOTO_CONTACT (votre e-mail) dans .env : Wikimedia l'exige dans le User-Agent.
Le script peut être relancé sans risque : il ne traite que les sites sans photo.
"""
import argparse
import csv
import html
import json
import os
import re
import sys
import time
import unicodedata
import uuid
from pathlib import Path

import httpx
import psycopg

API = "https://commons.wikimedia.org/w/api.php"
CONTACT = os.environ.get("PHOTO_CONTACT", "contact-non-renseigne")
USER_AGENT = f"SIG-Meknes/1.0 (projet tourisme Meknes; {CONTACT}) httpx"

UPLOAD_DIR = Path(os.environ.get("ADMIN_UPLOAD_DIR", "uploads"))
URL_PREFIX = "/api/uploads"          # même préfixe que POST /admin/media
MAX_BYTES = 8 * 1024 * 1024
MIN_WIDTH = 640
THUMB_WIDTH = 1280
MIN_NAME_SCORE = 0.6
PAUSE = 2.5                          # secondes entre deux requêtes (modifiable avec --pause)

MIME_EXT = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
STOPWORDS = {"des", "les", "the", "and", "pour", "sur", "dans"}
BAD_TITLE_WORDS = {"map", "maps", "carte", "plan", "logo", "flag", "drapeau", "blason", "coat",
                   "arms", "locator", "diagram", "icon", "signature", "schema", "stamp", "timbre",
                   "seal", "location", "plattegrond"}
LOCATION_HINTS = ("meknes", "mekn", "morocco", "maroc")

# Les titres Commons sont souvent en anglais ou avec une autre graphie : un mot français
# est aussi accepté sous ces formes (clés et valeurs sans accents, en minuscules).
SYNONYMES = {
    "mausolee": ["mausoleum", "mausoleo"], "medersa": ["madrasa", "madrasah", "medrassa", "madrasa"],
    "madrasa": ["medersa", "madrasah"], "place": ["square", "plaza"], "musee": ["museum"],
    "porte": ["gate"], "mosquee": ["mosque"], "grande": ["great", "grand"], "jardin": ["garden", "gardens"],
    "palais": ["palace"], "tombeau": ["tomb"], "greniers": ["granaries", "granary"], "royaux": ["royal"],
    "eglise": ["church"], "remparts": ["ramparts", "walls"], "bassin": ["pool", "basin"],
    "hedim": ["lahdim", "lehdim", "hdim", "hadim"], "hdim": ["lahdim", "hedim"],
    "ismail": ["ismael", "ismail"], "inania": ["inaniya", "inaniyya"],
}


# ---------------------------------------------------------------------------
# Texte
# ---------------------------------------------------------------------------
def norm(texte: str) -> str:
    """Minuscules, sans accents, ponctuation remplacée par des espaces."""
    texte = unicodedata.normalize("NFKD", texte or "")
    texte = "".join(c for c in texte if not unicodedata.combining(c)).lower()
    return re.sub(r"[^a-z0-9]+", " ", texte).strip()


def nettoyer_nom(nom: str) -> str:
    """'Heri es-Souani (greniers royaux)' -> 'Heri es-Souani'."""
    return re.sub(r"\s*\(.*?\)\s*", " ", nom).strip()


def jetons(nom: str) -> list[str]:
    return [t for t in norm(nettoyer_nom(nom)).split() if len(t) >= 3 and t not in STOPWORDS]


def sans_html(texte: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", texte or "")).strip()


def score_nom(tokens: list[str], texte: str) -> float:
    """Part des mots du nom du site retrouvés dans le texte de l'image (0 à 1)."""
    if not tokens:
        return 0.0
    n = norm(texte)
    mots = set(n.split())
    colle = n.replace(" ", "")
    if len(tokens) > 1 and "".join(tokens) in colle:      # ex. "BabMansour"
        return 1.0
    def present(t):
        formes = [t] + SYNONYMES.get(t, [])
        return any(f in mots or (len(f) >= 5 and f in colle) for f in formes)
    return sum(1 for t in tokens if present(t)) / len(tokens)


# ---------------------------------------------------------------------------
# Wikimedia Commons
# ---------------------------------------------------------------------------
def requete(client: httpx.Client, url: str, **kw) -> httpx.Response:
    """GET avec nouvelle tentative si Wikimedia limite le débit (429) ou renvoie une erreur 5xx."""
    for essai in range(5):
        r = client.get(url, **kw)
        if r.status_code == 429 or r.status_code >= 500:
            attente = int(r.headers.get("Retry-After", 0) or 0) or 5 * (essai + 1)
            print(f"   … Wikimedia demande d'attendre ({r.status_code}), pause de {attente}s")
            time.sleep(attente)
            continue
        r.raise_for_status()
        return r
    r.raise_for_status()
    return r


def chercher(client: httpx.Client, requete_texte: str) -> list[dict]:
    params = {
        "action": "query", "format": "json", "formatversion": "2",
        "generator": "search", "gsrsearch": requete_texte, "gsrnamespace": "6", "gsrlimit": "15",
        "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "iiurlwidth": str(THUMB_WIDTH),
        "iiextmetadatafilter": "Artist|LicenseShortName|ImageDescription|Categories|Credit",
    }
    data = requete(client, API, params=params).json()
    pages = data.get("query", {}).get("pages", [])
    return sorted(pages, key=lambda p: p.get("index", 999))


def evaluer(page: dict, tokens: list[str], verifier_lieu: bool) -> tuple[dict | None, str]:
    """Transforme un résultat Commons en candidat noté. Renvoie (candidat, "") ou (None, raison du rejet)."""
    infos = (page.get("imageinfo") or [None])[0]
    if not infos:
        return None, "pas d'infos image"
    mime = infos.get("mime", "")
    if mime not in MIME_EXT:
        return None, f"format {mime or '?'} non accepté"
    largeur, hauteur = infos.get("width", 0), infos.get("height", 0)
    if largeur < MIN_WIDTH:
        return None, f"trop petite ({largeur}px)"

    titre = page.get("title", "")
    mauvais = set(norm(titre).split()) & BAD_TITLE_WORDS
    if mauvais:
        return None, f"carte/logo ({', '.join(sorted(mauvais))})"

    meta = infos.get("extmetadata") or {}
    description = sans_html((meta.get("ImageDescription") or {}).get("value", ""))
    categories = sans_html((meta.get("Categories") or {}).get("value", "")).replace("|", " ")
    texte = f"{titre} {description} {categories}"

    score = score_nom(tokens, texte)
    if score < MIN_NAME_SCORE:
        return None, f"nom peu correspondant (score {score:.2f})"
    lieu_ok = any(h in norm(texte) for h in LOCATION_HINTS)
    if verifier_lieu and not lieu_ok:
        return None, "ni Meknès ni Maroc dans le texte"

    rang = score * 100 + (15 if lieu_ok else 0) + (10 if largeur >= 1200 else 0) \
        + (5 if largeur > hauteur else 0) - page.get("index", 0) * 0.5
    return {
        "titre": titre,
        "rang": rang,
        "score": round(score, 2),
        "mime": mime,
        "url_fichier": infos.get("thumburl") or infos.get("url"),
        "page": infos.get("descriptionurl", ""),
        "auteur": sans_html((meta.get("Artist") or {}).get("value", "")),
        "licence": sans_html((meta.get("LicenseShortName") or {}).get("value", "")),
        "pageid": page.get("pageid"),
    }, ""


def traduire(nom: str) -> str:
    """'Mausolée Moulay Ismaïl' -> 'mausoleum moulay ismail' (première synonyme de chaque mot)."""
    mots = norm(nettoyer_nom(nom)).split()
    return " ".join((SYNONYMES.get(m) or [m])[0] for m in mots)


def trouver_candidats(client, nom: str, verifier_lieu: bool, voulues: int = 1, debug: bool = False) -> list[dict]:
    tokens = jetons(nom)
    propre = nettoyer_nom(nom)
    requetes = [f"{propre} Meknès", f"{propre} Meknes", propre]
    en = traduire(nom)
    if norm(propre) != en:
        requetes.append(f"{en} Meknes")
    vus, candidats = set(), []
    for q in requetes:
        time.sleep(PAUSE)
        pages = chercher(client, q)
        if debug:
            print(f"   recherche « {q} » : {len(pages)} résultat(s)")
        for page in pages:
            if page.get("pageid") in vus:
                continue
            vus.add(page.get("pageid"))
            c, raison = evaluer(page, tokens, verifier_lieu)
            if c:
                candidats.append(c)
            if debug:
                print(f"     {'+' if c else '-'} {page.get('title', '?')}" + (f"  → {raison}" if raison else ""))
        if len(candidats) >= max(2, voulues):
            break
    return sorted(candidats, key=lambda c: c["rang"], reverse=True)


def telecharger(client: httpx.Client, candidat: dict) -> str:
    """Enregistre l'image dans UPLOAD_DIR et renvoie le nom du fichier."""
    r = requete(client, candidat["url_fichier"], follow_redirects=True, timeout=60)
    type_recu = r.headers.get("content-type", "").split(";")[0].strip().lower()
    extension = MIME_EXT.get(type_recu)
    if not extension:
        raise ValueError(f"type inattendu : {type_recu or 'inconnu'}")
    if len(r.content) > MAX_BYTES:
        raise ValueError("image trop lourde (> 8 Mo)")
    nom_fichier = f"{uuid.uuid4().hex}{extension}"
    (UPLOAD_DIR / nom_fichier).write_bytes(r.content)
    return nom_fichier


# ---------------------------------------------------------------------------
# Programme principal
# ---------------------------------------------------------------------------
def charger_credits() -> dict:
    chemin = UPLOAD_DIR / "credits.json"
    if chemin.exists():
        try:
            return json.loads(chemin.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            pass
    return {}


def main() -> int:
    global PAUSE
    ap = argparse.ArgumentParser(description="Ajoute des photos Wikimedia Commons aux sites sans photo.")
    ap.add_argument("--dry-run", action="store_true", help="simulation : ne télécharge rien, ne modifie pas la base")
    ap.add_argument("--urls-only", action="store_true", help="enregistre l'URL Wikimedia au lieu de télécharger l'image")
    ap.add_argument("--per-place", type=int, default=1, metavar="N", help="photos par site (défaut : 1)")
    ap.add_argument("--limit", type=int, default=0, metavar="N", help="ne traiter que les N premiers sites (test)")
    ap.add_argument("--include-existing", action="store_true",
                    help="traiter aussi les sites qui ont déjà des photos (les nouvelles sont ajoutées)")
    ap.add_argument("--no-location-check", action="store_true",
                    help="ne pas exiger 'Meknès' ou 'Maroc' dans le texte de l'image (plus de résultats, plus d'erreurs)")
    ap.add_argument("--report", default="photos_report.csv", help="fichier de rapport CSV")
    ap.add_argument("--pause", type=float, default=PAUSE, metavar="S",
                    help=f"secondes entre deux requêtes (défaut : {PAUSE}) ; augmentez-la si Wikimedia répond 429")
    ap.add_argument("--debug", action="store_true",
                    help="affiche chaque image trouvée et la raison de son rejet (pour comprendre les « aucun résultat »)")
    ap.add_argument("--only", metavar="NOM", help="ne traiter que les sites dont le nom contient NOM (test)")
    args = ap.parse_args()
    PAUSE = args.pause

    if CONTACT == "contact-non-renseigne":
        print("Astuce : définissez PHOTO_CONTACT=votre@email dans .env (demandé par Wikimedia).\n")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    credits = charger_credits()
    lignes = []

    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as conn, \
            httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=30) as client:
        sites = conn.execute("SELECT id, nom, photos FROM poi ORDER BY id").fetchall()
        if not args.include_existing:
            sites = [s for s in sites if not s[2]]
        if args.only:
            sites = [s for s in sites if norm(args.only) in norm(s[1])]
        if args.limit:
            sites = sites[:args.limit]
        print(f"{len(sites)} site(s) à traiter{' (simulation)' if args.dry_run else ''}.\n")

        ok = sans_resultat = erreurs = 0
        for i, (poi_id, nom, photos) in enumerate(sites, 1):
            print(f"[{i}/{len(sites)}] {nom}")
            try:
                candidats = trouver_candidats(client, nom, not args.no_location_check, args.per_place, args.debug)
                if not candidats:
                    print("   ✗ aucune image fiable trouvée")
                    sans_resultat += 1
                    lignes.append([poi_id, nom, "aucun résultat", "", "", "", "", "", ""])
                    continue

                nouvelles = []
                for c in candidats[:args.per_place]:
                    if args.dry_run:
                        valeur = c["url_fichier"]
                    elif args.urls_only:
                        valeur = c["url_fichier"]
                    else:
                        time.sleep(PAUSE / 2)
                        fichier = telecharger(client, c)
                        valeur = f"{URL_PREFIX}/{fichier}"
                        credits[fichier] = {"site": nom, "titre": c["titre"], "auteur": c["auteur"],
                                            "licence": c["licence"], "page": c["page"]}
                    nouvelles.append(valeur)
                    statut = "simulation" if args.dry_run else ("url" if args.urls_only else "téléchargée")
                    lignes.append([poi_id, nom, statut, valeur, c["titre"], c["page"], c["score"],
                                   c["licence"], c["auteur"]])
                    print(f"   ✓ {c['titre']}  (score {c['score']}, {c['licence'] or 'licence ?'})")

                if nouvelles and not args.dry_run:
                    conn.execute("UPDATE poi SET photos = %s WHERE id = %s",
                                 (list(photos or []) + nouvelles, poi_id))
                    (UPLOAD_DIR / "credits.json").write_text(
                        json.dumps(credits, ensure_ascii=False, indent=2), encoding="utf-8")
                ok += 1
            except (httpx.HTTPError, ValueError, OSError) as exc:
                erreurs += 1
                print(f"   ! erreur : {exc}")
                lignes.append([poi_id, nom, f"erreur : {exc}", "", "", "", "", "", ""])

    with open(args.report, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["id", "nom", "statut", "photo", "titre_commons", "page_commons", "score", "licence", "auteur"])
        w.writerows(lignes)

    print(f"\nTerminé : {ok} site(s) avec photo, {sans_resultat} sans résultat, {erreurs} erreur(s).")
    print(f"Rapport à relire : {args.report}")
    if not args.dry_run and not args.urls_only:
        print(f"Crédits (auteur/licence) : {UPLOAD_DIR / 'credits.json'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
