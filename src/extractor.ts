import { readFileSync, existsSync } from 'fs';
import { basename, dirname, join } from 'path';
import type { Observation, ObservationType, ArtifactMetadata, DiscoveredArtifact } from './types.js';

// ─── Observation Extractor ───
// Parses Antigravity artifacts (walkthroughs, tasks, plans, analyses)
// and extracts structured observations.

/**
 * Extract observations from a discovered artifact.
 */
export function extractObservations(artifact: DiscoveredArtifact): Omit<Observation, 'id' | 'created_at'>[] {
  const observations: Omit<Observation, 'id' | 'created_at'>[] = [];

  const baseObs = {
    conversation_id: artifact.conversationId,
    source_file: artifact.path,
    timestamp: artifact.modifiedAt.toISOString(),
    project: detectProject(artifact.content),
  };

  switch (artifact.type) {
    case 'walkthrough':
      observations.push(...extractFromWalkthrough(artifact, baseObs));
      break;
    case 'task':
      observations.push(...extractFromTask(artifact, baseObs));
      break;
    case 'implementation_plan':
      observations.push(...extractFromPlan(artifact, baseObs));
      break;
    default:
      observations.push(...extractFromGeneric(artifact, baseObs));
      break;
  }

  return observations;
}

// ─── Walkthrough Extraction ───

function extractFromWalkthrough(
  artifact: DiscoveredArtifact,
  base: Partial<Observation>
): Omit<Observation, 'id' | 'created_at'>[] {
  const content = artifact.content;
  const title = extractTitle(content) || 'Session Walkthrough';
  const summary = artifact.metadata?.Summary || compressSummary(content);
  const filesTouched = extractFilePaths(content);
  const tags = extractTags(content, 'walkthrough');

  // Look for specific sections
  const sections = splitSections(content);
  const observations: Omit<Observation, 'id' | 'created_at'>[] = [];

  // Main walkthrough observation
  observations.push({
    ...base as Omit<Observation, 'id' | 'created_at'>,
    type: 'walkthrough',
    title,
    content: content.slice(0, 4000),
    summary,
    files_touched: filesTouched,
    tags,
  });

  // Extract code changes from diff blocks
  const codeChanges = extractCodeChangeSections(content);
  for (const change of codeChanges) {
    observations.push({
      ...base as Omit<Observation, 'id' | 'created_at'>,
      type: 'code_change',
      title: `Code: ${change.file || 'Change'}`,
      content: change.content.slice(0, 2000),
      summary: `Modified ${change.file || 'files'}: ${change.description}`,
      files_touched: change.file ? [change.file] : [],
      tags: [...tags, 'code_change'],
      source_file: `${artifact.path}#code_change_${codeChanges.indexOf(change)}`,
    });
  }

  // Extract bug fixes
  const bugFixes = extractBugFixSections(content);
  for (const bug of bugFixes) {
    observations.push({
      ...base as Omit<Observation, 'id' | 'created_at'>,
      type: 'bug_fix',
      title: `Bug Fix: ${bug.title}`,
      content: bug.content.slice(0, 2000),
      summary: bug.summary,
      files_touched: extractFilePaths(bug.content),
      tags: [...tags, 'bug_fix'],
      source_file: `${artifact.path}#bug_fix_${bugFixes.indexOf(bug)}`,
    });
  }

  return observations;
}

// ─── Task Extraction ───

function extractFromTask(
  artifact: DiscoveredArtifact,
  base: Partial<Observation>
): Omit<Observation, 'id' | 'created_at'>[] {
  const content = artifact.content;
  const title = extractTitle(content) || 'Task List';
  const summary = artifact.metadata?.Summary || compressSummary(content);

  // Parse task items
  const completedTasks = (content.match(/- \[x\].+/gi) || []).map(t => t.replace(/- \[x\]\s*/i, ''));
  const pendingTasks = (content.match(/- \[ \].+/gi) || []).map(t => t.replace(/- \[ \]\s*/i, ''));
  const inProgressTasks = (content.match(/- \[\/\].+/gi) || []).map(t => t.replace(/- \[\/\]\s*/i, ''));

  const taskSummary = [
    completedTasks.length > 0 ? `✅ Completed (${completedTasks.length}): ${completedTasks.join(', ')}` : '',
    inProgressTasks.length > 0 ? `🔄 In Progress (${inProgressTasks.length}): ${inProgressTasks.join(', ')}` : '',
    pendingTasks.length > 0 ? `⏳ Pending (${pendingTasks.length}): ${pendingTasks.join(', ')}` : '',
  ].filter(Boolean).join('\n');

  return [{
    ...base as Omit<Observation, 'id' | 'created_at'>,
    type: 'task',
    title,
    content: content.slice(0, 4000),
    summary: taskSummary || summary,
    files_touched: extractFilePaths(content),
    tags: extractTags(content, 'task'),
  }];
}

// ─── Plan Extraction ───

