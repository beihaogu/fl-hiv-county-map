"""Build data/fl_county_metrics.csv and data/meta.json from AIDSVu downloads.

Inputs (all public):
  - AIDSVu county spreadsheets for 2024 (https://aidsvu.org/resources/downloadable-maps-and-resources/):
      AIDSVu_County_Prev_2024-*.xlsx            people with HIV, prevalence rate
      AIDSVu_County_NewDX_2024-*.xlsx           new diagnoses, rate
      AIDSVu_County_PrEP_2024_*.xlsx            PrEP users, rate
      AIDSVu_County_PNR_2024_*.xlsx             PrEP-to-need ratio
      AIDSVu_County_LinkagetoCare_2024-*.xlsx   % linked to care
      AIDSVu_County_ReceiptofCare_2024-*.xlsx   % received care
      AIDSVu_County_ViralSuppression_2024-*.xlsx  % virally suppressed
  - U.S. Census Bureau files, downloaded here (no API key needed):
      Vintage 2024 county population estimates      -> population
      SAIPE 2024 (Small Area Income & Poverty Est.) -> poverty_pct, median_household_income
      SAHIE 2024 (Small Area Health Insurance Est.) -> uninsured_pct (people under 65)

AIDSVu marks suppressed or unavailable values with negative codes (-1, -2,
-4, -8, -9); they become empty cells.

Usage (needs openpyxl:  pip install openpyxl):
  python3 scripts/build_real_data.py ~/Downloads
"""

import csv
import glob
import io
import json
import os
import sys
import urllib.request
import zipfile

import openpyxl

YEAR = 2024
STATE = "FL"
POPULATION_URL = (
    "https://www2.census.gov/programs-surveys/popest/datasets/"
    "2020-2024/counties/totals/co-est2024-alldata.csv"
)
SAIPE_URL = (
    "https://www2.census.gov/programs-surveys/saipe/datasets/"
    "2024/2024-state-and-county/est24-fl.txt"
)
SAHIE_URL = (
    "https://www2.census.gov/programs-surveys/sahie/datasets/"
    "time-series/estimates-acs/sahie-2024-csv.zip"
)

COLUMNS = [
    "fips", "county", "population", "plwh", "prevalence_rate",
    "new_diagnoses", "new_diagnosis_rate", "prep_users", "prep_rate", "pnr",
    "linked_to_care_pct", "receipt_of_care_pct", "viral_suppression_pct",
    "poverty_pct", "uninsured_pct", "median_household_income",
]

# file pattern -> {our column: AIDSVu header (whitespace-normalized)}
SOURCES = {
    f"AIDSVu_County_Prev_{YEAR}-*.xlsx": {
        "plwh": "County Cases",
        "prevalence_rate": "County Rate",
    },
    f"AIDSVu_County_NewDX_{YEAR}-*.xlsx": {
        "new_diagnoses": "New Diagnoses Cases",
        "new_diagnosis_rate": "New Diagnoses Rate",
    },
    f"AIDSVu_County_PrEP_{YEAR}_*.xlsx": {
        "prep_users": "County PrEP Users",
        "prep_rate": "County PrEP Rate",
    },
    f"AIDSVu_County_PNR_{YEAR}_*.xlsx": {
        "pnr": "County PrEP-to-Need Ratio",
    },
    f"AIDSVu_County_LinkagetoCare_{YEAR}-*.xlsx": {
        "linked_to_care_pct": "Percent of Persons Diagnosed with HIV and Linked to HIV Care",
    },
    f"AIDSVu_County_ReceiptofCare_{YEAR}-*.xlsx": {
        "receipt_of_care_pct": "Percent of Persons Living with HIV who Received HIV Care",
    },
    f"AIDSVu_County_ViralSuppression_{YEAR}-*.xlsx": {
        "viral_suppression_pct": "Percent of Persons Living with HIV who were Virally Suppressed",
    },
}


def normalize(text):
    """Collapse line breaks and repeated spaces ("County\\nPrEP\\nUsers" -> "County PrEP Users")."""
    return " ".join(str(text).split()) if text is not None else ""


def clean_value(value):
    """Return a number, or "" for blanks and AIDSVu's negative suppression codes."""
    if value is None or normalize(value) == "":
        return ""
    number = float(value)
    if number < 0:
        return ""
    return int(number) if number.is_integer() else number


def read_aidsvu(path, wanted):
    """Read one AIDSVu sheet; return {fips: {our column: value}} for Florida counties."""
    sheet = openpyxl.load_workbook(path, read_only=True, data_only=True).worksheets[0]
    rows = list(sheet.iter_rows(values_only=True))
    # The header is the first row whose cells include "GEO ID" (rows above it are titles).
    header_index = next(i for i, row in enumerate(rows) if "GEO ID" in [normalize(c) for c in row])
    header = [normalize(c) for c in rows[header_index]]
    col = {name: i for i, name in enumerate(header)}
    missing = [h for h in list(wanted.values()) + ["GEO ID", "State Abbreviation"] if h not in col]
    if missing:
        sys.exit(f"{os.path.basename(path)}: columns not found: {missing}")

    out = {}
    for row in rows[header_index + 1:]:
        if normalize(row[col["State Abbreviation"]]) != STATE:
            continue
        fips = str(int(row[col["GEO ID"]])).zfill(5)
        county_col = col.get("County Name", col.get("County"))
        out[fips] = {"_name": normalize(row[county_col]).removesuffix(" County")}
        for ours, theirs in wanted.items():
            out[fips][ours] = clean_value(row[col[theirs]])
    return out


def download(url):
    with urllib.request.urlopen(url, timeout=300) as response:
        return response.read()


