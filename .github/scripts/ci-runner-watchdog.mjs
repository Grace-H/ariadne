// Keeps the CI_RUNNER variable, which check.yml runs its job on, pointed at a
// machine that can take it: the self-hosted runner (label `ariadne-ci`) while
// one is online, `ubuntu-latest` otherwise. When no runner is online it also
// cancels and re-runs checks that have waited for one for a few minutes, so
// they run on GitHub's machines instead. Ending the trial is removing the
// runners in Settings › Actions › Runners: the next run points CI back at
// GitHub. Runs every 10 minutes from .github/workflows/ci-runner-watchdog.yml.
//
// Usage: GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo node ci-runner-watchdog.mjs

import { setTimeout as sleep } from 'node:timers/promises';

const API = 'https://api.github.com';
const LABEL = 'ariadne-ci';
const FALLBACK = 'ubuntu-latest';
const VARIABLE = 'CI_RUNNER';
const WORKFLOW = 'check.yml';
const STUCK_MS = 5 * 60_000;
const repo = process.env.GITHUB_REPOSITORY;
const token = process.env.GITHUB_TOKEN;

/**
 * @param {string} path
 * @param {RequestInit} [init]
 */
async function github(path, init = {}) {
  const response = await globalThis.fetch(`${API}/repos/${repo}${path}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
    },
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(
      `${init.method ?? 'GET'} ${path}: ${response.status} ${await response.text()}`,
    );
  }
  return response;
}

/** @param {string} path */
async function read(path) {
  const response = await github(path);
  return response.status === 404 ? undefined : response.json();
}

async function runnerOnline() {
  const { runners } = await read('/actions/runners?per_page=100');
  const ours = runners.filter((runner) =>
    runner.labels.some((label) => label.name === LABEL),
  );
  for (const runner of ours)
    console.log(
      `${runner.name}: ${runner.status}${runner.busy ? ', busy' : ''}`,
    );
  if (ours.length === 0) console.log(`No runner has the ${LABEL} label.`);
  return ours.some((runner) => runner.status === 'online');
}

/** @param {string} value */
async function point(value) {
  const current = await read(`/actions/variables/${VARIABLE}`);
  if (current?.value === value) return;
  const body = JSON.stringify({ name: VARIABLE, value });
  if (current)
    await github(`/actions/variables/${VARIABLE}`, { method: 'PATCH', body });
  else await github('/actions/variables', { method: 'POST', body });
  console.log(`${VARIABLE}: ${current?.value ?? '(unset)'} → ${value}`);
}

/** @param {number} runId */
async function waitUntilCompleted(runId) {
  for (let tries = 0; tries < 24; tries += 1) {
    await sleep(5_000);
    if ((await read(`/actions/runs/${runId}`)).status === 'completed') return;
  }
  throw new Error(`run ${runId} did not stop within 2 minutes of its cancel`);
}

/** @param {number} runId */
async function rerun(runId) {
  try {
    await github(`/actions/runs/${runId}/rerun`, { method: 'POST' });
  } catch {
    await sleep(10_000);
    await github(`/actions/runs/${runId}/rerun`, { method: 'POST' });
  }
}

/**
 * Cancels each check waiting for the runner, then runs it again on `FALLBACK`.
 * Only the newest run of each branch: re-running an older one would join the
 * branch's concurrency group last and cancel the run for the newer commit.
 * @returns {Promise<boolean>} whether every stuck check was restarted
 */
async function restartStuckChecks() {
  const { workflow_runs: runs } = await read(
    `/actions/workflows/${WORKFLOW}/runs?status=queued&per_page=100`,
  );
  const seen = new Set();
  let ok = true;
  for (const run of runs) {
    if (seen.has(run.head_branch)) continue;
    seen.add(run.head_branch);
    try {
      const { jobs } = await read(`/actions/runs/${run.id}/jobs`);
      const stuck = jobs.some(
        (job) =>
          job.status === 'queued' &&
          job.labels.includes(LABEL) &&
          Date.now() - Date.parse(job.created_at) > STUCK_MS,
      );
      if (!stuck) continue;
      await github(`/actions/runs/${run.id}/cancel`, { method: 'POST' });
      await waitUntilCompleted(run.id);
      await rerun(run.id);
      console.log(`Restarted ${run.html_url} on ${FALLBACK}.`);
    } catch (error) {
      ok = false;
      console.log(
        `::error::Could not restart ${run.html_url}: ${String(error)}`,
      );
    }
  }
  return ok;
}

if (!token) {
  console.log(
    '::warning::No CI_RUNNER_TOKEN secret, so CI stays on GitHub’s machines.',
  );
  process.exit(0);
}
const online = await runnerOnline();
await point(online ? LABEL : FALLBACK);
if (!online && !(await restartStuckChecks())) process.exit(1);
