// Color scale and legend, both built with D3.
// The map does not compute colors itself: map.js turns the D3 scale's
// thresholds into a MapLibre style expression (see fillColorExpression there).
import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.2/+esm";
import { formatValue } from "./metrics.js";

// Five steps of a single-hue blue ramp, light (low) to dark (high).
// One hue keeps the order obvious and avoids red/green.
export const COLORS = ["#cce3fd", "#84b9f3", "#338ced", "#1b64be", "#0e3d7e"];

// Counties with no value: light gray plus a diagonal hatch, so "missing"
// is not signalled by color alone.
export const MISSING_FILL = "#ececec";
export const HATCH_STROKE = "#9a9a9a";

// Orange is reserved for "the county you are pointing at".
export const HIGHLIGHT = "#e8710a";

// Quantile scale: each of the 5 classes holds about the same number of
// counties. Good for skewed data, where a few large counties (e.g. Miami-Dade)
// would otherwise squeeze everyone else into the lightest class.
export function makeColorScale(values) {
  return d3.scaleQuantile().domain(values).range(COLORS);
}

// Draw the legend into `container`: one row per class with its value range and
// the number of counties in it, plus a "No data" row.
export function drawLegend(container, scale, metric, values, missingCount) {
  const rowH = 20;
  const width = 220;

  // For each color, invertExtent gives the [low, high] values that map to it.
  const classes = scale.range().map((color) => {
    const [lo, hi] = scale.invertExtent(color);
    const n = values.filter((v) => scale(v) === color).length;
    return { color, label: `${formatValue(metric, lo)} – ${formatValue(metric, hi)}`, n };
  });
  // Drop classes that ended up empty (happens when many values tie).
  const rows = classes.filter((c) => c.n > 0);
  rows.push({ color: "url(#hatch)", label: "No data", n: missingCount, missing: true });

  const root = d3.select(container);
  root.selectAll("*").remove();

  const svg = root.append("svg")
    .attr("width", width)
    .attr("height", rows.length * rowH)
    .attr("role", "img")
    .attr("aria-label", rows.map((r) => `${r.label}: ${r.n} counties`).join("; "));

  // SVG version of the same hatch pattern the map uses.
  const pattern = svg.append("defs").append("pattern")
    .attr("id", "hatch")
    .attr("width", 6).attr("height", 6)
    .attr("patternUnits", "userSpaceOnUse")
    .attr("patternTransform", "rotate(45)");
  pattern.append("rect").attr("width", 6).attr("height", 6).attr("fill", MISSING_FILL);
  pattern.append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 6)
    .attr("stroke", HATCH_STROKE).attr("stroke-width", 1.5);

  const row = svg.selectAll("g.row")
    .data(rows)
    .join("g")
    .attr("class", "row")
    .attr("transform", (d, i) => `translate(0, ${i * rowH})`);

  row.append("rect")
    .attr("width", 22).attr("height", 14).attr("y", 3).attr("rx", 2)
    .attr("fill", (d) => d.color)
    .attr("stroke", (d) => (d.missing ? HATCH_STROKE : "none"))
    .attr("stroke-width", 0.5);

  row.append("text")
    .attr("x", 30).attr("y", 14)
    .attr("class", "legend-label")
    .text((d) => d.label);

  row.append("text")
    .attr("x", width).attr("y", 14)
    .attr("text-anchor", "end")
    .attr("class", "legend-count")
    .text((d) => `${d.n}`);
}
