import assert from 'node:assert/strict';
import test from 'node:test';
import { factualCommentaryCandidates, Llm, locallyAbusive } from '../server/ai.js';
import { generateBall, initialState } from '../server/engine.js';
import type { Ball } from '../shared/types.js';

type Input = { facts: Record<string, unknown>; candidates: string[] };
type ProviderRequest = {
  model: string;
  max_tokens?: number;
  max_completion_tokens?: number;
  reasoning_effort?: string;
  include_reasoning?: boolean;
  response_format: { type: string };
  messages: { role: string; content: string }[];
};

/** Exercise the actual provider adapter without a network request or real key. */
async function withProvider<T>(
  reply: (input: Input, request: ProviderRequest) => unknown,
  work: (llm: Llm) => Promise<T>,
): Promise<T> {
  const previousFetch = globalThis.fetch;
  const previousKey = process.env.LLM_API_KEY;
  const previousBase = process.env.LLM_BASE_URL;
  const previousModel = process.env.LLM_MODEL;
  process.env.LLM_API_KEY = 'test-only-not-a-real-provider-key';
  process.env.LLM_BASE_URL = 'https://llm.test.invalid/v1';
  delete process.env.LLM_MODEL;
  globalThis.fetch = async (_url, init) => {
    const request = JSON.parse(String(init?.body)) as ProviderRequest;
    const input = JSON.parse(
      request.messages.find((message) => message.role === 'user')!.content,
    ) as Input;
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(reply(input, request)) } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };
  try {
    return await work(new Llm());
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = previousKey;
    if (previousBase === undefined) delete process.env.LLM_BASE_URL;
    else process.env.LLM_BASE_URL = previousBase;
    if (previousModel === undefined) delete process.env.LLM_MODEL;
    else process.env.LLM_MODEL = previousModel;
  }
}

const dot = () => generateBall(initialState(), 1, () => 0.1);

test('an exact model-selected candidate is accepted through the real provider adapter', async () => {
  const ball = generateBall(initialState(), 1, () => 0.7);
  await withProvider(
    (input) => {
      assert.deepEqual(input.facts, {
        batter: ball.batterName,
        bowler: ball.bowlerName,
        kind: 'four',
        batRuns: 4,
        extras: 0,
        wicket: false,
      });
      assert.equal(input.candidates.length, 3);
      return { commentary: input.candidates[1] };
    },
    async (llm) => {
      assert.equal(await llm.commentary(ball), factualCommentaryCandidates(ball)[1]);
    },
  );
});

test('default GPT-OSS settings reserve reasoning tokens; configured other models keep generic settings', async () => {
  const ball = dot();
  await withProvider(
    (input, request) => {
      assert.equal(request.model, 'openai/gpt-oss-20b');
      assert.equal(request.reasoning_effort, 'low');
      assert.equal(request.include_reasoning, false);
      assert.equal(request.max_completion_tokens, 1024);
      assert.equal(request.max_tokens, undefined);
      assert.deepEqual(request.response_format, { type: 'json_object' });
      return { commentary: input.candidates[0] };
    },
    async (llm) => assert.equal(await llm.commentary(ball), factualCommentaryCandidates(ball)[0]),
  );
  await withProvider(
    (input, request) => {
      assert.equal(request.model, 'configured-compatible-model');
      assert.equal(request.max_tokens, 180);
      assert.equal(request.max_completion_tokens, undefined);
      assert.equal(request.reasoning_effort, undefined);
      assert.equal(request.include_reasoning, undefined);
      return { commentary: input.candidates[0] };
    },
    async (llm) => {
      process.env.LLM_MODEL = 'configured-compatible-model';
      assert.equal(await llm.commentary(ball), factualCommentaryCandidates(ball)[0]);
    },
  );
});

test('the adapter rejects changed events even when no invented numeric token appears', async () => {
  const ball = dot();
  for (const line of [
    `Wicket! ${ball.batterName} is out, and ${ball.bowlerName} takes the wicket.`,
    `Four for ${ball.batterName}!`,
    `${ball.batterName} smashes a cover drive off ${ball.bowlerName}.`,
  ])
    await withProvider(
      () => ({ commentary: line }),
      async (llm) => assert.equal(await llm.commentary(ball), null),
    );
});

