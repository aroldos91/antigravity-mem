import express from 'express';
import cors from 'cors';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { MemoryDatabase } from '../database.js';
import type { Config } from '../types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ─── Web Server ───
// Express server for the web viewer UI + REST API.

export function createWebServer(config: Config, db: MemoryDatabase): express.Application {
  const app = express();

  app.use(cors());
  app.use(express.json());

  // Serve static files from public directory
  app.use(express.static(join(__dirname, 'public')));

  // ─── API Routes ───

  /** Search observations */
  app.get('/api/search', (req, res) => {
    const { q, type, project, limit, offset } = req.query;
    if (!q || typeof q !== 'string') {
      res.json({ results: [], total: 0 });
      return;
    }

    try {
      const results = db.search(q, {
        type: type as string | undefined,
        project: project as string | undefined,
        limit: limit ? parseInt(limit as string) : 20,
        offset: offset ? parseInt(offset as string) : 0,
      });
      res.json({ results, total: results.length });
    } catch (err) {
      res.status(500).json({ error: 'Search failed', details: String(err) });
    }
  });

  /** Get timeline */
  app.get('/api/timeline', (req, res) => {
    const { around_id, around_date, window: win } = req.query;

    try {
      const entries = db.timeline({
        around_id: around_id ? parseInt(around_id as string) : undefined,
        around_date: around_date as string | undefined,
        window: win ? parseInt(win as string) : 20,
      });
      res.json({ entries });
    } catch (err) {
      res.status(500).json({ error: 'Timeline failed', details: String(err) });
    }
  });

  /** Get specific observations */
  app.get('/api/observations/:ids', (req, res) => {
    const ids = req.params.ids.split(',').map(Number).filter(n => !isNaN(n));

    try {
      const observations = db.getObservations(ids);
      res.json({ observations });
    } catch (err) {
      res.status(500).json({ error: 'Fetch failed', details: String(err) });
    }
  });

  /** Get all sessions */
  app.get('/api/sessions', (_req, res) => {
    try {
      const sessions = db.getSessions(100);
      res.json({ sessions });
    } catch (err) {
      res.status(500).json({ error: 'Sessions fetch failed', details: String(err) });
    }
  });

  /** Get statistics */
  app.get('/api/stats', (_req, res) => {
    try {
      const stats = db.getStats();
      res.json(stats);
    } catch (err) {
      res.status(500).json({ error: 'Stats failed', details: String(err) });
    }
  });

  /** Health check */
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', version: '1.0.0', port: config.port });
  });

  // SPA fallback
  app.get('*', (_req, res) => {
    res.sendFile(join(__dirname, 'public', 'index.html'));
  });

  return app;
}

/**
 * Start the web server.
 */
export function startWebServer(config: Config, db: MemoryDatabase): Promise<void> {
  return new Promise((resolve) => {
    const app = createWebServer(config, db);

    app.listen(config.port, () => {
      console.log(`\n🌐 Web viewer:  http://localhost:${config.port}`);
      console.log(`📡 API:         http://localhost:${config.port}/api`);
      resolve();
    });
  });
}
