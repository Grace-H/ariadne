# AI

Ariadne works with the AI subscriptions you already have, such as Claude, ChatGPT, Gemini or GitHub Copilot, and with models on your own computer. It reaches each one through that company's own app on your computer, signed in to your plan. It never asks for an API key, and won't run a tool that is set up to use one.

## Assistant and subscriptions

**Connections** lists the routes Ariadne reaches models through, what each is for, and whether it is set up:

- **Claude Code** (your Claude subscription): the [assistant](/use/assistant), [Mail](/use/mail) and agent runs.
- **Codex** (your ChatGPT subscription): the [assistant](/use/assistant#models) and [agent runs](/use/agent-runs). Sign in with your ChatGPT account.
- **Gemini CLI** (your Google account): the [assistant](/use/assistant#models) and [agent runs](/use/agent-runs). Choose **Sign in** in its row.
- **Antigravity CLI** (your Google account): [agent runs](/use/agent-runs).
- **Copilot CLI** (your GitHub Copilot subscription): the [assistant](/use/assistant#models) and [agent runs](/use/agent-runs). Choose **Sign in** and pick your GitHub account.
- **Local model server** (Ollama, LM Studio or similar): the assistant and Mail.

Each row checks its tool when you open the section, without using any of your plan, and shows:

- **Ready**, **Needs attention**, **Not installed**, or for the local server **Not running**.
- The tool's **Version**, where it is **Installed at**, and who it is **Signed in as** where the tool says (your email and plan for Claude Code and Codex, your Google account for Gemini CLI). Antigravity CLI keeps its sign-in in your computer's keychain, so only **Test** can check it, and Copilot CLI shows the GitHub account its folder names but only **Test** can check that it works. For the local server, its **Address** and how many models it **Has**.
- What is wrong, in red, with a way to fix it: **Install…** (see below), **Install page…** to open the tool's own install page, **Sign in** (see below), or a command such as `copilot login` with **Copy**, to paste into a terminal. Ariadne refuses a tool set up with an API key; the row says so and how to sign in with your subscription instead. For Copilot CLI that includes models you added yourself with `/model` (its own `providers.json`), since those use your own keys rather than your Copilot subscription; there the row offers **Open Copilot CLI** to remove them with `/model`.

When a connection's plan has run out of usage, its row says **Out until today 18:30** (or **Out of usage, reset time unknown** when its tool gave no time) until it is back. Runs on it wait for the plan instead of failing; see [Waiting for limit](/use/agent-runs#waiting-for-limit).

### Sign in and out

Claude Code, Codex, Gemini CLI and Copilot CLI sign in from their rows without a terminal.

1. Choose **Sign in**. Ariadne runs the tool's own sign-in, which opens your browser on its sign-in page. If the browser did not open, choose **Open the sign-in page**.
2. Sign in there with your subscription's account. For Gemini CLI, choose the Google account you want this connection to use. For Copilot CLI, if the row shows a one-time code, choose **Open the sign-in page** and enter the code on GitHub.

   ![Claude Code's row, waiting for the sign-in in the browser](/shots/ai-sign-in.png)

3. Back in Ariadne, the row says **Signed in to Claude Code**, **Signed in to Codex**, **Signed in to Gemini CLI**, or **Signed in as @name** for Copilot CLI, and checks the tool again. If the sign-in page shows a code instead, paste it into **If the page shows a code, paste it here** and choose **Send code**. Choose **Test** to check that the subscription works.

**Stop** ends a sign-in you don't want to finish; one that waits 10 minutes stops by itself. If a sign-in fails, the row says why and offers the command to **Copy** into a terminal.

If Ariadne doesn’t recognise Gemini CLI’s screen, run the command from that row so you sign in to the right connection. Choose **Sign in with Google** (use `/auth` to change the sign-in method), then **Check again** in Ariadne.

A signed-in Claude Code or Codex row has **Sign out** (press it twice), which runs the tool's own sign-out. Ariadne won't sign out while a run is working on that connection. Gemini CLI and Copilot CLI have no sign-out command Ariadne can run: use `/auth` in Gemini CLI and `/logout` in Copilot CLI.

Claude Code says when its sign-in ends. From 10 days before, its row warns how many days are left, with **Sign in** to renew it. Antigravity CLI still shows a command to **Copy**.

### Install or update a tool

A tool that isn't on your computer yet has an **Install** button in its row, such as **Install Codex…**. When a newer version is out, the row shows **Update to** and the version, such as **Update to 0.180.0…**.

1. Choose the button. The row says which method it uses and shows the exact command it will run, and where the tool will go. Nothing runs yet.
2. Choose **Install** (or **Update**) to go ahead, or **Cancel**.

   ![Gemini CLI's row, saying what installing it will run](/shots/ai-install.png)

3. While it works, the row shows the installer's latest line, and **What the installer printed** shows all of it. When it is done, the row says which version is installed and checks the tool again. The next step is signing in: the keyboard lands on **Sign in**, or on the sign-in command's **Copy** for a tool that signs in in a terminal.

Ariadne only uses each company's own method: Anthropic's installer for Claude Code and OpenAI's for Codex, which both go in your own user folder, and Google's npm package for Gemini CLI. Gemini CLI needs Node.js 20 or later. Ariadne never asks for admin rights: if npm would need them on your computer, or a program the installer needs is missing, the row says why and gives the command to **Copy** and run in a terminal instead. If an install fails, the row says so and opens what the installer printed. Antigravity CLI, Copilot CLI and the local model server keep their **Install page…** link for now.

To tell when an update is out, Ariadne asks npm for each tool's newest version, at most every few hours. That request sends nothing about you.

**Test** asks the tool for one word, the same way the assistant asks it, and says what it answered and how long it took, or why it failed. It uses a little of your plan (Claude Code asks its smallest model). Antigravity CLI isn't asked anything: its test starts it and checks it can open a session, which also shows whether it is signed in. **Check again**, beside **Connections**, checks every tool once more after you install or sign in to one. The **Get started** checklist on Home and the assistant's **Model** menu show what the last check found, so all three always agree.

The same model can come through more than one connection, so every model menu lists models under the connection they run through, and shows the one you picked with it, such as **Claude Opus 5.5 · Claude Code**. Under each connection, **Name in model pickers** lets you call it what you like, such as "Work Claude". Press Enter or click away to save; the new name shows in every model menu and in agent runs. Clear the field to go back to the tool's own name.

### More than one account of a tool

You can add a second account for Claude Code, Codex, Gemini CLI or Copilot CLI. Each account gets its own connection.

1. Under the list, choose **Add connection…**.
2. Pick the **Tool**, give it a **Name** such as "Work", and choose **Add**. Leave **Sign-in folder** empty and Ariadne makes a folder for its sign-in; or give the full path of a folder you already sign in from, such as `~/.claude-work`.
3. Choose **Sign in** in the new row and sign in with the other account, as [above](#sign-in-and-out). The row shows who it is signed in as.

![A second Copilot CLI connection showing the GitHub account](/shots/ai-connections.png)

For Copilot CLI, name the connection **Work Copilot**, leave **Sign-in folder** empty and sign in with your work GitHub account. The new folder starts without your personal Copilot settings. Copilot CLI lists the accounts a folder is signed in to in that folder, but it may keep each sign-in itself in your computer's keychain, outside the folder. So check **Signed in as @name** in each row after you sign in: it names the account that folder uses. **Test** says it too (**signed in as @name**) and uses a little of that account's plan. Memories you give Copilot CLI belong to the GitHub account, not the folder.

In [Settings › Identities](#identities), choose **Work Copilot** under **Copilot CLI** for **Work**. Leave **Personal** on **Copilot CLI** to keep using this computer’s sign-in. Under each **Copilot CLI** pick, Ariadne shows the GitHub login the last check found (**Signed in as @name**). Ariadne can't promise the two connections stay apart: Copilot CLI may keep the sign-in in your computer's keychain, which every folder shares, and this has not been confirmed on macOS or Windows. If two identities on different connections show the same login, Ariadne warns you that a Work run could act as the other account. Fix it by signing the Work connection in with your work account, then press **Test**.

Press **Remove connection** twice to remove a connection you added. Ariadne deletes only a folder it created. A folder you supplied stays in place. Copilot CLI has no sign-out command Ariadne can run, so removing a Copilot connection never signs the account out: the sign-in may still be in your computer's keychain, and any other connection that uses the same account keeps working. Ariadne refuses removal while a run uses the connection or an identity picks it. Backups leave sign-in folders out.

**Default model** sets what [Mail](/use/mail), [Ask AI](/use/pages#rewrite-with-ask-ai), and [projects](/start/projects#choose-a-project-s-ai-model) without a model of their own, use:

- **Runs on**: **Claude Code** for your Claude subscription, or **Local model server** for a model server such as Ollama or LM Studio. For a local server, fill in its **Model server address** and press **Save and check** to list its models. For the assistant to change pages and tasks, pick a model that supports tools, such as `qwen3:8b`.
- **Model**: which of its models. For Claude Code, these are the models your Claude Code lists for your plan, such as **Claude Fable 5.2**; until it answers, the current models are offered.

If an older version of Ariadne had saved API keys, it deletes them when it updates and says so here once.

### Saved questions

Under **Assistant and subscriptions**, choose **Add question**. Give the question a name and enter its text. For example, save `Summarise this in {cursor} sentences.` to put the cursor where you can type the number. Pick a **Model** or leave **Keep the current model** selected.

**Edit** changes the name, text or model. Give it a new name and choose **Save a copy** to keep both versions. **Up** and **Down** set the order in the [assistant's / menu](/use/assistant#saved-questions). **Delete** removes a saved question and offers **Undo**. You can keep up to 50 saved questions across all projects.

## Identities

An identity is who Ariadne works as: one connection each for Claude Code, Codex, Gemini CLI and Copilot CLI, such as your personal accounts for your own projects and your [work accounts](#more-than-one-account-of-a-tool) for a work project. Ariadne starts with one identity, **Personal**, on each tool's own sign-in, so nothing changes until you add another.

1. In **Settings › Identities**, type a name under **New identity**, such as "Work", and choose **Add identity**.
2. Under its name, pick the connection it signs in with for **Claude Code**, **Codex**, **Gemini CLI** and **Copilot CLI**. All identities share Antigravity CLI and the local model server.
3. In the project's settings ([Settings › General › Projects](/settings/general#projects)), pick it under **Identity**; see [Projects](/start/projects#choose-who-a-project-works-as).

If Work already uses GitHub, choose **Same as GitHub account (@name)** under **Copilot CLI**. Work starts with this choice when you add its GitHub account. Identities you had before keep the Copilot account they used (**Copilot CLI**, this computer’s sign-in, or a connection you picked); only a new identity starts on its GitHub account. To use a different plan, choose the computer’s **Copilot CLI** or a connection you added.

Choose **Sign in to GitHub** under Work. Copilot CLI asks the GitHub CLI (`gh`) for that sign-in, so you only sign in once. Each identity gets a private Copilot folder. Leave it for Ariadne to manage. If GitHub is signed out or another account answers, Ariadne stops before starting Copilot. If your plan or organization doesn’t allow Copilot CLI, choose **Open Identities** in the run and pick another Copilot account.

**Antigravity CLI** signs in as this computer's Google account for every identity, so choosing Work leaves that sign-in unchanged and Work gets no Antigravity account of its own. To work as another Google account, run **Gemini CLI** on its own connection: [add a Gemini CLI connection](#more-than-one-account-of-a-tool), pick it for Work and choose **Gemini CLI** for the run. To change the Antigravity account itself, sign in again with `agy` in a terminal, which changes it for every identity.

![Work using its GitHub account for Copilot CLI and the shared Antigravity account note in Settings › Identities](/shots/identities.png)

Agent runs and assistant replies in a project use its identity's connections. [Mail](/use/mail), the daily note and anything outside a project use the **Default** identity. **Make default** picks another one; type in a name and press Enter or click away to rename it.

### When a plan runs out

Under **When a plan runs out**, an identity says what its runs do when a plan's usage limit stops them (see [Waiting for limit](/use/agent-runs#waiting-for-limit)):

- **Wait for it to reset** is the default. The run waits and goes on by itself when the plan is back. Nothing moves to another tool unless you do it yourself with **Continue on…**.
- **Continue on the next tool** carries the run on with the next tool in the identity's **Order of tools** that is installed, signed in and not out of usage. The timeline says so, such as **Continued on Codex because Claude Code is out of usage**, and the new tool gets the same summary **Continue on…** gives. If no tool is left, the run waits and says so.
- **Ask me** makes the run wait and says in its timeline that **Continue on…** can carry it on, so you decide each time.

**Order of tools** lists the five tools, Claude Code first by default. Drag a tool, use its ↑ and ↓ buttons, or hold Alt and press the arrow keys while it has focus to move it. A run goes down the list from the tool it is on, never up, and only to a tool of another company, since a company's own tools share one plan (Gemini CLI and Antigravity CLI count as Google's). It only uses the connections this identity picked, so it can switch to Work Copilot only if that identity uses Work Copilot. Antigravity CLI shares one sign-in across identities. Queued runs and a schedule's runs follow the same choice: a queued run whose tool is out starts on the next tool instead of waiting, and says **Queued on Codex because Claude Code is out of usage**.

### Git and GitHub

Under **Git and GitHub**, an identity can also say who its agent runs commit, push and open pull requests as. Leave a field empty to use your computer's own.

- **Git name** and **Git email**: the author of its runs' commits, such as your work email.
- **GitHub account**: the account its runs push and open pull requests as. Choose **Sign in to GitHub**: Ariadne starts GitHub's own sign-in, shows a one-time code and offers **Open the sign-in page**, where you enter the code and sign in with that account. If the field is empty, the sign-in fills it in. If you sign in as another account than the one in the field, Ariadne says so and signs it out again. **Sign out** (press it twice) signs that account out of the identity.
- **SSH key file**: the full path of a private key, such as `~/.ssh/id_work`, for repositories you push to over SSH. If your remotes already use a host alias for each account, leave it empty.

Each identity keeps its own GitHub sign-in, so a Work run and a Personal run can push at the same time, each as its own account. Before it pushes a run's branch for **Open pull request**, Ariadne checks GitHub is signed in as the identity's account; if it isn't, nothing is pushed and Ariadne says who is signed in. An identity other than the default always uses its own sign-in, never your computer's: give it a GitHub account and sign in before it opens pull requests. Ariadne never stores a GitHub token: GitHub's own command line tool keeps it in your system's keychain.

Under **Browser**, **Agents browse in** picks the [browser profile](/use/browser#profiles) the tabs its agent runs open use, such as your Work profile, so Work's agents browse signed in to your work accounts. **As in Settings › Browser** follows [Settings › Browser](/settings/apps#browser), as before identities. The choice applies the next time a run's agent starts or you reply to it. If you delete the profile, its agents go back to the one in Settings › Browser. Agents you start yourself outside Ariadne keep using the one in Settings › Browser. Every run gets Ariadne's tools (pages, tasks and the browser) on its own, even on a connection where you never [connected Ariadne](/reference/mcp), so its tabs open in its identity's profile and a task's [activity](/use/tasks#activity) names the run that changed it. Claude Code needs version 2.1.326 or newer for this; an older one stops the run and asks you to update it.

**Delete** (press it twice) removes an identity. If projects work as it, the second press names them, and they move to the default identity, and the identity's GitHub sign-in is signed out. If GitHub's tool can't sign it out, the identity is still deleted, and a red warning at the top of Settings › Identities names the account, says why, and says its sign-in folder stays on your computer; **Try again** signs it out again without the identity, and the warning goes once it works. Changing the connection of one tool never undoes a change you just made to another, even when you make both quickly. Ariadne won't delete the default identity, or one a run is working as. A connection an identity picks can't be removed in **Connections** until you pick another one here.

## Agents

**Queued runs at a time** sets how many [queued agent runs](/use/agent-runs#queue-and-review) work at once, from 1 to 5 (2 by default). A queued run waits its turn, then works on a new Git branch in its own copy of the folder.

**Improve Ariadne…** opens [Improve Ariadne](/use/agent-runs#improve-ariadne).

Whether a project may send runs to the [cloud](/use/agent-runs#run-in-the-cloud) is set for each project, under **Cloud runs** in its settings; **Project settings** here opens them. See [Settings › General › Projects](/settings/general#projects).

### Working copies

Queued runs and cloud runs that come back for review have their own copies of the repository. **Working copies** shows the run, project, branch, size and age of each one. Open it from **Ctrl+K** with **Open working copies**.

- **No changes** means the run made no commits and left nothing uncommitted. Ariadne removes these with merged copies.
- **Merged** means the starting branch already contains the run’s commits.
- **Pushed** means a remote branch contains the commits.
- **Only local** means the copy has uncommitted changes or commits that Git hasn’t seen on a remote branch.

Ariadne uses the branches Git knows about on this computer. After pushing or merging elsewhere, fetch the changes in Git and choose **Refresh** here.

![Working copies in Settings with their branches, sizes and ages](/shots/working-copies.png)

Choose **Remove** on a row, or tick several rows and choose **Remove selected**. Read the warning, then choose **Confirm removal** or **Cancel**. You can also use **Tab** to move between controls and **Space** to tick a row. A copy **In use** stays until its run stops.

Removing a copy of a run waiting for review ends that review. Either way it keeps the branch and commits. **Uncommitted files in the copy are lost.** To save them first, use [Keep branch](/use/agent-runs#queue-and-review). Your project folder stays as it is.

To clean up automatically, set **Remove merged copies after** to the number of days since a run finished and choose **Save**. Ariadne checks when you save, at startup and once an hour. It removes copies that are merged or have no changes, whatever their review, and skips copies with uncommitted changes. If a copy can’t be removed, the list says so after you choose **Refresh**. Set **0** to turn this off (the default).

## Usage

Agent runs and conversations show what their tokens would have cost at API prices, the prices Anthropic, OpenAI and Google charge when you pay per token. Your subscriptions bill nothing per token, so this is what the work is worth, not what you paid.

The prices come from [LiteLLM's public price list](https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json). The first line says where the prices in use came from and when they were updated: **Prices from LiteLLM's price list** once Ariadne has downloaded it, or **Prices that came with Ariadne** before that and while offline. Ariadne downloads a newer list by itself once a day; **Refresh prices** gets it now.

![Settings › Usage, with prices from LiteLLM's price list updated today](/shots/usage-prices.png)

If a download fails, a red line says why, and Ariadne keeps the last prices and tries again within the hour.

A model the list has no price for shows **Unpriced**, and a model on your own computer (a [local model server](#assistant-and-subscriptions)) shows **Local**; neither counts as $0. Reading from the prompt cache costs less than sending the same text again: pointing at a run's tokens shows how much the cache saved.

### Plan prices

**Plan prices** has a field per account (each tool's own sign-in, and every connection you added above, by the name you gave it): what its plan costs per month, in dollars, such as **200** for a plan of $200 a month. Press **Enter** or leave the field to save it; empty it for an account you don't pay for, and **Esc** puts back what was saved. A model on your own computer has no plan, so it has no field.

![Settings › Usage › Plan prices, with Claude Code at $200 and Codex at $20 a month](/shots/usage-plans.png)

[Usage](/use/usage#plans) then sets this month's use at API prices beside what the plans cost, on its **Cost** tab.

### Use outside Ariadne

**Count AI tools’ use outside Ariadne** (on by default) makes [Usage](/use/usage) count the work you do with Claude Code, Codex, Gemini CLI, Antigravity CLI and Copilot CLI in a terminal or another app on this computer too, not only the runs and chats you start in Ariadne. Ariadne reads the usage figures the tools keep on this computer, about every half minute:

- Claude Code under `~/.claude/projects` (and `~/.config/claude/projects`)
- Codex under `~/.codex/sessions`
- Gemini CLI in its chats under `~/.gemini/tmp`
- Antigravity CLI in its conversations under `~/.gemini/antigravity-cli/conversations`
- Copilot CLI in `~/.copilot/session-store.db` (or under `COPILOT_HOME`)

It also reads the sign-in folder of every connection you added above, so each shows under its account. It reads only the model and token counts, never the text of the work, and never a sign-in. A session's folder puts it under the project that links that folder; Antigravity CLI doesn't say which folder a conversation worked in, so its sessions show under **No project**. Antigravity CLI keeps its figures in a form Google doesn't publish, so a model it names only by an internal number shows with no model.

A run Ariadne started counts once, as Ariadne recorded it, even though the tool logs it too.

The line under the tick says how many log files were read and when. A line in a log that Ariadne can't read (broken, or too long) is skipped and counted there. Untick it to count only work done in Ariadne: what was read stays, left out of every total, and when you tick it again Ariadne catches up on what the tools logged meanwhile.
