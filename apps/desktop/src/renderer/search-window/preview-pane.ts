import { el } from '../dom.ts';
import { latestAnswer, type Asked } from '../latest-answer.ts';
import type { PaletteHit } from '../palette-hits.ts';
import type { FilteredQuery } from '../search-filters/filter-bar.ts';
import { canPreview } from './preview-load.ts';
import { previewButton } from './preview-button.ts';
import { drawPreview } from './preview-draw.ts';
import { previewTerms, type PreviewDoc } from './preview-text.ts';

/** How long a row must stay highlighted before its preview is read. */
export const PREVIEW_AFTER_MS = 150;

/** Where the window remembers that the preview is on. */
export const PREVIEW_KEY = 'ariadne:search-preview';

/** The window is too narrow for a preview at and under this width. */
const NARROW = '(max-width: 760px)';

export interface PreviewPane {
  /** The pane beside the results. */
  readonly element: HTMLElement;
  /** The toolbar's button that shows or hides it. */
  readonly button: HTMLButtonElement;
  /** Whether it is on and the window wide enough to show it. */
  readonly shown: boolean;
  /** Whether the window is wide enough to have a preview at all. */
  readonly available: boolean;
  /** Shows or hides the pane, and remembers the choice. */
  toggle(): void;
  /** The result now highlighted (none when the list is empty). */
  show(hit: PaletteHit | undefined, query: FilteredQuery): void;
  /** Scrolls the text a page (PgDn) or back (PgUp). */
  scroll(direction: 1 | -1): void;
  /** The window closed: cancel what is loading and empty the pane. */
  close(): void;
}

export interface PreviewPaneOptions {
  /** The search window, whose width the pane widens. */
  root: HTMLElement;
  /** Reads one result; undefined when it is gone. */
  load(hit: PaletteHit): Promise<PreviewDoc | undefined>;
  /** Writes keys as the platform does; used in the button's tooltip. */
  keys: string;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** Whether the window is too narrow for a preview. */
  narrow?: () => boolean;
  onError?(error: unknown): void;
}

/** Puts one line of words in the pane, where the text would be. */
function note(body: HTMLElement, text: string): void {
  body.removeAttribute('aria-busy');
  body.replaceChildren(
    el('p', { className: 'palette-preview-note', textContent: text }),
  );
}

/** A result's identity: kind, id and the message a chat opens at. */
const identity = (hit: PaletteHit) =>
  `${hit.kind}:${hit.id}:${hit.messageId ?? ''}`;

/**
 * The preview beside the search results (#1698): the highlighted result's
 * text, read-only, scrolled to the first match with matches marked. It
 * is off until turned on, then the choice is kept. A row is read only after
 * it stays highlighted for a moment, each read under its own
 * `latestAnswer()`, so moving through rows quickly loads few of them.
 */
export function createPreviewPane(options: PreviewPaneOptions): PreviewPane {
  const { root, storage = localStorage } = options;
  const narrow = options.narrow ?? (() => window.matchMedia(NARROW).matches);
  const loads = latestAnswer();
  const body = el('div', { className: 'palette-preview-body' });
  const element = el('aside', { className: 'palette-preview' }, body);
  element.setAttribute('aria-label', 'Preview');
  const toggleButton = previewButton(() => toggle(), options.keys);
  let on = storage.getItem(PREVIEW_KEY) === 'true';
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** What the pane draws or reads, so the same row is left alone. */
  let current: string | undefined;
  let hit: PaletteHit | undefined;
  let query: FilteredQuery | undefined;
  /** The last result read, drawn again when only the words changed. */
  let last: { id: string; doc: PreviewDoc } | undefined;

  const shown = () => on && !narrow();

  const say = (text: string) => note(body, text);

  const read = (wanted: PaletteHit, asked: FilteredQuery) =>
    readPreview({
      body,
      mine: loads.ask(),
      wanted,
      terms: previewTerms(asked),
      load: options.load,
      onDoc: (doc) => (last = doc && { id: identity(wanted), doc }),
      onError: options.onError,
    });

  /** Reads the highlighted result once it has stayed highlighted a moment. */
  function refresh(): void {
    if (!shown()) {
      clearTimeout(timer);
      timer = undefined;
      return;
    }
    const id = hit && canPreview(hit) ? identity(hit) : '';
    const terms = query ? previewTerms(query) : [];
    const key = `${id}|${terms.join('\u0001')}`;
    // A render that changes nothing leaves a read already waiting alone.
    if (key === current) return;
    clearTimeout(timer);
    timer = undefined;
    loads.drop();
    body.removeAttribute('aria-busy');
    current = key;
    if (!hit || !query || !canPreview(hit)) {
      say(
        hit
          ? 'Commands, open tabs and sites have no preview.'
          : 'Highlight a result to preview it.',
      );
      return;
    }
    // The same result under other words: mark it again, read nothing.
    if (last?.id === id) {
      drawPreview(body, last.doc, terms);
      return;
    }
    const [wanted, asked] = [hit, query];
    timer = setTimeout(() => {
      timer = undefined;
      read(wanted, asked);
    }, PREVIEW_AFTER_MS);
  }

  function paint(): void {
    const visible = shown();
    element.hidden = !visible;
    root.dataset['preview'] = visible ? 'on' : 'off';
    toggleButton.paint(on);
  }

  function toggle(): void {
    on = !on;
    if (on) storage.setItem(PREVIEW_KEY, 'true');
    else storage.removeItem(PREVIEW_KEY);
    current = undefined;
    last = undefined;
    paint();
    if (on) refresh();
    else {
      clearTimeout(timer);
      timer = undefined;
      loads.drop();
      body.removeAttribute('aria-busy');
    }
  }

  paint();
  // A window resized across the width follows at once.
  window.matchMedia(NARROW).addEventListener('change', () => {
    paint();
    current = undefined;
    refresh();
  });
  return {
    element,
    button: toggleButton.element,
    get shown() {
      return shown();
    },
    get available() {
      return !narrow();
    },
    toggle,
    show(next, asked) {
      hit = next;
      query = asked;
      if (element.hidden === shown()) paint();
      refresh();
    },
    scroll(direction) {
      body.scrollBy({ top: direction * body.clientHeight * 0.85 });
    },
    close() {
      clearTimeout(timer);
      timer = undefined;
      loads.drop();
      body.removeAttribute('aria-busy');
      current = undefined;
      last = undefined;
      hit = undefined;
      body.replaceChildren();
    },
  };
}

/**
 * Reads one result into `body`: a loading note, then its text or why there is
 * none. An answer that went stale (another row, or the window closed) is
 * dropped.
 */
function readPreview(read: {
  body: HTMLElement;
  mine: Asked;
  wanted: PaletteHit;
  terms: readonly string[];
  load: PreviewPaneOptions['load'];
  onDoc(doc: PreviewDoc | undefined): void;
  onError: PreviewPaneOptions['onError'];
}): void {
  const { body, mine, terms } = read;
  note(body, 'Loading…');
  body.setAttribute('aria-busy', 'true');
  read.load(read.wanted).then(
    (doc) => {
      if (mine.stale()) return;
      read.onDoc(doc);
      if (doc) {
        body.removeAttribute('aria-busy');
        drawPreview(body, doc, terms);
      } else note(body, 'This result is no longer there.');
    },
    (error: unknown) => {
      if (mine.stale()) return;
      note(body, 'This result can’t be previewed right now.');
      read.onError?.(error);
    },
  );
}
