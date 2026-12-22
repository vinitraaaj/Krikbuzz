import { request } from 'node:http';
import type { Ball } from '../shared/types.js';

export const localModel = 'SmolLM2-135M-Instruct-Q4_K_M';
export const outcomes = {
  dot: ['a dot', 'no run', 'a dot ball'],
  single: ['one', 'a single', 'one run'],
  double: ['two', 'a couple', 'two runs'],
  triple: ['three', 'three runs'],
  four: ['four', 'a boundary', 'four runs'],
  six: ['six', 'a six', 'six runs'],
  wicket: ['a wicket'],
  wide: ['a wide'],
  no_ball: ['a no-ball'],
};
export type Outcome = keyof typeof outcomes;

// Each slot is a language of allowed token sequences. Compile the same constraints
// to llama.cpp GBNF for decoding and a separate anchored pattern for verification.
type Slot = string | string[];
export function syntax(kind: Outcome): Slot[][] {
  const end = ['.', '!'];
  const calls: Slot[][] = [];
  const result = outcomes[kind];
  if (kind === 'dot') {
    calls.push(
      [
        'BOWL ',
        ['keeps BAT scoreless', 'allows no run', 'holds BAT to a dot', 'gives nothing away'],
        end,
      ],
      [
        'BAT ',
        ['takes no run', 'gets nothing', 'adds nothing'],
        ['', ' off BOWL', ' on this ball'],
        end,
      ],
    );
  } else if (kind === 'wicket') {
    calls.push(
      ['BOWL ', ['dismisses BAT', 'takes the wicket of BAT', 'gets BAT out'], end],
      ['BAT ', ['falls to', 'is out to', 'goes to the bowling of'], ' BOWL', end],
      ['Wicket! ', ['BAT is out', 'BOWL strikes', 'BAT has to go'], end],
    );
  } else if (kind === 'wide' || kind === 'no_ball') {
    calls.push(
      ['BOWL ', ['sends down', 'delivers', 'bowls'], ' ', result, ['', ' to BAT'], end],
      [
        kind === 'wide' ? 'Wide' : 'No-ball',
        [' from BOWL', ' by BOWL'],
        ['. One extra', ' and a run to the total'],
        end,
      ],
    );
  } else {
    const verb =
      kind === 'four' || kind === 'six'
        ? ['scores', 'hits', 'adds', 'collects']
        : ['scores', 'takes', 'picks up', 'collects', 'adds'];
    calls.push(
      ['BAT ', verb, ' ', result, ['', ' off BOWL', ' against BOWL', ' on this ball'], end],
      ['BOWL ', ['concedes', 'gives up'], ' ', result, ' to BAT', end],
    );
  }
  calls.push(['BOWL to BAT', [', ', ' — ', ': '], result, end]);
  return calls;
}
const values = (s: Slot) => (Array.isArray(s) ? s : [s]);
export function constraints(kind: Outcome) {
  return compileGrammar(syntax(kind));
}

export function compileGrammar(rows: Slot[][]) {
  const grammar =
    'root ::= ' +
    rows
      .map((row) =>
        row
          .map(
            (s) =>
              '(' +
              values(s)
                .map((v) => JSON.stringify(v))
                .join(' | ') +
              ')',
          )
          .join(' '),
      )
      .join(' | ');
  const regex = new RegExp(
    '^(?:' +
      rows
        .map((row) =>
          row
            .map(
              (s) =>
                '(?:' +
                values(s)
                  .map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
                  .join('|') +
                ')',
            )
            .join(''),
        )
        .join('|') +
      ')$',
  );
  return { grammar, regex };
}

export const batchSize = 9;
export const horizon = 54;
export type Delivery = { ball: Ball; kind: Outcome };

