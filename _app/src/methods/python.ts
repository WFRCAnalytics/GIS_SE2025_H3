// The Python shown in the documentation, one list of steps per measure.
// scripts/check_python.py runs exactly this code against the published file.

import { INCOME_COLUMNS } from '../lib/income.ts';

const LOAD = `# pip install geopandas h3
# Run inside a copy of the repository
import geopandas as gpd, h3, pandas as pd

hexes = gpd.read_file(
    "_output/wfrc_se_2025_rtp23.gpkg",
    layer="wfrc_se_2025_rtp23_l9"
).set_index("hex_id")`;

const BLEND = `WEIGHTS = [0.4, 0.3, 0.2, 0.1]

def blend(column):
    value = column.fillna(0).to_dict()
    def one(hex_id):
        total = 0
        for k, w in enumerate(WEIGHTS):
            ring = h3.grid_ring(hex_id, k)
            total += w / len(ring) * sum(
                value.get(n, 0) for n in ring)
        return total
    return hexes.index.to_series().map(one)`;

const CENTERS = `# One point per hexagon stands for its homes
centers = gpd.GeoDataFrame(
    hexes[["hh_weight"]],
    geometry=hexes.representative_point())`;

const SPREAD = `# Share each area's counts among its hexagons
def spread(areas, columns):
    inside = centers.sjoin(
        areas[columns + ["geometry"]],
        predicate="within")
    inside = inside[~inside.index.duplicated()]
    homes = inside["hh_weight"]
    share = homes / homes.groupby(
        inside["index_right"]).transform("sum")
    return inside[columns].mul(share, axis=0)`;

export const PYTHON: Record<string, string[]> = {
  density: [
    `${LOAD}

example = hexes.loc["892696a865bffff"]
example[["residential_units", "total_jobs"]]`,
    `${BLEND}

homes = blend(hexes["residential_units"])
jobs = blend(hexes["total_jobs"])`,
    `density = (homes + jobs / 1.8) / 0.0433`,
  ],
  mix: [
    `${LOAD}

${BLEND}

households = blend(hexes["households"])
jobs = blend(hexes["total_jobs"])`,
    `expected = households * 1.8`,
    `both = pd.concat([expected, jobs], axis=1)
mix = both.min(axis=1) / both.max(axis=1)`,
  ],
  streets: [
    `# IntScore comes from the WFRC
# Street Intersection Density 2025 layer`,
    `${LOAD}

# Already divided by seven in the file
points = hexes["design_raw"]`,
    `${BLEND}

streets = blend(points)`,
  ],
  destinations: [
    `${LOAD}

# Overlap times the weight of the center
centers = hexes["destinations_center_raw"]`,
    `services = hexes[[
    "destinations_health_raw",
    "destinations_school_raw",
    "destinations_grocery_raw",
    "destinations_cityhall_raw",
    "destinations_park_raw",
    "destinations_ems_raw"]].mean(axis=1)`,
    `${BLEND}

destinations = blend(
    0.6 * centers + 0.4 * services)`,
  ],
  transit: [
    `${LOAD}

gtfs = "_data/remote/transit/gtfs/"
days = pd.read_csv(gtfs + "calendar.txt")
weekday = days.query("monday == 1")["service_id"]
trips = pd.read_csv(gtfs + "trips.txt")
trips = trips[trips["service_id"].isin(weekday)]
trips = trips.merge(
    pd.read_csv(gtfs + "routes.txt"),
    on="route_id")[["trip_id", "route_type"]]
times = pd.read_csv(
    gtfs + "stop_times.txt").merge(trips)

times["arrival"] = pd.to_timedelta(
    times["arrival_time"].str.strip())
times = times.sort_values(["stop_id", "arrival"])
times["wait"] = times.groupby(
    "stop_id")["arrival"].diff()

by_stop = times.groupby("stop_id").agg(
    median=("wait", "median"),
    average=("wait", "mean"),
    kind=("route_type", "min"))
frequent = by_stop[
    (by_stop["median"] <= pd.Timedelta("15min"))
    & (by_stop["average"] <= pd.Timedelta("20min"))
    | by_stop["kind"].isin([1, 2])]`,
    `stops = pd.read_csv(gtfs + "stops.txt")
stops = stops[stops["stop_id"].isin(frequent.index)]
stops = gpd.GeoDataFrame(
    geometry=gpd.points_from_xy(
        stops["stop_lon"], stops["stop_lat"]),
    crs=4326).to_crs(26912)

# UTM zone 12N. The hexagons' own web map
# projection stretches distances in Utah
nearest = gpd.GeoDataFrame(
    geometry=hexes.centroid.to_crs(26912)
).sjoin_nearest(stops, distance_col="meters")
transit = nearest.groupby(
    level=0)["meters"].first() / 1609.34`,
  ],
  income: [
    `${LOAD}

groups = gpd.read_file(
    "_data/remote/demographics/bg_income.gpkg"
).to_crs(hexes.crs)[["estimate", "geometry"]]`,
    `${CENTERS}

inside = centers.sjoin(groups, predicate="within")
inside = inside[~inside.index.duplicated()]
own_income = inside["estimate"].where(
    inside["hh_weight"] > 0
).reindex(hexes.index)`,
    `${BLEND}

# Leave out hexagons without a figure
known = blend(own_income.notna().astype(float))
income = blend(own_income) / known.where(known > 0)`,
  ],
  income_mix: [
    `${LOAD}

groups = gpd.read_file(
  "_data/remote/demographics/bg_income_dist.gpkg"
).to_crs(hexes.crs)

def bins(first, last):
    return groups[[f"B19001_{i:03}"
        for i in range(first, last + 1)]].sum(axis=1)

groups["lower"] = bins(${INCOME_COLUMNS.low.join(', ')})
groups["middle"] = bins(${INCOME_COLUMNS.mid.join(', ')})
groups["higher"] = bins(${INCOME_COLUMNS.high.join(', ')})`,
    `${CENTERS}

${SPREAD}

${BLEND}

tiers = spread(
    groups, ["lower", "middle", "higher"]
).reindex(hexes.index).apply(blend)`,
    `income_mix = (
    tiers.min(axis=1) / tiers.max(axis=1))`,
  ],
  rental: [
    `${LOAD}

${BLEND}

homes = gpd.read_file(
    "_data/remote/demographics/hui.gpkg"
).to_crs(hexes.crs).sjoin(
    hexes[["geometry"]], predicate="within")

def units(rows):
    return blend(rows.groupby(
        "hex_id")["UNIT_COUNT"].sum())

apartments = (
    units(homes.query("TYPE == 'multi_family'"))
    / units(homes))`,
    `${CENTERS}

${SPREAD}

tracts = gpd.read_file("_data/remote/"
    "demographics/tract_renter_burden.gpkg"
).to_crs(hexes.crs)
tracts["renters"] = (
    tracts["B25070_001"] - tracts["B25070_011"])
tracts["under_30"] = tracts[[
    f"B25070_{i:03}" for i in range(2, 7)
]].sum(axis=1)

rent = spread(
    tracts, ["under_30", "renters"]
).reindex(hexes.index).apply(blend)
affordable = rent["under_30"] / rent["renters"]`,
    `rental = (apartments + affordable) / 2 * 100`,
  ],
};
