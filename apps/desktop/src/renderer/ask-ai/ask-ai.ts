import {
  MAX_REWRITE_CONTEXT_CHARS,
  type AiChoice,
  type HostEvent,
  type RewriteAsk,
} from '@ariadne/contracts';
import {
  fromBase64,
  holdRewriteTarget,
  releaseRewriteTarget,
  rewriteSourceUnchanged,
  rewriteTarget,
  selectionContent,
  suggestionContent,
  suggestionPreview,
  takeSuggestion,
  textAround,
  toBase64,
  type Editor,
  type TextRange,
} from '@ariadne/editor';
import type { AriadneBridge } from '../../ipc.ts';
import { errorText } from '../error-text.ts';
import { followOnScreen } from '../format-bar/placing.ts';
import { latestAnswer } from '../latest-answer.ts';
import { createAskMenu } from './ask-menu.ts';
import { askTitle } from './choices.ts';
import { placePanel } from './placing.ts';
import {
  createSuggestionPanel,
  type SuggestionPanel,
} from './suggestion-panel.ts';

export interface AskAiOptions {
  api: Pick<AriadneBridge, 'call' | 'onHostEvent' | 'onHostState'>;
  /** The model text in `editor` is rewritten with, and its project. */
  modelFor(editor: Editor): { ai: AiChoice; projectId: string | null };
  /** Where the language translated to last is kept. */
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
}

export interface AskAi {
  /** Opens Ask AI for the text selected in `editor`. */
  open(editor: Editor): void;
  /** Opens it for the text selected in `editor` and asks for `ask` at once. */
  ask(editor: Editor, ask: RewriteAsk): void;
  /** Closes it, stopping a suggestion on its way, as Discard does. */
  close(): void;
}

/** Where the last language translated to is kept. */
const LANGUAGE_KEY = 'ariadne:ask-ai-language';

/** Room between the menu or panel and the text, or the window's edge. */
const GAP = 6;

/** One Ask AI, from opening to Replace, Insert below or Discard. */
interface Session {
  editor: Editor;
  /** The last ask, for Try again. */
  ask: RewriteAsk | undefined;
  /** The suggestion that ask changes further, for Try again. */
  draft: string | undefined;
  /** The rewrite on its way, if one is. */
  running: string | undefined;
  /** The suggestion so far, as page content (base64). */
  latest: string | undefined;
  /** The whole suggestion, once done. */
  suggestion: string | undefined;
  /** Kinds of block in the text that a rewrite could not carry. */
  unsupported: string[];
  /** Why Replace is not offered right now, as the panel shows it. */
  blocked: string | undefined;
  /** Stops following the editor. */
  unfollow(): void;
}

/**
 * Ask AI over selected text: the menu of what to do, then the suggestion
 * under the text, streaming in. The page changes only when the user picks
 * Replace or Insert below, as one undo step of the assistant's.
 */
