import { useCallback, useEffect, useMemo, useState } from "react";
import { getPlaces } from "../lib/api.js";

export function usePlaces() {
  const [state, setState] = useState({ places: [], loading: true, error: "" });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    setState((s) => ({ ...s, loading: true, error: "" }));
    getPlaces(c.signal)
      .then((places) => !c.signal.aborted && setState({ places, loading: false, error: "" }))
      .catch((e) => {
        if (c.signal.aborted) return;
        setState((s) => ({
          ...s,
          loading: false,
          error: e?.status ? e.message : "Les lieux ne peuvent pas être chargés pour le moment. Vérifiez votre connexion.",
        }));
      });
    return () => c.abort();
  }, [revision]);
  const byId = useMemo(() => new Map(state.places.map((p) => [p.id, p])), [state.places]);
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  return { ...state, byId, reload };
}
