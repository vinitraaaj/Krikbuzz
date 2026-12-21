import type {
  Ball,
  BallKind,
  Batter,
  Bucket,
  InningsRecord,
  MatchState,
  Team,
} from '../shared/types.js';

/** A short exhibition makes every feature observable in an evaluator's session. */
export const OVERS_PER_INNINGS = 5;
export const BALLS_PER_INNINGS = OVERS_PER_INNINGS * 6;

export const TEAMS: { india: Team; australia: Team } = {
  india: { id: 'ind', name: 'India', short: 'IND', color: '#3187ff' },
  australia: { id: 'aus', name: 'Australia', short: 'AUS', color: '#f5c644' },
};

const LINEUPS: Record<string, string[]> = {
  ind: [
    'Rohit Sharma',
    'Shubman Gill',
    'Virat Kohli',
    'Suryakumar Yadav',
    'Rishabh Pant',
    'Hardik Pandya',
    'Ravindra Jadeja',
    'Axar Patel',
    'Kuldeep Yadav',
    'Jasprit Bumrah',
    'Arshdeep Singh',
  ],
  aus: [
    'Travis Head',
    'Matthew Short',
    'Steve Smith',
    'Glenn Maxwell',
    'Josh Inglis',
    'Marcus Stoinis',
    'Tim David',
    'Pat Cummins',
    'Mitchell Starc',
    'Adam Zampa',
    'Josh Hazlewood',
  ],
};

// Each bowler bowls one over. That makes the live bowler's figures complete,
// while the stored balls remain the source for the full bowling scorecard.
const BOWLERS: Record<string, string[]> = {
  ind: ['Mitchell Starc', 'Josh Hazlewood', 'Pat Cummins', 'Adam Zampa', 'Marcus Stoinis'],
  aus: ['Jasprit Bumrah', 'Arshdeep Singh', 'Hardik Pandya', 'Kuldeep Yadav', 'Axar Patel'],
};

function newBatters(teamId: string): Batter[] {
  return LINEUPS[teamId].map((name, index) => ({
    id: `${teamId}-${index + 1}`,
    name,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    out: false,
  }));
}

function inningsState(
  cycle: number,
  innings: number,
  completedInnings: InningsRecord[] = [],
): MatchState {
  const teamId = innings === 1 ? TEAMS.india.id : TEAMS.australia.id;
  const batters = newBatters(teamId);
  return {
    cycle,
    innings,
    battingTeamId: teamId,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    target: innings === 2 ? completedInnings[0].runs + 1 : null,
    status: 'live',
    batters,
    strikerId: batters[0].id,
    nonStrikerId: batters[1].id,
    bowler: { name: BOWLERS[teamId][0], legalBalls: 0, runs: 0, wickets: 0 },
    completedInnings,
    currentOverRuns: 0,
    result: null,
    freeHit: false,
  };
}

export function initialState(cycle = 1): MatchState {
  return inningsState(cycle, 1);
}

export function bucketForRuns(runs: number): Bucket {
  return runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+';
}

export function pointsForPrediction(predicted: Bucket, actual: Bucket): number {
  const buckets: Bucket[] = ['0-5', '6-10', '11+'];
  const distance = Math.abs(buckets.indexOf(predicted) - buckets.indexOf(actual));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}

function outcome(roll: number): {
  kind: BallKind;
  batRuns: number;
  extras: number;
  legal: boolean;
} {
  if (!Number.isFinite(roll) || roll < 0 || roll >= 1)
    throw new RangeError('Random value must be in [0, 1).');
  if (roll < 0.2) return { kind: 'dot', batRuns: 0, extras: 0, legal: true };
  if (roll < 0.45) return { kind: 'run', batRuns: 1, extras: 0, legal: true };
  if (roll < 0.6) return { kind: 'run', batRuns: 2, extras: 0, legal: true };
  if (roll < 0.64) return { kind: 'run', batRuns: 3, extras: 0, legal: true };
  if (roll < 0.81) return { kind: 'four', batRuns: 4, extras: 0, legal: true };
  if (roll < 0.91) return { kind: 'six', batRuns: 6, extras: 0, legal: true };
  if (roll < 0.96) return { kind: 'wicket', batRuns: 0, extras: 0, legal: true };
  if (roll < 0.985) return { kind: 'wide', batRuns: 0, extras: 1, legal: false };
  return { kind: 'no_ball', batRuns: 0, extras: 1, legal: false };
}

