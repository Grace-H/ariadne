# General

## Appearance

**Theme** picks **Light**, **Dark** or **Follow system**, which follows your operating system's light or dark mode. The whole window and the quick capture box change at once. In Light the sidebar is a soft tint beside a white page; in Dark it is a soft grey with the page a shade deeper, so what you are working on stands forward.

![Settings › Appearance with an installed page font](/shots/settings-appearance.png)

**Accent** is the colour of links, the focus ring, the current place and the main button in each view. **Monochrome**, the default, is near-black in Light and near-white in Dark; **Indigo**, **Blue**, **Violet**, **Orange** and **Rose** colour them instead. Each accent gets a lighter or darker shade where it needs one, so its text stays readable in both themes.

**Contrast** is **Standard** or **High**. High makes text, secondary text and lines stand out more from the background, which helps on a dim screen or in bright light.

Accent, contrast and page font change every open window and the quick capture box at once, and stay after you restart Ariadne. To switch from the keyboard, press Ctrl+K (Cmd+K on macOS) and type `accent` or `contrast`: **Switch accent to Indigo** and **Turn on high contrast** are there too.

**Text size** sets the body text of pages and task descriptions to **Small**, **Standard** or **Large**. Standard follows the page font. Press Ctrl+K and type `page text size` to switch.

