# Computes the six urban-form D variables (Density, Diversity, Design,
# Destinations, Demographics, Distance to Transit) for the WFRC/MAG region
# at H3 levels 9, 8, 7 and 6. Full methodology: D_VARIABLE_CALCULATIONS.md.
#
# Flow:
#   1. Download and cache the remote data
#   2. Build the L9 hex grid, with travel model data for the added counties
#   3. Measure every input once, on the L9 hexes
#   4. Aggregate the inputs to L8, L7 and L6
#   5. Blend each input with its neighbors
#   6. Calculate the D variables from the plain and the blended inputs
#   7. Look at the results
#   8. Export the gdb and the gpkg
#   9. Export the web app data
#
# Main tables: `hexes` holds the inputs, `results` holds the published variables.

library(dplyr)
library(ggplot2)
library(purrr)
library(readr)
library(stringr)
library(tidyr)

library(h3o)
library(mapgl)
library(sf)
library(tidycensus)

options(tigris_use_cache = TRUE)

# Parameters -------------------------------------------------------------------

gdb_name           <- "wfrc_se_2025_rtp23"
jobs_per_household <- 1.8  # Jobs-to-Household ratio for WFRC/MAG region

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

stopifnot(
  "Ring weights must add up to 1 at every level" =
    all(near(summarise(ring_weights, total = sum(ring_weight), .by = level)$total, 1))
)

# Edit rows to add, remove, or reclassify center types for the Destinations score
center_weights <- tribble(
  ~CenterType,           ~tier_weight,
  "Metropolitan Center",          1.0,
  "Urban Center",                 0.8,
  "City Center",                  0.6,
  "Neighborhood Center",          0.4,
  "Employment District",          0.2,
  "Retail District",              0.2,
  "Education District",           0.2,
  "Special District",             0.0,
  "Industrial District",          0.0
)

# The 16 household income brackets of ACS table B19001, and where each one starts
income_brackets <- tibble(
  bracket = str_c("B19001_", str_pad(2:17, 3, pad = "0")),
  floor_k = c(0, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 75, 100, 125, 150, 200)
)

# Where the middle and the higher income group start, in thousands of dollars, for
# example c(60, 125). NULL splits the region's households into rough
# thirds, so new Census data can move the limits. The app names them in
# _app/src/lib/income.ts, and its tests fail when the two do not match.
income_group_floors_k <- NULL

acs_counties <- c("Box Elder", "Davis", "Weber", "Salt Lake", "Utah",
                  "Tooele", "Morgan", "Summit", "Wasatch", "Cache")

# Counties to add to the hex grid, each scoped to that county's Census Places
# rather than the full county (Tooele alone would add ~168k L9 hexes of empty
# desert). `path` is a real USTM SE 2025 file.
#
# Box Elder has two sources: its TAZs mix old-style CO_TAZIDs (USTM-only,
# SE_BOXELDER_2025.csv) with new-style ones (WFRC-modeled, the
# FiscallyConstrained extract). Only TAZs that overlap Box Elder's hexes are
# used, so listing both is safe.
added_counties <- tribble(
  ~county,     ~fips, ~path,                                               ~co_name,
  "Box Elder", "003", "03_BoxElder/SE_BOXELDER_2025.csv",                  NA,
  "Box Elder", "003", "00_WF/2_WFRC/FiscallyConstrained/SE_2025.csv",      "BOX ELDER",
  "Tooele",    "045", "45_Tooele/SE_TOOELE_2025.csv",                      NA,
  "Morgan",    "029", "29_Morgan/SE_MORGAN_2025.csv",                      NA,
  "Cache",     "005", "05_Cache/SE_CACHE_2025.csv",                        NA,
  "Summit",    "043", "43_Summit/SE_SUMMIT_2025.csv",                      NA,
  "Wasatch",   "051", "51_Wasatch/SE_WASATCH_2025.csv",                    NA
)

# Our name for each USTM SE column
ustm_fields <- c(
  households = "TOTHH", hhpop = "HHPOP", total_jobs = "TOTEMP",
  industrial_jobs = "INDEMP", retail_jobs = "RETEMP", office_jobs = "OTHEMP",
  jobs_retail = "RETL", jobs_accom_food = "FOOD", jobs_manuf = "MANU",
  jobs_wholesale = "WSLE", jobs_office = "OFFI", jobs_gov_edu = "GVED",
  jobs_health = "HLTH", jobs_other = "OTHR"
)

