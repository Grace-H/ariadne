# Search and commands

Press **Ctrl+K**, or click **Search or run a command** in the title bar, to search everything, from anywhere in Ariadne, including over a web page.

The search window has the box at the top, the **kinds** under it as tabs (**All**, **Pages**, **Tasks**, **Runs**, **Chats** and **More**), the results in the middle and a bar of keys at the foot. Every key in that bar is also a button: click **Tab Next kind** to move to the next kind, or **↵ Open** to open the highlighted result.

![The search window for lantern: kind tabs with counts, a top result, then pages, tasks and runs, each under its heading with Show all, and the keys at the foot](/shots/search-words.png)

## Search one project

The **Search** icon beside the project's name at the top of the sidebar searches only that project: search opens with the project's name in the box, such as **Cave Game ▾**, and lists the project's latest pages, tasks, chats and agent runs before you type. **Ctrl+Shift+F** (⇧⌘F on macOS), or **Search this project** in Ctrl+K, does the same. Click the project's name to pick another project or **All projects**. To search every project at once, press **All projects** at the end of the box; **Ctrl+Z** puts the project back. Pressed while search is open, they keep the words you typed and narrow them to the project. Under **All projects** in the sidebar, the icon and Ctrl+Shift+F search everything, like Ctrl+K.

## Before you type

Search opens on two short lists, so you can often press Enter right away:

