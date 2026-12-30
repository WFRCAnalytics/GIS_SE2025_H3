# Open Questions

Found in the code review of December 30, 2026 and left for later. None is a bug in the code. Each needs a decision about what should count. Counts are for the level 9 hexagons, with the source data cached on that date.

After changing 1 or 2, rerun `index.R` and `centers_analysis.R`, then `npm test`, `npm run check:python` and `npm run check:duckdb` in `_app/`.

## 1. Which health care facilities count as destinations?

`index.R` leaves out home health agencies and assisted living, but still counts three similar license types:

| License type | Facilities | Why it is doubtful |
|---|---|---|
| Personal Care Agency | 104 | Appear to be mostly offices that send caregivers to homes. 89 of their 95 hexagons have no other counted facility. |
| Nursing Care Facility | 77 | People live there, much like assisted living. |
| Small Health Care Facility | 5 | Same. |

- **Suggested:** add all three to the `LICENSE_TYPE NOT IN (...)` filter of the `health` layer.
- **Effect:** hexagons with health care go from 286 to 125. No Destinations score moves by more than 0.034.
- **Docs to fix either way:** `README.md` and `D_VARIABLE_CALCULATIONS.md` say urgent care and clinics are included. The source has no such license types, so ordinary doctors' offices are missing. The technical reference also says personal care agencies share buildings with full medical facilities, which the hexagon counts do not support.

## 2. Which schools count as high schools?

The filter is `SchoolLevel LIKE '%high%'`.

- **Missing:** K-12 schools (`SchoolLevel = 'K12'`). Ten are regular, appear to be in person and have at least 20 students in grade 12: Providence Hall, American Leadership Academy, American Preparatory Academy (Accelerated School), Spectrum Academy (NSL and Pleasant Grove), Venture Academy, Davinci Academy, Freedom Preparatory Academy, ThrivePoint Academy and Walden School of Liberal Arts.
- **Counted, but doubtful:** 20 residential treatment centers (`SchoolType = 'Residential Treatment'`) and a few online programs, such as USD Online, Weber Online 9-12 and Canyons Virtual Academy.
- **Suggested:** add those K-12 schools, and leave out residential treatment and online programs. `OnlineSchool` is rarely filled in, so online schools have to be excluded by name. Check the list of names first.
- **Effect:** hexagons with a high school go from 180 to 170, or slightly fewer without the online programs. No Destinations score moves by more than 0.027.

## 3. What does 1.8 jobs per household stand for?

The app calls 1.8 the regional average of jobs per household. The data gives:

| Area | Jobs per household | Jobs per home, occupied or not |
|---|---|---|
| Original WFRC grid | 1.95 | 1.81 |
| Whole map | 1.91 | 1.76 |

So 1.8 matches jobs per home. Density uses homes, so it fits there. Diversity uses households, so it is slightly off.

- **First:** find out where 1.8 came from. If it is an official WFRC figure, cite it.
- **Suggested:** keep 1.8 and correct the wording in `_app/src/lib/variables.ts` and `_app/src/methods/content.ts`, for example "1.8 jobs for each household, close to the regional average of 1.9".
- **Effect of using 1.91 for Diversity instead:** the unsmoothed score of the average resident's hexagon would move by about 0.01.
