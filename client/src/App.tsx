import { SoundControls } from './SoundControls';
import { Celebration } from './Celebration';
import { alertStatus, togglePush } from './wicketPush';
import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  LogOut,
  MessageCircle,
  Mic,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import type {
  AskResponse,
  AuthResponse,
  Ball,
  Bucket,
  ChatMessage,
  LeaderboardEntry,
  Match,
  Prediction,
  PredictionWindow,
} from '../../shared/types';
import { api, post, readAuth, saveAuth, useLiveMatch, type Connection, type Summary } from './api';

type Tab = 'Live' | 'Commentary' | 'Scorecard' | 'Insights';
const shortName = (name: string) =>
  name
    .split(' ')
    .map((part, index, list) => (index === list.length - 1 ? part : `${part[0]}.`))
    .join(' ');
const clock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const time = (value: string) => clock.format(new Date(value));
const ballLabel = (ball: Ball) =>
  ball.wicket
    ? 'W'
    : ball.kind === 'wide'
      ? 'Wd'
      : ball.kind === 'no_ball'
        ? 'Nb'
        : String(ball.runs);
const fallbackComment = (ball: Ball) =>
  ball.wicket
    ? `${ball.batterName} is out. A wicket for ${ball.bowlerName}.`
    : ball.kind === 'wide'
      ? `Wide delivery. ${ball.runs} extra run${ball.runs === 1 ? '' : 's'} added.`
      : ball.kind === 'no_ball'
        ? `No ball. ${ball.runs} run${ball.runs === 1 ? '' : 's'} added to the score.`
        : ball.runs === 0
          ? `${ball.batterName} faces a dot ball from ${ball.bowlerName}.`
          : `${ball.batterName} adds ${ball.runs} run${ball.runs === 1 ? '' : 's'} off ${ball.bowlerName}.`;
function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}
function BallChip({ ball, small = false }: { ball: Ball; small?: boolean }) {
  return (
    <span
      className={`ball-chip ${small ? 'small' : ''} kind-${ball.kind}`}
      title={`${ball.over}.${ball.ballNumber}: ${ballLabel(ball)}`}
    >
      {ballLabel(ball)}
    </span>
  );
}
function TeamMark({ id, small = false }: { id: string; small?: boolean }) {
  return (
    <img
      alt=""
      className={`crest ${id} ${small ? 'small' : ''}`}
      src={id === 'ind' ? '/india.svg' : '/australia.svg'}
    />
  );
}
function SectionLabel({ children }: { children: React.ReactNode }) {
  return <span className="section-label">{children}</span>;
}

