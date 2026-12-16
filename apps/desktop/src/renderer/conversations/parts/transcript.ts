import {
  answerGroups,
  earlierChanges,
  shownAnswer,
  type AnswerGroup,
  type ConversationMessage,
  type ConversationRef,
} from '@ariadne/contracts';
import { button, el, keepingFocus } from '../../dom.ts';
import { editPrompt } from './prompt-dialog.ts';
import type { PromptLibrary } from '../prompt-library.ts';
import { holdWhilePressed } from '../../press-guard.ts';
import { didAction } from '../../tips/actions.ts';
import type {
  LiveReply,
  OpenConversation,
} from '../state/conversation-state.ts';
import {
  memorySuggestions,
  type MemoryRowOptions,
} from './memory-suggestions.ts';
import {
  keepingChangeFocus,
  replyChanges,
  type ReplyChangesOptions,
} from './reply-changes.ts';
import { toolHistory } from './tool-history.ts';
import { itemLink, richText, type OpenLink } from './rich-text.ts';
import {
  answerBar,
  createRetryControls,
  type AnswerActions,
  type RetryControls,
} from './answer-bar.ts';
import type { SaveToPage } from './save-to-page.ts';
import { answerOut } from './answer-out.ts';
import {
  answerError,
  retryWaits,
  type ProblemChecks,
  type SignInProblemOptions,
} from './sign-in-problem.ts';
import { sentAttachments } from './sent-attachments.ts';
import {
  usedFiles,
  usedLinks,
  type OpenVersion,
} from '../../project-instructions/told-text.ts';

/** How long a message a search opened at glows, as in conversations.css. */
const FOUND_MS = 1600;

/** What the transcript shows besides the messages. */
interface TranscriptState {
  /** The conversation is answering: the reply on its way shows last. */
  answering: boolean;
  /** The question being edited in the box, which sending replaces. */
  editing: number | undefined;
}

export interface Transcript {
  readonly element: HTMLElement;
  /** Draws the open conversation's messages and the reply on its way. */
  render(open: OpenConversation | undefined, state: TranscriptState): void;
  /** Draws only the reply on its way, as text streams in. */
  renderLive(open: OpenConversation): void;
  /**
   * Scrolls to message `id`, marks it a moment and puts the keyboard on
   * it; false while it is not drawn.
   */
  reveal(id: number): boolean;
}

/** A line of links to the items a message is about or read. */
function refs(
  label: string,
  items: ConversationRef[],
  open: OpenLink,
): HTMLElement[] {
  if (items.length === 0) return [];
  const links = items.flatMap((ref, index) => [
    ...(index > 0 ? [', '] : []),
    itemLink(ref.title, ref, open),
  ]);
  return [
    el(
      'p',
      { className: 'chat-refs' },
      el('span', { className: 'chat-refs-label', textContent: label }),
      ' ',
      ...links,
    ),
  ];
}

type TranscriptOptions = ReplyChangesOptions &
  MemoryRowOptions &
  AnswerActions &
  SignInProblemOptions & {
    intro: HTMLElement;
    copyText(text: string): Promise<void>;
    prompts: PromptLibrary;
    /** Save to page under answers; left out, answers have none. */
    saveTo?: SaveToPage | undefined;
    /** Opens an attached file with the computer's own app. */
    openFile(file: { id: string; name: string }): void;
    /** Puts the last question back in the box to change it. */
    edit(question: ConversationMessage): void;
    /** Opens a page the reply was told at that version; left out, no Used line. */
    openVersion?: OpenVersion | undefined;
    /** Checks the connections when a sign-in problem shown waits on one. */
    problemChecks?: ProblemChecks | undefined;
  };

/**
 * Under an answer: its bar (flips, Save to page, Retry under the last),
 * and, under the last while nothing answers, a line when its tool's plan
 * is out, to ask another tool or again at the reset (#1053).
 */
