import { request } from 'node:http';

// The remote socket only reaches the restricted inference bridge on the Mac.
export function infer(
  socketPath: string,
  system: string,
  input: unknown,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath,
        method: 'POST',
        path: '/infer',
        agent: false,
        signal: AbortSignal.timeout(8500),
        headers: { 'Content-Type': 'application/json' },
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('error', reject);
        res.on('data', (chunk) => {
          data += chunk;
          if (data.length > 8192) res.destroy(new Error('Oversized model response'));
        });
        res.on('end', () => {
          try {
            if (res.statusCode !== 200) throw new Error('Ollama unavailable');
            const result = JSON.parse(data);
            if (!result || typeof result !== 'object' || Array.isArray(result))
              throw new Error('Invalid model result');
            resolve(result);
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on('error', reject);
    req.end(JSON.stringify({ system, input, model: process.env.LLM_MODEL }));
  });
}
