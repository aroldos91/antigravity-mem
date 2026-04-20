#!/usr/bin/env node

import { loadConfig, formatConfig } from '../config.js';
import { MemoryDatabase } from '../database.js';
import { scanAll } from '../scanner.js';
import { startWebServer } from '../web/server.js';
import { startMCPServer } from '../mcp/server.js';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { Config } from '../types.js';

// ─── CLI Entry Point ───

const BANNER = `
  ╔══════════════════════════════════════╗
  ║   🧠  Antigravity Mem  v1.0.0       ║
  ║   Persistent Memory for Antigravity  ║
  ╚══════════════════════════════════════╝
`;

const HELP = `
Usage: antigravity-mem <command> [options]

Commands:
  serve       Start the web viewer + API server
  scan        Scan Antigravity brain data and populate memory
  search      Search memory from the command line
  status      Show database stats and configuration
  install     Register MCP server in Antigravity config
  mcp         Start MCP server on stdio (used by Antigravity)
  help        Show this help message

Options:
  --port <n>  Server port (default: 37888)
  --watch     Watch for new artifacts in real-time

Examples:
  antigravity-mem scan          # Import all conversations
  antigravity-mem serve         # Start web viewer at localhost:37888
  antigravity-mem search "CORS bug"
  antigravity-mem install       # Register MCP in Antigravity
`;

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || 'help';

  // Parse options
  const portIdx = args.indexOf('--port');
  const port = portIdx >= 0 ? parseInt(args[portIdx + 1]) : undefined;
  const watch = args.includes('--watch');

  const config = loadConfig({
    ...(port ? { port } : {}),
    watchMode: watch,
  });

  switch (command) {
    case 'serve':
      await cmdServe(config);
      break;
    case 'scan':
      await cmdScan(config);
      break;
    case 'search':
      await cmdSearch(config, args.slice(1).filter(a => !a.startsWith('--')).join(' '));
      break;
    case 'status':
      await cmdStatus(config);
      break;
    case 'install':
      await cmdInstall(config);
      break;
    case 'mcp':
      await cmdMCP(config);
      break;
    case 'help':
    case '--help':
    case '-h':
      console.log(BANNER);
      console.log(HELP);
      break;
    default:
      console.log(`Unknown command: ${command}\n`);
      console.log(HELP);
      process.exit(1);
  }
}

// ─── Commands ───

async function cmdServe(config: Config) {
  console.log(BANNER);
  console.log('📡 Configuration:');
  console.log(formatConfig(config));

  const db = new MemoryDatabase(config);
  await db.ensureReady();

  // Auto-scan on first serve if database is empty
  const stats = db.getStats();
  if (stats.total_observations === 0) {
    console.log('\n🔄 First run detected — scanning Antigravity brain data...');
    await scanAll(config, db);
  }

  await startWebServer(config, db);

  console.log(`\n  Press Ctrl+C to stop\n`);

  // Keep process alive
  process.on('SIGINT', () => {
    console.log('\n\n👋 Shutting down...');
    db.close();
    process.exit(0);
  });
}

async function cmdScan(config: Config) {
  console.log(BANNER);
  const db = new MemoryDatabase(config);
  await db.ensureReady();

  const result = await scanAll(config, db);

  // Show stats after scan
  const stats = db.getStats();
  console.log('📊 Database after scan:');
  console.log(`  Observations: ${stats.total_observations}`);
  console.log(`  Sessions: ${stats.total_sessions}`);
  console.log(`  Projects: ${stats.total_projects}`);

  if (stats.top_projects.length > 0) {
    console.log('\n📁 Projects found:');
    for (const p of stats.top_projects) {
      console.log(`  • ${p.project}: ${p.count} observations`);
    }
  }

  if (stats.top_tags.length > 0) {
    console.log('\n🏷️  Top tags:');
    for (const t of stats.top_tags.slice(0, 10)) {
      console.log(`  • ${t.tag}: ${t.count}`);
    }
  }

  db.close();
}

