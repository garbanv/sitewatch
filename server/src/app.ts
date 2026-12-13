import express, { type NextFunction, type Request, type Response } from 'express';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';
import { adminRouter } from './routes/admin.js';
import { ingestRouter } from './routes/ingest.js';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  app.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  // The browser snippet: <script defer src=".../snippet.js" data-key="...">
  app.use(express.static(publicDir, { maxAge: '1h' }));

  app.use('/ingest', ingestRouter);
  app.use('/api', adminRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const type = (err as { type?: string } | null)?.type;
    if (type === 'entity.parse.failed') {
      res.status(400).json({ error: 'invalid JSON' });
      return;
    }
    if (type === 'entity.too.large') {
      res.status(413).json({ error: 'payload too large' });
      return;
    }
    console.error('[http] unhandled error:', err);
    res.status(500).json({ error: 'internal error' });
  });

  return app;
}
