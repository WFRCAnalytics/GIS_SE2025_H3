"""Run the DuckDB shown on the Methods pages and compare it with the published file.

    pip install duckdb
    npm run check:duckdb
"""
import json
import math
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import duckdb

APP = Path(__file__).resolve().parent.parent
RESULTS = {
    "density": "density_smoothed", "mix": "diversity_smoothed", "streets": "design_smoothed",
    "destinations": "destinations_smoothed", "transit": "transit_dist_raw", "income": "demographics_smoothed",
    "income_mix": "income_diversity_smoothed", "rental": "attainability_index_smoothed",
}


def check(item):
    name, steps = item
    db = duckdb.connect(config={"threads": 2})
    for step in steps:
        if isinstance(step, str):
            result = db.execute(step)
    ours = dict(result.fetchall())
    published = db.execute(f"SELECT hex_id, {RESULTS[name]} FROM hex WHERE total_jobs IS NOT NULL").fetchall()
    # Five hexagons at the edge have no zone data, which index.R leaves blank
    blank = lambda v: v is None or math.isnan(v)
    blanks = sum(blank(ours.get(h)) != blank(v) for h, v in published)
    off = sum(abs(ours[h] - v) > 1e-6 * max(1, abs(v)) for h, v in published if not blank(v) and not blank(ours.get(h)))
    return name, len(published), blanks, off


if __name__ == "__main__":
    script = "import('./src/methods/duckdb.ts').then((m) => console.log(JSON.stringify(m.DUCKDB)))"
    code = json.loads(subprocess.run(["node", "-e", script], cwd=APP, capture_output=True, encoding="utf8", check=True).stdout)
    assert code.keys() == RESULTS.keys()
    os.chdir(APP.parent)
    failed = False
    with ThreadPoolExecutor(3) as pool:
        for name, count, blanks, off in pool.map(check, code.items()):
            failed |= bool(blanks or off)
            print(f"{name:13}{count} hexagons, {off} values differ, {blanks} blanks differ", flush=True)
    sys.exit(failed)
