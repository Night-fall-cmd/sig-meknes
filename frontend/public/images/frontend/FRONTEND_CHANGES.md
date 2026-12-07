# Frontend redesign: what changed

## How to apply
Unzip at the repository root (it mirrors `frontend/`) and accept the overwrites. `package.json`, the lockfile, Vite config,
Dockerfile and the backend are untouched: no new dependency, no rebuild of the image needed.

Delete these files, they are no longer used:
- `frontend/src/data/places.js`   (old mock data)
- `frontend/src/previewApi.js`    (replaced by `src/lib/api.js`)
- `frontend/public/icons/`        (Figma-exported icons, replaced by inline SVG; `public/images/*.jpg` are still used)

## 6 pages become 1 screen
One map workspace; the map never leaves the screen. Desktop: side panel with 4 tabs. Phone: draggable bottom sheet + bottom bar.

| Before                         | Now                                                   |
|--------------------------------|-------------------------------------------------------|
| Home + Explore                 | tab Découvrir (hero, picks, filters, list) + the map  |
| Detail page                    | opens inside the panel (`#detail/<id>`, deep-linkable)|
| Planner                        | tab Itinéraire                                        |
| AI guide                       | tab Guide IA (conversation survives tab changes)      |
| Saved                          | tab Favoris                                           |

Old links still work (`#explore`, `#route`, `#route?stops=1,2,3`, `#ai`, `#saved`, `#detail/<id>`).

## Notes for the team
- Favourites, stops and trips now store **ids only** (keys `meknes:*:v2`); places are always read fresh from the API.
- Map tiles: CARTO basemaps (OpenStreetMap data) so the map can follow the light/dark theme. One constant in `MapView.jsx`.
- The backend `/route` only supports driving, so the walking/cycling chips were removed instead of failing; a button opens the
  trip on foot in Google Maps. Google Maps accepts 3 intermediate stops on mobile (9 elsewhere).
- Search is client-side (typo tolerant), so the UI does not depend on the backend `/search` route. `init.sql` only creates PostGIS:
  `/search` needs `CREATE EXTENSION pg_trgm; CREATE EXTENSION unaccent;` if you want to use it.
- Data: places 8 and 19 still contain editor notes ("À rédiger…", "…dans OSM"). The UI hides them; fix them in the CSV/DB.

## Checked
`npm test` 21/21 · production build · axe-core: 0 violations (desktop dark/light, mobile) · no horizontal overflow 320 to 1920 px ·
touch targets ≥ 44 px · OSRM down / Ollama down / API down / geolocation flows exercised against a mock backend.