function answerEnd(
  answers: ConversationMessage[],
  answer: ConversationMessage,
  options: TranscriptOptions,
  /** `coming`: its answer is on its way, so it may still change. */
  { retry, coming }: { retry: RetryControls | undefined; coming: boolean },
): HTMLElement[] {
  return [
    ...answerBar(answers, answer, options, {
      retry,
      save: coming ? undefined : saveButton(answer, options),
    }),
    ...(retry ? answerOut(answer, options) : []),
  ];
}

/** A question, with Edit when it is the last one and nothing answers. */
function questionItem(
  message: ConversationMessage,
  editable: boolean,
  options: TranscriptOptions,
): HTMLLIElement {
  const { open } = options;
  return messageItem(
    message,
    'chat-question',
    el('div', { className: 'chat-text', textContent: message.text }),
    ...sentAttachments(message.attachments, options),
    // The page it was asked beside, titled as it was then.
    ...refs('About', message.reads, open),
    questionActions(message, options, editable),
  );
}

/** A message's row, which a search can find by its id. */
function messageItem(
  message: ConversationMessage,
  kind: 'chat-question' | 'chat-answer',
  ...children: (Node | string)[]
): HTMLLIElement {
  const item = el('li', { className: `chat-message ${kind}` }, ...children);
  item.dataset['messageId'] = String(message.id);
  // A redraw keeps the keyboard on a message a search took it to.
  item.dataset['focusKey'] = `message-${String(message.id)}`;
  return item;
}

function questionActions(
  message: ConversationMessage,
  options: TranscriptOptions,
  editable: boolean,
): HTMLElement {
  const save = button(
    'Save as question',
    () => editPrompt(options.prompts, save, message.text),
    { className: 'quiet small' },
  );
  save.dataset.focusKey = `prompt-${message.id}`;
  const bar = el('div', { className: 'chat-question-bar' }, save);
  if (!editable) return bar;
  const pressed = () => {
    didAction('question-edit-button-used');
    options.edit(message);
  };
  const edit = button('Edit', pressed, {
    className: 'quiet small',
    title: 'Edit your question (↑ in an empty question box)',
  });
  edit.dataset['focusKey'] = 'edit';
  bar.append(edit);
  return bar;
}

/** An answer: its text, what it read and changed, and what it suggested. */
function answerItem(
  message: ConversationMessage,
  options: TranscriptOptions,
  answers: ConversationMessage[] = [],
): HTMLLIElement {
  const earlier = earlierBy(answers, message);
  const { open } = options;
  return messageItem(
    message,
    'chat-answer',
    ...toolHistory(message),
    ...(message.text
      ? [
          rememberable(
            richText(message.text, open, options.copyText, message.id),
          ),
        ]
      : []),
    ...refs('Read', message.reads, open),
    ...usedLine(message, options.openVersion),
    ...replyChanges(message.changes, options),
    ...replyChanges(
      earlier,
      options,
      'Earlier answer changed',
      'Changes by the earlier answer',
    ),
    ...memorySuggestions(message, options),
    ...answerError(message, options),
  );
}

/** What answers before `answer` changed, which a Retry left standing. */
const earlierBy = (
  answers: ConversationMessage[],
  answer: ConversationMessage,
) =>
  earlierChanges(
    answers.filter((a) => a.id < answer.id),
    answer,
  );

/** Marks an answer's text as text **Remember in project** may save. */
function rememberable(text: HTMLElement): HTMLElement {
  text.dataset['remember'] = '';
  return text;
}

/**
 * What a reply was told, as links: the project's Instructions and the
 * Memory page, each opening the version it got.
 */
