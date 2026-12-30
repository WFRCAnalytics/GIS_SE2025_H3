// Where every number and map layer comes from, with the exact address. A test
// compares the addresses and filters with index.R, so the two cannot drift apart.

import { filePage } from '../lib/links.ts';

export interface Source {
  name: string;
  owner: string;
  url: string;
  /** The rows kept, exactly as the script or the map asks for them. */
  filter?: string;
  /** The field or Census table that is used. */
  uses?: string;
  note?: string;
  /** Documentation pages of the measures built from it. */
  topics?: string[];
}

const WFRC = 'https://services1.arcgis.com/taguadKoI1XFwivx';
const UGRC = 'https://services1.arcgis.com/99lidPhWCzftIe9K';
const UTA = 'https://maps.rideuta.com/server/rest/services/Hosted';
const TILES = 'https://tiles.arcgis.com/tiles/99lidPhWCzftIe9K/arcgis/rest/services';
const HOUSEHOLD_WEIGHTED = ['income', 'income_mix', 'rental'];

export const MEASURES: Source[] = [
  {
    name: 'Homes, households, residents and jobs', owner: 'WFRC land use model, 2025',
    url: filePage('_data/wfrc_se_2025_rtp23.gdb.zip'),
    note: 'A file in our repository, not a web service. Households also weight the Census figures.',
    topics: ['density', 'mix', ...HOUSEHOLD_WEIGHTED],
  },
  {
    name: 'Zone totals for six added counties', owner: 'Utah statewide travel model, 2025',
    url: filePage('_data/ustm_20260805').replace('/blob/', '/tree/'),
    note: 'Files in our repository, not a web service.',
    topics: ['density', 'mix', ...HOUSEHOLD_WEIGHTED],
  },
  {
    name: 'Street intersections', owner: 'WFRC',
    url: `${WFRC}/arcgis/rest/services/Street_Intersection_Density_2025/FeatureServer/3`,
    uses: 'IntScore', topics: ['streets'],
  },
  {
    name: 'Regional centers', owner: 'WFRC, Wasatch Choice Vision',
    url: `${WFRC}/ArcGIS/rest/services/WCV_Centers_and_Regional_Land_Uses/FeatureServer/0`,
    uses: 'CenterType', topics: ['destinations'],
  },
  {
    name: 'Health care', owner: 'State of Utah, UGRC',
    url: `${UGRC}/ArcGIS/rest/services/LicensedHealthCareFacilities/FeatureServer/0`,
    filter: "LICENSE_TYPE NOT IN ('Assisted Living Facility - Type I', 'Assisted Living Facility - Type II', 'Home Health Agency', 'Hospice', 'Birthing Center', 'Abortion Clinic')",
    topics: ['destinations'],
  },
  {
    name: 'High schools', owner: 'State of Utah, UGRC',
    url: `${UGRC}/ArcGIS/rest/services/Schools_PreKto12/FeatureServer/0`,
    filter: "SchoolLevel LIKE '%high%'", topics: ['destinations'],
  },
  {
    name: 'Grocery stores', owner: 'WFRC',
    url: `${WFRC}/arcgis/rest/services/UtahGroceryAndFoodStores_DAF/FeatureServer/0`,
    filter: "TYPE IN ('Grocery Store', 'Specialty Grocery', 'Supermarket')", topics: ['destinations'],
  },
  {
    name: 'City halls and county offices', owner: 'WFRC',
    url: `${WFRC}/arcgis/rest/services/CommunityServices_gdb/FeatureServer/0`,
    filter: "Facility LIKE '%City Hall%' OR Facility LIKE '%County Office%'", topics: ['destinations'],
  },
  {
    name: 'Local parks', owner: 'State of Utah, UGRC',
    url: `${UGRC}/ArcGIS/rest/services/UtahParksLocal/FeatureServer/0`, topics: ['destinations'],
  },
  {
    name: 'Parks and open space', owner: 'WFRC',
    url: `${WFRC}/arcgis/rest/services/AccessToParks_082024_gdb/FeatureServer/2`, topics: ['destinations'],
  },
  {
    name: 'Ambulance stations', owner: 'State of Utah, UGRC',
    url: `${UGRC}/arcgis/rest/services/EmergencyMedicalServices/FeatureServer/0`,
    filter: "NAME NOT LIKE '%PRISON%' AND NAME NOT LIKE '%-DOD'", topics: ['destinations'],
  },
  {
    name: 'Transit schedules', owner: 'UTA', url: 'https://gtfsfeed.rideuta.com/GTFS.zip',
    note: 'A schedule file in the GTFS format.', topics: ['transit'],
  },
  {
    name: 'Households by income', owner: 'Census Bureau, ACS 2019 to 2023',
    url: 'https://api.census.gov/data/2023/acs/acs5', uses: 'Table B19001, by block group', topics: ['income_mix'],
  },
  {
    name: 'Housing inventory', owner: 'WFRC',
    url: `${WFRC}/ArcGIS/rest/services/hui_for_web2_gdb/FeatureServer/1`,
    uses: 'TYPE, UNIT_COUNT',
    filter: "COUNTY IN ('Box Elder (MPO Area)', 'Davis', 'Morgan', 'Salt Lake', 'Summit', 'Tooele', 'Utah', 'Wasatch', 'Weber')",
    topics: ['rental'],
  },
  {
    name: 'Rent as a share of income', owner: 'Census Bureau, ACS 2019 to 2023',
    url: 'https://api.census.gov/data/2023/acs/acs5', uses: 'Table B25070, by tract', topics: ['rental'],
  },
  {
    name: 'Median household income', owner: 'Census Bureau, ACS 2019 to 2023',
    url: 'https://api.census.gov/data/2023/acs/acs5', uses: 'Table B19013, by block group', topics: ['income'],
  },
  {
    name: 'Occupied homes by block', owner: 'Census Bureau, 2020 Census',
    url: 'https://api.census.gov/data/2020/dec/pl', uses: 'H1_002N, by block',
    note: 'Stands in for households in the few hexagons without zone data.', topics: HOUSEHOLD_WEIGHTED,
  },
];

