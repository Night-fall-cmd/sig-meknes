import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { AppContext } from "./context.js";
import Header from "./components/Header.jsx";
import SearchBar from "./components/SearchBar.jsx";
import MapView from "./components/MapView.jsx";
import Panel, { NavTabs } from "./components/Panel.jsx";
import CategoryChips from "./components/CategoryChips.jsx";
import { Button, Icon, Modal, Notice } from "./components/UI.jsx";
import Home from "./views/Home.jsx";
import Discover from "./views/Discover.jsx";
import PlaceDetail from "./views/PlaceDetail.jsx";
import Itinerary from "./views/Itinerary.jsx";
import Guide from "./views/Guide.jsx";
import Saved from "./views/Saved.jsx";
import Admin from "./views/Admin.jsx";
import { usePlaces } from "./hooks/usePlaces.js";
import { useStorage } from "./hooks/useStorage.js";
import { useChat } from "./hooks/useChat.js";
import { useRoutePlan } from "./hooks/useRoutePlan.js";
import { useHashRoute, useMediaQuery, useSheet, useTheme } from "./hooks/useBrowser.js";
import { ALL, categoryOf, distanceKm, filterPlaces, fitPoints, moveStop } from "./lib/places.js";
import "./App.css";

const MAX_STOPS = 25;
const TITLES = { admin: "Administration", home: "Accueil", discover: "Découvrir", route: "Itinéraire", guide: "Guide IA", saved: "Favoris" };
const validIds = (v) => Array.isArray(v) && v.length <= 300 && v.every((x) => typeof x === "string");
const validTrips = (v) =>
  Array.isArray(v) && v.every((t) => t && typeof t.id === "string" && typeof t.name === "string" && validIds(t.stopIds));
const short = (name) => name.replace(/\s*\(.*\)/, "");

