import type { AnchorChoice, AnchorKind, AnchorLabel } from '@ariadne/contracts';
import * as Y from 'yjs';
import { EditError, editPage } from '../page-edit.ts';
import { PageError } from '../page-rows.ts';
import type { PageStore } from '../pages.ts';
import { anchorLabels, ensureAnchor, listAnchors } from './anchors.ts';

/** The headings and blocks of stored pages that links can point at. */
export class Anchors {
  #pages: PageStore;

  constructor(pages: PageStore) {
    this.#pages = pages;
  }

  /** The first `limit` headings or blocks of page `id` whose words hold `query`. */
  list(
    id: string,
    kind: AnchorKind,
    query: string,
    limit: number,
  ): AnchorChoice[] {
    return this.#read(id, (doc) => listAnchors(doc, kind, query, limit));
  }

  /** Gives a heading or block an id if it has none; the same id when it has. */
  ensure(
    id: string,
    target: { kind: AnchorKind; index: number; text: string },
    origin?: unknown,
  ): AnchorChoice & { anchor: string } {
    try {
      return editPage(
        this.#pages,
        id,
        (doc) => ensureAnchor(doc, target),
        origin,
      );
    } catch (error) {
      if (error instanceof EditError) throw new PageError(error.message);
      throw error;
    }
  }

  /** Every heading and block of page `id` that has an id, with its words now. */
  labels(id: string): AnchorLabel[] {
    return this.#read(id, anchorLabels);
  }

  /** The words of heading or block `anchor` in page `id`, or undefined once gone. */
  textOf(id: string, anchor: string): string | undefined {
    return this.labels(id).find((label) => label.anchor === anchor)?.text;
  }

  #read<T>(id: string, read: (doc: Y.Doc) => T): T {
    const doc = new Y.Doc();
    try {
      Y.applyUpdate(doc, this.#pages.load(id));
      return read(doc);
    } finally {
      doc.destroy();
    }
  }
}
