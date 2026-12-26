import { Trophy } from 'lucide-react';
import type { Ball } from '../../shared/types';
import { Bowled } from './Bowled';
import './celebration.css';

export function Celebration({ ball }: { ball: Ball }) {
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
  if (winner || milestone) {
    const theme = winner ? 'victory' : milestone === 100 ? 'century' : 'fifty';
    const nation = winner === 'ind' ? 'India' : 'Australia';
    const detail = milestone && batter ? batter.name + ' · ' + batter.runs : state.result;
    return (
      <div className={'honour ' + theme} aria-hidden="true">
        <div className="honour-art">
          {winner ? <Trophy strokeWidth={1.7} /> : <strong>{milestone}</strong>}
          <div className="honour-copy">
            <b>{winner ? nation + ' win!' : milestone === 100 ? 'Century!' : 'Fifty!'}</b>
            <small>{detail}</small>
          </div>
        </div>
        {winner ? (
          Array.from({ length: 42 }, (_, i) => (
            <i
              key={i}
              style={{ left: ((i * 37) % 100) + '%', animationDelay: ((i * 71) % 800) + 'ms' }}
            />
          ))
        ) : (
          <div className="salute">
            {Array.from({ length: 16 }, (_, i) => (
              <i key={i} style={{ transform: 'rotate(' + i * 22.5 + 'deg)' }} />
            ))}
          </div>
        )}
      </div>
    );
  }
  if (ball.kind === 'wicket') return <Bowled />;
  if (batRuns !== 4 && batRuns !== 6) return null;
  return (
    <div aria-hidden="true" className={`boundary hit-${batRuns}`}>
      <span>
        {batRuns === 4 ? 'FOUR' : 'SIX'}
        <b>!</b>
      </span>
      <i />
      {Array.from({ length: 16 }, (_, i) => (
        <em key={i} style={{ transform: 'rotate(' + i * 22.5 + 'deg)' }} />
      ))}
    </div>
  );
}
