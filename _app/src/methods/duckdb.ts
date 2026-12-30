// The DuckDB shown in the documentation, one list of steps per measure.
// scripts/check_duckdb.py runs exactly this code against the published file.
// A step that needs the original source data has a note instead.

const LOAD = `-- Run inside a copy of the repository
INSTALL spatial; LOAD spatial;
INSTALL h3 FROM community; LOAD h3;

CREATE TABLE hex AS
SELECT *
FROM ST_Read(
  '_output/wfrc_se_2025_rtp23.gpkg',
  layer = 'wfrc_se_2025_rtp23_l9');`;

const NEAR = `-- Each hexagon with its neighbors
CREATE TABLE near AS
SELECT h.hex_id AS center,
  unnest(h3_grid_ring(h.hex_id,
         k::INTEGER)) AS hex_id,
  CASE k WHEN 0 THEN 0.4
         WHEN 1 THEN 0.3 / 6
         WHEN 2 THEN 0.2 / 12
         ELSE 0.1 / 18 END AS weight
FROM hex h, range(4) r(k);`;

const measure = (formula: string) => `SELECT center,
  ${formula}
FROM near JOIN hex USING (hex_id)
GROUP BY center;`;

export const DUCKDB: Record<string, (string | { note: string })[]> = {
  density: [
    LOAD,
    NEAR,
    measure(`sum(weight * (residential_units
    + total_jobs / 1.8)) / 0.0433
    AS density`),
  ],
  mix: [
    `${LOAD}

${NEAR}

CREATE TABLE blend AS
${measure(`sum(weight * households) AS households,
  sum(weight * total_jobs) AS jobs`)}`,
    `ALTER TABLE blend
ADD COLUMN jobs_expected DOUBLE;

UPDATE blend
SET jobs_expected = households * 1.8;`,
    `SELECT center,
  least(jobs_expected, jobs)
  / nullif(
      greatest(jobs_expected, jobs), 0)
    AS mix
FROM blend;`,
  ],
  streets: [
    { note: 'This step is done in the source layer, before the data reaches our file.' },
    { note: 'Our file already holds each hexagon’s share, in the column design_raw. Choose R or Python to see how it is worked out.' },
    `${LOAD}

${NEAR}

${measure('sum(weight * design_raw) AS streets')}`,
  ],
  destinations: [
    { note: 'Our file already holds the overlap, in the column destinations_center_raw. Choose R or Python to see how it is worked out.' },
    { note: 'Our file already holds these, in columns such as destinations_health_raw. Choose R or Python to see how they are worked out.' },
    `${LOAD}

${NEAR}

${measure(`0.6 * sum(
    weight * destinations_center_raw)
  + 0.4 * sum(weight * (
      destinations_health_raw
    + destinations_school_raw
    + destinations_grocery_raw
    + destinations_cityhall_raw
    + destinations_park_raw
    + destinations_ems_raw)) / 6
    AS destinations`)}`,
  ],
  transit: [
    `${LOAD}

-- Weekday arrivals, minutes past midnight
SET VARIABLE gtfs =
  '_data/remote/transit/gtfs/';
CREATE TABLE arrivals AS
SELECT stop_id, route_type::INT AS kind,
  60 *
    split_part(arrival_time, ':', 1)::INT
  + split_part(arrival_time, ':', 2)::INT
  + split_part(arrival_time, ':', 3)::INT
    / 60
    AS arrival
FROM read_csv(getvariable('gtfs')
  || 'stop_times.txt', all_varchar = true)
JOIN read_csv(getvariable('gtfs')
  || 'trips.txt', all_varchar = true)
  USING (trip_id)
JOIN read_csv(getvariable('gtfs')
  || 'routes.txt', all_varchar = true)
  USING (route_id)
JOIN read_csv(getvariable('gtfs')
  || 'calendar.txt', all_varchar = true)
  USING (service_id)
WHERE monday = '1';

-- Kinds 1 and 2: heavy and commuter rail
CREATE TABLE frequent AS
SELECT stop_id
FROM (
  SELECT stop_id, kind,
    arrival - lag(arrival) OVER (
      PARTITION BY stop_id
      ORDER BY arrival) AS wait
  FROM arrivals)
GROUP BY stop_id
HAVING (median(wait) <= 15
    AND avg(wait) <= 20)
  OR (median(wait) IS NOT NULL
      AND min(kind) IN (1, 2));`,
    `-- EPSG 26912 is UTM zone 12N, for Utah
CREATE TABLE stops AS
SELECT ST_Transform(
  ST_Point(stop_lon::DOUBLE,
           stop_lat::DOUBLE),
  'EPSG:4326', 'EPSG:26912',
  always_xy := true) AS point
FROM read_csv(getvariable('gtfs')
  || 'stops.txt', all_varchar = true)
JOIN frequent USING (stop_id);

SELECT hex_id AS center,
  min(ST_Distance(middle, point))
    / 1609.34
    AS transit
FROM (
  SELECT hex_id, ST_Transform(
    ST_Centroid(geom),
    'EPSG:3857', 'EPSG:26912',
    always_xy := true) AS middle
  FROM hex), stops
GROUP BY hex_id;`,
  ],
  income_mix: [
    { note: 'Our file already holds the households of each group, in the columns income_low, income_mid and income_high. Choose R or Python to see how the lines are drawn.' },
    `${LOAD}

${NEAR}

CREATE TABLE blend AS
${measure(`sum(weight * income_low) AS low,
  sum(weight * income_mid) AS middle,
  sum(weight * income_high) AS high`)}`,
    `SELECT center,
  least(low, middle, high)
  / nullif(greatest(low, middle, high), 0)
    AS income_mix
FROM blend;`,
  ],
  rental: [
    `${LOAD}

${NEAR}

CREATE TABLE apartments AS
${measure(`sum(weight * mf_units)
  / nullif(sum(weight * total_units), 0)
    AS share`)}`,
    `CREATE TABLE renters AS
${measure(`sum(weight * renter_under30)
  / nullif(sum(weight * renter_total), 0)
    AS share`)}`,
    `SELECT center,
  (apartments.share + renters.share)
    / 2 * 100
    AS rental
FROM apartments
JOIN renters USING (center);`,
  ],
  income: [
    { note: 'This step reads the Census tables. Choose R or Python to see it.' },
    { note: 'Our file already holds the result, in the column demographics_raw. Choose R or Python to see how it is worked out.' },
    `${LOAD}

${NEAR}

${measure(`sum(weight * demographics_raw)
  / sum(weight) FILTER (
      demographics_raw IS NOT NULL)
    AS income`)}`,
  ],
};
