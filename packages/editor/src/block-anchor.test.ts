// @vitest-environment happy-dom
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  anchorBlockAround,
  anchorBlocks,
  anchorChoices,
  BlockAnchor,
  ensureAnchorAt,
  findAnchor,
  revealAnchor,
} from './block-anchor.ts';
import { PageLink } from './page-link.ts';

const PAGE = '0b7c3a2e-8f6d-4c1a-9e5b-2d4f6a8c0e1f';

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  vi.useRealTimers();
});

function setup(
  content: object[],
  labels: (id: string, anchor: string) => string | null | undefined = () =>
    undefined,
) {
  const element = document.createElement('div');
  document.body.append(element);
  const open = vi.fn();
  const editor = new Editor({
    element,
    extensions: [
      StarterKit,
      BlockAnchor,
      PageLink.configure({
        titleOf: () => 'Combat',
        anchorLabel: labels,
        open,
      }),
    ],
    content: { type: 'doc', content },
  });
  editors.push(editor);
  return { editor, open, element };
}

const heading = (text: string, attrs: object = {}) => ({
  type: 'heading',
  attrs: { level: 2, ...attrs },
  content: [{ type: 'text', text }],
});
const paragraph = (text: string, attrs: object = {}) => ({
  type: 'paragraph',
  attrs,
  content: [{ type: 'text', text }],
});

describe('a block keeps its id when it changes', () => {
  it('turns into a heading and back', () => {
    const { editor } = setup([paragraph('Rules', { blockId: 'abc12345' })]);
    editor.commands.setTextSelection(2);
    editor.commands.setHeading({ level: 2 });
    expect(anchorBlocks(editor.state.doc)[0]?.anchor).toBe('abc12345');
    editor.commands.setParagraph();
    expect(anchorBlocks(editor.state.doc)[0]?.anchor).toBe('abc12345');
  });

  it('keeps the words with its id when Enter is pressed at the start', () => {
    const { editor } = setup([paragraph('Rules', { blockId: 'abc12345' })]);
    editor.commands.setTextSelection(1);
    editor.commands.splitBlock();
    const found = findAnchor(editor.state.doc, 'abc12345');
    expect(found?.node.textContent).toBe('Rules');
    expect(anchorBlocks(editor.state.doc)).toHaveLength(1);
  });
});

describe('block anchors', () => {
  it('lists headings and paragraphs with words, and skips empty ones', () => {
    const { editor } = setup([
      heading('Intro'),
      paragraph('First'),
      { type: 'paragraph' },
      paragraph('Second', { blockId: 'abc12345' }),
    ]);
    const blocks = anchorBlocks(editor.state.doc);
    expect(blocks.map((b) => [b.kind, b.text, b.anchor])).toEqual([
      ['heading', 'Intro', undefined],
      ['block', 'First', undefined],
      ['block', 'Second', 'abc12345'],
    ]);
  });

  it('numbers headings and blocks apart and filters by words', () => {
    const { editor } = setup([
      heading('Combat'),
      paragraph('Rules of combat'),
      heading('Magic'),
    ]);
    expect(
      anchorChoices(editor.state.doc, 'heading', 'mag', 8).map((c) => [
        c.index,
        c.text,
      ]),
    ).toEqual([[1, 'Magic']]);
    expect(anchorChoices(editor.state.doc, 'block', '', 8)).toHaveLength(1);
  });

  it('gives a block an id once, without an undo step, and finds it again', () => {
    const { editor } = setup([paragraph('Hello'), heading('Title')]);
    const [, heading2] = anchorBlocks(editor.state.doc);
    const id = ensureAnchorAt(editor, heading2!.pos)!;
    expect(id).toMatch(/^[a-z0-9]{8}$/);
    expect(ensureAnchorAt(editor, heading2!.pos)).toBe(id);
    expect(findAnchor(editor.state.doc, id)?.node.textContent).toBe('Title');
  });

  it('keeps the id when text is typed, and does not copy it to a new line', () => {
    const { editor } = setup([heading('Title')]);
    const id = ensureAnchorAt(editor, 0)!;
    editor.chain().setTextSelection(6).insertContent(' more').run();
    expect(findAnchor(editor.state.doc, id)?.node.textContent).toBe(
      'Title more',
    );
    editor.commands.splitBlock();
    const ids = anchorBlocks(editor.state.doc).map((b) => b.anchor);
    expect(ids.filter((a) => a === id)).toHaveLength(1);
  });

  it('finds the block around a position', () => {
    const { editor } = setup([paragraph('One'), paragraph('Two')]);
    const block = anchorBlockAround(editor.state.doc, 6);
    expect(block?.text).toBe('Two');
  });

  it('scrolls to a block, marks it for a moment and says when it is gone', () => {
    vi.useFakeTimers();
    const { editor, element } = setup([
      paragraph('One'),
      paragraph('Two', { blockId: 'abc12345' }),
    ]);
    expect(revealAnchor(editor, 'abc12345')).toBe(true);
    expect(element.querySelector('.anchor-highlight')?.textContent).toBe('Two');
    vi.advanceTimersByTime(2_500);
    expect(element.querySelector('.anchor-highlight')).toBeNull();
    expect(revealAnchor(editor, 'zzzzzzzz')).toBe(false);
  });
});

describe('a page link to a heading or block', () => {
  const link = (attrs: object) => ({
    type: 'paragraph',
    content: [
      { type: 'pageLink', attrs: { pageId: PAGE, title: 'Old', ...attrs } },
    ],
  });

  it('shows the title and the words of its target', () => {
    const { element } = setup(
      [link({ anchor: 'abc12345', anchorText: 'Old words' })],
      () => 'Current words',
    );
    expect(element.querySelector('a.page-link')?.textContent).toBe(
      'Combat › Current words',
    );
  });

  it('falls back to the words it was made with, then to “section”', () => {
    const stored = setup([link({ anchor: 'abc12345', anchorText: 'Stored' })]);
    expect(stored.element.querySelector('a.page-link')?.textContent).toBe(
      'Combat › Stored',
    );
    const bare = setup([link({ anchor: 'abc12345' })]);
    expect(bare.element.querySelector('a.page-link')?.textContent).toBe(
      'Combat › section',
    );
  });

  it('marks a link whose target is gone and still opens the page', () => {
    const { element, open } = setup(
      [link({ anchor: 'abc12345', anchorText: 'Old words' })],
      () => null,
    );
    const chip = element.querySelector<HTMLElement>('a.page-link')!;
    expect(chip.classList.contains('anchor-missing')).toBe(true);
    expect(chip.title).toContain('removed');
    chip.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    expect(open).toHaveBeenCalledWith(PAGE, 'abc12345');
  });

  it('opens a plain link with no anchor', () => {
    const { element, open } = setup([link({})]);
    element
      .querySelector('a.page-link')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    expect(open).toHaveBeenCalledWith(PAGE);
  });

  it('keeps its target when copied as HTML and read back', () => {
    const { editor } = setup([
      link({ anchor: 'abc12345', anchorText: 'Words' }),
    ]);
    const html = editor.getHTML();
    expect(html).toContain('data-anchor="abc12345"');
    const again = setup([]);
    again.editor.commands.setContent(html);
    const chip = anchorBlocks(again.editor.state.doc);
    expect(chip).toHaveLength(1);
    const node = again.editor.state.doc.firstChild!.firstChild!;
    expect(node.attrs).toMatchObject({
      pageId: PAGE,
      anchor: 'abc12345',
      anchorText: 'Words',
      title: 'Combat',
    });
  });
});