const destinations = [
  ['main', 'Match', Radio],
  ['predictions', 'Predict', Zap],
  ['ask-match', 'Ask', Sparkles],
  ['rankings', 'Ranks', Trophy],
  ['fan-chat', 'Chat', MessageCircle],
] as const;
function readSection() {
  return destinations.find(([id]) => location.hash === '#' + id)?.[0] ?? 'main';
}
export default function App() {
  const live = useLiveMatch();
  const [auth, setAuth] = useState<AuthResponse | null>(readAuth);
  const [listening, setListening] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [section, setSection] = useState(readSection);
  useEffect(() => {
    function sync() {
      setSection(readSection());
      document.querySelector('main')?.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const [tab, setTab] = useState<Tab>('Live');
  const [expires, setExpires] = useState(0);
  const [pushBusy, setPushBusy] = useState(false);
  const alerts = expires > Date.now();
  const [toast, setToast] = useState('');

  const match = live.match;
  const showToast = (message: string) => setToast(message);
  useEffect(() => {
    const expire = () => {
      setAuth(null);
      saveAuth(null);
      setToast('Your session has expired. Sign in to join the action again.');
    };
    window.addEventListener('krikbuzz:session-expired', expire);
    return () => window.removeEventListener('krikbuzz:session-expired', expire);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (pushBusy) return;
    let stopped = false;
    const sync = () =>
      void alertStatus()
        .then((value) => {
          if (!stopped) setExpires(value);
        })
        .catch(() => {});
    sync();
    window.addEventListener('focus', sync);
    return () => {
      stopped = true;
      window.removeEventListener('focus', sync);
    };
  }, [pushBusy]);
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(() => setExpires(0), Math.max(0, expires - Date.now()));
    return () => clearTimeout(timer);
  }, [expires]);
  async function toggleAlerts() {
    setPushBusy(true);
    try {
      const end = await togglePush(alerts);
      setExpires(end);
      showToast(
        end
          ? 'Wicket alerts on for 15 minutes, even with the tab closed. Tap the bell to stop.'
          : 'Wicket alerts turned off.',
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Push unavailable. Please retry.');
    } finally {
      setPushBusy(false);
    }
  }
  async function signOut() {
    const current = auth;
    setAuth(null);
    saveAuth(null);
    if (current) {
      try {
        await post('/api/auth/logout', {}, current.token);
      } catch {
        /* Local logout remains available offline. Sessions expire on the server. */
      }
    }
    showToast('You have signed out.');
  }
  const currentBalls = match
    ? live.balls.filter(
        (ball) => ball.cycle === match.state.cycle && ball.innings === match.state.innings,
      )
    : [];
  const connectionLabel: Record<Connection, string> = {
    live: 'Live connection',
    connecting: 'Connecting',
    'catching-up': 'Catching up',
    reconnecting: 'Reconnecting',
    offline: 'Offline scorecard',
  };

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to match
      </a>
      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="/" aria-label="Krikbuzz Live home">
            <img className="brand-icon" src="/icon.svg?v=6" alt="" />
            <span>
              krikbuzz<span className="brand-live">live</span>
            </span>
          </a>
          <div className="header-actions">
            <SoundControls
              ball={live.lastEvent}
              active={!listening && live.connection === 'live'}
            />
            <button
              className={`icon-button alert-button ${alerts ? 'active' : ''}`}
              aria-label={
                alerts ? 'Turn off wicket alerts' : 'Enable background wicket alerts for 15 minutes'
              }
              title={alerts ? 'Stop wicket alerts' : 'Background wicket alerts · 15 minutes'}
              aria-pressed={alerts}
              disabled={pushBusy}
              onClick={() => void toggleAlerts()}
            >
              <Bell size={19} />
              {alerts && <span className="notification-dot" />}
            </button>
            <span className="header-action-divider" />
            {auth ? (
              <>
                <span className="user-avatar" title={auth.user.name}>
                  {auth.user.name[0].toUpperCase()}
                </span>
                <button className="signout-button" onClick={signOut} aria-label="Sign out">
                  <LogOut size={17} />
                </button>
              </>
            ) : (
              <button
                className="button button-dark header-signin"
                onClick={() => setAuthOpen(true)}
              >
                <span className="sr-only">Join the action</span>
                <span aria-hidden="true">Sign in</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="main" tabIndex={0} className="page-shell" data-view={section}>
        <div className="page-intro">
          <div>
            <h1>
              {match?.teamA.name ?? 'India'} <span>vs</span> {match?.teamB.name ?? 'Australia'}
            </h1>
          </div>
          {match && (
            <span className="viewers">
              <Users size={16} /> {match.viewerCount} watching
            </span>
          )}
          <div
            className={`connection-pill ${live.connection}`}
            role="status"
            aria-label={connectionLabel[live.connection]}
          >
            {live.connection === 'offline' ? <WifiOff size={14} /> : <Radio size={14} />}
            <span>{connectionLabel[live.connection]}</span>
            {live.connection === 'live' && <span className="connection-ping" />}
          </div>
        </div>
        {live.connection === 'offline' && (
          <div className="notice offline-notice">
            <WifiOff size={17} />
            <span>
              You’re offline. Your last saved scorecard is here
              {live.savedAt ? ` · saved at ${time(live.savedAt)}` : ''}. We’ll catch up on every
              ball when you’re back.
            </span>
          </div>
        )}
        {live.error && live.connection !== 'offline' && (
          <div className="notice error-notice" role="alert">
            <CircleHelp size={17} />
            <span>{live.error}</span>
            <button onClick={live.retry}>
              Retry <RefreshCw size={13} />
            </button>
          </div>
        )}
        {!match ? (
          <LoadingMatch retry={live.retry} error={Boolean(live.error)} />
        ) : (
          <>
            <ScoreHero
              event={live.lastEvent}
              match={match}
              balls={currentBalls}
              connection={live.connection}
            />
            <div className="content-grid">
              <div className="main-column">
                <nav className="match-nav" aria-label="Match view">
                  {(['Live', 'Commentary', 'Scorecard', 'Insights'] as Tab[]).map((item) => (
                    <button
                      key={item}
                      onClick={() => setTab(item)}
                      className={tab === item ? 'selected' : ''}
                      aria-pressed={tab === item}
                    >
                      {item === 'Live' && <span className="nav-live-dot" />}
                      {item === 'Commentary' ? (
                        <>
                          <span aria-hidden="true">Feed</span>
                          <span className="sr-only">Commentary</span>
                        </>
                      ) : (
                        item
                      )}
                    </button>
                  ))}
                  <span className="nav-seq" title="Last applied delivery sequence">
                    Demo #{match.state.cycle} · Seq {match.lastSeq.toLocaleString()}
                  </span>
                </nav>
                {tab === 'Live' && (
                  <>
                    <div className="two-up">
                      <OverCard balls={currentBalls} />
                      <MomentumCard match={match} balls={currentBalls} />
                    </div>
                    <Commentary
                      balls={currentBalls}
                      limit={8}
                      onExpand={() => setTab('Commentary')}
                      ai={match.aiStatus === 'connected'}
                      connection={live.connection}
                    />
                  </>
                )}
                {tab === 'Commentary' && (
                  <Commentary
                    balls={currentBalls}
                    ai={match.aiStatus === 'connected'}
                    connection={live.connection}
                  />
                )}
                {tab === 'Scorecard' && <Scorecard match={match} />}
                {tab === 'Insights' && (
                  <Insights match={match} balls={currentBalls} summaries={live.summaries} />
                )}
                <div className="transparency-bar">
                  <ShieldCheck size={15} />
                  <span>Always-live simulation. Every score comes from the scorebook.</span>
                  <button onClick={() => setTab('Insights')}>
                    How it’s going <ArrowUpRight size={13} />
                  </button>
                </div>
              </div>
              <aside className="sidebar" aria-label="Match interactions">
                <Predictions
                  auth={auth}
                  match={match}
                  onAuth={() => setAuthOpen(true)}
                  disabled={live.connection === 'offline'}
                />
                <AskMatch
                  listening={listening}
                  setListening={setListening}
                  auth={auth}
                  onAuth={() => setAuthOpen(true)}
                  disabled={live.connection === 'offline'}
                />
                <Leaderboard entries={live.leaderboard} userId={auth?.user.id} />
                <FanChat
                  auth={auth}
                  messages={live.chat}
                  onAuth={() => setAuthOpen(true)}
                  disabled={live.connection === 'offline'}
                  ai={match.aiStatus === 'connected'}
                />
              </aside>
            </div>
          </>
        )}
        <footer className="site-footer">
          <a className="footer-brand" href="/">
            krikbuzz <span>live.</span>
          </a>

          <span className="footer-right">5-over exhibition · Simulated live match</span>
        </footer>
      </main>
      {match && (
        <nav className="mobile-match-nav" aria-label="Match sections">
          {destinations.map(([id, title, Icon]) => (
            <a
              key={id}
              href={'#' + id}
              aria-current={section === id ? 'page' : undefined}
              onClick={() => {
                if (id === 'main') setTab('Live');
                document.querySelector('main')?.scrollTo(0, 0);
              }}
            >
              <Icon size={21} />
              {title}
            </a>
          ))}
        </nav>
      )}
      {authOpen && (
        <AuthDialog
          onClose={() => setAuthOpen(false)}
          onSuccess={(value) => {
            setAuth(value);
            saveAuth(value);
            setAuthOpen(false);
            showToast(`You’re in, ${value.user.name}. Make your next-over call.`);
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
          <button aria-label="Dismiss notification" onClick={() => setToast('')}>
            <X size={15} />
          </button>
        </div>
      )}
    </>
  );
}

function LoadingMatch({ retry, error }: { retry: () => void; error: boolean }) {
  return (
    <div className="loading-match" aria-live="polite">
      <div className="loading-orbit">
        <Activity size={32} />
      </div>
      <h2>{error ? 'The connection needs a moment.' : 'Finding your seat at the match.'}</h2>
      <p>
        {error
          ? 'Check that the match server is running, then try again.'
          : 'Connecting to the live scorebook…'}
      </p>
      {error && (
        <button className="button button-dark" onClick={retry}>
          Reconnect <RefreshCw size={15} />
        </button>
      )}
      <div className="skeleton-row">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

function ScoreHero({
  event,
  match,
  balls,
  connection,
}: {
  event: Ball | null;
  match: Match;
  balls: Ball[];
  connection: Connection;
}) {
  const { state } = match;
  const batting = state.battingTeamId === match.teamA.id ? match.teamA : match.teamB;
  const bowling = state.battingTeamId === match.teamA.id ? match.teamB : match.teamA;
  const batters = state.batters.filter(
    (batter) => batter.id === state.strikerId || batter.id === state.nonStrikerId,
  );
  const last = balls.slice(-6);
  const remaining = Math.max(0, 30 - state.legalBalls);
  const ballsLeft = `${remaining} ${remaining === 1 ? 'ball' : 'balls'}`;
  const required = state.target ? Math.max(0, state.target - state.runs) : null;
  return (
    <section id="match-top" className="score-hero" aria-label="Live scoreboard">
      <div className="scoreboard">
        <div className="hero-top">
          {' '}
          {connection === 'live' && event?.seq === match.lastSeq && (
            <Celebration key={event.seq} ball={event} />
          )}
          <span>
            {state.status === 'complete'
              ? 'Result'
              : state.status === 'innings_break'
                ? 'Innings break'
                : state.innings === 1
                  ? '1st innings'
                  : '2nd innings'}
          </span>
          <span>{match.venue} · 5 overs</span>
        </div>
        <div className="team-row">
          <TeamMark id={batting.id} />
          <strong>{batting.short}</strong>
          <span className="score-number">
            {state.runs}
            <span>/{state.wickets}</span>
          </span>
          <span className="overs">{state.overs} ov</span>
        </div>
        <div className="team-row opponent">
          <TeamMark id={bowling.id} small />
          <strong>{bowling.short}</strong>
          {state.innings === 2 && state.completedInnings[0] ? (
            <>
              <b>
                {state.completedInnings[0].runs}/{state.completedInnings[0].wickets}
              </b>
              <span className="overs">
                {Math.floor(state.completedInnings[0].legalBalls / 6)}.
                {state.completedInnings[0].legalBalls % 6} ov
              </span>
            </>
          ) : (
            <span className="waiting">Yet to bat</span>
          )}
        </div>
        <div className="hero-match-note">
          <span className={`match-note-dot ${state.status === 'complete' ? 'finished' : ''}`} />
          {state.result ||
            (state.status === 'innings_break'
              ? `${bowling.name} need ${state.runs + 1} to win`
              : required !== null
                ? `${batting.name} need ${required} ${required === 1 ? 'run' : 'runs'} from ${ballsLeft}`
                : `${batting.name} batting · ${ballsLeft} remaining`)}
          <span className="hero-rr">
            CRR <strong>{state.runRate.toFixed(2)}</strong>
            {state.target && remaining > 0 && (
              <>
                {' '}
                <span className="rr-divider" /> RRR{' '}
                <strong>{(((required || 0) * 6) / remaining).toFixed(2)}</strong>
              </>
            )}
          </span>
        </div>
      </div>
      <div className="players">
        <div className="hero-bottom">
          <div className="active-batters">
            <div className="crease-label">
              At the crease <span>Runs (balls)</span>
            </div>
            {batters.map((batter) => (
              <div className="active-batter" key={batter.id}>
                <span
                  className={batter.id === state.strikerId ? 'striker-bat' : 'non-striker'}
                  role={batter.id === state.strikerId ? 'img' : undefined}
                  aria-label={batter.id === state.strikerId ? 'On strike' : undefined}
                >
                  {batter.id === state.strikerId ? <span className="bat-icon" /> : <span />}
                </span>
                <span>{shortName(batter.name)}</span>
                <strong>
                  {batter.runs}
                  <small>({batter.balls})</small>
                </strong>
              </div>
            ))}
          </div>
        </div>
        <div className="hero-recent">
          <span>Recent</span>
          <div>
            {last.length ? (
              last.map((ball) => <BallChip ball={ball} key={ball.seq} small />)
            ) : (
              <span className="first-ball-note">First ball coming up</span>
            )}
          </div>
        </div>
      </div>
      <div className="hero-bottomline">
        <span>
          <span className="bowling-label">Bowling</span> {state.bowler.name}{' '}
          <strong>
            {state.bowler.wickets}–{state.bowler.runs}
          </strong>
          <span className="bowler-overs">
            ({Math.floor(state.bowler.legalBalls / 6)}.{state.bowler.legalBalls % 6})
          </span>
        </span>
      </div>
    </section>
  );
}

function OverCard({ balls }: { balls: Ball[] }) {
  const last = balls.at(-1);
  const thisOver = last ? balls.filter((ball) => ball.over === last.over) : [];
  const overRuns = thisOver.reduce((sum, ball) => sum + ball.runs, 0);
  const legal = thisOver.filter((ball) => ball.legal).length;
  return (
    <section className="panel over-panel">
      <div className="panel-heading">
        <SectionLabel>Current over</SectionLabel>
        <span className="over-number">{last ? `OVER ${last.over + 1}` : 'OVER 1'}</span>
      </div>
      <div className="over-balls">
        {thisOver.map((ball) => (
          <BallChip ball={ball} key={ball.seq} />
        ))}
        {Array.from({ length: Math.max(0, 6 - legal) }).map((_, i) => (
          <span className="ball-empty" key={`empty${i}`}>
            {legal + i + 1}
          </span>
        ))}
      </div>
      <div className="over-bottom">
        <span>
          <strong>{overRuns}</strong> run{overRuns === 1 ? '' : 's'} this over
        </span>
        <span>
          {thisOver.filter((ball) => ball.wicket).length} wicket
          {thisOver.filter((ball) => ball.wicket).length === 1 ? '' : 's'}
        </span>
      </div>
    </section>
  );
}
function MomentumCard({ match, balls }: { match: Match; balls: Ball[] }) {
  const boundaries = balls.filter((ball) => ball.kind === 'four' || ball.kind === 'six').length;
  const dots = balls.filter((ball) => ball.kind === 'dot').length;
  const boundaryRuns = balls
    .filter((ball) => ball.kind === 'four' || ball.kind === 'six')
    .reduce((sum, ball) => sum + ball.batRuns, 0);
  const percentage = match.state.runs ? Math.round((boundaryRuns / match.state.runs) * 100) : 0;
  return (
    <section className="panel momentum-panel">
      <div className="panel-heading">
        <SectionLabel>Innings pulse</SectionLabel>
        <Activity size={16} />
      </div>
      <div className="pulse-content">
        <div className="pulse-stat">
          <strong>{boundaries}</strong>
          <span>{boundaries === 1 ? 'boundary' : 'boundaries'}</span>
        </div>
        <svg
          className="pulse-chart"
          viewBox="0 0 144 48"
          role="img"
          aria-label="Runs from recent deliveries"
        >
          <defs>
            <linearGradient id="pulseFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#00745d" stopOpacity=".4" />
              <stop offset="100%" stopColor="#00745d" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d={`M 0 46 ${balls
              .slice(-14)
              .map(
                (ball, i, items) =>
                  `L ${(i * 144) / Math.max(items.length - 1, 1)} ${42 - Math.min(ball.runs, 6) * 6}`,
              )
              .join(' ')} L 144 48 Z`}
            fill="url(#pulseFill)"
          />
          <polyline
            points={balls
              .slice(-14)
              .map(
                (ball, i, items) =>
                  `${(i * 144) / Math.max(items.length - 1, 1)},${42 - Math.min(ball.runs, 6) * 6}`,
              )
              .join(' ')}
            fill="none"
            stroke="#00745d"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <div className="over-bottom">
        <span>
          {dots} dot ball{dots === 1 ? '' : 's'}
        </span>
        <span>
          <strong>{percentage}%</strong> boundary runs
        </span>
      </div>
    </section>
  );
}
function Commentary({
  balls,
  limit,
  onExpand,
  ai,
  connection,
}: {
  balls: Ball[];
  limit?: number;
  onExpand?: () => void;
  ai: boolean;
  connection: Connection;
}) {
  const newest = [...balls].reverse().slice(0, limit);
  return (
    <section className="panel commentary-panel">
      <div className="commentary-title">
        <div>
          <h2>
            Ball by ball
            <span className="live-title-dot" />
          </h2>
        </div>
        <span className="subtle-badge">
          <Sparkles size={12} />
          {newest.some((ball) =>
            ['ai', 'ai_batch', 'groq_generated', 'trigram', 'vps_llm'].includes(
              ball.commentarySource ?? '',
            ),
          )
            ? 'AI commentary'
            : 'Scorebook commentary'}
        </span>
      </div>
      <div className="timeline">
        {!newest.length ? (
          <div className="empty-state">
            <Radio size={23} />
            <strong>Ready for the first delivery.</strong>
            <p>The scorebook updates about every 2.6 seconds.</p>
          </div>
        ) : (
          newest.map((ball, index) => (
            <article className={`timeline-item ${index === 0 ? 'latest' : ''}`} key={ball.seq}>
              <div className="timeline-time">
                <strong>
                  {ball.over}.{ball.ballNumber}
                </strong>
                <span>{time(ball.createdAt)}</span>
              </div>
              <div className="timeline-marker">
                <BallChip ball={ball} />
              </div>
              <div className="timeline-copy">
                <div className="timeline-copy-heading">
                  <strong>
                    {ball.bowlerName.split(' ').at(-1)} to {ball.batterName.split(' ').at(-1)}
                  </strong>
                  {ball.kind === 'six' ? (
                    <span className="event-tag six-tag">SIX!</span>
                  ) : ball.kind === 'four' ? (
                    <span className="event-tag four-tag">FOUR</span>
                  ) : ball.wicket ? (
                    <span className="event-tag wicket-tag">WICKET</span>
                  ) : null}
                  {index === 0 && connection === 'live' && <span className="just-in">JUST IN</span>}
                </div>
                <p>{ball.commentary || fallbackComment(ball)}</p>
                <div className="timeline-meta">
                  <span>
                    {ball.state.runs}/{ball.state.wickets}
                  </span>
                  <span className="tiny-dot" />
                  <span>
                    {ball.commentarySource === 'trigram'
                      ? 'Word model · awaiting SmolLM2'
                      : ball.commentarySource === 'vps_llm'
                        ? 'AI · SmolLM2'
                        : ball.commentarySource === 'groq_generated'
                          ? 'Groq · generated call'
                          : ball.commentarySource === 'ai_batch'
                            ? 'AI · delivery batch'
                            : ball.commentarySource === 'ai_library'
                              ? 'Reviewed phrase library'
                              : ball.commentarySource === 'ai'
                                ? 'AI · ball data only'
                                : ball.commentarySource === 'template'
                                  ? 'From the scorebook'
                                  : ai
                                    ? 'AI commentary pending'
                                    : 'From the scorebook'}
                  </span>
                </div>
              </div>
            </article>
          ))
        )}
      </div>
      {onExpand && balls.length > limit! && (
        <button className="full-width-link" onClick={onExpand}>
          All commentary <ArrowDown size={14} />
        </button>
      )}
    </section>
  );
}

function Predictions({
  auth,
  match,
  onAuth,
  disabled,
}: {
  auth: AuthResponse | null;
  match: Match;
  onAuth: () => void;
  disabled: boolean;
}) {
  const [window, setWindow] = useState<PredictionWindow | null>(null);
  const windowIdentity = useRef('');
  const [receipt, setReceipt] = useState<Prediction | null>(null);
  const accepted =
    receipt && receipt.userId === auth?.user.id && receipt.cycle === window?.cycle ? receipt : null;
  const sameOver =
    accepted && accepted.innings === window?.innings && accepted.over === window?.over;
  const pick = window?.prediction ?? (sameOver ? accepted : null);
  const [bucket, setBucket] = useState<Bucket | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void api<PredictionWindow>('/api/matches/demo/predictions', {}, auth?.token)
      .then((value) => {
        if (active) {
          const identity = `${auth?.user.id || 'guest'}:${value.cycle}:${value.innings}:${value.over}`;
          setWindow(value);
          if (value.prediction || identity !== windowIdentity.current)
            setBucket(value.prediction?.bucket || null);
          windowIdentity.current = identity;
          setError('');
        }
      })
      .catch((failure) => {
        if (active && !disabled)
          setError(failure instanceof Error ? failure.message : 'Could not load your prediction.');
      });
    return () => {
      active = false;
    };
  }, [auth, match.lastSeq, disabled]);
  const over = window ? window.over + 1 : Math.min(5, Math.floor(match.state.legalBalls / 6) + 2);
  async function predict() {
    if (!auth) {
      onAuth();
      return;
    }
    if (!bucket || !window) return;
    setBusy(true);
    setError('');
    try {
      const { prediction } = await post<{ prediction: Prediction }>(
        '/api/matches/demo/predictions',
        { cycle: window.cycle, innings: window.innings, over: window.over, bucket },
        auth.token,
      );
      // A new delivery can move the window while this POST is in flight.
      // Keep the server's receipt independent of the next available over.
      setReceipt(prediction);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save your prediction.');
    } finally {
      setBusy(false);
    }
  }
  const locked = Boolean(pick);
  return (
    <section
      id="predictions"
      className="prediction-card"
      data-window={window && [window.cycle, window.innings, window.over].join('-')}
    >
      <div className="prediction-heading">
        <span className="prediction-icon">
          <Zap size={17} fill="currentColor" />
        </span>
        <h2>Predictions</h2>
        <span className="points-badge">+10 PTS</span>
      </div>
      <p>
        Predict the runs in over <strong>{over}</strong>
        {window && window.innings !== match.state.innings ? ` · innings ${window.innings}` : ''}.
      </p>
      <div className="prediction-options" role="group" aria-label="Runs bucket for next over">
        {(['0-5', '6-10', '11+'] as Bucket[]).map((option) => (
          <button
            key={option}
            aria-pressed={(locked ? pick?.bucket : bucket) === option}
            className={(locked ? pick?.bucket : bucket) === option ? 'chosen' : ''}
            onClick={() => setBucket(option)}
            disabled={locked || disabled || busy}
          >
            <strong>{option.replace('-', '–')}</strong>
            <span>runs</span>
            {(locked ? pick?.bucket : bucket) === option && <Check size={12} />}
          </button>
        ))}
      </div>
      <button
        className={`button prediction-submit ${locked ? 'locked' : ''}`}
        disabled={disabled || busy || locked || (!bucket && Boolean(auth))}
        onClick={() => void predict()}
      >
        {busy ? (
          <Spinner />
        ) : locked ? (
          <>
            <ShieldCheck size={15} />
            Your call is locked
          </>
        ) : (
          <>
            {' '}
            {auth ? 'Lock my prediction' : 'Sign in to predict'}
            <ArrowRight size={16} />
          </>
        )}
      </button>
      {accepted && (
        <p role="status" className="prediction-receipt">
          Locked · innings {accepted.innings}, over {accepted.over + 1} · {accepted.bucket} runs
        </p>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="prediction-footnote">
        <Clock3 size={12} />
        {locked ? 'Scored when the over ends.' : 'Locks on the first ball. Go with your gut.'}
      </div>
      <details className="prediction-rules">
        <summary>
          How points work <ChevronDown size={12} />
        </summary>
        <p>
          10 points for the right bucket, 3 for a neighbouring bucket. One call per fan per over.
          Predictions are final once submitted.
        </p>
      </details>
    </section>
  );
}

function AskMatch({
  listening,
  setListening,
  auth,
  onAuth,
  disabled,
}: {
  listening: boolean;
  setListening: (value: boolean) => void;
  auth: AuthResponse | null;
  onAuth: () => void;
  disabled: boolean;
}) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<AskResponse | null>(null);
  const [asked, setAsked] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const speechSupported =
    typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
  async function ask(text = question) {
    if (!auth) {
      onAuth();
      return;
    }
    if (!text.trim()) return;
    setBusy(true);
    setError('');
    setAsked(text);
    try {
      setAnswer(await post<AskResponse>('/api/matches/demo/ask', { question: text }, auth.token));
      setQuestion('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to answer right now.');
    } finally {
      setBusy(false);
    }
  }
  function dictate() {
    type SpeechEvent = { results: { [key: number]: { [key: number]: { transcript: string } } } };
    type Recognition = {
      lang: string;
      interimResults: boolean;
      onresult: ((event: SpeechEvent) => void) | null;
      onend: (() => void) | null;
      onerror: (() => void) | null;
      start: () => void;
    };
    const speechWindow = window as unknown as {
      SpeechRecognition?: new () => Recognition;
      webkitSpeechRecognition?: new () => Recognition;
    };
    const Constructor = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Constructor) return;
    const recognition = new Constructor();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      setQuestion(event.results[0][0].transcript);
      setListening(false);
    };
    recognition.onend = () => setListening(false);
    recognition.onerror = () => {
      setListening(false);
      setError('Voice input unavailable. You can type your question instead.');
    };
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
      setError('Voice input unavailable. You can type your question instead.');
    }
  }
  return (
    <section id="ask-match" className="panel ask-panel">
      <div className="ask-heading">
        <span className="ask-icon">
          <Sparkles size={20} />
        </span>
        <div>
          <h2>Ask the match</h2>
          <span>Questions may be sent to Groq.</span>
        </div>
        <span className="grounded-dot" title="Answers grounded in stored match data" />
      </div>
      {!answer && !busy && (
        <>
          <div className="question-suggestions">
            {['Who is the top scorer?', 'How many boundaries?'].map((text) => (
              <button key={text} onClick={() => void ask(text)} disabled={disabled}>
                {text}
                <ArrowUpRight size={12} />
              </button>
            ))}
          </div>
        </>
      )}
      {busy && (
        <div className="answer-loading" role="status">
          <Spinner />
          Checking the scorebook…
        </div>
      )}
      {answer && !busy && (
        <div className="ask-answer" aria-live="polite">
          <span className="asked-question">{asked}</span>
          <p>{answer.answer}</p>
          <details>
            <summary>
              <ShieldCheck size={11} />
              Scorebook · sequence {answer.seq}
              <ChevronDown size={11} />
            </summary>
            <ul>
              {answer.evidence.map((evidence, i) => (
                <li key={i}>{evidence}</li>
              ))}
            </ul>
          </details>
        </div>
      )}
      <form
        className="ask-input"
        onSubmit={(event) => {
          event.preventDefault();
          void ask();
        }}
      >
        <label className="sr-only" htmlFor="match-question">
          Ask a question about this match
        </label>
        <input
          id="match-question"
          placeholder={listening ? 'Listening…' : 'Ask a question…'}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={500}
          disabled={busy || disabled}
        />
        {speechSupported && (
          <button
            type="button"
            onClick={dictate}
            disabled={busy || disabled || listening}
            className={listening ? 'listening' : ''}
            aria-label="Dictate a question using your microphone"
          >
            <Mic size={15} />
          </button>
        )}
        <button
          type="submit"
          disabled={busy || disabled || !question.trim()}
          aria-label="Ask the match"
        >
          <ArrowUpRight size={17} />
        </button>
      </form>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="grounding-note">
        <ShieldCheck size={11} />
        Real match data. No made-up numbers.
      </div>
    </section>
  );
}

function Leaderboard({ entries, userId }: { entries: LeaderboardEntry[]; userId?: string }) {
  return (
    <section id="rankings" className="panel leaderboard-panel">
      <div className="panel-heading">
        <div className="label-with-icon">
          <Trophy size={16} />
          <h2>Leaderboard</h2>
        </div>
      </div>
      {!entries.length ? (
        <div className="leaderboard-empty">
          <span className="empty-podium">
            <span />
            <span />
            <span />
          </span>
          <strong>The top spot is open.</strong>
          <p>Make a prediction. Start your streak.</p>
        </div>
      ) : (
        <div className="leaderboard-list">
          {entries.slice(0, 5).map((entry, index) => (
            <div
              className={`leaderboard-row ${entry.userId === userId ? 'is-you' : ''}`}
              key={entry.userId}
            >
              <span className={`rank rank-${index}`}>{String(index + 1).padStart(2, '0')}</span>
              <span className={`leader-avatar avatar-${index % 3}`}>
                {entry.name[0].toUpperCase()}
              </span>
              <span className="leader-name">
                {entry.name}
                {entry.userId === userId && <small>YOU</small>}
                <small>
                  {entry.correct} right call{entry.correct === 1 ? '' : 's'}
                </small>
              </span>
              <strong>
                {entry.points}
                <small>pts</small>
              </strong>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function FanChat({
  auth,
  messages,
  onAuth,
  disabled,
  ai,
}: {
  auth: AuthResponse | null;
  messages: ChatMessage[];
  onAuth: () => void;
  disabled: boolean;
  ai: boolean;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages.length]);
  async function send() {
    if (!auth) {
      onAuth();
      return;
    }
    if (!text.trim()) return;
    setBusy(true);
    setError('');
    try {
      await post('/api/matches/demo/chat', { text }, auth.token);
      setText('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Message could not be sent.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="fan-chat" className="panel chat-panel">
      <div className="chat-heading">
        <div>
          <MessageCircle size={17} />
          <h2>Fan chat</h2>
        </div>
      </div>
      <div
        className="chat-messages"
        ref={list}
        role="log"
        tabIndex={0}
        aria-label="Fan chat messages"
        aria-live="polite"
      >
        {!messages.length ? (
          <div className="empty-chat">
            <Users size={24} />
            <strong>Every match needs a crowd.</strong>
            <p>Be the first voice in the stands.</p>
          </div>
        ) : (
          messages.map((message, index) => (
            <div
              className={`chat-message ${message.userId === auth?.user.id ? 'your-message' : ''}`}
              key={message.id}
            >
              <span className={`chat-avatar avatar-${index % 3}`}>
                {message.name[0].toUpperCase()}
              </span>
              <div>
                <div className="chat-message-head">
                  <strong>{message.name}</strong>
                  <time dateTime={message.createdAt}>{time(message.createdAt)}</time>
                </div>
                <p>{message.text}</p>
              </div>
            </div>
          ))
        )}
      </div>
      <form
        className="chat-input"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label className="sr-only" htmlFor="chat-message">
          Your message to the stands
        </label>
        <input
          id="chat-message"
          placeholder={auth ? 'Message…' : 'Sign in to chat'}
          value={text}
          maxLength={300}
          onChange={(event) => setText(event.target.value)}
          disabled={busy || disabled}
        />
        <button
          type="submit"
          aria-label="Send chat message"
          disabled={busy || disabled || (!text.trim() && Boolean(auth))}
        >
          {busy ? <Spinner /> : <Send size={15} />}
        </button>
      </form>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="chat-footnote">
        <ShieldCheck size={11} />
        {ai ? 'AI moderation may use Groq.' : 'Groq offline · hosted chat temporarily unavailable.'}
      </div>
    </section>
  );
}

function Scorecard({ match }: { match: Match }) {
  const { state } = match;
  const batters = state.batters.filter(
    (batter) =>
      batter.balls > 0 ||
      batter.id === state.strikerId ||
      batter.id === state.nonStrikerId ||
      batter.out,
  );
  return (
    <section className="panel scorecard-panel">
      <div className="commentary-title">
        <div>
          <h2>The scorebook</h2>
        </div>
        <span className="subtle-badge">Innings {state.innings}</span>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Batter</th>
              <th scope="col">R</th>
              <th scope="col">B</th>
              <th scope="col">4s</th>
              <th scope="col">6s</th>
              <th scope="col">SR</th>
            </tr>
          </thead>
          <tbody>
            {batters.map((batter) => (
              <tr key={batter.id}>
                <th scope="row">
                  <span>
                    {batter.name}
                    {batter.id === state.strikerId && <span className="strike-star">*</span>}
                  </span>
                  <small>{batter.out ? 'Out' : 'Not out'}</small>
                </th>
                <td>
                  <strong>{batter.runs}</strong>
                </td>
                <td>{batter.balls}</td>
                <td>{batter.fours}</td>
                <td>{batter.sixes}</td>
                <td>{batter.balls ? ((batter.runs * 100) / batter.balls).toFixed(1) : '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">
                Total{' '}
                <small>
                  {state.overs} overs · {state.wickets} wickets
                </small>
              </th>
              <td colSpan={5}>{state.runs}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="bowling-summary">
        <SectionLabel>Bowling</SectionLabel>
        <div>
          <strong>{state.bowler.name}</strong>
          <span>
            {state.bowler.wickets} wicket{state.bowler.wickets === 1 ? '' : 's'}{' '}
            <span className="tiny-dot" /> {state.bowler.runs} run
            {state.bowler.runs === 1 ? '' : 's'} <span className="tiny-dot" />{' '}
            {Math.floor(state.bowler.legalBalls / 6)}.{state.bowler.legalBalls % 6} overs
          </span>
        </div>
      </div>
      {state.completedInnings.length > 0 && (
        <div className="previous-innings">
          <SectionLabel>COMPLETED INNINGS</SectionLabel>
          {state.completedInnings.map((innings) => (
            <div key={innings.innings}>
              <span>
                Innings {innings.innings} ·{' '}
                {innings.teamId === match.teamA.id ? match.teamA.name : match.teamB.name}
              </span>
              <strong>
                {innings.runs}/{innings.wickets}
                <small>
                  {' '}
                  ({Math.floor(innings.legalBalls / 6)}.{innings.legalBalls % 6})
                </small>
              </strong>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Insights({
  match,
  balls,
  summaries,
}: {
  match: Match;
  balls: Ball[];
  summaries: Summary[];
}) {
  const max = Math.max(20, ...balls.map((ball) => ball.state.runs));
  const path = balls
    .map(
      (ball) => `${50 + (ball.state.legalBalls / 30) * 570},${195 - (ball.state.runs / max) * 155}`,
    )
    .join(' ');
  const fours = balls.filter((ball) => ball.kind === 'four').length;
  const sixes = balls.filter((ball) => ball.kind === 'six').length;
  const overs = Array.from({ length: 5 }, (_, index) => ({
    over: index,
    runs: balls.filter((ball) => ball.over === index).reduce((sum, ball) => sum + ball.runs, 0),
  }));
  const maxOver = Math.max(12, ...overs.map((over) => over.runs));
  const recent = [...summaries].sort((a, b) => b.cycle - a.cycle || b.innings - a.innings);
  const visibleSummaries = recent.slice(0, 2);
  return (
    <>
      <section className="panel insights-panel">
        <div className="commentary-title">
          <div>
            <SectionLabel>Run progression</SectionLabel>
            <h2>Runs tell a story.</h2>
          </div>
          <span className="chart-legend">
            <span />
            Innings {match.state.innings}
          </span>
        </div>
        <svg
          className="run-chart"
          viewBox="-20 0 700 240"
          role="img"
          aria-label={`Cumulative runs: ${match.state.runs} after ${match.state.overs} overs`}
        >
          <defs>
            <linearGradient id="runsArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#00745d" stopOpacity=".35" />
              <stop offset="100%" stopColor="#00745d" stopOpacity=".02" />
            </linearGradient>
          </defs>
          {[0, 0.25, 0.5, 0.75, 1].map((fraction) => (
            <g key={fraction}>
              <line
                x1="50"
                x2="620"
                y1={195 - fraction * 155}
                y2={195 - fraction * 155}
                stroke="#dce6fa"
                strokeDasharray="4 5"
              />
              <text x="35" y={199 - fraction * 155} textAnchor="end">
                {Math.round(max * fraction)}
              </text>
            </g>
          ))}
          {[0, 1, 2, 3, 4, 5].map((over) => (
            <text x={50 + (over / 5) * 570} y="222" key={over} textAnchor="middle">
              {over === 5 ? '5 ov' : over}
            </text>
          ))}
          <path
            d={`M50,195 ${balls.map((ball) => `L${50 + (ball.state.legalBalls / 30) * 570},${195 - (ball.state.runs / max) * 155}`).join(' ')} L${50 + ((balls.at(-1)?.state.legalBalls || 0) / 30) * 570},195 Z`}
            fill="url(#runsArea)"
          />
          <polyline
            points={`50,195 ${path}`}
            fill="none"
            stroke="#00745d"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          {balls
            .filter((ball) => ball.wicket)
            .map((ball) => (
              <g key={ball.seq}>
                <circle
                  cx={50 + (ball.state.legalBalls / 30) * 570}
                  cy={195 - (ball.state.runs / max) * 155}
                  r="5"
                  fill="#db654f"
                  stroke="#fff"
                  strokeWidth="2"
                />
              </g>
            ))}
        </svg>
        <div className="chart-foot">
          <span>
            <span className="wicket-legend-dot" />
            Wicket
          </span>
          <span>Every dot is part of the scorebook.</span>
        </div>
      </section>
      <div className="two-up insight-stats">
        <section className="panel boundaries-panel">
          <SectionLabel>Boundaries</SectionLabel>
          <div className="boundary-counts">
            <div>
              <strong>{fours}</strong>
              <span>FOURS</span>
            </div>
            <span className="boundary-divider" />
            <div>
              <strong>{sixes}</strong>
              <span>SIXES</span>
            </div>
          </div>
          <p>{fours * 4 + sixes * 6} runs in boundaries</p>
        </section>
        <section className="panel over-chart-panel">
          <SectionLabel>Runs by over</SectionLabel>
          <div className="bar-chart">
            {overs.map((over) => (
              <div className="bar-column" key={over.over}>
                <span>{over.runs || ''}</span>
                <div className="bar-track">
                  <i style={{ height: `${(over.runs / maxOver) * 100}%` }} />
                </div>
                <small>{over.over + 1}</small>
              </div>
            ))}
          </div>
        </section>
      </div>
      {visibleSummaries.map((summary) => (
        <section
          key={summary.cycle + '-' + summary.innings}
          className="panel summary-panel"
          aria-live="polite"
          aria-label={`Match ${summary.cycle}, innings ${summary.innings} highlights`}
        >
          <div className="panel-heading">
            <div className="label-with-icon">
              <Sparkles size={17} />
              <SectionLabel>
                MATCH {summary.cycle} · INNINGS {summary.innings}
              </SectionLabel>
            </div>
            <span className="subtle-badge">
              {summary.model
                ? 'AI summary · SmolLM2'
                : summary.pending
                  ? 'Scorebook · AI pending'
                  : summary.source === 'ai'
                    ? 'AI-ordered facts'
                    : 'Scorebook summary'}
            </span>
          </div>
          {summary.highlights.map((highlight, index) => (
            <div className="summary-highlight" key={index}>
              <span>0{index + 1}</span>
              <p>{highlight}</p>
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

function AuthDialog({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: (value: AuthResponse) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
    return () => {
      dialog.current?.close();
    };
  }, []);
  async function submit(demo = false) {
    setBusy(true);
    setError('');
    try {
      const value = await post<AuthResponse>(
        `/api/auth/${demo ? 'login' : mode}`,
        demo
          ? { email: 'fan@krikbuzz.local', password: 'Matchday2026!' }
          : { email, password, ...(mode === 'signup' ? { name } : {}) },
      );
      onSuccess(value);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="auth-dialog"
      aria-labelledby="auth-title"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
    >
      <div className="auth-dialog-content">
        <button className="icon-button auth-close" onClick={onClose} aria-label="Close sign in">
          <X size={20} />
        </button>
        <img className="brand-icon" src="/icon.svg?v=6" alt="" />

        <h2 id="auth-title">
          {mode === 'login' ? 'Welcome to matchday.' : 'Your seat is waiting.'}
        </h2>
        <p>Sign in to predict, ask questions and chat.</p>
        <div className="auth-tabs">
          <button
            className={mode === 'login' ? 'selected' : ''}
            onClick={() => {
              setMode('login');
              setError('');
            }}
          >
            Sign in
          </button>
          <button
            className={mode === 'signup' ? 'selected' : ''}
            onClick={() => {
              setMode('signup');
              setError('');
            }}
          >
            Create account
          </button>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {mode === 'signup' && (
            <label>
              Your name
              <input
                autoComplete="name"
                name="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={50}
                placeholder="Display name"
              />
            </label>
          )}
          <label>
            Email address
            <input
              type="email"
              name="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              placeholder="you@example.com"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              name="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={mode === 'signup' ? 8 : undefined}
              placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
            />
          </label>
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
          <button className="button button-dark auth-submit" disabled={busy}>
            {busy ? (
              <Spinner />
            ) : (
              <>
                {mode === 'signup' ? 'Create my account' : 'Take me to the match'}
                <ArrowRight size={16} />
              </>
            )}
          </button>
        </form>
        <div className="auth-or">
          <span />
          OR EXPLORE FIRST
          <span />
        </div>
        <button className="button demo-button" onClick={() => void submit(true)} disabled={busy}>
          <Users size={16} />
          Try the shared demo fan account
          <ArrowUpRight size={14} />
        </button>
        <p className="demo-disclaimer">
          Shared demo profile. Create your own account for personal predictions.
        </p>
      </div>
    </dialog>
  );
}