export const BOUNDARIES: Source[] = [
  {
    name: 'Cities and towns', owner: 'State of Utah, UGRC, from the 2020 Census',
    url: `${UGRC}/arcgis/rest/services/CensusPlaces2020/FeatureServer/0`,
    note: 'Sets where the six added counties have hexagons, and names the place of each hexagon.',
  },
  {
    name: 'Counties', owner: 'Census Bureau, 2022',
    url: 'https://www2.census.gov/geo/tiger/GENZ2022/shp/cb_2022_us_county_500k.zip',
    note: 'Names the county of each hexagon.',
  },
];

export const MAP_LAYERS: Source[] = [
  { name: 'County lines', owner: 'State of Utah, UGRC', url: `${UGRC}/arcgis/rest/services/UtahCountyBoundaries/FeatureServer/0` },
  { name: 'City limits', owner: 'State of Utah, UGRC', url: `${UGRC}/arcgis/rest/services/UtahMunicipalBoundaries/FeatureServer/0` },
  { name: 'Transit lines and riders', owner: 'UTA', url: `${UTA}/UTA_Routes_and_Most_Recent_Ridership/FeatureServer/0` },
  { name: 'Transit stops and riders', owner: 'UTA', url: `${UTA}/UTA_Stops_and_Most_Recent_Ridership/FeatureServer/0` },
  { name: 'Basemap, light', owner: 'State of Utah, UGRC', url: `${TILES}/LiteBase/VectorTileServer`, note: 'Includes the roads layer.' },
  { name: 'Basemap, dark', owner: 'State of Utah, UGRC', url: 'https://www.arcgis.com/home/item.html?id=00be227f54bf4795953af5d7e9a26cf9', note: 'Includes the roads layer.' },
  { name: 'Address search', owner: 'State of Utah, UGRC', url: 'https://masquerade.ugrc.utah.gov/arcgis/rest/services/UtahLocator/GeocodeServer' },
];