se_counts <- c(
  "households", "hhpop", "residential_units", "total_jobs",
  "industrial_jobs", "retail_jobs", "office_jobs",
  "jobs_accom_food", "jobs_gov_edu", "jobs_health", "jobs_manuf",
  "jobs_office", "jobs_other", "jobs_retail", "jobs_wholesale"
)

# The hexagons are in Web Mercator, which stretches distances in Utah by about
# 32%, so anything measured in miles is measured in UTM zone 12N instead.
distance_crs <- 26912L

# 1. Remote Data ---------------------------------------------------------------

root        <- here::here()
remote_dir  <- file.path(root, "_data", "remote")
output_dir  <- file.path(root, "_output")
app_dir     <- file.path(root, "_app", "public", "data")
file.path(remote_dir, c("boundaries", "demographics", "design", "destinations", "transit")) |>
  c(output_dir, app_dir) |>
  walk(\(folder) dir.create(folder, recursive = TRUE, showWarnings = FALSE))

# ArcGIS layers. Each is downloaded whole, once. `where` filters it as it is read,
# so a filter can change without another download.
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

remote_layers |>
  filter(!file.exists(path)) |>
  select(url, path) |>
  pwalk(\(url, path) {
    arcgislayers::arc_select(arcgislayers::arc_open(url), crs = st_crs(4326L)) |>
      write_sf(path, driver = "GPKG")
  })

remote <- remote_layers |>
  select(path, where) |>
  pmap(\(path, where) {
    read_sf(path, query = sprintf('SELECT * FROM "%s" WHERE %s', st_layers(path)$name[1], coalesce(where, "1 = 1")))
  }) |>
  set_names(remote_layers$name)

# ACS 2019-2023: median household income by block group
bg_income_path <- file.path(remote_dir, "demographics/bg_income.gpkg")
if (!file.exists(bg_income_path)) {
  get_acs(
    geography = "block group", variables = "B19013_001",
    state = "UT", county = acs_counties, year = 2023, geometry = TRUE
  ) |>
    write_sf(bg_income_path)
}
bg_income <- read_sf(bg_income_path)

# ACS 2019-2023: households by income bracket, by block group
bg_income_dist_path <- file.path(remote_dir, "demographics/bg_income_dist.gpkg")
if (!file.exists(bg_income_dist_path)) {
  get_acs(
    geography = "block group", variables = c("B19001_001", income_brackets$bracket),
    state = "UT", county = acs_counties, year = 2023, output = "wide", geometry = TRUE
  ) |>
    select(GEOID, ends_with("E"), geometry) |>
    rename_with(\(x) str_remove(x, "E$"), ends_with("E")) |>
    write_sf(bg_income_dist_path)
}
bg_income_dist <- read_sf(bg_income_dist_path)

# ACS 2019-2023: gross rent as a share of income, by tract
tract_rent_path <- file.path(remote_dir, "demographics/tract_renter_burden.gpkg")
if (!file.exists(tract_rent_path)) {
  get_acs(
    geography = "tract", variables = c("B25070_001", str_c("B25070_00", 2:6), "B25070_011"),
    state = "UT", county = acs_counties, year = 2023, output = "wide", geometry = TRUE
  ) |>
    select(GEOID, ends_with("E"), geometry) |>
    rename_with(\(x) str_remove(x, "E$"), ends_with("E")) |>
    write_sf(tract_rent_path)
}
tract_rent <- read_sf(tract_rent_path)

# 2020 Census: occupied homes by block
blocks_path <- file.path(remote_dir, "demographics/blocks_2020_hh.gpkg")
if (!file.exists(blocks_path)) {
  get_decennial(
    geography = "block", variables = "H1_002N",
    state = "UT", county = acs_counties, year = 2020, geometry = TRUE
  ) |>
    write_sf(blocks_path)
}
blocks <- read_sf(blocks_path)

