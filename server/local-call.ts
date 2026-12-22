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

export async function inferCall(socketPath: string, b: Ball, kind: Outcome): Promise<string> {
  // With a fractional CPU, spend decoding time on words rather than
  // spelling placeholder names. The validated subject is part of the prompt.
  const bowler = kind === 'wide' || kind === 'no_ball' || kind === 'wicket';
  const subject = bowler ? 'BOWL' : 'BAT';
  const row = syntax(kind).find((r) => r[0] === subject + ' ')!;
  const slots = row.slice(1);
  if (!bowler) slots.splice(-2, 1);
  const suffix = compileGrammar([[' ', ...slots]]);
  const words = await complete(
    socketPath,
    'Cricket commentary. Complete the sentence for this ball.\n' +
      kind +
      ' ' +
      b.runs +
      ': ' +
      (bowler ? 'Bowler' : 'Batter'),
    suffix,
    24,
    12000,
  );
  const line = subject + words;
  if (!constraints(kind).regex.test(line)) throw Error('Invalid call');
  return line;
}

export async function complete(
  socketPath: string,
  prompt: string,
  { grammar, regex }: { grammar: string; regex: RegExp },
  limit: number,
  timeout: number,
) {
  const body = JSON.stringify({
    prompt,
    grammar,
    n_predict: limit,
    temperature: 0.95,
    top_k: 0,
    top_p: 0.97,
    min_p: 0,
    cache_prompt: true,
    stream: false,
  });
  const raw = await new Promise<string>((resolve, reject) => {
    const req = request(
      {
        socketPath,
        path: '/completion',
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
