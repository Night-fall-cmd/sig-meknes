// Single place that talks to the FastAPI backend (through the Vite proxy: /api → backend).
import { normalizePayload } from "./places.js";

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

// The backend routes one leg at a time (GET /route, `mode` = driving | walking): fetch all legs in parallel
// and stitch the geometries. Distances are metres, durations seconds.
export async function getRoute(points, signal, mode = "driving") {
  const legs = await Promise.all(
    points.slice(1).map((to, i) => {
      const from = points[i];
      const qs = new URLSearchParams({
        from_lat: from.latitude,
        from_lng: from.longitude,
        to_lat: to.latitude,
        to_lng: to.longitude,
        mode,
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
    mode,
    geometry: { type: "LineString", coordinates },
    distance: legs.reduce((sum, l) => sum + l.distance_m, 0),
    duration: legs.reduce((sum, l) => sum + l.duree_s, 0),
    legs: legs.map((l) => ({ distance: l.distance_m, duration: l.duree_s })),
  };
}

// The backend keeps the last 6 turns and rejects messages above 2000 characters.
// `currentRoute` : id des étapes de l'itinéraire en cours, pour les demandes de modification.
// Renvoie { answer, route } ; `route` vaut null si le guide n'a pas proposé de parcours.
export async function askGuide(message, history, signal, currentRoute = []) {
  const data = await request(CHAT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      historique: history.slice(-6).map((m) => ({ role: m.role, content: String(m.content).slice(0, 2000) })),
      itineraire_actuel: currentRoute.slice(0, 25),
    }),
    signal,
    timeout: 130000,
  });
  const answer = typeof data?.reponse === "string" ? data.reponse.trim() : "";
  if (!answer) throw new ApiError("Le guide n’a pas pu répondre. Réessayez.", 502);
  const steps = Array.isArray(data?.itineraire?.etapes) ? data.itineraire.etapes : [];
  const route =
    steps.length >= 2
      ? {
          title: data.itineraire.titre || "Parcours proposé",
          stopIds: steps.map((s) => String(s.id)),
          mode: ["walking", "driving"].includes(data.itineraire.mode) ? data.itineraire.mode : undefined,
        }
      : null;
  return { answer, route };
}
