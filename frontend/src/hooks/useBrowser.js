import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

/* ---------------- media query ---------------- */
export function useMediaQuery(query) {
  const subscribe = useCallback(
    (notify) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", notify);
      return () => m.removeEventListener("change", notify);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

/* ---------------- theme ---------------- */
const THEME_KEY = "meknes:theme:v1";
const THEME_COLOR = { dark: "#0d2a20", light: "#f2ecdf" };

export function useTheme() {
  // index.html sets data-theme before first paint (no flash); React only reads and updates it.
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || "dark");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[theme]);
  }, [theme]);
  const toggle = useCallback(() => {
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        /* private mode */
      }
      return next;
    });
  }, []);
  return [theme, toggle];
}

/* ---------------- hash routing ----------------
   One screen, a few addressable states. Hashes (old names kept so shared links still work):
   #home  #explore  #route  #route?stops=1,2,3  #ai  #saved  #detail/<id>  #admin
   An empty hash (first visit) lands on #home; "#explore" and anything unrecognised fall back
   to the places list, so old shared links keep working.                                     */
function parse(hash) {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const [head, ...rest] = path.split("/");
  const base = { raw: hash, placeId: null, shared: null };
  switch (head) {
    case "":
    case "home":
      return { ...base, view: "home" };
    case "route":
      return { ...base, view: "route", shared: new URLSearchParams(query).get("stops") };
    case "ai":
    case "guide":
      return { ...base, view: "guide" };
    case "saved":
      return { ...base, view: "saved" };
    case "admin":
      return { ...base, view: "admin" };
    case "detail":
    case "place": {
      let id = "";
      try {
        id = decodeURIComponent(rest.join("/"));
      } catch {
        /* malformed link: fall back to the list */
      }
      return { ...base, view: "discover", placeId: id || null };
    }
    default:
      return { ...base, view: "discover" };
  }
}

export function useHashRoute() {
  const [route, setRoute] = useState(() => parse(location.hash));
  useEffect(() => {
    const sync = () => setRoute((prev) => (prev.raw === location.hash ? prev : parse(location.hash)));
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);
  const navigate = useCallback((hash, { replace = false } = {}) => {
    const url = `#${hash.replace(/^#/, "")}`;
    if (url === location.hash) return;
    // history.state.idx counts in-app entries so "back" never leaves the app.
    const idx = (history.state?.idx ?? 0) + (replace ? 0 : 1);
    history[replace ? "replaceState" : "pushState"]({ idx }, "", url);
    setRoute(parse(url));
  }, []);
  const back = useCallback(
    (fallback = "explore") => {
      if ((history.state?.idx ?? 0) > 0) history.back();
      else navigate(fallback, { replace: true });
    },
    [navigate],
  );
  return { ...route, navigate, back };
}

/* ---------------- mobile bottom sheet ----------------
   Three snap points (peek / half / full). While dragging, the DOM is updated directly
   (no React re-render per pointer move); on release React state takes over.            */
export const SHEET_PEEK = 100;
const SNAPS = ["peek", "half", "full"];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function useSheet(enabled) {
  const workspaceRef = useRef(null);
  const panelRef = useRef(null);
  const [height, setHeight] = useState(0);
  const [snap, setSnap] = useState("half");
  const drag = useRef(null);
  const suppressClick = useRef(false);

  useLayoutEffect(() => {
    const el = workspaceRef.current;
    if (!el) return;
    const measure = () => setHeight(el.clientHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const visibleFor = useCallback(
    (s) => (s === "peek" ? SHEET_PEEK : s === "full" ? height : Math.round(height * 0.5)),
    [height],
  );
  const visible = enabled ? visibleFor(snap) : 0;

  const apply = (v) => {
    if (panelRef.current) panelRef.current.style.transform = `translateY(${height - v}px)`;
    workspaceRef.current?.style.setProperty("--sheet-visible", `${v}px`);
  };

  const handle = {
    onPointerDown(e) {
      if (!enabled) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { startY: e.clientY, startVisible: visible, visible, lastY: e.clientY, lastT: e.timeStamp, v: 0, moved: false };
      panelRef.current?.classList.add("is-dragging");
    },
    onPointerMove(e) {
      const d = drag.current;
      if (!d) return;
      const dy = e.clientY - d.startY;
      if (Math.abs(dy) > 4) d.moved = true;
      d.v = (e.clientY - d.lastY) / Math.max(1, e.timeStamp - d.lastT);
      d.lastY = e.clientY;
      d.lastT = e.timeStamp;
      d.visible = clamp(d.startVisible - dy, SHEET_PEEK, height);
      apply(d.visible);
    },
    onPointerUp() {
      const d = drag.current;
      drag.current = null;
      panelRef.current?.classList.remove("is-dragging");
      if (!d?.moved) return;
      suppressClick.current = true;
      const projected = d.visible - d.v * 160;
      const best = SNAPS.reduce((a, b) => (Math.abs(visibleFor(b) - projected) < Math.abs(visibleFor(a) - projected) ? b : a));
      apply(visibleFor(best));
      setSnap(best);
    },
    onClick() {
      if (suppressClick.current) {
        suppressClick.current = false;
        return;
      }
      setSnap((s) => (s === "half" ? "full" : "half"));
    },
  };
  handle.onPointerCancel = handle.onPointerUp;

  return { workspaceRef, panelRef, height, snap, setSnap, visible, handle };
}
