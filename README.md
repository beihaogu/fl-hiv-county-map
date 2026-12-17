# Florida HIV indicators by county

An interactive map of Ending the HIV Epidemic (EHE) indicators for Florida's 67 counties (AIDSVu, 2024), alongside poverty, health insurance and income from the Census Bureau. Built with MapLibre GL JS and D3 in plain HTML, CSS and JavaScript, with no build step.

**Live demo:** https://beihaogu.github.io/fl-hiv-county-map/

![Screenshot: Miami-Dade County selected (black outline, detail panel) while Osceola County is hovered (orange outline, tooltip, highlighted bar)](docs/screenshot.png)

The goal is a map that is quick to read and pleasant to explore: you can compare one indicator across counties, see where a county ranks, and look at all of its indicators side by side, with small-number and suppression caveats shown where they matter.

## What you can do

- **Pick an indicator** from the dropdown. Counties are colored in 5 quantile classes of a single-hue blue scale. The legend lists each class's value range and how many counties fall in it. Counties without data are gray with diagonal hatching and get their own legend row.
- **Point at a county** to outline it in orange and see a tooltip with its name, the value with its unit, and its population.
- **Use the ranked bar chart** on the right. It is linked both ways: pointing at a county on the map highlights its bar, and pointing at a bar outlines the county on the map. A dashed line marks the median county.
- **Unstable rates are flagged.** A rate computed from fewer than 12 people gets a † in the tooltip, the panel and the bar chart.
- **Click a county** (or a bar, or Tab to a bar and press Enter) to open a panel with every indicator for that county next to the median of all Florida counties. Click the county again, click empty map space, or press Escape to close it.
- **Share the view.** The indicator and the selected county are kept in the URL, e.g. `?metric=prep_rate&county=12086`.

On screens narrower than 900px, the controls, map, panel and ranking stack in one column.

## Run locally

There is no build step. Any static file server works; ES modules do not load from `file://`.

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. MapLibre GL JS 6.22.0 and D3 7.9.2 load from the jsDelivr CDN, and the basemap from OpenFreeMap, so you need an internet connection.

## Files

```
index.html             page skeleton
css/style.css          layout (grid; stacks below 900px) and styles
js/main.js             load data, join CSV onto GeoJSON by FIPS, hold UI state, wire modules
js/metrics.js          label, unit, number format and group for every CSV column; unstable-rate rule
js/map.js              MapLibre map: basemap, county layers, hover/click, feature-state
js/scale.js            D3 quantile color scale and legend
js/ranking.js          D3 ranked bar chart
js/panel.js            county detail panel
data/                  boundaries, metrics, meta
scripts/build_real_data.py  builds the CSV and meta.json from AIDSVu spreadsheets + Census population
scripts/make_mock_data.py   generates a random mock CSV (used before real data; overwrites the real file)
```

`main.js` owns all UI state (`metric`, `hovered`, `selected`). The map and the chart only report what the user did through callbacks; `main.js` updates the state and pushes it to every view. That single path is what makes the two-way linking simple.

## Data

| File | Contents |
|---|---|
| `data/fl_counties.geojson` | Florida's 67 counties with `fips` (5-character string) and `county` |
| `data/fl_county_metrics.csv` | One row per county: `fips, county, population, plwh, prevalence_rate, new_diagnoses, new_diagnosis_rate, prep_users, prep_rate, pnr, linked_to_care_pct, receipt_of_care_pct, viral_suppression_pct, poverty_pct, uninsured_pct, median_household_income`. Rates are per 100,000; `_pct` columns are 0–100; missing values are empty cells. |
| `data/meta.json` | `is_mock`, `data_year`, and a list of `sources` (`name`, `url`) shown in the footer |

