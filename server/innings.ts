import { compileGrammar, complete } from './local-call.js';
import type { MatchState } from '../shared/types.js';
import { TEAMS } from './engine.js';

// The model generates three clauses in a single constrained completion.
// Only the server can supply names, totals, results and batting figures.
export function inningsPlan(s: MatchState) {
  if (s.status === 'live') throw Error('Innings still in progress');
  const team = Object.values(TEAMS).find((t) => t.id === s.battingTeamId)!.name;
  const [best, second] = s.batters
    .filter((b) => b.balls > 0 || b.runs > 0)
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const tied = best?.runs === second?.runs;
  const fours = s.batters.reduce((n, b) => n + b.fours, 0);
  const sixes = s.batters.reduce((n, b) => n + b.sixes, 0);
  const boundaryRuns = 4 * fours + 6 * sixes;
  const slots: Record<string, string> = {
    TEAM: team,
    SCORE: s.runs + '/' + s.wickets,
    OVERS: s.overs + (s.legalBalls === 6 ? ' over' : ' overs'),
    PLAYER: best?.name ?? '',
    RUNS: String(best?.runs ?? 0),
    BALLS: (best?.balls ?? 0) + (best?.balls === 1 ? ' ball' : ' balls'),
    FOURS: fours + (fours === 1 ? ' four' : ' fours'),
    SIXES: sixes + (sixes === 1 ? ' six' : ' sixes'),
    POWER: boundaryRuns + ' runs',
  };
  const lead = tied
    ? ['shared top spot', 'finished joint top scorer']
    : ['top-scored', 'led the batting', 'topped the scoring'];
  const lines = [
    compileGrammar([
      ['TEAM ', ['finished on', 'posted', 'made'], ' SCORE ', ['in', 'after'], ' OVERS.'],
      ['After OVERS, TEAM ', ['had', 'finished on'], ' SCORE.'],
    ]),
    !best?.runs
      ? compileGrammar(
          s.runs
            ? [['All runs ', ['came from', 'were scored as'], ' extras.']]
            : [['No batter ', ['scored', 'made a run'], '.']],
        )
      : compileGrammar([
          ['PLAYER ', lead, ' with RUNS ', ['from', 'off'], ' BALLS.'],
          ['With RUNS ', ['from', 'off'], ' BALLS, PLAYER ', lead, '.'],
        ]),
    compileGrammar([
      ['FOURS and SIXES ', ['accounted for', 'brought', 'added up to'], ' POWER.'],
      ['TEAM ', ['scored', 'collected'], ' POWER ', ['from', 'through'], ' FOURS and SIXES.'],
    ]),
  ];
  const grammar =
    'root ::= ' + lines.map((l) => '(' + l.grammar.slice('root ::= '.length) + ')').join(' "|" ');
  const regex = new RegExp('^' + lines.map((l) => l.regex.source.slice(1, -1)).join('\\|') + '$');
  const prompt =
    'Write 3 short cricket highlights separated by |. Use capital placeholders. ' +
    JSON.stringify(slots);
  function render(text: string) {
    if (!regex.test(text)) throw Error('Invalid innings highlights');
    const result = text.split('|').map((line) => line.replace(/\b[A-Z]+\b/g, (k) => slots[k] ?? k));
    result[0] +=
      ' ' + (s.innings === 1 ? 'Australia need ' + (s.runs + 1) + ' to win.' : s.result + '.');
    return result;
  }
  return { grammar, regex, prompt, render };
}

export async function draftInnings(socket: string, s: MatchState) {
  const plan = inningsPlan(s);
  return complete(socket, plan.prompt, plan, 128, 25000);
}
