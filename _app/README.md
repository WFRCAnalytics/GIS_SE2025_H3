# Urban Form Explorer

The public map for the hexagon measures that `index.R` calculates for the WFRC/MAG region. People can view 32 variables, change how much the neighbors count, look at one hexagon, find places that fit several conditions, and export the result.

| Site | Address | Published by |
|---|---|---|
| Official | <https://wfrc.utah.gov/maps/what-d-hex/> | Merging `dev` into `main`, by FTP |
| Development | <https://wfrcanalytics.github.io/GIS_SE2025_H3/> | Every push to `dev`, on GitHub Pages |

Both are built by [`deploy.yml`](../.github/workflows/deploy.yml), which first runs the tests and the documentation's Python and DuckDB samples. Nothing is published when one of them fails. Both show a Draft tag until `RELEASE_IS_DRAFT` in `src/lib/release.ts` is set to `false`. The development site always shows it, and asks search engines not to list it.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173/
npm test         # compares the app's numbers with the published GeoPackage
npm run build    # type check, then production build in dist/
npm run preview  # serve the production build
npm run basemap  # refresh the basemap styles from UGRC
npm run extents  # refresh city and county extents from UGRC
npm run check:python  # run the Python shown in the documentation
npm run check:duckdb  # run the DuckDB shown in the documentation
```

Node 24 or newer is needed, because the tests use its built-in SQLite and TypeScript support.

## How it works

`index.R` writes one compressed file per hexagon size (`public/data/l9.bin`, `l8.bin`, `l7.bin`, `l6.bin`) with **unblended** counts only. The browser blends the neighbors, using the same formulas and the same order as `index.R`: blend the inputs first, then divide. With the default weights the result matches the published `_smoothed` columns, and `npm test` checks this for every variable at all four sizes.

The sizes are small (H3 level 9), medium (8), large (7) and super (6). On Auto the map moves through them as you zoom. The zooms are in `FROM_ZOOM` in `src/lib/state.svelte.ts`.

| Part | Tool |
|---|---|
| Interface | Svelte 5, TypeScript, Vite |
| Map | MapLibre GL JS with UGRC's vector Lite basemap, and its dark version |
| Map layers | UGRC boundaries, and UTA routes and stops with ridership, read live when switched on |
| Hexagons | One WebGL layer that recolors without rebuilding shapes |
| Hexagon math | h3-js |
| Exports | GDAL in WebAssembly (GeoPackage, geodatabase, shapefile), hyparquet-writer (GeoParquet), plain code (GeoJSON, CSV) |

GDAL is about 40 MB unpacked, so it loads only when someone builds one of those three formats. DuckDB was tried first, but its browser build cannot write the GIS formats.

The full files with the default weights are not built here. Those buttons link to `_output/` on GitHub.

## Link to a view

Add any of these to the address: `?place=davis-county&show=transit&size=medium&opacity=60&layers=roads,lines`

| Part | Values |
|---|---|
| `place` | A city (`provo`) or county (`davis-county`) |
| `show` | A variable id from `src/lib/variables.ts` |
| `size` | `small`, `medium`, `large` or `super`, or the H3 level `9`, `8`, `7` or `6`. Left out, it follows the zoom |
| `opacity` | 0 to 100 |
| `layers` | Any of `roads,counties,cities,lines,stops` |

## Where things are

| Path | What it holds |
|---|---|
| `src/lib/variables.ts` | Every variable: name, formula, unit, color classes |
| `src/lib/blend.ts` | Neighbor blending, default weights, reach limits |
| `src/lib/state.svelte.ts` | Shared state, and how it is stored in the page address |
| `src/lib/area.ts` | City and county names used in links, and the area each covers |
| `src/lib/hexLayer.ts` | The WebGL hexagon layer |
| `src/lib/overlays.ts` | Roads, boundaries and transit layers, with their sources and colors |
| `src/lib/network.ts`, `transit.ts`, `transitLayers.ts` | The transit map: lays lines out side by side, chooses stops and names for each zoom (in a worker), and draws them |
| `scripts/basemap.mjs` | Merges UGRC's styles into `public/basemap/`. Local streets go under the hexagons, main roads over them. Rerun it if highway shields go missing, because UGRC versions their address |
| `src/lib/export.ts`, `public/export-worker.js` | File exports |
| `src/components/` | Top bar, map, panels, Download page |
| `src/methods/` | The documentation: worked examples, the code samples and the column dictionary |
| `tests/parity.test.ts` | Checks against `_output/wfrc_se_2025_rtp23.gpkg` |

## Add a variable

1. Add its unblended columns to `app_data` in section 9 of `index.R` and rerun the script.
2. Add an entry in `src/lib/variables.ts`, and its published columns in `src/methods/dictionary.ts`.
3. Add its published column to `tests/parity.test.ts`.

If you change a weight or constant at the top of `index.R`, change it in `src/lib/blend.ts` too. The tests fail until the two agree.

## Things to know

- **Transit distance is shown for each hexagon alone.** The published files also have a blended column, `transit_dist_smoothed`.
- **Income averages only the hexagons that have a figure**, so it needs `average()` in `blend.ts` rather than `blend()`.
- **Names on screen differ from the column names and ids.** For example "Housing attainability" is the id `rental` and the column `attainability_index_smoothed`. Links use the ids, so keep them.
- **Address search uses UGRC's geocoder**, through their public [masquerade](https://github.com/agrc/masquerade) service, which needs no API key. It suggests addresses, places and ZIP codes while someone types. The service takes most of a second to answer, so the app asks once for a short start such as "350 n" and narrows that list itself. That short start, and sometimes the full text, is sent to UGRC. City names and hexagon IDs are matched in the browser.

## Publish

GitHub Actions tests, builds and publishes the app on every push to `dev` or `main`. To host it at another path, change `base` in `vite.config.ts`.