def read_population():
    """Vintage 2024 total resident population for each Florida county."""
    text = download(POPULATION_URL).decode("latin-1")
    pop = {}
    for row in csv.DictReader(io.StringIO(text)):
        if row["STATE"] == "12" and row["COUNTY"] != "000":
            pop["12" + row["COUNTY"]] = int(row[f"POPESTIMATE{YEAR}"])
    return pop


def read_saipe():
    """SAIPE fixed-width file: poverty % (all ages) and median household income.

    Character positions follow the Census "State and County Estimates" file
    layout: state FIPS 1-2, county FIPS 4-6, percent in poverty (all ages)
    35-38, median household income 134-139.
    """
    out = {}
    for line in download(SAIPE_URL).decode("latin-1").splitlines():
        county = line[3:6].strip()
        if not county or county == "0":  # county 0 is the state total
            continue
        fips = line[0:2].strip().zfill(2) + county.zfill(3)
        out[fips] = {
            "poverty_pct": saipe_number(line[34:38]),
            "median_household_income": saipe_number(line[133:139]),
        }
    return out


def saipe_number(text):
    """SAIPE writes a lone "." for a missing value."""
    text = text.strip()
    return "" if text in ("", ".") else clean_value(text)


def read_sahie():
    """SAHIE CSV: percent uninsured among people under 65, all races/sexes/incomes."""
    archive = zipfile.ZipFile(io.BytesIO(download(SAHIE_URL)))
    text = archive.read(archive.namelist()[0]).decode("latin-1")
    lines = text.splitlines()
    # Documentation lines come first; the CSV starts at the "year,..." header.
    start = next(i for i, line in enumerate(lines) if line.startswith("year,"))
    out = {}
    for row in csv.DictReader(lines[start:]):
        row = {k: (v or "").strip() for k, v in row.items() if k}
        if (row["statefips"] == "12" and row["geocat"] == "50" and row["agecat"] == "0"
                and row["racecat"] == "0" and row["sexcat"] == "0" and row["iprcat"] == "0"):
            out["12" + row["countyfips"].zfill(3)] = clean_value(row["PCTUI"] or None)
    return out


def main():
    folder = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/Downloads")

    # Start from the 67 counties in the boundary file, so the CSV matches the map.
    with open("data/fl_counties.geojson") as f:
        counties = {
            feat["properties"]["fips"]: feat["properties"]["county"]
            for feat in json.load(f)["features"]
        }
    rows = {fips: {"fips": fips, "county": name} for fips, name in sorted(counties.items())}

    for pattern, wanted in SOURCES.items():
        matches = sorted(glob.glob(os.path.join(folder, pattern)))
        if not matches:
            sys.exit(f"No file matching {pattern} in {folder}")
        path = matches[-1]  # newest download date sorts last
        data = read_aidsvu(path, wanted)
        print(f"{os.path.basename(path)}: {len(data)} Florida counties")
        for fips in rows:
            values = data.get(fips, {})
            for ours in wanted:
                rows[fips][ours] = values.get(ours, "")
        extra = sorted(set(data) - set(rows))
        if extra:
            print("  not in boundary file:", extra)

    population = read_population()
    saipe = read_saipe()
    sahie = read_sahie()
    print(f"Census: population {len(population)}, SAIPE {len(saipe)}, SAHIE {len(sahie)} Florida counties")
    for fips in rows:
        rows[fips]["population"] = population.get(fips, "")
        rows[fips]["poverty_pct"] = saipe.get(fips, {}).get("poverty_pct", "")
        rows[fips]["median_household_income"] = saipe.get(fips, {}).get("median_household_income", "")
        rows[fips]["uninsured_pct"] = sahie.get(fips, "")

    with open("data/fl_county_metrics.csv", "w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=COLUMNS, restval="")
        writer.writeheader()
        writer.writerows(rows.values())

    meta = {
        "is_mock": False,
        "data_year": YEAR,
        "sources": [
            {
                "name": f"AIDSVu (aidsvu.org), Emory University, Rollins School of Public Health. "
                        f"County data, {YEAR}: prevalence, new diagnoses, PrEP, PrEP-to-need ratio, "
                        f"linkage to care, receipt of care, viral suppression. Rates are per 100,000 people aged 13+.",
                "url": "https://aidsvu.org/resources/downloadable-maps-and-resources/",
            },
            {
                "name": f"U.S. Census Bureau, Vintage {YEAR} county population estimates (total residents)",
                "url": "https://www.census.gov/data/tables/time-series/demo/popest/2020s-counties-total.html",
            },
            {
                "name": f"U.S. Census Bureau, Small Area Income and Poverty Estimates (SAIPE), {YEAR}: "
                        f"poverty rate (all ages) and median household income",
                "url": "https://www.census.gov/programs-surveys/saipe.html",
            },
            {
                "name": f"U.S. Census Bureau, Small Area Health Insurance Estimates (SAHIE), {YEAR}: "
                        f"percent uninsured, people under 65",
                "url": "https://www.census.gov/programs-surveys/sahie.html",
            },
            {
                "name": "U.S. Census Bureau, 2024 Cartographic Boundary Files (county, 1:500k)",
                "url": "https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html",
            },
        ],
    }
    with open("data/meta.json", "w") as f:
        json.dump(meta, f, indent=2)
        f.write("\n")

    print(f"\nWrote {len(rows)} rows. Empty cells per column:")
    for c in COLUMNS:
        n = sum(1 for r in rows.values() if r.get(c, "") == "")
        if n:
            print(f"  {c:26} {n}")


if __name__ == "__main__":
    main()
