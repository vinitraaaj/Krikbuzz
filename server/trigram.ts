import { library } from './library.js';
import { syntax, type Outcome } from './local-call.js';

// Tiny conditional word model trained once from reviewed commentary. A deadline
// miss never waits on I/O. The grammar masks impossible next tokens.
type Trie = Map<string, Node>;
class Node {
  next: Trie = new Map();
  terminal = false;
}
function tokenize(text: string) {
  return text.match(/ ?[A-Za-z-]+| ?[^A-Za-z -]| +/g) ?? [];
}
const counts = new Map<string, number>();
const roots = new Map<Outcome, Node>();
function features(k: Outcome, a: string, b: string, w: string) {
  return [k + ' ' + a + ' ' + b + ' ' + w, a + ' ' + b + ' ' + w, b + ' ' + w, w];
}
for (const kind of Object.keys(library) as Outcome[]) {
  for (const text of library[kind]) {
    let a = '^',
      b = '^';
    for (const token of tokenize(text.replaceAll('{bat}', 'BAT').replaceAll('{bowl}', 'BOWL'))) {
      const w = token.trim();
      for (const key of features(kind, a, b, w)) counts.set(key, (counts.get(key) ?? 0) + 1);
      a = b;
      b = w;
    }
  }
  const root = new Node();
  roots.set(kind, root);
  for (const slots of syntax(kind)) {
    function expand(i: number, text: string) {
      if (i < slots.length) {
        const slot = slots[i];
        for (const word of typeof slot === 'string' ? [slot] : slot) expand(i + 1, text + word);
        return;
      }
      let node = root;
      for (const word of tokenize(text)) {
        if (!node.next.has(word)) node.next.set(word, new Node());
        node = node.next.get(word)!;
      }
      node.terminal = true;
    }
    expand(0, '');
  }
}
export function quickCall(kind: Outcome, random = Math.random) {
  let node = roots.get(kind)!,
    a = '^',
    b = '^',
    text = '';
  while (!node.terminal) {
    let total = 0;
    const options = Array.from(node.next, ([word, next]) => {
      const [specific, tri, bi, uni] = features(kind, a, b, word.trim()).map(
        (key) => counts.get(key) ?? 0,
      );
      total += 0.25 + specific + 0.4 * tri + 0.08 * bi + 0.005 * uni;
      return { word, next, threshold: total };
    });
    const r = random() * total;
    const choice = options.find((o) => r < o.threshold)!;
    node = choice.next;
    text += choice.word;
    a = b;
    b = choice.word.trim();
  }
  return text;
}
