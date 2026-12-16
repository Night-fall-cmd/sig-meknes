# Meknès Explorer logo integration

The three supplied logo artworks are integrated as theme-aware brand assets:

- `frontend/public/brand/meknes-explorer-light.png`: forest-green/gold horizontal logo for light backgrounds.
- `frontend/public/brand/meknes-explorer-dark.png`: ivory/gold horizontal logo for dark backgrounds.
- `frontend/public/brand/meknes-explorer-mark.png`: standalone emblem for light backgrounds and favicon.
- `frontend/public/brand/meknes-explorer-mark-dark.png`: standalone emblem for dark admin sidebar.

The public header and admin login switch horizontal logo automatically with the current theme. The admin sidebar switches standalone emblem. The favicon uses the standalone emblem.

The supplied source PNGs had a textured backdrop, so transparent alpha masks were generated for website use. Please inspect the result on both light and dark backgrounds; image-generation source artwork can contain fine texture around intricate lines.

After copying/merging this project into the existing working directory, keep your own `.env` and `data/osrm/` dataset. Then run `docker compose up -d --build frontend` (or rebuild all services with `docker compose up -d --build`).
