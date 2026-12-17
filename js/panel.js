// County detail panel: every metric for one county, next to the median of
// all Florida counties, so a number always comes with something to compare to.
import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.2/+esm";
import { formatValue, isUnreliable, MIN_RELIABLE_COUNT } from "./metrics.js";

let panel;   // the <aside id="panel">
let onClose; // callback from main.js

export function createPanel(panelId, callbacks) {
  panel = document.getElementById(panelId);
  onClose = callbacks.close;
}

// Fill the panel for `county`. `metrics` are the metrics shown in the
// dropdown; `currentKey` is the one on the map (its row is highlighted).
export function show(county, counties, metrics, currentKey) {
  const root = d3.select(panel);
  root.selectAll("*").remove();

  const head = root.append("div").attr("class", "panel-head");
  head.append("h2").attr("id", "panel-title").text(`${county.county} County`);
  head.append("button")
    .attr("type", "button")
    .attr("class", "panel-close")
    .attr("aria-label", "Close county details")
    .text("Close ×")
    .on("click", onClose);
  root.attr("aria-labelledby", "panel-title");

  root.append("p").attr("class", "panel-sub")
    .text(`FIPS ${county.fips}. Median = middle value of the ${counties.length} Florida counties.`);

  const table = root.append("table");
  const headRow = table.append("thead").append("tr");
  ["Indicator", "County", "", "FL median"].forEach((t) => headRow.append("th").attr("scope", "col").text(t));
  const tbody = table.append("tbody");
  let anyUnreliable = false;

  for (const [group, groupMetrics] of d3.group(metrics, (m) => m.group)) {
    tbody.append("tr").attr("class", "group-row")
      .append("td").attr("colspan", 4).text(group);

    for (const m of groupMetrics) {
      const value = county[m.key];
      const median = d3.median(counties, (c) => c[m.key]);
      const tr = tbody.append("tr").classed("current", m.key === currentKey);

      tr.append("td").attr("title", m.unit).text(m.label);
      // A dagger marks rates computed from fewer than 12 people (footnote below).
      const unreliable = isUnreliable(m, county);
      if (unreliable) anyUnreliable = true;
      tr.append("td").classed("na", value == null)
        .text(formatValue(m, value) + (unreliable ? " †" : ""));
      // Comparison in words + arrow, not color: "above", "below" or "at" median.
      tr.append("td").attr("class", "cmp").text(compare(value, median));
      tr.append("td").text(formatValue(m, median));
    }
  }

  if (anyUnreliable) {
    root.append("p").attr("class", "panel-note")
      .text(`† Based on fewer than ${MIN_RELIABLE_COUNT} people; interpret with caution.`);
  }

  panel.hidden = false;
}

export function hide() {
  panel.hidden = true;
}

function compare(value, median) {
  if (value == null || median == null) return "";
  if (value > median) return "▲ above";
  if (value < median) return "▼ below";
  return "= median";
}