async function cmdSearch(config: Config, query: string) {
  if (!query) {
    console.log('Usage: antigravity-mem search <query>');
    process.exit(1);
  }

  const db = new MemoryDatabase(config);
  await db.ensureReady();
  const results = db.search(query, { limit: 15 });

  if (results.length === 0) {
    console.log(`\n  No results found for "${query}"\n`);
    db.close();
    return;
  }

  console.log(`\n🔍 Found ${results.length} results for "${query}":\n`);

  for (const r of results) {
    const icon = getTypeIcon(r.type);
    console.log(`  ${icon} [#${r.id}] ${r.title}`);
    console.log(`     ${r.type} · ${r.project || 'no project'} · score: ${r.score.toFixed(2)}`);
    console.log(`     ${r.summary.slice(0, 120)}`);
    console.log();
  }

  db.close();
}

async function cmdStatus(config: Config) {
  console.log(BANNER);
  console.log('📡 Configuration:');
  console.log(formatConfig(config));
  console.log();

  if (!existsSync(config.dbPath)) {
    console.log('⚠️  Database not found. Run `antigravity-mem scan` first.');
    return;
  }

  const db = new MemoryDatabase(config);
  await db.ensureReady();
  const stats = db.getStats();

  console.log('📊 Memory Statistics:');
  console.log(`  Observations: ${stats.total_observations}`);
  console.log(`  Sessions:     ${stats.total_sessions}`);
  console.log(`  Projects:     ${stats.total_projects}`);
  console.log(`  DB Size:      ${(stats.database_size_bytes / 1024).toFixed(1)} KB`);

  if (stats.date_range.earliest) {
    console.log(`  Date Range:   ${stats.date_range.earliest.slice(0, 10)} → ${stats.date_range.latest.slice(0, 10)}`);
  }

  if (Object.keys(stats.observation_types).length > 0) {
    console.log('\n📋 By Type:');
    for (const [type, count] of Object.entries(stats.observation_types)) {
      console.log(`  • ${type}: ${count}`);
    }
  }

  // Check MCP config
  const mcpConfigPath = join(config.antigravityDataDir, 'mcp_config.json');
  if (existsSync(mcpConfigPath)) {
    try {
      const mcpContent = readFileSync(mcpConfigPath, 'utf-8').trim();
      if (mcpContent && mcpContent.includes('antigravity-mem')) {
        console.log('\n🔌 MCP: ✅ Registered in Antigravity');
      } else {
        console.log('\n🔌 MCP: ❌ Not registered. Run `antigravity-mem install`');
      }
    } catch {
      console.log('\n🔌 MCP: ❌ Not registered. Run `antigravity-mem install`');
    }
  }

  db.close();
}

async function cmdInstall(config: Config) {
  console.log(BANNER);

  const mcpConfigPath = join(config.antigravityDataDir, 'mcp_config.json');
  console.log(`📝 Registering MCP server in: ${mcpConfigPath}`);

  // Build the MCP configuration entry
  const mcpEntry = {
    mcpServers: {
      'antigravity-mem': {
        command: 'npx',
        args: ['tsx', join(process.cwd(), 'src', 'cli', 'index.ts'), 'mcp'],
        env: {},
      }
    }
  };

  // Read existing config or create new
  let existingConfig: Record<string, unknown> = {};
  if (existsSync(mcpConfigPath)) {
    try {
      const content = readFileSync(mcpConfigPath, 'utf-8').trim();
      if (content) {
        existingConfig = JSON.parse(content);
      }
    } catch {
      // Start fresh
    }
  }

  // Merge
  const servers = (existingConfig.mcpServers || {}) as Record<string, unknown>;
  servers['antigravity-mem'] = mcpEntry.mcpServers['antigravity-mem'];
  existingConfig.mcpServers = servers;

  writeFileSync(mcpConfigPath, JSON.stringify(existingConfig, null, 2) + '\n');

  console.log('✅ MCP server registered successfully!');
  console.log('\n  Antigravity will now have access to these tools:');
  console.log('  • memory_search  — Search your coding memory');
  console.log('  • memory_timeline — Chronological context');
  console.log('  • memory_get     — Full observation details');
  console.log('  • memory_stats   — Memory statistics');
  console.log('\n  Restart Antigravity to activate.\n');
}

async function cmdMCP(config: Config) {
  const db = new MemoryDatabase(config);
  await db.ensureReady();
  await startMCPServer(config, db);
}

// ─── Helpers ───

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

// ─── Run ───
main().catch(err => {
  console.error('💥 Fatal error:', err);
  process.exit(1);
});
