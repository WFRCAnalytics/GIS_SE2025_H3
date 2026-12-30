import { createHash } from 'node:crypto';
import { cpSync, createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Plugin } from 'vite';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const megabytes = (file: string) => {
  const path = here(`../_output/${file}`);
  return existsSync(path) ? `${(statSync(path).size / 1e6).toFixed(1)} MB` : '';
};

// GDAL's browser build is loaded by a classic worker (public/export-worker.js),
// so its files are copied next to the app as they are instead of being bundled.
const GDAL_FILES = ['gdal3.js', 'gdal3WebAssembly.wasm', 'gdal3WebAssembly.data'];
const gdalDir = here('./node_modules/gdal3.js/dist/package/');
function gdal(): Plugin {
  let outDir = '';
  return {
    name: 'copy-gdal',
    configResolved(config) {
      outDir = here(`./${config.build.outDir}/gdal/`);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = GDAL_FILES.find((f) => req.url?.split('?')[0].endsWith(`/gdal/${f}`));
        if (!file) return next();
        const type = file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';
        res.setHeader('Content-Type', type);
        createReadStream(gdalDir + file).pipe(res);
      });
    },
    closeBundle() {
      for (const f of GDAL_FILES) cpSync(gdalDir + f, outDir + f);
    },
  };
}

const dataVersion = createHash('sha256');
for (const level of ['l9', 'l8', 'l7', 'l6']) dataVersion.update(readFileSync(here(`./public/data/${level}.bin`)));

// Only the official site (VITE_CHANNEL=release, see src/lib/release.ts) may be listed by
// search engines. The development site and local builds ask them to stay away.
const channel = (): Plugin => ({
  name: 'channel',
  transformIndexHtml: () => (process.env.VITE_CHANNEL === 'release' ? [] : [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex, nofollow' }, injectTo: 'head' }]),
});

// BASE is set for GitHub Pages (/GIS_SE2025_H3/). The default keeps every address relative.
export default defineConfig({
  base: process.env.BASE ?? './',
  plugins: [svelte(), gdal(), channel()],
  define: {
    __GPKG_SIZE__: JSON.stringify(megabytes('wfrc_se_2025_rtp23.gpkg')),
    __DATA_VERSION__: JSON.stringify(dataVersion.digest('hex').slice(0, 10)),
    __GDB_SIZE__: JSON.stringify(megabytes('wfrc_se_2025_rtp23.gdb.zip')),
  },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
});
