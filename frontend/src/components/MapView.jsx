
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  Tooltip,
  ZoomControl,
  useMap,
  useMapEvents,
} from "react-leaflet";

import L from "leaflet";
import "leaflet/dist/leaflet.css";

import { hasCoordinates, metaOf } from "../lib/places.js";
import { iconSvg } from "../lib/icons.js";
import { clusterPoints } from "../lib/cluster.js";
import { IconButton } from "./UI.jsx";

import "./MapView.css";

// Default map center: Meknes, Morocco
const MEKNES = [33.8935, -5.5565];

const TOP_PAD = 64;

// CARTO API KEY
const CARTO_KEY = "cb1_5m4i_1_d202a0f254e6f861a3966653";
const HOST = ["basemaps", "cartocdn", "com"].join(".");

const TILES = {
  light: `https://{s}.${HOST}/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`,
  dark: `https://{s}.${HOST}/dark_all/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`,
};


const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';


/* ---------------------------------------
   CUSTOM MARKER ICONS
--------------------------------------- */

const PIN_SHAPE =
  '<svg class="pin__shape" viewBox="0 0 36 46" width="36" height="46" aria-hidden="true"><path d="M18 1.5C9 1.5 1.5 8.6 1.5 17.6c0 12 13.2 22.6 15.7 24.6.5.4 1.2.4 1.6 0 2.5-2 15.7-12.6 15.7-24.6C34.5 8.6 27 1.5 18 1.5Z"/></svg>';

const iconCache = new Map();

const cached = (key, make) => {
  let icon = iconCache.get(key);

  if (!icon) {
    iconCache.set(key, (icon = make()));
  }

  return icon;
};

const pinIcon = (category, state) => {
  const meta = metaOf(category);

  return cached(`pin|${meta.icon}|${state}`, () =>
    L.divIcon({
      className: `pin pin--${state}`,

      html: `
        <span class="pin__body" style="--pin:${meta.color}">
          ${PIN_SHAPE}
          <span class="pin__glyph">
            ${iconSvg(meta.icon, 16, 2.2)}
          </span>
        </span>
      `,

      iconSize: [36, 46],
      iconAnchor: [18, 44],
      tooltipAnchor: [0, -38],
    })
  );
};

const stopIcon = (n) =>
  cached(`stop|${n}`, () =>
    L.divIcon({
      className: "stop-pin",
      html: `<span>${n}</span>`,
      iconSize: [34, 34],
      iconAnchor: [17, 17],
      tooltipAnchor: [0, -18],
    })
  );

const clusterIcon = (n) =>
  cached(`cluster|${n}`, () => {
    const s = n < 5 ? 42 : n < 15 ? 50 : 58;

    return L.divIcon({
      className: "cluster",
      html: `<span style="--s:${s}px">${n}</span>`,
      iconSize: [s, s],
      iconAnchor: [s / 2, s / 2],
    });
  });

