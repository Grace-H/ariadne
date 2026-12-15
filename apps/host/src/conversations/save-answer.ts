import { PAGE_CONTENT_FIELD } from '@ariadne/contracts';
import type * as Y from 'yjs';
import { conversationLinkMarkdown } from '../markdown/chips.ts';
import { fromMarkdown, MarkdownError } from '../markdown/parse.ts';
import { editPage } from '../page-edit.ts';
import type { PageStore } from '../pages.ts';
import { RpcError } from '../rpc.ts';
import { reverseUpdate } from './changes.ts';
import type { ConversationStore } from './store.ts';

export interface SaveAnswerStores {
  store: Pick<ConversationStore, 'message' | 'require'>;
  pages: PageStore;
}

/**
 * Adds an answer to the end of a page, under a line that links back to the
 * conversation it came from, as the user's own edit: every window hears of
 * it, the one that asked too, and an open editor can undo it. Answers with
 * the update that takes it out again, in base64.
 */
export function saveAnswer(
  { store, pages }: SaveAnswerStores,
  { answerId, pageId }: { answerId: number; pageId: string },
): { undo: string } {
  const append = prepareAnswer(store, answerId);
  const before = pages.load(pageId);
  editPage(pages, pageId, append);
  const undo = reverseUpdate(before, pages.load(pageId));
  return { undo: Buffer.from(undo ?? new Uint8Array()).toString('base64') };
}

/** Validate and parse before creating a destination, so a bad answer leaves no page. */
export function prepareAnswer(
  store: SaveAnswerStores['store'],
  answerId: number,
  expectedConversation?: string,
) {
  const { conversationId, message } = store.message(answerId);
  if (
    expectedConversation !== undefined &&
    conversationId !== expectedConversation
  )
    throw new RpcError(
      'bad_request',
      'That message belongs to another conversation.',
    );
  if (message.role !== 'assistant' || !message.text.trim())
    throw new RpcError('bad_request', 'That answer has no text to save.');
  const { title } = store.require(conversationId);
  const blocks = answerBlocks(
    `From ${conversationLinkMarkdown(conversationId, title)}\n\n${message.text}`,
  );
  return (doc: Y.Doc) => {
    const content = doc.getXmlFragment(PAGE_CONTENT_FIELD);
    content.insert(content.length, blocks);
  };
}

/** The answer's Markdown as page blocks; refuses more than a page takes. */
function answerBlocks(markdown: string) {
  try {
    return fromMarkdown(markdown);
  } catch (error) {
    if (error instanceof MarkdownError)
      throw new RpcError('bad_request', 'That answer is too long for a page.');
    throw error;
  }
}
