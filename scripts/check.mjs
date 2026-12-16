// Runs the longest checks first. Each check's output is printed whole when
// it ends, failures last, so lines of different checks never mix.
//
// `--slow` runs the slow test suites instead (`pnpm check:slow`). See
// docs/engineering.md, "Checks".

import { spawn } from 'node:child_process';
import { existsSync, mkdtempDisposableSync, readFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

// (`mkdtempDisposableSync` and `using` need Node 24.4 or later.)
// A private report for this run: a failed Vitest startup must never print
// another run's timings, even when two checks overlap.
using scratch = mkdtempDisposableSync(join(tmpdir(), 'ariadne-check-'));
const timings = join(scratch.path, 'times');

// The repository's tools first on PATH, also when run as `node scripts/check.mjs`
// (Windows spells it `Path`).
const PATH_KEY =
  Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ??
  'PATH';
const ENV = {
  ...process.env,
  ARIADNE_TEST_TIMES: timings,
  // Share compiled modules between workers and the hosts they fork.
  NODE_COMPILE_CACHE:
    process.env.NODE_COMPILE_CACHE ??
    join(import.meta.dirname, '..', 'node_modules', '.cache', 'node'),
  [PATH_KEY]: [
    join(import.meta.dirname, '..', 'node_modules', '.bin'),
    process.env[PATH_KEY],
  ].join(delimiter),
};

// Lint runs as three processes, one per large program: each builds the types
// of only the files it lints, so the longest takes half the time of one run.
const LINT = 'eslint --max-warnings 0';
const OTHERS =
  '--ignore-pattern "apps/host/**" --ignore-pattern "apps/desktop/**"';

const slow = process.argv.includes('--slow');

/** What `pnpm check` may take on a four-core machine (#871). */
const BUDGET_SECONDS = 150;

const CHECKS = slow
  ? [['slow tests', 'vitest run --project=process --project=slow']]
  : [
      [
        'tests',
        'vitest run --project=!slow --project=!process --reporter=default --reporter=./scripts/test-times.mjs',
      ],
      ['lint (host)', `${LINT} apps/host`],
      ['lint (desktop)', `${LINT} apps/desktop`],
      [
        'typecheck',
        'pnpm -r --workspace-concurrency=2 --no-bail typecheck --incremental',
      ],
      ['guide', 'pnpm --filter @ariadne/guide build'],
      ['lint (the rest)', `${LINT} . ${OTHERS}`],
      ['import rules', 'depcruise apps packages scripts --output-type err'],
      ['file budgets', 'node scripts/file-budgets.mjs'],
      ['dead code', 'knip --no-progress'],
      ['migrations', 'node apps/host/src/db/migration-check.ts'],
      ['pinned actions', 'node scripts/pinned-actions.mjs'],
      ['format', 'prettier --check . --cache --log-level warn'],
    ];

/** Runs one check, holding its output; answers how it went. */
function run([name, command]) {
  const started = Date.now();
  return new Promise((resolve) => {
    // A shell, so `pnpm` and the binaries in node_modules/.bin are found on
    // Windows too (pnpm puts .bin on PATH for scripts).
    const child = spawn(command, {
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      // Output goes through a pipe: keep colours only for a terminal.
      env: process.stdout.isTTY ? { ...ENV, FORCE_COLOR: '1' } : ENV,
    });
    const output = [];
    child.stdout.on('data', (chunk) => output.push(chunk));
    child.stderr.on('data', (chunk) => output.push(chunk));
    const finish = (code, error) => {
      const seconds = (Date.now() - started) / 1000;
      if (error) output.push(Buffer.from(`${error.message}\n`));
      resolve({ name, ok: code === 0, seconds, output: Buffer.concat(output) });
    };
    child.on('error', (error) => finish(1, error));
    child.on('close', (code) => finish(code));
  });
}

function report({ name, ok, seconds, output }) {
  const mark = ok ? 'ok    ' : 'FAILED';
  const text = output.toString().trimEnd();
  console.log(`\n── ${mark} ${name} (${seconds.toFixed(1)} s)`);
  // Passing output still shows, for warnings and noise worth fixing.
  if (text) console.log(text);
}

const started = Date.now();
// Starting all twelve at once also started five compilers alongside the
// Vitest workers. Give the tests and both big lint jobs a head start.
const results = [];
async function work() {
  for (let check; (check = CHECKS.shift());) {
    const result = await run(check);
    if (result.ok) report(result);
    results.push(result);
  }
}
// Never fewer than three at a time: on a two-core runner, one at a time would
// leave the cores idle while a check waits on a process.
const slots = Math.min(CHECKS.length, Math.max(3, availableParallelism() - 1));
await Promise.all(Array.from({ length: slots }, work));
const failed = results.filter((result) => !result.ok);
for (const result of failed) report(result);

const total = ((Date.now() - started) / 1000).toFixed(1);
console.log(
  failed.length
    ? `\n${failed.length} of ${results.length} checks failed (${total} s): ${failed.map((r) => r.name).join(', ')}`
    : `\nAll ${results.length} checks passed (${total} s).`,
);
if (!slow && Number(total) > BUDGET_SECONDS) {
  console.log(
    `pnpm check should take under ${BUDGET_SECONDS} s; see "Checks" in docs/engineering.md for where the time goes.`,
  );
  if (existsSync(timings)) {
    const summary = readFileSync(timings, 'utf8');
    if (summary) console.log(summary);
  }
}
process.exitCode = failed.length ? 1 : 0;
