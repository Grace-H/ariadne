import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { fromMarkdown } from '../markdown/parse.ts';
import { toMarkdown } from '../markdown/write.ts';
import { workspaceServer } from '../mcp.ts';
import { PageStore } from '../pages.ts';
import { TaskStore } from '../tasks/store.ts';
import { linkPassages } from '../backlinks/passages.ts';
import { Backlinks } from '../backlinks/backlinks.ts';
import { Anchors } from './service.ts';

let database: OpenedDatabase;
let pages: PageStore;
let anchors: Anchors;

beforeEach(() => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
  anchors = new Anchors(pages);
});
afterEach(() => database.close());

/** A stored page holding `markdown`. */
function pageWith(title: string, markdown: string) {
  const page = pages.create(null, title);
  const doc = new Y.Doc();
  doc.getXmlFragment('content').insert(0, fromMarkdown(markdown));
  pages.applyUpdate(page.id, Y.encodeStateAsUpdate(doc));
  return page;
}

const markdownOf = (id: string) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, pages.load(id));
  return toMarkdown(doc, {
    titleOf: (p) => pages.list().find((x) => x.id === p)?.title,
  });
};

describe('anchors', () => {
  it('lists headings and paragraphs apart, filtered by their words', () => {
    const page = pageWith(
      'Rules',
      '# Combat\n\nHit hard.\n\n## Magic\n\nCast a spell.',
    );
    expect(anchors.list(page.id, 'heading', '', 10).map((a) => a.text)).toEqual(
      ['Combat', 'Magic'],
    );
    expect(anchors.list(page.id, 'heading', 'mag', 10)[0]).toMatchObject({
      index: 1,
      level: 2,
      text: 'Magic',
    });
    expect(anchors.list(page.id, 'block', 'spell', 10)).toHaveLength(1);
  });

  it('gives a block an id once, and writes it after its line in Markdown', () => {
    const page = pageWith('Rules', '# Combat\n\nHit hard.');
    const first = anchors.ensure(page.id, {
      kind: 'heading',
      index: 0,
      text: 'Combat',
    });
    expect(first.anchor).toMatch(/^[a-z0-9]{8}$/);
    expect(
      anchors.ensure(page.id, { kind: 'heading', index: 0, text: 'Combat' })
        .anchor,
    ).toBe(first.anchor);
    expect(anchors.labels(page.id)).toEqual([
      { anchor: first.anchor, text: 'Combat' },
    ]);
    expect(markdownOf(page.id)).toBe(`# Combat ^${first.anchor}\n\nHit hard.`);
  });

  it('refuses when the block changed since it was listed', () => {
    const page = pageWith('Rules', '# Combat');
    expect(() =>
      anchors.ensure(page.id, { kind: 'heading', index: 0, text: 'Fighting' }),
    ).toThrow(/changed/);
    expect(() =>
      anchors.ensure(page.id, { kind: 'heading', index: 3, text: 'Combat' }),
    ).toThrow(/changed/);
  });

  it('reads the id back from Markdown, so a rewritten page keeps its links', () => {
    const page = pageWith('Rules', '# Combat ^abc12345\n\nHit hard. ^zzzz9999');
    expect(anchors.labels(page.id)).toEqual([
      { anchor: 'abc12345', text: 'Combat' },
      { anchor: 'zzzz9999', text: 'Hit hard.' },
    ]);
    // Not an id: too short, or no space before the caret, or alone.
    const plain = pageWith('Plain', 'a ^abc\n\nx^abcdefgh\n\n^abcdefgh');
    expect(anchors.labels(plain.id)).toEqual([]);
  });

  it('keeps text that merely looks like an id as text', () => {
    const page = pageWith('Odd', 'Costs 2 \\^abcdefgh');
    expect(anchors.labels(page.id)).toEqual([]);
    expect(markdownOf(page.id)).toBe('Costs 2 \\^abcdefgh');
  });
});

