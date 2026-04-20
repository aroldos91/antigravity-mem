// ─── Heuristic Compressor ───
// Compresses observation content without AI — uses keyword extraction,
// sentence ranking, and deduplication.

/**
 * Compress a long text into a shorter summary using heuristics.
 */
export function compressText(text: string, maxLength = 500): string {
  if (text.length <= maxLength) return text;

  // Step 1: Remove markdown formatting noise
  let clean = text
    .replace(/```[\s\S]*?```/g, '') // Remove code blocks
    .replace(/!\[.*?\]\(.*?\)/g, '')  // Remove images
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // Keep link text
    .replace(/#{1,6}\s+/g, '')  // Remove heading markers
    .replace(/[*_~`]/g, '')     // Remove emphasis markers
    .replace(/>\s?\[!.*?\]\n/g, '') // Remove alert blocks
    .replace(/>\s/g, '')        // Remove blockquotes
    .replace(/[-*]\s+/g, '• ') // Normalize list markers
    .replace(/\n{3,}/g, '\n\n') // Collapse multiple newlines
    .trim();

  // Step 2: Score sentences by importance
  const sentences = clean
    .split(/(?<=[.!?\n])\s+/)
    .filter(s => s.trim().length > 15);

  if (sentences.length === 0) return clean.slice(0, maxLength);

  const scored = sentences.map(sentence => ({
    text: sentence.trim(),
    score: scoreSentence(sentence),
  }));

  // Step 3: Sort by score, take top sentences
  scored.sort((a, b) => b.score - a.score);

  let result = '';
  for (const item of scored) {
    if ((result + item.text).length > maxLength) break;
    result += (result ? ' ' : '') + item.text;
  }

  return result || clean.slice(0, maxLength);
}

/**
 * Score a sentence by importance based on keyword signals.
 */
function scoreSentence(sentence: string): number {
  let score = 0;
  const lower = sentence.toLowerCase();

  // Action verbs indicate important information
  const actionWords = ['implemented', 'fixed', 'created', 'added', 'removed', 'updated',
    'refactored', 'migrated', 'deployed', 'configured', 'resolved', 'modified',
    'built', 'designed', 'integrated', 'tested', 'debugged', 'optimized'];
  for (const word of actionWords) {
    if (lower.includes(word)) score += 3;
  }

  // Technical terms add value
  const techTerms = ['api', 'database', 'component', 'service', 'endpoint', 'query',
    'schema', 'migration', 'cors', 'auth', 'token', 'webpack', 'docker', 'aws'];
  for (const term of techTerms) {
    if (lower.includes(term)) score += 2;
  }

  // File paths are valuable context
  if (sentence.match(/[\w/]+\.\w+/)) score += 2;

  // Sentences with specific details score higher
  if (sentence.match(/\d+/)) score += 1; // Numbers
  if (sentence.includes('because') || sentence.includes('since')) score += 2; // Reasoning
  if (sentence.includes('error') || sentence.includes('bug')) score += 2;

  // Penalize very short or very long sentences
  if (sentence.length < 30) score -= 1;
  if (sentence.length > 300) score -= 1;

  // First sentences of content tend to be summaries
  return score;
}

/**
 * Extract the most important keywords from text.
 */
export function extractKeywords(text: string, maxKeywords = 10): string[] {
  const lower = text.toLowerCase();

  // Remove common stop words
  const stopWords = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
    'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
    'should', 'may', 'might', 'can', 'shall', 'to', 'of', 'in', 'for',
    'on', 'with', 'at', 'by', 'from', 'as', 'into', 'through', 'during',
    'before', 'after', 'above', 'below', 'this', 'that', 'these', 'those',
    'it', 'its', 'and', 'but', 'or', 'nor', 'not', 'no', 'so', 'if',
    'then', 'than', 'when', 'where', 'how', 'what', 'which', 'who', 'whom',
    'all', 'each', 'every', 'both', 'few', 'more', 'most', 'other', 'some',
    'such', 'only', 'own', 'same', 'also', 'just', 'very', 'file', 'new',
  ]);

  // Tokenize and count
  const words = lower
    .replace(/[^a-z0-9\s-_]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 2 && !stopWords.has(w));

  const counts: Record<string, number> = {};
  for (const word of words) {
    counts[word] = (counts[word] || 0) + 1;
  }

  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxKeywords)
    .map(([word]) => word);
}
