# Backups and restore

Ariadne can copy your whole workspace to a folder every day, such as a folder on a NAS or a synced drive.

## Turn on backups

1. Open **Settings › Data › Backups**.
2. Choose **Choose folder…** and pick a folder. Nothing is written yet: the folder's backups show in the list, so you can also use this to restore from them. The folder may not hold a project's shared folder, or be inside one, because every backup would then hold the earlier ones; Ariadne says so and asks for another folder. The same goes for sharing a folder that holds or is inside the backup folder.
3. Under **Encrypt backups** and **Shared files**, choose what the first backup should hold. A backup in a synced folder can't be taken back once it has synced, so this comes first.
4. Choose **Start backing up**. Ariadne makes the first backup at once, named `ariadne-<date>.sqlite` (`.sqlite.enc` when encrypted).

Choosing a different folder later asks for **Start backing up** again. After that it makes one backup a day while it runs, and keeps the newest seven. **Back up now** makes one straight away. Each backup is a complete copy of your workspace, attachments, browser bookmarks and history included, taken while you keep working. Left out are your [calendar links](/use/calendars), because each link reads a calendar for anyone who has it, and what the app keeps in its own folder: window and view settings, open browser tabs, browser sign-ins and your mail sign-in. [Where your data lives](/reference/data) lists what is kept where.

## Shared files

Each backup also holds every project's shared files: the files in the project's shared folder, which you and its agents use. Under **Shared files**, a line says what the last backup holds, for example "The last backup holds the workspace and 2 shared folders: 24 files, 12 MB". It also says when a project's shared folder was not found (a drive that was not connected), or when some files could not be read (open in another app, or not allowed), since those are not in that backup.

![Backups in Settings, with Shared files saying what the last backup holds](/shots/settings-backups-shared-files.png)

Shared files are in the backup file itself, so an encrypted backup encrypts them too. Each day's backup holds a full copy of them, so large shared folders make every backup larger. Shortcuts and links inside a shared folder are not followed, and a backup takes at most 100,000 files. The backup folder itself is never part of a backup, even if it ends up inside a shared folder some other way.

To leave shared files out, switch off **Back up shared files**. Backups from then on hold the workspace only; those already made keep their files.

## Encrypt backups with a passphrase

A backup is a plain file: anyone who can open the backup folder, on a NAS or in a cloud drive, can read your whole workspace. A passphrase keeps them private.

1. In **Settings › Data › Backups**, under **Encrypt backups**, choose **Encrypt backups…**.
2. Type a passphrase of at least eight characters twice and choose **Encrypt backups**. Ariadne makes today's backup again, encrypted, named `ariadne-<date>.sqlite.enc`.

From then on every backup is encrypted. The backups from before stay as they were until they drop out of the newest seven.

**Keep the passphrase safe.** If you forget it, no encrypted backup can be restored, and nobody can recover it for you. Keep it in a password manager. Encryption is off unless you turn it on, so that backups always restore.

Ariadne keeps the passphrase on this computer, encrypted by your operating system, never in the workspace or a backup. **Change passphrase…** sets a new one for new backups; older backups still need the one they were made with. **Stop encrypting** (press it twice) makes new backups plain files again.

If this computer loses the passphrase, Ariadne still knows that backups are encrypted but cannot make them. It then makes no backups, and the Backups section asks you to **Enter passphrase…**.

## Restore a backup

1. In **Settings › Data › Backups**, pick a backup in the list and choose **Restore…**, then **Restore**. Encrypted backups say "(encrypted)" in the list.
2. The window reloads after a moment with the workspace as it was in that backup.

While the restore runs, which can take a few minutes for a large backup with many shared files, Ariadne's windows can't save changes: anything typed then would be lost with the data being replaced, so they say so instead. Only one restore runs at a time: another one is refused until it is done. If the app loses track of the restore (it took very long, or the connection dropped as Ariadne restarted), it checks with the restarted workspace and reloads the windows if the restore went through, or says it did not finish.

