import { env } from './config/env';
import { closePool } from './db/pool';
import { createApp } from './app';

const app = createApp();
const server = app.listen(env.PORT, () => {
  console.log(`NEC Elite backend running on http://localhost:${env.PORT}`);
});

async function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
