"""Generate MOCK county metrics for the demo.

Every number written here is random. County names and FIPS codes come from
data/fl_counties.geojson so the join in js/main.js lines up. The real file is
produced by a separate repository with exactly the same columns and replaces
data/fl_county_metrics.csv and data/meta.json.

Run from the repo root:  python3 scripts/make_mock_data.py
Uses only the Python standard library. A fixed seed keeps the output stable.
"""

import csv
import json
import math
import random

random.seed(20261216)

COLUMNS = [
    "fips", "county", "population", "plwh", "prevalence_rate",
    "new_diagnoses", "new_diagnosis_rate", "prep_users", "prep_rate", "pnr",
    "linked_to_care_pct", "receipt_of_care_pct", "viral_suppression_pct",
    "poverty_pct", "uninsured_pct", "median_household_income",
]

with open("data/fl_counties.geojson") as f:
    counties = sorted(
        (feat["properties"]["fips"], feat["properties"]["county"])
        for feat in json.load(f)["features"]
    )


def clamp(x, lo, hi):
    return max(lo, min(hi, x))


rows = []
for fips, name in counties:
    # Population: log-normal (median ~75k, long right tail), clamped to 8k-2.7M,
    # which is roughly the spread of real Florida counties.
    pop = int(round(clamp(random.lognormvariate(math.log(75_000), 1.4), 8_000, 2_700_000), -2))
    # "Urbanness" in 0..1 nudges rates upward in bigger counties, as in real data.
    urban = (math.log(pop) - math.log(8_000)) / (math.log(2_700_000) - math.log(8_000))

    prevalence = clamp(random.gauss(120 + 600 * urban, 100), 50, 1300)
    new_dx_rate = clamp(random.gauss(6 + 28 * urban, 5), 0, 50)
    prep_rate = clamp(random.gauss(30 + 220 * urban, 40), 5, 400)

    plwh = round(prevalence * pop / 1e5)
    new_dx = round(new_dx_rate * pop / 1e5)
    prep = round(prep_rate * pop / 1e5)

    row = {
        "fips": fips,
        "county": name,
        "population": pop,
        "plwh": plwh,
        "prevalence_rate": round(plwh / pop * 1e5, 1),
        "new_diagnoses": new_dx,
        "new_diagnosis_rate": round(new_dx / pop * 1e5, 1),
        "prep_users": prep,
        "prep_rate": round(prep / pop * 1e5, 1),
        "pnr": round(prep / new_dx, 1) if new_dx > 0 else "",
        "linked_to_care_pct": round(clamp(random.gauss(82, 6), 55, 98), 1),
        "receipt_of_care_pct": round(clamp(random.gauss(74, 7), 45, 95), 1),
        "viral_suppression_pct": round(clamp(random.gauss(66, 7), 40, 90), 1),
        "poverty_pct": round(clamp(random.gauss(17 - 6 * urban, 4), 7, 30), 1),
        "uninsured_pct": round(clamp(random.gauss(15 - 3 * urban, 3), 7, 24), 1),
        "median_household_income": int(round(clamp(random.gauss(48_000 + 30_000 * urban, 8_000), 35_000, 105_000), -2)),
    }

    # Missing values, mostly in small counties (mimics small-number suppression).
    if new_dx < 5:
        for col in ("new_diagnoses", "new_diagnosis_rate", "pnr"):
            row[col] = ""
    if prep < 5:
        for col in ("prep_users", "prep_rate", "pnr"):
            row[col] = ""
    if pop < 40_000 and random.random() < 0.5:
        for col in ("linked_to_care_pct", "receipt_of_care_pct", "viral_suppression_pct"):
            row[col] = ""
    if random.random() < 0.03:  # a few gaps anywhere
        row[random.choice(["poverty_pct", "uninsured_pct", "median_household_income"])] = ""

    rows.append(row)

with open("data/fl_county_metrics.csv", "w", newline="") as f:
    writer = csv.DictWriter(f, fieldnames=COLUMNS)
    writer.writeheader()
    writer.writerows(rows)

missing = {c: sum(1 for r in rows if r[c] == "") for c in COLUMNS}
print(f"Wrote {len(rows)} rows. Missing per column:", {k: v for k, v in missing.items() if v})
