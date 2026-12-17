// Ranked bar chart of all counties for the current metric, drawn with D3.
// Linked to the map through main.js: hovering a bar reports the county up,
// and main.js calls setHover() here when the pointer is on the map.
import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.2/+esm";
import { formatValue, isUnreliable } from "./metrics.js";
import { HIGHLIGHT } from "./scale.js";

const ROW_H = 12;       // vertical space per county
const BAR_H = 9;        // bar thickness
const NAME_W = 92;      // room for county names on the left
const VALUE_W = 62;     // room for the value label on the right
const TOP = 18;         // room for the median label

let container;          // the <div id="ranking">
let svg;
let handlers;           // { hover(fips|null), click(fips) } from main.js
let last;               // last arguments to update(), for redraw on resize
let hoveredId = null;
let selectedId = null;

// Respect the OS "reduce motion" setting for the reorder animation.
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function createRanking(containerId, callbacks) {
  container = document.getElementById(containerId);
  handlers = callbacks;
  svg = d3.select(container).append("svg");
  svg.append("line").attr("class", "median-line");
  svg.append("text").attr("class", "median-label");
  svg.append("g").attr("class", "rows");

  // Redraw when the column changes width (window resize, layout switch).
  new ResizeObserver(() => last && update(...last, { animate: false })).observe(container);
}

// Draw (or re-sort) the bars for one metric.
export function update(counties, metric, scale, opts = { animate: true }) {
  last = [counties, metric, scale];
  const width = container.clientWidth;
  if (width === 0) return;

  // Counties with a value, highest first; counties without one go last.
  const sorted = [...counties].sort((a, b) => {
    const va = a[metric.key];
    const vb = b[metric.key];
    if (va == null && vb == null) return d3.ascending(a.county, b.county);
    if (va == null) return 1;
    if (vb == null) return -1;
    return d3.descending(va, vb);
  });
  const values = sorted.map((c) => c[metric.key]).filter((v) => v != null);

  // Bars start at zero so their lengths are comparable.
  const x = d3.scaleLinear()
    .domain([0, d3.max(values) || 1])
    .range([NAME_W, width - VALUE_W]);
  const height = TOP + sorted.length * ROW_H;
  svg.attr("width", width).attr("height", height)
    .attr("aria-label", `Counties ranked by ${metric.label}`);

  // Dashed line at the statewide (county) median, for reference.
  const median = d3.median(values);
  svg.select(".median-line")
    .attr("x1", x(median)).attr("x2", x(median))
    .attr("y1", TOP - 4).attr("y2", height);
  svg.select(".median-label")
    .attr("x", x(median)).attr("y", TOP - 7)
    .attr("text-anchor", "middle")
    .text(`County median ${formatValue(metric, median)}`);

  const duration = opts.animate && !reduceMotion ? 450 : 0;

  // One <g> per county, keyed by FIPS so D3 moves existing rows on re-sort
  // instead of recreating them.
  const rows = svg.select(".rows")
    .selectAll("g.bar-row")
    .data(sorted, (d) => d.fips)
    .join((enter) => {
      const g = enter.append("g")
        .attr("class", "bar-row")
        .attr("tabindex", 0)
        .attr("role", "button")
        .attr("transform", (d, i) => `translate(0, ${TOP + i * ROW_H})`);
      // Invisible full-width rectangle: a bigger hover target than the bar.
      g.append("rect").attr("class", "hit").attr("x", 0).attr("height", ROW_H);
      g.append("text").attr("class", "bar-name")
        .attr("x", NAME_W - 4).attr("y", ROW_H / 2).attr("dy", "0.35em")
        .attr("text-anchor", "end");
      g.append("rect").attr("class", "bar").attr("y", (ROW_H - BAR_H) / 2).attr("height", BAR_H).attr("rx", 1.5);
      g.append("text").attr("class", "bar-value").attr("y", ROW_H / 2).attr("dy", "0.35em");

      g.on("mouseenter", (event, d) => handlers.hover(d.fips))
        .on("mouseleave", () => handlers.hover(null))
        .on("focus", (event, d) => handlers.hover(d.fips))
        .on("blur", () => handlers.hover(null))
        .on("click", (event, d) => handlers.click(d.fips))
        .on("keydown", (event, d) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            handlers.click(d.fips);
          }
        });
      return g;
    });

  rows.transition().duration(duration)
    .attr("transform", (d, i) => `translate(0, ${TOP + i * ROW_H})`);

  rows.attr("aria-label", (d) => `${d.county}: ${formatValue(metric, d[metric.key])}`);
  rows.select(".hit").attr("width", width);

  // County name, with a dagger when this metric's rate rests on < 12 people.
  rows.select(".bar-name").text((d) => d.county + (isUnreliable(metric, d) ? " †" : ""));
  document.getElementById("ranking-note").hidden = !counties.some((c) => isUnreliable(metric, c));

  rows.select(".bar")
    .transition().duration(duration)
    .attr("x", NAME_W)
    .attr("width", (d) => (d[metric.key] == null ? 0 : Math.max(1, x(d[metric.key]) - NAME_W)))
    .attr("fill", (d) => (d[metric.key] == null ? "none" : scale(d[metric.key])));

  // Value text: always shown for "No data"; for real values only on the
  // hovered / selected row (numbers on every bar would be noise).
  rows.select(".bar-value")
    .attr("x", (d) => (d[metric.key] == null ? NAME_W : x(d[metric.key]) + 4))
    .text((d) => formatValue(metric, d[metric.key]))
    .classed("na", (d) => d[metric.key] == null);

  applyHighlight();
}

export function setHover(fips) {
  hoveredId = fips;
  applyHighlight();
  if (fips != null) scrollIntoView(fips);
}

export function setSelected(fips) {
  selectedId = fips;
  applyHighlight();
  if (fips != null) scrollIntoView(fips);
}

// Orange outline for the hovered bar, dark outline for the selected one
// (the same colors the map uses for its county outlines).
function applyHighlight() {
  if (!last) return;
  const key = last[1].key;
  const rows = svg.selectAll("g.bar-row");
  rows.classed("is-hover", (d) => d.fips === hoveredId)
    .classed("is-selected", (d) => d.fips === selectedId);
  rows.select(".bar")
    .attr("stroke", (d) => (d.fips === hoveredId ? HIGHLIGHT : d.fips === selectedId ? "#111" : "none"))
    .attr("stroke-width", 2);
  // Show the number on the hovered/selected row, and "No data" on every empty row.
  rows.select(".bar-value")
    .style("display", (d) =>
      d[key] == null || d.fips === hoveredId || d.fips === selectedId ? null : "none");
}

// When the ranking column scrolls on its own (wide layout), make sure the
// highlighted row is visible. Only that column scrolls, never the page.
function scrollIntoView(fips) {
  const scroller = container.closest(".ranking");
  if (getComputedStyle(scroller).overflowY !== "auto") return;
  const row = svg.selectAll("g.bar-row").filter((d) => d.fips === fips).node();
  if (!row) return;
  const r = row.getBoundingClientRect();
  const c = scroller.getBoundingClientRect();
  if (r.top < c.top) scroller.scrollTop -= c.top - r.top + 24;
  else if (r.bottom > c.bottom) scroller.scrollTop += r.bottom - c.bottom + 24;
}
