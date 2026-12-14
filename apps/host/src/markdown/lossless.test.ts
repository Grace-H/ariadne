import { fileUrl, type StoredFile } from '@ariadne/contracts';
import { Callout, CodeBlock, PageImage, Toggle } from '@ariadne/editor';
import { getSchema } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import StarterKit from '@tiptap/starter-kit';
import {
  prosemirrorJSONToYXmlFragment,
  yXmlFragmentToProseMirrorRootNode,
} from '@tiptap/y-tiptap';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { fromMarkdown } from './parse.ts';
import { toMarkdown } from './write.ts';

/*
 * What Ask AI sends and gets back is the page's own Markdown, so what the
 * codec writes must read back as the same blocks.
 */

const schema = getSchema([
  StarterKit.configure({ codeBlock: false }),
  CodeBlock,
  PageImage,
  Callout,
  ...Toggle,
  TaskList,
  TaskItem.configure({ nested: true }),
]);

const PNG: StoredFile = {
  id: '7e6d5c4b-3a29-4180-9f7e-6d5c4b3a2918',
  type: 'image/png',
  size: 900,
};
const PDF: StoredFile = {
  id: '0b7c3a2e-8f6d-4c1a-9e5b-2d4f6a8c0e1f',
  type: 'application/pdf',
  size: 10,
};
const files = (id: string) => [PNG, PDF].find((file) => file.id === id);

type Json = { type: string; [key: string]: unknown };

/** `content` as the editor stores it, written as Markdown and read back. */
function roundTrip(content: Json[]): { markdown: string; back: unknown[] } {
  const doc = new Y.Doc();
  prosemirrorJSONToYXmlFragment(
    schema,
    { type: 'doc', content },
    doc.getXmlFragment('content'),
  );
  const markdown = toMarkdown(doc);
  const read = new Y.Doc();
  read.getXmlFragment('content').insert(0, fromMarkdown(markdown, { files }));
  const node = yXmlFragmentToProseMirrorRootNode(
    read.getXmlFragment('content'),
    schema,
  );
  node.check();
  return { markdown, back: (node.toJSON() as { content: unknown[] }).content };
}

const text = (value: string, marks?: Json[]): Json => ({
  type: 'text',
  text: value,
  ...(marks ? { marks } : {}),
});
const paragraph = (...content: Json[]): Json => ({
  type: 'paragraph',
  content,
});
const item = (...content: Json[]): Json => ({ type: 'listItem', content });
const bullets = (...items: Json[]): Json => ({
  type: 'bulletList',
  content: items,
});

