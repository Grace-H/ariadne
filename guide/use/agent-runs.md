# Agent runs

**Agent runs** starts coding agents in a project's linked folder, shows what they do as they work, and lets you answer and review them. Runs keep going when you close the window, and are there when you open Ariadne again.

## Agents you can use

Pick one under **Agent** in the new run form. Each uses your own subscription through its sign-in, and shows under the name you gave its connection in [Settings › AI](/settings/ai#assistant-and-subscriptions), if any. Each agent signs in with the [identity](/settings/ai#identities) under **Works as**, and the menu names each agent by that connection, such as **Work Claude**. A run takes its identity when it starts (a queued run when its turn comes), shows **Works as** with the identity and the account it is signed in as in its header, and keeps it for its replies; changing the identity later applies to the next run. If the identity names a Git author or a GitHub account, the header shows them too (**Commits as … · GitHub …**): the run's own commits use that author, and its branch is pushed and its pull request opened as that account. See [Git and GitHub](/settings/ai#git-and-github).

**Works as** starts on the project's identity, for example **Personal (project)**. Press **Ctrl+K**, choose **New agent run…**, then Tab to **Works as** and choose **Work** for just this run. The run uses Work's AI connections, Git author, GitHub account and browser profile. Antigravity CLI always uses this computer's Google account. The project stays on Personal. The queue shows **Works as Work**, and the header says **Works as Work (chosen for this run)**. If you queue two agents together, both use your choice.

You can run Copilot CLI in two projects at once with different accounts. Choose each account in **Settings › Identities**; the run's identity picks the connection, and the **Agent** menu only names it, such as **Work Copilot**. **Model** lists what that connection offers, and keeps the model you picked while the list refreshes. The header shows **Works as Work · Work Copilot · @thomas-work** when the last connection check found that GitHub login. With [Same as GitHub account](/settings/ai#identities), **Works as** names the GitHub login the run requires. If the run stops, choose **Open Identities** to sign in as that account or pick a different Copilot connection. Reply to retry the original account, or start a new run to use a changed pick. The separate **GitHub** line tells you who pushes the code.

The agents:

| Agent           | Install                                                                                                                                             | Sign in once in a terminal                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Claude Code     | [Setup guide](https://code.claude.com/docs/en/setup)                                                                                                | `claude auth login`                                                                            |
| Codex           | `npm i -g @openai/codex`                                                                                                                            | `codex login`, then **Sign in with ChatGPT**                                                   |
| Gemini CLI      | `npm i -g @google/gemini-cli`                                                                                                                       | `gemini`, then **Sign in with Google**                                                         |
| Antigravity CLI | [Antigravity's installer](https://antigravity.google/docs/cli/install)                                                                              | `agy`, then sign in with your Google account (signing in to the Antigravity app does this too) |
| Copilot CLI     | `npm i -g @github/copilot`, or [GitHub's other ways](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli) | `copilot login`, then sign in with your GitHub account                                         |

Claude Code, Codex, Gemini CLI and Copilot CLI also have a **Sign in** button in [Settings](/settings/ai#assistant-and-subscriptions), which needs no terminal.

Every run reaches your workspace through Ariadne's own tools (pages, tasks, [mail](/use/mail#the-assistant-and-agents) and the browser), even if you never [connected Ariadne](/reference/mcp) to the agent yourself. What it changes in a task shows in that task's [activity](/use/tasks#activity) under the agent's name, which opens the run.

Ask your agent to check the [agenda](/use/calendars) in local time (`calendar_agenda`). With no dates it covers today and the next seven days. It tells you if there are more than 200 events. For a busy day, your agent can page through all the events (`list_calendar_events`) and read one event's full details (`read_calendar_event`). It can check **Notify before meetings** with `get_meeting_alert` and change it with `set_meeting_alert` for all meetings or just one shown calendar. You can switch back under [Settings › Notifications](/settings/general#notifications).

If the agent you pick is installed but not signed in, the new run form says so under **Agent**, such as **Claude Code is not signed in.**, with a **Sign in** button that opens its row in [Settings › Assistant and subscriptions](/settings/ai#assistant-and-subscriptions). **Start** and **Add to queue** still work, since you may have signed in elsewhere, but pointing at them says the run would stop at once. If an agent is not signed in, or is set to use an API key, the run stops at once and tells you what to do: one line at the top of the run, in the words the [assistant](/use/assistant) uses, with the button that fixes it (**Sign in**, **Change account**, **Check your plan** or **Fix in Settings**). The tool's own error text goes to the log in [Settings › Diagnostics](/settings/ariadne#diagnostics), not into the run. The reply box says **Sign in first** and **Send** waits until a connection check says the agent works again, which Ariadne runs when you come back to the window; a problem with the account or plan can't be checked, so you can still reply. Ariadne never quietly switches to another account: if the identity's connection is signed out or removed, the run stops, names the identity and the tool, and **Sign in…** opens that connection in Settings. **Model** picks one of the models the agent lists: Claude Code's for your Claude plan (such as **Claude Fable 5.2**), Codex's, Gemini CLI's, or Copilot CLI's for your Copilot plan (Antigravity CLI uses its own default). Without one, the run's first note names the model it used; with one, the note names the model you picked, such as **Copilot CLI 1.0.124 started with gpt-5.4.** If Gemini CLI or Copilot CLI no longer offers the model a run asks for, the run stops and says so.

**Antigravity CLI** always uses this computer's Google account, for every identity. When you work as an identity other than the default, a note appears under **Agent** and beside **Works as** in the run header. You can start the run as usual. To work as another Google account, [set up a Gemini CLI connection](/settings/ai#more-than-one-account-of-a-tool) for the identity and run with **Gemini CLI**. To change the Antigravity account itself, sign in again with `agy` in a terminal; that changes it for every identity.

## Start a run

1. Choose **Agent runs** in the sidebar, then **New run**, or press **+** on the Agents part of the project's sidebar. A project needs a linked folder, or a [shared folder](/start/projects#shared-files) when it links none; the same goes for schedules and for agents searching its files. If you start a run from a project that has neither, the form keeps that project and says why, and never switches to another.
2. Type what to do, pick the agent and a permission mode:
   - **Ask before any change**
   - **Edit files, ask before commands**
   - **Only read and plan**
3. Press **Start** (or **Ctrl+Enter**) to run it now, or **Add to queue** to run it on its own branch (see below).

A project can set what the form begins with: its agent, model, permissions and whether a run is added to the queue. See [Choose a project's agents](/start/projects#choose-a-project-s-agents). The same defaults start a new schedule and the form you open from a task. In a project that queues by default the main button reads **Add to queue** and **Start now** sits beside it.

To show a bug, paste a screenshot into **What to do**, drop pictures on the form or choose **Add pictures**. Add up to four PNG, JPEG or WebP pictures (3.75 MB each, 5 MiB total). Use the × on a picture to remove it. Claude Code and Codex can see pictures on **This computer**, including in the queue. If a chip says the agent can’t take pictures, switch agents or remove the pictures before starting. The run's first message says how many pictures were sent with the prompt. Only that first prompt takes pictures: a reply, **Run again** and a resumed run send words only. Saved prompts keep only the words.

While it works, the run streams its messages and tool calls. When it asks permission, choose **Allow** or **Deny**. Permission prompts from every run also wait in [Needs you](/use/needs-you), where you can answer them without opening the run. Type a reply and press **Send** to continue the same session, or **Stop** to end it.

Under its title, the run's header shows how many tokens it has taken so far and what they would have cost at API prices, such as **1.3M tokens · $4.20**; point at it to see the tokens by type (input, cache read, cache write and output, with the part spent thinking) and how much reading the cache saved. The line grows as each turn ends, and for Claude Code also while a long turn works; a turn you stop still counts what it spent. It stays with the run. Runs are on your subscription, so nothing is billed per run; the cost shows what the work is worth. A model the price list doesn't know shows **Unpriced**, and a model on your own computer shows **Local**: neither is ever counted as $0. Prices come from a public price list that Ariadne keeps up to date by itself; see [Usage](/settings/ai#usage) in Settings. Gemini CLI, Antigravity CLI and Copilot CLI count tokens only where they report them; a turn they did not report says **not counted**.

If you move or delete a run’s folder, opening the run or sending a reply shows **This run’s folder is gone**. Choose **Find folder** to pick its new location. Ariadne links it to the project if needed. Your reply stays in the box until you send it again. To delete the run with its messages and review comments, choose **Remove run**, then **Confirm removal**. Files on disk stay where they are. Stop a working or queued run first, and remove a run’s working copy before the run.

### Waiting for limit

When your plan's usage limit stops a run, the run doesn't fail. It waits, and goes on by itself when the plan is back, as if you had replied "continue". Its badge, in the header and in the list, says **Waiting for limit · resumes today 18:30**, or **Waiting for limit · reset time unknown · tries again today 16:10** when the tool didn't say when its plan comes back. Under the tokens, the header names the limit that stopped it, such as **Usage limit reached: Five hours. Resets today 18:30.** If two limits ran out, such as the five hours and the week, it waits for the later of the two. The timeline then notes **Waited 1 h 30 min for Claude Code's limit.**

The wait is kept with the run, so if your computer slept or Ariadne was closed at that time, the run goes on the next time Ariadne starts or wakes. When several runs wait on the same account, they go on one at a time, a minute apart, so they don't all hit the limit again together.

If the tool is still out when its time comes (the reset time was early, or another app used the plan), the run waits again, a little longer each time: 10 minutes, then 20, then 40, and so on. After a day of waiting it stops, fails with a line that says so, and sends a notification. A wait of more than two hours, such as a weekly limit, also sends one notification when it starts; a shorter wait only shows in the list.

Claude Code and Codex report their limits; Gemini CLI, Antigravity CLI and Copilot CLI only say in an error that their quota is used up, and Ariadne reads a reset time from it only when the tool gives one in plain words, such as "reset after 3h". An overloaded service or a network error is not a limit: that run fails as it did, and you can reply to try again.

While a run waits you can:

- **Resume now**: go on at once, in case you know the plan is back.
- **Continue on…**: carry the run to another tool or account (see [Continue on another tool](#continue-on-another-tool)).
- **Stop waiting**: the run stops. A reply or **Continue on…** can still take it further later.

They are in the run's header, in the row's menu in the list (right-click the run, or press the Menu key or Shift+F10 on it), and in Ctrl+K as **Resume the run now**, **Continue the run on another tool…** and **Stop waiting for the limit**.

![A run waiting for its limit, with your reply waiting, and its row menu open: Resume now, Continue on Codex or another tool, Stop waiting](/shots/run-limit-waiting.png)

A reply you send to a waiting run waits with it: it shows in the timeline at once, the badge adds **your reply waits**, and it is sent when the run goes on, or straight away with **Resume now**.

What a run does when its plan runs out is set per identity: it waits (the default), goes on with the next tool in the identity's order, or asks you. See [When a plan runs out](/settings/ai#identities). Queued runs and runs from a schedule don't start on a plan that is out, since they would only stop at once. A queued run says **Queued · waits for Claude Code's limit · today 18:30** and starts when the plan is back, after the runs that were waiting on it have gone on. A schedule's run starts as a waiting run and begins when the plan is back.

The [Usage](/use/usage#limits) view's **Limits** tab shows every account's windows, and Settings › AI › [Connections](/settings/ai#assistant-and-subscriptions) says **Out until today 18:30** on a connection that is out. The assistant and agents can see which connections are out too, and which runs wait.

### Continue on another tool

**Continue on…** carries a run to another tool or account, for example when Claude Code is out and you'd rather not wait. It is in the header of a run that isn't working, in the row's menu and in Ctrl+K. The menu lists your identity's other tools that have room (not out of usage, installed and signed in), such as **Codex · Personal**. Under **Other identities** come other identities' accounts, each saying whose plan it uses, such as **Claude Code · Work (uses Work's plan)**. Another identity's account is only ever used when you pick it here.

The tool you pick starts a new session in the same folder. A tool's session can't move to another tool, so Ariadne gives the new one a summary of the run: your prompt, the agent's last plan, the last messages, and the folder's `git status` and changed files. It never copies a tool's session or sign-in files. The run keeps its identity for Git and GitHub, so commits and pushes stay on the same account, and keeps its permission mode; the new tool uses its own default model. The timeline shows **Continued on Codex · Personal**, and the header now names the new tool. **Continue on…** can move it back later.

![A run's header: 1.3M tokens, $0.66 at API prices, and what the cache saved](/shots/run-cost.png)

### What it was told

**What it was told**, in the run's header (or **Show what the run was told** in Ctrl+K), lists what the agent got from the project, so when it didn't follow a rule you can see whether it had it:

- **Project instructions**: the version of the project's [Instructions](/start/projects#instructions) page it got and how long it was, or that the project had none. **Open this version** opens the page's **History** at that version.
- **Your memory** and **Project memory**: the versions of your own [Memory](/use/assistant#memory) page and the project's [Memory page](/start/projects#memory) it got, or that it got none (an empty page, or a project that doesn't use your own). Runs from before runs got Memory pages say **Not sent**.
- **Shared files**: where the project's [shared folder](/start/projects#shared-files) is, which the agent may read and write; or that it wasn't there, so the run started without it; or that a cloud run can't reach it. Projects with no shared folder show no row.
- **Repository files**: the instruction files in the run's repository that its agent reads by itself, such as `CLAUDE.md` for Claude Code (or `AGENTS.md` in a project with no `CLAUDE.md`) or `AGENTS.md` for Codex and Gemini CLI, from the repository's top down to the run's folder.

Press **Esc** in the list to close it.

It shows what the agent was told last: when it started, or when a reply or **Send the new version** gave it a newer version. Runs from before Ariadne recorded this say **Not recorded**.

When you change the project's instructions while a run is working (here or in the cloud), its header says **Instructions changed since this run started**. **Send the new version** (or **Send the run the new instructions** in Ctrl+K) sends the page as it is now to the agent as a message, shown in the run as a note; **Dismiss** hides the notice until the next change; until then **What it was told** still offers **Send the new version**. If you removed the instructions, the button tells the agent so. While the run waits for your answer to a question, answer it first: sending would turn its question down. A cloud run whose instructions were too long to start with lists none, so the notice offers to send them. A run that has stopped working shows no notice: your next reply gives it the new version.

You can also ask the assistant to send the latest project instructions to a working run. Name the run so the assistant can find it. The assistant says which run it told. If the run is waiting for your answer, answer it first; if it already has the latest version, the assistant says so and sends nothing.

![A working run's header: Instructions changed since this run started, with Send the new version, and What it was told open](/shots/run-told.png)

### What it remembered

An agent in a project's run can save a note to the project's [Memory page](/start/projects#memory), under **From agents**, for later chats and runs. The run shows each one as a **Remembered** row with the note's words: **Edit** changes them on the page (**Enter** saves, **Esc** cancels), and **Undo** takes the note off the page, after which the row says **Removed from memory**. If you changed the note on the page in the meantime, **Edit** says so and leaves the page alone, and **Undo** keeps your changed line as it is; the row then says **Left on the page: you changed it**. That goes for any change to the line: words added before or after, formatting, a bullet nested under it, or a second copy of the note. **Undo** only takes off a line that is exactly as the agent wrote it. Runs outside a project have no project memory to save to.

A run opens at its latest messages, however long it is. Scroll up to read what came before: older messages load as you go. Consecutive tool calls share a line such as **Read 6 files**. Click it or focus it and press **Enter** to show or hide the calls. Open a call to see its input and output. Failed calls open on their own. For output longer than 20 lines, choose **Show all** to read the rest or **Show less** to fold it again. Your choices stay in place as you scroll.

You can also start a run from a task (**Start run…** under **Agent runs** in the open task, with the task as the prompt), from a project's home, or from a line found inside a file (**Ask an agent…** next to the line under [Files](/start/projects#files), with the file and line as the prompt). Agents can search inside a project's files themselves too, with the same search as **Files**.

## Turn a plan into tasks

A run in **Only read and plan** ends with a plan. When the agent's last message holds a list (numbered steps or bullets, or the plan Claude Code hands over at the end of planning), **Make tasks…** shows under it once the run has finished, with how many steps it found.

1. Press **Make tasks…** (or choose **Make tasks from the run's plan** in **Ctrl+K**). A preview lists one task per step, each ticked, with the step as its title. Only the top steps count, not the details under them.
2. Edit a title, or untick the steps you don't want.
3. Tick **Put them in a new epic** to group them under an epic, named after the run until you change it.
4. Press **Make tasks** (it says how many). **Esc** or **Cancel** leaves without making any.

The tasks go to the end of **To do** in the run's project, in the plan's order. The notice says how many were made, and its **Undo** moves them all to the trash in one go (with the epic, if you made one).

Each run lists the tasks made from it under **Tasks from this run**, with their keys and where they stand; click one to open it. An open task lists the run whose plan made it under **Agent runs**, marked **Its plan made this task**. Agents can do the same: `create_task` takes the run a task comes from, `list_tasks` lists the tasks made from a run, and `read_task` names the run.

![A run's plan with Make tasks, and the preview with a task per step](/shots/run-plan-tasks.png)

## Find runs

The list beside a run shows the runs of the project chosen in the sidebar, or of every project in use under **All projects** (runs of [archived projects](/start/projects#archive-a-finished-project) show when you choose that project). Runs that wait for your review and queued runs come first, then the rest, newest first.

To find one among many, type in **Find runs** above the list (or press **Ctrl+F**, **Cmd+F** on a Mac, anywhere in Agent runs). It finds runs by the words in your prompts and replies and in what the agent wrote, so `gravity` finds the run where the agent explained the gravity bug. Each word finds words that start with it, as in [search](/use/search).

**Filter** narrows the list further:

- **Project**: one project, or runs with no project. It shows only under **All projects**.
- **Agent**: Claude Code, Codex, Gemini CLI, Antigravity CLI, Copilot CLI, or a connection you added.
- **State**: **Working**, **Needs your answer**, **Waiting for limit**, **To review**, **Queued**, **Done** (finished, or stopped by you) or **Failed** (stopped on an error, or interrupted when Ariadne closed).
- **When**: runs started today, in the past 7 days or in the past 30 days.

Each filter in use shows as a chip beside **Filter**, and the line under them says how many runs show. Click a chip to take its filter off, or **Clear** to take them all off. The words and filters stay when you leave the view and when you open Ariadne again. When nothing matches, **Clear filters** brings every run back.

You can also find a run from anywhere with **Ctrl+K**: its prompt and the agent's messages are searched with everything else, and `run:` keeps to runs (see [Narrow a search](/use/search#narrow-a-search)). If your filters hide the run you open, choose **Clear filters** above the list to clear the filters and search words and focus that run.

**Find agent runs** in Ctrl+K opens the list with the keyboard in **Find runs**, and **Clear run filters** removes every filter and word at once, for example when your filters hide the run you opened. Agents can look up past runs the same way, with the `find_runs` tool.

![Agent runs with Codex and Failed filters as chips above the list](/shots/runs-find.png)

## Run in the cloud

A Claude Code or Codex run can work in the cloud instead of on this computer, so it keeps going when you close the laptop. A Claude Code run works in a cloud session on claude.ai, on your Claude subscription (Pro, Max, Ultra or Team). A Codex run works in a Codex Cloud thread, on your ChatGPT plan: Codex must be signed in with ChatGPT (`codex login`), never with an API key.

1. In **New run**, pick **Claude Code** or **Codex**, then **The cloud** under **Where**. **Where** shows only when the folder's Git repository is on GitHub; otherwise a line says why.
2. Type what to do and press **Start in the cloud**. The cloud picks the model and permission mode, so those fields step aside.
3. The first time in a project, Ariadne asks once for each company (once for Claude Code runs, once for Codex runs): the prompt, the project's GitHub repository and the run's conversation go to Anthropic (Claude Code) or OpenAI (Codex) and are kept there. The same box lists the project's own words a cloud run could also be told, each with a **Preview**: its Instructions, your Memory (unless the project turned it off) and the project's Memory. They start unticked, and only the ones you tick are sent; you can send none. Your other pages, tasks, mail and the rest of the workspace stay on this computer, and so does the project's shared folder. Choose **Send to the cloud** to go on, or **Not now**. Change it later under **Cloud runs** in the project's settings ([Settings › General › Projects](/settings/general#projects)). A project that agreed to cloud runs before the sources were listed gets asked again the next time, and nothing but the prompt is sent until it answers.

![New run with Where set to The cloud](/shots/run-cloud.png)

The cloud starts from GitHub's copy of the branch you are on, not your folder. If your branch has commits GitHub doesn't have yet, the form says so: press **Push first** to push them as the identity under **Works as**.

The run then shows **Working in the cloud** and **Open in Claude**, which opens the session on claude.ai to watch or steer it from any device. A Codex run shows **Open Codex** instead, which opens Codex on chatgpt.com, where its cloud threads are. Its timeline shows what Ariadne sent and the session's link, not every step the session takes. A reply you send here goes to the cloud session.

### When the cloud's work comes back

The cloud session saves its work on a branch of its own on GitHub: Claude Code names it (it starts with `claude/`), and a Codex run is asked to push to `codex/ariadne-` followed by a few letters of the run. Ariadne looks on GitHub when it starts and every five minutes while it runs, so work done while your computer was off shows the next time you open Ariadne. Once the branch has new commits, the run moves to **To review** and its **Changes** tab shows the session's diff, as for a [queued run](#queue-and-review):

- **Keep branch** keeps the branch in your repository;
- **Open pull request** opens a pull request for it;
- type what to change and **Send** it to the cloud session; its next work comes back the same way;
- **Discard**, pressed twice, removes the copy on this computer. The branch stays on GitHub: delete it there if you no longer need it.

![A cloud run back for review, on its Changes tab](/shots/run-cloud-review.png)

Ariadne finds a Claude Code branch by the session link Claude Code adds to each commit it makes (`Claude-Session:`). If you turned that off in Claude Code's `attribution` setting, the work does not come back here: open the session with **Open in Claude**, or continue it on this computer. A Codex run's work comes back only if Codex Cloud could push that branch: if it didn't, open the thread with **Open Codex**, or continue it on this computer.

If you no longer want Ariadne to look for the session's work, press **Stop tracking here** on the run. The run becomes Stopped and Ariadne stops checking GitHub for it, so work the session pushes later does not come back, and you can delete the project. The cloud session itself is not stopped: it goes on until you stop it on claude.ai or in Codex.

To go on with the session on this computer instead, press **Continue here**. It shows the command to run in a terminal in the project's folder (`claude --teleport` and the session's id, or `codex resume --cloud` and the thread's id); **Copy** copies it. Claude Code then brings the session and its branch to the folder; Codex opens the cloud thread in the terminal.

If Claude Code is not signed in to your Claude account, or Codex is not signed in with ChatGPT, or either would use an API key, the run stops at once and says how to fix it. If Claude Code has not been opened in the folder before, it asks whether you trust the folder: open a terminal there, run `claude` once and trust it, then reply to the run.

## Saved prompts

For work you ask for again and again ("fix the failing tests", "write the changelog"), keep the words as a prompt:

1. Type what to do, then press **Save as prompt** above the box.
2. Give it a name, and choose under **Offer in** whether it is for this project only or for **All projects**. Press **Save**.

![New run with the Prompts menu open](/shots/run-prompts.png)

Next time, press **Prompts** above **What to do** and pick it: the box fills in with its text, ready to change before you start. The menu lists this project's prompts first, then those for all projects. **Prompts** works the same in a new schedule and in a run started from a task. If you picked one by mistake, **Ctrl+Z** brings back what you had typed.

To rename or delete prompts, choose **Edit prompts…** at the end of the **Prompts** menu. Type a new name and press **Enter** or click elsewhere (**Esc** puts the old name back), or press **Delete** twice. Runs and schedules that used a prompt keep their own copy of its text.

## Queue and review

**Add to queue** is for work you review later. In a folder that is a Git repository, each queued run waits its turn, then works on a new `ariadne/…` branch in its own copy of the folder. By default two run at a time; change it in [Settings › AI › Agents](/settings/ai#agents). If the project has a [setup command](/start/projects#set-up-each-copy) for the repository, the copy is first set up (packages installed, files such as `.env` copied in) and the agent starts when that works. If it fails, the run stops with the command's output and **Retry setup**.

Finished runs move to **To review**. The **Changes** tab shows the agent's summary, the last test command with its output, and the diff. Then:

- **Keep branch** commits the work on its branch in your repository;
- **Open pull request** pushes the branch and opens a pull request (needs the [GitHub CLI](https://cli.github.com/) signed in with `gh auth login`, or, for an identity with a GitHub account, signed in from [Settings › Identities](/settings/ai#git-and-github)). The run notes which account opened it;
- [comment on lines](#comment-on-the-changes) of the diff and send them back, or type what to change and **Send** it back through the queue;
- **Discard**, pressed twice, removes the branch.

Keeping a branch, opening a pull request or discarding a run removes its working copy automatically, unless the copy changed after its work was committed (an edit or a new file): then it stays, the run stays waiting for review with a note saying so, and you choose Keep or Open pull request again to commit the new edits. A pull request that already opened is remembered, so it is not opened twice. **Working copy** on the review shows the folder, size, age and Git state. **Remove working copy** ends the review and keeps the branch and its commits, but loses uncommitted changes. Choose **Cancel** or press **Esc** to back out.

To remove several copies or have Ariadne clean up merged runs, open [Settings › AI › Agents › Working copies](/settings/ai#working-copies).

### When an agent asks to remove something for good

An agent can ask to remove a pushed working copy, or to forget visits from your browser history. Ariadne never takes the agent's word for it: a box opens in the window you are in, saying what would go and that it cannot be undone. **Keep it** is focused, so Enter and **Esc** both say no. Only clicking the red button (**Remove copy** or **Forget**) goes ahead. If you say no, or do not answer within two minutes, nothing is removed and the agent is told so. When several questions wait, they come one at a time.

### Run tests or a dev server

On **Changes**, open **Run command…** and choose a script. Use the arrow keys and **Enter**, or click its name. The menu shows the command from the project's `package.json` at the commit the run started from. It lists `test`, `check`, `dev`, `start` and `serve`, including variants such as `test:unit`.

Read the changes first. Ariadne runs the selected command directly in the run's working copy, so it can execute code the agent changed. It ignores scripts the agent added and doesn't automatically run npm's before or after hooks. If a tool is missing, install the project's dependencies in the folder shown under **Working copy**. The command gets your computer's environment without variables that look like credentials (names with `TOKEN`, `SECRET`, `PASSWORD` or `API_KEY`), so a command that needs one fails; run it in a terminal instead. A `test` that hangs runs until you press **Stop**. The menu only offers scripts named `test`, `check`, `dev`, `start` or `serve` (and variants such as `test:unit`), so `build` and `lint` are not offered.

Watch the output as it arrives. You can leave **Changes** and come back while the command runs. Press **Stop** to end it and its child processes before sending a reply, keeping the branch or removing the copy. Quitting the host stops commands and clears their output.

### Comment on the changes

Each line of the diff shows its number before and after the change. To ask for a change on particular lines, as in a code review:

- press a line's number to comment on that line, drag over several numbers, or press one and **Shift+click** another to take the lines in between;
- or select some code with the mouse and press **Comment** under it;
- or click into a file's lines and use the keyboard: **↑** and **↓** pick a line, **Shift** with them takes more, and **Enter** (or **C**) comments. **N** and **P** move to the next or previous file.

![Four comments on a run's changes, listed above its diff](/shots/run-comments.png)

Type what should change and press **Comment** (or **Ctrl+Enter**). The comment shows under its last line and in **Comments** above the diff, with its file and lines; click those to go to it. **Edit** changes it, and **Delete** removes it, with **Undo** in the notice. Comments stay until you send them, even if you close Ariadne.

**Send review** (above the diff, or **Send review** under the reply box) sends every comment to the agent as one message, with each comment's file, lines and the code they are on, plus anything you typed in the reply box as a note. The run goes back to work, through the queue, or to its cloud session for a cloud run. Sent comments fold away under **Sent earlier** the next time it comes back for review.

### Try one task on two agents

To see which agent does a task better, pick a second agent in **Also run with** (and its model, if you like) before you queue the run. **Start** goes away, since both runs go through the queue: press **Add both to queue** (or **Ctrl+Enter**). Each agent gets the same prompt and works on a branch of its own, and the list shows each run as **paired with** the other agent.

A paired run has a **Compare** tab, with each agent's summary, tests and diff side by side once both have stopped; a run opens there when both wait for your review. If one of them stopped before it made any changes (it could not start, or you took it out of the queue), keep or discard the other from its **Changes** tab. Press **Keep this one** twice on the better one. Ariadne keeps its branch, as **Keep branch** does, and discards the other run's branch and changes. To open a pull request instead, or to send one back for changes, use its **Changes** tab as for any queued run.

## Schedules

A schedule starts a run on its own, for routines like "every weekday at 08:00, triage new issues". Leave **Works as** on the option marked **(project)** to follow the project each time, or pick an identity for every run of this schedule, which then shows in its row as **Works as …**. To remove that identity later, change or delete the schedule first. Choose **Schedules** in the Agent runs header, then **New schedule**, and fill in what a new run takes (project, agent, model, permissions, what to do) plus when:

- **Repeat**: **Every day**, **Weekdays** (Monday to Friday) or **Every week** on a **Day** you pick;
- **Time**: on this computer's clock. Type it as `9`, `14:30` or `2pm`.

Tick **Add each run to the queue** to have each run work on its own branch for review, as [Add to queue](#queue-and-review) does; otherwise it starts at once, like **Start**.

At its time, Ariadne starts the run. It shows in the list and notifies you like any other run, and **Last run** on the schedule opens it. Ariadne has to be running for a schedule to start. If the computer was asleep at that time, the run starts when it wakes; if it was off or Ariadne was closed, it starts once when Ariadne next starts, however many times were missed. Times follow the computer's clock as it was when you saved the schedule: after moving to another time zone, open the schedule and save it again.

Archiving a project pauses its schedules. They show **Paused, archived project**. When you restore the project, schedules that were on resume at their next regular time, skipping missed runs. Schedules you paused yourself stay paused.

Each schedule shows when it runs next. **Pause** stops it until you press **Resume**, which skips the times passed while it was paused. **Edit** changes it, and **Delete**, pressed twice, removes it; runs it already started stay. If a run could not start (say the folder is gone), the schedule says why and tries again at its next time. After you restore a backup, a schedule whose time had come is paused, so a run it already started does not start again: **Resume** it when you have looked (see [Mail and schedules after a restore](/use/backups#mail-and-schedules-after-a-restore)).

## Notifications

When a run needs your answer or finishes while you are elsewhere, Ariadne shows a desktop notification. Click the notification to open that run. The count on **Agent runs** is how many things in your runs wait on you: a permission prompt to answer, work to review, or a run that failed in the last 7 days. It is the same in every window, and it goes down once you answer, decide or reply, not when you only open the run. Opening a run closes its notification. Turn this off in [Settings › General › Notifications](/settings/general#notifications).

## Improve Ariadne

If you have a copy of Ariadne's source, **Improve Ariadne…** (in the Agent runs header, on the Ariadne project's home and in Settings › AI › Agents) turns an idea into a queued run on Ariadne itself. The first time, pick the folder of your copy. Ariadne then adds an **Ariadne** project with its docs as pages under **Docs**, files your idea as a task and queues the run. Review it like any queued run; **Open pull request** uses the run's summary as the description.