**Boundaries:** U.S. Census Bureau, 2024 Cartographic Boundary Files, counties at 1:500,000 (`cb_2024_us_county_500k`). Filtered to `STATEFP = 12` and reprojected from NAD83 to WGS84 with [mapshaper](https://github.com/mbloch/mapshaper) 0.6.121; the result is 589 KB, so it was not simplified further:

```bash
mapshaper cb_2024_us_county_500k.shp -filter 'STATEFP === "12"' -proj wgs84 \
  -rename-fields fips=GEOID,county=NAME -filter-fields fips,county \
  -o fl_counties.geojson format=geojson precision=0.00001
```

**Indicators:** [AIDSVu](https://aidsvu.org/resources/downloadable-maps-and-resources/) (Emory University, Rollins School of Public Health) county downloads for **2024**: prevalence, new diagnoses, PrEP users, PrEP-to-need ratio, linkage to care, receipt of care and viral suppression. `scripts/build_real_data.py` reads the seven spreadsheets, keeps Florida's rows, and turns AIDSVu's suppression codes (-1, -2, -4, -8, -9) into empty cells:

```bash
pip install openpyxl
python3 scripts/build_real_data.py ~/Downloads   # folder holding the AIDSVu_County_*_2024*.xlsx files
```

All rates (prevalence, new diagnoses, PrEP) are per 100,000 people **aged 13 and older**, as AIDSVu computes them. The 2024 PrEP-to-need ratio is 2024 PrEP users divided by 2024 new diagnoses.

**Social context:** U.S. Census Bureau files, downloaded by the same script. The Census API now requires a key, so the script reads the static files instead:

| Column | Source |
|---|---|
| `population` | Vintage 2024 county population estimates (`co-est2024-alldata.csv`), total residents of all ages |
| `poverty_pct`, `median_household_income` | [SAIPE](https://www.census.gov/programs-surveys/saipe.html) 2024 (`est24-fl.txt`): percent of people of all ages in poverty; median household income in dollars |
| `uninsured_pct` | [SAHIE](https://www.census.gov/programs-surveys/sahie.html) 2024 (`sahie-2024-csv.zip`): percent uninsured among people **under 65**, all races, sexes and incomes |

Any indicator whose column is entirely empty is left out of the dropdown. If `"is_mock"` is `true` in `meta.json`, a "MOCK DATA" banner appears. The browser console lists counties that appear in only one of the two files.

**Basemap:** [OpenFreeMap](https://openfreemap.org/) Positron style, © OpenMapTiles, data © OpenStreetMap contributors. No API key.

## Design notes

- Sequential single-hue blue (no red/green); orange is reserved for the hovered county, black for the selected one, in both the map and the chart.
- Color is never the only channel: the tooltip, panel and selected/hovered bars show numbers; missing data is hatched as well as gray; the panel says "above"/"below" the median in words.
- The dropdown has a visible label and is a native `<select>`. Bars are focusable buttons, so a keyboard user can reach every county's details without the map.
- Person-first wording ("people with HIV").

## Known limitations

- **Suppressed values.** AIDSVu withholds small numbers: 21 counties have no 2024 new-diagnosis figures, 24 have no linkage-to-care or PrEP-to-need values. They are hatched on the map and listed last in the ranking.
- **Unstable rates.** 14 counties' new-diagnosis rates rest on fewer than 12 people (marked †). Union County's rate of 82 per 100,000, the highest in the state, comes from 11 diagnoses.
- **Correctional facilities.** People diagnosed while incarcerated are counted in the facility's county. AIDSVu flags 46 of the 67 Florida counties; in small counties with large state prisons (Hamilton, Union) this visibly raises prevalence. The flag is not shown on the map.
- **Different denominators.** Rates use people aged 13+; the `population` column is all ages; uninsured is people under 65. So people with HIV ÷ population does not equal the prevalence rate.
- **Model-based estimates.** SAIPE and SAHIE values are statistical model estimates with confidence intervals; the page shows only the point estimate.
- **Quantile classes change with each indicator** and can group quite different values together when the data are skewed. A classed scale was chosen for a readable legend; a continuous scale or Jenks breaks would be reasonable alternatives.
- **The "FL median" is the median of the 67 county values**, not a statewide rate. Small counties count as much as Miami-Dade.
- **Count indicators** (people with HIV, PrEP users) mostly track population; the rate indicators are the better basis for comparison.
- **Map counties are not keyboard-focusable**; the ranked bars are the keyboard route.
- **Touch:** tapping opens the panel, but there is no hover tooltip on touch screens.
- **County level only.** There is no finer view (ZIP code or census tract) within large counties such as Miami-Dade.
- Depends on the jsDelivr CDN and OpenFreeMap being reachable; no offline fallback, no dark mode.

## Attribution

Boundary data: U.S. Census Bureau (public domain). Basemap: © OpenMapTiles, © OpenStreetMap contributors. Libraries: MapLibre GL JS (BSD-3-Clause), D3 (ISC).