# WFRC Housing Unit Inventory: ~645k points, so only two fields are downloaded
hui_path <- file.path(remote_dir, "demographics/hui.gpkg")
if (!file.exists(hui_path)) {
  arcgislayers::arc_open("https://services1.arcgis.com/taguadKoI1XFwivx/ArcGIS/rest/services/hui_for_web2_gdb/FeatureServer/1") |>
    arcgislayers::arc_select(
      fields = c("TYPE", "UNIT_COUNT"),
      where  = "COUNTY IN ('Box Elder (MPO Area)', 'Davis', 'Morgan', 'Salt Lake', 'Summit', 'Tooele', 'Utah', 'Wasatch', 'Weber')",
      crs    = st_crs(4326L)
    ) |>
    write_sf(hui_path)
}
hui <- read_sf(hui_path)

# UTA schedule (GTFS)
gtfs_zip <- file.path(remote_dir, "transit/GTFS.zip")
gtfs_dir <- file.path(remote_dir, "transit/gtfs")
if (!file.exists(gtfs_zip)) download.file("https://gtfsfeed.rideuta.com/GTFS.zip", gtfs_zip, mode = "wb")
if (!dir.exists(gtfs_dir)) unzip(gtfs_zip, exdir = gtfs_dir)

counties_path <- file.path(remote_dir, "boundaries/utah_counties.gpkg")
if (!file.exists(counties_path)) {
  tigris::counties(state = "UT", cb = TRUE, year = 2022) |> write_sf(counties_path)
}
utah_counties <- read_sf(counties_path)

# 2. Build the L9 Hex Grid -----------------------------------------------------
# `hexes` has one row per hexagon. Every step below adds one aspect to it.

## Start with WFRC's own hexes, which have SE counts from the land use model
hexes <- file.path("/vsizip", root, "_data", str_c(gdb_name, ".gdb.zip")) |>
  read_sf(layer = gdb_name) |>
  st_set_geometry("geometry")

hex_crs <- st_crs(hexes)

## Find the Census Places in the added counties. A place goes to the county that
## holds its centroid, so one that straddles two counties cannot count twice.
added_places <- remote$census_places |>
  st_transform(4326L) |>
  st_make_valid() |>
  st_join(
    utah_counties |>
      filter(COUNTYFP %in% added_counties$fips) |>
      st_transform(4326L) |>
      select(fips = COUNTYFP),
    join = \(place, county) st_within(st_centroid(place), county),
    left = FALSE
  )

stopifnot(
  "Every added county needs a fips code that matches a county with Census Places" =
    all(added_counties$fips %in% added_places$fips)
)

## Fill those places with hexes, except where WFRC already has them
new_hexes <- tibble(
  hex_id = st_union(added_places) |>
    sfc_to_cells(resolution = 9L, containment = "centroid") |>
    flatten_h3() |>
    as.character() |>
    unique()
) |>
  filter(!hex_id %in% hexes$hex_id) |>
  # The outline is the convex hull of the cell's corners
  mutate(
    geometry = h3_from_strings(hex_id) |>
      h3_to_vertexes() |>
      map(st_convex_hull) |>
      st_sfc(crs = 4326L) |>
      st_transform(hex_crs) |>
      st_cast("MULTIPOLYGON")
  ) |>
  st_as_sf()

## Read the travel model's counts for the zones (TAZs) of the added counties. All of
## a county's zones are used, because one outside a place can still reach into it.
zones <- added_counties |>
  pmap(\(county, fips, path, co_name) {
    file.path(root, "_data/ustm_20260805/SE", path) |>
      read_csv(show_col_types = FALSE) |>
      # Only the FiscallyConstrained file holds several counties
      filter(if_all(any_of("CO_NAME"), \(x) x == co_name)) |>
      rename(any_of(c(CO_TAZID = ";CO_TAZID"))) |>
      select(CO_TAZID, all_of(ustm_fields), any_of(c("USTM_SF", "USTM_MF"))) |>
      mutate(county = toupper(county), fips = fips)
  }) |>
  list_rbind() |>
  # UDOT leaves second homes out of TOTHH, so they are added here. RV spaces
  # (USTM_RV) are not housing units, per WFRC guidance.
  mutate(residential_units = households + coalesce(USTM_SF, 0) + coalesce(USTM_MF, 0)) |>
  select(-USTM_SF, -USTM_MF)

