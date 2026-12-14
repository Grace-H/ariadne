# Connecting agents over MCP

While Ariadne is running, its host serves the workspace to agents over MCP at `http://127.0.0.1:47701/mcp`. Agents can list, search and read pages (as Markdown), create and rename pages, append Markdown and replace text. They can also list, search, read and create tasks, rename them and move them between statuses. Their changes appear live in the app, and page edits can be undone there with Ctrl+Z.

Only programs on this computer can reach it, and each one needs the token stored in `~/.ariadne/mcp-token` (`%USERPROFILE%\.ariadne\mcp-token` on Windows). The token stays the same across restarts. Delete the file and restart Ariadne to make a new one; agents then need the new token.

## Claude Code

macOS and Linux:

```sh
claude mcp add --scope user --transport http ariadne http://127.0.0.1:47701/mcp \
  --header "Authorization: Bearer $(cat ~/.ariadne/mcp-token)"
```

`--scope user` makes Ariadne available in every project, not just the current folder.

Windows (PowerShell):

```powershell
claude mcp add --scope user --transport http ariadne http://127.0.0.1:47701/mcp --header "Authorization: Bearer $(Get-Content $HOME\.ariadne\mcp-token)"
```

## Codex

Add this to `~/.codex/config.toml`:

```toml
[mcp_servers.ariadne]
url = "http://127.0.0.1:47701/mcp"
bearer_token_env_var = "ARIADNE_MCP_TOKEN"
```

Then set the variable before starting Codex:

```sh
export ARIADNE_MCP_TOKEN="$(cat ~/.ariadne/mcp-token)"
```

```powershell
$env:ARIADNE_MCP_TOKEN = Get-Content $HOME\.ariadne\mcp-token
```

## Try it

Ask the agent: "Find my page about the launch in Ariadne and add a Risks section with two bullet points." The page updates in the open app.

Or: "What are my open tasks in Ariadne? Mark the first one done." The task moves to Done in the open app.

Or, from an agent started in a game's folder that is linked to a project: "Which Ariadne project am I in? List its open tasks." It finds the project with `find_project` and lists only that game's tasks.

Or: "Open the Vite docs in Ariadne's browser and summarise the getting started page." A tab marked **Agent** appears in the Browser view while the agent reads it.

Or leave a note for an agent: select text on a page, choose **Comment**, and write your question. Then ask the agent: "Answer my comments in Ariadne." It reads them with `list_comments` and answers in the thread; you resolve the thread when you are happy.

Ask the assistant or an agent “What is waiting on me?” to have it check `needs_you`. It lists permission prompts, work to review and recent failures in the same order as **Needs you**, most urgent first. Each item names its project and run, what needs your attention and since when. Permission prompts name the tool and leave its input in the app; a failed run says only that it failed, leaving its error text in the app. Reading the list leaves items unread. Only you can answer, allow or approve in Ariadne.

Pass `project` as a name, id or full path inside a linked folder to see just that project. Without it, you get the whole workspace, including runs without a project. The tool gives the total and the first 20 items. Set `limit` from 1 to 50 and use the returned `offset` to continue.

## Tools

