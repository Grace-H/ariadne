import { button, el } from '../../dom.ts';
import {
  parseMarkdown,
  type Inline,
  type LinkTarget,
} from '../state/markdown.ts';

/** Opens what a link in a reply points to. */
export type OpenLink = (target: LinkTarget) => void;

/** A link that opens a page, a task or a web page when clicked. */
export function itemLink(
  text: string,
  destination: LinkTarget | { kind: 'web'; id: string },
  open: OpenLink,
): HTMLAnchorElement {
  const target =
    destination.kind === 'web' && 'id' in destination
      ? { kind: 'web' as const, url: destination.id }
      : destination;
  const link = el('a', {
    textContent: text || 'Untitled',
    href:
      target.kind === 'web'
        ? target.url
        : `ariadne:${target.kind}/${target.kind === 'file' ? encodeURIComponent(target.id) : target.id}`,
  });
  link.addEventListener('click', (event) => {
    event.preventDefault();
    open(target);
  });
  return link;
}

function inlineNodes(inlines: Inline[], open: OpenLink): (Node | string)[] {
  return inlines.map((inline) => {
    switch (inline.kind) {
      case 'text':
        return inline.text;
      case 'strong':
        return el('strong', { textContent: inline.text });
      case 'em':
        return el('em', { textContent: inline.text });
      case 'code':
        return el('code', { textContent: inline.text });
      case 'link':
        return itemLink(inline.text, inline.target, open);
    }
  });
}

type CopyText = (text: string) => Promise<void>;

/** How long Copied stays before the button says Copy again. */
const COPIED_MS = 2000;

function codeBlock(
  text: string,
  key: string,
  copyText: CopyText | undefined,
  position: string,
): HTMLElement {
  const pre = el('pre', {}, el('code', { textContent: text }));
  // A block still streaming has no Copy: it would be rebuilt every frame.
  if (!copyText) return el('div', { className: 'chat-code' }, pre);
  let reset: ReturnType<typeof setTimeout> | undefined;
  const copy = button(
    'Copy',
    () => {
      clearTimeout(reset);
      copy.textContent = 'Copying…';
      void copyText(text).then(
        () => {
          copy.textContent = 'Copied';
          reset = setTimeout(() => {
            copy.textContent = 'Copy';
          }, COPIED_MS);
        },
        () => {
          copy.textContent = 'Copy failed. Retry';
        },
      );
    },
    { className: 'quiet small', title: 'Copy code' },
  );
  copy.setAttribute('aria-label', `Copy code block ${position}`);
  copy.dataset.focusKey = key;
  return el('div', { className: 'chat-code' }, copy, pre);
}

/** A reply's Markdown as elements, built without HTML. */
export function richText(
  text: string,
  open: OpenLink,
  copyText: CopyText | undefined,
  id: number | 'live',
): HTMLElement {
  const parsed = parseMarkdown(text);
  const codeCount = parsed.filter((block) => block.kind === 'code').length;
  let codeIndex = 0;
  const blocks = parsed.map((block, index) => {
    switch (block.kind) {
      case 'paragraph':
        return el('p', {}, ...inlineNodes(block.inlines, open));
      case 'heading':
        return el('h3', {}, ...inlineNodes(block.inlines, open));
      case 'code':
        codeIndex += 1;
        return codeBlock(
          block.text,
          `copy-${String(id)}-${String(index)}`,
          copyText,
          `${String(codeIndex)} of ${String(codeCount)}`,
        );
      case 'list':
        return el(
          block.ordered ? 'ol' : 'ul',
          {},
          ...block.items.map((item) =>
            el('li', {}, ...inlineNodes(item, open)),
          ),
        );
    }
  });
  return el('div', { className: 'chat-text' }, ...blocks);
}