// One predicate per delivery. The punctuation is also the record separator.
// Unlike a line index, every verb and outcome is decoded by the language model.
export function callPlan(items: Delivery[]) {
  if (!items.length || items.length > batchSize) throw Error('Invalid commentary batch size');
  const subjects: string[] = [];
  const slots: Slot[] = [];
  const labels = items.map(({ kind, ball }) => {
    const bowler = kind === 'wide' || kind === 'no_ball' || kind === 'wicket';
    const subject = bowler ? 'BOWL' : 'BAT';
    subjects.push(subject);
    const row = syntax(kind).find((r) => r[0] === subject + ' ')!;
    const words = row.slice(1);
    if (kind !== 'wicket') words.splice(-2, 1);
    slots.push(' ', ...words);
    return bowler ? kind : String(ball.batRuns);
  });
  const plan = compileGrammar([slots]);
  return {
    prompt: 'Cricket calls in order. Runs or events: ' + labels.join(' ') + '. Calls:',
    plan,
    parse(raw: string) {
      if (!plan.regex.test(raw)) throw Error('Invalid commentary batch');
      const phrases = raw.split(/(?<=[.!])(?= )/);
      if (phrases.length !== items.length) throw Error('Incomplete commentary batch');
      return phrases.map((phrase, i) => {
        const line = subjects[i] + phrase;
        if (!constraints(items[i].kind).regex.test(line)) throw Error('Invalid call');
        return line;
      });
    },
  };
}

export async function inferBatch(socketPath: string, items: Delivery[]) {
  const { prompt, plan, parse } = callPlan(items);
  return parse(
    await complete(
      socketPath,
      prompt,
      plan,
      items.length * 16,
      items.length === 1 ? 12000 : 45000,
      await wordBias(socketPath),
    ),
  );
}

export async function inferCall(socketPath: string, ball: Ball, kind: Outcome): Promise<string> {
  return (await inferBatch(socketPath, [{ ball, kind }]))[0];
}

export async function complete(
  socketPath: string,
  prompt: string,
  { grammar, regex }: { grammar: string; regex: RegExp },
  limit: number,
  timeout: number,
  bias?: number[][],
) {
  const body = JSON.stringify({
    prompt,
    grammar,
    n_predict: limit,
    logit_bias: bias,
    temperature: 0.95,
    top_k: 0,
    top_p: 0.97,
    min_p: 0,
    cache_prompt: true,
    stream: false,
  });
  const raw = await post(socketPath, '/completion', body, timeout);
  const { content, tokens_predicted } = JSON.parse(raw);
  if (
    typeof content !== 'string' ||
    !Number.isInteger(tokens_predicted) ||
    tokens_predicted < 2 ||
    !regex.test(content)
  )
    throw Error('Invalid model output');
  return content;
}

async function post(socketPath: string, path: string, body: string, timeout: number) {
  const raw = await new Promise<string>((resolve, reject) => {
    const req = request(
      {
        socketPath,
        path,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(timeout),
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('error', reject);
        res.on('data', (chunk) => {
          text += chunk;
          if (text.length > 32768) res.destroy(Error('Oversized inference reply'));
        });
        res.on('end', () =>
          res.statusCode === 200
            ? resolve(text)
            : reject(Error('Inference HTTP ' + res.statusCode)),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
  return raw;
}

// Prefer whole words over spelling the same allowed phrase character by
// character. Equal bias leaves their relative logits to the model. Only
// tokenizer metadata is cached, never predictions or sampled wording.
const vocabulary = new Map<string, number[][]>();
async function wordBias(socketPath: string) {
  const cached = vocabulary.get(socketPath);
  if (cached) return cached;
  const words = new Set<string>();
  for (const kind of Object.keys(outcomes) as Outcome[]) {
    for (const row of syntax(kind))
      for (const slot of row)
        for (const option of values(slot)) {
          for (const word of option.match(/[A-Za-z-]+/g) ?? []) words.add(word);
        }
  }
  const content = ' ' + [...words].join(' ') + ' one! two.';
  const { tokens } = JSON.parse(
    await post(
      socketPath,
      '/tokenize',
      JSON.stringify({ content, add_special: false, with_pieces: true }),
      5000,
    ),
  );
  if (!Array.isArray(tokens)) throw Error('Invalid tokenization');
  const ids = new Set<number>();
  for (const token of tokens) {
    if (
      Number.isInteger(token?.id) &&
      typeof token.piece === 'string' &&
      ((words.has(token.piece.slice(1)) && token.piece.startsWith(' ')) ||
        /^[.!]$/.test(token.piece))
    )
      ids.add(token.id);
  }
  const bias = [...ids].map((id) => [id, 25]);
  vocabulary.set(socketPath, bias);
  return bias;
}
