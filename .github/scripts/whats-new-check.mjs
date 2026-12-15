// Fails when a pull request's "## What's new" section is missing, empty, mixes
// "Nothing a user sees." with other lines, or lists a change without its kind.
// The description comes in PR_BODY.
// Usage: PR_BODY=... node whats-new-check.mjs
import {
  whatsNewLines,
  whatsNewProblems,
} from '../../apps/desktop/src/renderer/whats-new/changelog.ts';

const body = process.env.PR_BODY ?? '';
const problems = whatsNewProblems(body);
for (const problem of problems) console.log(`::error::${problem}`);
if (problems.length > 0) process.exit(1);
const lines = whatsNewLines(body) ?? [];
console.log(
  lines.length === 0
    ? 'Nothing a user sees.'
    : lines.map((line) => `${line.kind}: ${line.text}`).join('\n'),
);
