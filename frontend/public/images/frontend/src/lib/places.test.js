import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normalizePlace,
  normalizePayload,
  hasCoordinates,
  filterPlaces,
  categoryOf,
  moveStop,
  safeUrl,
  distanceKm,
  suggest,
  highlightRanges,
  formatDistance,
  formatDuration,
  hoursInfo,
  publicDescription,
  parseSources,
  googleMapsUrl,
  nearestPlaces,
  coreBounds,
  fitPoints,
  mentionedPlaces,
  pickFeatured,
  resolvePreset,
  ROUTE_PRESETS,
  metaOf,
  categories,
} from "./places.js";
const data = normalizePayload(
  JSON.parse(
    readFileSync(new URL("../../../data/poi.geojson", import.meta.url)),
  ),
);
test("PostGIS GeoJSON and the checked-in 50-place inventory keep IDs and coordinate order", () => {
  assert.equal(data.length, 50);
  assert.equal(data[0].id, "1");
  assert.equal(data[0].name, "Bab Mansour");
  assert.ok(data.every(hasCoordinates));
  assert.ok(data[0].latitude > 33 && data[0].latitude < 34);
  assert.ok(data[0].longitude < 0);
  assert.equal(
    normalizePlace({
      id: 7,
      properties: { nom: "Lieu" },
      geometry: { coordinates: [-5, 33] },
    }).id,
    "7",
  );
});
test("absent and invalid coordinates never become zero or enter the map", () => {
  for (const p of [
    {},
    { latitude: null, longitude: null },
    { latitude: "", longitude: "" },
    { latitude: 95, longitude: 0 },
    { latitude: "bad", longitude: 3 },
  ])
    assert.equal(hasCoordinates(normalizePlace(p)), false);
  assert.equal(
    hasCoordinates(normalizePlace({ latitude: 0, longitude: 0 })),
    true,
  );
  assert.throws(() => normalizePayload({ message: "Unavailable" }));
});
test("search ignores French accents and categories group the original data", () => {
  assert.equal(
    filterPlaces(data, "medersa bou", "Tous les lieux")[0].name,
    "Médersa Bou Inania",
  );
  assert.equal(categoryOf("Site historique"), "Monuments");
  assert.equal(categoryOf("Hôtel"), "Hébergement");
  assert.equal(categoryOf("Restaurant"), "Gastronomie");
  assert.ok(filterPlaces(data, "", "Hébergement").length > 0);
  assert.equal(filterPlaces(data, "zzzz", "Tous les lieux").length, 0);
});
test("proximity excludes missing and distant coordinates", () => {
  const origin = { latitude: 33.89, longitude: -5.55 };
  const nearby = { ...origin, id: "a" },
    far = { latitude: 34.1, longitude: -5.55, id: "b" },
    missing = { id: "c" };
  assert.deepEqual(
    filterPlaces([nearby, far, missing], "", "Tous les lieux", origin, 1),
    [nearby],
  );
  assert.equal(distanceKm(origin, origin), 0);
  assert.equal(distanceKm(origin, missing), Infinity);
});
test("reordering preserves saved input and cannot move beyond endpoints", () => {
  const input = ["a", "b", "c"];
  assert.deepEqual(moveStop(input, 1, -1), ["b", "a", "c"]);
  assert.deepEqual(input, ["a", "b", "c"]);
  assert.deepEqual(moveStop(input, 0, -1), input);
  assert.deepEqual(moveStop(input, 2, 1), input);
});
test("unsafe photos are rejected, and landmark photos match the named place", () => {
  assert.equal(safeUrl("javascript:alert(1)"), "");
  assert.equal(safeUrl("//example.com/a"), "");
  assert.equal(
    normalizePlace({ nom: "Souks de la médina", photos: [] }).image,
    "/images/medina.jpg",
  );
  assert.equal(normalizePlace({ nom: "Place El Hedim", photos: [] }).image, "");
});

