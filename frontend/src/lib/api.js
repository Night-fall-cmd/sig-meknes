// Single place that talks to the FastAPI backend (through the Vite proxy: /api → backend).
import { normalizePayload, normalizePlace } from "./places.js";

export const API_BASE = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");
const PLACES_URL = import.meta.env.VITE_PLACES_ENDPOINT || `${API_BASE}/pois`;
const CHAT_URL = import.meta.env.VITE_CHAT_ENDPOINT || `${API_BASE}/chat`;

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

// Combines the caller's AbortSignal with a timeout.
function withTimeout(parent, ms) {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort(parent.reason);
  if (parent?.aborted) ctrl.abort(parent.reason);
  else parent?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => ctrl.abort(new DOMException("timeout", "TimeoutError")), ms);
  return {
    signal: ctrl.signal,
    done() {
      clearTimeout(timer);
      parent?.removeEventListener("abort", onAbort);
    },
  };
}

// FastAPI errors look like {"detail": "message"}: show that message, it is already in French.
async function detailOf(res) {
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") return body.detail;
  } catch {
    /* not JSON */
  }
  return `Le serveur a répondu avec une erreur (${res.status}).`;
}

async function request(url, { signal, timeout = 15000, ...init } = {}) {
  const t = withTimeout(signal, timeout);
  try {
    const res = await fetch(url, { ...init, signal: t.signal });
    if (!res.ok) throw new ApiError(await detailOf(res), res.status);
    return await res.json();
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (e?.name === "TimeoutError") throw new ApiError("Le serveur met trop de temps à répondre.", 504);
    if (signal?.aborted) throw e;
    throw new ApiError("Impossible de joindre le serveur. Vérifiez votre connexion.", 0);
  } finally {
    t.done();
  }
}

export async function getPlaces(signal) {
  return normalizePayload(await request(PLACES_URL, { signal }));
}

// --- Administration (SIG-12/13) : protégé par la clé X-API-Key (voir backend ADMIN_KEY) -----

// A place form, as PoiIn on the backend: nom/categorie/latitude/longitude required,
// the rest optional. `photos` is a single URL here, kept as a one-item list for the API.
function placePayload(form) {
  return {
    nom: form.name.trim(),
    categorie: form.category.trim(),
    latitude: Number(form.latitude),
    longitude: Number(form.longitude),
    adresse: form.address?.trim() || null,
    horaires: form.hours?.trim() || null,
    description: form.description?.trim() || null,
    photos: form.photo?.trim() ? [form.photo.trim()] : [],
    source: form.source?.trim() || null,
  };
}

export async function createPlace(form, adminKey, signal) {
  const data = await request(PLACES_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": adminKey },
    body: JSON.stringify(placePayload(form)),
    signal,
  });
  return normalizePlace(data);
}

export async function updatePlace(id, form, adminKey, signal) {
  const data = await request(`${PLACES_URL}/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-API-Key": adminKey },
    body: JSON.stringify(placePayload(form)),
    signal,
  });
  return normalizePlace(data);
}

// 204 No Content: bypasses request()'s res.json() since there is no body to parse.
export async function deletePlace(id, adminKey, signal) {
  const t = withTimeout(signal, 15000);
  try {
    const res = await fetch(`${PLACES_URL}/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "X-API-Key": adminKey },
      signal: t.signal,
    });
    if (!res.ok) throw new ApiError(await detailOf(res), res.status);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (e?.name === "TimeoutError") throw new ApiError("Le serveur met trop de temps à répondre.", 504);
    if (signal?.aborted) throw e;
    throw new ApiError("Impossible de joindre le serveur. Vérifiez votre connexion.", 0);
  } finally {
    t.done();
  }
}

// The backend routes one leg at a time (GET /route, driving only): fetch all legs in parallel
// and stitch the geometries. Distances are metres, durations seconds.
export async function getRoute(points, signal) {
  const legs = await Promise.all(
    points.slice(1).map((to, i) => {
      const from = points[i];
      const qs = new URLSearchParams({
        from_lat: from.latitude,
        from_lng: from.longitude,
        to_lat: to.latitude,
        to_lng: to.longitude,
      });
      return request(`${API_BASE}/route?${qs}`, { signal, timeout: 20000 });
    }),
  );
  const coordinates = [];
  for (const leg of legs)
    for (const [lng, lat] of leg.geometry.coordinates) {
      const last = coordinates[coordinates.length - 1];
      if (!last || last[0] !== lng || last[1] !== lat) coordinates.push([lng, lat]);
    }
  return {
    geometry: { type: "LineString", coordinates },
    distance: legs.reduce((sum, l) => sum + l.distance_m, 0),
    duration: legs.reduce((sum, l) => sum + l.duree_s, 0),
    legs: legs.map((l) => ({ distance: l.distance_m, duration: l.duree_s })),
  };
}

// The backend keeps the last 6 turns and rejects messages above 2000 characters.
export async function askGuide(message, history, signal) {
  const data = await request(CHAT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      historique: history.slice(-6).map((m) => ({ role: m.role, content: String(m.content).slice(0, 2000) })),
    }),
    signal,
    timeout: 130000,
  });
  const answer = typeof data?.reponse === "string" ? data.reponse.trim() : "";
  if (!answer) throw new ApiError("Le guide n’a pas pu répondre. Réessayez.", 502);
  return answer;
}
