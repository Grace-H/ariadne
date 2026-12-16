import { writeFileSync } from 'node:fs';

/** Vitest's own file timings for this run, even if a test failed. */
export default class TestTimes {
  onTestRunEnd(modules) {
    // A report is only a help: it never fails the tests.
    const file = process.env.ARIADNE_TEST_TIMES;
    if (!file) return;
    try {
      writeFileSync(file, slowestFiles(modules));
    } catch {
      // No report this run.
    }
  }
}

export function slowestFiles(modules) {
  const lines = modules
    .map((file) => ({
      name: file.relativeModuleId,
      ms: file.diagnostic()?.duration ?? 0,
    }))
    .filter(({ ms }) => ms > 0)
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 5)
    .map(({ name, ms }) => `  ${(ms / 1000).toFixed(1)} s  ${name}`);
  return lines.length ? ['Slowest test files:', ...lines].join('\n') : '';
}
