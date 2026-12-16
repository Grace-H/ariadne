# Projects

A project groups pages, tasks, saved task views and agent runs around one goal, and can link to folders on your computer. Your projects live in the **project rail**, the narrow column of square tiles on the far left.

![The Projects view with New project… and the project rail beside it](/shots/projects.png)

## Create a project

1. Choose **+** (Create or edit projects) at the end of the project rail, then **New project…**. Or press Ctrl+K and type `new project`. A short walk-through opens; **Back** keeps what you answered, and Esc cancels it. Nothing is made until the last step.
2. **Name your project.** Type a name, such as "Ember Run", and press Enter (or **Next**) to go on. The tile beside it picks an emoji for its icon; without one the rail shows the first letter. Pick what it is under the name: **Software**, **Game**, **Board game**, **Writing**, **Research** or **Empty**. The line next to it says which parts of the [sidebar](#choose-the-parts-of-a-project-s-sidebar) it starts with. **Software** is picked to begin with.
3. **Where does the work live?** **Clone a repository** makes the project, then opens [Add repository…](#clone-a-repository) on it, so you pick one from your GitHub account or paste its address. **Link a folder I already have** shows **Choose folder…**: pick one or more folders, and **Remove** takes one back out of the list. **No code** is for a book, a game design or research: agents then work in the project's [shared folder](#shared-files).
4. **Who does it work as?** This step shows only when you have more than one [identity](#choose-who-a-project-works-as): the one whose accounts clone, commit, push and run agents. **Default** is the first choice.
5. **How does work start?** This step shows only when you have another project. **Start blank** leaves the [Instructions](#instructions) page to you: it starts with a few headings to fill in when you first open it. **Copy another project's instructions** copies that page's text (not its history) into the new project, and the other project keeps its own. A project with nothing written in its Instructions can't be copied: Create project says so.
6. Press **Create project**. You land on the new project's home, where its Workspace strip shows what is left to set up before agents can work in it. If you chose to clone, the clone dialog opens on top of it.

![The New project walk-through on its first step, with a name, an icon and the kind Game](/shots/new-project.png)

If the host refuses the project (a name it can't use, say), the dialog stays open with the reason and everything you typed.

You can also [ask the assistant](/use/assistant#set-up-a-project) to set up a project with pages and tasks, rename it, change its description or tile, or move it in the list.

You can edit the project’s name, description, tile, folders, AI model, identity and cloud runs in [Settings › General › Projects](/settings/general#projects). Right-click its tile and choose **Edit project…**, choose **Settings** next to it in Projects, choose **Edit project** on its home, or press Ctrl+K and type `project settings`.

## Give a project an icon and a colour

Each project shows in the rail as a square tile: its icon, or else the first letter of its name, on a colour picked from its name. To change them, right-click its tile and choose **Edit project…**, then under **Name and tile**:

- click the **Icon** tile to pick an emoji, or type or paste one; **Remove icon** goes back to the letter;
- choose a **Tile colour**, or **From its name** to go back to the colour Ariadne picked.

## Link folders

In the project's settings, choose **Link folder…** under **Folders** and pick a folder, such as your game's repository. A project can have several. Linked folders are where [agent runs](/use/agent-runs) work, and agents started in one of those folders see only that project's pages and tasks. Commits and pull requests that mention a task's key (`T-3`) show on that task; see [Tasks › Code](/use/tasks#code).

## Clone a repository

To get a repository that isn't on your computer yet, choose **Add repository…** under **Folders** in the project's settings, or press Ctrl+K and type `add repository`.

1. Type or paste its address: a GitHub link such as `https://github.com/acme/game`, an SSH address such as `git@github.com:acme/game.git`, or just `acme/game` for GitHub. A link to a file on GitHub works too. Or choose **Choose from GitHub…** under the address: it lists the repositories of the project's GitHub account and of its organisations, newest push first, with private ones marked **Private**. Type to narrow the list (Enter picks the first match, the arrow keys move through it, Esc goes back), then pick one to fill in the address and folder. If GitHub isn't signed in for the project's identity, the list says so with **Sign in as …**, which opens Settings › Identities.
2. Ariadne suggests a new folder, `Code/<name>` in your home folder (`game-2` when that one already holds files). **Change…** picks another place for it. The dialog says who it clones as: the project's [identity](#choose-who-a-project-works-as) and its GitHub account, so a private repository of your work account comes down as that account.
3. Choose **Clone** (or press Enter). Tick **Set up after cloning**, if you trust the repository, to have Ariadne [set the repository up](#set-up-each-copy) once it is cloned. The dialog shows each step with how far it is and how fast: Connecting, Preparing, Downloading, Writing files, **Downloading large files** for a repository that keeps them in Git LFS, and **Setting up**. The clone downloads into a hidden folder next to the one you chose and moves in only when it is done. **Cancel clone** stops it and removes that hidden folder; the folder you chose is never touched, so a file you put there meanwhile stays. If something was added to the folder while it cloned, Ariadne drops the clone and says so instead of covering your files. You can **Close** the dialog: the clone goes on, and its progress shows under **Folders** in every window, with **Cancel**.

![Add repository… after cloning Hello-World into Ember Run, with the new folder listed under Folders as cloned](/shots/clone-repository.png)

When it is done, the folder is linked to the project, and **Folders** shows where it came from and its default branch, such as _Cloned from github.com/acme/game · default branch main_. **Open folder** shows it in your file manager.

If it fails, nothing is left behind, and Ariadne says why in plain words with the fix:

- the identity can't get the repository (private, a wrong address, or not signed in): **Sign in as …** opens [Settings › Identities](/settings/ai#identities);
- the folder can't be written or the disk is full: **Pick another folder**;
- no connection, or anything else: **Try again**.

If the project is deleted while its repository clones, the finished folder is kept and Ariadne says where it is, so you can link it to another project.

A clone that failed stays under **Folders** with its fix and **Dismiss** until you deal with it. An update to a new build waits for a clone under way, as it waits for agent runs. If Ariadne stops anyway while a repository clones (you quit, it crashed, or the computer lost power), the next start removes the hidden folder the clone was writing into, and the clone shows under **Folders** as _Ariadne stopped while game was cloning, and what it had written was removed_, with **Clone again** and **Dismiss**. **Clone again** opens the clone dialog with the same address and folder; the notice stays, even across more restarts, until you dismiss it. Nothing is left half linked: a clone that had already moved into its folder when Ariadne stopped is linked to the project at the next start. A repository that uses Git LFS when Git LFS isn't installed is cloned anyway, with a note that its large files are placeholders until you install Git LFS. Ariadne only takes https and SSH addresses, and asks you to leave a password or token out of the address: sign the identity in instead.

## See a repository's state

![Settings, Projects, Repositories](/shots/repository-state.png)

Under **Repositories** in the project's settings, each linked repository shows what it is on your computer right now:

- the branch checked out (or **No branch checked out** for a detached head) and the repository's **Default branch**;
- how far it is from its remote: _Up to date with origin/main_, or _2 behind, 1 ahead of origin/main_. It compares the branch with its upstream, or with the default branch's copy from the remote when it has none;
- how many files have changes you haven't committed, and when it was last fetched.

**Fetch** brings the remote's news into the repository as the project's [identity](#choose-who-a-project-works-as), so _behind_ is true. It changes nothing in your folder: no files, no branch. While it works the button says **Fetching…**, and if it fails the notice says why. Press Ctrl+K and type `fetch repositories` to fetch every repository of the project you are working in. Ariadne reads the state again whenever you come back to the window, so a branch you switched in a terminal shows at once.

### Where new branches start

Queued runs and schedules each work on a branch of their own. **New branches start from** decides what that branch is built on:

- **The default branch** (the first choice, and how every repository starts): the newer of the default branch and its copy from the remote, so a run doesn't build on whatever branch you left checked out. A default branch with commits you haven't pushed yet is kept. A repository with no default branch known starts from the branch checked out.
- **The checked-out branch**: from the commit you have open in the folder, as runs worked before.

The choice is per repository and applies to the next run that starts; runs already working keep their branch. Fetch first when you want a run to start from the remote's latest.

## Set up each copy

A fresh copy of a repository has none of what the code needs to run: its installed packages, and the files Git leaves out, such as `.env`. Under **Repositories** in the project's settings, each repository has two settings that put those in place before an agent starts:

- **Setup command** runs once after you clone the repository (if **Set up after cloning** was ticked) and in each new copy a [queued run](/use/agent-runs#queue-and-review) works in, before the agent hears anything. If the repository has a lock file, Ariadne suggests the command for it, such as _pnpm install --frozen-lockfile_ for `pnpm-lock.yaml`; choose **Use it** to take it, or type your own. Nothing runs from a suggestion alone, and installing can run the repository's own scripts, so only set up repositories you trust. **Run setup** tries the command in the linked folder now and shows what it printed, with a red note when it failed. Press Ctrl+K and type `run repository setup` to run it for every repository of the project you are working in.
- **Copy into run copies** lists files that Git ignores, such as `.env`, that are copied from the repository's top folder into each new copy, in the same place. Choose one of the files Ariadne found (**Copy .env**), or type a path and press Enter or **Add file**. **Remove** takes a file off the list, with **Undo** in the notice. Only files Git ignores and under 1 MB are copied: a file Git tracks is in the copy already.

The command runs through your computer's shell, in the copy's folder, with a limit of ten minutes. Only you can set it: agents and the assistant can't change it, and a repository can't bring one of its own.

A queued run shows **Setting up the run's copy** in its stream while it works, then **Set up the run's copy** with the command's output behind a toggle, and a note for each file copied or left out. If the command fails, the run stops there, with the output and the reason, and **Retry setup** under it: fix the command in Settings, then press it, and the run goes back in the queue with its prompt, in the same copy. Nothing was sent to the agent. A copy is set up once: a reply to a finished run doesn't set it up again. **Stop** on a run that is setting up stops the command.

After a clone, the dialog and the **Folders** list show **Setting up**. If the command fails, the clone is still whole and linked, with the end of the output as a warning; fix the command and use **Run setup**.

## A folder that went missing

![Ready to work with a folder not found](/shots/folder-not-found.png)

If a linked folder was moved, deleted or sits on a drive that isn't connected, **Folders** in the project's settings, the **Repositories** tile on the project's home and **Ready to work** all say **Folder not found**, with two ways out:

- **Find it…** asks where the folder is now. The link moves there and keeps its place in the list and where it was cloned from; the notice has **Undo**.
- **Clone again…**, for a repository Ariadne cloned (so it knows the address), opens the clone dialog with its address and its old place filled in. Choose **Clone** to download it there again, or **Change…** to put it in another folder. The new folder takes the missing one's place in the project, as the project's identity.

A folder you linked by hand has no recorded address, so it only offers **Find it…**. Neither is offered for an archived project. Ariadne never deletes or moves anything on disk: it only changes where the project's link points.

## Choose a project's AI model

In the project's settings, **AI model** picks the model the assistant and Mail start with while that project is chosen, and the one [Ask AI](/use/pages#rewrite-with-ask-ai) rewrites the project's pages and tasks with. Models are listed under the connection they run through, such as **Claude Code**. Projects without one use the default in [Settings › AI](/settings/ai).

Conversations with the [assistant](/use/assistant#conversations-in-a-project) started while a project is chosen belong to it: the Assistant view lists them first, and their replies follow the project even after you switch.

## Choose a project's agents

In the project's settings, **Agents and runs** ([Settings › General › Projects](/settings/general#projects)) says what its work begins with, so you don't set it again for every run:

- **Default agent**: the agent the new run form, new [schedules](/use/agent-runs#schedules) and runs you start from a task begin with, such as **Claude Code** or **Codex**. Each signs in with the [identity](#choose-who-a-project-works-as) the project works as, never an API key. **None** goes back to starting from what you used last.
- **Model**: one of the models that agent lists, or **Default**.
- **Permissions**: **Ask before any change**, **Edit files, ask before commands** or **Only read and plan**.
- **Add new runs to the queue**: with it ticked, the new run form's main button reads **Add to queue** and Ctrl+Enter queues; **Start now** is beside it for the run that can't wait. A queued run needs a folder in a Git repository.

The form shows these when you open it for that project, and again when you pick another project. Whatever you change for one run stays for that run: a redraw never puts the defaults back. Changing the defaults in Settings changes only the runs you start after.

**Ready to work** on the project's home (see [Project home](#project-home)) names the agent the project's runs use and the account behind it, such as _Runs use Claude Code on your Claude subscription as you@example.com_.

## Choose who a project works as

If you added [identities](/settings/ai#identities), such as a Work one with your work accounts, **Identity** in the project's settings picks the one it works as. Its agent runs and assistant replies then sign in with that identity's connections. **Default** follows the default identity. Project home shows **Works as** with the identity's name beside **Edit project**; click it to change it.

When you link a folder whose repository is on GitHub under an account or organisation that one identity alone knows (its own **GitHub account**, or an owner where its agent runs opened pull requests from Ariadne), the project offers that identity: **Use Work** switches the project to it, **Not now** keeps the one it has. Ariadne never switches on its own.

## Switch projects

Click a project's tile in the rail; hover it to see its name. You can also click the project's name at the top of the sidebar and pick one under **Switch project**. With a project chosen, its tile and name show at the top of the sidebar, the sidebar shows only its pages, Tasks only its tasks, and new pages and tasks join it. **All projects** (the grid above your project tiles) shows everything. Ariadne reopens on the project you used last.

When you have more projects than fit, only the list of projects scrolls; Home and Settings stay where they are.

## Pin and order projects

Right-click a tile and choose **Pin to top** to keep it in its own section above the others; **Unpin** puts it back. Drag a tile up or down to reorder it within its section, or use **Move up** and **Move down** in the same menu.

With the keyboard, Tab to the tiles and use the Up and Down arrows, Home and End. **Alt+Up** and **Alt+Down** move the project, and the menu key or **Shift+F10** opens its menu.

To move a page into a project, open it and pick the project in the menu above its title.

## Archive a finished project

When a project is done, archive it instead of deleting it. Right-click its tile and choose **Archive project**, or choose **Archive project** under **Archive or delete** in its settings. With the project chosen, **Archive project** in Ctrl+K does the same. A notice offers **Undo** for a few seconds.

An archived project leaves the rail, the project menus, **All projects**, Home, the daily note and search, including agents' search by meaning and the notes mail drafts draw on. Nothing is deleted: its pages, tasks, folders and settings stay as they were. Agents can't start runs in it until you bring it back.

To read it, open Projects (**+**) and find it under **Archived projects**: **Open** shows its pages and tasks, with _(archived)_ after its name at the top of the sidebar. **Restore** puts it back in the rail where it was, and **Delete project** asks first, as [below](#duplicate-or-delete-a-project). Its settings can still be changed: pick it in [Settings › General › Projects](/settings/general#projects), where **Restore project** brings it back too. **Restore project** followed by its name in Ctrl+K works too.

## Duplicate or delete a project

**Duplicate project** (under **Archive or delete** in the project's settings, or in Ctrl+K with the project chosen) makes a new project, called "Ember Run copy" unless you rename it, with the same icon and colour (not its description or goal), [AI model](#choose-a-project-s-ai-model), [identity](#choose-who-a-project-works-as), [agents](#choose-a-project-s-agents) and sidebar, and a copy of its [Instructions](#instructions). Its memory, shared files, linked folders, pages and tasks stay with the original, so a second game can start the way the first one works. You land on the copy's home.

**Delete project** (in the project's settings, or on an archived project in Projects) asks first. Its pages and tasks stay, in no project; its linked folders and Git branches are never touched; and the project's [run working copies](/settings/ai#working-copies) are removed, including uncommitted changes in them. If the project has a shared folder, the question also asks what to do with it:

- **Keep the folder** (the default) leaves the folder and its files where they are.
- **Move to trash** sends what is in the folder to the system trash, where **Put back** finds it, and removes the folder once it is empty. Hidden files (names starting with a dot) are not moved, so a folder that holds some stays. A folder with too many items to move at once stays too, and the dialog says so.

Cancel, Esc or a click outside leaves the project as it was.

## Arrange the sidebar's views

With a project chosen, a row of icons under its name opens its views: **Project home**, **Tasks**, **Today**, **Upcoming**, **Agent runs**, the **Assistant**, **Shared files**, **Memory** and **Instructions**. The bar holds seven; the others wait behind **⋯**, which opens them as a menu with names. A bright number on an icon means something there waits on you (an agent asking a question), and **⋯** shows one too when what waits is behind it.

![The sidebar's row of views, with the ⋯ menu open](/shots/sidebar-tool-bar.png)

Each project keeps its own order, and every open window shows a change at once.

- **Drag** an icon to a new place on the bar. Drop it on **⋯** to put it behind the bar, or hold it over **⋯** until the menu opens and drop it there. Drag an icon out of the menu onto the bar to bring it up; the one that was last on the bar takes its place in the menu.
- **With the keyboard**, Tab to the bar and use ← →, Home and End to move along it (↓ opens **⋯**). Press **Alt+←** or **Alt+→** on an icon to move it, or **Alt+↑** and **Alt+↓** in the **⋯** menu. Ariadne says where it went.
- To see **words under the icons**, as tiles that wrap, or to put the order back, press the project's name, then **Edit sidebar**, or press Ctrl+K and type `edit sidebar`, and switch **Words under the icons** in the list that opens (see [Choose the parts of a project's sidebar](#choose-the-parts-of-a-project-s-sidebar)); the same switch and **Reset the order** are in [Settings › General › Projects › Sidebar](/settings/general#projects).

Under **All projects** the bar shows the views that don't belong to one project: Tasks, Today, Upcoming, Agent runs and the Assistant.

## Choose the parts of a project's sidebar

![A software project's sidebar with its Agents, Code and Pages parts](/shots/sidebar-parts.png)

Below the row of views, the sidebar is built from **parts**, and each project has its own. A software project wants its agents and its code, a board game its rulebook and cards, a book only its pages. The parts are:

- **Agents**: the agents of the project that wait on you, by name with what they ask (up to five, and **N more waiting** opens [Needs you](/use/needs-you) for the rest), then one row each for **Working**, **Failed** and **Idle** with how many runs are in that state. A bright number on the heading counts the agents waiting on you. Press a waiting agent to open its run, a count to open [Agent runs](/use/agent-runs) showing only that state, or **+** to start a run in the project. The part keeps its size whether the project has three runs or three hundred.
- **Code**: the folders and repositories the project links, each with the branch checked out there. Press one to show it in your file manager, or the copy button that appears beside it to copy its path. A folder that can't be found says so, and pressing it opens the project's folder settings. Pull requests and issues will join this part later.
- **Favourites** and **Pages**: the starred pages and the page tree, as before.
- A **page** or **database** of the project that is pinned as a part, such as a Rulebook, with its icon and name.
- A **saved task view**, which opens Tasks on that view.
- A **link**, which opens a web address in the Browser.
- A **smart section**: a saved search of the project's pages or tasks, such as _Pages changed this week_. It lists what matches, ten rows at most, with **See all** under them when there are more. Press a row to open it, or the section's name (or **See all**) to open the same search in [search](/use/search) with its words and filters set. Its **⋯** menu has **Edit search…** and **Remove from sidebar**. It follows your work: a page you save or a task you finish joins or leaves the list within a second or so, in every window. See [Add a smart section](#add-a-smart-section).

A new project gets the parts of the kind you picked: **Software** has Agents, Code, Favourites and Pages; **Game** and **Research** have Agents, Favourites and Pages; **Board game** has Favourites and Pages; **Writing** has Pages above Favourites; **Empty** has only Pages. Projects made before this keep Favourites and Pages. Under **All projects** the sidebar shows those two.

### See where agents are working

![The sidebar with amber dots on Agents, Code, Pages, a page being edited and the project's tile](/shots/sidebar-working.png)

A small **amber dot** shows where an agent is working right now. It sits after the name of a page in the page tree, on a pinned page or database, on the **Agents**, **Code** and **Pages** headings of the sidebar, and at the bottom-left corner of the project's tile in the rail. Point at a dot to see which agent and run: _Claude Code is working here: Write the rules_, or the names of up to three runs when several are at work. Screen readers say the same words.

- The dot on a page shows while an agent changes that page through Ariadne. A page folded away inside another shows the dot on the page that holds it, so open it to find where.
- An agent that edits files in the project's folders, outside Ariadne, shows its dot on the project's tile and on **Code** and **Agents**, not on a page.
- The dot goes away when the run stops or is stopped. It is not the same as the bright dot on a tile that means something **waits on you**, which sits on the tile's top-right corner: a project with one agent working and another waiting shows both, each with its own words.

### Resize the sidebar

Drag the sidebar's right edge to make it wider or narrower, between 200 and 400 pixels. Double-click the edge to put it back to the usual width. The edge also takes the keyboard: Tab to it (it is named **Sidebar width**), then press ← or → to move it 10 pixels (hold Shift for 50), Home or End for the narrowest or widest, and Enter for the usual width. In a narrow window the sidebar never takes more than 45% of it.

A name too long for the sidebar's width (the project's at the top, a page, a folder) stays on one line and ends in **…**; point at it to see it whole, as with a project's tile in the rail.

Each project keeps its own width, and **All projects** keeps one too, on this computer. Another window on the same project follows when you change it. You can also type a width under **Width of the sidebar** in [Settings › Projects › Sidebar](/settings/general#projects), or press Ctrl+K and type `reset sidebar width`.

### Ask about the project

At the foot of the sidebar, the box **Ask about …** (with the project's name) puts a question to the [assistant](/use/assistant) with that project's instructions and memory as context. Type the question and press **Enter**: the assistant opens beside your page, or in its own view when no page is open, and answers. A page you have open is not sent along; use **Ctrl+J** for that. The box has no key of its own, but Ctrl+K and `ask about this project` puts the cursor in it. Each project keeps what you typed until you send it, even after you quit. Under **All projects** the box asks about all of them.

### Edit the sidebar

![Edit sidebar: the parts with grips, switches and Add to sidebar](/shots/sidebar-edit.png)

To change the parts, press the project's name, then **Edit sidebar**, or right-click an empty place in the sidebar, or press Ctrl+K and type `edit sidebar`. The parts give way to a list:

- Drag a part by its grip (the six dots) to move it, or press Alt+↑ or Alt+↓ on the grip. The icons of the row of views stay draggable above the list, and **Words under the icons** is its first switch.
- The switch beside a part shows or hides it. A hidden part keeps its place, so showing it again puts it back where it was.
- **✕** takes a part out of the sidebar.
- **Add to sidebar** lists every part: Agents, Code, Favourites and Pages, then **Page…**, **Database…**, **Task view…**, **Link…** and **Search…**, which ask which page, database or saved task view of the project to pin, the title and web address of the link, or what a [smart section](#add-a-smart-section) looks for.
- **Reset…** starts the sidebar again from a kind of project.

Every change shows at once and its notice has **Undo**; Ctrl+Z undoes the last one too. Press **Done** or Esc to leave. Choosing another project also leaves.

The same controls are in [Settings › General › Projects › Sidebar](/settings/general#projects): under **Parts of the sidebar**, untick a part to hide it, press ↑ or ↓ to move it and **✕** to take it out, then **Add to sidebar**, or **Reset the sidebar to** a kind. The assistant and agents can read and change the parts too; each change waits for your **Change** in a question in the app (see [Assistant](/use/assistant)).

A pinned page or view that was deleted still shows as a quiet row saying so. Take it out in **Edit sidebar** to clear it.

### Add a smart section

![A smart section, Pages changed this week, listing ten pages with See all under them](/shots/sidebar-smart-section.png)

A smart section lists what a search finds, so a list you would otherwise search for again and again stays in the sidebar. To add one, press **Add to sidebar** and choose **Search…** (in **Edit sidebar** or in Settings), or press Ctrl+K and type `add a search`. The question has four fields:

- **Look in**: **Pages** or **Tasks** of this project.
- **Words**: what to look for, in the words [search](/use/search#narrow-a-search) reads: plain words, `"an exact phrase"`, `-leave out` and `in:title`. You can type `page:`, `task:`, `after:` and `before:` here too; **Look in** and **Changed** still apply beside them. Leave it empty to list the latest. A section you made before reads its words as before.
- **Changed**: **Any time**, **Today**, **This week** (from Monday) or **This month**. The span moves on by itself: _This week_ means the week it is now, tomorrow too.
- **Title**: the section's name. Left empty, it is named after the search, such as _Pages changed this week_.

To change it later, press **⋯** on the section and **Edit search…**, or the filter button beside it in **Edit sidebar** (**Edit…** in Settings). The same switch, ✕ and grip as any part hide, remove and move it, and every change has **Undo**. Pages you archived and pages in the trash are left out. While Ariadne can't search (the host is away) the section keeps the rows it had; with none it says **Couldn’t search just now** and offers **Try again**. The assistant and agents can add and change a search part too, after your **Change**.

## Project home

With a project chosen, **Project home** (the house icon in the sidebar's row of views) shows what agents work with in the project, how the project is going, what happened lately, its pages, open tasks, agent runs and the files in its linked folders.

![A project's home with its description, goal, latest update and Workspace tiles](/shots/project-home.png)

### Description, goal and status

Choose **Edit** beside **Description** to say what the project is for, or beside **Goal** to describe what success looks like. Use Markdown such as `**bold**`, `*italic*` or `[plan](https://example.com)`, then **Save**. Escape cancels the edit.

Choose **Set status** or press Ctrl+K and search for **Change project status**. Use the arrow keys and Enter to choose **On track**, **At risk**, **Off track** or **Done**. The rail shows the status below the tile. **Done** keeps the project in the rail until you archive it.

Write a short note about what changed and choose **Post update** (Ctrl+Enter). Each update keeps its date and status. The latest appears here and in **Activity**. Choose **Show older updates** for the history. **Undo** in the notice takes back the last status change or note.

### Workspace

**Workspace**, below the project status, has a tile for each part of what you and your agents work with in the project:

- **Instructions** is how work is done in the project, written once on a page that every chat and every agent run in the project follows. With none yet, the tile says **Write how work is done here, for every chat and run**: click it to make the page (see [Instructions](#instructions) below). Once there is one, the tile says how long it is, and clicking it opens the page.
- **Repositories** lists the project's linked folders: for each, its name and the Git branch checked out in it, or **Folder** when it isn't a Git repository, or **Folder not found** when it isn't there any more, with **Find it…** and, for a repository Ariadne cloned, **Clone again…** under the tile (see [A folder that went missing](#a-folder-that-went-missing)). The first line counts them, such as _2 repositories, 1 folder_. Two linked folders in the same repository count as one repository. Ariadne looks again whenever you come back to the window, so a branch you switched in a terminal shows at once. Click the tile to link, unlink or change folders in the project's settings; with no folder linked yet, the tile says **Link a folder or repository** and clicking it takes you there. If Ariadne can't check the folders (for example while it is reconnecting), the strip says why, with **Try again**.
- **Memory** is what you and your agents learned about the project, kept on a page that every chat and run in the project keeps in mind. With none yet, the tile says **Keep what you and agents learn about the project**: click it to start the page (see [Memory](#memory) below). Once there is one, the tile counts its lines, and clicking it opens the page.
- **Shared files** is a folder on your computer that you and every agent in the project read and write (see [Shared files](#shared-files) below). With none yet, the tile says **A folder you and agents both read and write**: click it to make one in _Documents › Ariadne_ and list it. Once there is one, the tile counts its files, says how many came in since you last looked (_24 files, 3 new_) and names the folder, and clicking it opens the list of shared files further down the home. A folder that isn't there any more says **Folder not found**, with **Make it again** beside the tile; clicking the tile opens its settings.

![Ready to work with a failed setup, its output, Retry, and the account and repository lines with ticks](/shots/project-ready.png)

While something stops agents from working in the project, **Ready to work** above the tiles says how many things are left and lists each with a button that fixes it:

- **Agents need a folder to work in**: **Link a folder…** opens the folder picker and links the folder you choose to the project, and **Choose a shared folder…** picks a folder to share instead. A project with a [shared folder](#shared-files) and no linked folder runs its agents in the shared folder, so making one on the Shared files tile fixes this too.
- A linked folder **wasn't found**: **Change folders…** opens the same place, to unlink it or link where it is now.
- The **shared folder wasn't found**: **Make it again** makes it where it was.
- **This project is archived**: **Restore project** brings it back, with **Undo**.

- **The agent isn't signed in** (or isn't installed): the line says which, and **Sign in** opens that agent's row in [Settings › Assistant and subscriptions](/settings/ai#assistant-and-subscriptions). The agent is the project's **Default agent**, or Claude Code when it has none.
- **A repository needs a setup command**: it has a lock file (such as `pnpm-lock.yaml`) but no [setup command](#set-up-each-copy), so each run's copy would start without its packages. **Use “pnpm install”** keeps the suggestion as the command; **Edit in settings** opens the repository's settings to write another.
- **The last setup failed**: it names the repository and the command, with **What it printed** to open the end of its output. **Retry** runs it again (the button says **Running setup…** meanwhile), and a command that works takes the line away. After you change the command, the old failure no longer counts.

Once nothing is missing, **Ready to work** stays as a short list of what is in place, with a tick on each line: the account the project's runs use, who the project works as when you have more than one [identity](/settings/ai#identities) (and the GitHub account its pull requests are opened as), and what each linked repository brings that agents pick up in its folder by themselves: the **MCP servers** its `.mcp.json` names, its **skills** (folders with a `SKILL.md` under `.claude/skills` or `.agents/skills`) and the **hooks** in its `.claude/settings.json`. Ariadne only lists them by name; it doesn't run or approve anything.

When a linked repository has its own instruction files (`CLAUDE.md` or `AGENTS.md`) that you haven't answered for, the strip asks **Follow _its name_'s instructions?** above the tiles, once per repository in each project, with the first lines of its file. **Follow** makes chats in the project follow them; **Don't follow** leaves them out. See [Repository instructions](#repository-instructions).

Agents and the assistant can read all of this, as it is now, with Ariadne's **project_context** tool: the Instructions, both Memory pages, the shared folder, each repository's branch, default branch, how far it is behind or ahead and what isn't committed, and who the project works as. Chats and runs already start with the Instructions and Memory, so an agent uses it to look again after a long run or to check a repository. It only reads: an agent never edits Instructions, and tells you what it would change instead.

### Instructions

A project's **Instructions** page says how work is done in it: what the project is, how to work, what to avoid. You write it once, and every chat asked in the project and every agent run started in it follows it, whichever tool answers: Claude Code, Codex, Gemini CLI or another agent, on this computer or in the cloud.

To start one, click the **Instructions** tile on the project's home, or choose **Edit instructions** in Ctrl+K. Ariadne makes a page called _Instructions_ at the top of the project's pages, with three headings to fill in: **What this project is**, **How to work** and **What to avoid**. Nothing is sent until you write something under them. Write it like any other page, with lists and links to other pages: an agent gets the linked page's title and can read it with Ariadne's tools.

- **Who sees it.** Each chat in the project gets the page with every question, and each run gets it when its agent starts. A run that is working keeps what it got, and its header says **Instructions changed since this run started** once you change the page, with **Send the new version** (it goes to the agent as a message) and **Dismiss**. When you reply to a run that has stopped working, its agent gets the page as it is then, and the run says so. A cloud run gets the page only if the project approved sending its Instructions to that company (see [Run in the cloud](/use/agent-runs#run-in-the-cloud)); one started with very long instructions starts without them and says so.
- **What it was told.** Every run has **What it was told** in its header, and every chat reply in a project a **Used** line, so when an agent didn't follow a rule you can see whether it had it. See [What it was told](/use/agent-runs#what-it-was-told).
- **Only you write it.** The assistant and agents can read the page but not change it, since every later chat and run would follow what they wrote.
- **Repository files.** If the project's repository has its own `AGENTS.md` or `CLAUDE.md`, agents still read it, and chats follow it once you say so (see [Repository instructions](#repository-instructions)); where the two disagree, the Instructions page wins.
- **How long.** The note at the top of the page says it is followed and how many characters it has. Past 8,000 characters an amber mark says it is longer than advised: shorter instructions cost less and are followed better. Past 32 KB the line turns red, and chats and runs get only the first 32 KB; a run says so in its conversation.
- **Undo and history.** Every change is in the page's **History**, so **Undo** and **Restore version** work as on any page. Moving the page to the trash stops chats and runs from getting it; **Edit instructions** then starts a new page, and restoring the old one from the trash leaves it an ordinary page.

### Memory

A project's **Memory** page holds what has been learned about the project: that its tests need `xvfb-run`, who to ask about the server, which build is live. Every chat asked in the project and every agent run started in it keeps it in mind, beside your own [Memory](/use/assistant#memory) page.

To start one, click the **Memory** tile on the project's home, or choose **Open project memory** in Ctrl+K. Ariadne makes a page called _Memory_ among the project's top pages, right after its Instructions page, with a line saying what it is for. Write on it like any page.

![Settings › Projects › Memory, with Use my Memory in this project ticked](/shots/settings-project-memory.png)

- **Remember in project.** Select text in a chat's answer or a run's reply, in a project, and a **Remember in project** button shows under it: it adds the text to the end of the project's Memory page as a list item, making the page if there is none yet. The notice that says so has **Undo**. From the keyboard, choose **Remember selection in project** in Ctrl+K while the text is selected.
- **This project or Everywhere.** When the assistant suggests saving something you told it in a project's chat, the suggestion asks **This project** or **Everywhere**, with the likely one picked: **This project** puts it on the project's Memory page, **Everywhere** on your own. Pick the other before you press **Save to memory** to change where it goes.
- **Use my Memory in this project.** Your own Memory page goes to every chat and run in a project too, unless you untick **Use my Memory in this project** in [Settings › Projects](/settings/general#projects) under **Memory**: then the project's chats and runs get only the project's page. Do that when your own preferences don't fit the project.
- **Who sees it.** Each chat in the project gets both pages with every question, and each run gets them when its agent starts, beside the project's instructions. A run's [What it was told](/use/agent-runs#what-it-was-told) and a chat reply's **Used** line say which versions it got.
- **From agents.** An agent working in one of the project's runs can save what it learned that later work will need, such as how to run the tests. Each note lands at once as a list item under a **From agents** heading at the end of the page, with the day and a link to the run that wrote it. In the run, a **Remembered** row shows the note with **Edit** (change its words on the page; **Enter** saves, **Esc** cancels) and **Undo** (take it off the page again). Notes you took off say **Removed from memory**; if you had changed the line on the page, **Undo** leaves it there and the row says **Left on the page: you changed it**. An agent saves at most 10 notes per run, each up to 500 characters, and never the same note twice. Your own agents outside a run can save notes too when they name the project, up to 10 a day; those have no run to show them, so change them on the page.
- **New notes.** The **Memory** tile on the project's home counts notes from agents you haven't seen yet, such as **2 new notes from agents**. Opening the Memory page clears the count.
- **Chats suggest, agents save.** In a chat the assistant only suggests what to remember, and nothing is saved until you press **Save to memory**. Neither Memory page, yours or a project's, can be edited, renamed, moved or trashed by an agent or the assistant, nor can a page above it be moved or trashed; they add notes only through the ways above.
- **Tidy memory.** Once the page is longer than chats and runs can take, the tile shows **Tidy memory**, also in Ctrl+K as **Tidy project memory**. It opens the page and asks the AI to merge repeated notes and move old ones under an **Older** heading, keeping every fact and link. As with any [Ask AI](/use/pages#rewrite-with-ask-ai) rewrite, you see the result first and keep it with **Replace**; **Ctrl+Z** puts the page back. A page over 20,000 characters is too long to tidy at once: select a part and use Ask AI on it, or move older notes to a page of their own.
- **How long.** Chats and runs get the first 8,000 characters of the page; past that the tile and the note at the top of the page say so.
- **Undo and history.** Every change is in the page's **History**. Moving the page to the trash stops chats and runs from getting it; **Open project memory** then starts a new page.

### Shared files

A project's **shared folder** is a real folder on your computer for the files you and your agents pass to each other: designs, notes, interviews, screenshots, reports and hand-offs. Every agent run in the project can read and write it, whichever agent works in it, and is told where it is. Other apps can open and save into it like any folder.

![Settings › Projects › Shared files on Ember Run, with its folder, its file count, and Open folder, Change… and Stop sharing](/shots/settings-project-shared-files.png)

- **Make one.** Click the **Shared files** tile on the project's home, or **Make a shared folder** in [Settings › Projects](/settings/general#projects) under **Shared files**. Ariadne makes a folder named after the project in _Documents › Ariadne_ (with a number after the name when a folder of that name is there already: Ariadne never takes over a folder that was there before, so to share one, use **Choose a folder…**) and a notice offers **Open folder**.
- **Or choose one.** **Choose a folder…** shares a folder you already have, such as one in OneDrive or Dropbox. **Change…** shares another one instead, with **Undo** in the notice.
- **Open it.** Click the tile, or choose **Open shared files** in Ctrl+K, to open the [list of shared files](#the-shared-files-list) on the project's home. **Open folder** in Settings opens the folder in your file manager.
- **Search inside shared files**, under **Shared files** in Settings, is on at first: Ctrl+K and the project's **Find a file or words in files** find words inside the folder's text files, as they do in linked folders. File names are always found.
- **What agents get.** Each run's agent may read and write the folder beside the folder it works in: Claude Code gets it as an added folder, Codex as a folder its sandbox may write, and other agents (Gemini CLI and the like) as an added folder when they take one; every agent is told its path. A run's [What it was told](/use/agent-runs#what-it-was-told) shows it under **Shared files**. Cloud runs can't reach a folder on your computer, so they don't get it. Your own agents see each project's shared folder in Ariadne's project tools too, and can list, read, add to and rename its files with them.
- **In chats.** The assistant in a project's conversations can list and read the shared files, write new text files there, make folders and rename, with **Undo** under its reply; type **@** in the question box to attach a shared file to your question (see [Assistant](/use/assistant#attach-files-pictures-and-pages)).
- **A project with no code.** A project with no linked folder, such as a book or a piece of research, runs its agents in its shared folder: ask for a summary of the interviews there, and the report lands next to them.
- **Folder not found.** If the folder was moved, deleted or is on a drive that isn't connected, the tile and Settings say **Folder not found**. Runs start without it and say so. **Make it again** makes it where it was; **Find it…** shares the folder where it is now.
- **Stop sharing.** Agents stop getting the folder; the folder and its files stay where they are. The notice has **Undo**.
- **Nothing is deleted.** Ariadne only remembers where the folder is. Deleting or archiving the project leaves the folder and its files alone.

#### The shared files list

**Shared files** on the project's home lists what is in the folder, one folder at a time: folders first, then files, each with its size and when it came in. Click **Shared files** to open or close the list; Ariadne remembers which. It follows the folder as it changes, so a report an agent writes or a file you save from another app shows up without opening the list again.

![A project's home with Shared files open, listing folders and files, some marked New](/shots/project-shared-files.png)

- **New files.** Files made, saved or copied into the folder since you last had the list open are marked **New**, and the Shared files tile counts them until you open it. A file you move in from elsewhere on the same disk keeps its old date, so it isn't marked.
- **Open.** Double-click a file, or press Enter, to open it in its usual app; a program or script is only shown in its folder. Double-click a folder, or press Enter, to go into it; the path above the list takes you back, as does **Up a level** or Backspace.
- **Show in folder** (Shift+Enter) shows the picked file or folder in your file manager.
- **Add files.** Drop files or folders from your computer onto the open list, or copy them and press Ctrl+V in it: they are copied into the folder shown. A screenshot on the clipboard is saved as a picture named like _Screenshot 2026-12-12 at 13.04.05.png_. A name that is taken gets a number after it.
- **New folder** (Ctrl+Alt+N) makes a folder and puts its name in a field for you to type over.
- **Rename** (F2) puts the name in a field: Enter keeps it, Esc puts it back. A name that a computer would refuse, or one that is taken, says why.
- **Link in page…** on a picked file opens a small list of the project's pages: type to find one and pick it, and a chip that opens the file goes at the end of that page, which then opens. Esc closes the list.
- **Delete** (Delete) moves the picked files and folders to your computer's trash, with **Undo** in the notice. Until the notice goes, nothing has left the folder; after it, **Put back** in your computer's trash returns them to where they were. If a file was replaced or changed in that time (another file took its name, say), it stays in the folder and a notice names it, so a different file is never trashed by mistake.
- **Pick several** with Shift+click or Shift+↑ ↓, Ctrl+click or Ctrl+Space, or Ctrl+A for all, then **Delete** them together.
- **No folder yet**, or **Folder not found**: the list offers **Make a shared folder** or **Make it again**, and **Choose a folder…** or **Find it…**.

![Shared files with Pitch.md picked and Link in page… open, listing the project's page Design notes](/shots/project-shared-link.png)

### Repository instructions

Many repositories carry their own instructions for anyone working on their code: an `AGENTS.md`, a `CLAUDE.md`, or both. Ariadne makes every chat and agent follow them, whichever tool answers.

![Ember Run's home asking Follow ember-run's instructions?, with the start of its AGENTS.md and Don't follow and Follow](/shots/project-repository-ask.png)

- **Agent runs** read them by themselves, as they would in a terminal: Claude Code reads `CLAUDE.md` (or `AGENTS.md` when there is no `CLAUDE.md`), Codex, Antigravity CLI and Copilot CLI read `AGENTS.md`, and Gemini CLI reads `GEMINI.md` and, in Ariadne, `AGENTS.md` too, unless your own Gemini CLI settings name its files (`context.fileName`), which Ariadne leaves as they are.
- **Chats** follow a repository's files once you say so. A file in a repository someone else wrote could ask anything, so the project's home asks **Follow _its name_'s instructions?** once per repository in each project, showing how the file starts; until you answer, chats don't get it. Chats read `CLAUDE.md` first and then `AGENTS.md`, in the linked folder and every folder above it up to the repository's top, with the files they import (written `@docs/style.md`); a file imported by another is read once, so a `CLAUDE.md` that only says `@AGENTS.md` sends `AGENTS.md` once. Files are read afresh for every question, so a change you save to `AGENTS.md` shows in the next reply. A reply's **Used** line lists the files it was sent.
- **Several repositories.** Each repository is asked about on its own. Chats get at most 32 KB of repository files in all: smaller repositories go first, and a repository that doesn't fit is left out, which the reply's **Used** line says when you point at it.
- **Change your answer** in [Settings › Projects](/settings/general#projects), under **Repository instructions**: tick or untick **Follow in chats** for each repository, with a notice that says what changed.
- **Save as AGENTS.md…** writes the project's Instructions page into the repository's `AGENTS.md`, to share your instructions with others who work on it: a new file, or a section **Project instructions** at the end of the file there, which a later save replaces. A box says what will happen before anything is written. The change is left uncommitted, for you to review and commit in Git, and **Undo** in the notice puts the file back (unless it changed since) along with the switches the save set. Press Ctrl+K and type `save instructions as AGENTS.md` to get there from anywhere.
- **Use the repository's file only.** Once the repository's `AGENTS.md` holds your instructions, this stops sending the Instructions page to chats and runs, so they don't get the same rules twice; the Save box ticks it for you, and follows that repository in chats. It can be ticked only while chats follow a repository with instruction files, so they always get some. The Instructions page and its tile then say **Not sent**. Untick it, or press **Undo**, to send the page again. If you unlink the last folder, or its drive goes away, while it is ticked, the switch stays in Settings with a warning that chats and runs get no instructions now; untick it to send the page again.

### Progress

**Progress** shows how many of the project's tasks are done and how many are still open, with a bar. Epics don't count themselves, since their tasks do. Each epic gets its own row with a bar and a count such as _2/5_ of the tasks inside it (subtasks included); click it to open the epic.

**Due this week** lists the open tasks due by Sunday, soonest first. Tasks whose day has passed come first, marked **Overdue**. Click one to open it.

### Milestones

**Milestones** is where you plan what has to be done by when. Each milestone has a name, a day it is due and, if you like, a description of what reaching it means. They are listed in date order, with a bar and a count such as _3/8_ of its tasks done. A milestone whose day has passed and that isn't completed says **Overdue** in red beside its day; a completed one says **Completed** and moves below the open ones.

- **Add milestone** opens a short form: the name, **Target date** (the same date field as everywhere, so `fri` or `14 dec` works) and a description. A new one is due in two weeks until you pick another day. Enter saves, **Esc** cancels. You can also press Ctrl+K and choose **Add a milestone to this project**.
- **Edit** changes a milestone's name, day or description, and **Delete** in that form removes it. Its tasks stay in the project, in no milestone.
- **Complete** marks it reached, and **Reopen** takes that back. Completing a milestone doesn't change its tasks.
- Every change shows a notice with **Undo**: it takes back an add, an edit, a completion or a delete (a deleted milestone comes back with the tasks it held).

Put a task in a milestone with **Milestone** in the open task, or in the table's **Milestone** column. A task is in one milestone of its own project: if you move it to another project it leaves the milestone. See [Milestones in the task list](/use/tasks#milestones).

### Activity

**Activity** lists what happened in the project over the last seven days, newest first, with who did it: **You**, **The assistant**, or the agent by name (such as _Claude Code_).

- A page you or an agent changed, once a day per person, however many edits it took. Each day starts at midnight in your time zone, even when the clocks change. Changes show once Ariadne saves a version of the page, about a minute after the typing stops.
- A task that was finished.
- An agent run that finished, failed, was stopped or was cut off.

Click an entry to open its page, task or run. **Show older** loads earlier entries. Activity updates by itself when something new happens, in every window. **Show project activity** in Ctrl+K opens the project's home with the keyboard on Activity.

Agents and the assistant can read the same feed with the `read_project_activity` tool, for example to sum up the week.

### Files

**Files** on the project home lists each linked folder. Click a folder to open or close it; folders inside are read only when you open them. Ariadne leaves out `.git` and any folder Git ignores (such as `build/` in a typical `.gitignore`), and never changes anything in your folders from here.

- Type in **Find a file or words in files** to search every linked folder, and the project's [shared folder](#shared-files), at once. Matches come in two groups. **Names** lists files whose name holds what you typed, each with the folder it is in. From three letters on, **In files** lists the lines inside files that hold your words, ignoring case and finding parts of words too (`wave` finds `SpawnWave`): each file with its folder, and under it up to five lines with their line numbers and your words highlighted. Click a line to open its file, or point at the file for **Show in folder** and **Link in page…**. Point at a line (or move to it with Tab) for **Link in page…**, which adds a chip that keeps the line, such as `Director.cs:42`, and **Ask an agent…**, which opens a new [agent run](/use/agent-runs#start-a-run) in the project with the file, line number and the line itself already in **What to do**: add your question and start it. Names show first and never wait for the search inside files. The first time Ariadne reads a linked folder, the list says how far it is (for example _Reading files: 40,000 of 150,000_) and shows what it has found so far. Ariadne searches inside plain UTF-8 text files up to 1 MB and [PDFs with selectable text](/use/search#search) up to 25 MB. In a Git folder both searches skip every file Git ignores, such as `.env`, even though such files still show in the tree. They also skip folders that tools fill with generated files, wherever such a project sits in the linked folder: a Unity project's `Library`, `Temp`, `Obj`, `Logs` and `UserSettings`, Unreal's `Intermediate`, `Saved`, `DerivedDataCache` and `Binaries`, Godot's `.godot`, `bin` and `obj` next to a `.csproj`, Rust's `target`, Gradle's `build` and `.gradle`, Python's virtual environments and `__pycache__`, and `node_modules`. You can switch any of those back on, and leave out more, as below. Press Escape to go back to the folders.
- To leave a folder out of both searches, right-click it (or select it and press the menu key or Shift+F10) and choose **Leave out of search**. The folder stays in the tree, marked **Left out of search**, and its files stop showing in **Names** and **In files**. Right-click it again and choose **Search it again** to bring it back. Folders, patterns and generated folders are all listed under the folder in [Settings › Data › Folder search](/settings/data#folder-search), where you can change them too.
- Click a file to open it in its usual app. A program or script (such as `.exe`, `.bat` or `.sh`) is only shown in its folder, so you decide whether to run it.
- Point at a file (or move to it with Tab) for **Show in folder**, which shows it in your file manager, and **Link in page…**, which lists the project's pages. Pick one and Ariadne adds a chip for the file at the end of that page and opens it. Clicking the chip opens the file, as long as it is still in one of your projects' folders.
- **Show in file manager** next to a linked folder opens the whole folder, and **Link folder…** opens the folder picker and links another.

## The Ariadne project

If you have a copy of Ariadne's own source, **Improve Ariadne** adds a built-in Ariadne project with its docs as pages. See [Improve Ariadne](/use/agent-runs#improve-ariadne).
