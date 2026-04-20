import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { MemoryDatabase } from '../database.js';
import type { Config } from '../types.js';

// ─── MCP Server ───
// Exposes memory search tools to Antigravity via Model Context Protocol.

export function createMCPServer(config: Config, db: MemoryDatabase): Server {
  const server = new Server(
    {
      name: 'antigravity-mem',
      version: '1.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // ─── List Tools ───
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: 'memory_search',
        description: 'Search your coding memory for past observations, code changes, bug fixes, decisions and more. Returns a compact index with IDs — use memory_get to fetch full details for interesting results.',
        inputSchema: {
          type: 'object' as const,
          properties: {
            query: {
              type: 'string',
              description: 'Search query (supports FTS5 syntax: AND, OR, NOT, prefix*)',
            },
            type: {
              type: 'string',
              description: 'Filter by observation type',
              enum: ['walkthrough', 'task', 'plan', 'analysis', 'code_change', 'bug_fix', 'decision', 'research', 'configuration'],
            },
            project: {
              type: 'string',
              description: 'Filter by project name',
            },
            limit: {
              type: 'number',
              description: 'Max results (default: 20)',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'memory_timeline',
        description: 'Get chronological context around a specific observation or date. Useful for understanding what was happening before/after a particular event.',
        inputSchema: {
          type: 'object' as const,
          properties: {
            around_id: {
              type: 'number',
              description: 'Observation ID to center the timeline around',
            },
            around_date: {
              type: 'string',
              description: 'ISO date to center the timeline around (e.g., "2026-04-15")',
            },
            window: {
              type: 'number',
              description: 'Number of observations to return (default: 10)',
            },
          },
        },
      },
      {
        name: 'memory_get',
        description: 'Fetch full observation details by IDs. Use this after memory_search to get complete content for interesting results.',
        inputSchema: {
          type: 'object' as const,
          properties: {
            ids: {
              type: 'array',
              items: { type: 'number' },
              description: 'List of observation IDs to retrieve',
            },
          },
          required: ['ids'],
        },
      },
      {
        name: 'memory_stats',
        description: 'Get statistics about your stored memory — total observations, projects, date ranges, top tags, etc.',
        inputSchema: {
          type: 'object' as const,
          properties: {},
        },
      },
    ],
  }));

  // ─── Handle Tool Calls ───
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    switch (name) {
      case 'memory_search': {
        const { query, type, project, limit } = args as {
          query: string;
          type?: string;
          project?: string;
          limit?: number;
        };

        const results = db.search(query, { type, project, limit });

        if (results.length === 0) {
          return {
            content: [{ type: 'text' as const, text: `No results found for "${query}"` }],
          };
        }

        const formatted = results.map(r =>
          `[#${r.id}] [${r.type}] ${r.title} (${r.project || 'no project'}) — score: ${r.score.toFixed(2)}\n  ${r.summary.slice(0, 150)}`
        ).join('\n\n');

        return {
          content: [{
            type: 'text' as const,
            text: `Found ${results.length} results for "${query}":\n\n${formatted}\n\nUse memory_get with IDs to fetch full details.`,
          }],
        };
      }

      case 'memory_timeline': {
        const { around_id, around_date, window } = args as {
          around_id?: number;
          around_date?: string;
          window?: number;
        };

        const entries = db.timeline({ around_id, around_date, window });

        if (entries.length === 0) {
          return {
            content: [{ type: 'text' as const, text: 'No timeline entries found.' }],
          };
        }

        const formatted = entries.map(e =>
          `[#${e.id}] ${e.timestamp} [${e.type}] ${e.title}\n  ${e.summary.slice(0, 200)}`
        ).join('\n\n');

        return {
          content: [{
            type: 'text' as const,
            text: `Timeline (${entries.length} entries):\n\n${formatted}`,
          }],
        };
      }

      case 'memory_get': {
        const { ids } = args as { ids: number[] };

        const observations = db.getObservations(ids);

        if (observations.length === 0) {
          return {
            content: [{ type: 'text' as const, text: `No observations found for IDs: ${ids.join(', ')}` }],
          };
        }

        const formatted = observations.map(o => [
          `═══ Observation #${o.id} ═══`,
          `Type: ${o.type}`,
          `Title: ${o.title}`,
          `Project: ${o.project || 'N/A'}`,
          `Time: ${o.timestamp}`,
          `Files: ${o.files_touched.length > 0 ? o.files_touched.join(', ') : 'none'}`,
          `Tags: ${o.tags.join(', ')}`,
          `Conversation: ${o.conversation_id}`,
          `\n${o.content}`,
        ].join('\n')).join('\n\n');

        return {
          content: [{ type: 'text' as const, text: formatted }],
        };
      }

      case 'memory_stats': {
        const stats = db.getStats();

        const formatted = [
          `📊 Memory Statistics`,
          `═══════════════════`,
          `Total Observations: ${stats.total_observations}`,
          `Total Sessions: ${stats.total_sessions}`,
          `Total Projects: ${stats.total_projects}`,
          `Database Size: ${(stats.database_size_bytes / 1024).toFixed(1)} KB`,
          ``,
          `📅 Date Range: ${stats.date_range.earliest || 'N/A'} → ${stats.date_range.latest || 'N/A'}`,
          ``,
          `📁 Top Projects:`,
          ...stats.top_projects.map(p => `  • ${p.project}: ${p.count} observations`),
          ``,
          `📋 By Type:`,
          ...Object.entries(stats.observation_types).map(([t, c]) => `  • ${t}: ${c}`),
          ``,
          `🏷️ Top Tags:`,
          ...stats.top_tags.map(t => `  • ${t.tag}: ${t.count}`),
        ].join('\n');

        return {
          content: [{ type: 'text' as const, text: formatted }],
        };
      }

      default:
        return {
          content: [{ type: 'text' as const, text: `Unknown tool: ${name}` }],
          isError: true,
        };
    }
  });

  return server;
}

/**
 * Start the MCP server on stdio transport.
 */
export async function startMCPServer(config: Config, db: MemoryDatabase): Promise<void> {
  const server = createMCPServer(config, db);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('🔌 MCP Server started on stdio');
}