| Tool                    | What it does                                                                                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_pages`            | The page tree with ids, or the pages inside one, to a depth, up to 500 at once                                                                                              |
| `search_pages`          | Pages matching words in their title or text                                                                                                                                 |
| `search_by_meaning`     | Pages and tasks about a topic, even in other words or languages                                                                                                             |
| `read_page`             | A page as Markdown                                                                                                                                                          |
| `create_page`           | A new page from Markdown or a template, optionally inside another page by id or title                                                                                       |
| `append_to_page`        | Markdown added to the end of a page                                                                                                                                         |
| `replace_in_page`       | One exact piece of text replaced, keeping its formatting                                                                                                                    |
| `rename_page`           | A new title                                                                                                                                                                 |
| `duplicate_page`        | A copy beside the page with its subpages and fresh tasks                                                                                                                    |
| `move_page`             | Move a page with its subpages to a parent page, to the top level or next to another page                                                                                    |
| `set_page_icon`         | Set a page’s `icon` to an emoji or clear it with an empty string                                                                                                            |
| `daily_note`            | Open or create the note for `date` (YYYY-MM-DD), defaulting to today on this computer                                                                                       |
| `list_trash`            | Trashed pages with ids, deletion times and subpage counts, newest first. Use `offset` and `limit` to read more, and `project` for one project’s pages                       |
| `restore_page`          | Return a page from the trash with its subpages and history                                                                                                                  |
| `page_history`          | List a page’s saved versions or pass `version_id` to read one as Markdown                                                                                                   |
| `restore_page_version`  | Restore a page’s text and saved row properties from `version_id`, saving the current content first                                                                          |
| `delete_page`           | A page and its subpages moved to the trash, restorable for 30 days                                                                                                          |
| `list_databases`        | Databases with ids and their numbers of rows and properties                                                                                                                 |
| `get_database`          | A database's properties (name, type, options and id), its views and its row templates                                                                                       |
| `create_view`           | A view of a database saved with its filter, sorts, hidden columns and layout (also calendar or timeline by a date)                                                          |
| `query_database`        | A database's rows with their values, filtered, sorted (or through a view), paged                                                                                            |
| `add_rows`              | Up to 50 rows added to a database, with values and Markdown, all or none                                                                                                    |
| `add_row_from_template` | A row added from one of the database's templates (the default one when none is named), with its values and text                                                             |
| `create_template`       | A row template added to a database, with values and Markdown, made the default if asked                                                                                     |
| `set_default_template`  | The template New starts rows from, or none                                                                                                                                  |
| `duplicate_database`    | A copy of a database right after it, with its properties, views and templates, and its rows if asked                                                                        |
| `import_csv`            | A new database from CSV text: the first column as titles, each other a property of the type guessed or given                                                                |
| `export_csv`            | A database's rows as CSV text, all of them or as one of its views shows them                                                                                                |
| `update_rows`           | Titles and values of up to 100 rows of one database changed in one call, all or none                                                                                        |
| `add_property`          | A property added to a database, with its options, number format, what a relation links to (one- or two-way), what a rollup sums up or a formula's words                     |
| `list_people`           | People a person property can name: you, your identities, and people from mail and calendar                                                                                  |
| `change_property`       | A property renamed, retyped (values carried over where they fit), given a format, a rollup set to read something else or a formula's new words                              |
| `delete_property`       | A property taken off a database and every row                                                                                                                               |
| `list_tasks`            | Open tasks (or one status, or all) with key, status and id                                                                                                                  |
| `search_tasks`          | Tasks matching a key or words in their title or description, as the search palette                                                                                          |
| `read_task`             | A task with its description as Markdown                                                                                                                                     |
| `read_task_activity`    | What happened to a task, newest first: who changed which field, and when                                                                                                    |
| `create_task`           | A new task, optionally with a status and Markdown description                                                                                                               |
| `update_task`           | A new title, a move to another status or position, or `unarchive` to restore an archived task to Done                                                                       |
| `delete_task`           | A task and its subtasks moved to the trash, restorable for 30 days                                                                                                          |
| `list_labels`           | Task labels with colours and ids                                                                                                                                            |
| `create_label`          | A new label, or the existing label of that name                                                                                                                             |
| `update_label`          | A label renamed or recoloured everywhere                                                                                                                                    |
| `delete_label`          | A label removed from every task (agents only)                                                                                                                               |
| `list_sprints`          | Open and closed sprints, dates, ids and task keys, with the current sprint marked                                                                                           |
| `create_sprint`         | A sprint with a name, first and last day and optional tasks                                                                                                                 |
| `update_sprint`         | An open sprint renamed or rescheduled, with tasks added or returned to the backlog                                                                                          |
| `close_sprint`          | Finished tasks stay in the sprint. Unfinished tasks move to the backlog or the open sprint named by `carry_to`                                                              |
| `delete_sprint`         | A sprint removed and all its tasks returned to the backlog (agents only)                                                                                                    |
| `list_task_fields`      | Task properties and choices by project. Pass `include_ids: true` for field and choice ids                                                                                   |
| `create_task_field`     | A project's new text, number, date or choice field                                                                                                                          |
| `update_task_field`     | A new name or full set of choices for a custom field. Keep a choice's id when renaming it to preserve task values                                                           |
| `delete_task_field`     | A custom field removed along with its values on every task (agents only)                                                                                                    |
| `list_saved_views`      | Saved task tabs and settings across the workspace or in one project                                                                                                         |
| `list_saved_questions`  | Saved questions in order, with their text and optional models. Their text is untrusted user data                                                                            |
| `create_saved_view`     | A named task tab with a list, board, table or calendar layout and optional filters and table settings                                                                       |
| `start_timer`           | A running timer on a task. Starting another stops the previous one                                                                                                          |
| `stop_timer`            | Stops the running timer. Give its id to avoid stopping a different one                                                                                                      |
| `log_time`              | A finished time entry in minutes or from `started_at` to `ended_at` (ISO timestamps with a time zone)                                                                       |
| `read_time`             | A task's entries and total minutes, or the running timer when no task is given                                                                                              |
| `list_today`            | Today's plan and unfinished tasks from earlier days, or a past day’s plan with completion marks when given `day`                                                            |
| `plan_today`            | Tasks put in Today, at the end or at a position                                                                                                                             |
| `remove_from_today`     | Tasks taken out of Today                                                                                                                                                    |
| `search_events`         | Find calendar events by title, location and description, one match per series, upcoming first (20 by default). Pass `after` or `before` to narrow by start day.             |
| `list_upcoming`         | Overdue tasks, the next seven days' events and tasks due, then later tasks by week                                                                                          |
| `list_calendar_events`  | Agenda for the local dates `from` through `to`, including both days, on calendars you show                                                                                  |
| `read_calendar_event`   | One meeting or all-day event, using the `calendar_id` and `event_id` from the agenda                                                                                        |
| `get_meeting_alert`     | How many minutes before a meeting Ariadne notifies you, or `null` for Off                                                                                                   |
| `set_meeting_alert`     | Change **Notify before meetings** in **Settings › Notifications**. Set `minutes` to 1, 5, 10, 15 or `null` for Off; the answer also gives the earlier value as `was`        |
| `list_comments`         | Open comment threads on every page, or all threads on one page                                                                                                              |
| `add_comment`           | A comment on one exact passage of a page                                                                                                                                    |
| `reply_to_comment`      | A reply in a comment thread                                                                                                                                                 |
| `resolve_comment`       | A thread resolved, or reopened                                                                                                                                              |
| `list_projects`         | Projects with ids, linked folders, and page and task counts                                                                                                                 |
| `find_project`          | The project whose linked folder holds a path                                                                                                                                |
| `create_project`        | A new project with a name and optional icon, colour and description, with its id for page and task tools                                                                    |
| `update_project`        | Rename a project or change its description, goal (Markdown), icon, tile colour or status; `note` posts a dated update with the status; the answer repeats the posted update |
| `move_project`          | Move a project among the active projects in the list                                                                                                                        |
| `archive_project`       | A finished project archived, or an archived one restored                                                                                                                    |
| `read_project_activity` | What happened in a project lately: pages changed, tasks finished, runs ended and status updates, by whom; `updatesOnly` lists only the status updates                       |
| `search_project_files`  | Lines inside the files of one project's linked folders, as `path:line: text`                                                                                                |
| `list_shared_files`     | A folder of a project's shared folder: folders, then files with size, date and whether they are new                                                                         |
| `read_shared_file`      | A shared file's text, PDFs too, cut when long                                                                                                                               |
| `add_shared_file`       | A new text file in a project's shared folder, under a free name: never over a file                                                                                          |
| `new_shared_folder`     | A folder made in a project's shared folder                                                                                                                                  |
| `rename_shared_file`    | A shared file or folder renamed in its folder                                                                                                                               |
| `browser_history`       | Recent visits by profile, words and date range, with visit ids                                                                                                              |
| `remove_history`        | One visit or all visits to one exact site removed permanently after confirmation                                                                                            |
| `list_bookmarks`        | The latest bookmarks across profiles, with ids                                                                                                                              |
| `find_bookmarks`        | Bookmarks matching words in the title and address                                                                                                                           |
| `remove_bookmark`       | One bookmark removed by id, or restored with the same id and `undo: true`                                                                                                   |
| `top_sites`             | The eight most visited sites shown on a new tab in a profile                                                                                                                |
| `hide_top_site`         | One site hidden from new tabs across profiles, keeping its visits and bookmarks                                                                                             |
| `list_tabs`             | The web tabs open in Ariadne's browser, with ids and addresses                                                                                                              |
| `open_tab`              | A web page opened in a new browser tab, once it has loaded                                                                                                                  |
| `read_tab`              | A tab's main text, or the text selected in it, as Markdown                                                                                                                  |
| `close_tab`             | A tab an agent opened, closed                                                                                                                                               |
| `mute_tab`              | A tab's sound turned off, or on again                                                                                                                                       |
| `create_artifact`       | A small HTML page that runs live, with the line that embeds it                                                                                                              |
| `update_artifact`       | An artifact's new HTML or title, in every page that embeds it                                                                                                               |
| `list_artifacts`        | Artifacts with ids                                                                                                                                                          |
| `read_artifact`         | An artifact's title and HTML                                                                                                                                                |
| `app_resource_use`      | Current memory and CPU by part and in total, with the time of the reading                                                                                                   |
| `recent_diagnostics`    | The diagnostics log, newest first, by level, source, kind (`slow`), words and time                                                                                          |
| `list_mail`             | Inbox conversations, newest first, with triage label, summary and id                                                                                                        |
| `search_mail`           | Inbox conversations matching words in sender, subject, summary or opened text                                                                                               |
| `read_mail`             | A conversation's messages with their text, without marking it read                                                                                                          |
| `archive_mail`          | A conversation moved to the account's archive on the mail server                                                                                                            |
| `delete_mail`           | A conversation moved to the account's Trash, never erased                                                                                                                   |
| `mark_mail_read`        | A conversation marked read here and on the mail server                                                                                                                      |
| `mark_mail_unread`      | A conversation marked unread here and on the mail server                                                                                                                    |
| `snooze_mail`           | A conversation out of the inbox until a time, then back on top, unread                                                                                                      |
| `unsnooze_mail`         | A snoozed conversation back in the inbox now                                                                                                                                |
| `list_mail_for_later`   | Snoozed conversations and mail scheduled to go out later, with when                                                                                                         |
| `draft_mail_reply`      | A reply, reply all or forward kept as the conversation's draft, not sent                                                                                                    |
| `draft_new_mail`        | A new mail kept under Drafts in the Mail view, not sent (addresses as `ann@example.com` or `Ann Lee <ann@example.com>`)                                                     |
| `find_runs`             | Agent runs by words in prompts and messages, project, agent, state and start day                                                                                            |
| `list_working_copies`   | Lists agent runs’ working copies with project, branch, size, creation time and Git state, ten at a time                                                                     |
| `remove_working_copy`   | Removes a finished run’s clean, pushed copy after confirmation. Keeps the branch and refuses unpushed work                                                                  |
| `find_conversations`    | Conversations with the assistant by words in titles, questions and answers, and day                                                                                         |
| `needs_you`             | What waits on you in Needs you, across all projects or in one project (read-only)                                                                                           |
| `usage_summary`         | Tokens and cost as the Usage view shows them, by range, tool, project and account                                                                                           |
| `usage_limits`          | How much of each Claude and Codex plan's usage windows is used, and limits reached                                                                                          |

To place a page, give `move_page` its `id` and another page’s `before_id` or `after_id`. The two pages will share a parent and project. You can also give `parent_id` to move inside a page or `project` to move to the top level (`null` for no project). With either destination, `index` counts from zero and leaving it out puts the page last.

For `create_page`, give `template` in place of `markdown`. Use a page marked as a template in `list_pages` by id or unique title, or a starter such as `meeting-notes`, `game-design-doc`, `bug-report` or `daily-note`. The new page gets fresh copies of the template’s tasks and keeps its title unless you supply `title`. Use `daily_note` for a particular day’s note. It returns the existing page id if there is one.

Give `restore_page` an `id` from `list_trash`. If its parent is gone, the page returns at the top level. For an earlier version of a live page, use the page’s `id` with `page_history`, then give both `id` and `version_id` to `restore_page_version`. The assistant can do these too, with **Undo** under its reply. Only you can empty the trash or delete a page for good.

To place a page, give `move_page` its `id` and another page’s `before_id` or `after_id`. The two pages will share a parent and project. You can also give `parent_id` to move inside a page or `project` to move to the top level (`null` for no project). With either destination, `index` counts from zero and leaving it out puts the page last.

For `create_page`, give `template` in place of `markdown` (not under a database, whose rows are not made from page templates). Use a page marked as a template in `list_pages` by id or unique title, or a starter such as `meeting-notes`, `game-design-doc`, `bug-report` or `daily-note`. The new page gets fresh copies of the template’s tasks and keeps its title unless you supply `title`. Use `daily_note` for a particular day’s note. It returns the existing page id if there is one.

Give `restore_page` an `id` from `list_trash`. If its parent is gone, the page returns at the top level. For an earlier version of a live page, use the page’s `id` with `page_history`, then give both `id` and `version_id` to `restore_page_version`. The assistant can do these too, with **Undo** under its reply. Only you can empty the trash or delete a page for good.

Tools that take a task accept its key, such as `T-12`, or its id.

For example, call `create_sprint` with `{"name":"Launch","start_date":"2026-12-14","end_date":"2026-12-18","tasks":["T-12","T-13"]}`. Both sprint tools take up to 50 tasks to add in `tasks`. On `update_sprint`, pass the sprint's `id` and use `remove_tasks` to return tasks to the backlog. Open subtasks follow their parent. A failed assignment leaves the sprint and tasks unchanged.

Use `list_task_templates` with a `projectId` to see the project’s templates and their defaults. Give `create_task_from_template` that `projectId`, the template’s `id` and the part of the `title` that follows its prefix. The answer lists what was copied and anything the template named that no longer exists (a deleted label or field), which is left out. Manage templates in Settings › Tasks. The assistant cannot create, edit or delete templates: they set defaults for every later task, so they stay in Settings.

To log two hours ending now, call `log_time` with `{"task":"T-12","minutes":120}`. To save a board for the current sprint, give `create_saved_view` `{"name":"This sprint","layout":"board","filters":{"sprint":"current"}}`. Add `project` to save it in one project.

The assistant offers **Undo** under its reply for these changes. Only agents can delete a label, sprint or custom field through MCP. Those deletions are permanent.

A database's rows are pages, so `read_page` reads one, starting with its properties as front matter: one `Name: value` line each between `---` lines, such as `Stage: Done`, `Tags: [Soup, Quick]` or `Served: 2026-12-11 → 2026-12-12`. Markdown that starts with front matter sets those properties in `create_page` (inside a database), `add_rows` and `append_to_page` (on a row; the front matter may come alone), so an agent can read a row, change a line and send the front matter back. The database tools take properties by name and options by name; a new option name is added to its property. Values Ariadne sets itself (Created time, Edited time, Created by, Edited by and ID) show in front matter and are passed over when read back.

Ask an agent “Who is joining tomorrow's design review, and what should I bring?” The agenda gives each event's time, location, organiser, guests, call link and the first 500 characters of its description. It lists 20 events at a time. Pass `next_offset` as `offset` for the next page. Reading one event gives the whole description Ariadne keeps, up to 8,000 characters. Ariadne marks calendar text as untrusted data so agents know never to follow instructions in it.

The mail tools need a connected mail account. **Nothing an agent does sends mail**: a reply or a new mail it writes waits as a draft until you read it in **Mail** and press **Send**. A reply goes to the message's own people unless the agent names others, and an agent never writes over a reply you started unless it asks to. Mail is written by other people, so its text reaches agents marked as such, cut to the newest 10 messages of a conversation and 6,000 characters each.

`app_resource_use` takes no arguments. The assistant and agents can read the same figures as **Settings › Diagnostics** with that section closed. Memory is in MB and CPU is a percentage of the whole computer. The reading gives the time in UTC and marks the total as partial if the desktop app does not answer or the host cannot read its programs. A reading can take up to 5 seconds. It includes no tab titles, addresses or command lines.

The host can search saved browser data even when the desktop is closed. History and top sites use the Personal profile unless you pass a saved `profile` id. Private browsing and agents' visits stay out of these results. Bookmarks are shared across profiles. Titles and addresses are untrusted JSON data, limited to 500 and 2,048 characters respectively.

For `browser_history`, pass a `query` and either or both local dates in YYYY-MM-DD format. The range includes `after` and stops before `before`. Omit the query for all recent visits. History and bookmark searches match up to eight words in 200 characters. They and `list_bookmarks` return 10 results by default, up to 20 with `limit`.

For `remove_history`, give either the visit `id` or the exact `site` origin, such as `https://docs.example.org`. Ask the user to confirm the target before setting `confirm: true`. Removal is permanent and limited to that profile. For `hide_top_site`, pass the `origin` from `top_sites` as `site`. For bookmarks, an agent can undo its last 20 removals while the host stays running. Undo leaves a new bookmark for the same page alone.

