# Urban Form D Variables — Methodology & Pipeline Reference

Documents the calculation methodology for all D variables produced by `index.R`. Kept in sync with the script; if the script and this document disagree, the script is authoritative.

---

## Script Structure

`index.R` reads from top to bottom, with one step per aspect and no custom functions:

```
Parameters
1. Remote Data                    download each source once, then read it from the cache
2. Build the L9 Hex Grid          WFRC's hexes, plus the added counties
3. Measure the Inputs             one step per input, each starting at its source
4. Aggregate to L8, L7 and L6     from the L9 hexes inside
5. Blend with the Neighbors       all inputs at once
6. Calculate the D Variables      one step per variable
7. Look at the Results            totals, a histogram and a map
8. Export: gdb and gpkg
9. Export: Web App Data
```

Two tables carry the work. `hexes` has one row per hexagon and gains the columns of one input at each step. `results` holds the published variables. To trace a number, find its formula in step 6 and then the step in section 3 that adds its input to `hexes`.

---

## Parameters

The settings at the top of the script. `sizes` has one row per hexagon size:

```r
# One row per hexagon size. `ring0` is the hexagon itself, and each ring weight is
# the share given to the whole ring. L7 and L6 hexes already span whole
# neighborhoods, so neighbors do not count there by default. The areas are the median
# of the hexagons in this region, which are 6 to 7% larger than the H3 world average.
sizes <- tribble(
  ~level, ~res, ~hex_area_sqmi, ~ring0, ~ring1, ~ring2, ~ring3,
  "l9",     9L,         0.0433,    0.4,    0.3,    0.2,    0.1,
  "l8",     8L,         0.3031,    0.5,    0.5,    0.0,    0.0,
  "l7",     7L,         2.1195,    1.0,    0.0,    0.0,    0.0,
  "l6",     6L,        14.8340,    1.0,    0.0,    0.0,    0.0
)

# A full ring k holds 6 x k hexes, and each gets an equal part of the ring's weight
ring_weights <- sizes |>
  pivot_longer(starts_with("ring"), names_to = "ring", names_prefix = "ring",
               names_transform = as.integer, values_to = "ring_weight") |>
  filter(ring_weight > 0) |>
  mutate(weight = ring_weight / pmax(1L, 6L * ring)) |>
  select(level, ring, ring_weight, weight)
```

- `ring0` is the hexagon itself. L9 reaches out to ring 3, L8 to ring 1, and L7 and L6 use no neighbors.
- A full ring *k* always holds 6 x *k* hexagons, so each gets `ring_weight / (6 * ring)`. This does not depend on how many of them exist.
- `income_group_floors_k` sets fixed income limits. `NULL` splits the region's households into thirds.

## Neighbor Blending

Section 5 blends every input at every size in two steps:

```r
## List every hex with its neighbors out to ring 3. Neighbors outside the study area
## drop out and their weight is not passed on, so values run low at the edge rather
## than leaning on the few neighbors that exist. Income and transit distance are
## averages, so they are divided by the weight that is there.
neighbors <- hexes |>
  st_drop_geometry() |>
  select(level, hex_id) |>
  mutate(
    neighbor = h3_from_strings(hex_id) |> grid_disk(k = 3L) |> map(as.character),
    ring     = h3_from_strings(hex_id) |> grid_distances(k = 3L)
  ) |>
  unnest(c(neighbor, ring)) |>
  inner_join(ring_weights, join_by(level, ring)) |>
  filter(neighbor %in% hexes$hex_id)

## Add up each input over the neighbors, times their weight. Missing values count as
## zero. Ratios are blended as counts and divided in step 6, so a hex with two homes
## does not count as much as one with two hundred.
blended_hexes <- neighbors |>
  left_join(
    hexes |>
      st_drop_geometry() |>
      mutate(has_income = if_else(is.na(demographics), 0, 1), in_grid = 1) |>
      select(neighbor = hex_id, all_of(se_counts), design, starts_with("destinations_"),
             demographics, has_income, starts_with("income_"), mf_units, total_units,
             renter_under30, renter_total, in_grid, transit_dist),
    join_by(neighbor)
  ) |>
  summarise(across(households:transit_dist, \(x) sum(x * weight, na.rm = TRUE)), .by = c(level, hex_id)) |>
  mutate(
    # The blend averages only the hexes that have an income, which also fills gaps
    demographics = na_if(demographics / has_income, NaN),
    # A missing neighbor is not zero miles from transit, so only real ones count
    transit_dist = transit_dist / in_grid
  ) |>
  left_join(select(st_drop_geometry(hexes), hex_id, no_se_data), join_by(hex_id))
```

