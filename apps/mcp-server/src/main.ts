#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createFssyncServer } from './server.js';

const experimentalTools =
  process.argv.includes('--experimental-tools') ||
  process.env.FSSYNC_MCP_EXPERIMENTAL_TOOLS === '1' ||
  process.env.FSSYNC_MCP_EXPERIMENTAL_TOOLS === 'true';

const handle = serveStdio(() => createFssyncServer({ experimentalTools }), {
  onerror(error) {
    console.error(error.message);
  },
});

process.on('SIGINT', () => {
  void handle.close();
});
