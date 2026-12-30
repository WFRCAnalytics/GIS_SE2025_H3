"""Run the Python shown on the Methods pages and compare it with the published file.

    pip install geopandas h3
    npm run check:python
"""
import json
import os
import subprocess
import sys
import warnings
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
RESULTS = {
    "density": "density_smoothed", "mix": "diversity_smoothed", "streets": "design_smoothed",
    "destinations": "destinations_smoothed", "transit": "transit_dist_raw", "income": "demographics_smoothed",
    "income_mix": "income_diversity_smoothed", "rental": "attainability_index_smoothed",
}


def check(item):
    name, steps = item
    warnings.filterwarnings("ignore")
    os.chdir(APP.parent)
    scope = {}
    exec("\n\n".join(steps), scope)
    hexes = scope["hexes"]
    ours, published = scope[name].reindex(hexes.index), hexes[RESULTS[name]]
    # Five hexagons at the edge have no zone data, which index.R leaves blank
    known = hexes["total_jobs"].notna()
    ours, published = ours[known], published[known]
    blanks = int((ours.isna() != published.isna()).sum())
    off = int(((ours - published).abs() > 1e-6 * published.abs().clip(lower=1)).sum())
    return name, len(ours), blanks, off


if __name__ == "__main__":
    script = "import('./src/methods/python.ts').then((m) => console.log(JSON.stringify(m.PYTHON)))"
    code = json.loads(subprocess.run(["node", "-e", script], cwd=APP, capture_output=True, text=True, check=True).stdout)
    assert code.keys() == RESULTS.keys()
    failed = False
    with ProcessPoolExecutor(4) as pool:
        for name, count, blanks, off in pool.map(check, code.items()):
            failed |= bool(blanks or off)
            print(f"{name:13}{count} hexagons, {off} values differ, {blanks} blanks differ")
    sys.exit(failed)