/* ---- new behaviour ---- */
test("every raw category of the inventory maps to a filter group", () => {
  const raw = new Set(data.map((p) => p.category));
  for (const c of raw) assert.ok(categories.includes(categoryOf(c)), `${c} has no filter chip`);
  assert.equal(categoryOf("Artisanat"), "Culture");
  assert.equal(categoryOf("Transport"), "Transport");
  assert.equal(categoryOf("Loisirs"), "Loisirs");
  assert.equal(metaOf("Hôtel").icon, "bed");
  assert.equal(metaOf("???").icon, "pin");
});
test("search tolerates typos and ranks name matches first", () => {
  assert.equal(filterPlaces(data, "mausoleu moulay", "Tous les lieux")[0].name, "Mausolée Moulay Ismaïl");
  assert.equal(filterPlaces(data, "bab mansur", "Tous les lieux")[0].name, "Bab Mansour");
  assert.equal(filterPlaces(data, "volubilis", "Tous les lieux")[0].name, "Volubilis");
  const hotels = filterPlaces(data, "hotel", "Tous les lieux");
  assert.ok(hotels.length >= 5);
  assert.match(hotels[0].name, /Hôtel/);
  assert.equal(filterPlaces(data, "mosque", "Monuments").every((p) => /mosqu/i.test(p.name + p.description)), true);
});
test("search respects the category filter and short queries", () => {
  assert.ok(filterPlaces(data, "riad", "Gastronomie").every((p) => categoryOf(p.category) === "Gastronomie"));
  assert.ok(suggest(data, "b").length > 0);
  assert.equal(suggest(data, "bab", 2).length, 2);
});
test("highlight ranges ignore accents and merge overlaps", () => {
  assert.deepEqual(highlightRanges("Médersa Bou Inania", "medersa"), [[0, 7]]);
  assert.deepEqual(highlightRanges("Médersa Bou Inania", "bou ina"), [[8, 11], [12, 15]]);
  assert.deepEqual(highlightRanges("Place El Hedim", "hed"), [[9, 12]]);
  assert.deepEqual(highlightRanges("abc", ""), []);
});
test("distances and durations use non-breaking units", () => {
  assert.equal(formatDistance(0.234), "230\u00a0m");
  assert.equal(formatDistance(1.26), "1,3\u00a0km");
  assert.equal(formatDistance(Infinity), "");
  assert.equal(formatDuration(20), "1\u00a0min");
  assert.equal(formatDuration(600), "10\u00a0min");
  assert.equal(formatDuration(3900), "1\u00a0h\u00a005");
  assert.equal(formatDuration(7200), "2\u00a0h");
});
test("closed-site warnings and editor notes are handled", () => {
  assert.equal(hoursInfo(data[1]).warn, true);
  assert.equal(hoursInfo(data[0]).warn, false);
  assert.equal(hoursInfo({}).text, "Non communiqués");
  assert.equal(hoursInfo({ horaires: "heure de fermeture à confirmer" }).warn, false);
  const zaytouna = data.find((p) => p.name === "Mosquée Zaytouna");
  assert.equal(publicDescription(zaytouna), "");
  const remparts = data.find((p) => p.name.startsWith("Remparts"));
  assert.equal(publicDescription(remparts), "Plus de 40 km de remparts entourent la médina.");
  assert.ok(publicDescription(data[0]).startsWith("Porte monumentale"));
});
test("source strings become labelled links, unsafe urls stay plain text", () => {
  assert.deepEqual(parseSources("Wikipedia - x; https://www.openstreetmap.org/; https://www.openstreetmap.org/a"), [
    { label: "Wikipedia - x" },
    { label: "openstreetmap.org", url: "https://www.openstreetmap.org/" },
  ]);
  assert.deepEqual(parseSources("javascript:alert(1)"), [{ label: "javascript:alert(1)" }]);
  assert.deepEqual(parseSources(""), []);
});
test("google maps link keeps order, waypoints and caps them at nine", () => {
  const pts = data.slice(0, 4);
  const url = new URL(googleMapsUrl(pts));
  assert.equal(url.searchParams.get("api"), "1");
  assert.equal(url.searchParams.get("travelmode"), "walking");
  assert.equal(url.searchParams.get("origin"), `${pts[0].latitude},${pts[0].longitude}`);
  assert.equal(url.searchParams.get("destination"), `${pts[3].latitude},${pts[3].longitude}`);
  assert.equal(url.searchParams.get("waypoints").split("|").length, 2);
  assert.equal(new URL(googleMapsUrl(data.slice(0, 20))).searchParams.get("waypoints").split("|").length, 9);
  assert.equal(googleMapsUrl([pts[0]]), "");
});
test("nearest places exclude the origin and are sorted by distance", () => {
  const near = nearestPlaces(data, data[0], { limit: 3, exclude: data[0].id });
  assert.equal(near.length, 3);
  assert.ok(near.every((n) => n.place.id !== data[0].id));
  assert.ok(near[0].km <= near[1].km && near[1].km <= near[2].km);
  assert.ok(near[0].km < 0.5);
});
test("core bounds ignore far outliers but fitPoints keeps every place on request", () => {
  const [[minLat], [maxLat]] = coreBounds(data);
  assert.ok(maxLat < 33.95, "Volubilis (34.07) must not stretch the fit");
  const [[, ], [allMaxLat]] = fitPoints(data, { core: false });
  assert.ok(allMaxLat > 34);
  assert.ok(minLat > 33.87);
  assert.equal(fitPoints([]), null);
  assert.deepEqual(fitPoints([data[0]]), [[data[0].latitude, data[0].longitude]]);
});
test("chat answers link back to the places they mention", () => {
  const text = "Commencez par Bab Mansour puis traversez la place El Hedim, avant le musée Dar Jamaï.";
  const names = mentionedPlaces(text, data).map((p) => p.name);
  assert.deepEqual(names.slice(0, 2), ["Bab Mansour", "Place El Hedim"]);
  assert.deepEqual(mentionedPlaces("Bonjour !", data), []);
  assert.ok(mentionedPlaces("Visitez Heri es-Souani demain", data).some((p) => p.name.startsWith("Heri")));
});
test("featured picks and route presets resolve against the real inventory", () => {
  assert.deepEqual(pickFeatured(data).map((p) => p.name), ["Bab Mansour", "Mausolée Moulay Ismaïl", "Souks de la médina"]);
  for (const preset of ROUTE_PRESETS) {
    const stops = resolvePreset(preset, data);
    assert.equal(stops.length, preset.keys.length, `${preset.id} lost a stop`);
  }
  assert.equal(pickFeatured(data.slice(10, 14)).length, 3);
});