export default function App() {
  const data = usePlaces();
  const { places, byId } = data;
  const [theme, toggleTheme] = useTheme();
  const isMobile = useMediaQuery("(max-width: 899px)");
  const { view, placeId, shared, navigate, back } = useHashRoute();
  const sheet = useSheet(isMobile);
  const { setSnap } = sheet;
  

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState(ALL);
  const [nearby, setNearby] = useState(null); // null | { radius: number | null }
  const [origin, setOrigin] = useState(null);
  const [locating, setLocating] = useState(false);
  const [useOrigin, setUseOriginFlag] = useState(false);
  const [hoverId, setHoverId] = useState(null);
  const [intent, setIntent] = useState(null);
  const [toast, setToast] = useState(null);
  const [modal, setModal] = useState(null);
  const [shareUrl, setShareUrl] = useState("");

  // Only ids are stored (keys are versioned): places are always read fresh from the API.
  const [favIds, setFavIds, favErr] = useStorage("meknes:favorites:v2", [], validIds);
  const [stopIds, setStopIds, stopErr] = useStorage("meknes:stops:v2", [], validIds);
  const [trips, setTrips, tripErr] = useStorage("meknes:trips:v2", [], validTrips);
  const chat = useChat(stopIds);
  /* ---------- toast + camera ---------- */
  const toastId = useRef(0);
  const notify = useCallback((text, action = null) => setToast({ id: ++toastId.current, text, action }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.action ? 7000 : 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const mapNonce = useRef(0);
  const focusMap = useCallback((points, opts) => points && setIntent({ points, ...opts, n: ++mapNonce.current }), []);

  /* ---------- derived data ---------- */
  const deferredSearch = useDeferredValue(search);
  const favSet = useMemo(() => new Set(favIds), [favIds]);
  const stopSet = useMemo(() => new Set(stopIds), [stopIds]);
  const favorites = useMemo(() => favIds.flatMap((id) => byId.get(id) ?? []), [favIds, byId]);
  const stops = useMemo(() => stopIds.flatMap((id) => byId.get(id) ?? []), [stopIds, byId]);
  const filtered = useMemo(() => {
    const list = filterPlaces(places, deferredSearch, category, nearby ? origin : null, nearby?.radius ?? null);
    return nearby && origin ? [...list].sort((x, y) => distanceKm(origin, x) - distanceKm(origin, y)) : list;
  }, [places, deferredSearch, category, nearby, origin]);
  const distances = useMemo(
    () => (nearby && origin ? new Map(places.map((p) => [p.id, distanceKm(origin, p)])) : null),
    [nearby, origin, places],
  );
  const counts = useMemo(() => {
    const c = { [ALL]: places.length };
    for (const p of places) c[categoryOf(p.category)] = (c[categoryOf(p.category)] ?? 0) + 1;
    return c;
  }, [places]);
  const filtersActive = Boolean(deferredSearch.trim() || category !== ALL || nearby);

  /* ---------- itinerary ---------- */
  const originStop = useMemo(() => (useOrigin && origin ? { id: "me", name: "Ma position", ...origin } : null), [useOrigin, origin]);
  const routePoints = useMemo(() => (originStop ? [originStop, ...stops] : stops), [originStop, stops]);
  const [travelMode, setTravelMode] = useState("walking");
  const plan = useRoutePlan(routePoints, travelMode);
  const straightKm = useMemo(() => {
    if (routePoints.length < 2) return null;
    let km = 0;
    for (let i = 1; i < routePoints.length; i++) km += distanceKm(routePoints[i - 1], routePoints[i]);
    return Number.isFinite(km) ? km : null;
  }, [routePoints]);

  const showStops = view === "route" && !placeId;
  const mapPlaces = useMemo(() => {
    if (showStops) return stops;
    if (view === "saved" && !placeId) return favorites;
    const open = placeId ? byId.get(placeId) : null;
    return open && !filtered.includes(open) ? [...filtered, open] : filtered;
  }, [showStops, stops, view, placeId, favorites, byId, filtered]);

  /* ---------- camera effects ---------- */
  const filteredRef = useRef(filtered);
  useEffect(() => {
    filteredRef.current = filtered;
  });

  const initialised = useRef(false);
  useEffect(() => {
    if (initialised.current || !places.length) return;
    initialised.current = true;
    const open = placeId ? byId.get(placeId) : null;
    focusMap(open ? fitPoints([open]) : fitPoints(places), { maxZoom: 15 });
  }, [places, byId, placeId, focusMap]);

  const firstFilter = useRef(true);
  const filterKey = `${category}|${nearby ? (nearby.radius ?? "all") : "off"}`;
  useEffect(() => {
    if (firstFilter.current) {
      firstFilter.current = false;
      return;
    }
    const t = setTimeout(() => focusMap(fitPoints(filteredRef.current)), 280);
    return () => clearTimeout(t);
  }, [filterKey, deferredSearch, focusMap]);

  const lastView = useRef(view);
  useEffect(() => {
    if (lastView.current === view) return;
    lastView.current = view;
    if (placeId) return;
    if (view === "route") focusMap(fitPoints(stops, { core: false }));
    else if (view === "saved") focusMap(fitPoints(favorites));
    else if (view === "discover") focusMap(fitPoints(filteredRef.current));
  }, [view, placeId, stops, favorites, focusMap]);

  useEffect(() => {
    const coords = plan.route?.geometry?.coordinates;
    if (!coords?.length || !showStops) return;
    let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
    for (const [lng, lat] of coords) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
    focusMap([[minLat, minLng], [maxLat, maxLng]]);
    // Re-fit only when a new route arrives, not when the user switches tabs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.route]);

  // A phone sheet parked at "peek" opens up when the user navigates somewhere new.
  useEffect(() => {
    setSnap((s) => (s === "peek" ? "half" : s));
  }, [view, placeId, setSnap]);

  useEffect(() => {
    const open = placeId ? byId.get(placeId) : null;
    document.title = `${open ? open.name : TITLES[view]} · Meknès Explorer`;
  }, [view, placeId, byId]);

  /* ---------- shared route links: #route?stops=1,2,3 ---------- */
  useEffect(() => {
    if (!shared || !places.length) return;
    const ids = [...new Set(shared.split(",").map((s) => s.trim()))].slice(0, MAX_STOPS).filter((id) => byId.has(id));
    if (ids.length) {
      setStopIds(ids);
      notify(`Itinéraire partagé chargé : ${ids.length} ${ids.length === 1 ? "étape" : "étapes"}.`);
    }
    navigate("route", { replace: true });
  }, [shared, places.length, byId, navigate, notify, setStopIds]);

  /* ---------- actions ---------- */
  const locate = useCallback(() => {
    if (!navigator.geolocation) {
      setModal("geo");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const here = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
        setOrigin(here);
        setLocating(false);
        focusMap([[here.latitude, here.longitude]], { zoom: 15 });
        notify("Votre position est affichée sur la carte.");
      },
      () => {
        setLocating(false);
        setNearby(null);
        setUseOriginFlag(false);
        setModal("geo");
      },
      { timeout: 10000, maximumAge: 60000 },
    );
  }, [focusMap, notify]);

  const openPlace = useCallback(
    (p) => {
      navigate(`detail/${encodeURIComponent(p.id)}`);
      focusMap(fitPoints([p]));
      setSnap((s) => (s === "peek" ? "half" : s));
    },
    [navigate, focusMap, setSnap],
  );
  const showOnMap = useCallback(
    (p) => {
      setSnap("peek");
      focusMap(fitPoints([p]));
    },
    [setSnap, focusMap],
  );

  const handleSearch = useCallback(
    (value) => {
      setSearch(value);
      if (value && (view !== "discover" || placeId)) navigate("explore");
    },
    [view, placeId, navigate],
  );
  const submitSearch = useCallback(() => {
    navigate("explore");
    setSnap((s) => (s === "peek" ? "half" : s));
    document.activeElement?.blur?.();
  }, [navigate, setSnap]);
  const pickSuggestion = useCallback(
    (p) => {
      setSearch("");
      openPlace(p);
      document.activeElement?.blur?.();
    },
    [openPlace],
  );
  const chooseCategory = useCallback(
    (c) => {
      setCategory(c);
      if (view !== "discover" || placeId) navigate("explore");
    },
    [view, placeId, navigate],
  );
  const resetFilters = useCallback(() => {
    setSearch("");
    setCategory(ALL);
    setNearby(null);
  }, []);
  const toggleNearby = useCallback(() => {
    if (nearby) {
      setNearby(null);
      return;
    }
    setNearby({ radius: 3 });
    if (!origin) locate();
  }, [nearby, origin, locate]);
  const setRadius = useCallback((radius) => setNearby({ radius }), []);
  const setUseOrigin = useCallback(
    (on) => {
      setUseOriginFlag(on);
      if (on && !origin) locate();
    },
    [origin, locate],
  );

  const toggleSave = useCallback(
    (p) => {
      const was = favSet.has(p.id);
      setFavIds((ids) => (was ? ids.filter((x) => x !== p.id) : [...ids, p.id]));
      notify(was ? "Retiré des favoris." : "Ajouté aux favoris.");
    },
    [favSet, setFavIds, notify],
  );

  const addStop = useCallback(
    (p) => {
      if (stopIds.includes(p.id)) return notify(`${short(p.name)} est déjà dans votre itinéraire.`);
      if (stopIds.length >= MAX_STOPS) return notify(`Un itinéraire contient ${MAX_STOPS} étapes au maximum.`);
      setStopIds([...stopIds, p.id]);
      notify(`${short(p.name)} ajouté à l’itinéraire.`, { label: "Voir", onClick: () => navigate("route") });
    },
    [stopIds, setStopIds, notify, navigate],
  );
  const removeStop = useCallback(
    (id) => {
      const before = stopIds;
      setStopIds(before.filter((x) => x !== id));
      notify("Étape retirée.", { label: "Annuler", onClick: () => setStopIds(before) });
    },
    [stopIds, setStopIds, notify],
  );
  const moveStopBy = useCallback((index, delta) => setStopIds((ids) => moveStop(ids, index, delta)), [setStopIds]);
  const clearStops = useCallback(() => {
    const before = stopIds;
    setStopIds([]);
    notify("Itinéraire vidé.", { label: "Annuler", onClick: () => setStopIds(before) });
  }, [stopIds, setStopIds, notify]);
  const loadPreset = useCallback(
    (list, label, mode) => {
      setStopIds(list.map((p) => p.id));
      if (mode === "walking" || mode === "driving") setTravelMode(mode);
      notify(`« ${label} » chargé.`);
    },
    [setStopIds, notify],
  );

  const saveTrip = useCallback(() => {
    if (!stops.length) return;
    const id = stopIds.join("-");
    const name = stops.length > 1 ? `De ${short(stops[0].name)} à ${short(stops[stops.length - 1].name)}` : `Balade à ${short(stops[0].name)}`;
    setTrips((t) => [...t.filter((x) => x.id !== id), { id, name, stopIds }]);
    notify("Parcours enregistré dans vos favoris.", { label: "Voir", onClick: () => navigate("saved") });
  }, [stops, stopIds, setTrips, notify, navigate]);
  const loadTrip = useCallback(
    (t) => {
      setStopIds(t.stopIds.filter((id) => byId.has(id)));
      navigate("route");
    },
    [byId, setStopIds, navigate],
  );
  const removeTrip = useCallback(
    (t) => {
      const before = trips;
      setTrips(before.filter((x) => x.id !== t.id));
      notify("Parcours supprimé.", { label: "Annuler", onClick: () => setTrips(before) });
    },
    [trips, setTrips, notify],
  );

  const share = useCallback(async ({ url, title }) => {
    if (navigator.share) {
      try {
        await navigator.share({ url, title });
        return;
      } catch (e) {
        if (e?.name === "AbortError") return;
      }
    }
    setShareUrl(url);
    setModal("share");
  }, []);
  const shareRoute = useCallback(
    () =>
      share({
        url: `${location.origin}${location.pathname}#route?${new URLSearchParams({ stops: stopIds.join(",") })}`,
        title: "Ma balade à Meknès",
      }),
    [share, stopIds],
  );

  const askGuide = useCallback(
    (text) => {
      chat.setDraft(text);
      navigate("ai");
    },
    [chat, navigate],
  );
  const expandSheet = useCallback(() => setSnap("full"), [setSnap]);

  const onNavigate = useCallback(
    (tab) => {
      if (tab.key === view && !placeId) {
        if (isMobile) setSnap((s) => (s === "peek" ? "half" : "peek"));
        return;
      }
      navigate(tab.hash);
    },
    [view, placeId, isMobile, navigate, setSnap],
  );

  const app = {
    places, byId, loading: data.loading, error: data.error, reload: data.reload,
    view, placeId, navigate, back,
    search, filtered, filtersActive, resetFilters, category, chooseCategory, counts, selectedId: placeId,
    nearby, toggleNearby, setRadius, origin, locate, locating, distances,
    favorites, favSet, toggleSave,
    stops, stopSet, originStop, plan, straightKm, useOrigin, setUseOrigin, travelMode, setTravelMode,
    addStop, removeStop, moveStop: moveStopBy, clearStops, loadPreset,
    trips, saveTrip, loadTrip, removeTrip,
    chat, askGuide, share, shareRoute, notify,
    openPlace, showOnMap, setHoverId, expandSheet,
  };

  // Administration is a separate URL space and never appears in public navigation.
  if (location.pathname === "/admin" || location.pathname.startsWith("/admin/")) {
    return <Admin />;
  }

  let content;
  if (placeId) content = <PlaceDetail />;
  else if (view === "home") content = <Home />;
  else if (view === "route") content = <Itinerary />;
  else if (view === "guide") content = <Guide />;
  else if (view === "saved") content = <Saved />;
  else content = <Discover />;

  return (
    <AppContext.Provider value={app}>
      <div className="app" data-view={view}>
        <a
          className="skip-link"
          href="#main-content"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById("main-content")?.focus();
          }}
        >
          Aller au contenu
        </a>
        <Header
          theme={theme}
          onToggleTheme={toggleTheme}
          onLanguage={() => setModal("language")}
          onHome={(e) => {
            e.preventDefault();
            navigate("home");
          }}
        >
          <SearchBar value={search} onChange={handleSearch} onSubmit={submitSearch} onPick={pickSuggestion} places={places} />
        </Header>

        {favErr || stopErr || tripErr ? (
          <Notice tone="warn" icon="alert">
            Le stockage local est indisponible : vos favoris et votre itinéraire seront perdus à la fermeture.
          </Notice>
        ) : null}

        <main className="workspace" ref={sheet.workspaceRef} style={{ "--sheet-visible": `${sheet.visible}px` }}>
          <Panel
            sheet={sheet}
            isMobile={isMobile}
            view={view}
            placeId={placeId}
            counts={{ route: stops.length, saved: favorites.length + trips.length }}
            onNavigate={onNavigate}
          >
            {content}
          </Panel>
          <div className="map-area">
            <MapView
              places={mapPlaces}
              numbered={showStops}
              route={showStops ? plan.route : null}
              line={showStops ? routePoints : null}
              origin={origin}
              selectedId={placeId}
              hoverId={hoverId}
              intent={intent}
              insetBottom={sheet.visible}
              theme={theme}
              onOpen={openPlace}
              onLocate={locate}
              locating={locating}
            />
            {view === "discover" && !placeId ? (
              <div className="map-filters">
                <CategoryChips />
              </div>
            ) : null}
          </div>
        </main>

        <NavTabs variant="bottom" view={view} counts={{ route: stops.length, saved: favorites.length + trips.length }} onNavigate={onNavigate} />

        {toast ? (
          <div className="toast" role="status" key={toast.id}>
            <span>{toast.text}</span>
            {toast.action ? (
              <button
                type="button"
                onClick={() => {
                  toast.action.onClick();
                  setToast(null);
                }}
              >
                {toast.action.label}
              </button>
            ) : null}
          </div>
        ) : null}

        {modal === "geo" ? (
          <Modal title="Position indisponible" onClose={() => setModal(null)}>
            <p>Autorisez la localisation dans votre navigateur, ou explorez Meknès sans partager votre position.</p>
            <Button onClick={() => setModal(null)}>Continuer sans localisation</Button>
          </Modal>
        ) : null}
        {modal === "share" ? (
          <Modal title="Partager" onClose={() => setModal(null)}>
            <p>Invitez vos proches à découvrir la même chose à Meknès.</p>
            <input aria-label="Lien à partager" name="share" readOnly value={shareUrl} onFocus={(e) => e.target.select()} />
            <Button
              icon="share"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shareUrl);
                  notify("Lien copié.");
                  setModal(null);
                } catch {
                  notify("Sélectionnez le lien pour le copier.");
                }
              }}
            >
              Copier le lien
            </Button>
          </Modal>
        ) : null}
        {modal === "language" ? (
          <Modal title="Langue" onClose={() => setModal(null)}>
            <Button onClick={() => setModal(null)}>
              <Icon name="check" size={18} />
              Français
            </Button>
            <Button variant="secondary" disabled>
              English, bientôt
            </Button>
            <Button variant="secondary" disabled dir="rtl">
              العربية، قريبًا
            </Button>
          </Modal>
        ) : null}
      </div>
    </AppContext.Provider>
  );
}