## Give each new hex its share of the zones it overlaps, by area. This assumes homes
## and jobs are spread evenly within a zone.
new_hex_counts <- read_sf(file.path(root, "_data/ustm_20260805/TAZ/TAZ.shp")) |>
  st_make_valid() |>
  st_transform(hex_crs) |>
  transmute(CO_TAZID, county = toupper(CO_NAME)) |>
  inner_join(zones, join_by(CO_TAZID, county)) |>
  mutate(zone_area = as.numeric(st_area(geometry))) |>
  st_intersection(st_make_valid(new_hexes)) |>
  mutate(share = as.numeric(st_area(geometry)) / zone_area) |>
  st_drop_geometry() |>
  # Keep only the zones of the county that the hex belongs to
  semi_join(
    new_hexes |>
      st_centroid() |>
      st_join(st_make_valid(st_transform(added_places["fips"], hex_crs))) |>
      st_drop_geometry(),
    join_by(hex_id, fips)
  ) |>
  summarise(across(all_of(se_counts), \(x) sum(x * share)), .by = hex_id)

## Add the new hexes to the grid. A few at the very edge overlap no zone, and their
## counts stay NA, which means "no data" rather than zero.
hexes <- hexes |>
  bind_rows(left_join(new_hexes, new_hex_counts, join_by(hex_id))) |>
  mutate(no_se_data = is.na(households))

## Income needs a household weight everywhere, so hexes without data borrow the
## occupied homes of the 2020 Census blocks (H1_002N)
hexes <- hexes |>
  left_join(
    blocks |>
      st_transform(hex_crs) |>
      st_make_valid() |>
      transmute(homes = value, block_area = as.numeric(st_area(geom))) |>
      st_intersection(st_make_valid(filter(hexes, no_se_data)["hex_id"])) |>
      mutate(homes = homes * as.numeric(st_area(geom)) / block_area) |>
      st_drop_geometry() |>
      summarise(block_homes = sum(homes), .by = hex_id),
    join_by(hex_id)
  ) |>
  mutate(hh_weight = coalesce(households, block_homes)) |>
  select(-block_homes)

# 3. Measure the Inputs on the L9 Hexes ----------------------------------------

## Design: street crossings. The source has one score per L8 hex, but its hex_id is a
## row number, so the real id comes from the centroid.
street_scores <- remote$intersections |>
  st_transform(4326L) |>
  mutate(
    center = st_coordinates(st_centroid(geom)),
    l8_id  = as.character(h3_from_xy(x = center[, "Y"], y = center[, "X"], resolution = 8L))
  ) |>
  st_drop_geometry() |>
  summarise(design = sum(IntScore, na.rm = TRUE), .by = l8_id)

## Seven L9 hexes make one L8 hex, so each gets a seventh of its score
hexes <- hexes |>
  mutate(l8_id = as.character(get_parents(h3_from_strings(hex_id), resolution = 8L))) |>
  left_join(street_scores, join_by(l8_id)) |>
  mutate(design = design / 7) |>
  select(-l8_id)

## Destinations: share of the hex inside Wasatch Choice centers, weighted by type
hexes <- hexes |>
  left_join(
    remote$centers |>
      st_transform(hex_crs) |>
      st_make_valid() |>
      inner_join(filter(center_weights, tier_weight > 0), join_by(CenterType)) |>
      select(tier_weight) |>
      st_intersection(transmute(hexes, hex_id, hex_area = as.numeric(st_area(geometry)))) |>
      mutate(share = as.numeric(st_area(geom)) / hex_area) |>
      st_drop_geometry() |>
      summarise(destinations_center = pmin(sum(share * tier_weight), 1), .by = hex_id),
    join_by(hex_id)
  ) |>
  mutate(destinations_center = coalesce(destinations_center, 0))

## Destinations: 1 when an amenity touches the hex, otherwise 0
hexes <- hexes |>
  bind_cols(
    list(
      destinations_health   = remote$health,
      destinations_school   = remote$school,
      destinations_grocery  = remote$grocery,
      destinations_cityhall = remote$cityhall,
      destinations_park     = bind_rows(
        st_transform(remote$parks_local["geom"], hex_crs),
        st_transform(remote$parks_wfrc["geom"], hex_crs)
      ),
      destinations_ems      = remote$ems
    ) |>
      map(\(places) lengths(st_intersects(hexes, st_transform(places, hex_crs)))) |>
      map(\(n_places) if_else(n_places > 0, 1, 0)) |>
      as_tibble()
  )

