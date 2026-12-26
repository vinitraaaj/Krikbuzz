import { deliveryIntervalMs } from '../../shared/cadence';
import type {
  AuthResponse,
  Ball,
  ChatMessage,
  LeaderboardEntry,
  InningsSummary,
  Match,
  ServerEvent,
} from '../../shared/types';
import { useCallback, useEffect, useRef, useState } from 'react';

export async function api<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const body = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!response.ok) {
    if (response.status === 401 && token)
      window.dispatchEvent(new Event('krikbuzz:session-expired'));
    throw new Error(
      body.error || body.message || `Request failed (${response.status}). Please try again.`,
    );
  }
  return body as T;
}
export function post<T>(path: string, body: unknown, token?: string) {
  return api<T>(path, { method: 'POST', body: JSON.stringify(body) }, token);
}

const CACHE_KEY = 'krikbuzz:scorecard:v1';
type Snapshot = { match: Match; balls: Ball[]; savedAt: string };
function readCache(): Snapshot | null {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null') as Snapshot | null;
  } catch {
    return null;
  }
}
export function readAuth(): AuthResponse | null {
  try {
    return JSON.parse(sessionStorage.getItem('krikbuzz:session') || 'null') as AuthResponse | null;
  } catch {
    return null;
  }
}
export function saveAuth(value: AuthResponse | null) {
  try {
    if (value) sessionStorage.setItem('krikbuzz:session', JSON.stringify(value));
    else sessionStorage.removeItem('krikbuzz:session');
  } catch {
    /* Private mode may disable browser storage. */
  }
}
export type Connection = 'connecting' | 'live' | 'catching-up' | 'reconnecting' | 'offline';
export type Summary = InningsSummary;

