# Codex automation

Thomas's ChatGPT plan includes Codex. A scheduled automation in the Codex app on his computer lets Codex take a steady share of the backlog: every 2 hours it picks one issue labelled `codex` and starts a Codex cloud task for it (`codex exec --cloud`) in his Codex cloud environment. The task builds the issue and opens a draft pull request, which the factory's Codex lane reviews and merges (AGENTS.md, Factory › Codex). Nothing is built on the computer; it only hands out the work.

Why this way (checked 2026-12-14):

- It runs on the ChatGPT plan, the same signed-in Codex as Thomas's own work. No API key, no extra bill, in line with "Subscriptions, never API keys" in DECISIONS.md.
- OpenAI's GitHub Action (`openai/codex-action`) needs an `OPENAI_API_KEY` and is billed per token on the API, apart from the plan. Putting a ChatGPT sign-in (`auth.json`) into a GitHub secret would leak a personal session into a public repository's CI. Neither is used.
- `@codex` on GitHub starts reviews and fixes on pull requests, but not work from an issue. The Codex lane still uses `@codex` comments for fixes on Codex pull requests.
- The building runs in Codex cloud, so the computer only needs to be on, with the Codex app open, when a run fires; a missed run is simply skipped. The cloud task runs on even if the computer sleeps afterwards.
- The cloud environment needs Node 24 and pnpm 10 so the task can run `pnpm check`, and it must be able to push a branch and open a pull request. If a task ends without one, open its pull request from the task in Codex web with **Create PR** (then mark it a draft), and the lane takes it from there.
- An issue gets a `Codex cloud task started` comment when its task starts, so the next run doesn't hand it out again while the task is still building.

## The cap

Two checks keep Codex from outrunning the review lane:

- Codex skips a run while 5 or more `codex` issues are outstanding (AGENTS.md, Working as Codex, step 2). An issue is outstanding while an open pull request closes it or its cloud task started in the last 6 hours. The count is of issue numbers, so an issue whose task has just opened its pull request counts once, not twice.
- The dispatcher only labels new `codex` issues while fewer than 5 are outstanding by that same count, and keeps about 10 open `codex` issues with no pull request yet.

With runs every 2 hours from 08:00 to 02:00 that is at most 10 Codex pull requests a day, and in practice no more than the lane merges; the lane's own `maxCodexReviewsPerDay` still applies. A run that starts before the last one has pushed can briefly go one over the cap. To change the pace, change the schedule, or the number 5 in AGENTS.md (Labelling and Working as Codex, step 2) and on this page.

## Set it up (Thomas, once)

1. In the Codex app, open your Ariadne clone as a project. Check that `gh auth status` shows you signed in; nothing else is needed locally.
2. Check your Codex cloud environment for this repository: Node 24, pnpm 10, `pnpm install` in its setup script, and permission to push branches and open pull requests.
3. Create an automation for that project: schedule **every 2 hours from 08:00 to 02:00** Brussels time, and this prompt:

   > Follow "Working as Codex" in AGENTS.md of this repository, steps 1 to 4: start at most one Codex cloud task, then stop. Don't build anything on this computer.

To pause Codex, turn the automation off in the Codex app. Removing every `codex` label also leaves it nothing to do.
