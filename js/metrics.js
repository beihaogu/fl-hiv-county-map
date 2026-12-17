// Metric definitions: one entry per numeric column in data/fl_county_metrics.csv.
// Every module reads labels, units and number formats from here, so a new
// column only needs one new line.
import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.2/+esm";

// How each kind of number is printed. d3.format follows Python's format spec.
const FORMATS = {
  count: d3.format(",.0f"),          // 12,345
  rate: d3.format(",.1~f"),          // 1,190 or 523.4 (the ~ drops a trailing .0)
  ratio: d3.format(",.1f"),          // 6.7
  pct: (v) => d3.format(".1~f")(v) + "%", // 94% or 79.9%
  dollars: d3.format("$,.0f"),       // $52,300
};

export const METRICS = [
  // group is used for <optgroup> in the dropdown.
  // `numerator` names the count a rate is built from (see isUnreliable below).
  { key: "prevalence_rate", label: "HIV prevalence", unit: "people with HIV per 100,000 people aged 13+", kind: "rate", group: "HIV burden", numerator: "plwh" },
  { key: "plwh", label: "People with diagnosed HIV", unit: "people", kind: "count", group: "HIV burden" },
  { key: "new_diagnosis_rate", label: "New diagnosis rate", unit: "new diagnoses per 100,000 people aged 13+", kind: "rate", group: "HIV burden", numerator: "new_diagnoses" },
  { key: "new_diagnoses", label: "New HIV diagnoses", unit: "people diagnosed in the data year", kind: "count", group: "HIV burden" },

  { key: "prep_rate", label: "PrEP use rate", unit: "PrEP users per 100,000 people aged 13+", kind: "rate", group: "Prevention", numerator: "prep_users" },
  { key: "prep_users", label: "PrEP users", unit: "people", kind: "count", group: "Prevention" },
  { key: "pnr", label: "PrEP-to-need ratio (PnR)", unit: "PrEP users per new diagnosis", kind: "ratio", group: "Prevention" },

  { key: "linked_to_care_pct", label: "Linked to care", unit: "% of new diagnoses", kind: "pct", group: "Care continuum" },
  { key: "receipt_of_care_pct", label: "Received care", unit: "% of people with HIV", kind: "pct", group: "Care continuum" },
  { key: "viral_suppression_pct", label: "Viral suppression", unit: "% of people with HIV", kind: "pct", group: "Care continuum" },

  { key: "poverty_pct", label: "Below poverty line", unit: "% of residents, all ages", kind: "pct", group: "Social context" },
  { key: "uninsured_pct", label: "Uninsured", unit: "% of residents under 65", kind: "pct", group: "Social context" },
  { key: "median_household_income", label: "Median household income", unit: "US dollars", kind: "dollars", group: "Social context" },
  { key: "population", label: "Population", unit: "residents, all ages", kind: "count", group: "Social context" },
];

export const DEFAULT_METRIC = "prevalence_rate";

export function getMetric(key) {
  return METRICS.find((m) => m.key === key);
}

// Rates built from fewer than 12 people are statistically unstable (the
// convention AIDSVu and CDC use). We can tell from the numerator column,
// so the CSV needs no extra "stability" field.
export const MIN_RELIABLE_COUNT = 12;
export function isUnreliable(metric, county) {
  if (!metric.numerator || county[metric.key] == null) return false;
  const n = county[metric.numerator];
  return n != null && n < MIN_RELIABLE_COUNT;
}

// Format a value for display. Missing values (null) read "No data".
export function formatValue(metric, value) {
  if (value == null) return "No data";
  return FORMATS[metric.kind](value);
}
