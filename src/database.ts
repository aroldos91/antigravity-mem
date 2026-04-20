import initSqlJs, { type Database as SqlJsDatabase } from 'sql.js';
import { existsSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'fs';
import { dirname } from 'path';
import type { Config, Observation, Session, SearchResult, TimelineEntry, MemoryStats } from './types.js';

// ─── Database Layer: sql.js (Pure WASM SQLite) + FTS5 ───

export class MemoryDatabase {
  private db!: SqlJsDatabase;
  private ready: Promise<void>;
  private config: Config;

  constructor(config: Config) {
    this.config = config;
    this.ready = this.init();
  }

  private async init(): Promise<void> {
    const SQL = await initSqlJs();

    // Load existing database or create new
    if (existsSync(this.config.dbPath)) {
      const buffer = readFileSync(this.config.dbPath);
      this.db = new SQL.Database(buffer);
    } else {
      const dir = dirname(this.config.dbPath);
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
      this.db = new SQL.Database();
    }

    this.initialize();
  }

  /** Ensure the database is ready before operations */
  async ensureReady(): Promise<void> {
    await this.ready;
  }

  /** Create tables */
  private initialize(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        project TEXT NOT NULL DEFAULT '',
        started_at TEXT NOT NULL,
        ended_at TEXT NOT NULL,
        observation_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS observations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        summary TEXT NOT NULL,
        project TEXT NOT NULL DEFAULT '',
        files_touched TEXT NOT NULL DEFAULT '[]',
        tags TEXT NOT NULL DEFAULT '[]',
        source_file TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    // Create indexes
    this.runSafe(`CREATE INDEX IF NOT EXISTS idx_observations_conversation ON observations(conversation_id)`);
    this.runSafe(`CREATE INDEX IF NOT EXISTS idx_observations_type ON observations(type)`);
    this.runSafe(`CREATE INDEX IF NOT EXISTS idx_observations_timestamp ON observations(timestamp DESC)`);
    this.runSafe(`CREATE INDEX IF NOT EXISTS idx_observations_project ON observations(project)`);
  }

  private runSafe(sql: string): void {
    try { this.db.run(sql); } catch { /* ignore if exists */ }
  }

  /** Save the database to disk */
  save(): void {
    const data = this.db.export();
    const buffer = Buffer.from(data);
    writeFileSync(this.config.dbPath, buffer);
  }

  // ─── Session Operations ───

  upsertSession(session: Omit<Session, 'id'>): void {
    // Try update first
    this.db.run(`
      INSERT OR REPLACE INTO sessions (conversation_id, title, summary, project, started_at, ended_at, observation_count)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [session.conversation_id, session.title, session.summary, session.project,
        session.started_at, session.ended_at, session.observation_count]);
  }

  getSessions(limit = 50): Session[] {
    const stmt = this.db.prepare(`SELECT * FROM sessions ORDER BY ended_at DESC LIMIT ?`);
    stmt.bind([limit]);

    const results: Session[] = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject() as unknown as Session);
    }
    stmt.free();
    return results;
  }

  // ─── Observation Operations ───

  insertObservation(obs: Omit<Observation, 'id' | 'created_at'>): number | null {
    // Check for existing
    const check = this.db.prepare(`SELECT id FROM observations WHERE conversation_id = ? AND source_file = ?`);
    check.bind([obs.conversation_id, obs.source_file]);

    if (check.step()) {
      const existingId = (check.getAsObject() as { id: number }).id;
      check.free();

      // Update existing
      this.db.run(`
        UPDATE observations SET type=?, title=?, content=?, summary=?, project=?,
          files_touched=?, tags=?, timestamp=?
        WHERE id=?
      `, [obs.type, obs.title, obs.content, obs.summary, obs.project,
          JSON.stringify(obs.files_touched), JSON.stringify(obs.tags),
          obs.timestamp, existingId]);

      return existingId;
    }
    check.free();

    // Insert new
    this.db.run(`
      INSERT INTO observations (conversation_id, type, title, content, summary, project, files_touched, tags, source_file, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [obs.conversation_id, obs.type, obs.title, obs.content, obs.summary, obs.project,
        JSON.stringify(obs.files_touched), JSON.stringify(obs.tags),
        obs.source_file, obs.timestamp]);

    // Get last insert id
    const idStmt = this.db.prepare(`SELECT last_insert_rowid() as id`);
    idStmt.step();
    const id = (idStmt.getAsObject() as { id: number }).id;
    idStmt.free();

    return id;
  }

  insertObservations(observations: Omit<Observation, 'id' | 'created_at'>[]): number {
    let inserted = 0;
    this.db.run('BEGIN TRANSACTION');
    try {
      for (const obs of observations) {
        this.insertObservation(obs);
        inserted++;
      }
      this.db.run('COMMIT');
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
    return inserted;
  }

  // ─── Search Operations ───
  // Since FTS5 requires compile-time support in the WASM build,
  // we use LIKE-based search with scoring as a reliable fallback.

  search(query: string, options: {
    type?: string;
    project?: string;
    limit?: number;
    offset?: number;
  } = {}): SearchResult[] {
    const { type, project, limit = 20, offset = 0 } = options;

    // Build search terms
    const terms = query.toLowerCase().split(/\s+/).filter(t => t.length > 1);
    if (terms.length === 0) return [];

    // Build WHERE clause for LIKE search
    const conditions: string[] = [];
    const params: unknown[] = [];

    for (const term of terms) {
      conditions.push(`(LOWER(title) LIKE ? OR LOWER(content) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(tags) LIKE ?)`);
      const likeTerm = `%${term}%`;
      params.push(likeTerm, likeTerm, likeTerm, likeTerm);
    }

    let sql = `SELECT id, type, title, summary, project, tags, timestamp FROM observations WHERE ${conditions.join(' AND ')}`;

    if (type) {
      sql += ` AND type = ?`;
      params.push(type);
    }
    if (project) {
      sql += ` AND project = ?`;
      params.push(project);
    }

    sql += ` ORDER BY timestamp DESC LIMIT ? OFFSET ?`;
    params.push(limit, offset);

    const stmt = this.db.prepare(sql);
    stmt.bind(params as (string | number)[]);

    const results: SearchResult[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      // Calculate a simple relevance score
      const titleLower = (row.title as string).toLowerCase();
      const summaryLower = (row.summary as string).toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (titleLower.includes(term)) score += 3;
        if (summaryLower.includes(term)) score += 1;
      }

      results.push({
        id: row.id as number,
        type: row.type as string as SearchResult['type'],
        title: row.title as string,
        summary: row.summary as string,
        project: row.project as string,
        tags: JSON.parse(row.tags as string || '[]'),
        timestamp: row.timestamp as string,
        score,
      });
    }
    stmt.free();

    // Sort by score descending
    results.sort((a, b) => b.score - a.score);
    return results;
  }

  timeline(options: {
    around_id?: number;
    around_date?: string;
    query?: string;
    window?: number;
  } = {}): TimelineEntry[] {
    const { around_id, around_date, window = 10 } = options;

    let sql: string;
    let params: unknown[];

    if (around_id) {
      const targetStmt = this.db.prepare(`SELECT timestamp FROM observations WHERE id = ?`);
      targetStmt.bind([around_id]);
      if (!targetStmt.step()) { targetStmt.free(); return []; }
      const ts = (targetStmt.getAsObject() as { timestamp: string }).timestamp;
      targetStmt.free();

      sql = `SELECT id, type, title, summary, content, project, files_touched, tags, timestamp, conversation_id
             FROM observations
             WHERE timestamp BETWEEN datetime(?, '-7 days') AND datetime(?, '+7 days')
             ORDER BY timestamp LIMIT ?`;
      params = [ts, ts, window];
    } else if (around_date) {
      sql = `SELECT id, type, title, summary, content, project, files_touched, tags, timestamp, conversation_id
             FROM observations
             WHERE timestamp BETWEEN datetime(?, '-7 days') AND datetime(?, '+7 days')
             ORDER BY timestamp LIMIT ?`;
      params = [around_date, around_date, window];
    } else {
      sql = `SELECT id, type, title, summary, content, project, files_touched, tags, timestamp, conversation_id
             FROM observations ORDER BY timestamp DESC LIMIT ?`;
      params = [window];
    }

    const stmt = this.db.prepare(sql);
    stmt.bind(params as (string | number)[]);

    const results: TimelineEntry[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      results.push({
        id: row.id as number,
        type: row.type as string as TimelineEntry['type'],
        title: row.title as string,
        summary: row.summary as string,
        content: row.content as string,
        project: row.project as string,
        files_touched: JSON.parse(row.files_touched as string || '[]'),
        tags: JSON.parse(row.tags as string || '[]'),
        timestamp: row.timestamp as string,
        conversation_id: row.conversation_id as string,
      });
    }
    stmt.free();
    return results;
  }

  getObservations(ids: number[]): TimelineEntry[] {
    if (ids.length === 0) return [];

    const placeholders = ids.map(() => '?').join(',');
    const sql = `SELECT id, type, title, summary, content, project, files_touched, tags, timestamp, conversation_id
                 FROM observations WHERE id IN (${placeholders}) ORDER BY timestamp`;

    const stmt = this.db.prepare(sql);
    stmt.bind(ids);

    const results: TimelineEntry[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      results.push({
        id: row.id as number,
        type: row.type as string as TimelineEntry['type'],
        title: row.title as string,
        summary: row.summary as string,
        content: row.content as string,
        project: row.project as string,
        files_touched: JSON.parse(row.files_touched as string || '[]'),
        tags: JSON.parse(row.tags as string || '[]'),
        timestamp: row.timestamp as string,
        conversation_id: row.conversation_id as string,
      });
    }
    stmt.free();
    return results;
  }

  // ─── Statistics ───

  getStats(): MemoryStats {
    const totalObs = this.scalar<number>(`SELECT COUNT(*) FROM observations`) || 0;
    const totalSess = this.scalar<number>(`SELECT COUNT(*) FROM sessions`) || 0;

    // Project counts
    const projectStmt = this.db.prepare(`SELECT project, COUNT(*) as count FROM observations WHERE project != '' GROUP BY project ORDER BY count DESC LIMIT 10`);
    const projectCounts: Array<{ project: string; count: number }> = [];
    while (projectStmt.step()) {
      const row = projectStmt.getAsObject() as { project: string; count: number };
      projectCounts.push(row);
    }
    projectStmt.free();

    // Type counts
    const typeStmt = this.db.prepare(`SELECT type, COUNT(*) as count FROM observations GROUP BY type ORDER BY count DESC`);
    const typeCounts: Record<string, number> = {};
    while (typeStmt.step()) {
      const row = typeStmt.getAsObject() as { type: string; count: number };
      typeCounts[row.type] = row.count;
    }
    typeStmt.free();

    // Date range
    const dateStmt = this.db.prepare(`SELECT MIN(timestamp) as earliest, MAX(timestamp) as latest FROM observations`);
    dateStmt.step();
    const dateRange = dateStmt.getAsObject() as { earliest: string | null; latest: string | null };
    dateStmt.free();

    // Tags
    const tagStmt = this.db.prepare(`SELECT tags FROM observations`);
    const tagCounts: Record<string, number> = {};
    while (tagStmt.step()) {
      const row = tagStmt.getAsObject() as { tags: string };
      try {
        const tags = JSON.parse(row.tags) as string[];
        for (const tag of tags) {
          tagCounts[tag] = (tagCounts[tag] || 0) + 1;
        }
      } catch { /* skip */ }
    }
    tagStmt.free();

    const topTags = Object.entries(tagCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([tag, count]) => ({ tag, count }));

    // DB size
    let dbSize = 0;
    try {
      if (existsSync(this.config.dbPath)) {
        dbSize = statSync(this.config.dbPath).size;
      }
    } catch { /* ignore */ }

    return {
      total_observations: totalObs,
      total_sessions: totalSess,
      total_projects: projectCounts.length,
      observation_types: typeCounts,
      date_range: {
        earliest: dateRange.earliest || '',
        latest: dateRange.latest || '',
      },
      top_projects: projectCounts,
      top_tags: topTags,
      database_size_bytes: dbSize,
    };
  }

  private scalar<T>(sql: string): T | null {
    const stmt = this.db.prepare(sql);
    if (!stmt.step()) { stmt.free(); return null; }
    const vals = stmt.get();
    stmt.free();
    return vals[0] as T;
  }

  close(): void {
    this.save();
    this.db.close();
  }
}
