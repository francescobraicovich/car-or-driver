"""The qualifying gap between two teammates in the same car (the same chassis entered by the same team), by decade: a measure of how far
apart drivers were that uses no rating at all. Each pair is compared in the last qualifying session both drove; gaps of 5% or more (a
problem, not pace) are left out, and the Indianapolis 500 too. Reads the F1DB CSV release (the folder of the unpacked f1db-csv.zip) and writes
research/era-adjustment/teammate-gaps.json.

    python3 research/era-adjustment/measure_teammate_gaps.py <folder of the F1DB CSV release>
"""
import csv
import json
import statistics
import sys
from collections import defaultdict
from pathlib import Path

LARGEST_GAP_PERCENT = 5
REFERENCE_DECADE = 2010

source = Path(sys.argv[1])


def table(name):
    with open(source / name, encoding='utf-8') as file:
        return list(csv.DictReader(file))


team = {}
for row in table('f1db-seasons-entrants-drivers.csv'):
    for race_round in filter(None, row['rounds'].split(';')):
        team[(row['year'], race_round, row['driverId'], row['constructorId'])] = row['entrantId']
races = {row['id']: row for row in table('f1db-races.csv')}
cars = defaultdict(list)
for row in table('f1db-races-qualifying-results.csv'):
    if races[row['raceId']]['grandPrixId'] == 'indianapolis':
        continue
    sessions = {session: int(row[session + 'Millis']) for session in ('q3', 'q2', 'q1') if row.get(session + 'Millis')}
    if row['timeMillis'] and not sessions:
        sessions['time'] = int(row['timeMillis'])
    if sessions:
        cars[(row['raceId'], row['constructorId'], team.get((row['year'], row['round'], row['driverId'], row['constructorId'])))].append(sessions)
gaps = defaultdict(list)
for (race, _, _), entries in cars.items():
    if len(entries) != 2:
        continue
    first, second = entries
    for session in ('q3', 'q2', 'q1', 'time'):
        if session in first and session in second:
            gap = 100 * abs(first[session] - second[session]) / min(first[session], second[session])
            if gap < LARGEST_GAP_PERCENT:
                gaps[int(races[race]['year']) // 10 * 10].append(gap)
            break
reference = statistics.median(gaps[REFERENCE_DECADE])
result = {
    'source': 'F1DB CSV release (github.com/f1db/f1db), CC BY 4.0',
    'referenceDecade': REFERENCE_DECADE,
    'decades': [
        {'decade': decade, 'pairs': len(values), 'medianGapPercent': round(statistics.median(values), 3),
         'relativeToReference': round(statistics.median(values) / reference, 2)}
        for decade, values in sorted(gaps.items())
    ],
}
Path('research/era-adjustment/teammate-gaps.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result, indent=2))
