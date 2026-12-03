# Era adjustment

Since the historical ratings reach back to 1950, the all-time lists filled with the 1950s: Fangio, Ascari, González, Farina and Behra took five of the first twelve places, and the three best cars were from 1951–1955. This study asks why, and what makes a rating point worth the same in every era.

## The finding

Races only compare drivers who met, so no result can say how a driver of 1955 would fare against one of 2025; any comparison across eras rests on an assumption. The ratings against the level of the leading field (the 1,000 reference) already assume that the leading field has the same level in every era. They did not assume anything about its spread, and the spread is what differed: the leading drivers of the 1950s were about twice as far apart as today's, so the same standing above the field showed as about twice the points.

The site now also assumes that **the leading drivers of every era are equally spread out**, and measures every driver against the season's **regular drivers**, those who started at least half of its races. A driver's displayed rating is `1000 + (s̄ / s_t)(r_t − B_t)`: `B_t` is the median of the regular drivers (followed with a 20-weekend half-life), `s_t` the spread between the quartiles of the 10 highest-rated regular drivers (smoothed both ways with a 60-weekend half-life) and `s̄` its average over 2014–2025 (`site/js/rating-reference.js`). The regulars rather than the highest-rated entrants because the fields of the 1950s were full of part-time and amateur entrants, who pulled the level down and lifted every regular of the decade. The displayed ratings of cars keep their spread: how far one car stood from the others is what a car rating measures, and no scale of the leading cars' spread balanced the eras. The ranking of the best cars of all time is adjusted on its own (below).

## Three measures, two of which use no such assumption

| Seasons | Scale applied, against 1994–2026 | Scale the age curve implies | Teammate gap, against the 2010s |
| --- | --- | --- | --- |
| 1950–1969 | 0.46 | 0.41 (0.37–0.46) | 4.4 (1950s), 3.5 (1960s) |
| 1970–1993 | 0.61 | 0.68 (0.59–0.76) | 2.2 (1970s), 2.6 (1980s) |
| 1994–2026 | 1 | 1 | 1.9 (1990s) to 1.0 (2020s) |

- **The age curve** ([rating-spread.json](rating-spread.json)): drivers rise when young and fall when old. If they age alike in every era, the size of that curve in points shows what a point is worth. A regular driver's rating changed from one season to the next in 1950–1969 by a size (the rise at 18–29 minus the fall at 34 and over) of 9.3 ± 1.0 points, against 5.7 ± 0.7 in 1970–1993 and 3.8 ± 0.5 since 1994. The range in brackets is one standard error of the size. The scale applied lies inside that range for both eras.
- **The gap between teammates in the same car** ([teammate-gaps.json](teammate-gaps.json)): the median qualifying gap between two drivers of one team and one chassis, from F1DB's times, with no rating involved. It was 4.4 times today's in the 1950s. This is an upper bound on the spread of talent, since older cars also varied more from lap to lap and from car to car.
- **The scale applied** is the spread of the leading regular drivers itself, by decade: 0.39 in the 1950s, 0.42 in the 1960s, 0.52 to 0.64 from the 1970s to the 1990s, 0.81 in the 2000s, 0.93 in the 2010s and about 1.03 since 2020 ([rating-spread.json](rating-spread.json)).

## Were the early races more random?

Part of the 1950s spread could be chance rather than talent: unreliable cars, amateur entrants and long, dangerous circuits make results noisier. [noise_by_era.py](noise_by_era.py) fits the historical model on 1950–1993 with the noise of the weekends before 1980 widened by a factor (the timing noise widened and the finishing-order odds flattened alike), holds out every fourth weekend of 1950–1979 (79 of them), and scores the held-out comparisons ([noise-by-era.json](noise-by-era.json)):

| Factor | Held-out loss (qualifying, race pace, order) | Total | Leaders' spread, 1950s ÷ 1980–1993 |
| --- | --- | --- | --- |
| 1 | 4.049, 2.630, 0.583 | 7.262 | 1.54 |
| 1.25 | 3.791, 2.625, 0.553 | 6.969 | 1.46 |
| 1.5 | 3.662, 2.669, 0.541 | **6.872** | 1.41 |
| 2 | 3.574, 2.805, 0.542 | 6.920 | 1.34 |
| 2.5 | 3.582, 2.950, 0.553 | 7.086 | 1.28 |

The early races were noisier: a factor of 1.5 predicts the held-out comparisons best (qualifying and finishing order gain most; race pace, from few race times before 1982, is best near 1.25). But it explains only about a quarter of the extra spread of the 1950s (the ratio falls from 1.54 to 1.41), so the scale is needed either way. The published model does not yet use the factor: adopting it changes every rating before 1980 and needs the full refit (about an hour), and the display scale would then adapt to the smaller spread by itself.

