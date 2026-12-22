import type { Brief } from './commentary.js';
import { readFileSync } from 'node:fs';
import type { Store } from './store.js';
import { Llm, locallyAbusive, type AiProvider } from './ai.js';
import type { Ball, MatchState } from '../shared/types.js';

// Reserve before sending, including unsuccessful requests. Roll over by age,
// not calendar date, so a restart or midnight cannot create a second budget.
export class GroqBudget {
  constructor(private store: Store) {
    store.db.exec(
      'CREATE TABLE IF NOT EXISTS groq_calls(at INTEGER NOT NULL, background INTEGER NOT NULL)',
    );
  }
  available(background: boolean | 'summary', now = Date.now()) {
    const calls = this.store.db
      .prepare('SELECT at,background FROM groq_calls WHERE at>?')
      .all(now - 86400000);
    const auto = calls.filter((c) => c.background);
    // Existing rows use 0 for interactive requests and 1 for commentary.
    const isSummary = background === 'summary';
    const sameKind = auto.filter((c) => c.background === (isSummary ? 2 : 1));
    return (
      calls.length < 90 &&
      calls.filter((c) => Number(c.at) > now - 60000).length < 5 &&
      (!background ||
        (auto.length < 18 &&
          sameKind.length < (isSummary ? 6 : 12) &&
          !sameKind.some((c) => Number(c.at) > now - 600000)))
    );
  }
  reserve(background: boolean | 'summary', now = Date.now()) {
    return this.store.transaction(() => {
      if (!this.available(background, now)) return false;
      this.store.db.prepare('DELETE FROM groq_calls WHERE at<=?').run(now - 86400000);
      this.store.db
        .prepare('INSERT INTO groq_calls VALUES(?,?)')
        .run(now, background === 'summary' ? 2 : Number(background));
      return true;
    });
  }
}

export class GroqProvider implements AiProvider {
  private retryCloud = 0;
  private budget: GroqBudget;
  constructor(
    store: Store,
    private watching: () => boolean,
  ) {
    this.budget = new GroqBudget(store);
  }
  private key() {
    try {
      return readFileSync(process.env.GROQ_KEY_FILE!, 'utf8').trim();
    } catch {
      return '';
    }
  }
  private cloudReady(background: boolean | 'summary') {
    return (
      Date.now() >= this.retryCloud &&
      !!this.key() &&
      this.budget.available(background) &&
      (!background || this.watching())
    );
  }
  get configured() {
    return this.cloudReady(false);
  }
  get backgroundReady() {
    return this.cloudReady(true);
  }
  private async run<T>(
    background: boolean | 'summary',
    work: (provider: Llm) => Promise<T>,
    fallback: T,
  ): Promise<T> {
    const key = this.key();
    if (
      !key ||
      Date.now() < this.retryCloud ||
      (background && !this.watching()) ||
      !this.budget.reserve(background)
    )
      return fallback;
    try {
      return await work(new Llm(key));
    } catch (error) {
      this.retryCloud = Date.now() + 60000;
      throw error;
    }
  }
  async moderate(text: string) {
    if (locallyAbusive(text)) return false;
    if (!this.key()) throw new Error('Moderation unavailable');
    const decision = await this.run<boolean | null>(false, (p) => p.moderate(text), null);
    if (decision === null) throw new Error('Moderation unavailable');
    return decision;
  }
  plan(question: string) {
    return this.run(false, (p) => p.plan(question), null);
  }
  batch(items: Brief[]) {
    return this.run(true, (p) => p.batch(items), null);
  }
  commentary(ball: Ball) {
    return this.run(true, (p) => p.commentary(ball), null);
  }
  summary(state: MatchState) {
    return this.run('summary', (p) => p.summary(state), null);
  }
}