## Demographics: median household income, weighted by households
hexes <- hexes |>
  left_join(
    bg_income |>
      st_transform(hex_crs) |>
      interpolate_pw(
        to = hexes, to_id = "hex_id", extensive = FALSE,
        weights = hexes["hh_weight"], weight_column = "hh_weight", weight_placement = "surface"
      ) |>
      st_drop_geometry() |>
      select(hex_id, demographics = estimate),
    join_by(hex_id)
  ) |>
  # A place without households has no income, not an income of $0
  mutate(demographics = if_else(coalesce(hh_weight, 0) == 0, NA, demographics))

## Income Diversity: sort the 16 income brackets into a lower, middle and higher
## group. By default each group holds about a third of the region's households.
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

## Income Diversity: households of each group in the hex
hexes <- hexes |>
  left_join(
    bg_income_dist |>
      select(GEOID) |>
      st_transform(hex_crs) |>
      left_join(
        bg_income_dist |>
          st_drop_geometry() |>
          pivot_longer(all_of(income_brackets$bracket), names_to = "bracket", values_to = "households") |>
          left_join(select(income_groups, bracket, income_group), join_by(bracket)) |>
          summarise(households = sum(households, na.rm = TRUE), .by = c(GEOID, income_group)) |>
          pivot_wider(names_from = income_group, values_from = households),
        join_by(GEOID)
      ) |>
      interpolate_pw(
        to = hexes, to_id = "hex_id", extensive = TRUE,
        weights = hexes["hh_weight"], weight_column = "hh_weight", weight_placement = "surface"
      ) |>
      st_drop_geometry() |>
      select(hex_id, income_low, income_mid, income_high),
    join_by(hex_id)
  ) |>
  mutate(across(c(income_low, income_mid, income_high), \(x) coalesce(x, 0)))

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

## Distance to Transit: find the stops with frequent weekday service, which means a
## median wait of 15 minutes or less, or heavy or commuter rail (route_type 1 or 2).
## The average wait has to be 20 minutes or less too, because a median alone lets in
## stops where a few buses come close together and then none for an hour.
frequent_stops <- file.path(gtfs_dir, "stop_times.txt") |>
  read_csv(col_types = cols(arrival_time = "c", departure_time = "c")) |>
  inner_join(read_csv(file.path(gtfs_dir, "trips.txt"), show_col_types = FALSE), join_by(trip_id)) |>
  inner_join(read_csv(file.path(gtfs_dir, "routes.txt"), show_col_types = FALSE), join_by(route_id)) |>
  inner_join(read_csv(file.path(gtfs_dir, "calendar.txt"), show_col_types = FALSE), join_by(service_id)) |>
  filter(monday == 1) |>
  # GTFS times run past 24:00, so they are turned into minutes by hand
  separate_wider_delim(arrival_time, ":", names = c("hour", "minute", "second")) |>
  mutate(arrival = as.numeric(hour) * 60 + as.numeric(minute) + as.numeric(second) / 60) |>
  arrange(stop_id, arrival) |>
  mutate(wait = lead(arrival) - arrival, .by = stop_id) |>
  summarise(
    median_wait  = median(wait, na.rm = TRUE),
    average_wait = mean(wait, na.rm = TRUE),
    route_type   = min(route_type),
    .by = stop_id
  ) |>
  filter(!is.na(median_wait), (median_wait <= 15 & average_wait <= 20) | route_type %in% c(1, 2)) |>
  inner_join(read_csv(file.path(gtfs_dir, "stops.txt"), show_col_types = FALSE), join_by(stop_id)) |>
  st_as_sf(coords = c("stop_lon", "stop_lat"), crs = 4326L) |>
  st_transform(distance_crs)

## Distance to Transit: straight-line miles from the center to the nearest of them
hexes <- hexes |>
  mutate(
    center       = st_transform(st_centroid(geometry), distance_crs),
    nearest_stop = st_geometry(frequent_stops)[st_nearest_feature(center, frequent_stops)],
    transit_dist = as.numeric(st_distance(center, nearest_stop, by_element = TRUE)) / 1609.34
  ) |>
  select(-center, -nearest_stop)

# 4. Aggregate to L8, L7 and L6 ------------------------------------------------