export function useLiveMatch() {
  const initial = useRef(readCache());
  const [match, setMatch] = useState<Match | null>(initial.current?.match ?? null);
  const [balls, setBalls] = useState<Ball[]>(initial.current?.balls ?? []);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [summaries, setSummaries] = useState<Summary[]>([]);
  const [connection, setConnection] = useState<Connection>(
    navigator.onLine ? 'connecting' : 'offline',
  );
  const [error, setError] = useState('');
  const [savedAt, setSavedAt] = useState(initial.current?.savedAt || '');
  const [retry, setRetry] = useState(0);
  const [lastEvent, setLastEvent] = useState<Ball | null>(null);
  const seq = useRef(0);
  const socket = useRef<WebSocket | null>(null);

  useEffect(() => {
    let stopped = false;
    let reconnect: ReturnType<typeof setTimeout>;
    let attempts = 0;
    let recovering = false;
    const pending = new Map<number, Ball>();
    seq.current = initial.current?.match.lastSeq ?? 0;
    function drain() {
      const applied: Ball[] = [];
      while (pending.has(seq.current + 1)) {
        const ball = pending.get(seq.current + 1)!;
        pending.delete(ball.seq);
        seq.current = ball.seq;
        applied.push(ball);
      }
      if (!applied.length || stopped) return;
      const latest = applied[applied.length - 1];
      setBalls((previous) => {
        const merged = new Map(previous.map((ball) => [ball.seq, ball]));
        for (const ball of applied) merged.set(ball.seq, ball);
        return [...merged.values()].sort((a, b) => a.seq - b.seq).slice(-500);
      });
      setMatch((previous) =>
        previous && latest.seq >= previous.lastSeq
          ? {
              ...previous,
              state: latest.state,
              lastSeq: latest.seq,
              nextBallAt: new Date(Date.parse(latest.createdAt) + deliveryIntervalMs).toISOString(),
            }
          : previous,
      );
    }
    async function recover() {
      if (recovering || stopped) return;
      recovering = true;
      try {
        const data = await api<{ balls: Ball[] }>(`/api/matches/demo/balls?since=${seq.current}`);
        if (stopped) return;
        for (const ball of data.balls) if (ball.seq > seq.current) pending.set(ball.seq, ball);
        drain();
      } catch {
        /* The socket reconnect will request exactly the last applied sequence. */
      } finally {
        recovering = false;
      }
    }
    function connect() {
      if (stopped || !navigator.onLine) {
        setConnection('offline');
        return;
      }
      setConnection(attempts ? 'reconnecting' : 'connecting');
      const ws = new WebSocket(
        `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?matchId=demo&since=${seq.current}`,
      );
      let caughtUp = false;
      setLastEvent(null);
      socket.current = ws;
      ws.onopen = () => {
        if (!stopped) {
          attempts = 0;
          setConnection('catching-up');
          setError('');
        }
      };
      ws.onmessage = (event) => {
        if (stopped || socket.current !== ws) return;
        let message: ServerEvent;
        try {
          message = JSON.parse(event.data as string) as ServerEvent;
        } catch {
          return;
        }
        switch (message.type) {
          case 'ball': {
            const ball = message.ball || (message as unknown as Ball);
            if (ball.seq <= seq.current) break;
            if (
              caughtUp &&
              !recovering &&
              !pending.size &&
              ball.seq === seq.current + 1 &&
              !document.hidden
            )
              setLastEvent(ball);
            pending.set(ball.seq, ball);
            drain();
            if (pending.size) void recover();
            break;
          }
          case 'commentary':
            setBalls((previous) =>
              previous.map((ball) =>
                ball.seq === message.seq
                  ? {
                      ...ball,
                      commentary: message.commentary,
                      commentarySource: message.source,
                      ...(message.model
                        ? {
                            commentaryModel: message.model,
                            initialCommentarySource: 'trigram' as const,
                          }
                        : {}),
                    }
                  : ball,
              ),
            );
            break;
          case 'chat':
            setChat((previous) =>
              [...previous.filter((item) => item.id !== message.message.id), message.message].slice(
                -100,
              ),
            );
            break;
          case 'leaderboard':
            setLeaderboard(message.entries);
            break;
          case 'hello':
            setMatch((previous) =>
              previous ? { ...previous, viewerCount: message.viewerCount } : previous,
            );
            break;
          case 'viewers':
            setMatch((previous) =>
              previous ? { ...previous, viewerCount: message.count } : previous,
            );
            break;
          case 'replay_complete':
            caughtUp = true;
            if (message.summaries) setSummaries(message.summaries);
            setConnection('live');
            break;
          case 'summary':
            setSummaries((previous) =>
              [
                ...previous.filter(
                  (item) => item.cycle !== message.cycle || item.innings !== message.innings,
                ),
                message,
              ]
                .sort((a, b) => b.cycle - a.cycle || b.innings - a.innings)
                .slice(0, 6),
            );
            break;
        }
      };
      ws.onclose = () => {
        if (stopped || socket.current !== ws) return;
        setConnection(navigator.onLine ? 'reconnecting' : 'offline');
        reconnect = setTimeout(connect, Math.min(1000 * 2 ** attempts++, 15000));
      };
      ws.onerror = () => ws.close();
    }
    async function load() {
      try {
        const [matchData, statsData, chatData, boardData] = await Promise.all([
          api<{ match: Match }>('/api/matches/demo'),
          api<{ balls: Ball[]; summaries: Summary[] }>('/api/matches/demo/stats'),
          api<{ messages: ChatMessage[] }>('/api/matches/demo/chat'),
          api<{ entries: LeaderboardEntry[] }>('/api/matches/demo/leaderboard'),
        ]);
        if (stopped) return;
        const recent = statsData.balls.sort((a, b) => a.seq - b.seq);
        const latest = recent.at(-1);
        // The recent history may be newer than the independently fetched match
        // snapshot. Start replay after the last ball actually loaded, avoiding
        // both skipped deliveries and downloading the full lifetime history.
        // A returning fan replays from the last saved sequence. A new fan
        // starts with bounded recent history rather than the lifetime log.
        if (!seq.current) seq.current = latest?.seq ?? matchData.match.lastSeq;
        pending.clear();
        setMatch(
          latest && latest.seq > matchData.match.lastSeq
            ? { ...matchData.match, state: latest.state, lastSeq: latest.seq }
            : matchData.match,
        );
        setBalls(recent);
        setChat(chatData.messages);
        setLeaderboard(boardData.entries);
        setSummaries(statsData.summaries || []);
        setError('');
      } catch (failure) {
        if (!stopped) {
          setError(failure instanceof Error ? failure.message : 'Unable to load the match.');
          setConnection(navigator.onLine ? 'reconnecting' : 'offline');
          // A socket cannot rebuild match metadata after the initial REST request fails.
          if (!seq.current) {
            if (navigator.onLine)
              reconnect = setTimeout(load, Math.min(3000 * 2 ** attempts++, 15000));
            return;
          }
        }
      }
      if (!stopped) connect();
    }
    const closeCurrent = () => {
      const current = socket.current;
      socket.current = null;
      current?.close();
    };
    const online = () => {
      clearTimeout(reconnect);
      closeCurrent();
      if (seq.current) connect();
      else void load();
      void api<{ messages: ChatMessage[] }>('/api/matches/demo/chat')
        .then((data) => {
          if (!stopped) setChat(data.messages);
        })
        .catch(() => {});
      void api<{ entries: LeaderboardEntry[] }>('/api/matches/demo/leaderboard')
        .then((data) => {
          if (!stopped) setLeaderboard(data.entries);
        })
        .catch(() => {});
    };
    const offline = () => {
      setConnection('offline');
      clearTimeout(reconnect);
      closeCurrent();
    };
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    void load();
    return () => {
      stopped = true;
      clearTimeout(reconnect);
      socket.current?.close();
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
  }, [retry]);

  useEffect(() => {
    if (!match || !balls.length) return;
    const date = new Date().toISOString();
    try {
      localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({ match, balls: balls.slice(-180), savedAt: date }),
      );
      setSavedAt(date);
    } catch {
      /* Offline caching is best effort when storage is full. */
    }
  }, [match, balls]);
  return {
    match,
    balls,
    chat,
    leaderboard,
    summaries,
    connection,
    error,
    savedAt,
    lastEvent,
    retry: useCallback(() => setRetry((value) => value + 1), []),
  };
}
