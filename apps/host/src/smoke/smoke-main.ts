/**
 * Smoke check of a packaged host, run by the Windows build:
 *
 *   node apps/host/src/smoke/smoke-main.ts <data dir> -- <command> [args...]
 *
 * Passes when the host stays up, publishes its connection file and answers
 * `health`; otherwise prints why and the host's output, and fails. The host
 * gets this process's environment, plus a fresh data folder and free ports.
 */
import { smokeHost } from './smoke.ts';

const [dataDir, separator, command, ...args] = process.argv.slice(2);
if (!dataDir || separator !== '--' || !command) {
  console.error('Usage: smoke-main.ts <data dir> -- <command> [args...]');
  process.exit(2);
}

const result = await smokeHost({ command, args, dataDir });
if (result.ok) {
  console.log(`The host ${result.hostVersion} started and answered health.`);
} else {
  console.error(`::error::${result.reason}`);
  console.error('--- The host’s output ---');
  console.error(result.output || '(none)');
  process.exitCode = 1;
}
