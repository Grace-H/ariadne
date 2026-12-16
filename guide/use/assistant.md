# Assistant

The assistant answers questions about your whole workspace and changes projects, pages and tasks for you. Every change it makes is listed under its reply with **Undo**.

If Ariadne feels slow, ask “What’s using memory and CPU right now?” The assistant can check [Memory and CPU](/settings/ariadne#memory-and-cpu) and tell you which parts are using the most.

## Open it

- Press **Ctrl+J** on a page to open the assistant beside it. It says **Include the page "…"**, so you can ask about that page or what you selected.
- Choose **Assistant** in the sidebar, or **Full screen** in the panel, for the full view with your conversations. Ctrl+J takes you back.
- Type a question in **Ask about …** at the foot of the sidebar and press **Enter**: it opens the assistant on that question, with the project's instructions and memory (see [Ask about the project](/start/projects#ask-about-the-project)).
- To rewrite a passage right where it is, select it and press **Ctrl+Shift+J** instead: see [Rewrite with Ask AI](/use/pages#rewrite-with-ask-ai).

In a new conversation, choose a connection to set who answers. Use **Model** below the box to pick a specific model. Choose an example question to put it in the box, edit it and press **Enter** to send. If you already started typing, the example goes on a new line.

![A new Assistant conversation with a choice of connections and three example questions](/shots/assistant.png)

The full view lists your **Conversations**. Rename, delete or star one from its header; starred ones show in the sidebar's Favourites, and `[[` links to them from pages. Beside its title, a conversation shows how many tokens its answers took (every answer counts, an answer you asked again too) and what they would have cost at API prices; point at it to see them by type. A model with no known price shows **Unpriced**, and a local model **Local**.

## Code and tools in answers

In the side panel or the full view, press **Copy** above a code block. **Copied** means you can paste just that code, with its spacing and line breaks intact; after two seconds the button says **Copy** again. A block still being written has no Copy button until the answer is done.

Click **Used 4 tools** to see what the assistant did, or Tab to the line and press Enter. Do the same again to fold the list. Failed calls stay visible even when the list is folded. Answers from before this was added show Copy but no list of tools.

![An answer with its tools unfolded, a failed call beside it and a Copy button above a code block](/shots/assistant-code-tools.png)

## Set up a project

Try “Create a green project called Garden with a Planting plan page and a Buy seeds task.” The assistant can also rename a project, edit its description or goal, post a dated status update, read past updates, change its icon or tile colour, and move it up or down the project list. Only you can [link a folder](/start/projects#link-folders).

Under **Changed**, click the project name to open its home. Each change has its own **Undo**. To undo the whole setup, undo the tasks, pages and edits first. Undo can remove the project while it’s empty and unchanged.

## Conversations in a project

A conversation you start while a [project](/start/projects) is chosen belongs to that project, and stays in it when you switch. Its replies are told which project they are in, so "this project" means it, and they sign in as the project's [identity](/settings/ai#identities). A conversation in no project follows whichever project is chosen when you ask.

While a project is chosen, the list shows that project's conversations first, under its name, and every other conversation under **Other conversations**, with the name of the project each one is in. With **All projects** chosen, every conversation shows with its project's name.

To move a conversation, open it and press **Move to project** in its header, or choose **Move this conversation to another project** in Ctrl+K. Pick a project, or **No project**. A notice says where it went, with **Undo**. What was said so far stays as it was; later replies follow the new project. Deleting a project leaves its conversations in no project. Agents can do the same with the `move_conversation` tool, and `find_conversations` can keep to one project.

![The Assistant view with a project chosen: its conversations first, then Other conversations, each with its project](/shots/assistant-projects.png)

A reply in a project with [Instructions](/start/projects#instructions) or a [Memory page](/start/projects#memory), or while your [Memory](#memory) page has something on it, says under it what it followed: **Used: Instructions, Memory, Project memory**, followed by the repository files it was sent when the project [follows a repository's instructions](/start/projects#repository-instructions), such as `CLAUDE.md, AGENTS.md`. A file marked **(first part only)** didn't fit in full. Point at it or Tab to it to see how many characters the chat received. Point at a page name to see the version it got and how long it was; click it to open that page's **History** at that version, so you can check whether a rule was there when it answered.

## Find a past conversation

Press **Ctrl+F** in the full Assistant view or open **Conversations** in the side panel beside a page and press **Ctrl+F** there. Type in **Search conversations** to find conversations by words in their title, your questions and the answers. Each one found shows the line where your words matched, and opens with that message in the middle of the screen, glowing for a moment. Each word you type finds words that start with it, so `bow` finds **bowline**. Press **↓** to move from the box into the list, **Enter** in the box to open the first one found, and **Esc** to clear the search and see every conversation again. In the side panel, **Esc** returns focus to the list. Press **Esc** again to close the list. With the panel open, **Ctrl+F** inside a page still searches the page, not the conversations.

You can also find conversations from anywhere with **Ctrl+K** (type `chat:` to see only them): they open at the message that matched too. Ctrl+K's **Search conversations** opens the full view with the box ready. Agents, and the assistant itself, can look up past conversations the same way, with the `find_conversations` tool. Each conversation found names its project.

![The Assistant view with a search for “loop”, each conversation found with the line that matched](/shots/assistant-search.png)

## Saved questions

Press **Save as question** under a question you sent. Give it a name, edit the words and optionally pick a model. Only the question text is saved with it. Attachments and page context stay in the conversation.

In either question box, type **/** and part of the name. Use **↑** and **↓** to choose, then **Enter** or **Tab** to insert. **Esc** closes the list. If the prompt has a model, the box switches to it. Type at the `{cursor}` mark, or at the end if there isn't one. **Ctrl+Z** undoes the insertion. Press **Enter** again to send.

![The question box with two saved questions to choose from](/shots/assistant-prompts.png)

To run a saved question right away, open a page, select a passage if you like, press **Ctrl+K** and search for its name. Choose **Run question on this page**. The assistant starts a new conversation beside the page and sends the question without the `{cursor}` mark, along with the page and selection. Your draft stays in the box.

[Manage saved questions](/settings/ai#saved-questions) in Settings. Agents can read the list with `list_saved_questions` over MCP.

## Save an answer to a page

To keep an answer, press **Save to page** under it. Type to find a page by its title, or type a new name to make a page, then press **Enter** or click it. The page open behind the assistant, and the page you saved to last, come first. The answer goes at the end of the page, under a line **From** with a link back to the conversation. A notice says where it went, with **Undo**, which takes the answer out again (or moves a page it made to the trash). **Esc** closes the list without saving. From the keyboard, **Save the last answer to a page** in Ctrl+K opens the same list under the last answer.

You can also ask an agent to find an answer by a few words from it and save it to a new or existing page. The agent adds the answer at the end with a link back to the conversation.

## Ask and change

Ask “What is waiting on me?” for a summary of [Needs you](/use/needs-you) across your projects. Add “in this project” to narrow it down. Only you can answer a prompt or approve work.

Ask things like "What did I decide about the inventory system?" or "Add three tasks for the inventory epic". The assistant searches and reads your pages, shows the pages it read as links, and can create and edit pages, tasks and comments. Ask for a page inside another ("Add a page Packing list under Trip") and it puts it there; if two pages share that name, it asks which one you mean. Ask it to write something new, such as a story or a letter on a new page, and it starts writing straight away (it still reads your pages when the writing draws on them), then links to the page instead of repeating it. While Claude Code writes a long page you see it at once: the step reads **Writing “Title”… 420 words** and counts up, with the latest lines under it, until the page lands. Stop the reply meanwhile and no half page is left behind: the page only exists when the model has finished writing it. Codex, the other agents and local models don't send their words ahead, so with them you see the step but not the text. In a [database](/use/databases) it can add rows, change many rows' properties at once, and add, change or delete properties. In a project with a [shared folder](/start/projects#shared-files) it can list and read the files there (PDFs too), write a new text file such as a report or notes, make folders and rename files; it never writes over a file, and **Undo** takes back a file it wrote (unless you changed it since), a folder it made (while it is empty) or a name it gave. Click a file under **Changed** to open it. It can also read your [mail](/use/mail#the-assistant-and-agents), archive or delete conversations, mark them read or unread and write replies and new mail as drafts, which only you send. Under the reply, **Changed** lists each change; **Undo** puts back exactly what was there. That includes a task's custom properties and the link on the other side of a relation; a property you changed yourself since stays as you set it, and values you wrote into a column it retyped are kept. Undo of a column it added says no when you have filled it in. If someone wrote in a comment thread since, Undo says so instead of removing their words. Undo of a task or artifact it made says no once you worked on it (renamed it, added time, comments or subtasks, or revised the artifact), so nothing you added is lost; move the task to the Trash yourself instead.

Ask “What meetings do I have next week?” or “Who organised the review, and what's the call link?” The assistant can read events on the [calendars you show](/use/calendars) and check how long before meetings Ariadne notifies you.

Ask “What was that page about shaders I visited yesterday?” to search your [browser history](/use/browser#bookmarks-and-history). The assistant can also find a bookmark, list your top sites, remove a bookmark or hide a top site. Press **Undo** under the reply to put it back. Chat can’t permanently delete your history.

Ask “Move all 30 launch tasks to next Friday” to change up to 100 tasks together. Ariadne asks you first when more than 25 tasks change (choose **Change**). The reply lists what each task has now. Click **Undo** under the reply to put the whole group back. You can also ask the assistant to move tasks to a project or sprint, replace a description or add a note at the end without losing the existing text.

You can [plan tasks and track time](/use/tasks#plan-and-track-work-with-ai) here too. Ask to start or close a sprint, change labels and fields, save a task view, start or stop a timer, or log time on a task.

![A project conversation with the shared file Brief.txt attached; the reply wrote Summary.md in the shared folder and lists it under Changed with Undo](/shots/assistant-shared-files.png)

### Organise and recover pages

- Ask “Move Packing list just before Tickets and give it a suitcase icon.” You can also move a page inside another page or to the top level of a project.
- Ask “Start Trip planning from my Meeting notes template” or “Open today’s daily note.” The assistant links to the existing note if you already have one.
- Ask “Find Trip planning in the trash and restore it.” Its subpages come back too.
- Ask “Archive the Old drafts page” to take it and its subpages out of the tree without deleting them, “What is archived?” to list them, or “Unarchive Old drafts” to put it back. Ask “Peek at Trip planning” for its start, word count, who changed it and its counts without reading the whole page.
- To check an older draft, ask “Show me yesterday’s version of Trip planning.” If you ask to restore it, Ariadne saves your current text in [History](/use/pages#history) first.

Use **Undo** under the reply to take back a change. For a database row, you can undo the restored text and properties separately.

## Edit, retry or ask another model

When an answer misses, you don't have to start over.

- **Edit** under your last question puts it back in the question box, with what it carried. Change it and send: it replaces that question and its answer. You can also press **↑** in an empty question box, or choose **Edit your last question** in Ctrl+K. **Esc** or **Cancel** stops editing and puts back what you were typing.
- While you edit, the box lists what the answer changed in your workspace, such as a page it added to. Those changes stay when the answer goes, so press **Undo** on any you don't want before you send.
- If a reply breaks off, Ariadne keeps the words you received, even after you reopen the app. **Stopped before the end** tells you why. Choose **Retry** under the last answer to replace it with a fresh reply. If you stop a reply while it is changing something, Ariadne waits a moment for that change to finish, then lists it under **Changed** with **Undo**, and starts nothing new. If the change takes longer than a few seconds, the reply is saved without it; check the mail or page itself.
- **Retry** under the last answer asks the same question again with the same model. The **▾** beside it (**Ask another model**) lists every model, to ask the question of another one instead, such as Codex after Claude. What the earlier answer changed stays, and a note under Retry says so. The new answer is told those changes are done, so it doesn't repeat them, and they are listed under it as **Earlier answer changed**, each with its link and **Undo**. Undo one first if the new answer should make it again.
- The earlier answers stay. **‹** and **›** under the answer flip between them, with **1 of 2** and the model that gave each one. The answer you leave showing is the one the assistant reads when you ask a follow-up.

![An answer asked of three models, showing 3 of 3 with Retry and Ask another model](/shots/assistant-retry.png)

Only your last question can be edited, and only its answers asked again, so nothing later in the conversation was built on what they replace.

## Attach files, pictures and pages

Show the assistant what you mean instead of describing it:

- **Attach** under the question box (**Ctrl+U**) picks files from your computer. You can also drop files on the question box, or paste a screenshot into it.
- In the [Browser](/use/browser#ask-about-this-page), choose **Ask about this page** to attach a snapshot of the tab to your next question. The **Web** chip includes the title, address and up to 20,000 characters of the main text. If the page changes, choose the action again to refresh the snapshot. The text is saved with the chat, like the rest of your question: it stays in the conversation and in backups until you delete the conversation, so skip this on a page that shows private details you don't want kept. One question can carry up to three full snapshots, and only you can attach one, from the Browser; agents can't.
- Type **@** and a few words to attach a page, task or conversation. **↑** and **↓** move through the matches, **Enter** or **Tab** attaches one and **Esc** closes the list.
- In a conversation that belongs to a project, **@** also lists the files in the project's [shared folder](/start/projects#shared-files) whose names hold the words you typed, marked **File** with their place in the folder (such as _designs/brief.pdf_). Attaching one sends it as it is now, like a file you picked from your computer: the chip says **Adding…** for a moment, or why it can't go along.

![A question with a picture, a PDF, a text file and a page attached](/shots/assistant-attachments.png)

Each attachment shows as a chip above the question box until you send. Its **×** removes it, and so does **Backspace** in an empty box; **Undo** next to "Removed …" puts it back. **Send** waits while a file is still uploading.

- **Pictures** (PNG, JPEG, GIF, WebP) go to models that can see them: Claude, Codex and Gemini CLI. With another model, the chip says **Left out: this model can't see pictures**, and the rest of the question still goes. Large pictures are scaled down first.
- **PDFs** (up to 25 MB) and **text files** such as Markdown, CSV, JSON or code (up to 1 MB) are read as text. A very long one is cut, and the assistant is told so. A scanned PDF with no text, or one locked with a password, says **Left out: it could not be read** under your question.
- **Pages, tasks and conversations** go as they read when you send, and their chips link to them.

A question can carry up to 10 attachments, with pictures adding up to 15 MB. They stay with it in the conversation: click a file to open it with its app. Later questions in the same conversation send the earlier files and pictures again, so you can ask follow-ups about them. Attached files are kept with your workspace and go into [backups](/use/backups).

## Models

By default the assistant uses your Claude subscription through Claude Code (see [First start](/start/first-start#_3-connect-an-ai-tool)). The **Model** menu under the question box picks who answers. It lists models under the connection they run through, and shows the one you picked with it, such as **Claude Opus 5.5 · Claude Code**; you can [rename connections](/settings/ai#assistant-and-subscriptions). Inside a project, the menu lists the connections of the project's [identity](/settings/ai#identities), such as **Work Claude**, and replies sign in with them; outside a project it uses the default identity.

- **Claude Code**: its **Default model** or one of the models your Claude Code lists for your plan, such as **Claude Fable 5.2** or **Claude Opus 5.5**, on your Claude subscription. Choose **Claude Opus (1M)** or **Claude Sonnet (1M)** for a context window of one million tokens when your plan offers it. Until Claude Code can list your models, the menu offers both 1M choices alongside Opus 5.5, Fable 5.2, Sonnet 5.5 and Haiku 5.5. A connection you added (for example **Work Claude**) lists the models of its own sign-in, never another account's. When a tool can't list them for that sign-in, the connection's heading in the menu says **Models not checked**, and the models shown may not all be available to that account.
- **Codex**: its **Default model** or one of the models Codex lists, on your ChatGPT plan. Install [Codex](https://developers.openai.com/codex/cli) and run `codex login` once in a terminal, choosing **Sign in with ChatGPT**. The assistant gets only Ariadne's own tools through Codex: it can't run commands, change files on your computer or search the web, and it doesn't use other tools you added to Codex. Codex can still look at pictures on your computer when it's asked to.
- **Gemini CLI**: its **Default model** or one of the models Gemini CLI lists for your account (such as **Auto (Gemini 3)**), on your Google account. Older versions of Gemini CLI list none and use their own default. Install [Gemini CLI](https://geminicli.com) and run `gemini` once in a terminal, choosing **Sign in with Google**. The assistant gets only Ariadne's own tools through Gemini CLI: its own file, command and web search tools and the other tools you added to it are switched off, and if it still starts one of them, Ariadne stops the answer.
- **Copilot CLI**: its **Default model** or one of the models Copilot CLI lists for your plan (such as **Auto**, where Copilot picks, or **GPT-5.4 · Copilot CLI**), on your GitHub Copilot subscription. These are listed apart from the same models through Claude Code or Codex, since each counts against a different subscription. If Copilot CLI no longer offers the model a conversation uses, the reply says so; pick another model and ask again. Install [Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli) and run `copilot login` once in a terminal. The assistant gets only Ariadne's own tools through Copilot CLI: its own file, command and GitHub tools and your instruction files are left out. Ariadne turns off Copilot's own allow-all setting for each reply, and every change it makes shows under **Changed** with **Undo**.
- **Local model server**: a model from a server on your computer, set up in [Settings › AI](/settings/ai).

Each tool's list is read once and kept. It is read again a minute later if the tool couldn't say, and after **Settings › AI** sees you signed in or out, so a new plan's models show up the next time you open the assistant or a new run, without restarting Ariadne.

When the assistant opens, Ariadne checks each connection the same way **Settings › AI** does. A connection that isn't installed, isn't running or needs attention says so in its heading in the **Model** menu, such as **Codex · Not installed**, and pointing at one of its models shows what is wrong. You can still pick it. While the model you picked can't answer, a line under the question box says why, and **Fix in Settings** opens that connection in Settings, where its fix is.

### When a tool isn't signed in

If an answer stops because the tool isn't signed in, choose **Sign in** under the answer. It opens that tool's row in **Settings › AI › Assistant and subscriptions**.

- For **Claude Code** or **Codex**, press **Sign in** there and finish in your browser.
- For **Gemini CLI**, copy the command, run it in a terminal and choose **Sign in with Google**.
- For **Copilot CLI**, copy the command, run it in a terminal and sign in with GitHub. Then press **Test** in Settings to confirm it worked. This uses a little of your plan.

Other problems have their own buttons.

- **This account can't use Claude Code.** **Change account** opens the same place, to sign out and sign in with another account. **Retry** stays, to ask again once you have.
- **Fix in Settings** opens the tool's row if it would use an API key or another provider. Follow the instructions there to use your subscription. For an API key, **Retry** waits until the tool is ready; for another provider it stays, since Ariadne can't tell when that is fixed.
- **Your Claude plan does not cover this.** **Check your plan** opens your plan on claude.ai. **Retry** stays, to ask again once your plan covers it.

Until you've signed in, **Retry** is hidden, since asking again can't work yet. For Claude Code, Codex and Gemini CLI, Ariadne checks again when such an answer comes and when you come back to the window, so signing in from a terminal works too. Once it sees the tool signed in, the line says it is ready and **Retry** comes back. If the tool already said it was signed in when the answer failed (a sign-in that ran out, for example), the line keeps **Sign in** beside **Retry**. Claude Code's own message about the problem goes to the log in [Settings › Diagnostics](/settings/ariadne#diagnostics).

![An answer that stopped because Claude Code isn't signed in, with Sign in](/shots/assistant-sign-in.png)

### When a tool is out of usage

If an answer stops because its tool's plan is out of usage, a line under it says until when, such as **Claude Code is out until today 15:40**. **Ask Codex instead** asks the same question of the next tool in the **Model** menu that has room. **Retry today 15:40** asks again by itself once the plan is back, as long as Ariadne stays open; press it again to cancel.

Whichever you pick, the assistant reads and changes your pages and tasks the same way, and every change shows under **Changed** with **Undo**. A project can choose which model the assistant starts with; see [Projects](/start/projects#choose-a-project-s-ai-model). Each conversation remembers its model.

## Memory

Tell the assistant something to remember, such as "My games use Godot". Under the reply, **Save to memory** adds the fact to your **Memory** page, which every new conversation reads. Open it with **Memory** in the header and edit it like any page.

In a project's chat, the suggestion also asks where to keep it: **This project** saves it on the project's own [Memory page](/start/projects#memory), which only that project's chats and runs read, and **Everywhere** on yours. The likely one is picked; press the other to change it. Under a saved fact, **Open Memory** opens the page it went to, even if you later move the chat to another project. If the project was archived, or the chat left it, before you pressed **Save to memory**, nothing is saved and a message says so; choose **Everywhere** to save it to your own page. A project can also leave your own Memory page out of its chats and runs with **Use my Memory in this project**.

To keep part of an answer for the project, select it and press **Remember in project**; see [Memory](/start/projects#memory).

## Artifacts

Ask for a small tool, such as "Make me a damage calculator and put it in my design doc". The assistant makes an **artifact**: a little app that runs sandboxed in the chat and in pages. It starts **Offline**; **Allow web** lets it reach the internet and **Block web** turns that off. **Artifacts** in the header lists them, to rename or delete; `/artifact` puts one in another page.