describe('links to a heading or block', () => {
  it('read as Title › words with the id, and read back as the same chip', () => {
    const target = pageWith('Rules', '# Combat');
    const { anchor } = anchors.ensure(target.id, {
      kind: 'heading',
      index: 0,
      text: 'Combat',
    });
    const href = `ariadne:page/${target.id}#${anchor}`;
    const source = pageWith('Notes', `See [Rules › Combat](${href}) now.`);
    expect(markdownOf(source.id)).toBe(`See [Rules › Combat](${href}) now.`);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, pages.load(source.id));
    const chip = (doc.getXmlFragment('content').get(0) as Y.XmlElement)
      .toArray()
      .find((n): n is Y.XmlElement => n instanceof Y.XmlElement)!;
    expect(chip.getAttributes()).toMatchObject({
      pageId: target.id,
      title: 'Rules',
      anchor,
      anchorText: 'Combat',
    });
  });

  it('a link to the page alone, or to a made-up id, stays as before', () => {
    const target = pageWith('Rules', 'x');
    const plain = pageWith('A', `[Rules](ariadne:page/${target.id})`);
    expect(markdownOf(plain.id)).toBe(`[Rules](ariadne:page/${target.id})`);
    const bad = pageWith('B', `[Rules](ariadne:page/${target.id}#nope)`);
    // Not a block of the page: the link to the page itself is kept.
    expect(markdownOf(bad.id)).toBe(`[Rules](ariadne:page/${target.id})`);
  });

  it('count as links to the page, and their passage names the heading', () => {
    const target = pageWith('Rules', '# Combat');
    const { anchor } = anchors.ensure(target.id, {
      kind: 'heading',
      index: 0,
      text: 'Combat',
    });
    const source = pageWith(
      'Notes',
      `Read [Rules › Combat](ariadne:page/${target.id}#${anchor}) first.`,
    );
    const doc = new Y.Doc();
    Y.applyUpdate(doc, pages.load(source.id));
    const passage = linkPassages(doc).get(target.id)?.[0];
    expect(passage?.parts.find((p) => p.pageId)).toMatchObject({
      pageId: target.id,
      anchor: 'Combat',
    });
    expect(pages.links(target.id).backlinks.map((p) => p.id)).toEqual([
      source.id,
    ]);
  });
});

describe('MCP tools', () => {
  let client: Client;
  beforeEach(async () => {
    const server = workspaceServer({
      pages,
      tasks: new TaskStore(database.db),
      backlinks: new Backlinks(database.db, pages),
    });
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(clientSide);
  });
  afterEach(() => client.close());

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = (await client.callTool({ name, arguments: args })) as {
      content: { text: string }[];
      isError?: boolean;
    };
    return { text: result.content[0]?.text ?? '', isError: !!result.isError };
  };

  it('page_sections lists headings, with ids once they have them', async () => {
    const page = pageWith('Rules', '# Combat\n\n## Magic');
    anchors.ensure(page.id, { kind: 'heading', index: 1, text: 'Magic' });
    const { text } = await call('page_sections', { id: page.id });
    expect(text).toMatch(/^- # Combat\n- ## Magic \(\^[a-z0-9]{8}\)$/);
  });

  it('link_to_section returns a link that links back to the heading', async () => {
    const page = pageWith('Rules', '# Combat\n\n## Magic');
    const { text, isError } = await call('link_to_section', {
      id: page.id,
      text: 'magic',
    });
    expect(isError).toBe(false);
    const anchor = anchors.labels(page.id)[0]!.anchor;
    expect(text).toBe(`[Rules › Magic](ariadne:page/${page.id}#${anchor})`);
  });

  it('link_to_section says when nothing or too much matches', async () => {
    const page = pageWith('Rules', '# Combat A\n\n# Combat B');
    expect(
      (await call('link_to_section', { id: page.id, text: 'nope' })).isError,
    ).toBe(true);
    const many = await call('link_to_section', { id: page.id, text: 'combat' });
    expect(many.isError).toBe(true);
    expect(many.text).toContain('Combat B');
  });
});
