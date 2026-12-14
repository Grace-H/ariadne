# Tasks

**Settings › Tasks** holds two things: when done tasks are archived, and your task templates.

## Archive done tasks

Choose **Archive done tasks after**: **1 week**, **1 month** (the default), **3 months** or **Never**.

![Settings › Tasks with the archive setting and a Bug report template](/shots/settings-tasks.png)

Ariadne counts from when you marked each task Done. It checks when it starts, every hour and as soon as you change the setting. The first time you start Ariadne after this arrived, done tasks that are older than your setting are archived at once, so lists may be shorter than you remember: search with Ctrl+K to find them. A parent's count of done subtasks still includes archived ones. Choosing **Never** stops future archiving. Tasks already archived stay there.

### Restore an archived task

Press Ctrl+K, search for the title or key (such as T-12) and open the task. Choose **Restore archived task** to put it back in Done. It keeps its original completion date and stays in your lists until you reopen it and finish it again.

## Task templates

Under **Task templates**, choose a project and click **Add template**. Give the template a name you’ll recognise in the **Templates** menu, such as **Bug report**.

- **Title prefix** starts every task title. Include a trailing space if you want one after the prefix.
- **Description** accepts Markdown. Try headings for **Steps to reproduce** and **Expected result**.
- **Checklist** adds an unchecked box for each non-empty line after the description.
- Pick a **Status**, **Priority**, existing labels and values for the project’s custom fields. Add fields first with **Fields** in Tasks.

Click **Save template**, or press Esc to cancel. You can [make a task from it](/use/tasks#task-templates) right away. If a label or field a template uses was deleted later, the task is still made and leaves that part out.

**Edit** changes future tasks. **Duplicate** opens a copy you can rename and change before saving. To delete a template, press **Remove**, then **Remove?** to confirm. Existing tasks keep their values and checklists.