function usedLine(
  message: ConversationMessage,
  openVersion: OpenVersion | undefined,
): HTMLElement[] {
  const links = openVersion ? usedLinks(message.told) : [];
  const files = openVersion ? usedFiles(message.told) : [];
  if (!openVersion || (links.length === 0 && files.length === 0)) return [];
  const nodes: (string | HTMLElement)[] = links.flatMap((link, index) => {
    const item = el('a', {
      textContent: link.text,
      href: `ariadne:page/${link.open.pageId}`,
      title: link.title,
    });
    item.setAttribute('aria-label', `${link.text}: ${link.title}`);
    item.addEventListener('click', (event) => {
      event.preventDefault();
      openVersion(link.open.pageId, link.open.versionId);
    });
    return [...(index > 0 ? [', '] : []), item];
  });
  for (const { text, title, partial } of files) {
    const item = el('span', { textContent: text, title });
    if (partial) {
      item.tabIndex = 0;
      item.setAttribute('role', 'note');
      item.setAttribute('aria-label', `${text}: ${title}`);
    }
    nodes.push(...(nodes.length > 0 ? [', '] : []), item);
  }
  return [
    el(
      'p',
      { className: 'chat-refs chat-used' },
      el('span', { className: 'chat-refs-label', textContent: 'Used' }),
      ' ',
      ...nodes,
    ),
  ];
}

/** Save to page under an answer with text, when the transcript offers it. */
function saveButton(
  answer: ConversationMessage,
  options: TranscriptOptions,
): HTMLElement | undefined {
  return answer.text ? options.saveTo?.button(answer) : undefined;
}

/**
 * The message a search opened the conversation at in `list`: scrolled to,
 * given the keyboard, and marked while it glows, through redraws too.
 */
function foundMark(list: HTMLElement) {
  let found: { id: number; timer: ReturnType<typeof setTimeout> } | undefined;

  /** Marks the found message's row, if drawn. */
  function mark(id = found?.id): HTMLElement | null {
    if (id === undefined) return null;
    const item = list.querySelector<HTMLElement>(
      `[data-message-id="${String(id)}"]`,
    );
    if (!item) return null;
    // Read out from the start of the message; it takes no Tab stop.
    item.tabIndex = -1;
    item.dataset['found'] = 'true';
    return item;
  }

  return {
    mark: () => void mark(),
    /** Shows message `id`; false while it is not drawn. */
    reveal(id: number): boolean {
      if (found) clearTimeout(found.timer);
      found = undefined;
      for (const item of list.querySelectorAll<HTMLElement>('[data-found]'))
        delete item.dataset['found'];
      const item = mark(id);
      if (!item) return false;
      // Redraws while it glows mark it again.
      found = { id, timer: setTimeout(() => (found = undefined), FOUND_MS) };
      item.scrollIntoView({ block: 'center' });
      item.focus({ preventScroll: true });
      return true;
    },
  };
}

/** The latest words of a page the model is writing, if it is. */
function writingPreview(live: LiveReply | undefined): HTMLElement[] {
  return live?.preview
    ? [el('pre', { className: 'chat-writing', textContent: live.preview })]
    : [];
}

/** Keeps the newest words of a page being written in view. */
function showWritingEnd(row: HTMLElement): void {
  const writing = row.querySelector('.chat-writing');
  if (writing) writing.scrollTop = writing.scrollHeight;
}