const ME_ICON = L.divIcon({
  className: "me",
  html: "<span></span>",
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const labelOnAdd = (name) => (e) =>
  e.target.getElement()?.setAttribute("aria-label", name);


/* ---------------------------------------
   CAMERA / MAP POSITION
--------------------------------------- */

function Camera({ intent, insetBottom }) {
  const map = useMap();

  const inset = useRef(insetBottom);

  useEffect(() => {
    inset.current = insetBottom;
  });

  // Resize observer
  useEffect(() => {
    const ro = new ResizeObserver(() =>
      map.invalidateSize()
    );

    ro.observe(map.getContainer());

    return () => ro.disconnect();
  }, [map]);

  // Move camera when a new intent is received
  useEffect(() => {
    if (!intent?.points?.length) return;

    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    const bottom = inset.current;

    if (intent.points.length === 1) {
      const z = intent.zoom ?? Math.max(map.getZoom(), 16);

      const centre = map.unproject(
        map.project(intent.points[0], z).add([
          0,
          (bottom - TOP_PAD) / 2,
        ]),
        z
      );

      if (reduce) {
        map.setView(centre, z, { animate: false });
      } else {
        map.flyTo(centre, z, { duration: 0.7 });
      }
    } else {
      map.fitBounds(
        L.latLngBounds(intent.points),
        {
          paddingTopLeft: [40, TOP_PAD + 12],
          paddingBottomRight: [40, 40 + bottom],
          maxZoom: intent.maxZoom ?? 16,
          animate: !reduce,
        }
      );
    }
  }, [intent, map]);

  return null;
}


/* ---------------------------------------
   PLACE MARKERS
--------------------------------------- */

const PlacePin = memo(function PlacePin({
  place,
  state,
  onOpen,
}) {
  return (
    <Marker
      position={[
        place.latitude,
        place.longitude,
      ]}
      icon={pinIcon(place.category, state)}
      zIndexOffset={
        state === "selected"
          ? 1000
          : state === "hover"
            ? 500
            : 0
      }
      eventHandlers={{
        click: () => onOpen(place),
        add: labelOnAdd(place.name),
      }}
    >
      <Tooltip
        direction="top"
        opacity={1}
        className="map-tip"
      >
        {place.name}
      </Tooltip>
    </Marker>
  );
});


/* ---------------------------------------
   MARKER CLUSTERING
--------------------------------------- */

function Pins({
  places,
  selectedId,
  hoverId,
  onOpen,
}) {
  const map = useMap();

  const [zoom, setZoom] = useState(
    () => map.getZoom()
  );

  useMapEvents({
    zoomend: () => setZoom(map.getZoom()),
  });

  const { selected, groups } = useMemo(() => {
    const pool = [];

    let selected = null;

    for (const p of places) {
      if (!hasCoordinates(p)) continue;

      if (p.id === selectedId) {
        selected = p;
      } else {
        pool.push(p);
      }
    }

    const project = (p) =>
      map.project(
        [p.latitude, p.longitude],
        zoom
      );

    return {
      selected,

      groups:
        zoom >= 17
          ? pool.map((p) => [p])
          : clusterPoints(pool, project, 72),
    };
  }, [places, selectedId, zoom, map]);

  return (
    <>
      {groups.map((g) =>
        g.length === 1 ? (
          <PlacePin
            key={g[0].id}
            place={g[0]}
            state={
              g[0].id === hoverId
                ? "hover"
                : "idle"
            }
            onOpen={onOpen}
          />
        ) : (
          <Marker
            key={`c-${g.map((p) => p.id).join("-")}`}
            position={[
              g.reduce(
                (s, p) => s + p.latitude,
                0
              ) / g.length,

              g.reduce(
                (s, p) => s + p.longitude,
                0
              ) / g.length,
            ]}
            icon={clusterIcon(g.length)}
            eventHandlers={{
              click: () =>
                map.fitBounds(
                  L.latLngBounds(
                    g.map((p) => [
                      p.latitude,
                      p.longitude,
                    ])
                  ),
                  {
                    padding: [70, 70],
                    maxZoom: 17,
                  }
                ),

              add: labelOnAdd(
                `${g.length} lieux regroupés, appuyer pour zoomer`
              ),
            }}
          />
        )
      )}

      {selected ? (
        <PlacePin
          key={selected.id}
          place={selected}
          state="selected"
          onOpen={onOpen}
        />
      ) : null}
    </>
  );
}


/* ---------------------------------------
   NUMBERED ROUTE STOPS
--------------------------------------- */

function Stops({ stops, onOpen }) {
  return stops
    .filter(hasCoordinates)
    .map((p, i) => (
      <Marker
        key={p.id}
        position={[
          p.latitude,
          p.longitude,
        ]}
        icon={stopIcon(i + 1)}
        zIndexOffset={500}
        eventHandlers={{
          click: () => onOpen(p),

          add: labelOnAdd(
            `Étape ${i + 1} : ${p.name}`
          ),
        }}
      >
        <Tooltip
          direction="top"
          opacity={1}
          className="map-tip"
        >
          {`${i + 1}. ${p.name}`}
        </Tooltip>
      </Marker>
    ));
}


/* ---------------------------------------
   MAIN MAP COMPONENT
--------------------------------------- */

export default function MapView({
  places,
  numbered,
  route,
  line,
  origin,
  selectedId,
  hoverId,
  intent,
  insetBottom,
  theme,
  onOpen,
  onLocate,
  locating,
}) {
  const [tileError, setTileError] = useState(false);

  const [tileVersion, setTileVersion] = useState(0);

  // Route coordinates
  const routeLatLngs = useMemo(
    () =>
      route?.geometry?.coordinates?.map(
        ([lng, lat]) => [lat, lng]
      ) ?? null,
    [route]
  );

  // Straight line fallback
  const straight = useMemo(
    () =>
      (line ?? [])
        .filter(hasCoordinates)
        .map((p) => [
          p.latitude,
          p.longitude,
        ]),
    [line]
  );

  return (
    <div
      className="map"
      role="region"
      aria-label="Carte des lieux"
    >
      <MapContainer
        center={MEKNES}
        zoom={14}
        zoomControl={false}
        minZoom={7}
        maxZoom={21}
        className="map__canvas"
      >

        {/* CARTO MAP TILES */}
        <TileLayer
          key={`${theme}-${tileVersion}`}
          url={TILES[theme] ?? TILES.light}
          attribution={ATTRIBUTION}
          subdomains="abcd"
          maxNativeZoom={18}
          maxZoom={21}
          eventHandlers={{
            tileerror: () => setTileError(true),
            tileload: () => setTileError(false),
          }}
        />

        {/* ZOOM CONTROLS */}
        <ZoomControl position="bottomright"
          zoomInTitle="Zoomer"
          zoomOutTitle="Dézoomer"
        />

        {/* CAMERA */}
        <Camera
          intent={intent}
          insetBottom={insetBottom}
        />

        {/* ROUTE */}
        {routeLatLngs ? (
          <>
            <Polyline
              positions={routeLatLngs}
              className="route-casing"
              interactive={false}
            />

            <Polyline
              positions={routeLatLngs}
              className="route-line"
              interactive={false}
            />
          </>
        ) : straight.length > 1 ? (
          <Polyline
            positions={straight}
            className="route-dash"
            interactive={false}
          />
        ) : null}

        {/* MARKERS */}
        {numbered ? (
          <Stops
            stops={places}
            onOpen={onOpen}
          />
        ) : (
          <Pins
            places={places}
            selectedId={selectedId}
            hoverId={hoverId}
            onOpen={onOpen}
          />
        )}

        {/* USER LOCATION */}
        {origin ? (
          <Marker
            position={[
              origin.latitude,
              origin.longitude,
            ]}
            icon={ME_ICON}
            interactive={false}
            keyboard={false}
            zIndexOffset={-100}
          />
        ) : null}

      </MapContainer>

      {/* LOCATE BUTTON */}
      <div className="map__locate">
        <IconButton
          name="locate"
          label="Me localiser"
          onClick={onLocate}
          aria-busy={locating}
          className="map-btn"
        />
      </div>

      {/* TILE ERROR */}
      {tileError ? (
        <div
          className="map__error"
          role="status"
        >
          Fond de carte indisponible.

          <button
            type="button"
            onClick={() => {
              setTileError(false);

              setTileVersion((v) => v + 1);
            }}
          >
            Réessayer
          </button>
        </div>
      ) : null}

    </div>
  );
}
