#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createGitMonitorMcpServer } from './index.js';

async function main() {
  const server = createGitMonitorMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`git-monitor-mcp fatal error: ${message}\n`);
  process.exit(1);
});