- **Recent** has up to eight pages, tasks, conversations, mail messages and agent runs you opened lately, newest first, the same ones as [Jump back in](/use/home#jump-back-in) on Home. Each shows its kind's icon: a message opens in Mail and a run in Agent runs. The one you are looking at is left out, so Enter takes you back to the one before. Pages you edited lately fill the list when you haven't opened many yet.
- **Suggested** has a few actions for where you are, with their keys: on a page, **Ask the assistant about this page** and **New task in** the chosen project; in Mail, **New mail**; in Runs, **New agent run…**; and **Open Today** and **New page** everywhere.

Use ↑ and ↓ to move and Enter to open or run. Start typing to search instead. With the mouse, click a row with the left button to open it; the row opens when you let go, so you can drag away to cancel. Right and middle clicks do nothing. Enter always opens the row that is highlighted, even if you just cleared the box.

![Search over a page with recent agent runs and pages above the suggested commands](/shots/search-start.png)

## Search

Results come in groups, one per kind: **Pages**, **Tasks**, **Chats**, **Runs**, **Mail**, **Calendar**, **Files**, **Open tabs**, **Sites** and **Commands**. The best match comes first as the **Top result**: a command whose name starts with what you typed (type `new task` and press Enter to make one), the task whose key you typed, or a page or task whose title matched. A group that has more than it lists says **Show all** and how many there are, such as **Show all 14**; click it to see that kind alone. Press **Ctrl+↓** and **Ctrl+↑** (⌘ on macOS) to jump to the next or previous group.

Each row starts with its kind's icon, or a task's status in its colour, then the title with your words highlighted and where it lives: pages, tasks and chats show their project or **No project**, a page also its parent, for example **Cave Game › Design**, a task its key and status, and mail the folder the message opens in. Hover over a shortened path to read it in full. When it last changed is on the right, such as **3h**, **Mon** or **12 Dec**; the highlighted row shows **↵ Open** there instead. When your words matched in a page's text rather than its title, the words around them show under it.

Type words to find pages by their title and text (a [database](/use/databases) row by its properties' words too), chat conversations by their title and what was said in them (under **Chats**, opening in the [Assistant](/use/assistant#find-a-past-conversation) at the message that matched), and up to five tasks by their title, description or comments, open ones first and title matches before the rest; matches are highlighted. Each word you type finds words that start with it, accents or not: `plan` finds **Planning** and `cafe` finds **Café**. When those are few, pages and tasks with your word inside a longer word, or with one typo, follow them: `lan` finds **Planning**, and `lanturn` finds **Lantern**. Typos count in words of five letters or more, and not in the first letter; numbers must be typed as they are. The words that matched are highlighted in titles too. [Agent runs](/use/agent-runs#find-runs) show too, under **Runs**, found by their prompts, your replies and what the agent wrote, and open in Agent runs. Search finds messages in every folder Ariadne has fetched by subject, sender and the text Ariadne has read. A message in several folders shows once, under **Mail**, and opens in [Mail](/use/mail#read) in the **Inbox** when possible. [Browser](/use/browser#find-a-tab-and-mute-it) tabs from all Ariadne windows show too, found by their title or address, under **Open tabs** before the sites. Enter switches to the tab; tabs marked **Other window** bring that window forward first. Sites from the browser's bookmarks and history show under **Sites**, marked **Bookmark** or **Visited**, and open in a [browser](/use/browser#bookmarks-and-history) tab; a site that an open tab already shows is listed once, as its tab. Type a task key such as `T-12` to jump straight to it. Use ↑ and ↓ to move and Enter to open. **Ctrl+Enter** (⌘Enter on macOS) opens a page in a new window, or joins an event's call. A page you [archived](/use/pages#archive) is found like any other, marked **Archived**. Pages and tasks of [archived projects](/start/projects#archive-a-finished-project) don't show; restore the project to find them here again.

Type at least three letters to find words inside PDFs attached to pages, task descriptions and chats. Look for **Attachment** beside the file name. Press **Enter** to open the PDF in its app. Attachments appear even with **All projects** selected. Add a project filter such as `#Cave Game` to see only that project's attachments.

When you choose a project, **Files** also shows matching lines from its linked and shared folders, including PDFs. Each result shows the file name and line number (`Director.cs:42`) with your words highlighted below. For PDFs the number counts lines of extracted text. Parts of words count in project files, so `wave` finds `SpawnWave`. Press **Enter** to open the file. For more lines, search from the project's [Files](/start/projects#files).

Ariadne reads PDFs in the background, so a new file can take a little while to appear. Files it has read stay searchable after a restart; only new ones are read again. It reads up to 100,000 characters or 500 pages per PDF, whichever comes first, in files up to 25 MB. It skips password-protected or broken PDFs and scans without selectable text.

Search also works **by meaning**: a page about "the director sends bigger waves of monsters" shows up, marked **Related**, when you search for "enemy spawning", even across languages. A task can also show up as **Related** when only a comment mentions the idea; its snippet then starts with "Comment:". Ariadne reads the description first, then up to 100 comments, newest first, with room for 32,000 characters of discussion and about 6,000 words overall. The first start downloads the model for this (about 120 MB) in the background. After each start, Ariadne waits a few seconds before it loads the model, so the window is ready first, and then reads again only the pages and tasks that changed since it last looked; until then, words search works as usual and **Related** results may be missing.

## Find a calendar event

Type words from the title, location or description of an event on a [linked calendar](/use/calendars). Choose **Calendar** under **More** or type `event: review` to see only events. The day and time appear below each title. Meetings in progress and upcoming events come first, followed by past events, newest first. A repeating meeting appears once, at its next matching date or its last match if none are coming up.

Press **Enter** to see the details in [Calendar](/use/calendar) on that day. If the event has a call link, choose **Join** or press **Alt+Enter** to open it directly.

![Search narrowed to Calendar with times, places and the Join action](/shots/search-events.png)

## Search one kind

**All** lists a few of each kind. To see one kind alone, click its tab, or press **Tab** in the box to move to the next kind and **Shift+Tab** to go back; **Tab** still takes a project or day offered while you type `#` or `after:` first. **Mail**, **Calendar**, **Files** and **Browser** (open tabs and sites together) are under **More**; in a narrow window **Chats** joins them there. Once you type, each tab shows how many it found, counted up to 500 (**500+** past that), and **All** shows them all together.

A tab lists up to 50 results at first and more as you scroll or move down the list, up to 500. Typing a kind, such as `task:`, picks its tab too.

## Narrow a search

There are two ways to narrow a search: click, or type.

**Click.** The row under the tabs has a **Filter** button (**Ctrl+F**, or ⌘F on macOS, while search is open). It lists every filter with the way you would type it beside it, so the menu teaches the keys: **Kind** `page:`, **Project** `#`, **Changed after** `after:`, **Changed before** `before:`, **Exact phrase** `"…"`, **Leave out** `-word`, **Title only** `in:title`, **Status (tasks)** `status:`, **Priority (tasks)** `priority:`, **From (mail)** `from:`, **Created after** `created:` and **State** `is:`. Pick one to see its values: tick a kind, a project, a day (**Today**, **Yesterday**, **This week**, **Last week**, **This month**, **Last month**), a status, a priority or states, or press the first line (**Any kind**, **All projects**, **Any time**, **Any status**) to clear it. **State** can hold several at once: pick **Open** and **Starred**, and pick a ticked one again to take it off. **Exact phrase**, **Leave out** and **From** ask for the words in a small field; press **Enter** to add them. **Title only** switches on or off at once. Use ↑ and ↓ to move in a menu, **Enter** to pick and **Esc** to close it; the keys go back to the box when it closes.

![The Filter menu over the search window, listing each filter with its typed form beside it](/shots/search-filter-menu.png)

Each filter in use shows as a chip in that row, such as **From 7 Dec** or **Title only**. Click a chip's name to change its value in the same menu (a chip for a phrase or a word to leave out lists them, to add another or to remove one), or its **×** to take it off. A kind shows as its tab and a project in the box instead.

**Type.** Pick a tab or type a filter in the box:

| Type                                                                  | To find only                                                                                                                                      |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page:`, `task:`, `mail:`, `chat:`, `run:`, `file:`, `tab:` or `web:` | Pages, tasks, messages, conversations, agent runs, lines in files, open tabs, or open tabs with bookmarks and visited sites (the **Browser** tab) |
| `event:`                                                              | Calendar events, with `after:` and `before:` applied to the start of each occurrence                                                              |
| `#` and a project's name, such as `#Cave Game`                        | That project's pages, tasks and runs, and lines in its files                                                                                      |
| `after:` and a day, such as `after:monday`                            | What last changed (or arrived, was visited or started) on that day or later                                                                       |
| `before:` and a day, such as `before:1 dec`                           | What last changed before that day                                                                                                                 |

Three more words narrow what the words find, in any search, and become chips the same way:

| Type                                   | To find only                                                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `"lantern festival"` (in quotes)       | What holds those words together, in that order: not a page that has `lantern` here and `festival` there |
| `-boss`, or `-"big boss"` for a phrase | What does _not_ hold that word or phrase; put it beside words or a phrase to look for                   |
| `in:title`                             | What has your words and phrases in its title (a message's subject), not just in its text                |

Pages, tasks, chat conversations, agent runs and mail read them; events read them too, and a site is found by its words alone, so a phrase, `-word` or `in:title` leaves sites out. A phrase's last word can be the start of a word, as every word is, so `"lantern fest"` finds **Lantern festival**. `-boss` leaves out whatever holds **boss** as a word, in its title or its text. Chips read `“lantern festival”`, `−boss` and **Title only**; a second phrase joins the first chip, and one press on the chip takes them all off. A phrase you are still typing narrows as you type and becomes a chip once you close the quote and press space.

Five more filters look at what an item _is_ rather than what it says, and keep only the kinds that have it:

| Type                                                              | To find only                                                                                                                                      |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status:todo`, `status:doing` (or `in-progress`) or `status:done` | Tasks at that stage                                                                                                                               |
| `priority:none`, `low`, `medium`, `high` or `urgent`              | Tasks with that priority                                                                                                                          |
| `from:ada`, or `from:"Ada Lovelace"` with spaces                  | Mail whose sender's name or address holds those letters                                                                                           |
| `created:` and a day, such as `created:last week`                 | What was made on that day or later (pages, tasks, chats, runs and mail; events and sites have no creation date)                                   |
| `is:open`, `is:done`, `is:starred`, `is:archived` or `is:unread`  | Open or done tasks; starred pages, tasks and chats; archived pages and tasks; unread mail. Use several, such as `is:open is:starred`, to need all |

`status:doing priority:high` finds the tasks you are working on that matter most, in every project. A filter that only some kinds have leaves the others out, and says so under the results: **Status applies to tasks only, so other kinds are left out.** On a tab for a kind that lacks it, such as **Pages** with `status:done`, the empty list says why and which filter to remove. A status or state you are still typing (`status:do`) waits until it is complete, and then becomes a chip.

**Suggestions.** Type the first letters of a filter's name (two or more, such as `st`) and its name shows under the box, as `status:`; press **Tab** to type it in, and its values show next (**To do**, **In progress**, **Done**; **Low** to **Urgent**; **Open**, **Done**, **Starred**, **Archived**, **Unread**; days after `created:`). **Tab** again takes the first value and makes the chip, and a click on any offer does the same. Type `?` in an empty box to list every filter you can type; click one to type it. Agents' `search` tool reads the same words.

![Search opened from the sidebar, kept to the Cave Game project: Cave Game in the box with All projects at its end, the kind tabs under it, and the project’s latest tasks and pages with their locations](/shots/search-filters.png)

A filter takes its place as soon as it is complete, so `page: plan` leaves `plan` in the box and picks the **Pages** tab, and `#Cave Game` puts **Cave Game** in the box. While you type `#`, matching projects show under the box; press **Tab** to take the first. After `after:` or `before:`, **Today**, **Yesterday**, **This week**, **Last week**, **This month** and **Last month** show the same way. Days take the words a new task takes for its due date, looking back instead of ahead: `today`, `yesterday`, a weekday (the last one, today included), `last week`, `this month`, `3 days ago`, `2w`, `14 dec` (the last 14 December) or `2026-12-14`. A chip says the day it starts from, such as **From 7 Dec**.

When search is narrowed to one kind, it lists up to 50 results instead of a few, so `task:` alone lists your 50 most recently changed tasks, open ones first, `tab:` alone lists up to 50 open tabs across all windows, and `#Cave Game after:monday` lists what changed in that project this week. A project or a date filter alone lists up to 20 tasks instead of five. Commands don't show in a narrowed search.

To take a filter off, press the × on its chip (or **All** for a kind), or press **Backspace** at the start of the box to take off the last one. While search keeps to a project, **All projects** at the end of the box takes the project off. **Ctrl+Z** (**Cmd+Z** on a Mac) puts it back. Each time you open search with Ctrl+K it starts without filters; from the sidebar's **Search** icon it starts kept to the project.

Mail, events, open tabs and sites belong to no project, so a project filter leaves them out; chats you moved into a project stay, kept to that project. A date, status, priority, sender, creation or state filter leaves out attachments, lines in files and open tabs. Use `file:` for PDF attachments and lines in project files. For folders, Ariadne searches the project you name with `#`, or else the project chosen in the sidebar.

## Sort the results

**Sort** at the end of the filter row (**Alt+S** while search is open) orders each kind's results: **Best match** (the default), **Recently changed**, **Created, newest first** or **Created, oldest first**. The order covers everything found, up to 500 of a kind, so the newest page is first even if it was the 200th best match. Chats, runs, mail, events and sites have one date, which counts as both. While results are sorted by date there is no **Top result**, since no row is the best match. The button names the order in use. The order stays while you type and change kinds, and goes back to **Best match** the next time search opens.

## Preview a result

Press **Ctrl+I** (⌘I on a Mac), or the **Preview** button at the end of the filter row, to see the highlighted result without opening it. The window widens and shows its text on the right, read-only, scrolled to the first match with your words marked. A page or task shows its text; a message shows who wrote it and when, then its text, without marking it read; a chat shows its questions and replies; an agent run shows its prompt and what the agent wrote; an event shows when, where and who is invited, then its description; a line in a file shows the lines found. **PgDn** and **PgUp** scroll the preview while the keys stay in the box. Commands, open tabs and sites have nothing to preview.

![The search window with the preview on: the page Lantern festival plan on the right, scrolled to its first match with lantern marked](/shots/search-preview.png)

The preview starts when a row stays highlighted for a moment, so moving quickly through the results reads nothing in between. It is off the first time; turn it on once and Ariadne keeps it that way each time you open search. It never shows in a window narrower than 760 px, where the button and the **Ctrl I Preview** key in the bar at the foot are left out.

## Act on a result

Press **Ctrl+K** (⌘K on a Mac) while a result is highlighted, or press **→** with the caret at the end of the box, to see what you can do to it without opening it. You can also right-click a result, or press the **⋯** that shows at its end when you point at it. The actions take the place of the results, with your words kept in the box; **↑** and **↓** move, **Enter** runs one, and **←** or **Esc** go back to the results. Typing a letter closes the actions and goes on with your words. The highlighted result shows **→ Actions** at its end, and the key bar at the foot offers **Ctrl K Actions**.

![The actions of the page Lantern festival plan, shown in place of the results: Open, Rename, Add to favourites, Duplicate, Move to, Copy link, Open in new window, Archive and Move to trash](/shots/search-actions.png)

- **Pages** have the same choices as the page's own menu: **Rename**, **Add to favourites**, **Duplicate**, **Move to…**, **Copy link**, **Open in new window**, **Archive** and **Move to trash**.
- **Tasks** can be marked done or reopened, given another status or priority, moved to a project, starred, copied as a link or moved to the trash.
- **Chats** can be starred, moved to a project, copied as a link or deleted for good, which asks once more first.
- **Agent runs** offer what the run's own menu does while it waits for its limit (**Resume now**, **Continue on…**, **Stop waiting**), and **Copy link**.
- **Open tabs** can be closed, if they are in this window, or have their address copied. **Sites**, **messages** and **files in a project** offer to copy their address, link or path, and an **event** with a call offers **Join call**.

**Open** is always the first choice, so → then Enter does what Enter alone does. Choices that go on to a list, such as **Move to project…**, show a **›**; **→** or **Enter** opens the list and **←** comes back. A change that can be undone says so in the notice at the top of the window, with **Undo** (a task moved to the trash comes back from there too), and the results are searched again so what changed shows at once. Choices that open something, such as **Rename** or **Move to…** on a page, close search first.

## Commands

Type `>` to list every command, such as **New task**, **Open Today**, **Switch to dark theme**, **Switch to project** followed by a project's name, or **Open Settings: Backups**. Commands that have a key show it. While a tab in the Browser plays sound, **Mute tab** followed by its title mutes it from anywhere, and a muted tab offers **Unmute tab**. Type `mute site` to find **Mute this site** or **Unmute this site** for the [current tab](/use/browser#find-a-tab-and-mute-it). Settings sections can be reached this way too: `> backups` opens **Settings › Data › Backups**.

## Keep a search in the sidebar

A search you run again and again can stay in the [sidebar](/start/projects#add-a-smart-section) as a **smart section**, such as _Pages changed this week_, which lists what it finds and opens the same search with **See all**. A section reads its words like search does, so `"lantern festival" -boss in:title` works in one too.