function extractFromPlan(
  artifact: DiscoveredArtifact,
  base: Partial<Observation>
): Omit<Observation, 'id' | 'created_at'>[] {
  const content = artifact.content;
  const title = extractTitle(content) || 'Implementation Plan';
  const summary = artifact.metadata?.Summary || compressSummary(content);
  const filesTouched = extractFilePaths(content);

  const observations: Omit<Observation, 'id' | 'created_at'>[] = [];

  // Main plan observation
  observations.push({
    ...base as Omit<Observation, 'id' | 'created_at'>,
    type: 'plan',
    title,
    content: content.slice(0, 4000),
    summary,
    files_touched: filesTouched,
    tags: extractTags(content, 'plan'),
  });

  // Extract decisions
  const decisions = extractDecisions(content);
  for (const decision of decisions) {
    observations.push({
      ...base as Omit<Observation, 'id' | 'created_at'>,
      type: 'decision',
      title: `Decision: ${decision.title}`,
      content: decision.content.slice(0, 2000),
      summary: decision.summary,
      files_touched: [],
      tags: ['decision', 'architecture'],
      source_file: `${artifact.path}#decision_${decisions.indexOf(decision)}`,
    });
  }

  return observations;
}

// ─── Generic Extraction ───

function extractFromGeneric(
  artifact: DiscoveredArtifact,
  base: Partial<Observation>
): Omit<Observation, 'id' | 'created_at'>[] {
  const content = artifact.content;
  const title = extractTitle(content) || basename(artifact.path, '.md');
  const summary = artifact.metadata?.Summary || compressSummary(content);
  const artifactName = basename(artifact.path, '.md').toLowerCase();

  let type: ObservationType = 'analysis';
  if (artifactName.includes('bug') || artifactName.includes('fix')) type = 'bug_fix';
  if (artifactName.includes('research') || artifactName.includes('investigation')) type = 'research';
  if (artifactName.includes('config')) type = 'configuration';

  return [{
    ...base as Omit<Observation, 'id' | 'created_at'>,
    type,
    title,
    content: content.slice(0, 4000),
    summary,
    files_touched: extractFilePaths(content),
    tags: extractTags(content, type),
  }];
}

// ─── Helper Functions ───

