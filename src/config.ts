import { homedir } from 'os';
import { join } from 'path';
import { existsSync, mkdirSync } from 'fs';
import type { Config } from './types.js';

// ─── Default Configuration ───

const HOME = homedir();

export const DEFAULT_CONFIG: Config = {
  antigravityDataDir: join(HOME, '.gemini', 'antigravity'),
  dataDir: join(HOME, '.antigravity-mem'),
  dbPath: join(HOME, '.antigravity-mem', 'memory.db'),
  port: 37888,
  watchMode: false,
  aiCompression: false,
};

/**
 * Load configuration, merging defaults with any overrides.
 * Creates the data directory if it doesn't exist.
 */
export function loadConfig(overrides: Partial<Config> = {}): Config {
  const config = { ...DEFAULT_CONFIG, ...overrides };

  // Ensure data directory exists
  if (!existsSync(config.dataDir)) {
    mkdirSync(config.dataDir, { recursive: true });
  }

  return config;
}

/**
 * Get the brain directory path for Antigravity conversations.
 */
export function getBrainDir(config: Config): string {
  return join(config.antigravityDataDir, 'brain');
}

/**
 * Get the conversations directory path.
 */
export function getConversationsDir(config: Config): string {
  return join(config.antigravityDataDir, 'conversations');
}

/**
 * Pretty-print configuration for status display.
 */
export function formatConfig(config: Config): string {
  return [
    `  Antigravity Data: ${config.antigravityDataDir}`,
    `  Memory Database:  ${config.dbPath}`,
    `  Server Port:      ${config.port}`,
    `  Watch Mode:       ${config.watchMode ? '✅ Enabled' : '❌ Disabled'}`,
    `  AI Compression:   ${config.aiCompression ? '✅ Enabled' : '❌ Disabled'}`,
  ].join('\n');
}