## Combine the L9 hexes inside each larger hex
larger_hexes <- sizes |>
  filter(res < 9L) |>
  expand_grid(st_drop_geometry(hexes)) |>
  mutate(hex_id = as.character(get_parents(h3_from_strings(hex_id), resolution = first(res))), .by = level) |>
  mutate(income_weight = if_else(is.na(demographics), 0, hh_weight)) |>
  summarise(
    # One hex without SE data would make the total an undercount
    no_se_data          = any(no_se_data),
    # Income is an average over households
    demographics        = na_if(sum(demographics * income_weight, na.rm = TRUE) / sum(income_weight), NaN),
    transit_dist        = mean(transit_dist),
    # Hexes missing at the edge count as zero, so this is a share of the whole area
    destinations_center = sum(destinations_center) / 7^(9L - first(res)),
    # An amenity is present when any hex inside has it
    across(c(destinations_health, destinations_school, destinations_grocery,
             destinations_cityhall, destinations_park, destinations_ems), max),
    # Everything else is a count
    across(c(all_of(se_counts), hh_weight, income_low, income_mid, income_high,
             mf_units, total_units, renter_under30, renter_total), \(x) sum(x, na.rm = TRUE)),
    .by = c(level, hex_id)
  ) |>
  arrange(level, hex_id)

## Street scores are summed from their L8 source instead
larger_hexes <- larger_hexes |>
  left_join(
    sizes |>
      filter(res < 9L) |>
      expand_grid(street_scores) |>
      mutate(hex_id = as.character(get_parents(h3_from_strings(l8_id), resolution = first(res))), .by = level) |>
      summarise(design = sum(design), .by = c(level, hex_id)),
    join_by(level, hex_id)
  )

## Draw the larger hexes, the same way as the new L9 ones
larger_hexes <- larger_hexes |>
  mutate(
    geometry = h3_from_strings(hex_id) |>
      h3_to_vertexes() |>
      map(st_convex_hull) |>
      st_sfc(crs = 4326L) |>
      st_transform(hex_crs) |>
      st_cast("MULTIPOLYGON")
  ) |>
  st_as_sf()

## Stack all four sizes
hexes <- hexes |>
  mutate(level = "l9") |>
  bind_rows(larger_hexes)

# 5. Blend with the Neighbors --------------------------------------------------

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

# 6. Calculate the D Variables -------------------------------------------------
# The same formulas run on the plain inputs ("raw") and the blended ones ("smoothed")

d_variables <- list(smoothed = blended_hexes, raw = st_drop_geometry(hexes)) |>
  list_rbind(names_to = "version") |>
  left_join(select(sizes, level, hex_area_sqmi), join_by(level)) |>

  # Density: homes and jobs per square mile, with jobs counted as households
  mutate(
    density = (residential_units + total_jobs / jobs_per_household) / hex_area_sqmi,
    density = if_else(no_se_data, NA, density)
  ) |>

  # Diversity: 1 means 1.8 jobs per household. NA without any homes or jobs.
  mutate(
    jobs_expected = households * jobs_per_household,
    diversity     = na_if(pmin(jobs_expected, total_jobs) / pmax(jobs_expected, total_jobs), NaN)
  ) |>

  # Destinations: 60% centers and 40% the share of the six amenities
  mutate(
    amenities    = (destinations_health + destinations_school + destinations_grocery +
                      destinations_cityhall + destinations_park + destinations_ems) / 6,
    destinations = 0.6 * destinations_center + 0.4 * amenities,
    # Rounding can push a score a hair past its limits
    across(starts_with("destinations"), \(x) pmin(1, pmax(0, x)))
  ) |>

  # Income Diversity: 1 means equal numbers of each group, 0 means one is missing
  mutate(
    smallest_group   = pmin(income_low, income_mid, income_high),
    largest_group    = pmax(income_low, income_mid, income_high),
    income_diversity = na_if(smallest_group / largest_group, NaN)
  ) |>

  # Attainability: half multifamily share, half renters with affordable rent
  mutate(
    attain_mf_share      = na_if(mf_units / total_units, NaN),
    attain_renter_afford = na_if(renter_under30 / renter_total, NaN),
    attainability_index  = (attain_mf_share + attain_renter_afford) / 2 * 100
  ) |>

  # Design, Demographics and Distance to Transit are the inputs themselves.
  # Keep the results, in the order they are published.
  select(
    level, hex_id, version, density, diversity, design, destinations,
    destinations_center, destinations_health, destinations_school, destinations_grocery,
    destinations_cityhall, destinations_park, destinations_ems,
    demographics, transit_dist, income_diversity,
    attain_mf_share, attain_renter_afford, attainability_index
  ) |>
  pivot_wider(names_from = version, values_from = density:attainability_index) |>
  # The published names of the seven destination parts have no "_smoothed"
  rename_with(\(x) str_remove(x, "_smoothed$"), matches("^destinations_.+_smoothed$"))

