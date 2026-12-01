# Era adjustment

Since the historical ratings reach back to 1950, the all-time lists filled with the 1950s: Fangio, Ascari, González, Farina and Behra took five of the first twelve places, and the three best cars were from 1951–1955. This study asks why, and what makes a rating point worth the same in every era.

## The finding

Races only compare drivers who met, so no result can say how a driver of 1955 would fare against one of 2025; any comparison across eras rests on an assumption. The ratings against the level of the leading field (the 1,000 reference) already assume that the leading field has the same level in every era. They did not assume anything about its spread, and the spread is what differed: the leading drivers of the 1950s were about twice as far apart as today's, so the same standing above the field showed as about twice the points.

The site now also assumes that **the leading drivers of every era are equally spread out**. A driver's displayed rating is `1000 + (s̄ / s_t)(r_t − B_t)`: `B_t` is the level of the leading field, `s_t` the spread between the quartiles of the 10 highest-rated drivers (smoothed both ways with a 60-weekend half-life) and `s̄` its average over 2014–2025 (`site/js/rating-reference.js`). Cars keep their spread: how far one car stood from the others is what a car rating measures, and the spread of the leading cars shows no trend across eras.

## Three measures, two of which use no such assumption

| Seasons | Scale applied, against 1994–2026 | Scale the age curve implies | Teammate gap, against the 2010s |
| --- | --- | --- | --- |
| 1950–1969 | 0.51 | 0.44 (0.39–0.49) | 4.4 (1950s), 3.5 (1960s) |
| 1970–1993 | 0.62 | 0.68 (0.61–0.78) | 2.2 (1970s), 2.6 (1980s) |
| 1994–2026 | 1 | 1 | 1.9 (1990s) to 1.0 (2020s) |

- **The age curve** ([rating-spread.json](rating-spread.json)): drivers rise when young and fall when old. If they age alike in every era, the size of that curve in points shows what a point is worth. A regular driver's rating changed from one season to the next by +4.5 points at 18–29 and −4.4 at 34 and over in 1950–1969 (a size of 8.9 ± 1.0), against 5.7 ± 0.7 in 1970–1993 and 3.9 ± 0.4 since 1994. The range in brackets is one standard error of the size. The scale applied lies at the edge of that range for 1950–1969 and inside it for 1970–1993.
- **The gap between teammates in the same car** ([teammate-gaps.json](teammate-gaps.json)): the median qualifying gap between two drivers of one team and one chassis, from F1DB's times, with no rating involved. It was 4.4 times today's in the 1950s. This is an upper bound on the spread of talent, since older cars also varied more from lap to lap and from car to car.
- **The scale applied** is the spread of the leading drivers itself, by decade: 0.45 in the 1950s and 1960s, 0.52 to 0.64 from the 1970s to the 1990s, 0.82 in the 2000s, 0.93 in the 2010s and about 1.03 since 2020 ([rating-spread.json](rating-spread.json)).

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

## What the rankings show

The all-time rankings now use the era-adjusted ratings and a sustained peak: the best average over 10 rated Grands Prix in a row (half a season today, a season and a half in the 1950s), with no break longer than a season, so that one flattering weekend cannot lead them. Each place has a range: the places the driver takes under three ways of comparing eras (this one, the best single weekend, and the same run against the level alone). A driver's peak also has its dominance: the average chance, in the model's own odds over the same races, of finishing ahead of each of the five highest-rated other drivers of the time in equal cars.

With these, the first ten drivers are Fangio, Verstappen, Ascari, Schumacher, Moss, Clark, Senna, Rindt, Alonso and Farina. Fangio is first under all three methods; Verstappen's place ranges from 2nd to 12th, because it rests most on the assumption.

## Reproduction

```sh
node research/era-adjustment/measure_rating_spread.mjs
python3 research/era-adjustment/measure_teammate_gaps.py <folder of the unpacked F1DB CSV release>
node research/retrospective-refit/export_full_history.mjs
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python3 research/era-adjustment/noise_by_era.py
```

The first reads the published ratings, the second the F1DB release (`f1db-csv.zip`, as `data/NOTICE.md` names it), the third writes the evidence the fourth fits. The noise study runs its five fits in parallel and takes a few minutes per fit.