- Neighbors outside the study area are dropped and their weight is not passed on, so hexagons at the edge get less than the full weight.
- Missing values count as zero, except for income (see [Demographics](#5-demographics)).
- Transit distance is divided by the weight of the neighbors that exist (`in_grid`), because a missing neighbor counted as 0 miles would make the edge look close to transit.
- Inputs are blended first and the formulas applied afterwards. Section 6 runs the same formulas on the plain inputs (`_raw`) and on the blended ones (`_smoothed`).

---

## Remote Data Fetch & Cache

The ArcGIS layers are listed in the `remote_layers` table, with their address, cache file and filter. Each is downloaded whole, once. The `where` filter is applied when the file is read, so it can be changed without another download.

### ArcGIS Layers

```r
remote_layers <- tribble(
  ~name, ~file, ~where, ~url,
  "intersections", "design/intersection_hex.gpkg", NA,
    "https://services1.arcgis.com/taguadKoI1XFwivx/arcgis/rest/services/Street_Intersection_Density_2025/FeatureServer/3",
  "centers", "destinations/center_boundaries.gpkg", NA,
    "https://services1.arcgis.com/taguadKoI1XFwivx/ArcGIS/rest/services/WCV_Centers_and_Regional_Land_Uses/FeatureServer/0",
  "health", "destinations/health_care.gpkg",
    "LICENSE_TYPE NOT IN ('Assisted Living Facility - Type I', 'Assisted Living Facility - Type II', 'Home Health Agency', 'Hospice', 'Birthing Center', 'Abortion Clinic')",
    "https://services1.arcgis.com/99lidPhWCzftIe9K/ArcGIS/rest/services/LicensedHealthCareFacilities/FeatureServer/0",
  "school", "destinations/schools.gpkg", "SchoolLevel LIKE '%high%'",
    "https://services1.arcgis.com/99lidPhWCzftIe9K/ArcGIS/rest/services/Schools_PreKto12/FeatureServer/0",
  "grocery", "destinations/grocery_stores.gpkg", "TYPE IN ('Grocery Store', 'Specialty Grocery', 'Supermarket')",
    "https://services1.arcgis.com/taguadKoI1XFwivx/arcgis/rest/services/UtahGroceryAndFoodStores_DAF/FeatureServer/0",
  "cityhall", "destinations/city_halls.gpkg", "Facility LIKE '%City Hall%' OR Facility LIKE '%County Office%'",
    "https://services1.arcgis.com/taguadKoI1XFwivx/arcgis/rest/services/CommunityServices_gdb/FeatureServer/0",
  "parks_local", "destinations/parks_local.gpkg", NA,
    "https://services1.arcgis.com/99lidPhWCzftIe9K/ArcGIS/rest/services/UtahParksLocal/FeatureServer/0",
  "parks_wfrc", "destinations/parks_wfrc.gpkg", NA,
    "https://services1.arcgis.com/taguadKoI1XFwivx/arcgis/rest/services/AccessToParks_082024_gdb/FeatureServer/2",
  "ems", "destinations/ems_stations.gpkg", "NAME NOT LIKE '%PRISON%' AND NAME NOT LIKE '%-DOD'",
    "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/EmergencyMedicalServices/FeatureServer/0",
  "census_places", "boundaries/census_places.gpkg", NA,
    "https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/CensusPlaces2020/FeatureServer/0"
) |>
  mutate(path = file.path(remote_dir, file))
```

**Healthcare filter rationale:** An exclude-list is used instead of an allow-list because the source data contains many valid facility subtypes (e.g., "Mammography", "Personal Care Agency", specialty clinics) that are co-located with full-service medical facilities. Excluding only the clearly non-destination types (residential and home-based care) reduces false negatives from miscategorization in the source data. Included types: hospitals, urgent care, clinics, personal care agencies, specialty providers, mammography centers, and all other facility types not in the exclude list.

### Demographics

Three American Community Survey tables (2019 to 2023) come from `tidycensus::get_acs()`: median household income (`bg_income.gpkg`), households by income bracket (`bg_income_dist.gpkg`) and rent as a share of income (`tract_renter_burden.gpkg`). Occupied homes by 2020 Census block come from `tidycensus::get_decennial()` (`blocks_2020_hh.gpkg`).

The B19001 ACS table provides household **counts** (not percentages or medians) for 16 income brackets. See [Income Diversity Index](#5b-income-diversity-index) for bracket definitions.

> **Note on geometry column name:** `sf::write_sf` writes GPKG files with the geometry column named `"geom"` (GDAL default). When reading back via `sf::read_sf`, the active geometry column retains that name. `dplyr::select()` on an sf object automatically retains the active geometry — never name the geometry column explicitly in `select()` calls, as the name may differ between fresh download and cached read.

### Transit

```r
# UTA GTFS downloaded to _data/remote/transit/GTFS.zip, unzipped to gtfs/
# Wrapped in file.exists() check — re-runs skip download
```

### County Boundaries

`tigris::counties()` for Utah, 2022, cached to `_data/remote/boundaries/utah_counties.gpkg`.

---

## D Variable Calculations

> Before any spatial join: `sf::st_transform()` to align CRS. Inspect `names()` before joining — never assume field names.

### 1. Density

```
density = (residential_units + total_jobs / 1.8) / hex_area_sqmi   # each size uses its own area
```

The areas are the median of the region's own hexagons (0.0433, 0.3031, 2.1195 and 14.834 square miles). Hexagons vary by about 2% across the region. Files generated before December 30, 2026 used the H3 world averages, so their densities are 6 to 7% too high.

Box Elder, Tooele, Morgan, Cache, Summit, and Wasatch counties are populated via the USTM TAZ expansion (see [Areas outside the WF Model region](README.md#areas-outside-the-wf-model-region)), not excluded. A hex is `NA` only if it ends up with genuinely no real SE data — tracked in the `no_se_data` column — which today means a hex added by that expansion that still has zero TAZ overlap (e.g. a sliver right at a boundary edge). An L8 hex is `NA` if any of its L9 children lack real SE data.

### 2. Diversity

```
jobs_expected = households × 1.8
diversity     = min(jobs_expected, total_jobs) / max(jobs_expected, total_jobs)
```

Pure residential (emp = 0) → 0. Pure employment (hh = 0) → 0. Genuinely empty (both 0) → `NA`.

### 3. Design

IntScore from the WFRC Street Intersection Density 2025 layer (FeatureServer/3, which already has hex-level aggregates) is joined to `hexes` through the L8 hexagon around it, and each L9 hex gets a seventh of the score. Its `hex_id` is only a row number, so the real ID comes from the centroid. L8, L7 and L6 sum the source layer directly.

### 4. Destinations

**Step 1 — Center coverage (`destinations_center`):**

```
destinations_center = sum(share of the hex covered × tier_weight), capped at 1.0
```

| Center type | Weight |
|---|---|
| Metropolitan Center | 1.0 |
| Urban Center | 0.8 |
| City Center | 0.6 |
| Neighborhood Center | 0.4 |
| Employment District | 0.2 |
| Retail District | 0.2 |
| Education District | 0.2 |
| Special District | 0.0 |
| Industrial District | 0.0 |

**Step 2 — Amenity presence flags:**

Each is 1 if at least one qualifying feature touches the hexagon, 0 otherwise.

| Flag | Source | Filter applied at read |
|---|---|---|
| `destinations_health` | LicensedHealthCareFacilities | Exclude-list (6 types; see Remote Data Fetch) |
| `destinations_school` | Schools_PreKto12 | `SchoolLevel LIKE '%high%'` |
| `destinations_grocery` | UtahGroceryAndFoodStores_DAF | `TYPE IN (...)` |
| `destinations_cityhall` | CommunityServices_gdb | `Facility LIKE '%City Hall%' OR ...` |
| `destinations_park` | UtahParksLocal ∪ AccessToParks | none |
| `destinations_ems` | EmergencyMedicalServices | Exclude prison/DOD |

**Step 3 — Composite:**

```
amenities    = (health + school + grocery + cityhall + park + ems) / 6
destinations = 0.6 × destinations_center + 0.4 × amenities
```

**Sub-components:** each flag/score is also smoothed independently and stored as its own column pair (`destinations_<type>` is the smoothed value, `destinations_<type>_raw` the plain one) for per-amenity drill-down.

### 5. Demographics

ACS 5-year median household income (B19013_001, 2023) interpolated from block-group polygons to H3 hexes via `tidycensus::interpolate_pw()` using SE 2025 household counts as areal weights. Only hexes with `households > 0` receive a raw value. Result is neighbor-smoothed. The blend averages only the hexes that have an income, so a hex without its own figure is filled from its neighbors, and it is blank only when none of them has one. Files generated before December 29, 2026 counted missing incomes as $0, so their smoothed values run low next to empty land.

In the script, `has_income` is 1 where a hexagon has an income and 0 where it does not. Both are blended, then divided: `demographics / has_income`.

> Interpolating median incomes via weighted averaging is statistically imperfect (averaging medians). Flagged for future revision.

### 5b. Income Diversity Index

Measures whether households from lower-, middle-, and higher-income tiers all coexist within a neighborhood, using a **3-tier min/max ratio**. A high score means all three tiers are present in roughly equal numbers; a low score means one or more tiers are scarce or absent — regardless of whether the neighborhood is uniformly high-income or uniformly low-income. This framing avoids penalizing high-income areas for being affluent; instead, it rewards the presence of housing accessible to a range of income levels.

> This replaced an earlier Shannon-entropy formulation over the raw 11-bracket distribution, which produced scores that clustered near the top of the range and were hard to interpret. Grouping into three tiers derived from the region's own income distribution gives a more legible score.

```
income_diversity = min(income_low, income_mid, income_high) / max(income_low, income_mid, income_high)
```

**Higher is better** (score → 1 = all three tiers equally represented; score = 0 if any tier is empty). Hexes with no households → `NA`.

**Income groups (`income_groups`):** by default the brackets are split where the region's running share of households passes one third and two thirds, so each group holds about a third of them (28%, 36% and 36% in the 2019–2023 data) and the limits move with new ACS data. The app states the limits in `_app/src/lib/income.ts`, and a test fails when they no longer match. To fix the limits, set `income_group_floors_k`, for example `c(60, 125)`.

```r
income_groups <- bg_income_dist |>
  st_drop_geometry() |>
  pivot_longer(all_of(income_brackets$bracket), names_to = "bracket", values_to = "households") |>
  summarise(households = sum(households, na.rm = TRUE), .by = bracket) |>
  left_join(income_brackets, join_by(bracket)) |>
  arrange(floor_k) |>
  mutate(share_so_far = cumsum(households) / sum(households)) |>
  mutate(
    income_group = if (is.null(income_group_floors_k)) {
      cut(share_so_far, c(0, 1 / 3, 2 / 3, 1), labels = c("income_low", "income_mid", "income_high"))
    } else {
      cut(floor_k, c(0, income_group_floors_k, Inf), labels = c("income_low", "income_mid", "income_high"), right = FALSE)
    }
  )
```

**ACS data source:**

- **Table:** `B19001` — Household Income in the Past 12 Months (in inflation-adjusted dollars)
- **Geography:** Block group, state of Utah (10-county WFRC/MAG study area, including Cache)
- **Vintage:** 2019–2023 ACS 5-year estimates
- **Cache:** `_data/remote/demographics/bg_income_dist.gpkg`

The table provides household **counts** for all 16 income brackets (`B19001_002` through `B19001_017`).

**Steps:** the brackets are added up into the three groups for each block group, the three counts are carried over to the L9 hexes with `interpolate_pw()` and household weights, and L8, L7 and L6 sum them. The counts are blended with the neighbors before the score is calculated.

**App display:** the app's shared color ramp, from pale yellow (low score, one or more tiers scarce or absent) through green to dark teal (high score, all three tiers represented). Score range 0–1.

### 5c. Rental Housing Attainability Index

A supplementary variable, additive alongside Demographics/Income Diversity rather than replacing them. Developed by Cascadia Partners with WFRC and UTA (Sep 2026) to give jurisdictions a more direct, policy-actionable lens on transit-supportive housing than income diversity alone: areas with more multifamily supply and less renter cost burden score higher, pointing at concrete levers (zoning reform, deed-restricted subsidy) rather than household demographics.

Two equal-weight (½ each) 0–1 components, averaged and scaled to 0–100. Both components follow the project's standard pattern: compute a hex-level **raw count** for each of the two components, **neighbor-smooth the counts** (the same ring weights as every other D variable), *then* divide to get the ratio — same "smooth the inputs, then apply the formula" principle as [Income Diversity](#5b-income-diversity-index)'s bin smoothing, not a geometric buffer.

> An earlier version of Component 1 used a ¼-mile (402m) geodesic buffer around each hex centroid, later replaced with the point-in-hex + ring-smoothing approach described below. The original commit message attributed the switch to a buffer-radius discrepancy against Cascadia's draft output (complexes allegedly reached at 450–600m despite a literal 402m cutoff, flipping some hexes from ~0% to ~99% MF share) — but `buffer-mf-share.R`, a standalone script added later to check this independently against Cascadia's own live numbers, found no such discrepancy: a correctly-computed (s2/geodesic) 402m buffer reproduces their published MF-share values almost exactly (r = 0.997, 95% of hexes within 5%). That original bug narrative should be treated as unconfirmed. The actual reason to prefer point-in-hex + ring smoothing here is architectural consistency — it reuses the project's already-established neighbor-smoothing mechanism (the same "smooth the inputs, then apply the formula" pattern as every other D variable) instead of introducing a second, differently-shaped geographic operator, not a demonstrated correctness fix.

**Component 1 — Multifamily share:** WFRC Housing Unit Inventory (HUI), a parcel-level point dataset (`TYPE` = `multi_family` / `single_family`, `UNIT_COUNT`). Raw = HUI units whose point falls inside that hex's own polygon (point-in-polygon, no buffer).

```r
## Attainability: homes inside the hex, and the multifamily ones among them
hexes <- hexes |>
  left_join(
    hui |>
      st_transform(hex_crs) |>
      st_join(hexes["hex_id"], left = FALSE) |>
      st_drop_geometry() |>
      summarise(
        mf_units    = sum(UNIT_COUNT[TYPE == "multi_family"], na.rm = TRUE),
        total_units = sum(UNIT_COUNT, na.rm = TRUE),
        .by = hex_id
      ),
    join_by(hex_id)
  ) |>
  mutate(across(c(mf_units, total_units), \(x) coalesce(x, 0)))
```

- **Source:** WFRC HUI FeatureServer (`hui_for_web2_gdb/FeatureServer/1`), fetched with `fields = c("TYPE", "UNIT_COUNT")` and pre-filtered by `COUNTY` to the region, since it's a ~645k-record statewide dataset
- **Cache:** `_data/remote/demographics/hui.gpkg`
- **Coverage note:** HUI has no records for Cache County — hexes there receive `NA` once smoothing has pulled in every neighbor and still found nothing, consistent with the project's "no data ≠ zero" convention

**Component 2 — Renter affordability:** ACS `B25070` (gross rent as % of household income), tract level. `renter_under30` = sum of "<10%" through "25.0–29.9%" categories; `renter_total` = total renter HH − "not computed". Both counts are interpolated from tract polygons to hexes with `interpolate_pw()`, as for the Income Diversity brackets, weighted by households. Each hexagon carries its households at a single point, so all of its renters come from the one tract that holds that point. Its raw ratio is therefore always exactly that tract's ratio, even where the hexagon straddles two tracts. Values from different tracts mix only in the neighbor smoothing and in the sums for L8, L7 and L6.

```r
## Attainability: renters, and those who pay under 30% of their income on rent. The
## total leaves out B25070_011 ("Not computed"), as the Census Bureau does.
hexes <- hexes |>
  left_join(
    tract_rent |>
      st_transform(hex_crs) |>
      transmute(
        renter_under30 = B25070_002 + B25070_003 + B25070_004 + B25070_005 + B25070_006,
        renter_total   = B25070_001 - B25070_011
      ) |>
      interpolate_pw(
        to = hexes, to_id = "hex_id", extensive = TRUE,
        weights = hexes["hh_weight"], weight_column = "hh_weight", weight_placement = "surface"
      ) |>
      st_drop_geometry() |>
      select(hex_id, renter_under30, renter_total),
    join_by(hex_id)
  )
```

- **Table:** `B25070` — Gross Rent as a Percentage of Household Income in the Past 12 Months
- **Geography:** Census tract, 10-county WFRC/MAG study area
- **Vintage:** 2019–2023 ACS 5-year estimates, fetched directly via `tidycensus::get_acs()` — not Esri Living Atlas, per UTA/WFRC agreement, to keep the region's demographic pulls on one consistent data path
- **Cache:** `_data/remote/demographics/tract_renter_burden.gpkg`

**Index:**

```r
  # Attainability: half multifamily share, half renters with affordable rent
  mutate(
    attain_mf_share      = na_if(mf_units / total_units, NaN),
    attain_renter_afford = na_if(renter_under30 / renter_total, NaN),
    attainability_index  = (attain_mf_share + attain_renter_afford) / 2 * 100
  )
```

`NA` in either component propagates to `NA` for the index — no partial-credit averaging. Raw counts are computed on the hex geometry at L9, and L8, L7 and L6 sum them. The other inputs follow the same rule: at the coarser levels an amenity is present if any L9 hex inside has it, center coverage and transit distance are averages of the L9 hexes, and median income is their household-weighted average.

### 6. Distance to Transit

Nearest-neighbor distance (miles) from each hex centroid to a frequent UTA transit stop, neighbor-smoothed. Frequent = weekday median headway ≤ 15 minutes and average headway ≤ 20 minutes, or GTFS `route_type` 1 or 2 (heavy/commuter rail).

Distances are measured in UTM zone 12N (EPSG:26912), not in the hexagons' Web Mercator projection (EPSG:3857), which stretches distances in Utah by about 32%. Files generated before December 29, 2026 were measured in Web Mercator, so their distances are that much too long.

The average headway rule leaves out stops where a few buses come close together and then none for an hour. The smoothed distance averages only the neighbors that exist. Files generated before December 30, 2026 used the median alone, and counted missing neighbors as 0 miles, so their smoothed distances run low at the edge.

---

## Classification Breaks

Color classes for the web app are set per variable in `_app/src/lib/variables.ts`. They are fixed round numbers (for example 1,000 / 2,000 / 3,000 / 5,000 / 8,000 / 12,000 for density), so a color keeps its meaning when someone changes the neighbor weights. Plain counts, street connectivity and destination choices differ in scale between hexagon sizes, so they get their own classes at each size.

---

## Output Assembly

Four GDB layers are produced: `{gdb_name}_l9` (48,404 hexes), `_l8` (7,873), `_l7` (1,450) and `_l6` (323).

**Aggregation rule for L8, L7 and L6:** raw SE counts (`households`, `hhpop`, `residential_units`, `total_jobs`, and every job sector) are aggregated as a **plain sum of each cell's L9 children** — no neighbor weighting — so regional totals match exactly at every level (`se_counts` in `index.R`). The D variables, by contrast, are recomputed on each level's own grid rather than summed from L9.

Each layer contains all original SE columns (the raw counts above) plus:

| Column pattern | Description |
|---|---|
| `density_smoothed` / `_raw` | Homes + jobs / 1.8 per sq mi |
| `diversity_smoothed` / `_raw` | HH–job balance ratio 0–1 |
| `design_smoothed` / `_raw` | Street intersection score |
| `destinations_smoothed` / `_raw` | Composite destination score 0–1 |
| `destinations_center` / `destinations_center_raw` | WC center area-overlap score 0–1 |
| `destinations_health` / `destinations_health_raw` | Healthcare flag (smoothed / raw) |
| `destinations_school` / `destinations_school_raw` | High school flag |
| `destinations_grocery` / `destinations_grocery_raw` | Grocery flag |
| `destinations_cityhall` / `destinations_cityhall_raw` | City hall / county office flag |
| `destinations_park` / `destinations_park_raw` | Park flag |
| `destinations_ems` / `destinations_ems_raw` | EMS station flag |
| `demographics_smoothed` / `_raw` | Median HH income, $ |
| `income_diversity_smoothed` / `_raw` | Income Diversity Index, 0–1 |
| `transit_dist_smoothed` / `_raw` | Distance to frequent stop, miles |
| `attain_mf_share_smoothed` / `_raw` | Multifamily share of HUI units in the hex, 0–1 |
| `attain_renter_afford_smoothed` / `_raw` | Renter share paying <30% income on rent (B25070), 0–1 |
| `attainability_index_smoothed` / `_raw` | Rental Housing Attainability Index, 0–100 |
| `income_low`, `income_mid`, `income_high` | Households in each income group, not smoothed |
| `mf_units`, `total_units` | Multifamily and all units in the Housing Unit Inventory, not smoothed |
| `renter_under30`, `renter_total` | Renters paying under 30% of income, and all renters with a known share, not smoothed |

---

## Web App Data Export

Section 9 of `index.R` writes `_app/public/data/l9.bin`, `l8.bin`, `l7.bin` and `l6.bin`. Each is a gzip file with a short JSON header, the hexagon IDs, a place and county for each hexagon, and one 32-bit float column per **unblended** input: SE counts, raw D values, three income group counts, multifamily and total units, and renter counts.

The app blends the neighbors in the browser with the formulas in this document. `npm test` in `_app/` compares its default results with the `_smoothed` and `_raw` columns in `_output/wfrc_se_2025_rtp23.gpkg`.

---

## General Rules

- `sf::st_transform()` before every spatial operation
- `names()` inspection before every join — never assume field names
- One step per aspect, written as a pipe that starts at its source
- No custom functions unless the same logic is needed in several places
- Run `renv::snapshot()` after adding packages
