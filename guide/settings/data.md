# Data

## Backups

Daily copies of your workspace and your projects' shared files in a folder you choose, and restoring one of them. Calendar links stay out of backups.

- **Choose folder…** picks the folder and shows the backups in it. It writes nothing yet, and refuses a folder that holds or is inside a project's shared folder. The line under it says when the last backup was made.
- **Start backing up** appears after you choose a folder. Set **Encrypt backups…** and **Back up shared files** first, then choose it: that makes the first backup.
- **Back up now** makes one straight away, once backing up has started.
- **Back up shared files** is on at first: each backup holds every project's shared folder too, and a line says what the last one holds (how many folders and files, how large, and any folder that was not found). Switch it off to back up the workspace alone. After a restore, a line says how many shared files came back.
- **Encrypt backups…** encrypts new backups with a passphrase you choose. Once on, **Change passphrase…** sets a new one and **Stop encrypting** (press twice) turns it off. Without the passphrase no encrypted backup can be restored: see [Encrypt backups with a passphrase](/use/backups#encrypt-backups-with-a-passphrase).
- **Backup to restore** lists the backups kept (the newest seven). Pick one and choose **Restore…** to put your workspace back as it was then.
- After a restore, a line says how many copies from before a restore are kept (the last three) and how much space they take. **Show copies** opens their folder.
- After a restore, a line says which backup was restored, when, and how many scheduled mails and schedules it held for you to look at so they don't go out twice: see [Mail and schedules after a restore](/use/backups#mail-and-schedules-after-a-restore).
- After an update that failed put your workspace back, the same lines show, even before you choose a folder: see [After an update that failed](/use/backups#after-an-update-that-failed).

See [Backups and restore](/use/backups) for the details, and [Where your data lives](/reference/data) for what is stored where.

## Folder search

Ariadne reads the text files in your projects' linked folders, so a project's search finds words inside them, not only file names. What it keeps (the index) stays on this computer, outside your backups, and can always be made again.

- **Search inside new linked folders** is on at first. Switch it off and folders you link from then on are not read until you switch them on below. Folders already linked keep their own switch.
- **Linked folders** lists each folder once, with where it is and the projects that link it. Its switch turns searching inside it on or off; off deletes its index straight away, so its lines stop showing in searches. A folder linked to two projects has one switch for both. A project's shared folder follows that project's own **Search inside shared files** switch, even when another project uses the same folder; a folder that is both linked and shared is read once.
- Under each folder: how many files were read and the space the index takes, or "Reading files: 400 of 1,000" while it is being read. Ariadne starts reading a few seconds after it opens, and reads in the background at a low priority, so the rest of the app stays quick while a large folder is read the first time. **Left out** counts files that are not searched inside: too large (over 1 MB for text or 25 MB for PDFs), binary (including unreadable PDFs) or not UTF-8.
  A folder with more than 200,000 files is only read in part: its line says "the folder has more than search reads", and files that were read before stay searchable. Changing a `.gitignore` in a linked folder makes Ariadne read the folder again soon, so files it now ignores stop showing in searches.
- **Read again** deletes the folder's index and reads the whole folder from the start. Use it if a search misses something you know is there.
- **Left out of search**, under each folder, lists what search leaves out of it, both when you search file names and inside files. Files left out are also taken out of the index.
  - **Generated folders** that Ariadne found for a project inside the folder, such as `Games/Ember Run/Library` for a Unity project, each with the kind of project it was found for. Tick one to search it after all; untick it to leave it out again.
  - Your own folders and patterns, one per line, written the way a `.gitignore` file writes them: `Assets/ThirdParty/` for a folder, `*.meta` for every file ending in `.meta`. Case doesn't matter, and a rule can hold at most four `*`. **Remove** searches it again. Type a new one in the field and choose **Leave out** (or press Enter). **Leave out of search** on a folder in a project's [Files](/start/projects#files) adds that folder here.
  - A folder linked to two projects leaves out the same things in both.

## Sample content

A small demo project to explore Ariadne with; see [Explore with sample content](/start/first-start#explore-with-sample-content).

- **Explore with sample content** adds it and opens its **Start here** page.
- Once it is there, **Open sample content** opens that page again, and **Remove sample content** deletes everything the sample added, for good. Press it a second time to confirm. Your own pages and tasks stay.
