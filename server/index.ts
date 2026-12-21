import { createApp } from './app.js';
const instance = await createApp();
const port = await instance.start();
console.log(`Krikbuzz Live is listening on http://localhost:${port}`);
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => {
    void instance.close().then(() => process.exit(0));
  });
