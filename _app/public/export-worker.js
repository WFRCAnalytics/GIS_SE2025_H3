// Writes one GeoPackage, shapefile or file geodatabase with GDAL's browser build.
// This is a classic worker because GDAL loads itself with importScripts.
function listFiles(FS, folder) {
  return FS.readdir(folder)
    .filter((name) => name !== '.' && name !== '..')
    .flatMap((name) => {
      const path = `${folder}/${name}`;
      return FS.isDir(FS.stat(path).mode) ? listFiles(FS, path) : [path];
    });
}

self.onmessage = async ({ data }) => {
  try {
    importScripts(`${data.path}/gdal3.js`);
    const gdal = await self.initGdalJs({ path: data.path, useWorker: false });
    const { FS } = gdal.Module;
    self.postMessage({ step: 'writing' });

    const opened = await gdal.open(new File([data.geojson], 'hexagons.geojson'));
    const source = opened.datasets[0];
    const options = ['-f', data.driver, '-nln', data.layer, '-a_srs', 'EPSG:4326'];
    // Geodatabases and GeoPackages declare one shape type for the whole layer
    if (data.driver !== 'ESRI Shapefile') options.push('-nlt', 'MULTIPOLYGON');
    await gdal.ogr2ogr(source, options, data.name);
    await gdal.close(source);

    const files = {};
    for (const path of listFiles(FS, '/output')) {
      // ArcGIS and QGIS can drop features when they use the spatial index GDAL
      // writes for geodatabases (see index.R), so it is left out here too.
      if (path.endsWith('.spx')) continue;
      files[path.slice('/output/'.length)] = FS.readFile(path);
    }
    self.postMessage({ files }, Object.values(files).map((f) => f.buffer));
  } catch (error) {
    self.postMessage({ error: (error && error.message) || String(error) });
  }
};