export function createAskAi(options: AskAiOptions): AskAi {
  const { api, storage = localStorage } = options;
  let session: Session | undefined;
  /** Only the latest start may report that it failed. */
  const starts = latestAnswer();

  const menu = createAskMenu({
    pick: (ask) => start(ask, undefined),
    cancel: () => end({ focus: true }),
    lastLanguage: () => storage.getItem(LANGUAGE_KEY) ?? undefined,
  });
  const panel = createSuggestionPanel({
    replace: () => take('replace'),
    insertBelow: () => take('below'),
    tryAgain: () => {
      if (session?.ask) start(session.ask, session.draft);
    },
    discard: () => end({ focus: true }),
    stop,
    refine: (instruction) => {
      const draft = session?.suggestion;
      if (draft) start({ action: 'custom', instruction }, draft);
    },
  });
  document.body.append(menu.element, panel.element);

  /** Puts the menu or panel under the held text. */
  function place(): void {
    if (session) settle(session, [menu.element, panel.element], panel);
  }
  followOnScreen(place).observe(panel.element);

  function open(editor: Editor): void {
    if (session) end({ focus: false });
    const { from, to } = editor.state.selection;
    if (from === to || editor.isDestroyed) return;
    holdRewriteTarget(editor, { from, to });
    const unfollow = follow(editor, {
      place,
      close: (focus) => {
        if (session?.editor === editor) end({ focus });
      },
    });
    session = newSession(editor, unfollow);
    panel.hide();
    menu.show();
    place();
  }

  /** Asks for `ask`, changing `draft` when given; replaces any on its way. */
  function start(ask: RewriteAsk, draft: string | undefined): void {
    const current = session;
    if (!current) return;
    stop();
    const { editor } = current;
    const range = rewriteTarget(editor);
    const id = crypto.randomUUID();
    Object.assign(current, newSession(editor, current.unfollow), {
      ask,
      draft,
      running: id,
    });
    if (ask.action === 'translate') storage.setItem(LANGUAGE_KEY, ask.language);
    menu.hide();
    panel.writing(askTitle(ask));
    place();
    panel.focus();
    if (!range || range.from >= range.to) {
      current.running = undefined;
      panel.failed('The selected text is gone. Select it again.');
      return;
    }
    holdRewriteTarget(editor, range);
    const mine = starts.ask();
    const model = options.modelFor(editor);
    api
      .call('rewrite.start', {
        ...askedOf(editor, range, { id, ask, draft }),
        ...model,
      })
      .then((started) => {
        if (mine.stale() || session !== current) return;
        current.unsupported = started.unsupported;
        place();
      })
      .catch((error: unknown) => {
        if (mine.stale() || session?.running !== id) return;
        current.running = undefined;
        panel.failed(errorText(error));
      });
  }

  function stop(): void {
    stopRunning(api, session);
  }

  /** Puts the suggestion in the page and closes. */
  function take(mode: 'replace' | 'below'): void {
    if (session && takeFrom(session, mode, panel)) end({ focus: true });
  }

  /**
   * Closes the menu and panel and lets the text go, stopping a suggestion
   * on its way. With `focus`, the text is selected again in the editor.
   */
  function end({ focus }: { focus: boolean }): void {
    const current = session;
    if (!current) return;
    stop();
    starts.drop();
    session = undefined;
    current.unfollow();
    menu.hide();
    panel.hide();
    letGo(current.editor, focus);
  }

  api.onHostEvent((event) => {
    if (session) heard(session, event, panel, place);
  });
  api.onHostState((state) => {
    if (state.status === 'connected' || !session?.running) return;
    session.running = undefined;
    panel.failed('Lost the connection to Ariadne. Try again.');
  });

  return {
    open,
    ask(editor, ask) {
      open(editor);
      if (session?.editor === editor) start(ask, undefined);
    },
    close: () => end({ focus: false }),
  };
}

/** Shows a suggestion arriving, or what became of it. */
function heard(
  current: Session,
  event: HostEvent,
  panel: SuggestionPanel,
  place: () => void,
): void {
  if (
    (event.event !== 'rewrite.progress' && event.event !== 'rewrite.done') ||
    event.data.id !== current.running
  )
    return;
  const { editor } = current;
  const preview = (update: string) => previewOf(editor, update);
  if (event.event === 'rewrite.progress') {
    current.latest = event.data.content;
    panel.progress(preview(event.data.content));
    place();
    return;
  }
  current.running = undefined;
  // Stopped by the user: what came so far is the suggestion.
  const content =
    event.data.content ?? (event.data.error ? undefined : current.latest);
  if (!content) {
    panel.failed(event.data.error ?? 'Stopped before any text came.');
    place();
    return;
  }
  current.suggestion = content;
  showReady(current, panel);
  place();
}

/**
 * Why Replace is not offered, in words for the user, or undefined when it
 * is: the text must still be there, exactly as it was when Ask AI began,
 * and every block in it must have gone to the model.
 */
function replaceBlocked(current: Session): string | undefined {
  const { editor, unsupported } = current;
  const range = rewriteTarget(editor);
  if (!range || range.from >= range.to)
    return 'The selected text is gone. Insert the suggestion below instead.';
  if (!rewriteSourceUnchanged(editor))
    return 'The selected text changed while you waited. Insert the suggestion below instead.';
  if (unsupported.length > 0)
    return `Replace would lose ${unsupported.join(', ')}, which the AI can't read. Insert the suggestion below instead.`;
  return undefined;
}

/** Puts `elements` under the held text, drawing the panel again if Replace came or went. */
function settle(
  current: Session,
  elements: readonly HTMLElement[],
  panel: SuggestionPanel,
): void {
  placeUnder(current.editor, elements);
  if (recheckReady(current, panel)) placeUnder(current.editor, elements);
}

/** Stops the suggestion on its way; what came so far stays. */
function stopRunning(api: AskAiOptions['api'], current: Session | undefined) {
  const id = current?.running;
  if (!id) return;
  api.call('rewrite.stop', { id }).catch(() => {
    // Already done or the host is gone: nothing is left to stop.
  });
}

