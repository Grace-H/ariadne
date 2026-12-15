import {
  beginComment,
  cancelComment,
  commitComment,
  removeComment,
} from '@ariadne/editor';
import type { CommentsContext, Composer } from './state.ts';
import type { CommentSync } from './sync.ts';

/** How many unsent drafts a window keeps for passages it has left. */
const MAX_SAVED = 20;

/** Writing a new comment on the selected passage. */
export interface Composing {
  /** Starts a comment on the selection; false when nothing is selected. */
  start(): boolean;
  leave(): void;
  send(): Promise<void>;
  /**
   * Drops the comment being written. A passage already marked for a thread
   * the host never stored loses its mark. `refocus` puts the cursor back in
   * the page, for Cancel and Escape.
   */
  cancel(refocus?: boolean): void;
}

export function createComposing(
  ctx: CommentsContext,
  sync: Pick<CommentSync, 'write'>,
  newId: () => string,
): Composing {
  // Only unfinished work lives here. The editor highlights one selection at a time.
  // Bounded: the oldest drafts go when more than MAX_SAVED wait.
  const saved = new Map<string, Composer>();

  function leave(): void {
    const state = ctx.composer;
    if (state && (state.draft.text || state.marked)) {
      saved.delete(state.key);
      saved.set(state.key, state);
      for (const [key] of saved) {
        if (saved.size <= MAX_SAVED) break;
        saved.delete(key);
      }
    }
    ctx.composer = undefined;
  }

  function start(): boolean {
    const current = ctx.editor();
    if (!current || !ctx.pageId) return false;
    const begun = beginComment(current);
    if (!begun) {
      // No passage to write on: the old pending mark goes, its draft is kept.
      if (ctx.composer && !ctx.composer.marked) cancelComment(current);
      leave();
      return false;
    }
    leave();
    const key = JSON.stringify([ctx.pageId, begun.anchor]);
    ctx.composer = saved.get(key) ?? {
      key,
      id: newId(),
      quote: begun.quote,
      marked: false,
      draft: { text: '' },
      sending: false,
    };
    saved.delete(key);
    if (ctx.composer.marked) cancelComment(current);
    return true;
  }

  async function send(): Promise<void> {
    const state = ctx.composer;
    const current = ctx.editor();
    const id = ctx.pageId;
    if (!state || !current || !id || state.sending) return;
    const draft = state.draft;
    const text = draft.text.trim();
    if (!text) return;
    if (!state.marked) {
      if (!commitComment(current, state.id)) {
        ctx.onError(new Error('That passage is no longer on the page.'));
        return;
      }
      state.marked = true;
    }
    state.sending = true;
    ctx.redraw(true);
    const sent = await sync.write(
      state.id,
      () =>
        ctx.api.call('comments.create', {
          pageId: id,
          id: state.id,
          quote: state.quote,
          body: text,
        }),
      'create',
    );
    state.sending = false;
    if (sent) {
      saved.delete(state.key);
      // A successful create owns the mark now. Later edits belong to its reply.
      if (state.draft !== draft && state.draft.text) {
        ctx.drafts.set(state.id, state.draft);
      }
    }
    if (ctx.composer !== state) {
      if (ctx.pageId === id) ctx.redraw();
      return;
    }
    finish(state, sent);
  }

  function finish(state: Composer, sent: boolean): void {
    const form = ctx.root.querySelector('.comment-composer');
    const focused = form?.querySelector<HTMLElement>(':focus');
    if (sent) {
      ctx.composer = undefined;
      ctx.active = state.id;
      ctx.highlight();
      // Let keepingFocus follow the draft. If another reply is focused, retire
      // just this form while the panel waits to redraw.
      if (focused) {
        const target = ctx.drafts.has(state.id) ? 'reply' : 'show';
        focused.dataset.focusKey = `${state.id}:${target}`;
      } else form?.remove();
    }
    ctx.redraw(!!focused);
  }

  function cancel(refocus = true): void {
    const state = ctx.composer;
    if (!state || state.sending) return;
    ctx.composer = undefined;
    const current = ctx.editor();
    if (current && !state.marked) cancelComment(current);
    else if (current && state.marked) removeComment(current, state.id);
    const hadFocus = ctx.root.contains(document.activeElement);
    ctx.redraw(true);
    if (refocus && hadFocus) current?.commands.focus();
  }

  return { start, send, cancel, leave };
}
