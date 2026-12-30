# SE 2025 Urban Form D Variables (H3)

Calculates six **D variables** — a standard framework for measuring urban form and its relationship to travel behavior — for the WFRC/MAG region using WFRC SE 2025 socioeconomic data. It is calculated at H3 level 9, then at levels 8, 7 and 6. Each variable is available at all four levels and as both a smoothed and a raw value. The Destinations variable additionally exposes seven sub-component columns (one per amenity type). The Demographics dimension includes two measures: median household income and the Income Diversity Index. A supplementary **Rental Housing Attainability Index**, developed by Cascadia Partners with WFRC and UTA, is also included alongside the six core variables.

The raw SE inputs (population, households, residential units, total jobs, and the full job-sector breakdown) are also carried straight through to the output and are explorable in the app alongside the calculated D variables. These plain counts are *not* smoothed — at the coarser levels each is simply the sum of its level-9 children (see [Coarser levels](#coarser-levels)).

## The two sites

The results can be explored on a map, the Urban Form Explorer. It is published in two places:

| Site | What it is | Updated by |
|---|---|---|
| [**Official**](https://wfrc.utah.gov/maps/what-d-hex/)<br/>wfrc.utah.gov/maps/what-d-hex | The released version. Share this one. | Merging `dev` into `main` |
| [**Development**](https://wfrcanalytics.github.io/GIS_SE2025_H3/)<br/>wfrcanalytics.github.io/GIS_SE2025_H3 | The next version, for review. It can change at any time, and search engines are asked not to list it. | Every push to `dev` |

Both show a Draft tag until the numbers have been checked. After that, only the development site keeps it. The [app README](_app/README.md) explains how to run and publish the app.

## Variables

| # | D Variable | Full Name | What it measures |
|---|-----------|-----------|-----------------|
| 1 | **Density** | Population + Employment Density | How intensely an area is used — residents and workers per square mile |
| 2 | **Diversity** | Land Use Mix | Balance between homes and jobs; high scores indicate mixed-use areas |
| 3 | **Design** | Street Network Design | How well-connected the street grid is; more intersections = more route choices |
| 4 | **Destinations** | Destination Accessibility | Proximity to activity centers and everyday amenities (composite + 7 sub-components) |
| 5 | **Demographics** | Socioeconomic Status | Median household income as an equity lens |
| 5b | **Income Diversity** | Income Diversity Index | Whether households from lower-, middle-, and higher-income groups all coexist; 0 = only one income group present, 1 = all three groups equally represented |
| 6 | **Distance to Transit** | Transit Access | Distance to the nearest frequent-service transit stop |
| 5c | **Rental Housing Attainability Index** | Rental Housing Attainability | Supplementary index blending multifamily housing supply and renter cost-burden relief; 0 = least attainable, 100 = most attainable |

The D-variable framework originates from Cervero & Kockelman (1997) and has been refined by Ewing & Cervero (2010). These six dimensions collectively describe the built environment features most strongly associated with mode choice and vehicle miles traveled.

## How it works

`index.R` measures everything once, on the smallest hexagons, and builds the rest from there.

```mermaid
flowchart TB
    subgraph sources["1 · Sources"]
        direction LR
        se["<b>Homes and jobs</b><br/>WFRC land use model<br/>and Utah travel model"]
        places["<b>Streets, centers,<br/>services and parks</b><br/>WFRC and UGRC"]
        census["<b>Income and rent</b><br/>Census Bureau"]
        hui["<b>Housing inventory</b><br/>WFRC"]
        gtfs["<b>Transit schedule</b><br/>UTA"]
    end

    small["<b>2 · Measure</b><br/>each input once, on the<br/>48,404 Small hexagons"]
    larger["<b>3 · Add up</b><br/>to Medium, Large<br/>and Super hexagons"]
    blend["<b>4 · Blend</b><br/>each input with<br/>its neighbors"]
    formulas["<b>5 · Calculate</b><br/>the six D variables<br/>at all four sizes"]

    files[("<b>GeoPackage and<br/>geodatabase</b>")]
    app(["<b>Urban Form Explorer</b><br/>blends in the browser, so<br/>anyone can set the weights"])

    se & places & census & hui & gtfs --> small
    small --> larger
    larger -- plain inputs --> app
    larger --> blend
    larger -- raw --> formulas
    blend -- smoothed --> formulas
    formulas --> files

    classDef source fill:#e3edf4,stroke:#1f5a8a,color:#10303e
    classDef step fill:#1f5a8a,stroke:#10303e,color:#ffffff
    classDef output fill:#17726f,stroke:#0c4a48,color:#ffffff
    class se,places,census,hui,gtfs source
    class small,larger,blend,formulas step
    class files,app output
    style sources fill:none,stroke:#7d98a8
```

Inputs are blended *before* the formulas run, so a hexagon with two homes never counts as much as one with two hundred.

## Methodology

### Why spatial smoothing?

Urban form characteristics describe the environment a person *experiences*, not the contents of an arbitrary polygon. A resident living near the edge of a hex cell is equally shaped by what lies in the neighboring cells — a park one block away is just as accessible whether or not it falls within the same hex boundary. Raw per-hex values capture only what lands strictly inside a ~0.04 sq mi footprint, which can produce sharp artificial discontinuities at cell boundaries and miss critical nearby features.

Neighbor-weighted smoothing (up to 3 H3 rings, roughly a 0.7-mile radius) provides a **place-based** perspective that reflects the built environment someone actually experiences from that location. It is applied to the *inputs* of each variable formula before the formula is evaluated, so the smoothed value remains conceptually meaningful (e.g., smoothed density is still persons + jobs per sq mi, not an average of density scores).

The center cell retains the largest weight (40%), so each hex's own character dominates the result — smoothing reduces edge artifacts without washing out local variation.

| Ring | Approximate radius | Default weight | Effect |
|------|--------------------|---------------|--------|
| 0 (self) | — | 0.40 | Anchors value to the cell itself |
| 1 | ~0.22 mi | 0.30 | Immediate neighbors |
| 2 | ~0.45 mi | 0.20 | Near surroundings |
| 3 | ~0.67 mi | 0.10 | Extended neighborhood |

Weights are configurable at the top of `index.R` and must sum to 1. For edge cells (on the boundary of the study area), each present neighbor still receives the same fixed per-cell weight (`ring_weight / max_ring_size`), but missing neighbors simply contribute nothing — their weight is not redistributed. This means edge cells have a total weight slightly below 1.0, which is intentional: it avoids over-inflating the influence of the few present neighbors just because the cell happens to sit at a boundary. Income and distance to transit are the exceptions: they are averages, so they are divided by the weight that is present.

The app's **Raw (Unsmoothed)** map panel shows each variable computed with no neighbor influence (center weight = 1.0), allowing direct comparison of the two representations.

### Areas outside the WF Model region

The WFRC SE 2025 gdb (the primary input, referred to here as the WF Model region) only covers the core MPO/TAZ footprint. Its SE values come from WFRC's **Real Estate Market Model (REMM)**, a parcel-level land-use model. Box Elder, Tooele, Morgan, Cache, Summit, and Wasatch counties fall outside that footprint, so for these areas the H3 grid is expanded and populated from a second, independent source — real **USTM SE 2025 TAZ-level data** (`_data/ustm_20260805/`), the Utah Statewide Travel Demand Model's own socioeconomic forecast — rather than being left blank. Because USTM is TAZ-level, not parcel-level, its SE values are spatially interpolated onto hexes rather than read directly the way REMM values are for the WF Model region; everything downstream (D variable formulas, smoothing, aggregation to coarser levels) is otherwise identical between the two sources.

- New L9 hexes are created only within each county's **Census Designated Places** (cities, towns, and CDPs from the [CensusPlaces2020](https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/CensusPlaces2020/FeatureServer/0) layer) — not the full county, since e.g. Tooele alone would add ~168k hexes of empty desert. Each place is assigned to whichever of the six counties its centroid falls within (matched by county FIPS), and only hexes inside that county's places are added.
- Each new hex's raw SE columns (`households`, `hhpop`, `total_jobs`, the job-sector breakdown, `residential_units`) are filled by area-weighted apportionment: for every TAZ–hex overlap piece, `contribution = TAZ_value × (overlap_area / TAZ_area)`, summed per hex. This assumes SE is spread evenly within each TAZ.
- `residential_units` for these hexes is `TOTHH` plus secondary/vacation housing units (`USTM_SF` + `USTM_MF`) where the source file provides them. `USTM_RV` is excluded — RV spaces aren't housing units.
- Design, Destinations, and Demographics don't depend on the SE gdb, so they were already computed for these hexes; this expansion specifically unblocks **Density** and **Diversity**, which do.
- A hex with zero TAZ overlap even after expansion (e.g. a sliver right at a boundary edge) falls back to 2020 Census block household counts as an income-interpolation weight, but its `households`/Density/Diversity values remain `NA`.

### Coarser levels

| H3 level | Name in the app | Each covers | Default weights |
|---|---|---|---|
| 9 | Small | 0.04 sq mi | 40 / 30 / 20 / 10 |
| 8 | Medium | 0.30 sq mi | 50 / 50 |
| 7 | Large | 2.1 sq mi | 100 (no neighbors) |
| 6 | Super | 15 sq mi | 100 (no neighbors) |

Two different aggregation rules apply when moving from level 9 to a coarser level:

- **Raw SE counts** (population, households, residential units, jobs and every job sector) are aggregated as a **plain sum of each cell's L9 children**. There is no neighbor weighting — a cell's population is exactly the population of its children, so regional totals are identical at every level.
- **D variables and their intermediaries** are *not* summed. The coarser hexes are built first, then each D variable is recomputed on that grid with the same formulas used at L9 (using that level's ring weights and hex area). This keeps each score conceptually meaningful at its own resolution rather than averaging L9 scores.
- **Inputs for the coarser levels all come from the L9 hexagons inside them** (street scores from the L8 source layer). Counts and street scores are summed. An amenity is present if any L9 hex inside has it. Center coverage is averaged over the full area, transit distance is the plain average of the L9 hexes inside, and income is their average weighted by households. Scores such as Diversity are then calculated once from those totals.

Density divides by the full hexagon area. Coarser hexagons at the edge reach past the data, so their density runs low. About half of residents live in a level 6 hexagon that is not fully covered, so treat level 6 as a regional overview.

---

### 1. Density — Population + Employment Density

**What it captures:** The combined intensity of residential and employment activity. Higher density generally supports more frequent transit, walkable retail, and efficient land use. Jobs are converted to a household-equivalent (1.8 jobs per household) so the two dimensions are commensurable.

```
density = (smoothed_residential_units + smoothed_total_jobs / 1.8) / hex_area
```

Box Elder, Tooele, Morgan, Cache, Summit, and Wasatch counties are covered via real USTM SE 2025 TAZ data, restricted to Census Designated Places — see [Areas outside the WF Model region](#areas-outside-the-wf-model-region).

---

### 2. Diversity — Land Use Mix

**What it captures:** Whether homes and jobs co-exist in the same area. A score of 1.0 means jobs and households are in perfect balance; scores near 0 indicate either a pure residential suburb or a pure employment district. Mixed land uses shorten trips, support midday walkability, and make transit more viable in both peak directions.

```
hw        = smoothed_households × 1.8
diversity = min(hw, smoothed_jobs) / max(hw, smoothed_jobs)
```

`NA` only where both households and jobs are zero (genuinely undeveloped — division by zero). Pure residential areas (jobs = 0) correctly score 0, as do pure employment districts (households = 0).

---

### 3. Design — Street Network Design

**What it captures:** How well-connected the street network is. A dense grid with frequent intersections gives travelers more route choices, reduces out-of-direction travel, and creates a more walkable, bikeable environment. Dead-ends and cul-de-sac networks score low.

Street intersection score (`IntScore`) from the WFRC Street Intersection Density 2025 layer is joined to H3 hexes and neighbor-smoothed. Scores are awarded per intersection:

| Intersection type | Points | Rationale |
|---|---|---|
| 4-way (or higher) | 1.0 | Provides ≥ 2 additional route choices beyond going straight |
| 3-way (T-intersection) | 0.5 | Provides 1 additional route choice |

Scores are summed to the L8 hex, distributed equally among each hex's 7 L9 children, then neighbor-smoothed.

---

### 4. Destinations — Destination Accessibility

**What it captures:** Whether an area is *near* places people need to reach. Proximity to activity centers and everyday amenities reduces trip distances, supports walking for errands, and makes transit more attractive. Combines two components:

- **Wasatch Choice Center score (60%)** — area-weighted overlap with WC centers, weighted by center type (Metropolitan Center = 1.0 down to Special/Industrial = 0.0). Capped at 1.0. Center type weights are a table at the top of `index.R` and can be freely edited.
  - [WC Centers and Regional Land Uses](https://services1.arcgis.com/taguadKoI1XFwivx/ArcGIS/rest/services/WCV_Centers_and_Regional_Land_Uses/FeatureServer/0) — WFRC ArcGIS REST

- **Amenity presence score (40%)** — mean of six binary flags (1 if ≥1 qualifying feature intersects the hex, 0 otherwise):
  - Healthcare: [Licensed Health Care Facilities](https://services1.arcgis.com/99lidPhWCzftIe9K/ArcGIS/rest/services/LicensedHealthCareFacilities/FeatureServer/0) — AGRC. Excluded types (clearly non-destination): Assisted Living Facility Type I & II, Home Health Agency, Hospice, Birthing Center, Abortion Clinic. All other license types — including clinics, hospitals, urgent care, mammography, personal care agencies, and specialty providers — are included.
  - High school: [Schools Pre-K to 12](https://services1.arcgis.com/99lidPhWCzftIe9K/ArcGIS/rest/services/Schools_PreKto12/FeatureServer/0) — AGRC (filtered to `SchoolLevel LIKE '%high%'`)
  - Grocery store: [Utah Grocery and Food Stores](https://services1.arcgis.com/taguadKoI1XFwivx/arcgis/rest/services/UtahGroceryAndFoodStores_DAF/FeatureServer/0) — WFRC (`TYPE IN ('Grocery Store', 'Specialty Grocery', 'Supermarket')`)
  - City hall / county office: [Community Services](https://services1.arcgis.com/taguadKoI1XFwivx/arcgis/rest/services/CommunityServices_gdb/FeatureServer/0) — WFRC (`Facility LIKE '%City Hall%' OR Facility LIKE '%County Office%'`)
  - Park: [Utah Parks Local](https://services1.arcgis.com/99lidPhWCzftIe9K/ArcGIS/rest/services/UtahParksLocal/FeatureServer/0) — AGRC · [Access to Parks](https://services1.arcgis.com/taguadKoI1XFwivx/arcgis/rest/services/AccessToParks_082024_gdb/FeatureServer/2) — WFRC (union of both layers)
  - Emergency Medical Services: [Emergency Medical Services](https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/EmergencyMedicalServices/FeatureServer/0) — AGRC. Prison and military-base stations excluded (`NAME NOT LIKE '%PRISON%' AND NAME NOT LIKE '%-DOD'`).

```
amenity_score    = (healthcare + highschool + grocery + cityhall + park + ems) / 6
destinations     = 0.6 × center_coverage + 0.4 × amenity_score
```

Each amenity component is also smoothed independently and stored as a separate column (see [Output columns](#output-columns)) to support per-amenity analysis.

All source-level filters are applied as SQL `WHERE` clauses at read time — the cached `.gpkg` files always contain the full unfiltered dataset, so filters can be adjusted without re-downloading.

---

### 5. Demographics — Socioeconomic Status

**What it captures:** Median household income as an equity lens. Lower-income households tend to depend more heavily on transit and active transportation, so this variable helps identify where built environment improvements would have the greatest equity benefit. It also contextualizes how the other D variables should be interpreted for a given community.

**ACS variable:** `B19013_001` — Median Household Income in the Past 12 Months (in inflation-adjusted dollars), 2019–2023 ACS 5-year estimates, block-group geography.

ACS 5-year median household income is interpolated from block-group polygons to H3 hexes using `tidycensus::interpolate_pw()`, with SE 2025 estimated household counts (from the same pipeline) as the areal weight. Using SE households keeps the interpolation internally consistent — a hex with more estimated households pulls more of an overlapping block group's income signal. Only populated hexes (`households > 0`) receive a raw value. Result is neighbor-smoothed. The blend averages only the hexes that have an income, so a hex without its own figure is filled from its neighbors, and it is blank only when none of them has one. Files generated before December 29, 2026 counted missing incomes as $0, so their smoothed values run low next to empty land.

> **Note:** Interpolating median incomes via weighted averaging is a known statistical approximation (averaging medians is not strictly correct). Flagged for future revision.

---

### 5b. Income Diversity Index

**What it captures:** Whether households from lower-, middle-, and higher-income groups all coexist within the same neighborhood. A high score means the area has a genuine mix — people at very different income levels can all find housing there. A low score means one income group dominates, whether the neighborhood is uniformly high-income or uniformly low-income.

This framing deliberately avoids treating high median income as "bad." A wealthy neighborhood where every household earns similarly scores *low* here — not because incomes are high, but because there is no mix. The path to a better score is creating places with housing accessible across a range of incomes, not reducing anyone's income.

Reported as part of the Demographics dimension. The column is named `income_diversity` throughout.

#### How the score works

Rather than measuring spread across all 16 individual ACS income brackets (which produces scores that cluster near the top and are hard to interpret), the index groups households into **three income tiers** defined by the actual regional income distribution:

| Tier | Income range | How defined |
|------|-------------|-------------|
| **Lower** | Less than $60,000/yr | Roughly the bottom third of regional households |
| **Middle** | $60,000 – $124,999/yr | Roughly the middle third of regional households |
| **Higher** | $125,000+/yr | Roughly the top third of regional households |

These boundaries come from the data itself: the ACS household counts for the entire WFRC/MAG region are added up, and the lines are drawn where the cumulative total crosses one-third and two-thirds. This means each tier represents roughly the same number of households region-wide, and the boundaries reflect local economic reality rather than an arbitrary national threshold.

The score then asks: **does this neighborhood have representation from all three groups?**

```
score = min(lower_share, middle_share, higher_share)
      / max(lower_share, middle_share, higher_share)
```

- **Score = 1.0** — all three groups are equally represented. The region as a whole scores about 0.77, because its own groups are not exactly equal.
- **Score = 0.5** — the smallest group has about half the share of the largest group. Some mix, but one tier dominates.
- **Score = 0** — at least one group is entirely absent. The neighborhood is the exclusive domain of one or two income groups.

| Score | What it means in plain language |
|---|---|
| **1.0** | Lower-, middle-, and higher-income households are equally represented |
| **0.5** | A reasonable mix, but one income tier has roughly twice the share of another |
| **0** | One income group is completely absent — no housing accessible to them |

**What makes this different from median income:** Median income tells you *where* a neighborhood sits on the income ladder — high or low. This score tells you *how wide a range* is represented. A high-income area can still score near 1.0 if it has genuine income diversity, and a moderate-income area can score near 0 if all households earn nearly the same amount.

#### ACS data source

**Table:** `B19001` — Household Income in the Past 12 Months (in inflation-adjusted dollars)  
**Geography:** Block group, state of Utah (10-county WFRC/MAG study area)  
**Vintage:** 2019–2023 ACS 5-year estimates  
**Brackets used:** All 16 (`B19001_002` through `B19001_017`, from "Less than $10,000" to "$200,000 or more")  
**Cache:** `_data/remote/demographics/bg_income_dist.gpkg`

The 16 ACS brackets are narrower at lower incomes (every $5,000) and wider at higher incomes (up to $50,000 wide). This is why the Lower tier spans more individual ACS brackets than Middle or Higher — the tier boundaries are drawn on household counts, not on bracket counts.

Limits can only fall between brackets, so the tiers are close to thirds but not equal: about 28%, 36% and 36% of households in the 2019–2023 data. No other pair of limits comes closer.

#### Changing the tier boundaries

Tier boundaries are controlled by `income_group_floors_k` at the top of `index.R`:

- **`NULL`** (default) — boundaries are derived automatically from the data as described above. They will update naturally if the ACS vintage changes.
- **`c(middle, higher)`** — where the Middle and Higher tiers start, in thousands of dollars, such as `c(60, 125)`. Use this for an Area Median Income definition.

#### Smoothing approach

Follows the project's standard principle of smoothing **inputs before applying the formula**:

1. Add up the 16 B19001 brackets into the three tiers for each block group, then carry the three counts over to the L9 hexes via `tidycensus::interpolate_pw()`, using SE 2025 household counts as the weights.
2. For **L8, L7 and L6**: sum the three counts over the L9 hexes inside.
3. For the **smoothed** value: blend each count with its neighbors, then calculate the score. This reflects the income mix of the surrounding neighborhood, not just an average of neighboring scores.
4. For the **raw** value: calculate the score from the hexagon's own counts.

Hexes with no households receive `NA`.

---

### 5c. Rental Housing Attainability Index

**What it captures:** A supplementary, policy-actionable lens on transit-supportive housing, developed by Cascadia Partners with WFRC and UTA (Sep 2026). It sits alongside Demographics/Income Diversity rather than replacing them — areas with more multifamily housing supply and less renter cost burden score higher, pointing at concrete levers (zoning reform, deed-restricted subsidy) rather than household demographics.

Two equal-weight components, averaged and scaled to 0–100:

- **Multifamily share** — share of WFRC Housing Unit Inventory (HUI) units in the hex that are multifamily (point-in-hex count, no buffer).
- **Renter affordability** — share of renter households paying less than 30% of income on gross rent (ACS `B25070`), interpolated from tract polygons to hexes.

```
attainability_index = (attain_mf_share + attain_renter_afford) / 2 * 100
```

Both components follow the project's standard smoothing principle: compute a hex-level raw count, neighbor-smooth the counts, *then* divide to get the ratio — the same approach used for Income Diversity's bin smoothing. `NA` in either component propagates to `NA` for the index. L9 computes the raw counts; the coarser levels sum them. See [D_VARIABLE_CALCULATIONS.md](D_VARIABLE_CALCULATIONS.md#5c-rental-housing-attainability-index) for the full formula, data sources, and the buffer-vs-point-in-hex methodology note.

---

### 6. Distance to Transit — Transit Access

**What it captures:** How accessible transit is on foot from a given location. Only **frequent** service is measured — infrequent buses running every hour are not a genuine travel alternative for most trips. Shorter distances indicate that transit is a viable option for daily travel.

Nearest-neighbor distance (miles) from each hex centroid to a frequent UTA transit stop, neighbor-smoothed. A stop is classified as frequent if its weekday median headway is ≤ 15 minutes and its average headway is ≤ 20 minutes, or if it serves commuter or heavy rail (GTFS `route_type` 1 or 2). Distances are straight lines measured in UTM zone 12N; files generated before December 29, 2026 used Web Mercator and run about 32% too long.

---

## Configuration

All tunable parameters are at the top of `index.R`:

```r
jobs_per_household <- 1.8

sizes <- tribble(         # Area and ring weights of each size (weights must sum to 1)
  ~level, ~res, ~hex_area_sqmi, ~ring0, ~ring1, ~ring2, ~ring3,
  "l9",     9L,         0.0433,    0.4,    0.3,    0.2,    0.1,
  "l8",     8L,         0.3031,    0.5,    0.5,    0.0,    0.0,
  "l7",     7L,         2.1195,    1.0,    0.0,    0.0,    0.0,
  "l6",     6L,        14.8340,    1.0,    0.0,    0.0,    0.0
)

center_weights <- tribble( # Edit freely to add, remove or reclassify center types
  ~CenterType,           ~tier_weight,
  "Metropolitan Center",          1.0,
  "Urban Center",                 0.8,
  ...
)

income_group_floors_k <- NULL   # or c(60, 125) for fixed income limits
```

## Data sources

| Source | ACS/API variable | Fetch method | Cache location |
|--------|-----------------|-------------|----------------|
| WFRC SE 2025 (input, REMM parcel-level) | — | Local GDB zip | `_data/wfrc_se_2025_rtp23.gdb.zip` |
| USTM SE 2025 TAZ data (WF Model region expansion) | — | Local CSV + TAZ shapefile | `_data/ustm_20260805/` |
| Census Designated Places (expansion area boundaries) | — | ArcGIS REST | `_data/remote/boundaries/census_places.gpkg` |
| Street intersection density | — | ArcGIS REST | `_data/remote/design/` |
| WC Centers & Land Uses | — | ArcGIS REST | `_data/remote/destinations/` |
| Healthcare facilities | — | ArcGIS REST | `_data/remote/destinations/health_care.gpkg` |
| Schools (PreK–12) | — | ArcGIS REST | `_data/remote/destinations/schools.gpkg` |
| Grocery & food stores | — | ArcGIS REST | `_data/remote/destinations/grocery_stores.gpkg` |
| Community services (city halls) | — | ArcGIS REST | `_data/remote/destinations/city_halls.gpkg` |
| Parks (local + WFRC) | — | ArcGIS REST | `_data/remote/destinations/` |
| Emergency Medical Services | — | ArcGIS REST | `_data/remote/destinations/ems_stations.gpkg` |
| ACS median HH income | `B19013_001` | tidycensus | `_data/remote/demographics/bg_income.gpkg` |
| ACS income distribution (16 brackets) | `B19001_002`–`B19001_017` | tidycensus | `_data/remote/demographics/bg_income_dist.gpkg` |
| 2020 Census HH weights | `H1_002N` | tidycensus | `_data/remote/demographics/blocks_2020_hh.gpkg` |
| WFRC Housing Unit Inventory (multifamily share) | — | ArcGIS REST | `_data/remote/demographics/hui.gpkg` |
| ACS renter cost burden (tract) | `B25070` | tidycensus | `_data/remote/demographics/tract_renter_burden.gpkg` |
| UTA GTFS | — | download.file | `_data/remote/transit/` |
| Utah county boundaries | — | tigris | `_data/remote/boundaries/` |

Remote data is fetched once and cached locally as `.gpkg` files (full, unfiltered). SQL `WHERE` filters are applied at read time on each run. To change a filter, edit the `where` column of the `remote_layers` table and re-run `index.R` — no re-download required.

## Project structure

```
_data/
  wfrc_se_2025_rtp23.gdb.zip     # Input SE data
  ustm_20260805/                  # USTM SE 2025 TAZ data + shapefile (WF Model region expansion)
  remote/                         # Auto-created remote data cache
_output/
  wfrc_se_2025_rtp23.gdb.zip     # Output with D variable columns appended
_app/                              # Urban Form Explorer, the public web map (Svelte + MapLibre)
index.R                            # Main pipeline script
compare_income_methods.R           # Diagnostic: compares two income interpolation methods
D_VARIABLE_CALCULATIONS.md        # Detailed methodology specification
renv.lock                          # Locked package versions
```

## Setup

```r
renv::restore()
```

A Census API key is required for `tidycensus`. Set it once with:

```r
tidycensus::census_api_key("YOUR_KEY", install = TRUE)
```

## Running

Open the project and source `index.R` (RStudio, Positron, or `Rscript index.R` from a terminal). The script will:

1. Fetch and cache all remote data (first run only — subsequent runs load from cache)
2. Calculate all six D variables, seven Destinations sub-components, Income Diversity Index, and the Rental Housing Attainability Index at H3 levels 9, 8, 7 and 6
3. Export `_output/wfrc_se_2025_rtp23.gdb.zip` with all original SE columns (summed from L9 children at the coarser levels) plus D variable columns
4. Export unblended values for the web app (`_app/public/data/l9.bin`, `l8.bin`, `l7.bin`, `l6.bin`). The app blends the neighbors itself, so people can change the weights. See [`_app/README.md`](_app/README.md)

## Output columns

The GDB contains four layers, one per H3 level — `{gdb_name}_l9`, `_l8`, `_l7` and `_l6` — each with all original SE columns (see [Raw SE columns](#raw-se-columns)) plus the D variable columns below. Smoothed and raw versions end in `_smoothed` and `_raw`. The exception is the seven destination parts, whose smoothed columns have no suffix.

### Core D variables

| Column | Type | Description |
|--------|------|-------------|
| `density_smoothed` | numeric | Homes + jobs / 1.8 per sq mi (neighbor-smoothed) |
| `density_raw` | numeric | Homes + jobs / 1.8 per sq mi (hex only, no smoothing) |
| `diversity_smoothed` | numeric | HH–job balance ratio 0–1 (smoothed) |
| `diversity_raw` | numeric | HH–job balance ratio 0–1 (raw) |
| `design_smoothed` | numeric | Intersection score — IntScore (smoothed) |
| `design_raw` | numeric | Intersection score — IntScore (raw) |
| `destinations_smoothed` | numeric | WC center + amenity composite 0–1 (smoothed) |
| `destinations_raw` | numeric | WC center + amenity composite 0–1 (raw) |
| `demographics_smoothed` | numeric | Estimated median HH income, $ (smoothed) |
| `demographics_raw` | numeric | Estimated median HH income, $ (raw) |
| `income_diversity_smoothed` | numeric | Income Diversity Index 0–1 (smoothed) |
| `income_diversity_raw` | numeric | Income Diversity Index 0–1 (raw) |
| `transit_dist_smoothed` | numeric | Distance to nearest frequent stop, miles (smoothed) |
| `transit_dist_raw` | numeric | Distance to nearest frequent stop, miles (raw) |
| `attain_mf_share_smoothed` | numeric | Multifamily share of HUI units in the hex, 0–1 (smoothed) |
| `attain_mf_share_raw` | numeric | Multifamily share of HUI units in the hex, 0–1 (raw) |
| `attain_renter_afford_smoothed` | numeric | Renter share paying <30% income on rent (B25070), 0–1 (smoothed) |
| `attain_renter_afford_raw` | numeric | Renter share paying <30% income on rent (B25070), 0–1 (raw) |
| `attainability_index_smoothed` | numeric | Rental Housing Attainability Index, 0–100 (smoothed) |
| `attainability_index_raw` | numeric | Rental Housing Attainability Index, 0–100 (raw) |

### Destinations sub-components

Each amenity is also stored as its own smoothed + raw column pair for per-amenity drill-down.

| Column | Type | Description |
|--------|------|-------------|
| `destinations_center` | numeric | WC center area-overlap score 0–1 (smoothed) |
| `destinations_center_raw` | numeric | WC center area-overlap score 0–1 (raw) |
| `destinations_health` | numeric | Healthcare presence flag 0/1 (smoothed) |
| `destinations_health_raw` | numeric | Healthcare presence flag 0/1 (raw) |
| `destinations_school` | numeric | High school presence flag 0/1 (smoothed) |
| `destinations_school_raw` | numeric | High school presence flag 0/1 (raw) |
| `destinations_grocery` | numeric | Grocery store presence flag 0/1 (smoothed) |
| `destinations_grocery_raw` | numeric | Grocery store presence flag 0/1 (raw) |
| `destinations_cityhall` | numeric | City hall / county office presence flag 0/1 (smoothed) |
| `destinations_cityhall_raw` | numeric | City hall / county office presence flag 0/1 (raw) |
| `destinations_park` | numeric | Park presence flag 0/1 (smoothed) |
| `destinations_park_raw` | numeric | Park presence flag 0/1 (raw) |
| `destinations_ems` | numeric | EMS station presence flag 0/1 (smoothed) |
| `destinations_ems_raw` | numeric | EMS station presence flag 0/1 (raw) |

### Counts behind the shares

The Income Diversity Index and the Attainability Index are ratios of these counts. They are plain values for each hexagon, not smoothed, so both measures can be recalculated with other neighbor weights: blend the counts first, then divide.

| Column | Type | Description |
|--------|------|-------------|
| `income_low` / `income_mid` / `income_high` | numeric | Households in the lower, middle and higher income tier |
| `mf_units` | numeric | Multifamily units in the Housing Unit Inventory |
| `total_units` | numeric | All units in the Housing Unit Inventory (a separate source from `residential_units`) |
| `renter_under30` | numeric | Renter households paying under 30% of income on rent |
| `renter_total` | numeric | Renter households whose rent share is known |

### Raw SE columns

The original SE inputs are passed through unchanged at L9 and summed from the L9 children at coarser levels (see [Coarser levels](#coarser-levels)). They are single counts — there is no smoothed/raw distinction — and are explorable in the app under the **Socioeconomic**, **Jobs (Summary)**, and **Jobs by Sector** groups.

| Column | Type | Description |
|--------|------|-------------|
| `hhpop` | numeric | Household population (people) |
| `households` | numeric | Total households |
| `residential_units` | numeric | Residential dwelling units |
| `total_jobs` | numeric | Total employment (all sectors) |
| `industrial_jobs` | numeric | Industrial jobs (3-class summary) |
| `retail_jobs` | numeric | Retail jobs (3-class summary) |
| `office_jobs` | numeric | Office jobs (3-class summary) |
| `jobs_accom_food` | numeric | Accommodation & food services jobs |
| `jobs_gov_edu` | numeric | Government & education jobs |
| `jobs_health` | numeric | Health care jobs |
| `jobs_manuf` | numeric | Manufacturing jobs |
| `jobs_office` | numeric | Office jobs (detailed sector) |
| `jobs_other` | numeric | Other jobs |
| `jobs_retail` | numeric | Retail jobs (detailed sector) |
| `jobs_wholesale` | numeric | Wholesale trade jobs |
