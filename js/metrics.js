// Metric definitions: one entry per numeric column in data/fl_county_metrics.csv.
// Every module reads labels, units and number formats from here, so a new
// column only needs one new line.
import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.2/+esm";

// How each kind of number is printed. d3.format follows Python's format spec.
const FORMATS = {
  count: d3.format(",.0f"),          // 12,345
  rate: d3.format(",.1f"),           // 523.4
  ratio: d3.format(",.1f"),          // 6.7
  pct: (v) => d3.format(".1f")(v) + "%",
  dollars: d3.format("$,.0f"),       // $52,300
};

export const METRICS = [
  // group is used for <optgroup> in the dropdown.
  { key: "prevalence_rate", label: "HIV prevalence", unit: "people with HIV per 100,000 residents", kind: "rate", group: "HIV burden" },
  { key: "plwh", label: "People with diagnosed HIV", unit: "people", kind: "count", group: "HIV burden" },
  { key: "new_diagnosis_rate", label: "New diagnosis rate", unit: "new diagnoses per 100,000 residents", kind: "rate", group: "HIV burden" },
  { key: "new_diagnoses", label: "New HIV diagnoses", unit: "people diagnosed this year", kind: "count", group: "HIV burden" },

  { key: "prep_rate", label: "PrEP use rate", unit: "PrEP users per 100,000 residents", kind: "rate", group: "Prevention" },
  { key: "prep_users", label: "PrEP users", unit: "people", kind: "count", group: "Prevention" },
  { key: "pnr", label: "PrEP-to-need ratio (PnR)", unit: "PrEP users per new diagnosis", kind: "ratio", group: "Prevention" },

  { key: "linked_to_care_pct", label: "Linked to care", unit: "% of new diagnoses", kind: "pct", group: "Care continuum" },
  { key: "receipt_of_care_pct", label: "Received care", unit: "% of people with HIV", kind: "pct", group: "Care continuum" },
  { key: "viral_suppression_pct", label: "Viral suppression", unit: "% of people with HIV", kind: "pct", group: "Care continuum" },

  { key: "poverty_pct", label: "Below poverty line", unit: "% of residents", kind: "pct", group: "Social context" },
  { key: "uninsured_pct", label: "Uninsured", unit: "% of residents", kind: "pct", group: "Social context" },
  { key: "median_household_income", label: "Median household income", unit: "US dollars", kind: "dollars", group: "Social context" },
  { key: "population", label: "Population", unit: "residents", kind: "count", group: "Social context" },
];

export const DEFAULT_METRIC = "prevalence_rate";

export function getMetric(key) {
  return METRICS.find((m) => m.key === key);
}

// Format a value for display. Missing values (null) read "No data".
export function formatValue(metric, value) {
  if (value == null) return "No data";
  return FORMATS[metric.kind](value);
}
