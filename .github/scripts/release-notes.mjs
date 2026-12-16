// Writes release notes for a desktop build: the changes since the previous
// build grouped under New, Improved and Fixed (from each pull request's
// "What's new" lines, like the app's changelog), then each pull request's
// "Try it" steps.
// Usage: node release-notes.mjs <owner/repo> <sha> <build-number> [--publish]  (needs gh)
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { listReleases, releasePlan } from '../../scripts/windows-releases.mjs';
import { notesByKind } from '../../apps/desktop/src/renderer/whats-new/changelog.ts';

const [repo, sha, build, mode] = process.argv.slice(2);
const gh = (...args) =>
  execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64e6 });
const api = (path) => JSON.parse(gh('api', `repos/${repo}/${path}`));

const buildNumber = Number(build);
if (!Number.isInteger(buildNumber) || buildNumber < 1) {
  console.error(
    `The build number must be a positive whole number, got "${build}".`,
  );
  process.exit(1);
}
const releases = listReleases(api);
const { action, since, prune } = releasePlan(releases, buildNumber);
if (mode === '--publish') {
  const output = process.env.GITHUB_OUTPUT;
  if (!output) {
    console.error(
      '--publish writes its answer to GITHUB_OUTPUT, which is not set.',
    );
    process.exit(1);
  }
  appendFileSync(output, `action=${action}\nprune=${prune.join(' ')}\n`);
  if (action !== 'create') process.exit(0);
}

// A build covers an epic's merges, often several days: page through them, since one
// compare page holds 30 commits by default.
const commits = [];
for (let page = 1; ; page++) {
  const batch = api(
    `compare/${since}...${sha}?per_page=100&page=${page}`,
  ).commits;
  commits.push(...batch);
  if (batch.length < 100) break;
}

const prNumbers = [
  ...new Set(
    commits
      .map((c) => c.commit.message.split('\n')[0].match(/\(#(\d+)\)\s*$/)?.[1])
      .filter(Boolean)
      .map(Number),
  ),
];

/** The body of a "## Try it" section, if the PR has one. */
function tryIt(body) {
  const sections = (body ?? '').split(/^## +/m);
  const heading = /^try it\b[^\n]*\n/i;
  const section = sections.find((s) => heading.test(s));
  return section?.replace(heading, '').trim() || undefined;
}

const lines = [
  `Build ${build} from \`${sha.slice(0, 7)}\`. Install with the \`.exe\` below.`,
  '',
  'The installer is not signed yet: if Windows SmartScreen warns you, choose **More info → Run anyway**.',
  '',
  `## Changes since ${since === 'v0-archive' ? 'the v2 fresh start' : since}`,
  '',
];
if (prNumbers.length === 0)
  lines.push('- No pull requests merged since the last build.');
const pulls = prNumbers.reverse().map((n) => api(`pulls/${n}`));
lines.push(
  ...notesByKind(
    pulls.map((pr) => ({
      number: pr.number,
      title: pr.title,
      body: pr.body ?? '',
    })),
  ),
);
const withSteps = pulls.flatMap((pr) => {
  const steps = tryIt(pr.body);
  return steps ? [{ pr, steps }] : [];
});
// GitHub refuses release notes over 125,000 characters; a day of merges
// can come close, so the Try it steps stop well before that.
const NOTES_LIMIT = 100_000;
if (withSteps.length > 0) {
  lines.push('## Try it', '');
  let size = lines.join('\n').length;
  for (const [index, { pr, steps }] of withSteps.entries()) {
    const block = [`**${pr.title}** (#${pr.number})`, '', steps, ''];
    size += block.join('\n').length + 1;
    if (size > NOTES_LIMIT) {
      lines.push(
        `The steps for ${withSteps.length - index} more pull requests are in their descriptions.`,
      );
      break;
    }
    lines.push(...block);
  }
}
process.stdout.write(`${lines.join('\n')}\n`);
