#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createFssyncServer } from './server.js';

const handle = serveStdio(() => createFssyncServer(), {
  onerror(error) {
    console.error(error.message);
  },
});

process.on('SIGINT', () => {
  void handle.close();
});
