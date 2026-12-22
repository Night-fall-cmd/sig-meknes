// Pure helpers for places (no DOM, no Vite env): everything here is unit-tested in places.test.js.

export const fold = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/* ------------------------------------------------------------------ */
/* Categories                                                          */
/* ------------------------------------------------------------------ */
export const ALL = "Tous les lieux";
export const categories = [
  ALL,
  "Monuments",
  "Culture",
  "Loisirs",
  "Gastronomie",
  "Hébergement",
  "Transport",
];

// Raw `categorie` values from the database, grouped for the filter chips.
const GROUP_BY_RAW = new Map([
  ["monument", "Monuments"],
  ["site historique", "Monuments"],
  ["musee", "Culture"],
  ["artisanat", "Culture"],
  ["loisirs", "Loisirs"],
  ["restaurant", "Gastronomie"],
  ["hotel", "Hébergement"],
  ["transport", "Transport"],
]);
const GROUP_FALLBACKS = [
  [/monument|histor|patrimoine|mosque|palais|porte|medina/, "Monuments"],
  [/culture|musee|museum|\bart\b|galerie|artisan/, "Culture"],
  [/restaurant|cuisine|gastronomie|food|cafe/, "Gastronomie"],
  [/hotel|riad|hebergement|accommodation/, "Hébergement"],
  [/nature|jardin|parc|loisir/, "Loisirs"],
];

export function categoryOf(value) {
  const text = fold(value);
  const exact = GROUP_BY_RAW.get(text);
  if (exact) return exact;
  for (const [pattern, group] of GROUP_FALLBACKS) if (pattern.test(text)) return group;
  return value || "Autre";
}

// Pin colour (white glyph on top, ≥ 3:1) and icon for each group.
export const CATEGORY_META = {
  Monuments: { icon: "landmark", color: "#9a6a16" },
  Culture: { icon: "palette", color: "#5b4fc4" },
  Loisirs: { icon: "tree", color: "#1f7f55" },
  Gastronomie: { icon: "utensils", color: "#c2491f" },
  Hébergement: { icon: "bed", color: "#b83a73" },
  Transport: { icon: "train", color: "#3f6382" },
  Autre: { icon: "pin", color: "#5f6f68" },
};
export const metaOf = (category) => CATEGORY_META[categoryOf(category)] ?? CATEGORY_META.Autre;

/* ------------------------------------------------------------------ */
/* Normalisation of API payloads                                       */
/* ------------------------------------------------------------------ */
const number = (v) => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export function imageFor(p) {
  const n = fold(p.name);
  if (/bab mansour/.test(n)) return "/images/bab-mansour.jpg";
  if (/mausolee.*isma/.test(n)) return "/images/mausoleum.jpg";
  if (/^(la )?medina de meknes$|^souks de la medina$/.test(n)) return "/images/medina.jpg";
  const slug = n
    .replace(/\(.*?\)/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `/images/${slug}.jpg`;
}

export function safeUrl(v) {
  return typeof v === "string" && (/^https?:\/\//i.test(v) || /^\/(?!\/)/.test(v)) ? v : "";
}

export function normalizePlace(raw, index = 0) {
  const p = raw.properties || raw,
    c = raw.geometry?.coordinates || p.geometry?.coordinates || p.coordinates || [];
  const lat = number(p.latitude ?? p.lat ?? p.location?.lat) ?? number(c[1]),
    lng = number(p.longitude ?? p.lng ?? p.lon ?? p.location?.lng) ?? number(c[0]);
  const result = {
    ...p,
    id: String(p.id ?? raw.id ?? p._id ?? `place-${index}`),
    name: p.name ?? p.nom ?? p.title ?? "Lieu sans nom",
    category: p.category ?? p.categorie ?? p.type ?? "Autre",
    address: p.address ?? p.adresse ?? "",
    description: p.description ?? "",
    horaires: p.horaires ?? "",
    source: p.source ?? "",
    latitude: lat != null && Math.abs(lat) <= 90 ? lat : null,
    longitude: lng != null && Math.abs(lng) <= 180 ? lng : null,
  };
  result.image = safeUrl(p.image || p.image_url || p.photo || p.photos?.[0]) || imageFor(result);
  return result;
}

export function normalizePayload(p) {
  if (Array.isArray(p)) return p.map(normalizePlace);
  if (Array.isArray(p?.features)) return p.features.map(normalizePlace);
  for (const key of ["places", "sites", "pois", "results", "items", "data"])
    if (p?.[key]) return normalizePayload(p[key]);
  throw new Error("Réponse des lieux invalide.");
}

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */
export const hasCoordinates = (p) => Number.isFinite(p?.latitude) && Number.isFinite(p?.longitude);

export function distanceKm(a, b) {
  if (!hasCoordinates(a) || !hasCoordinates(b)) return Infinity;
  const rad = (n) => (n * Math.PI) / 180;
  const x =
    Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(x)));
}