/** Extract the first H1 or H2 heading as title */
function extractTitle(content: string): string | null {
  const match = content.match(/^#\s+(.+)$/m) || content.match(/^##\s+(.+)$/m);
  return match ? match[1].trim() : null;
}

/** Compress content into a short summary */
function compressSummary(content: string, maxLen = 300): string {
  // Remove markdown formatting
  const clean = content
    .replace(/```[\s\S]*?```/g, '[code block]')
    .replace(/!\[.*?\]\(.*?\)/g, '[image]')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/#{1,6}\s+/g, '')
    .replace(/[*_~`]/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim();

  // Take the first meaningful paragraph
  const lines = clean.split('\n').filter(l => l.trim().length > 20);
  const summary = lines.slice(0, 3).join(' ');

  return summary.length > maxLen ? summary.slice(0, maxLen) + '…' : summary;
}

/** Extract file paths mentioned in the content */
function extractFilePaths(content: string): string[] {
  const paths = new Set<string>();

  // Match file:// URIs
  const uriMatches = content.matchAll(/file:\/\/\/([^\s)]+)/g);
  for (const m of uriMatches) {
    paths.add('/' + m[1]);
  }

  // Match common file patterns
  const filePatterns = content.matchAll(/(?:^|\s)((?:src|lib|app|components|pages|utils|hooks|services|api|config|test|tests)\/[\w/.+-]+\.[a-z]+)/gm);
  for (const m of filePatterns) {
    paths.add(m[1]);
  }

  // Match [MODIFY] / [NEW] / [DELETE] patterns from plans
  const modifyPatterns = content.matchAll(/\[(?:MODIFY|NEW|DELETE)\]\s+\[?([^\]]+)\]?\(?/g);
  for (const m of modifyPatterns) {
    const path = m[1].trim();
    if (path.includes('.')) paths.add(path);
  }

  return [...paths].slice(0, 50); // Limit to 50 files
}

/** Extract tags from content based on keywords */
function extractTags(content: string, baseType: string): string[] {
  const tags = new Set<string>([baseType]);
  const lowerContent = content.toLowerCase();

  const tagKeywords: Record<string, string[]> = {
    'react': ['react', 'jsx', 'tsx', 'component', 'usestate', 'useeffect'],
    'typescript': ['typescript', '.ts', 'type ', 'interface '],
    'css': ['css', 'style', 'tailwind', 'scss'],
    'api': ['api', 'endpoint', 'graphql', 'rest', 'fetch'],
    'database': ['database', 'sqlite', 'postgres', 'sql', 'migration'],
    'testing': ['test', 'spec', 'jest', 'vitest', 'assertion'],
    'deployment': ['deploy', 'cloudfront', 'aws', 'terraform', 'docker'],
    'auth': ['auth', 'jwt', 'token', 'login', 'session'],
    'performance': ['performance', 'optimization', 'caching', 'lazy'],
    'ui': ['ui', 'ux', 'design', 'layout', 'responsive'],
    'backend': ['backend', 'server', 'nestjs', 'express', 'middleware'],
    'frontend': ['frontend', 'client', 'browser', 'dom'],
    'bug': ['bug', 'fix', 'error', 'crash', 'exception'],
    'refactor': ['refactor', 'cleanup', 'restructure', 'migration'],
    'cors': ['cors', 'cross-origin'],
    'security': ['security', 'vulnerability', 'xss', 'injection'],
  };

  for (const [tag, keywords] of Object.entries(tagKeywords)) {
    if (keywords.some(kw => lowerContent.includes(kw))) {
      tags.add(tag);
    }
  }

  return [...tags].slice(0, 15);
}

/** Detect project name from content */
function detectProject(content: string): string {
  // Look for workspace paths like /path/to/project-name/src/
  const workspaceMatch = content.match(/\/[\w/-]+([\w][\w-]{2,})\/(src|lib|app|components)\//);
  if (workspaceMatch && workspaceMatch[1].length > 2) return workspaceMatch[1];

  // Look for file:// URIs with project paths
  const uriMatch = content.match(/file:\/\/\/[\w/-]+([\w][\w-]{2,})\/(src|lib|app)\//);
  if (uriMatch && uriMatch[1].length > 2) return uriMatch[1];

  // Look for common project indicators
  const projectMatch = content.match(/(?:project|repo|repository|codebase)[:\s]+([a-zA-Z][\w-]{2,})/i);
  if (projectMatch) return projectMatch[1];

  return '';
}

/** Split content into sections by headings */
function splitSections(content: string): Array<{ heading: string; content: string }> {
  const sections: Array<{ heading: string; content: string }> = [];
  const parts = content.split(/^(#{1,3}\s+.+)$/m);

  for (let i = 1; i < parts.length; i += 2) {
    sections.push({
      heading: parts[i].replace(/^#+\s+/, '').trim(),
      content: (parts[i + 1] || '').trim(),
    });
  }

  return sections;
}

/** Extract code change sections (diff blocks, file modifications) */
function extractCodeChangeSections(content: string): Array<{ file: string; description: string; content: string }> {
  const changes: Array<{ file: string; description: string; content: string }> = [];

  // Match render_diffs patterns
  const diffMatches = content.matchAll(/render_diffs\(file:\/\/\/([^)]+)\)/g);
  for (const m of diffMatches) {
    changes.push({
      file: '/' + m[1],
      description: `Changes in ${basename(m[1])}`,
      content: `Diff: ${m[1]}`,
    });
  }

  // Match diff code blocks
  const diffBlocks = content.matchAll(/```diff\n([\s\S]*?)```/g);
  for (const m of diffBlocks) {
    const fileMatch = m[1].match(/[-+]{3}\s+[ab]\/(.+)/);
    changes.push({
      file: fileMatch ? fileMatch[1] : '',
      description: 'Code diff',
      content: m[1],
    });
  }

  return changes;
}

/** Extract bug fix sections */
function extractBugFixSections(content: string): Array<{ title: string; summary: string; content: string }> {
  const fixes: Array<{ title: string; summary: string; content: string }> = [];
  const sections = splitSections(content);

  for (const section of sections) {
    const heading = section.heading.toLowerCase();
    if (heading.includes('fix') || heading.includes('bug') || heading.includes('issue') || heading.includes('error')) {
      fixes.push({
        title: section.heading,
        summary: compressSummary(section.content, 200),
        content: section.content,
      });
    }
  }

  return fixes;
}

/** Extract design decisions from plan content */
function extractDecisions(content: string): Array<{ title: string; summary: string; content: string }> {
  const decisions: Array<{ title: string; summary: string; content: string }> = [];
  const sections = splitSections(content);

  for (const section of sections) {
    const heading = section.heading.toLowerCase();
    if (
      heading.includes('decision') ||
      heading.includes('approach') ||
      heading.includes('design') ||
      heading.includes('architecture') ||
      heading.includes('review required')
    ) {
      decisions.push({
        title: section.heading,
        summary: compressSummary(section.content, 200),
        content: section.content,
      });
    }
  }

  return decisions;
}

/**
 * Parse an artifact metadata JSON file.
 */
export function parseMetadata(metadataPath: string): ArtifactMetadata | null {
  try {
    if (!existsSync(metadataPath)) return null;
    const raw = readFileSync(metadataPath, 'utf-8');
    return JSON.parse(raw) as ArtifactMetadata;
  } catch {
    return null;
  }
}

/**
 * Determine artifact type from filename and metadata.
 */
export function detectArtifactType(filename: string, metadata: ArtifactMetadata | null): ArtifactMetadata['ArtifactType'] {
  if (metadata?.ArtifactType) return metadata.ArtifactType;

  const name = filename.toLowerCase();
  if (name.includes('walkthrough')) return 'walkthrough';
  if (name.includes('implementation_plan') || name.includes('plan')) return 'implementation_plan';
  if (name.includes('task')) return 'task';
  return 'other';
}
