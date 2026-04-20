// ─── Type Definitions for Antigravity-Mem ───

/** Types of observations that can be extracted from artifacts */
export type ObservationType =
  | 'walkthrough'
  | 'task'
  | 'plan'
  | 'analysis'
  | 'code_change'
  | 'bug_fix'
  | 'decision'
  | 'research'
  | 'configuration';

/** A single observation extracted from an artifact */
export interface Observation {
  id?: number;
  conversation_id: string;
  type: ObservationType;
  title: string;
  content: string;
  summary: string;
  project: string;
  files_touched: string[];
  tags: string[];
  source_file: string;
  timestamp: string;
  created_at?: string;
}

/** A conversation session record */
export interface Session {
  id?: number;
  conversation_id: string;
  title: string;
  summary: string;
  project: string;
  started_at: string;
  ended_at: string;
  observation_count: number;
}

/** Artifact metadata from Antigravity's .metadata.json files */
export interface ArtifactMetadata {
  Summary: string;
  ArtifactType: 'implementation_plan' | 'walkthrough' | 'task' | 'other';
  RequestFeedback?: boolean;
}

/** Discovered artifact file with parsed metadata */
export interface DiscoveredArtifact {
  path: string;
  conversationId: string;
  type: ArtifactMetadata['ArtifactType'];
  content: string;
  metadata: ArtifactMetadata | null;
  modifiedAt: Date;
}

/** Search result from FTS5 query */
export interface SearchResult {
  id: number;
  type: ObservationType;
  title: string;
  summary: string;
  project: string;
  tags: string[];
  timestamp: string;
  score: number;
}

/** Timeline entry for chronological view */
export interface TimelineEntry {
  id: number;
  type: ObservationType;
  title: string;
  summary: string;
  content: string;
  project: string;
  files_touched: string[];
  tags: string[];
  timestamp: string;
  conversation_id: string;
}

/** Memory statistics */
export interface MemoryStats {
  total_observations: number;
  total_sessions: number;
  total_projects: number;
  observation_types: Record<string, number>;
  date_range: {
    earliest: string;
    latest: string;
  };
  top_projects: Array<{ project: string; count: number }>;
  top_tags: Array<{ tag: string; count: number }>;
  database_size_bytes: number;
}

/** Configuration for antigravity-mem */
export interface Config {
  antigravityDataDir: string;
  dataDir: string;
  dbPath: string;
  port: number;
  watchMode: boolean;
  aiCompression: boolean;
}