/**
 * Puts the suggestion in the page; false, with the panel showing what is
 * left to do, when it could not go (the text went or changed meanwhile).
 */
function takeFrom(
  current: Session,
  mode: 'replace' | 'below',
  panel: SuggestionPanel,
): boolean {
  if (!current.suggestion) return false;
  const { editor, suggestion } = current;
  const content = suggestionContent(editor, fromBase64(suggestion));
  const blocked = mode === 'replace' && replaceBlocked(current);
  if (!blocked && takeSuggestion(editor, content, mode)) return true;
  showReady(current, panel);
  return false;
}

/** Draws the panel again if Replace came or went; says whether it did. */
function recheckReady(current: Session, panel: SuggestionPanel): boolean {
  if (!current.suggestion || current.running) return false;
  if (replaceBlocked(current) === current.blocked) return false;
  showReady(current, panel);
  return true;
}

/** Shows the whole suggestion, with Replace only if it can still go. */
function showReady(current: Session, panel: SuggestionPanel): void {
  if (!current.suggestion) return;
  current.blocked = replaceBlocked(current);
  panel.ready(previewOf(current.editor, current.suggestion), current.blocked);
}

/** A session for `editor` with nothing asked yet. */
function newSession(editor: Editor, unfollow: () => void): Session {
  return {
    editor,
    ask: undefined,
    draft: undefined,
    running: undefined,
    latest: undefined,
    suggestion: undefined,
    unsupported: [],
    blocked: undefined,
    unfollow,
  };
}

/** Puts each shown element under the text held in `editor`. */
function placeUnder(editor: Editor, elements: readonly HTMLElement[]): void {
  const range = rewriteTarget(editor);
  if (!range) return;
  const { view } = editor;
  const column = view.dom.getBoundingClientRect();
  for (const element of elements) {
    if (element.hidden) continue;
    const spot = placePanel({
      start: view.coordsAtPos(range.from),
      end: view.coordsAtPos(range.to),
      column,
      size: { width: element.offsetWidth, height: element.offsetHeight },
      window: { width: window.innerWidth, height: window.innerHeight },
      gap: GAP,
    });
    element.style.left = `${spot.left}px`;
    element.style.top = `${spot.top}px`;
  }
}

/** Lets the held text go; with `focus`, selects it again in the editor. */
function letGo(editor: Editor, focus: boolean): void {
  const range = rewriteTarget(editor);
  releaseRewriteTarget(editor);
  if (!focus || editor.isDestroyed) return;
  if (range && range.from < range.to) editor.commands.setTextSelection(range);
  editor.view.focus();
}

/** What `rewrite.start` sends about the text and the ask, but the model. */
function askedOf(
  editor: Editor,
  range: TextRange,
  asked: { id: string; ask: RewriteAsk; draft: string | undefined },
) {
  const { id, ask, draft } = asked;
  return {
    id,
    ask,
    selection: toBase64(selectionContent(editor, range)),
    ...textAround(editor, range, MAX_REWRITE_CONTEXT_CHARS),
    ...(draft ? { draft } : {}),
  };
}

/** Suggestion `update` (base64) as `editor` would show it. */
function previewOf(editor: Editor, update: string): Node {
  return suggestionPreview(
    editor,
    suggestionContent(editor, fromBase64(update)),
  );
}

/**
 * Follows `editor` while Ask AI is open on it: places the menu and panel as
 * it changes, closes them when it goes (the page or task closed, or another
 * view hid it), and on Esc in the text. Returns what stops following.
 */
function follow(
  editor: Editor,
  { place, close }: { place(): void; close(focus: boolean): void },
): () => void {
  const gone = () => close(false);
  // A view switch hides the editor without closing it: nothing on screen
  // is left to apply the suggestion to.
  const shown = new ResizeObserver(() => {
    if (editor.view.dom.getClientRects().length === 0) close(false);
  });
  // Before the editor's own keys, which may take Esc for themselves.
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') close(true);
  };
  editor.on('destroy', gone);
  editor.on('transaction', place);
  shown.observe(editor.view.dom);
  editor.view.dom.addEventListener('keydown', escape, true);
  return () => {
    editor.off('destroy', gone);
    editor.off('transaction', place);
    shown.disconnect();
    editor.view.dom.removeEventListener('keydown', escape, true);
  };
}
