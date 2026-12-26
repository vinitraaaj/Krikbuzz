"""Read only. Compare all innings after a release backup with the persisted scorebook."""
import collections
import json
from pathlib import Path
import sqlite3
import sys

def connect(path):
    return sqlite3.connect(Path(path).resolve().as_uri() + '?mode=ro', uri=True)

backup = connect(sys.argv[1])
cutoff = backup.execute("select max(seq) from balls where match_id='demo'").fetchone()[0] or 0
if len(sys.argv)>3:
    assert int(sys.argv[3])>=cutoff
    cutoff=int(sys.argv[3])
db = connect(sys.argv[2])
db.execute("begin")
counts = collections.Counter()
summaries = {}
for (raw,) in db.execute("select payload from summaries where match_id='demo'"):
    s = json.loads(raw)
    summaries[s['cycle'], s['innings']] = s
    counts['historical upgrades'] += bool(s.get('backfilled'))
    counts['all SmolLM2 summaries'] += s.get('model') == 'SmolLM2-135M-Instruct-Q4_K_M'
print('Cutoff',cutoff,'total innings',len(summaries))
problems = []
last_miss = cutoff
first_miss = None
for (raw,) in db.execute("select payload from balls where match_id='demo' and seq>? order by seq", (cutoff,)):
    ball = json.loads(raw)
    state = ball['state']
    counts['deliveries'] += 1
    assert ball['seq'] == cutoff + counts['deliveries'], 'Non-contiguous replay'
    assert ball['commentary'].strip(), 'Empty commentary'
    if ball['commentarySource'] == 'vps_llm':
        assert ball['commentaryModel'] == 'SmolLM2-135M-Instruct-Q4_K_M'
    if ball.get('initialCommentarySource', ball['commentarySource']) == 'vps_llm':
        counts['initial SmolLM2 calls'] += 1
    else:
        first_miss = first_miss or ball['seq']
        last_miss = ball['seq']
    counts['stored SmolLM2 calls'] += ball['commentarySource'] == 'vps_llm'
    if state['status']=='live':
        continue
    counts['new innings'] += 1
    s = summaries.get((ball['cycle'],ball['innings']),{})
    print('Match',ball['cycle'],'innings',ball['innings'],'seq',ball['seq'],s.get('source'),s.get('highlights'))
    if (s.get('source')!='ai' or s.get('seq')!=ball['seq'] or s.get('backfilled') is not False or
        s.get('model')!='SmolLM2-135M-Instruct-Q4_K_M' or len(s.get('highlights',[]))!=3):
        problems.append(ball['seq'])
        continue
    score,leader,power=s['highlights']
    batters=state['batters']
    best=max(batters,key=lambda x:(x['runs'],-x['balls']))
    fours=sum(x['fours'] for x in batters)
    sixes=sum(x['sixes'] for x in batters)
    assert f"{state['runs']}/{state['wickets']}" in score and state['overs']+' over' in score
    assert (state['result'] or f"Australia need {state['runs']+1} to win") in score
    if best['runs']:
        assert best['name'] in leader and f"{best['balls']} ball" in leader and str(best['runs']) in leader
    else:
        assert 'extras' in leader or 'No batter' in leader
    assert f'{fours} four' in power and f'{sixes} six' in power and f'{fours*4+sixes*6} runs' in power
    counts['verified'] += 1
end = cutoff + counts['deliveries']
if first_miss:
    print('First and last provisional sequences', first_miss, last_miss)
print('Consecutive first-publication SmolLM2 calls through', end, end - last_miss)
print(dict(counts),'missing or pending',problems)
print('Archive left', sum(1 for s in summaries.values() if s.get('model')!='SmolLM2-135M-Instruct-Q4_K_M' and not s.get('pending')))
print('Pending commentary across all matches', db.execute("select count(*) from pending_calls").fetchone()[0])
print('Ready calls', db.execute("select count(line) from prepared_commentary").fetchone()[0])
assert counts['new innings'] and not problems
