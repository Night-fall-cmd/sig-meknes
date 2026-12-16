# SIG Meknès — administration séparée

## Accès
- Site public : `http://localhost:3000/`
- Connexion administration : `http://localhost:3000/admin/login`
- L'administration n'est plus liée depuis le pied de page ni la navigation publique.

## Authentification
- Le formulaire envoie la clé `ADMIN_KEY` au backend via `POST /admin/login`.
- Le backend retourne un jeton Bearer signé, valable 8 heures.
- Le navigateur conserve le jeton dans `sessionStorage` (session de l'onglet), pas la clé administrateur.
- Les opérations de modification et les endpoints `/admin/*` protégés vérifient le jeton côté backend.
- Aucun endpoint public d'inscription administrateur n'est ajouté.

## Configuration
Conservez votre fichier `.env` existant. Vérifiez que `ADMIN_KEY` contient un secret long, aléatoire et privé. Ne partagez pas `.env` et ne le commitez pas.

## OSRM
Le service `osrm` du `docker-compose.yml` est conservé et utilise :

```yaml
command: osrm-routed --algorithm mld /data/morocco-latest.osrm
volumes:
  - ./data/osrm:/data
```

Le dataset OSRM volumineux n'est pas inclus dans cette archive. Conservez votre dossier local `data/osrm/` avec `morocco-latest.osrm` et ses fichiers associés. L'archive contient seulement `data/osrm/.gitkeep` pour préserver le dossier si nécessaire.

## Mise à jour locale
Depuis le dossier du projet, après avoir fusionné les fichiers de cette archive avec votre copie existante (sans supprimer `.env` ni `data/osrm/`) :

```powershell
docker compose config --services
docker compose up -d --build
docker compose ps
```

Les services attendus sont `db`, `backend`, `frontend` et `osrm`.

## Vérifications
1. Ouvrir `http://localhost:3000/` : aucun accès administration ne doit apparaître.
2. Ouvrir `http://localhost:3000/admin/login` : la page de connexion doit apparaître.
3. Se connecter avec la valeur `ADMIN_KEY` du `.env`.
4. Vérifier les opérations d'administration (liste, ajout/modification, contenu, médias).
5. Tester le calcul d'itinéraire depuis l'interface publique. Le frontend continue d'appeler `/api/route`, le backend continue d'appeler `http://osrm:5000` dans le réseau Compose.

Pour un déploiement public réel, servez le site en HTTPS et ajoutez une limitation de tentatives sur `/admin/login` au niveau du reverse proxy/API. Le jeton signé et expirant ne remplace pas HTTPS.