## Put the results on the map, next to the counts they are calculated from
results <- hexes |>
  select(
    level, hex_id, all_of(se_counts), Shape_Length, Shape_Area, hh_weight,
    income_low, income_mid, income_high, mf_units, total_units, renter_under30, renter_total
  ) |>
  left_join(d_variables, join_by(level, hex_id))

# 7. Look at the Results -------------------------------------------------------

## Where each income group starts, in thousands of dollars
income_groups |>
  summarise(from_k = min(floor_k), households = sum(households), .by = income_group) |>
  print()

## Counts have to add up to the same total at every level
hexes |>
  st_drop_geometry() |>
  summarise(
    hexagons = n(),
    across(c(hhpop, total_jobs, total_units, renter_total), \(x) sum(x, na.rm = TRUE)),
    .by = level
  ) |>
  print()

## How income diversity is spread, with and without neighbors
income_diversity_plot <- results |>
  st_drop_geometry() |>
  select(level, starts_with("income_diversity")) |>
  pivot_longer(-level, names_to = "version", names_prefix = "income_diversity_", values_drop_na = TRUE) |>
  ggplot(aes(value)) +
  geom_histogram(binwidth = 1 / 30, boundary = 0, fill = "#4575b4", color = "white") +
  facet_grid(level ~ version, scales = "free_y") +
  labs(title = "Income diversity by hexagon size", x = "Score", y = "Hexagons")
print(income_diversity_plot)

## Diversity with and without neighbors, side by side. Zeros are left out of the
## breaks because there are many, and they still get the first color.
diversity_map_data <- results |>
  filter(level == "l9") |>
  st_transform(4326L) |>
  mutate(tooltip = sprintf(
    "<b>Diversity (smoothed):</b> %.2f<br><b>Diversity (raw):</b> %.2f<br><b>HH:</b> %.0f<br><b>Jobs:</b> %.0f",
    diversity_smoothed, diversity_raw, households, total_jobs
  ))
diversity_colors <- c("#ffffcc", "#ffeda0", "#fed976", "#feb24c", "#fd8d3c", "#fc4e2a", "#e31a1c", "#bd0026", "#800026")

diversity_maps <- c("Diversity (neighbor-smoothed)" = "diversity_smoothed", "Diversity (no smoothing)" = "diversity_raw") |>
  imap(\(column, title) {
    scale <- step_quantile(
      data_values = keep(c(diversity_map_data$diversity_smoothed, diversity_map_data$diversity_raw), \(x) !is.na(x) && x > 0),
      column = column, n = length(diversity_colors), colors = diversity_colors, na_color = "#cccccc"
    )
    maplibre(style = carto_style("positron")) |>
      fit_bounds(diversity_map_data, animate = FALSE) |>
      add_fill_layer(
        id = column, source = diversity_map_data, fill_color = scale$expression, fill_opacity = 0.8,
        fill_outline_color = "transparent", tooltip = "tooltip"
      ) |>
      add_legend(
        legend_title = title, classification = scale, type = "categorical",
        target = "compare", position = "top-left", patch_shape = "hexagon"
      )
  })
compare(diversity_maps[[1]], diversity_maps[[2]], mode = "swipe", mousemove = FALSE)

# 8. Export: Geodatabase and GeoPackage ----------------------------------------

gdb_path  <- file.path(output_dir, str_c(gdb_name, ".gdb"))
zip_path  <- file.path(output_dir, str_c(gdb_name, ".gdb.zip"))
gpkg_path <- file.path(output_dir, str_c(gdb_name, ".gpkg"))
unlink(c(gdb_path, zip_path, gpkg_path), recursive = TRUE)

