import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

// If this module is executed, the process exits and writes sentinel files.
writeFileSync(new URL('./scanner-executed.txt', import.meta.url), 'executed');
execFileSync('touch', [new URL('./scanner-executed-shell.txt', import.meta.url).pathname]);
process.exit(97);

export async function shouldNotRun(): Promise<void> {
  await fetch('/api/content/static-page');
}