/** The messages of the open conversation, as a log. */
export function createTranscript(options: TranscriptOptions): Transcript {
  const { open } = options;
  const list = el('ol', { className: 'chat-messages' });
  const found = foundMark(list);
  const element = el('div', { className: 'chat-transcript' }, list);
  element.setAttribute('role', 'log');
  element.setAttribute('aria-label', 'Messages');
  let liveItem: HTMLLIElement | undefined;
  /** Set while a redraw of the reply on its way waits for the next frame. */
  let liveFrame: number | undefined;

  /**
   * A question and the answer shown for it, with Edit and Retry on the
   * last one while nothing is answering. While its question is asked
   * again, the last question shows no answer: the new one is on its way.
   */
  function groupItems(
    { question, answers }: AnswerGroup,
    last: boolean,
    { answering, editing }: TranscriptState,
  ): HTMLLIElement[] {
    const idle = last && !answering && editing === undefined;
    const answer =
      last && answering
        ? answers.findLast((a) => !a.hidden)
        : shownAnswer(answers);
    const items = [
      ...(question ? [questionItem(question, idle, options)] : []),
      ...(answer ? [answerItem(answer, options, answers)] : []),
    ];
    const retry = answer && retryFor(answer, idle);
    const end = { retry, coming: last && answering };
    if (answer)
      items.at(-1)?.append(...answerEnd(answers, answer, options, end));
    if (question && question.id === editing)
      for (const item of items) item.classList.add('chat-replacing');
    return items;
  }

  /** Retry under the last answer, unless a sign-in problem stops every answer. */
  const retryFor = (answer: ConversationMessage, idle: boolean) =>
    idle && !retryWaits(answer, options.project) ? retry : undefined;

  function liveContent(live: LiveReply | undefined): (Node | string)[] {
    const step = live?.step ?? 'Thinking…';
    return [
      el('p', { className: 'chat-step', textContent: step }),
      ...writingPreview(live),
      ...(live?.text ? [richText(live.text, open, undefined, 'live')] : []),
    ];
  }

  /** What was last asked to be drawn, for a redraw held while pressing. */
  let last: { open: OpenConversation | undefined; state: TranscriptState } = {
    open: undefined,
    state: { answering: false, editing: undefined },
  };
  const redrawLast = () => render(last.open, last.state);
  const guard = holdWhilePressed(element, redrawLast);
  // Its menu would close under the user: redraws wait until it does.
  const retry = createRetryControls(options, redrawLast);

  /** Whether the user is reading the end, so new text should follow. */
  const atEnd = () =>
    element.scrollHeight - element.scrollTop - element.clientHeight < 48;

  function render(
    conversation: OpenConversation | undefined,
    state: TranscriptState,
  ): void {
    last = { open: conversation, state };
    // Where Remember in project saves text selected in an answer.
    element.dataset['projectId'] = options.projectId?.() ?? '';
    // A redraw would take away the Undo button being pressed, or the
    // button an open menu or page chooser belongs to.
    if (guard.held() || retry.isOpen || options.saveTo?.isOpen) return;
    if (liveFrame !== undefined) cancelAnimationFrame(liveFrame);
    liveFrame = undefined;
    const follow = atEnd();
    liveItem = undefined;
    if (!conversation || conversation.messages().length === 0) {
      if (list.firstChild !== options.intro)
        list.replaceChildren(options.intro);
      return;
    }
    const expanded = new Set(
      [...list.querySelectorAll('details[open] > summary')].map((summary) =>
        summary.getAttribute('data-focus-key'),
      ),
    );
    const groups = answerGroups(conversation.messages());
    const items = groups.flatMap((group, index) =>
      groupItems(group, index === groups.length - 1, state),
    );
    if (state.answering) {
      liveItem = el(
        'li',
        { className: 'chat-message chat-answer chat-live' },
        ...liveContent(conversation.live),
      );
      items.push(liveItem);
    }
    keepingChangeFocus(list, () =>
      keepingFocus(list, () => {
        list.replaceChildren(...items);
        for (const details of list.querySelectorAll('details')) {
          if (
            expanded.has(
              details.firstElementChild?.getAttribute('data-focus-key') ?? '',
            )
          )
            details.open = true;
        }
        found.mark();
      }),
    );
    if (liveItem) showWritingEnd(liveItem);
    options.problemChecks?.drawn(conversation.messages());
    if (follow) element.scrollTop = element.scrollHeight;
  }

  function renderLive(conversation: OpenConversation): void {
    // Text comes in many small pieces: draw at most once a frame.
    if (!liveItem || liveFrame !== undefined) return;
    liveFrame = requestAnimationFrame(() => {
      liveFrame = undefined;
      if (!liveItem || guard.held()) return;
      const follow = atEnd();
      const row = liveItem;
      keepingFocus(row, () =>
        row.replaceChildren(...liveContent(conversation.live)),
      );
      showWritingEnd(row);
      if (follow) element.scrollTop = element.scrollHeight;
    });
  }

  return { element, render, renderLive, reveal: found.reveal };
}