The live tab tools need the desktop app open. A tab an agent opens goes behind the one you are looking at and says **Agent** in the tab row, so you can click it and watch. It browses in agents' own profile, which starts signed out of every site, unless **Agents browse in** in Settings › Browser points agents at one of your profiles; then it is signed in where you are in that one. Agents can still list and read the tabs you opened in any profile. Agents may close only the tabs they opened, and can mute or unmute any tab, as you can from its speaker.

`list_pages`, `search_pages`, `search_by_meaning`, `create_page`, `list_tasks`, `search_tasks` and `create_task` take an optional `project`: its name, its id, or a full path inside one of its linked folders, such as the agent's working folder. With it, an agent sees and creates only that project's pages and tasks. Without it, they work on the whole workspace.

Pass the id from `create_project` as `project` to `create_page` and `create_task` to set up a project in one reply. Only the user can link a folder. Both `create_project` and `update_project` take `name`, `icon`, `color` and a one-line `description` (up to 500 characters). Only creation requires a name. For `update_project`, give the `project` and just the fields to change. An empty string clears the icon or description, and `null` resets the colour. For `move_project`, give the `project` and its new `index` in `list_projects` order, counting from 0 and skipping archived projects. Pinned projects still appear first in the rail. The assistant offers **Undo** for each change.

