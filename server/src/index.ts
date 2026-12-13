import { createApp } from './app.js';
import { closeBrowser } from './browser-check.js';
import { config } from './config.js';
import { pool } from './db.js';
import { runMigrations } from './migrate.js';
import { evaluatePerformance } from './perf-watch.js';
import { purgeOldData } from './retention.js';
import { startScheduler } from './scheduler.js';

async function main() {
  await runMigrations();

  const server = createApp().listen(config.port, () => {
    console.log(`[server] listening on http://localhost:${config.port}`);
  });

  const stopScheduler = startScheduler();

  const perfTimer = setInterval(() => {
    evaluatePerformance().catch((err) => console.error('[perf-watch] failed:', err));
  }, 5 * 60_000);

  const purge = () => purgeOldData().catch((err) => console.error('[retention] failed:', err));
  const purgeStart = setTimeout(purge, 60_000);
  const purgeTimer = setInterval(purge, 6 * 60 * 60_000);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] ${signal} received, shutting down`);
    stopScheduler();
    clearInterval(perfTimer);
    clearInterval(purgeTimer);
    clearTimeout(purgeStart);
    server.close();
    await closeBrowser();
    await pool.end().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[server] failed to start:', err);
  process.exit(1);
});
