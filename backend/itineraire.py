"""Itinéraires proposés par le chatbot.

Le module ne dépend ni de FastAPI ni de la base : main.py lui passe les sites (liste de dict) et une
fonction `appeler_llm`. Principe :

1. `veut_itineraire` repère les demandes de parcours (ou de modification d'un parcours existant).
2. Le modèle reçoit le catalogue des sites (id, nom, catégorie, coordonnées) et doit répondre en JSON :
   {"titre": ..., "reponse": ..., "etapes": [id, ...]}.
3. Les id sont validés contre la base : un lieu inventé par le modèle ne peut jamais arriver sur la carte.
4. Si le modèle est indisponible ou renvoie un JSON inutilisable, un parcours est composé sans IA
   (`itineraire_heuristique`), pour que la fonctionnalité marche toujours (voir SIG-31).
"""
import json
import math
import re
import unicodedata

MAX_ETAPES = 8
RAYON_CENTRE_KM = 8  # au-delà : Volubilis, Moulay Idriss… (excursion, jamais mêlée à la médina par défaut)

# Schéma de sortie imposé à Gemini (mode JSON structuré).
SCHEMA_GEMINI = {
    "type": "OBJECT",
    "properties": {
        "titre": {"type": "STRING"},
        "reponse": {"type": "STRING"},
        "etapes": {"type": "ARRAY", "items": {"type": "INTEGER"}},
    },
    "required": ["titre", "reponse", "etapes"],
}

PROMPT_ITINERAIRE = """Tu es le guide touristique de Meknès et tu composes des itinéraires de visite sur mesure.
Tu réponds UNIQUEMENT par un objet JSON : {"titre": "...", "reponse": "...", "etapes": [id, id, ...]}.

Règles :
- "etapes" contient uniquement des id du catalogue ci-dessous, dans l'ordre de visite. N'invente aucun lieu ni aucun id.
- Adapte le parcours à la demande : durée (environ 2 étapes par heure : 1 h = 2 étapes, demi-journée = 4 à 5, journée = 6 à 8, jamais plus de 8), centres d'intérêt (histoire, artisanat, musées, famille, gastronomie) et lieu de départ ou d'arrivée cité.
- Regroupe les lieux proches et enchaîne-les sans aller-retour (appuie-toi sur les coordonnées lat,lng).
- Pour un déjeuner ou un dîner, place un restaurant proche vers le milieu du parcours.
- Les hôtels et la gare ne servent que de point de départ ou d'arrivée, si l'utilisateur les cite.
- Volubilis, l'arc de Caracalla et Moulay Idriss Zerhoun sont à environ 30 km : ne les propose que s'ils sont demandés, en excursion séparée du centre-ville.
- Si l'utilisateur veut modifier son itinéraire actuel, pars de celui-ci et applique seulement sa demande.
- "reponse" : 2 à 4 phrases chaleureuses en français qui présentent le parcours et son rythme, en citant les étapes dans l'ordre. Signale les lieux marqués [fermeture possible] et rappelle de vérifier les horaires sur place.
- Si la demande est impossible ou n'a pas de rapport avec un itinéraire, mets "etapes" à [] et explique-le dans "reponse"."""