export function nearestPlaces(places, from, { limit = 3, exclude = null } = {}) {
  return places
    .filter((p) => p.id !== exclude && hasCoordinates(p))
    .map((place) => ({ place, km: distanceKm(from, place) }))
    .filter((x) => Number.isFinite(x.km))
    .sort((a, b) => a.km - b.km)
    .slice(0, limit);
}

const median = (values) => {
  const s = [...values].sort((a, b) => a - b),
    m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Bounding box of the main cluster: a handful of far-away sites (Volubilis is ~30 km out)
// must not shrink the whole city to a dot when fitting the map.
export function coreBounds(list, radiusKm = 6) {
  const pts = list.filter(hasCoordinates);
  if (!pts.length) return null;
  const centre = {
    latitude: median(pts.map((p) => p.latitude)),
    longitude: median(pts.map((p) => p.longitude)),
  };
  const core = pts.filter((p) => distanceKm(centre, p) <= radiusKm);
  return boxOf(core.length >= pts.length / 2 ? core : pts);
}

function boxOf(pts) {
  let minLat = Infinity,
    minLng = Infinity,
    maxLat = -Infinity,
    maxLng = -Infinity;
  for (const p of pts) {
    if (p.latitude < minLat) minLat = p.latitude;
    if (p.latitude > maxLat) maxLat = p.latitude;
    if (p.longitude < minLng) minLng = p.longitude;
    if (p.longitude > maxLng) maxLng = p.longitude;
  }
  return [
    [minLat, minLng],
    [maxLat, maxLng],
  ];
}

// Points to hand the map for "show me these places": one point flies, two corners fit.
export function fitPoints(list, { core = true } = {}) {
  const pts = list.filter(hasCoordinates);
  if (!pts.length) return null;
  if (pts.length === 1) return [[pts[0].latitude, pts[0].longitude]];
  return core ? coreBounds(pts) : boxOf(pts);
}

/* ------------------------------------------------------------------ */
/* Search: accent-insensitive, ranked, tolerant to typos               */
/* ------------------------------------------------------------------ */
const NON_WORD = /[^a-z0-9]+/;
const words = (s) => fold(s).split(NON_WORD).filter(Boolean);
const FIELDS = ["name", "cat", "addr", "desc"];
const FIELD_WEIGHT = { name: 1, cat: 0.7, addr: 0.45, desc: 0.3 };
const indexCache = new WeakMap();

function indexOf(p) {
  let ix = indexCache.get(p);
  if (!ix) {
    ix = {
      name: words(p.name),
      cat: words(`${p.category ?? ""} ${categoryOf(p.category)}`),
      addr: words(p.address),
      desc: words(p.description),
      flatName: fold(p.name),
    };
    indexCache.set(p, ix);
  }
  return ix;
}

// Levenshtein distance that gives up as soon as it must exceed `max`.
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur[j] = v;
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

function wordScore(token, w) {
  if (w === token) return 1;
  if (w.startsWith(token)) return 0.88;
  if (token.length >= 3 && w.includes(token)) return 0.6;
  if (token.length >= 4) {
    const max = token.length >= 8 ? 2 : 1;
    if (editDistance(token, w, max) <= max) return 0.5;
    if (editDistance(token, w.slice(0, token.length), max) <= max) return 0.45;
  }
  return 0;
}

function bestIn(token, ws) {
  let best = 0;
  for (const w of ws) {
    const s = wordScore(token, w);
    if (s > best) {
      best = s;
      if (best === 1) break;
    }
  }
  return best;
}

function scorePlace(ix, tokens, query) {
  let total = 0;
  for (const t of tokens) {
    let best = 0;
    for (const f of FIELDS) best = Math.max(best, bestIn(t, ix[f]) * FIELD_WEIGHT[f]);
    if (best === 0) return 0;
    total += best;
  }
  return total / tokens.length + (ix.flatName.startsWith(query) ? 0.15 : 0);
}

export function filterPlaces(places, search, category, origin = null, radius = null) {
  const query = fold(search).trim();
  const all = words(query);
  const tokens = all.filter((t) => t.length > 1 || all.length === 1);
  const hits = [];
  for (const p of places) {
    if (category !== categories[0] && categoryOf(p.category) !== category) continue;
    if (radius && origin && !(distanceKm(origin, p) <= radius)) continue;
    if (!tokens.length) {
      hits.push({ p, s: 0 });
      continue;
    }
    const s = scorePlace(indexOf(p), tokens, query);
    if (s > 0) hits.push({ p, s });
  }
  if (tokens.length) hits.sort((a, b) => b.s - a.s);
  return hits.map((h) => h.p);
}

export const suggest = (places, query, limit = 6) =>
  filterPlaces(places, query, ALL).slice(0, limit);

// [start, end) ranges of `text` matching the query words, ignoring accents and case.
export function highlightRanges(text, query) {
  const chars = Array.from(String(text ?? ""));
  const folded = chars
    .map((ch) => {
      const f = fold(ch);
      return f.length === 1 ? f : (ch.toLowerCase()[0] ?? ch);
    })
    .join("");
  const ranges = [];
  for (const t of words(query)) {
    if (t.length < 2) continue;
    const i = folded.indexOf(t);
    if (i >= 0) ranges.push([i, i + t.length]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of ranges) {
    const last = merged.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}

/* ------------------------------------------------------------------ */
/* Display helpers                                                     */
/* ------------------------------------------------------------------ */
const NBSP = "\u00a0";

export function formatDistance(km) {
  if (!Number.isFinite(km)) return "";
  if (km < 1) return `${Math.max(10, Math.round(km * 100) * 10)}${NBSP}m`;
  return `${km.toFixed(1).replace(".", ",")}${NBSP}km`;
}

export function formatDuration(seconds) {
  const m = Math.max(1, Math.round(seconds / 60));
  if (m < 60) return `${m}${NBSP}min`;
  const h = Math.floor(m / 60),
    r = m % 60;
  return r ? `${h}${NBSP}h${NBSP}${String(r).padStart(2, "0")}` : `${h}${NBSP}h`;
}

const WARN_HOURS = /attention|ferm[ée]\s+pour/i;
export function hoursInfo(p) {
  const text = String(p?.horaires ?? "").trim();
  return { text: text || "Non communiqués", warn: WARN_HOURS.test(text) };
}

// The data still holds editor notes ("À rédiger…", "À placer comme point… dans OSM").
// They are for the team, not for visitors, so they never reach the screen.
const EDITOR_NOTE = /(^|[.!?]\s+)À\s(?:rédiger|placer)[^.]*\.?/g;
export function publicDescription(p) {
  return String(p?.description ?? "").replace(EDITOR_NOTE, "$1").replace(/\s+/g, " ").trim();
}

// "Wikipedia - liste…; https://www.openstreetmap.org/; …" → [{label, url?}]
export function parseSources(source) {
  const seen = new Set();
  const out = [];
  for (const part of String(source ?? "").split(";")) {
    const text = part.trim();
    if (!text) continue;
    const url = safeUrl(text) && /^https?:\/\/\S+$/i.test(text) ? text : "";
    let label = text;
    if (url) {
      try {
        label = new URL(url).hostname.replace(/^www\./, "");
      } catch {
        continue;
      }
    }
    if (seen.has(label)) continue;
    seen.add(label);
    out.push(url ? { label, url } : { label });
  }
  return out;
}

export function googleMapsUrl(points, travelmode = "walking") {
  const pts = points.filter(hasCoordinates);
  if (pts.length < 2) return "";
  const at = (p) => `${p.latitude},${p.longitude}`;
  const params = new URLSearchParams({
    api: "1",
    origin: at(pts[0]),
    destination: at(pts[pts.length - 1]),
    travelmode,
  });
  const middle = pts.slice(1, -1).slice(0, 9);
  if (middle.length) params.set("waypoints", middle.map(at).join("|"));
  return `https://www.google.com/maps/dir/?${params}`;
}

/* ------------------------------------------------------------------ */
/* Editorial picks                                                     */
/* ------------------------------------------------------------------ */
const FEATURED = [/bab mansour/, /mausolee.*isma/, /^souks de la medina$/];
export function pickFeatured(places) {
  const out = [];
  for (const re of FEATURED) {
    const p = places.find((x) => re.test(fold(x.name)));
    if (p && !out.includes(p)) out.push(p);
  }
  for (const p of places) if (out.length < 3 && !out.includes(p)) out.push(p);
  return out.slice(0, 3);
}

export const ROUTE_PRESETS = [
  {
    id: "imperiale",
    label: "La cité impériale",
    keys: ["bab mansour", "place el hedim", "musee dar jamai", "mausolee moulay ismail", "heri es-souani"],
  },
  {
    id: "medina",
    label: "Médina et souks",
    keys: ["place el hedim", "souks de la medina", "medersa bou inania", "grande mosquee de meknes", "mosquee nejjarine"],
  },
  { id: "volubilis", label: "Volubilis et Moulay Idriss", keys: ["volubilis", "moulay idriss"], mode: "driving" },
];

export function resolvePreset(preset, places) {
  const out = [];
  for (const key of preset.keys) {
    const p = places.find((x) => fold(x.name).startsWith(key));
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

// Places whose name appears in a chat answer, in order of appearance.
export function mentionedPlaces(text, places, limit = 4) {
  const hay = fold(text);
  const found = [];
  for (const p of places) {
    const key = fold(p.name).replace(/\s*\([^)]*\)/g, "").trim();
    if (key.length < 6) continue;
    const at = hay.indexOf(key);
    if (at >= 0) found.push({ p, at });
  }
  return found
    .sort((a, b) => a.at - b.at)
    .slice(0, limit)
    .map((x) => x.p);
}

export function moveStop(stops, index, delta) {
  const n = [...stops];
  if (index + delta < 0 || index + delta >= n.length) return n;
  [n[index], n[index + delta]] = [n[index + delta], n[index]];
  return n;
}
