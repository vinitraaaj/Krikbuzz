export type Bucket = '0-5' | '6-10' | '11+';
export type BallKind = 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'wide' | 'no_ball';
export interface Team {
  id: string;
  name: string;
  short: string;
  color: string;
}
export interface Batter {
  id: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
}
export interface Bowler {
  name: string;
  legalBalls: number;
  runs: number;
  wickets: number;
}
export interface InningsRecord {
  innings: number;
  teamId: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  batters: Batter[];
}
export interface MatchState {
  cycle: number;
  innings: number;
  battingTeamId: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  status: 'live' | 'innings_break' | 'complete';
  batters: Batter[];
  strikerId: string;
  nonStrikerId: string;
  bowler: Bowler;
  completedInnings: InningsRecord[];
  currentOverRuns: number;
  result: string | null;
  freeHit?: boolean;
}
export interface Ball {
  seq: number;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  ballNumber: number;
  legal: boolean;
  kind: BallKind;
  runs: number;
  batRuns: number;
  extras: number;
  wicket: boolean;
  batterId: string;
  batterName: string;
  bowlerName: string;
  createdAt: string;
  commentary: string | null;
  commentarySource:
    'ai' | 'trigram' | 'vps_llm' | 'groq_generated' | 'ai_batch' | 'ai_library' | 'template' | null;
  initialCommentarySource?: 'trigram';
  commentaryModel?: string;
  state: MatchState;
}
export interface Match {
  id: string;
  title: string;
  venue: string;
  format: string;
  teamA: Team;
  teamB: Team;
  state: MatchState;
  lastSeq: number;
  nextBallAt: string;
  aiStatus: 'connected' | 'fallback';
  viewerCount: number;
}
export interface User {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
}
export interface AuthResponse {
  token: string;
  user: User;
}
export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  name: string;
  text: string;
  createdAt: string;
}
export interface Prediction {
  id: string;
  userId: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: Bucket;
  points: number | null;
  actualBucket: Bucket | null;
}
export interface PredictionWindow {
  cycle: number;
  innings: number;
  over: number;
  open: boolean;
  prediction: Prediction | null;
}
export interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
  correct: number;
  predictions: number;
}
export interface AskResponse {
  answer: string;
  source: 'stored-data' | 'ai';
  evidence: string[];
  seq: number;
}
export type ServerEvent =
  | { type: 'ball'; seq: number; ball: Ball }
  | {
      type: 'commentary';
      seq: number;
      commentary: string;
      source: 'ai' | 'template' | 'vps_llm';
      model?: string;
    }
  | { type: 'chat'; message: ChatMessage }
  | { type: 'leaderboard'; entries: LeaderboardEntry[] }
  | { type: 'hello'; lastSeq: number; viewerCount: number }
  | { type: 'viewers'; count: number }
  | { type: 'replay_complete'; seq: number; summaries?: InningsSummary[] }
  | ({ type: 'summary' } & InningsSummary);

export interface InningsSummary {
  innings: number;
  cycle: number;
  highlights: string[];
  source: 'ai' | 'template';
  model?: string;
  seq?: number;
  pending?: boolean;
  backfilled?: boolean;
}
