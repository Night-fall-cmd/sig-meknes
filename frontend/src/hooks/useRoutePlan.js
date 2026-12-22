import { useEffect, useState } from "react";
import { getRoute } from "../lib/api.js";

const IDLE = { status: "idle", route: null, error: "" };

// Computes the route (driving or walking) whenever the points or the mode change (debounced, previous request aborted).
export function useRoutePlan(points, mode = "driving") {
  const [state, setState] = useState(IDLE);
  const [attempt, setAttempt] = useState(0);
  const key = points.map((p) => `${p.latitude},${p.longitude}`).join("|");
  useEffect(() => {
    if (points.length < 2) {
      setState(IDLE);
      return;
    }
    const c = new AbortController();
    setState({ status: "loading", route: null, error: "" });
    const timer = setTimeout(async () => {
      try {
        const route = await getRoute(points, c.signal, mode);
        if (!c.signal.aborted) setState({ status: "ready", route, error: "" });
      } catch (e) {
        if (c.signal.aborted) return;
        setState({ status: "error", route: null, error: e?.message || "Le calcul de l’itinéraire est indisponible." });
      }
    }, 450);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
    // `key` captures every coordinate; `points` itself changes identity on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, mode, attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}
