import { readdirSync, readFileSync, statSync, existsSync } from 'fs';
import { join, basename } from 'path';
import { getBrainDir } from './config.js';
import { extractObservations, parseMetadata, detectArtifactType } from './extractor.js';
import { MemoryDatabase } from './database.js';
import type { Config, DiscoveredArtifact } from './types.js';

// ─── Scanner ───
// Discovers and processes Antigravity artifacts from the brain directory.

/**
 * Scan all conversations in the Antigravity brain directory
 * and extract observations into the database.
 */
export async function scanAll(config: Config, db: MemoryDatabase): Promise<{
  conversations: number;
  artifacts: number;
  observations: number;
}> {
  await db.ensureReady();

  const brainDir = getBrainDir(config);
  if (!existsSync(brainDir)) {
    console.log(`⚠️  Brain directory not found: ${brainDir}`);
    return { conversations: 0, artifacts: 0, observations: 0 };
  }

  const entries = readdirSync(brainDir, { withFileTypes: true });
  const conversationDirs = entries.filter(e =>
    e.isDirectory() &&
    e.name !== 'tempmediaStorage' &&
    /^[0-9a-f]{8}-/.test(e.name) // UUID pattern
  );

  let totalArtifacts = 0;
  let totalObservations = 0;

  console.log(`\n🔍 Scanning ${conversationDirs.length} conversations...\n`);

  for (const dir of conversationDirs) {
    const convId = dir.name;
    const convPath = join(brainDir, convId);

    const artifacts = discoverArtifacts(convPath, convId);
    if (artifacts.length === 0) continue;

    totalArtifacts += artifacts.length;

    // Extract observations from each artifact
    const allObservations = [];
    for (const artifact of artifacts) {
      const observations = extractObservations(artifact);
      allObservations.push(...observations);
    }

    if (allObservations.length === 0) continue;

    // Upsert session
    const timestamps = allObservations.map(o => o.timestamp).sort();
    const sessionTitle = allObservations.find(o => o.type === 'walkthrough')?.title
      || allObservations.find(o => o.type === 'plan')?.title
      || allObservations[0].title;

    const sessionSummary = allObservations.find(o => o.type === 'walkthrough')?.summary
      || allObservations[0].summary;

    db.upsertSession({
      conversation_id: convId,
      title: sessionTitle,
      summary: sessionSummary,
      project: allObservations[0].project || detectProjectFromArtifacts(artifacts),
      started_at: timestamps[0],
      ended_at: timestamps[timestamps.length - 1],
      observation_count: allObservations.length,
    });

    // Insert observations
    const inserted = db.insertObservations(allObservations);
    totalObservations += inserted;

    const icon = getTypeIcon(allObservations[0].type);
    console.log(`  ${icon} ${convId.slice(0, 8)}... → ${artifacts.length} artifact(s), ${inserted} observation(s) — "${sessionTitle.slice(0, 60)}"`);
  }

  // Persist to disk
  db.save();

  console.log(`\n✅ Scan complete: ${conversationDirs.length} conversations, ${totalArtifacts} artifacts, ${totalObservations} observations\n`);

  return {
    conversations: conversationDirs.length,
    artifacts: totalArtifacts,
    observations: totalObservations,
  };
}

/**
 * Discover all markdown artifacts in a conversation directory.
 */
function discoverArtifacts(convPath: string, conversationId: string): DiscoveredArtifact[] {
  const artifacts: DiscoveredArtifact[] = [];

  // List all files in the conversation directory (not recursive into .system_generated)
  const scanDirs = [convPath];

  for (const dir of scanDirs) {
    if (!existsSync(dir)) continue;

    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      // Skip system directories and temp files
      if (entry.name.startsWith('.') || entry.name === 'browser' || entry.name === 'scratch') continue;

      const fullPath = join(dir, entry.name);

      if (entry.isFile() && entry.name.endsWith('.md') && !entry.name.endsWith('.resolved')) {
        // Skip metadata files
        if (entry.name.endsWith('.metadata.json')) continue;

        try {
          const content = readFileSync(fullPath, 'utf-8');
          if (content.trim().length < 50) continue; // Skip near-empty files

          const metadataPath = `${fullPath}.metadata.json`;
          const metadata = parseMetadata(metadataPath);
          const type = detectArtifactType(entry.name, metadata);
          const stats = statSync(fullPath);

          artifacts.push({
            path: fullPath,
            conversationId,
            type,
            content,
            metadata,
            modifiedAt: stats.mtime,
          });
        } catch {
          // Skip unreadable files
        }
      }
    }
  }

  return artifacts;
}

/**
 * Try to detect the project from artifact content.
 */
function detectProjectFromArtifacts(artifacts: DiscoveredArtifact[]): string {
  for (const artifact of artifacts) {
    const match = artifact.content.match(/\/[\w/-]+\/([\w-]+)\/(?:src|lib|app)\//);
    if (match) return match[1];
  }
  return '';
}

/** Get an emoji icon for the observation type */
function getTypeIcon(type: string): string {
  const icons: Record<string, string> = {
    walkthrough: '📝',
    task: '✅',
    plan: '📋',
    analysis: '🔬',
    code_change: '💻',
    bug_fix: '🐛',
    decision: '🎯',
    research: '🔍',
    configuration: '⚙️',
  };
  return icons[type] || '📄';
}