### Mail and schedules after a restore

A backup brings back scheduled mail and [schedules](/use/agent-runs#schedules) as they were when it was made, so some of them may already have gone out or run since. So that nothing happens twice by itself, a restore holds:

- scheduled mail that was due by the time of the restore, and scheduled mail that was sent or cancelled after the backup was made (all of it when the workspace being replaced had none scheduled). It stays under **Scheduled** in [Mail](/use/mail#send-later) as not sent, saying a backup was restored. Look in **Sent**, then choose **Send now**, **Edit** or **Cancel**.
- schedules whose time had come by the time of the restore. They are paused, saying why. **Resume** starts the next run at its next time.

Scheduled mail and schedules that were not due yet keep their time. Afterwards, the Backups section says which backup was restored, when, and how many mails and schedules it held.

Your mail password or Microsoft sign-in is kept on this computer, not in the backup, and only for the mail account you signed in with. If the restored workspace holds a different mail account, or the same address on other servers, Ariadne does not send it the saved sign-in: [Mail](/use/mail) asks you to sign in again. A restore of the same account reconnects by itself. After updating to this version you sign in to mail once more, because sign-ins saved earlier are not tied to an account.

An encrypted backup opens with the passphrase on this computer. When this computer has none, or the backup was made with an older one, the dialog asks for **Passphrase of this backup**. A wrong passphrase is refused and nothing changes. On a computer that had no passphrase, the one you typed is kept, so the restored workspace goes on making encrypted backups. If this computer cannot keep it (no secure storage, or saving failed), the restored workspace still counts as encrypted: Backups says it is locked, makes no plain backups, and asks you to **Enter passphrase…** or **Stop encrypting**. Restoring an encrypted backup never turns encryption off by itself; only **Stop encrypting** does.

Shared files in the backup go back into each project's shared folder. A file that is there now and differs from the backup is moved aside first, into a `files-<date>` folder in `before-restore` (see below), so nothing you changed since is lost; files the backup does not have stay where they are, even one that is named like a file Ariadne is putting back (for example `.notes.md.restoring`). A shared folder whose place is not on this computer, after a restore on a new one, is made again in `Documents/Ariadne`. After the restart the Backups section says how many shared files came back.

Your calendars keep the links they have now. A calendar that is only in the backup, for example after a restore on a new computer, comes back with its name, colour and last events, and asks for its link: see [Paste a link again](/use/calendars#paste-a-link-again).

Ariadne keeps the data from just before the restore in `.ariadne/before-restore/` in your home folder, so a restore can be undone by hand. Ariadne does not restore while agents are at work, since that would cut them off.

## Copies from before a restore

Each copy in `before-restore` is a whole workspace, so a few restores can take a lot of space. The shared files a restore replaced are kept there too, in a `files-<date>` folder. Ariadne keeps the copies and files from the last three restores and deletes older ones the next time it starts. The copy from the restore you just made is never deleted.

**Settings › Data › Backups** shows how many copies there are and how much space they take. **Show copies** opens the folder.

## After an update that failed

A new build sometimes changes how your workspace is stored, and the build before it can't read the changed workspace. So just before a new build makes such a change, Ariadne keeps a copy of your workspace for a day, in `.ariadne/before-update`. Like the workspace itself, it is not encrypted, even when your backups are. Restoring a backup deletes it.

If that build then fails to start and Ariadne goes back to the build you had, your workspace goes back to that copy too. Anything you did on the new build while it was being tried is kept: **Settings › Data › Backups** says _Restored from the copy made before the update to build N_, and **Show copies** opens the folder with the workspace as the new build left it. Scheduled mail and schedules are held as after any restore, so nothing goes out twice.

An older build never opens a workspace that a newer build changed without such a copy. Instead, the [status icon](/start/first-start#see-the-app-s-status) on the rail shows **Reconnecting**, saying your workspace was last opened by a newer version of Ariadne. Update Ariadne in **Settings › Ariadne › Updates** to open it again.
