// Entry point: load the three data files, join metrics onto the county
// shapes by FIPS code, then wire the map, legend, ranking and panel together.
import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.2/+esm";
import { METRICS, DEFAULT_METRIC, getMetric } from "./metrics.js";
import { makeColorScale, drawLegend } from "./scale.js";
import * as mapView from "./map.js";
import * as ranking from "./ranking.js";
import * as panel from "./panel.js";

// Relative paths, so the site works both locally and under
// https://<user>.github.io/<repo>/ on GitHub Pages.
const FILES = {
  geojson: "data/fl_counties.geojson",
  csv: "data/fl_county_metrics.csv",
  meta: "data/meta.json",
};

// ---------------------------------------------------------------------------
// 1. Load
// ---------------------------------------------------------------------------
const [geojson, rows, meta] = await Promise.all([
  d3.json(FILES.geojson),
  d3.csv(FILES.csv, parseRow),
  d3.json(FILES.meta),
]);

// d3.csv gives every cell as a string. Keep "fips" as a 5-character string
// (a number would lose the leading digits' meaning and break the join),
// keep "county" as text, and turn every metric into a number or null.
function parseRow(row) {
  const out = { fips: row.fips.trim().padStart(5, "0"), county: row.county };
  for (const m of METRICS) {
    const raw = row[m.key];
    out[m.key] = raw == null || raw.trim() === "" ? null : +raw;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2. Join: copy each CSV row's values into the matching county's properties
// ---------------------------------------------------------------------------
// Index the CSV rows by FIPS for O(1) lookup.
const rowsByFips = new Map(rows.map((r) => [r.fips, r]));

const unmatchedShapes = [];
for (const feature of geojson.features) {
  const fips = feature.properties.fips;
  const row = rowsByFips.get(fips);
  if (!row) {
    unmatchedShapes.push(fips + " " + feature.properties.county);
  }
  for (const m of METRICS) {
    // No CSV row -> every metric is null, so the county is drawn as "No data".
    feature.properties[m.key] = row ? row[m.key] : null;
  }
}

// Report anything that did not line up, in both directions.
const shapeFips = new Set(geojson.features.map((f) => f.properties.fips));
const unmatchedRows = rows.filter((r) => !shapeFips.has(r.fips)).map((r) => r.fips + " " + r.county);
console.group("FIPS join: CSV -> GeoJSON");
console.log(`${geojson.features.length} county shapes, ${rows.length} CSV rows`);
console.log("Shapes with no CSV row:", unmatchedShapes.length ? unmatchedShapes : "none");
console.log("CSV rows with no shape:", unmatchedRows.length ? unmatchedRows : "none");
console.groupEnd();

// Every county as a plain object; the ranking and panel read from this list.
const counties = geojson.features.map((f) => f.properties);

// ---------------------------------------------------------------------------
// 3. Page chrome driven by meta.json
// ---------------------------------------------------------------------------
document.getElementById("mock-banner").hidden = !meta.is_mock;
document.getElementById("data-note").textContent =
  `Data year: ${meta.data_year}.` + (meta.is_mock ? " All indicator values on this page are randomly generated placeholders." : "");
d3.select("#source-list")
  .selectAll("li")
  .data(meta.sources || [])
  .join("li")
  .each(function (s) {
    // Build the link with DOM calls rather than an HTML string.
    const li = d3.select(this);
    if (s.url) li.append("a").attr("href", s.url).text(s.name);
    else li.text(s.name);
  });

// ---------------------------------------------------------------------------
// 4. Metric dropdown: only metrics that have at least one value
// ---------------------------------------------------------------------------
const availableMetrics = METRICS.filter((m) => counties.some((c) => c[m.key] != null));
const select = d3.select("#metric-select");
for (const [group, metrics] of d3.group(availableMetrics, (m) => m.group)) {
  const optgroup = select.append("optgroup").attr("label", group);
  for (const m of metrics) optgroup.append("option").attr("value", m.key).text(m.label);
}

// ---------------------------------------------------------------------------
// 5. State + update
// ---------------------------------------------------------------------------
// The whole UI state lives here. Modules never change it directly: they
// report user actions through callbacks, and the set* functions below update
// the state and then every view that depends on it.
const state = {
  metric: availableMetrics.some((m) => m.key === DEFAULT_METRIC) ? DEFAULT_METRIC : availableMetrics[0].key,
  hovered: null, // FIPS under the pointer, on the map or in the bar chart
  selected: null, // FIPS of the county whose details are open
};

const countiesByFips = new Map(counties.map((c) => [c.fips, c]));

await mapView.createMap("map", geojson);
mapView.onHover(setHovered);
mapView.onClick(toggleSelected);
ranking.createRanking("ranking", { hover: setHovered, click: toggleSelected });
panel.createPanel("panel", { close: () => setSelected(null) });

// Escape closes the detail panel.
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && state.selected) setSelected(null);
});

// Two-way link: a hover on either view lands here and is pushed to both.
function setHovered(fips) {
  if (state.hovered === fips) return;
  state.hovered = fips;
  mapView.setHover(fips);
  ranking.setHover(fips);
}

// Clicking the selected county again (or empty space, fips = null) clears it.
function toggleSelected(fips) {
  setSelected(fips === state.selected ? null : fips);
}

function setSelected(fips) {
  state.selected = fips;
  mapView.setSelected(fips);
  ranking.setSelected(fips);
  if (fips) panel.show(countiesByFips.get(fips), counties, availableMetrics, state.metric);
  else panel.hide();
  writeUrl();
}

function setMetric(key) {
  state.metric = key;
  select.property("value", key);

  const metric = getMetric(key);
  const values = counties.map((c) => c[key]).filter((v) => v != null);
  const scale = makeColorScale(values);

  mapView.setMetric(key, scale);
  document.getElementById("legend-unit").textContent = metric.unit;
  drawLegend(document.getElementById("legend"), scale, metric, values, counties.length - values.length);
  ranking.update(counties, metric, scale);
  // Re-render the open panel so the row for the new metric is highlighted.
  if (state.selected) panel.show(countiesByFips.get(state.selected), counties, availableMetrics, key);
  document.getElementById("ranking-title").textContent = `Ranked: ${metric.label}`;
  writeUrl();
}

// ---------------------------------------------------------------------------
// 6. URL: ?metric=prep_rate&county=12086 survives a reload and can be shared
// ---------------------------------------------------------------------------
function writeUrl() {
  const params = new URLSearchParams({ metric: state.metric });
  if (state.selected) params.set("county", state.selected);
  // replaceState (not pushState): update the address bar without adding a
  // Back-button entry for every click.
  history.replaceState(null, "", `${location.pathname}?${params}`);
}

// Read the URL once at startup. Unknown values are ignored, not trusted.
const params = new URLSearchParams(location.search);
if (availableMetrics.some((m) => m.key === params.get("metric"))) state.metric = params.get("metric");

select.on("change", (event) => setMetric(event.target.value));
setMetric(state.metric);
if (countiesByFips.has(params.get("county"))) setSelected(params.get("county"));