def _plier(t: str) -> str:
    """Minuscules, sans accents ni ponctuation (même logique que plier() dans main.py)."""
    t = unicodedata.normalize("NFD", str(t or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9 ]", " ", t)


# ---------------------------------------------------------------------------
# 1. Détection de l'intention
# ---------------------------------------------------------------------------
_MOTS_ITINERAIRE = (r"itineraires?|parcours|circuits?|balades?|promenades?|programme|planning|planifi\w+|"
                    r"trajets?|tournee|etapes?|visite guidee|chemins?|trace[rz]?")
_DUREE = r"\d+ ?(?:h|heures?|jours?)|journee|demi journee|matinee|apres midi"
_DUREE_AUTONOME = (r"\b(?:une?|1)\s+(?:demi journee|journee|matinee|apres midi)\b"
                   r"|\b\d+\s*(?:h|heures?|jours?)\s+(?:a|dans)\b")
_EXCL_INFO = r"\b(?:combien|suffi\w*|ouvert\w*|ferme\w*|prix|tarif\w*|meteo|chaud|froid|pluie)\b"
_MOTS_MODIF = (r"ajoute\w*|enleve\w*|retire\w*|supprime\w*|remplace\w*|change\w*|modifie\w*|inverse\w*|"
               r"raccourci\w*|allonge\w*|plus court|plus long|sans|termine\w*|finir|commenc\w+|plutot")


def veut_itineraire(question: str, a_itineraire: bool = False) -> bool:
    """Vrai si la question demande un parcours, ou la modification d'un parcours déjà proposé."""
    q = re.sub(r"\s+", " ", _plier(question)).strip()
    if re.search(rf"\b(?:{_MOTS_ITINERAIRE})\b", q):
        return True
    if re.search(r"\b(?:voir|visiter|faire|decouvrir)\b", q) and re.search(rf"\b(?:{_DUREE})\b", q):
        return True
    if re.search(_DUREE_AUTONOME, q) and not re.search(_EXCL_INFO, q):
        return True
    return bool(a_itineraire) and re.search(rf"\b(?:{_MOTS_MODIF})\b", q) is not None


# ---------------------------------------------------------------------------
# 2. Prompt et lecture de la réponse du modèle
# ---------------------------------------------------------------------------
def catalogue(lignes: list[dict]) -> str:
    """Une ligne par site : id | nom | catégorie | lat,lng."""
    out = []
    for l in sorted(lignes, key=lambda x: x["id"]):
        alerte = " [fermeture possible]" if "ATTENTION" in (l.get("horaires") or "") else ""
        out.append(f"{l['id']} | {l['nom']} | {l['categorie']} | {l['lat']:.4f},{l['lng']:.4f}{alerte}")
    return "\n".join(out)


def construire_systeme(lignes: list[dict], actuel: list[int]) -> str:
    par_id = {l["id"]: l for l in lignes}
    texte = PROMPT_ITINERAIRE + "\n\nCatalogue (id | nom | catégorie | lat,lng) :\n" + catalogue(lignes)
    if actuel:
        etapes = " puis ".join(f"{par_id[i]['nom']} (id {i})" for i in actuel)
        texte += f"\n\nItinéraire actuel de l'utilisateur : {etapes}."
    return texte


def lire_json(texte: str) -> dict | None:
    """Extrait un objet JSON d'une réponse de modèle (tolère les blocs ```json)."""
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", (texte or "").strip(), flags=re.I)
    bloc = re.search(r"\{.*\}", t, re.S)
    for candidat in (t, bloc.group(0) if bloc else ""):
        try:
            data = json.loads(candidat)
        except ValueError:
            continue
        if isinstance(data, dict):
            return data
    return None


def valider_etapes(brut, par_id: dict) -> list[int]:
    """Garde uniquement les id qui existent, sans doublon, dans l'ordre donné."""
    ids: list[int] = []
    if not isinstance(brut, list):
        return ids
    for x in brut:
        try:
            i = int(x)
        except (TypeError, ValueError):
            continue
        if i in par_id and i not in ids:
            ids.append(i)
    return ids[:MAX_ETAPES]


# ---------------------------------------------------------------------------
# 3. Repli sans IA
# ---------------------------------------------------------------------------
def _km(a: dict, b: dict) -> float:
    p = math.pi / 180
    x = (math.sin((b["lat"] - a["lat"]) * p / 2) ** 2
         + math.cos(a["lat"] * p) * math.cos(b["lat"] * p) * math.sin((b["lng"] - a["lng"]) * p / 2) ** 2)
    return 6371 * 2 * math.asin(min(1, math.sqrt(x)))


def _plus_proche_voisin(stops: list[dict]) -> list[dict]:
    """Ordonne en partant du premier lieu, puis toujours vers le plus proche restant."""
    restants = list(stops)
    if not restants:
        return []
    ordre = [restants.pop(0)]
    while restants:
        suivant = min(restants, key=lambda s: _km(ordre[-1], s))
        restants.remove(suivant)
        ordre.append(suivant)
    return ordre


_CLASSIQUES = ["bab mansour", "place el hedim", "musee dar jamai", "souks de la medina", "medersa bou inania",
               "grande mosquee", "mausolee moulay", "heri es souani"]

# (motif dans la question, test sur le site, nombre max de lieux)
_THEMES = [
    (r"\b(?:manger|restaurants?|dejeuner|diner|gastronomi\w*|cuisine|repas)\b",
     lambda l: _plier(l["categorie"]) == "restaurant", 2),
    (r"\b(?:musees?|culture\w*)\b",
     lambda l: _plier(l["categorie"]) in ("musee", "artisanat"), 3),
    (r"\b(?:artisanat|souks?|shopping|souvenirs?|damasquinage)\b",
     lambda l: _plier(l["categorie"]) == "artisanat" or "souk" in _plier(l["nom"]), 3),
    (r"\b(?:famille|enfants?|detente|jardins?|nature|calme|parc)\b",
     lambda l: _plier(l["categorie"]) == "loisirs", 3),
    (r"\b(?:histoire|historiques?|monuments?|patrimoine)\b",
     lambda l: _plier(l["categorie"]) in ("monument", "site historique"), 4),
]


def _nombre_etapes(q: str) -> int:
    if m := re.search(r"\b(\d+) ?jours?\b", q):
        return MAX_ETAPES if int(m.group(1)) > 1 else 7
    if m := re.search(r"\b(\d+) ?(?:h|heures?)\b", q):
        return max(2, min(MAX_ETAPES, int(m.group(1)) * 2))
    if re.search(r"\bdemi journee|matinee|apres midi\b", q):
        return 5
    if re.search(r"\bjournee\b", q):
        return 7
    return 5


def itineraire_heuristique(question: str, lignes: list[dict]) -> list[int]:
    """Compose un parcours sans modèle : thèmes de la question, puis grands classiques, ordre géographique."""
    q = re.sub(r"\s+", " ", _plier(question)).strip()
    visitables = [l for l in lignes if _plier(l["categorie"]) not in ("hotel", "transport")]

    if re.search(r"\b(?:volubilis|moulay idriss|zerhoun)\b", q):  # excursion à ~30 km
        exc = [l for l in visitables
               if any(k in _plier(l["nom"]) for k in ("volubilis", "caracalla", "moulay idriss"))]
        return [l["id"] for l in sorted(exc, key=lambda l: l["id"])][:MAX_ETAPES]

    centre = next((l for l in lignes if _plier(l["nom"]).startswith("place el hedim")), None)
    if centre is None and lignes:
        centre = {"lat": sum(l["lat"] for l in lignes) / len(lignes),
                  "lng": sum(l["lng"] for l in lignes) / len(lignes)}
    if centre is None:
        return []
    proches = [l for l in visitables if _km(centre, l) <= RAYON_CENTRE_KM]

    n = _nombre_etapes(q)
    choisis: list[dict] = []
    for motif, test, quota in _THEMES:
        if re.search(motif, q):
            candidats = sorted((l for l in proches if test(l) and l not in choisis), key=lambda l: _km(centre, l))
            choisis += candidats[:quota]
    for cle in _CLASSIQUES:
        if len(choisis) >= n:
            break
        l = next((x for x in proches if _plier(x["nom"]).startswith(cle)), None)
        if l and l not in choisis:
            choisis.append(l)
    choisis = choisis[:n]
    if not choisis:
        return []

    # Les restaurants sortent de la boucle de visite : un seul, glissé vers le milieu (déjeuner).
    # Un second n'est gardé que si la question parle de dîner, et il ferme alors le parcours.
    restos = [l for l in choisis if _plier(l["categorie"]) == "restaurant"]
    autres = [l for l in choisis if l not in restos] or restos[:1]
    if autres == restos[:1]:
        restos = []

    # Départ : Bab Mansour s'il est dans la liste, sinon le premier lieu.
    depart = next((l for l in autres if _plier(l["nom"]).startswith("bab mansour")), autres[0])
    autres.remove(depart)
    ordre = _plus_proche_voisin([depart] + autres)
    if restos:
        milieu = (len(ordre) + 1) // 2
        dejeuner = min(restos, key=lambda r: _km(ordre[milieu - 1], r))
        ordre.insert(milieu, dejeuner)
        if re.search(r"\bdiner\b", q):
            ordre += [r for r in restos if r is not dejeuner][:1]
    return [l["id"] for l in ordre]


# ---------------------------------------------------------------------------
# 4. Point d'entrée
# ---------------------------------------------------------------------------
def _mode_parcours(ids, par_id, lignes) -> str:
    """« walking » pour un parcours du centre/médina, « driving » dès qu'une étape dépasse RAYON_CENTRE_KM."""
    centre = next((l for l in lignes if _plier(l["nom"]).startswith("place el hedim")), None)
    if centre is None:
        return "walking"
    return "driving" if any(_km(centre, par_id[i]) > RAYON_CENTRE_KM for i in ids) else "walking"


def _sortie(ids, par_id, titre, reponse, modele) -> dict:
    return {
        "reponse": reponse,
        "modele": modele,
        "itineraire": {
            "titre": titre or "Parcours proposé",
            "mode": _mode_parcours(ids, par_id, list(par_id.values())),
            "etapes": [{"id": i, "nom": par_id[i]["nom"], "categorie": par_id[i]["categorie"]} for i in ids],
        },
    }


def repondre_itineraire(message: str, historique: list, actuel_ids: list[int], lignes: list[dict],
                        appeler_llm, mock: bool = False) -> dict:
    """Renvoie {"reponse", "modele", "itineraire": {"titre", "etapes": [{id, nom, categorie}]} | None}.

    `appeler_llm(systeme, historique, message, json_mode) -> (texte, nom_du_modele)` peut lever une exception
    (API indisponible, quota…) : on bascule alors sur le parcours automatique.
    """
    par_id = {l["id"]: l for l in lignes}
    actuel = [i for i in actuel_ids if i in par_id]
    data, modele, indisponible = None, ("mock" if mock else "heuristique"), False

    if not mock:
        try:
            texte, modele = appeler_llm(construire_systeme(lignes, actuel), historique, message, True)
            data = lire_json(texte)
        except Exception:  # noqa: BLE001 - toute panne du modèle doit mener au repli, jamais à une erreur 500
            indisponible = True

    if data:
        reponse = str(data.get("reponse") or "").strip()
        titre = str(data.get("titre") or "").strip()[:80]
        ids = valider_etapes(data.get("etapes"), par_id)
        if len(ids) >= 2 and reponse:
            return _sortie(ids, par_id, titre, reponse, modele)
        if not data.get("etapes") and reponse:  # le modèle a choisi de ne proposer aucun parcours
            return {"reponse": reponse, "modele": modele, "itineraire": None}

    ids = itineraire_heuristique(message, lignes)
    if len(ids) < 2:
        return {"reponse": "Je n'ai pas trouvé assez de lieux pour composer ce parcours. "
                           "Précisez la durée ou vos centres d'intérêt (monuments, artisanat, restaurants…).",
                "modele": modele, "itineraire": None}
    debut = ("(Mode test) Voici un parcours" if mock else
             "Le guide IA est momentanément indisponible, voici un parcours composé automatiquement"
             if indisponible else "Voici un parcours possible")
    noms = ", puis ".join(par_id[i]["nom"] for i in ids)
    reponse = f"{debut} en {len(ids)} étapes : {noms}. Vérifiez les horaires sur place avant de partir."
    return _sortie(ids, par_id, "Parcours proposé", reponse, modele)