describe('what survives Markdown and back', () => {
  it('keeps a stored image, with its alt text', () => {
    const image = {
      type: 'image',
      attrs: {
        src: fileUrl(PNG.id),
        alt: 'A [chart]',
        title: null,
        width: null,
        height: null,
      },
    };
    const { markdown, back } = roundTrip([image]);
    expect(markdown).toBe(`![A \\[chart\\]](${fileUrl(PNG.id)})`);
    expect(back).toEqual([image]);
  });

  it('does not make an image of a file the store has as something else', () => {
    const { back } = roundTrip([
      { type: 'paragraph', content: [text(`![x](${fileUrl(PDF.id)})`)] },
    ]);
    expect(JSON.stringify(back)).not.toContain('"image"');
  });

  it('reads a remote image in a line as a link, never as an image', () => {
    const doc = new Y.Doc();
    doc
      .getXmlFragment('content')
      .insert(0, fromMarkdown('Look ![a cat](https://x.test/c.png) here', {}));
    const node = yXmlFragmentToProseMirrorRootNode(
      doc.getXmlFragment('content'),
      schema,
    );
    expect(JSON.stringify(node.toJSON())).not.toContain('"image"');
    expect(node.textContent).toBe('Look a cat here');
    expect(JSON.stringify(node.toJSON())).toContain('https://x.test/c.png');
  });

  it('keeps an exclamation mark before a link', () => {
    const link = [{ type: 'link', attrs: { href: 'https://x.test/' } }];
    const content = [paragraph(text('Wow!'), text('here', link))];
    const { back } = roundTrip(content);
    expect((back[0] as Json).content).toEqual([
      text('Wow!'),
      text('here', [
        {
          type: 'link',
          attrs: {
            href: 'https://x.test/',
            target: '_blank',
            rel: 'noopener noreferrer nofollow',
            class: null,
            title: null,
          },
        },
      ]),
    ]);
  });

  it('keeps nested lists, and paragraphs and code inside an item', () => {
    const content = [
      bullets(
        item(paragraph(text('one')), bullets(item(paragraph(text('one-a'))))),
        item(paragraph(text('two')), paragraph(text('more of two')), {
          type: 'codeBlock',
          attrs: { language: null },
          content: [text('x = 1')],
        }),
      ),
      {
        type: 'orderedList',
        attrs: { start: 1, type: null },
        content: [
          item(paragraph(text('first')), {
            type: 'orderedList',
            attrs: { start: 1, type: null },
            content: [item(paragraph(text('deep')))],
          }),
        ],
      },
    ];
    const { back } = roundTrip(content);
    expect(back).toEqual(JSON.parse(JSON.stringify(content)));
  });

  it('keeps nested to-do items', () => {
    const todo = (checked: boolean, ...content: Json[]): Json => ({
      type: 'taskItem',
      attrs: { checked },
      content,
    });
    const content = [
      {
        type: 'taskList',
        content: [
          todo(false, paragraph(text('plan')), {
            type: 'taskList',
            content: [todo(true, paragraph(text('sub')))],
          }),
        ],
      },
    ];
    expect(roundTrip(content).back).toEqual(content);
  });

  it('keeps bold and italic together, and with strike', () => {
    const bold = { type: 'bold' };
    const italic = { type: 'italic' };
    const strike = { type: 'strike' };
    const content = [
      paragraph(
        text('plain '),
        text('both', [bold, italic]),
        text(' and '),
        text('all', [bold, italic, strike]),
        text(' end'),
      ),
    ];
    const { markdown, back } = roundTrip(content);
    expect(markdown).toContain('***both***');
    const marks = (back[0] as { content: Json[] }).content.map((part) => [
      part.text,
      ((part.marks ?? []) as Json[]).map((mark) => mark.type).sort(),
    ]);
    expect(marks).toEqual([
      ['plain ', []],
      ['both', ['bold', 'italic']],
      [' and ', []],
      ['all', ['bold', 'italic', 'strike']],
      [' end', []],
    ]);
  });

  it('keeps a link in a toggle summary', () => {
    const link = { type: 'link', attrs: { href: 'https://x.test/' } };
    const content: Json[] = [
      {
        type: 'details',
        attrs: { open: false },
        content: [
          {
            type: 'detailsSummary',
            content: [text('See '), text('docs', [link])],
          },
          { type: 'detailsContent', content: [paragraph(text('inside'))] },
        ],
      },
    ];
    const { markdown, back } = roundTrip(content);
    expect(markdown).toContain(
      '<summary>See [docs](https://x.test/)</summary>',
    );
    expect(JSON.stringify(back)).toContain('https://x.test/');
    expect(JSON.stringify(back)).toContain('docs');
  });

  it('keeps code that holds fences of its own', () => {
    const code = ['Use:', '```js', 'run();', '```', '~~~', '````', 'done'].join(
      '\n',
    );
    const content = [
      {
        type: 'codeBlock',
        attrs: { language: 'md' },
        content: [text(code)],
      },
      paragraph(text('after')),
    ];
    expect(roundTrip(content).back).toEqual(content);
  });
});

describe('what the codec could not write', () => {
  it('names blocks it keeps only as text, and blocks it leaves out', () => {
    const doc = new Y.Doc();
    const unknown = new Y.XmlElement('gizmo');
    unknown.insert(0, [new Y.XmlText('inside')]);
    const file = new Y.XmlElement('file');
    file.setAttribute('src', 'file:///etc/passwd');
    doc.getXmlFragment('content').insert(0, [unknown, file]);
    const lost = new Set<string>();
    toMarkdown(doc, { lost });
    expect([...lost].sort()).toEqual(['file', 'gizmo']);
  });

  it('names blocks that read back as something else', () => {
    const doc = new Y.Doc();
    const make = (name: string, attrs: Record<string, string>) => {
      const node = new Y.XmlElement(name);
      for (const [key, value] of Object.entries(attrs))
        node.setAttribute(key, value);
      return node;
    };
    doc
      .getXmlFragment('content')
      .insert(0, [
        make('image', { src: 'https://x.test/a.png', alt: '' }),
        make('videoEmbed', { provider: 'youtube', videoId: 'abc' }),
        make('linkCard', { url: 'https://x.test', title: 'X' }),
        make('image', { src: fileUrl(PNG.id), alt: '' }),
      ]);
    const lost = new Set<string>();
    toMarkdown(doc, { lost });
    expect([...lost].sort()).toEqual(['image', 'link card', 'video embed']);
  });

  it('names nothing for a page it writes whole', () => {
    const doc = new Y.Doc();
    prosemirrorJSONToYXmlFragment(
      schema,
      {
        type: 'doc',
        content: [paragraph(text('hi')), bullets(item(paragraph(text('x'))))],
      },
      doc.getXmlFragment('content'),
    );
    const lost = new Set<string>();
    toMarkdown(doc, { lost });
    expect([...lost]).toEqual([]);
  });
});
