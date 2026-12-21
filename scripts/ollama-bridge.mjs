// Run on the Mac. Only inference is forwarded, never the Ollama management API.
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
const model = process.env.KRIK_MODEL || 'qwen3.5:9b';
const key = process.env.VPS_KEY;
const host = process.env.VPS_HOST || 'ubuntu@129.154.242.239';
const local = process.env.TEST_SOCKET;
if (!local && !key) throw new Error('Set VPS_KEY');
process.umask(0o077);
const dir = local ? null : mkdtempSync('/tmp/krik-');
const socket = local || dir + '/infer.sock';
let active = 0;
const server = createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/infer') return res.writeHead(404).end();
  if (active >= 3) return res.writeHead(429).end();
  active++;
  const cancel = new AbortController();
  res.once('close', () => cancel.abort());
  try {
    let body = '';
    req.setEncoding('utf8');
    for await (const part of req) {
      body += part;
      if (body.length > 6000) return res.writeHead(413).end();
    }
    const data = JSON.parse(body);
    if (data.model !== model || typeof data.system !== 'string' || !data.input)
      return res.writeHead(400).end();
    const response = await fetch('http://127.0.0.1:11434/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(8000)]),
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        format: 'json',
        options: { temperature: 0, num_ctx: 4096, num_predict: 100 },
        messages: [
          { role: 'system', content: data.system },
          { role: 'user', content: JSON.stringify(data.input) },
        ],
      }),
    });
    if (!response.ok) throw new Error('Ollama unavailable');
    const answer = JSON.parse((await response.json()).message.content);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
  } catch {
    res.writeHead(503).end();
  } finally {
    active--;
  }
});
server.requestTimeout = 10000;
server.listen(socket, () => {
  if (local) return;
  const name = randomBytes(10).toString('hex') + '.sock';
  const path = '/opt/krikbuzz/bridge';
  console.log('Opening private inference session. Use Ctrl+C to disconnect.');
  const ssh = spawn(
    '/usr/bin/ssh',
    [
      '-T',
      '-i',
      key,
      '-o',
      'IdentitiesOnly=yes',
      '-o',
      'StrictHostKeyChecking=yes',
      '-o',
      'BatchMode=yes',
      '-o',
      'ExitOnForwardFailure=yes',
      '-o',
      'ServerAliveInterval=15',
      '-o',
      'ServerAliveCountMax=3',
      '-o',
      'ConnectTimeout=12',
      '-R',
      path + '/' + name + ':' + socket,
      host,
      `set -e; cd ${path}; chmod 660 ${name}; ln -sfn ${name} infer.sock; trap 'rm -f ${name}' EXIT; echo 'Krikbuzz bridge connected' >&2; cat >/dev/null`,
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  );
  ssh.on('exit', () => process.exit(1));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => ssh.stdin.end());
});
process.on('exit', () => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});
