// The MapLibre map: basemap, county layers, zoom/pan.
// It knows nothing about CSV files; it receives a GeoJSON whose features
// already carry every metric in `properties` (main.js does that join).
import * as maplibregl from "https://cdn.jsdelivr.net/npm/maplibre-gl@6.22.0/dist/maplibre-gl.mjs";
import { MISSING_FILL, HATCH_STROKE, HIGHLIGHT } from "./scale.js";
import { getMetric, formatValue, isUnreliable, MIN_RELIABLE_COUNT } from "./metrics.js";

// Free vector basemap, no API key needed. "Positron" is light and quiet,
// so the choropleth stays the focus.
const BASEMAP_STYLE = "https://tiles.openfreemap.org/styles/positron";

let map; // the single maplibregl.Map instance
let metricKey; // metric currently shown (for the tooltip)
let hoveredId = null; // FIPS of the county under the pointer (map or bar chart)
let selectedId = null; // FIPS of the clicked county, or null

// Callbacks registered by main.js. The map reports what the user did;
// main.js decides what changes and calls back into setHover() etc.
const handlers = { hover: () => {}, click: () => {} };
export function onHover(fn) { handlers.hover = fn; }
export function onClick(fn) { handlers.click = fn; }

// Create the map and add the county layers. Resolves once the map is ready.
export function createMap(containerId, geojson) {
  map = new maplibregl.Map({
    container: containerId,
    style: BASEMAP_STYLE,
    attributionControl: { compact: true },
    // On touch screens, require two fingers to pan so the page can still scroll.
    cooperativeGestures: window.matchMedia("(pointer: coarse)").matches,
    dragRotate: false,
    pitchWithRotate: false,
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
  map.touchZoomRotate.disableRotation();
  window.map = map; // handy for poking at the map from the browser console

  return new Promise((resolve) => {
    map.on("load", () => {
      addCountyLayers(geojson);
      addMouseEvents();
      fitFlorida(geojson);
      resolve(map);
    });
  });
}

// Zoom to Florida. On wide screens the controls card floats over the map's
// left edge, so leave extra room there (the panhandle would hide under it).
function fitFlorida(geojson) {
  const wide = window.matchMedia("(min-width: 901px)").matches;
  map.fitBounds(boundingBox(geojson), {
    padding: wide ? { top: 24, bottom: 24, left: 280, right: 24 } : 16,
    animate: false,
  });
}

// Plain min/max over every vertex. We avoid d3.geoBounds here on purpose: D3
// uses spherical winding order, and RFC 7946 GeoJSON rings are counter-clockwise,
// which D3 reads as "the whole globe except Florida" (world-sized bounds).
function boundingBox(geojson) {
  const bounds = new maplibregl.LngLatBounds();
  for (const feature of geojson.features) {
    const polygons = feature.geometry.type === "Polygon"
      ? [feature.geometry.coordinates]
      : feature.geometry.coordinates; // MultiPolygon
    for (const polygon of polygons) {
      for (const ring of polygon) {
        for (const point of ring) bounds.extend(point);
      }
    }
  }
  return bounds;
}

function addCountyLayers(geojson) {
  // promoteId: use the "fips" property as each feature's id, so we can
  // address a county by FIPS later (hover / selected state).
  map.addSource("counties", { type: "geojson", data: geojson, promoteId: "fips" });

  // Diagonal hatch image for counties with no data (drawn on a small canvas).
  map.addImage("hatch", makeHatchImage(), { pixelRatio: 2 });

  // Put our layers under the basemap's first label layer, so place names stay on top.
  const firstLabel = map.getStyle().layers.find((l) => l.type === "symbol")?.id;

  // 1) Fill: the choropleth. Its color expression is set by setMetric().
  map.addLayer({
    id: "counties-fill",
    type: "fill",
    source: "counties",
    paint: { "fill-color": MISSING_FILL, "fill-opacity": 0.9 },
  }, firstLabel);

  // 2) Hatch on top of the fill, only for counties missing the current metric.
  map.addLayer({
    id: "counties-missing",
    type: "fill",
    source: "counties",
    paint: { "fill-pattern": "hatch" },
    filter: ["literal", false],
  }, firstLabel);

  // 3) Thin white county borders.
  map.addLayer({
    id: "counties-outline",
    type: "line",
    source: "counties",
    paint: { "line-color": "#ffffff", "line-width": 0.6 },
  }, firstLabel);

  // 4) Highlight outline. Every county is in this layer, but its width is 0
  // unless its feature-state says it is hovered (orange) or selected (black).
  // Feature-state is per-feature data we can change without re-uploading
  // the GeoJSON.
  const isHover = ["boolean", ["feature-state", "hover"], false];
  const isSelected = ["boolean", ["feature-state", "selected"], false];
  map.addLayer({
    id: "counties-highlight",
    type: "line",
    source: "counties",
    paint: {
      "line-color": ["case", isHover, HIGHLIGHT, "#111111"],
      "line-width": ["case", isHover, 3, isSelected, 3, 0],
    },
  }, firstLabel);
}

// Mouse events on the fill layer (it covers all 67 counties, including "No data").
function addMouseEvents() {
  const tooltip = document.getElementById("tooltip");

  map.on("mousemove", "counties-fill", (e) => {
    const feature = e.features[0];
    map.getCanvas().style.cursor = "pointer";
    handlers.hover(feature.id); // feature.id is the FIPS code, thanks to promoteId
    showTooltip(tooltip, feature.properties, e.point);
  });

  map.on("mouseleave", "counties-fill", () => {
    map.getCanvas().style.cursor = "";
    handlers.hover(null);
    tooltip.hidden = true;
  });

  // Click anywhere: report the county under the pointer, or null for
  // empty space (water, neighbouring states). main.js decides what it means.
  map.on("click", (e) => {
    const [feature] = map.queryRenderedFeatures(e.point, { layers: ["counties-fill"] });
    handlers.click(feature ? feature.id : null);
  });
}

// Black outline on the selected county (null clears it).
export function setSelected(fips) {
  if (selectedId != null) map.setFeatureState({ source: "counties", id: selectedId }, { selected: false });
  selectedId = fips;
  if (fips != null) map.setFeatureState({ source: "counties", id: fips }, { selected: true });
}

// Tooltip: county name, value of the current metric (with unit) and population.
function showTooltip(tooltip, props, point) {
  const metric = getMetric(metricKey);
  const population = getMetric("population");
  tooltip.innerHTML = "";
  const add = (cls, text) => {
    const div = document.createElement("div");
    div.className = cls;
    div.textContent = text;
    tooltip.appendChild(div);
  };
  add("tt-name", `${props.county} County`);
  add("tt-metric", metric.label);
  add("tt-value", formatValue(metric, props[metricKey]));
  if (props[metricKey] != null) add("tt-unit", metric.unit);
  if (isUnreliable(metric, props)) {
    add("tt-warn", `Unreliable: based on fewer than ${MIN_RELIABLE_COUNT} people`);
  }
  add("tt-pop", `Population: ${formatValue(population, props.population)}`);
  tooltip.hidden = false;

  // Place it below-right of the pointer, flipping when it would leave the map.
  const pad = 14;
  const box = map.getContainer().getBoundingClientRect();
  let x = point.x + pad;
  let y = point.y + pad;
  if (x + tooltip.offsetWidth > box.width) x = point.x - pad - tooltip.offsetWidth;
  if (y + tooltip.offsetHeight > box.height) y = point.y - pad - tooltip.offsetHeight;
  tooltip.style.left = `${Math.max(0, x)}px`;
  tooltip.style.top = `${Math.max(0, y)}px`;
}

// Outline one county in orange (or none, with null). Called by main.js for
// hovers that start on the map or on the bar chart.
export function setHover(fips) {
  if (hoveredId === fips) return;
  if (hoveredId != null) map.setFeatureState({ source: "counties", id: hoveredId }, { hover: false });
  hoveredId = fips;
  if (fips != null) map.setFeatureState({ source: "counties", id: fips }, { hover: true });
}

// Recolor the counties for a metric, using the D3 quantile scale from scale.js.
// D3 owns the classification; we translate its thresholds into a MapLibre
// "step" expression so the GPU can color every county from its properties.
export function setMetric(key, scale) {
  metricKey = key;
  map.setPaintProperty("counties-fill", "fill-color", fillColorExpression(key, scale));
  map.setFilter("counties-missing", ["!", hasValue(key)]);
}

// True when the feature has a number for this metric (CSV blanks become null).
function hasValue(key) {
  return ["==", ["typeof", ["get", key]], "number"];
}

// Build: case(has value) -> step(value, color0, t1, color1, ..., t4, color4), else gray.
function fillColorExpression(key, scale) {
  const colors = scale.range();
  const thresholds = scale.quantiles(); // 4 cut points for 5 classes
  const step = ["step", ["get", key], colors[0]];
  thresholds.forEach((t, i) => {
    // "step" needs strictly increasing cut points. When values tie, D3 can
    // produce the same threshold twice; keep the last color, as D3 does.
    if (step.length > 3 && step[step.length - 2] === t) {
      step[step.length - 1] = colors[i + 1];
    } else {
      step.push(t, colors[i + 1]);
    }
  });
  return ["case", hasValue(key), step, MISSING_FILL];
}

// 16x16 RGBA image with gray diagonal lines on a light gray background.
function makeHatchImage() {
  const size = 16;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = MISSING_FILL;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = HATCH_STROKE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  // Three segments so the lines continue seamlessly across tiles.
  ctx.moveTo(0, size); ctx.lineTo(size, 0);
  ctx.moveTo(-size / 2, size / 2); ctx.lineTo(size / 2, -size / 2);
  ctx.moveTo(size / 2, size * 1.5); ctx.lineTo(size * 1.5, size / 2);
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}