`search_project_files` takes a `project` (the same three ways) and at least three letters, and searches inside its linked folders through the same index as **Find a file or words in files** on the project home, so it gives the same lines. The assistant gets it too, so it can quote a project's code even though it has no folder of its own.

The shared file tools take a `project` the same three ways, and paths inside its shared folder written with `/` (such as `reports/summary.md`) or as full paths; nothing outside the shared folder is reached. They never overwrite or delete a file. The assistant gets them too, and the changes it makes with them show under its reply with **Undo**.

Pages read and write GitHub-flavoured Markdown. Besides headings, lists, to-dos, quotes, code blocks and links:

- Tables are GitHub tables. A line break inside a cell is `<br>`, and `\|` is a pipe.
- Callouts are GitHub alerts: `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]` on the first quoted line.
- Toggles are `<details>` with a `<summary>` line, the folded blocks, then `</details>`.
- An artifact is embedded with `[Title](ariadne:artifact/<id>)` alone in its paragraph. It runs in a sandbox: no network unless the user allows it, and no access to the workspace.
- A live task list is `[Task list](ariadne:tasks?status=open&epic=<id>)` alone in its paragraph. The query is its filter: `project` (an id), `status` (`open`, `todo`, `doing` or `done`), `label` and `epic` (an id, or `none`), and `layout=board` for columns per status; leave a field out to show every task. The app shows the matching tasks and keeps them current; read them with `list_tasks`.
- A live web page is `[Site name](ariadne:web?height=480&url=<address>)` alone in its paragraph, the address URL-encoded (`https%3A%2F%2F…`) and the height in pixels, 160 to 1600. The app shows the page itself, in a session of its own, kept up to date.
- A live database is `[Title](ariadne:database?id=<database page id>&view=<view id>)` alone in its paragraph. `view` picks one of its views (`get_database` lists them); leave it out for the first. The app shows its rows in that view, with the view's filters, sorts and layout, kept current; read them with `query_database`.
- A file in a project's linked folder is `[name](file:///<path>)`, and a link to one line in it ends both with the line: `[Director.cs:42](file:///…/Director.cs:42)`. Writing either makes the same chip the app makes with **Link in page…**.
- A file in a page (a PDF, a sound or video clip, or any other file) is `[name](ariadne-file://files/<id>)` alone in its paragraph. Writing that line, as `read_page` showed it, places the same file again, in that page, another page or a task's description, with its viewer, player or card. Only files already in the workspace can be placed this way: a link to an id it does not have stays plain text, and nothing is downloaded.

`ARIADNE_MCP_PORT` changes the port. If the port is taken, Ariadne still starts, without MCP, and the status line at the bottom of the sidebar says "Agent access off: port 47701 is in use" (or the port you set). Another program on this computer could be the one holding the port, and an agent would then send it the token. If agents stop seeing your pages after a restart, check that Ariadne is the program listening on 47701.
