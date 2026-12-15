# Backlog coherence review

The backlog is written by many threads: epic plans, depth epics' gap lists, quality reviews, product passes and Thomas's ideas. Each one is sound on its own, but together they can disagree: two plans give one key to different actions, a plan puts a view where an approved redesign no longer has room, a part of an approved epic waits on an epic nobody has approved, or two issues build the same flow twice in different shapes. Builders then follow whichever issue they hold, and the app ends up with both. This review finds those disagreements before anyone builds them.

The scheduled task "Ariadne backlog coherence" runs it every day at 07:23 Brussels time, so its questions for Thomas make the 08:00 daily overview. It never builds anything. It edits issue text, ranks nothing, and files no issues: a missing piece goes into its area's depth epic as a gap.

## What counts as a contradiction

- **Keys.** The same key for two actions in the same scope, or a planned key that a shipped one already holds (`guide/reference/shortcuts.md`). A key inside one view can repeat in another view; an Anywhere key cannot.
- **Placement.** A plan puts a view, button or setting where an approved or shipped design no longer puts it (the sidebar redesign approved in #1210 makes a project's views icons in a tool bar, not sidebar rows), or a setting outside Settings.
- **One flow, two shapes.** Two issues build the same thing (New project, peek, a size field, a GitHub poller, an archive) with different words, steps or data. Only one shape survives.
- **Words.** The same thing under two names, or one name for two things, against `docs/glossary.md`.
- **Order.** A part of an approved epic that can't be built because it needs an epic that is still `proposed` or `investigating`, a wait written only in prose (the dispatcher reads only the `Follows` line), or a `Follows` that points the wrong way.
- **Decisions.** A plan that goes against `DECISIONS.md`, the Conventions or the **Definition of finished** in `AGENTS.md` (for example an API key field, a second store for task properties, a popover for a setting).
- **Stale text.** An issue that describes the app as it was before a merge changed it, so a builder would undo the change.

## Steps

1. `git fetch origin` and work from `origin/main`. Read the Factory section of `AGENTS.md`, the `DECISIONS.md` entries added since the last run, and the last run's notes in `/mnt/project-files/coherence/<date>.md`.
2. Run the mechanical check: `node /mnt/project-files/coherence/check.mjs <repo> --since <last run's time> > <out>/check.md`. It lists keys named more than once or already shipped, parts that wait on undecided epics (in `Follows` or only in prose), parts of closed epics, `Follows` on issues closed as not planned (a split left behind), epic parts that are done but unticked, retired wording, and the issues created or edited since the last run. Add a retired phrase to its list whenever a merge retires a placement or a name.
3. Read each issue created or edited since the last run against the rest: its epic's plan, the issues that share its `Areas`, and the issues the check paired it with. For epics, read Goal, Done when, Plan and Parts, not the walk-throughs, unless a finding needs them. Every few runs, when nothing changed, take one area instead (its depth epic, its parts, and the approved and proposed epics that touch it) and read it whole.
4. Settle each contradiction:
   - **Engineering calls are Claude's.** A free key, which issue hosts a shared flow and which follows it, a `Follows` line the dispatcher can read, one shared module instead of two, text brought up to date with what merged. Re-read the issue right before writing (other threads tick epics' **Parts**), change only the lines involved, and add one line at the end that starts `**Coherence check (<date>):**` and says what changed and why, naming the other issue. For a `proposed` epic waiting on Thomas, add only that line, so the plan he reads stays his to judge.
   - **Product direction is Thomas's.** Two plans that want the app to work in different ways, an approved epic that can't finish without an undecided one, a design choice he made that another plan quietly reverses. Write each as one question with a recommended answer in the notes; the daily overview puts them to him. Never change what an approved plan does to the user without his answer.
   - When a finding is a missing piece rather than a disagreement, it goes into the area's depth epic as a gap, as the quality review does.
5. When an issue that is `in progress` changed, message the factory thread with the issue and what changed; it relays to the thread building it, so a builder doesn't finish against the old text.
6. Write `/mnt/project-files/coherence/<date>.md`: the time of this run (the next run's `--since`), what was checked, each contradiction with what was done, and the questions for Thomas.
7. When something changed or a question is waiting, post one short message in this thread: what was changed, and each question with its recommended answer. It is a log, not a report to Thomas: the 08:00 daily overview reads the threads active since the last one and is the only place the questions reach him. Otherwise end quietly.

## Where else it is checked

The cheapest place to catch a contradiction is where it is written. An epic thread checks its plan against open epics, shipped keys and `DECISIONS.md` before it asks Thomas, and writes every wait on another epic into its parts' `Follows` lines when it files them (AGENTS.md, Epic thread). This review catches what still slips through.