## Are the rankings balanced across eras?

[measure_decade_balance.mjs](measure_decade_balance.mjs) counts, for each decade, the 50 best drivers whose peak falls in it and the 30 best car-seasons, against the places an even chance gives each driver with a peak, or each season, and their average place ([decade-balance.json](decade-balance.json)). Average place is out of 50 for drivers and out of 30 for cars.

| Decade | Drivers, the site | Even chance | Average place | Drivers, against the 20 highest-rated | Cars, the site | Even chance | Average place |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1950s | 5 | 2.8 | 17.2 | 8 | 3 | 3.9 | 11.7 |
| 1960s | 6 | 3.9 | 22.3 | 7 | 3 | 3.9 | 9.3 |
| 1970s | 7 | 8.7 | 24.0 | 7 | 4 | 3.9 | 16.0 |
| 1980s | 7 | 7.3 | 29.4 | 6 | 4 | 3.9 | 22.3 |
| 1990s | 9 | 9.9 | 23.2 | 7 | 7 | 3.9 | 14.9 |
| 2000s | 4 | 4.4 | 35.5 | 4 | 2 | 3.9 | 24.5 |
| 2010s | 7 | 7.6 | 27.0 | 6 | 4 | 3.9 | 12.8 |
| 2020s | 5 | 5.5 | 28.2 | 5 | 3 | 2.7 | 15.0 |

Measured against the regular drivers, every decade from the 1970s holds close to its even share of the 50 best drivers, and none sits far above or below the middle on average (a random spread gives each decade about 25.5, give or take 5 to 7 with so few drivers). The 1950s and 1960s keep 11 places against an even chance of 7: with seven to ten races a season, only drivers with long careers reach 20 starts and a run of 10 races, and those were mostly the established leaders, so their drivers with a peak are a selection of the best. Against the 20 highest-rated entrants, the amateurs of the 1950s lowered the decade's level and it held 8 places.

The best cars are ranked season by season ([car-seasons.js](../../site/js/car-seasons.js)). A car's dominance in a season is its chance, in the model's own odds, of finishing ahead of each of the five highest-rated other cars with equal drivers. It is then measured against the three most dominant cars of every season within five years, on the scale of 2014–2025. This assumes that **the best cars of every era were equally dominant**, so the ranking cannot say that one era was closer than another. Every decade holds within two places of an even share except the 1990s, which hold 7 against 3.9. The table is the same with one, three or five cars per season; an era of eight years either side instead of five moves places to the 2010s.

Ranking each team once by its best run of races gave the 1950s 7 of the 30 places and the first three: the 1951 Alfa Romeo, the 1952 Ferrari and the 1955 Mercedes. Three scales of the leading cars' spread, measured on the season's regular cars, did not balance it either; each moved the excess elsewhere (scaled by the 5 best, the 1980s held 9 places against an even chance of 3.9).

The ranking depends on how the model divides a result between driver and car. When both drivers of a team are rated among the best of their time, as at McLaren in 1988, they take much of the credit and the car ranks lower than its wins suggest.

## What the rankings show

The all-time rankings now use the era-adjusted ratings and a sustained peak: the best average over 10 rated Grands Prix in a row (half a season today, a season and a half in the 1950s), with no break longer than a season, so that one flattering weekend cannot lead them. Each place has a range: the places the driver takes under three ways of comparing eras (this one, the best single weekend, and the same run against the level alone). A driver's peak also has its dominance: the average chance, in the model's own odds over the same races, of finishing ahead of each of the five highest-rated other drivers of the time in equal cars.

With these, the first ten drivers are Schumacher, Verstappen, Fangio, Ascari, Senna, Clark, Moss, Alonso, Rindt and Stewart. Schumacher and Fangio are first to third under all three methods; Verstappen's place ranges from 2nd to 11th, because it rests most on the assumption.

## Reproduction

```sh
node research/era-adjustment/measure_rating_spread.mjs
node research/era-adjustment/measure_decade_balance.mjs
python3 research/era-adjustment/measure_teammate_gaps.py <folder of the unpacked F1DB CSV release>
node research/retrospective-refit/export_full_history.mjs
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python3 research/era-adjustment/noise_by_era.py
```

The first reads the published ratings, the second the F1DB release (`f1db-csv.zip`, as `data/NOTICE.md` names it), the third writes the evidence the fourth fits. The noise study runs its five fits in parallel and takes a few minutes per fit.