You can ask the assistant or an agent to check or change your theme, accent, contrast, text size, page font or [meeting notifications](#notifications). Try “Switch to dark mode and make page text large.” Every window updates at once. Choose **Undo** under the assistant’s reply to take back one change. If you’ve since made a different choice for that setting, Ariadne keeps it.

**Page font** is the typeface of what you write: a page's title and text, and a task's description. **Sans**, the default, is Inter, the same typeface as the rest of Ariadne. **Serif** is Georgia, a classic reading face, a little larger. **Mono** is your computer's code font, where every letter takes the same width. **Installed** shows each font on your computer in its own typeface. Type part of a name in **Filter fonts**, move with ↑ and ↓, then press Enter to use that font in every window. Press Esc to leave the font unchanged. Choosing **Installed** again later goes back to the font you picked last. If you choose a font on one computer and open Ariadne on another that doesn't have it, pages show Inter until you install it. Press Ctrl+K and type `write pages` for **Write pages in Serif** and the others.

The greys behind everything are calm and warm in both themes. The interface uses the Inter typeface, which comes with Ariadne, so it looks the same on every computer.

Menus, the search box, dialogs and the assistant's panel fade in with a short, quiet movement, and buttons soften as you point at them. Nothing waits for it: you can type the moment a menu opens. If your operating system is set to reduce motion (on Windows, **Settings › Accessibility › Visual effects › Animation effects**), Ariadne turns all of it off.

## Background

By default, closing the last window keeps Ariadne running in the macOS menu bar, the Linux system tray or the Windows notification area. Task reminders, agent runs, mail and backups keep going. The first time you close the window, a notification says so; click it to come here.

Open the Ariadne icon’s menu (click on macOS, right-click on Windows or Linux). Choose **Open Ariadne** to return to your work, **New window** for a separate window or **Quit Ariadne** to stop the app. You can also use **Quick capture**, **Pause notifications** and **Settings** there. On Windows, clicking the icon opens Ariadne directly.

If Settings › General › Background says **No system tray detected** on Linux, closing the last window quits Ariadne and signing in always shows a window if **Open at login** is on. Enable StatusNotifierItem support in your desktop panel (on GNOME, install the [AppIndicator and KStatusNotifierItem Support](https://extensions.gnome.org/extension/615/appindicator-support/) extension), then restart Ariadne.

The icon shows what needs you without opening the window:

- A **red dot** means an agent run is waiting for your answer, or an update is ready. A **grey** icon means Ariadne's background service is restarting; it turns back by itself within a few seconds.
- **Point at the icon** for the same in one line, such as _Ariadne · Fix the login form needs you · next reminder 14:30_.
- The **icon’s menu** starts with that status: a line for each run that waits on you (**Fix the login form needs you**; click it to open the run), how many agent runs are working and when the next [task reminder](/use/tasks#reminders) comes, and **Restart to update to build 250** when an update is ready. Nothing downloads until you click it.
- **Pause notifications** holds every notification back for **1 hour**, **until tomorrow 08:00** or **until I turn them back on**. What comes meanwhile shows when the pause ends. While paused, the menu says until when and offers **Resume notifications**. The same choice is in [Notifications](#notifications).
- Windows 11 puts new icons in the hidden area at first, behind the **^** arrow. To keep Ariadne's icon next to the clock, drag it onto the taskbar, or turn it on in Windows **Settings › Personalization › Taskbar › Other system tray icons**.

**When I close the window** picks what closing the last window does: **Keep running in the background** (**Keep running in the tray** on Windows, the default) or **Quit Ariadne**. On macOS, **Quit Ariadne** keeps the usual Mac behaviour: closing the last window leaves Ariadne in the Dock with no window, and its Dock icon opens a new one; press **Cmd+Q** to quit it. Elsewhere it quits. Closing one of several windows always just closes that one.

To quit for real, choose **Quit Ariadne** in the icon's menu or the app menu (☰), press **Ctrl+Q** (**Cmd+Q** on macOS), or press Ctrl+K and type `quit`. If agent runs are still working, Ariadne asks first: **Keep running in the tray** (**Don’t quit** while a window is open) stays as you were, **Quit anyway** stops them, and you can resume them later from Agent runs. Ctrl+K › **Close to the tray** (Cmd+K › **Close to the menu bar** on macOS) hides every window at once.

### Open at login

In the installed Mac or Linux app, turn on **Open at login** to start Ariadne when you sign in. It starts without a window by default. Untick **Start in the menu bar, without a window** on macOS or **Start in the tray, without a window** on Linux to see your window at login. You can also search for **Open at login** in the command palette.

If macOS asks for approval, allow Ariadne in **System Settings › General › Login Items**. On Linux, your desktop needs to support XDG autostart.

### Start with Windows

**Start Ariadne when I sign in to Windows** (off until you turn it on) has Windows start Ariadne each time you sign in, so reminders, scheduled agent runs and mail are going before you open it. With **Start in the tray, without a window** (on by default), it starts quietly in the notification area: click its icon, or press the quick capture shortcut, when you need it. Turn that off to have its window open at sign-in instead. Ctrl+K › **Turn on Start with Windows** and **Turn off Start with Windows** do the same as the first setting.

Windows lists Ariadne in its own **Settings › Apps › Startup** too. If you turn it off there (or in Task Manager), Ariadne says so under the setting, with an **Open Startup apps** button to turn it back on; Ariadne never turns it on again by itself. If you move or reinstall Ariadne in another folder, the next start points Windows at the new copy. Uninstalling Ariadne takes it out of the startup apps.

After an update, Ariadne comes back the way it was: in the tray if no window was open when it updated, with its window otherwise. The same holds when a new build fails to start and Ariadne goes back to the one you had; a notification then says so, and clicking it opens Settings › Updates.

**Right now** says since when Ariadne has been running, how many agent runs are working and about how much memory Ariadne uses, with a **Quit Ariadne** button.

While the window is closed, Ariadne keeps it ready for about ten minutes, so it comes back at once. After that it lets the window go to save memory, keeping your place, and opening it again takes a second. A tab that is playing sound keeps it until the sound stops. Signing out of Windows or shutting down quits Ariadne without asking.

![Settings › Background](/shots/settings-background.png)

## Notifications

**Notify me when an agent run needs me or finishes, for task reminders and before meetings** turns on desktop notifications for [agent runs](/use/agent-runs#notifications) that ask for permission or end while you are in another view, for [task reminders](/use/tasks#reminders) when they come due, and [before meetings](/use/calendars#before-a-meeting). Turned off, reminders and meetings still pass their time, without a notification.

**Pause notifications** holds every notification back for a while: **For 1 hour**, **Until tomorrow 08:00** (**Until 08:00** before 8 in the morning) or **Until I turn them back on**. Notifications that come meanwhile show when the pause ends, except a meeting's once it has started, and a run's once it is back at work. **Off** ends the pause at once. A pause holds after a restart. The tray icon's menu has the same choices, and Ctrl+K has **Pause notifications for 1 hour**, **Pause notifications until 08:00**, **Pause notifications until I turn them back on** and **Resume notifications**.

**Notify before meetings** picks how long before each meeting in your calendars its notification comes: **1**, **5** (the default), **10** or **15 minutes before**, or **Off**. Every window follows the choice at once. Set exceptions under [Settings › Calendars](/settings/apps#calendars).

![Settings › Notifications with Notify before meetings](/shots/settings-notifications.png)

## Quick capture

**Open quick capture** opens the [quick capture](/use/home#quick-capture) box. The shortcut that opens it from any app is **Alt+Shift+Space** (Control+Shift+Space on macOS, with the ⌃ key, not ⌘) until you change it:

- **Change**, then press the new shortcut with Ctrl, Alt or the Windows key held. Escape cancels.
- **Turn off** removes the shortcut; **Set one** adds one again.

If another app already uses the shortcut you pick, Ariadne says so and keeps the old one.

## Keyboard shortcuts

Shows the same sheet as **Ctrl+/**: every shortcut, by area. **Change** on the quick capture line brings you back to Quick capture. See [Keyboard shortcuts](/reference/shortcuts).

## Projects

Every setting of a project is here, one project at a time. Pick the project at the top under **Project**; archived projects are listed last, marked _(archived)_. Settings opens on the project you are working in. To get here on a project, right-click its tile in the rail and choose **Edit project…**, choose **Edit project** on its [home](/start/projects#project-home), choose **Settings** next to it in Projects (**+** in the rail), or press Ctrl+K and type `project settings`.

![Settings › Projects on Ember Run, with its name, description, tile and folders](/shots/settings-projects.png)

- **Name and tile**: the project's **Name** and an optional one-line **Description** that agents see when they list projects (Enter or leaving the field saves it, Escape puts it back), its **Icon** (click the tile to pick an emoji, or **Remove icon** for its first letter) and its **Tile colour** in the rail. See [Give a project an icon and a colour](/start/projects#give-a-project-an-icon-and-a-colour).
- **Sidebar**: **Parts of the sidebar** shows, hides, moves (↑ ↓) or takes out (✕) Agents, Code, Favourites, Pages and what is pinned there, **Add to sidebar** adds one (a page, a database, a task view, a link or a search that lists what it finds, with **Edit…** to change a search), and **Reset the sidebar to** a kind replaces them with what a Software, Game, Board game, Writing, Research or Empty project starts with (every change has **Undo** in its notice); **Width of the sidebar** sets how wide the sidebar is while this project is chosen, between 200 and 400 pixels, and **Use the usual width** takes it back (dragging the sidebar's edge does the same); **Show words under the icons** draws the sidebar's row of views as tiles with their names, which wrap onto more rows, instead of icons alone; **Reset the order** puts the views back in their usual order. See [Arrange the sidebar's views](/start/projects#arrange-the-sidebar-s-views), [Resize the sidebar](/start/projects#resize-the-sidebar) and [Choose the parts of a project's sidebar](/start/projects#choose-the-parts-of-a-project-s-sidebar).
- **Folders**: the folders on your computer the project links, where its agent runs work. **Link folder…** adds one; **Unlink** removes one, with **Undo** in the notice. A folder that isn't on this computer is marked **Folder not found**, with **Find it…** to point the link at where it is now and, for a repository Ariadne cloned, **Clone again…** (see [A folder that went missing](/start/projects#a-folder-that-went-missing)). **Add repository…** clones a repository from its address, or one picked from the GitHub account's list, into a new folder as the project's identity and links it; while it clones, and after it failed, it shows here with its progress, **Cancel**, its fix and **Dismiss** (a clone that Ariadne stopped, by a quit, a crash or an update, is removed at the next start and shows with **Clone again**), and a cloned folder says where it came from and its default branch. See [Link folders](/start/projects#link-folders) and [Clone a repository](/start/projects#clone-a-repository).
- **Task statuses**: the statuses this project's tasks can be in. A project starts with **To do**, **Doing** and **Done**; **Customise statuses** makes them its own. They sit in five groups that say what a status means: **Backlog** and **Unstarted** count as not started, **Started** as in progress, and **Completed** and **Cancelled** as done (done tasks leave Overdue and Today, and a repeating task makes its next one when it reaches one of them). **Add…** under a group makes a status, the name box renames it, the colour menu recolours it, and **↑** and **↓** reorder it within its group. **Remove** asks which status its tasks go to, and **Undo** in the notice brings it back with its tasks. A project keeps at least one Unstarted, Started and Completed status, at most 30 in all. The list, board, table, the status menu (**S**), the bulk bar and filters all use them, and the assistant and agents can read and set them too.

  ![A project's task statuses in Settings, in five groups](/shots/settings-task-statuses.png)

- **Repositories**: each repository the project's linked folders are in, with its branch, its default branch, how far behind or ahead of its remote it is, and how many files have changes you haven't committed. **Fetch** brings in the remote's news as the project's identity without changing your files. **New branches start from** says whether queued runs and schedules branch from **The default branch** (the first choice) or **The checked-out branch**. Each repository also has a **Setup command**, with **Use it** for the one its lock file suggests and **Run setup** to try it, and **Copy into run copies**, the ignored files such as `.env` that new copies of it get. See [See a repository's state](/start/projects#see-a-repository-s-state) and [Set up each copy](/start/projects#set-up-each-copy).
- **Repository instructions**: each repository of the project's linked folders, with its own instruction files (`CLAUDE.md`, `AGENTS.md` and the files they import). Tick **Follow in chats** to have chats in the project follow them; **Save as AGENTS.md…** writes the project's Instructions page into the repository's `AGENTS.md`; **Use the repository's file only** stops sending the Instructions page. See [Repository instructions](/start/projects#repository-instructions).
- **Memory**: **Use my Memory in this project**, whether the project's chats and runs also get your own Memory page beside the project's, and how much the project's Memory page holds. See [Memory](/start/projects#memory).
- **Shared files**: the folder you and every agent in the project read and write. **Make a shared folder** makes one in _Documents › Ariadne_, **Choose a folder…** shares one you have; once there is one, **Open folder**, **Change…** and **Stop sharing** (the folder and its files stay), and **Search inside shared files**, on at first, so search finds words inside its text files. A folder that isn't there any more says **Folder not found**, with **Make it again** and **Find it…**. See [Shared files](/start/projects#shared-files).
- **AI and identity**: the **AI model** the assistant and Mail start with in the project, and the **Identity** its runs and replies sign in as. See [Choose a project's AI model](/start/projects#choose-a-project-s-ai-model) and [Choose who a project works as](/start/projects#choose-who-a-project-works-as).
- **Agents and runs**: what new runs, [schedules](/use/agent-runs#schedules) and runs started from a task begin with in the project. **Default agent** picks Claude Code, Codex or another agent (each signs in as the project's identity), and with one picked **Model**, **Permissions** and **Add new runs to the queue** set the rest; with **None** the form starts from what you used last, as before. Each of them can still be changed for one run. See [Choose a project's agents](/start/projects#choose-a-project-s-agents).
- **Cloud runs**: whether the project may send Claude Code runs to claude.ai and Codex runs to Codex Cloud, each with its own tick, since they send your work to different companies. A cloud run's prompt, the project's GitHub repository and the run's conversation go to Anthropic (Claude Code) or OpenAI (Codex) and are kept there. A project asks the first time you start a [cloud run](/use/agent-runs#run-in-the-cloud) with that agent; untick it to stop. Under each agent's tick, the project's **Instructions** and its **Memory** pages (yours and the project's) each have a tick that says whether that agent's cloud runs are told it; they are sent only when ticked, and the first cloud run asks when you have not chosen yet.
- **Archive or delete**: **Archive project** takes a finished project out of the rail, the lists, Home and search, with **Undo** in the notice; on an archived project it reads **Restore project**. **Duplicate project** makes a new project with this one’s instructions, settings and agents, and no memory or files. **Delete project** asks first, and what to do with the project’s shared folder (**Keep the folder** or **Move to trash**); its pages and tasks stay, in no project, and its folders are only unlinked. It removes the project’s [run working copies](/settings/ai#working-copies) and loses uncommitted changes in them. Use **Keep branch** on any work you want to save first.

Changes show at once in the rail, the project's home and every other window. While Ariadne's background service is restarting, the fields are greyed out and say so.