test('the adapter rejects an altered player, invented number, combined line or extra suffix', async () => {
  const ball = dot();
  const [first, second] = factualCommentaryCandidates(ball);
  for (const line of [
    first.replace(ball.batterName, 'An invented batter'),
    `${first} The total is 999.`,
    `${first} ${second}`,
    `${first} `,
    null,
  ])
    await withProvider(
      () => ({ commentary: line }),
      async (llm) => assert.equal(await llm.commentary(ball), null),
    );
});

test('each simulator outcome has three distinct candidates containing no changing score values', async () => {
  const rolls = [0.1, 0.3, 0.5, 0.62, 0.7, 0.85, 0.93, 0.97, 0.99];
  for (const roll of rolls) {
    const ball = generateBall(initialState(), 1, () => roll);
    const candidates = factualCommentaryCandidates(ball);
    assert.equal(candidates.length, 3);
    assert.equal(new Set(candidates).size, 3);
    const later: Ball = {
      ...structuredClone(ball),
      seq: 9000,
      over: 4,
      ballNumber: 5,
      createdAt: '2099-01-01T00:00:00.000Z',
    };
    later.state.runs = 98765;
    later.state.overs = '4.5';
    assert.deepEqual(
      factualCommentaryCandidates(later),
      candidates,
      'exact delivery facts are safe semantic-cache keys',
    );
    assert.ok(candidates.every((line) => !line.includes('98765') && !line.includes('4.5')));
    await withProvider(
      (input) => ({ commentary: input.candidates[2] }),
      async (llm) => assert.equal(await llm.commentary(ball), candidates[2]),
    );
  }
});

test('inconsistent facts cannot produce an apparently grounded commentary', async () => {
  const ball = dot();
  ball.wicket = true;
  assert.deepEqual(factualCommentaryCandidates(ball), []);
  await withProvider(
    () => {
      assert.fail('inconsistent delivery must not invoke the provider');
    },
    async (llm) => assert.equal(await llm.commentary(ball), null),
  );
});

test('local moderation catches explicit abuse variations while allowing cricket disagreement', () => {
  for (const text of [
    'fuck you',
    'you are fucked',
    'f*ck you',
    'f u c k you',
    'ＩＤＩＯＴ',
    'you m0ron',
    'kill urself',
    'kys',
  ])
    assert.equal(locallyAbusive(text), true, text);
  for (const text of [
    'I disagree, that should be a wide.',
    'What a tough over for the bowler.',
    'India need a wicket here.',
    'The pitch looks slow to me.',
  ])
    assert.equal(locallyAbusive(text), false, text);
});

test('manual Ollama session sends no provider credentials and disconnects to fallback', async () => {
  const { createServer } = await import('node:http');
  const { mkdtempSync, rmdirSync } = await import('node:fs');
  const dir = mkdtempSync('/tmp/krik-test-');
  const socket = dir + '/infer.sock';
  const before = process.env.OLLAMA_SOCKET;
  process.env.OLLAMA_SOCKET = socket;
  const llm = new Llm();
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.url, '/infer');
    assert.equal(body.input.question, 'Top scorer?');
    res.end(JSON.stringify({ intent: 'top_scorer' }));
  });
  try {
    assert.equal(llm.configured, false);
    await new Promise<void>((resolve) => server.listen(socket, resolve));
    assert.equal(await llm.plan('Top scorer?'), 'top_scorer');
    await new Promise<void>((resolve) => server.close(() => resolve()));
    assert.equal(llm.configured, false);
    assert.equal(await llm.plan('Top scorer?'), null);
  } finally {
    if (server.listening) server.close();
    if (before === undefined) delete process.env.OLLAMA_SOCKET;
    else process.env.OLLAMA_SOCKET = before;
    rmdirSync(dir);
  }
});