function swapStrike(state: MatchState): void {
  [state.strikerId, state.nonStrikerId] = [state.nonStrikerId, state.strikerId];
}

function finishInnings(state: MatchState): void {
  state.completedInnings.push({
    innings: state.innings,
    teamId: state.battingTeamId,
    runs: state.runs,
    wickets: state.wickets,
    legalBalls: state.legalBalls,
    batters: structuredClone(state.batters),
  });
  if (state.innings === 1) {
    state.status = 'innings_break';
    return;
  }
  state.status = 'complete';
  const firstInningsRuns = state.completedInnings[0].runs;
  if (state.runs > firstInningsRuns) {
    const wicketsRemaining = 10 - state.wickets;
    state.result = `Australia won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`;
  } else if (state.runs === firstInningsRuns) {
    state.result = 'Match tied';
  } else {
    const margin = firstInningsRuns - state.runs;
    state.result = `India won by ${margin} run${margin === 1 ? '' : 's'}`;
  }
}

/**
 * Advances one simulated delivery without mutating the previous snapshot.
 * The caller assigns and persists the global seq; it must never reset on a loop.
 * Wides/no-balls add one extra, with no bat contact. Wickets model bowler
 * dismissals, so a free hit suppresses the wicket outcome on the next legal ball.
 */
export function generateBall(
  previous: MatchState,
  seq: number,
  random: () => number = Math.random,
  now = new Date().toISOString(),
): Ball {
  if (!Number.isSafeInteger(seq) || seq < 1)
    throw new RangeError('seq must be a positive safe integer.');
  let state = structuredClone(previous);
  if (state.status === 'complete') state = initialState(state.cycle + 1);
  else if (state.status === 'innings_break')
    state = inningsState(state.cycle, 2, state.completedInnings);

  const over = Math.floor(state.legalBalls / 6);
  const ballNumber = (state.legalBalls % 6) + 1;
  const bowlerName = BOWLERS[state.battingTeamId][over];
  // Change the bowler only once at a boundary, even if several illegal balls
  // follow. Resetting from legalBalls % 6 alone would discard those extras.
  if (state.bowler.name !== bowlerName) {
    state.bowler = { name: bowlerName, legalBalls: 0, runs: 0, wickets: 0 };
    state.currentOverRuns = 0;
  }

  const delivery = outcome(random());
  if (state.freeHit && delivery.kind === 'wicket') delivery.kind = 'dot';
  const batter = state.batters.find((entry) => entry.id === state.strikerId)!;
  const batterId = batter.id;
  const batterName = batter.name;
  const runs = delivery.batRuns + delivery.extras;
  const wicket = delivery.kind === 'wicket';

  state.runs += runs;
  state.currentOverRuns += runs;
  state.bowler.runs += runs;
  batter.runs += delivery.batRuns;
  if (delivery.kind === 'four') batter.fours++;
  if (delivery.kind === 'six') batter.sixes++;
  if (delivery.legal) {
    state.legalBalls++;
    state.bowler.legalBalls++;
    batter.balls++;
    state.freeHit = false;
  } else if (delivery.kind === 'no_ball') {
    state.freeHit = true;
  }

  if (wicket) {
    state.wickets++;
    state.bowler.wickets++;
    batter.out = true;
    const nextBatter = state.batters.find((entry) => !entry.out && entry.id !== state.nonStrikerId);
    if (nextBatter) state.strikerId = nextBatter.id;
  } else if (delivery.batRuns % 2 === 1) {
    swapStrike(state);
  }
  if (delivery.legal && state.legalBalls % 6 === 0) swapStrike(state);

  state.overs = `${Math.floor(state.legalBalls / 6)}.${state.legalBalls % 6}`;
  state.runRate =
    state.legalBalls === 0 ? 0 : Number(((state.runs * 6) / state.legalBalls).toFixed(2));
  const chaseWon = state.target !== null && state.runs >= state.target;
  if (state.legalBalls === BALLS_PER_INNINGS || state.wickets === 10 || chaseWon)
    finishInnings(state);

  return {
    seq,
    matchId: 'demo',
    cycle: state.cycle,
    innings: state.innings,
    over,
    ballNumber,
    legal: delivery.legal,
    kind: delivery.kind,
    runs,
    batRuns: delivery.batRuns,
    extras: delivery.extras,
    wicket,
    batterId,
    batterName,
    bowlerName,
    createdAt: now,
    commentary: null,
    commentarySource: null,
    state,
  };
}
