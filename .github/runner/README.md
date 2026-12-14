# Self-hosted CI runner

A trial from 2026-12-14 to about 2027-01-14 (Thomas, to make checks faster): the Check job of pull requests from this repository's own branches runs on a DigitalOcean server instead of GitHub's machines. The Windows installer, the guide and every other workflow stay on GitHub's machines.

## Why it is faster

GitHub's free machine for a public repository has 4 cores and 16 GB. `pnpm check` takes about 14 CPU-minutes, so it is bound by cores: on 2026-12-14 a check waited about 3.5 minutes (up to 9) for a free machine and then ran about 4.5 minutes. The server is a CPU-Optimized droplet with 8 dedicated cores and 16 GB, so a check starts at once and runs on twice the cores. Dedicated cores also keep the in-suite speed tests steady, which shared cores would not. The server runs two runners, so two checks never wait for each other; while both run at once each gets about four cores, as on GitHub's machines, without the wait.

## How CI picks a machine

- `check.yml` runs on the machine the repository variable `CI_RUNNER` names, and on `ubuntu-latest` when it is unset or the pull request comes from a fork.
- The **CI runner watchdog** workflow runs every 10 minutes. It sets `CI_RUNNER` to `ariadne-ci` (the runners' label) while a runner is online and to `ubuntu-latest` while none is, and cancels and re-runs any check that has waited more than 5 minutes for a runner that is gone. GitHub starts scheduled runs late when it is busy, so a server that goes down usually costs a waiting check 15 to 30 minutes, never a stalled factory. A runner that is online but broken (a full disk) is not caught: its checks fail, and the fix is to end the trial or rebuild the server.
- The watchdog uses the secret `CI_RUNNER_TOKEN`, a fine-grained token for this repository only (Actions read and write, Administration read, Variables read and write). Without it the watchdog does nothing and CI stays on GitHub's machines. It runs from `main` only, never for a pull request.

## How the server is kept safe

The repository is public, and a self-hosted runner runs whatever code a job gives it.

- **Forks never reach it.** A fork's pull request runs the fork's own copy of the workflow, so the `runs-on` guard is not enough: the repository setting **Settings › Actions › General › Approval for running fork pull request workflows** is set to **Require approval for all external contributors**, so no fork runs anything until Thomas approves it. Never approve a fork's run while the trial is on without reading its workflow changes first.
- **Each runner is its own user without sudo** (`ci-runner-1`, `ci-runner-2`), whose home folder the other can't read. The services run with `NoNewPrivileges`, a private `/tmp` and a read-only system.
- **Nothing carries over between jobs** except caches: when a job starts and when it ends, a hook stops every process the job left running and deletes the checkout, temp folders and the home folder, keeping only the runner, its Node versions, its downloaded actions and the pnpm store. Those caches are cleared every Sunday night. The check never saves a GitHub cache from the server.
- **No secrets.** The Check job uses none; the server holds only its own runner registration. The runners register with no default labels, so a workflow asking for `self-hosted` finds nothing.
- **Updates.** Security updates install by themselves and reboot at 03:00 Brussels time when needed (a check running then fails and is re-run). The firewall lets in SSH only.

What is left: code on this repository's own branches (Thomas, Claude's threads, Codex) and the npm packages it installs run on the server as the runner's user. A bad dependency could use the server for its own ends, change the caches the next jobs on that runner use (until Sunday's clear), or take the runner's registration and pose as it, which only gets it the read-only jobs this repository sends. It can't reach Thomas's accounts, the repository's secrets or the other runner. A fork run that Thomas approves could do the same. If that ever happens, destroy the droplet and set it up again: it takes about 10 minutes.

## Setting it up

1. On GitHub, **Settings › Actions › General**: under fork pull request workflows choose **Require approval for all external contributors**.
2. On DigitalOcean, **Create › Droplets**: region Amsterdam (AMS3) or Frankfurt (FRA1), image **Ubuntu 24.04 (LTS) x64**, plan **CPU-Optimized**, **Regular**, 8 vCPU / 16 GB ($168 a month, billed by the second), authentication by SSH key, monitoring on, name `ariadne-ci`.
3. On GitHub, **Settings › Actions › Runners › New self-hosted runner**, Linux: copy the token after `--token` (valid for an hour).
4. On DigitalOcean, open the droplet's **Console** and run:
   ```sh
   curl -fsSL https://raw.githubusercontent.com/thomasmuys/ariadne/main/.github/runner/setup.sh -o setup.sh
   bash setup.sh
   ```
   and paste the token when asked. **Settings › Actions › Runners** then lists `ariadne-do-1` and `ariadne-do-2` as Idle.
5. On GitHub, **Settings › Developer settings › Fine-grained tokens › Generate new token**: repository `thomasmuys/ariadne` only, expiry 90 days (past the trial), permissions **Actions** read and write, **Administration** read-only, **Variables** read and write. Add it in the repository's **Settings › Secrets and variables › Actions** as `CI_RUNNER_TOKEN`.
6. **Actions › CI runner watchdog › Run workflow**. Its log says `CI_RUNNER: (unset) → ariadne-ci`, and the next check runs on the server.
7. Once, to see the fallback work: stop both runners (`systemctl stop 'actions.runner.*'` in the console), mark a pull request ready, and run the watchdog after 5 minutes: the check must restart on `ubuntu-latest`. Then start them again (`systemctl start 'actions.runner.*'`).

If the token expires or is removed, the watchdog's runs fail and GitHub emails Thomas; CI keeps the last machine it pointed at.

## Ending the trial

Remove both runners in **Settings › Actions › Runners**, then destroy the droplet (a powered-off droplet is still billed). Within 10 minutes the watchdog points CI back at `ubuntu-latest`. Then delete the `CI_RUNNER` variable (which stops the watchdog's runs), the `CI_RUNNER_TOKEN` secret and the token itself.
