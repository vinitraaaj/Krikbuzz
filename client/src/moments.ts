import type { Ball } from '../../shared/types';

export function moments(ball: Ball) {
  // Strike may already have rotated. Only the batter credited on this ball counts.
  const { state, batRuns } = ball;
  const batter = state.batters.find((b) => b.id === ball.batterId);
  const milestone = batter && [100, 50].find((n) => batter.runs >= n && batter.runs - batRuns < n);
  const first = state.completedInnings[0];
  const winner =
    state.status === 'complete' && first && state.runs !== first.runs
      ? state.runs > first.runs
        ? state.battingTeamId
        : first.teamId
      : null;
  return { winner, batter, milestone };
}

export type Cue =
  | 'win'
  | 'tie'
  | 'century'
  | 'fifty'
  | 'wicket'
  | 'six'
  | 'four'
  | 'break'
  | 'lastOver'
  | 'over'
  | 'run';

// One reaction per ball, with the physical impact independent of the reaction.
export function reaction(ball: Ball): Cue | null {
  const { winner, milestone } = moments(ball);
  if (ball.state.status === 'complete') return winner ? 'win' : 'tie';
  if (milestone) return milestone === 100 ? 'century' : 'fifty';
  if (ball.kind === 'wicket') return 'wicket';
  if (ball.batRuns === 6) return 'six';
  if (ball.batRuns === 4) return 'four';
  if (ball.state.status === 'innings_break') return 'break';
  if (ball.legal && ball.state.legalBalls === 24) return 'lastOver';
  if (ball.legal && ball.state.legalBalls % 6 === 0) return 'over';
  return ball.batRuns > 0 ? 'run' : null;
}