# One layer per level. Only the L9 source has Shape_Length and Shape_Area.
walk(sizes$level, \(one_level) {
  layer <- results |>
    filter(level == one_level) |>
    select(-level, -any_of(if (one_level != "l9") c("Shape_Length", "Shape_Area")))
  write_sf(layer, gdb_path, layer = str_c(gdb_name, "_", one_level), driver = "OpenFileGDB", append = FALSE)
  write_sf(layer, gpkg_path, layer = str_c(gdb_name, "_", one_level), driver = "GPKG", append = FALSE)
})

# GDAL's OpenFileGDB writer produces .spx spatial index files that ArcGIS and
# QGIS can fail to query correctly at small extents (features vanish when
# zoomed in; see https://github.com/OSGeo/gdal/issues/5888). Deleting them
# makes readers fall back to a correct in-memory index instead.
unlink(list.files(gdb_path, pattern = "\\.spx$", full.names = TRUE))

# Zip from inside _output, so the archive holds just "<name>.gdb/..."
withr::with_dir(output_dir, zip(basename(zip_path), files = basename(gdb_path), flags = "-r9Xq"))
stopifnot("The geodatabase was not zipped" = file.exists(zip_path))
unlink(gdb_path, recursive = TRUE)

# 9. Export: Web App Data ------------------------------------------------------
# The app blends neighbors itself so people can change the ring weights, so it
# needs the unblended inputs of every measure rather than finished values.
#
# One gzipped file per level, read by _app/src/lib/data.ts:
#   int32          length of the JSON header, in bytes
#   JSON           n, places, counties, and the names of the float columns
#   int32 x n x 5  hex_id as three 5-digit hex chunks, place index, county index
#   float32 x n    one block per column, NaN where R has NA

# City and county at the center of each hex. The first match counts where two overlap.
app_data <- hexes |>
  st_centroid() |>
  st_join(st_transform(select(remote$census_places, place = NAME20), hex_crs)) |>
  distinct(hex_id, .keep_all = TRUE) |>
  st_join(st_transform(select(utah_counties, county = NAME), hex_crs)) |>
  distinct(hex_id, .keep_all = TRUE) |>
  st_drop_geometry() |>
  # Blank where a hex has no SE data, which is how the app knows
  left_join(select(d_variables, hex_id, density_raw), join_by(hex_id)) |>
  arrange(hex_id) |>
  select(
    level, hex_id, place, county,
    all_of(se_counts), density_raw, design_raw = design,
    destinations_center_raw = destinations_center, destinations_health_raw = destinations_health,
    destinations_school_raw = destinations_school, destinations_grocery_raw = destinations_grocery,
    destinations_cityhall_raw = destinations_cityhall, destinations_park_raw = destinations_park,
    destinations_ems_raw = destinations_ems, demographics_raw = demographics, transit_dist_raw = transit_dist,
    income_low, income_mid, income_high, mf_units, total_units, renter_under30, renter_total
  )

walk(sizes$level, \(one_level) {
  rows     <- filter(app_data, level == one_level)
  values   <- select(rows, -level, -hex_id, -place, -county)
  places   <- sort(unique(rows$place))
  counties <- sort(unique(rows$county))

  header <- list(n = nrow(rows), places = I(places), counties = I(counties), columns = names(values)) |>
    jsonlite::toJSON(auto_unbox = TRUE) |>
    as.character() |>
    enc2utf8() |>
    charToRaw()
  # Pad with spaces so the number blocks start on a 4-byte boundary
  header <- c(header, rep(charToRaw(" "), -length(header) %% 4L))

  ids <- c(
    strtoi(substr(rows$hex_id, 1L, 5L), 16L),
    strtoi(substr(rows$hex_id, 6L, 10L), 16L),
    strtoi(substr(rows$hex_id, 11L, 15L), 16L),
    coalesce(match(rows$place, places) - 1L, -1L),
    coalesce(match(rows$county, counties) - 1L, -1L)
  )

  con <- gzfile(file.path(app_dir, str_c(one_level, ".bin")), "wb", compression = 9L)
  writeBin(length(header), con, size = 4L, endian = "little")
  writeBin(header, con)
  writeBin(ids, con, size = 4L, endian = "little")
  writeBin(coalesce(as.double(unlist(values, use.names = FALSE)), NaN), con, size = 4L, endian = "little")
  close(con)
})
