import type { BrowserTab } from '../../browser-tabs/browser-state.ts';
import type { ReaderArticle } from '../../browser-tabs/reader.ts';
import type { AriadneBridge } from '../../ipc.ts';
import type { CommandRegistry } from '../commands/registry.ts';
import { el, button } from '../dom.ts';
import { iconButton } from '../icons.ts';
import { latestAnswer } from '../latest-answer.ts';
import type { BrowserDom } from './browser-dom.ts';
import type { FindBar } from './find-bar.ts';
import { thumbnailUrl } from './share-picker.ts';

interface ReaderOptions {
  dom: BrowserDom;
  api: Pick<AriadneBridge, 'readArticle'>;
  commands: CommandRegistry;
  visible(): boolean;
  active(): BrowserTab | undefined;
  layout(): void;
  findBar: FindBar;
}

function textSize(article: HTMLElement) {
  const less = iconButton('minus', 'Smaller text');
  const more = iconButton('plus', 'Larger text');
  const reset = button('100%', () => change(0), {
    className: 'quiet small',
    title: 'Reset text size',
  });
  function change(step: number) {
    article.dataset.size = String(step);
    reset.textContent = 100 + step * 10 + '%';
    if (
      (step <= -2 && document.activeElement === less) ||
      (step >= 5 && document.activeElement === more)
    )
      reset.focus();
    less.disabled = step <= -2;
    more.disabled = step >= 5;
  }
  less.addEventListener('click', () =>
    change(Number(article.dataset.size) - 1),
  );
  more.addEventListener('click', () =>
    change(Number(article.dataset.size) + 1),
  );
  change(0);
  return el('div', { className: 'reader-size' }, less, reset, more);
}

export function createReader(options: ReaderOptions) {
  const { dom, api, commands, layout } = options;
  const toggle = dom.reader;
  const article = el('article');
  const status = el('p');
  status.setAttribute('role', 'status');
  const controls = textSize(article);
  const back = button('Back to page', () => close(true), {
    className: 'quiet small',
    title: 'Back to page (Esc)',
  });
  const bar = el('div', { className: 'reader-bar' }, controls, back);
  const scroll = el(
    'div',
    { className: 'reader-scroll', tabIndex: 0 },
    status,
    article,
  );
  scroll.setAttribute('aria-label', 'Reader view');
  const panel = el(
    'section',
    { className: 'browser-reader', hidden: true },
    bar,
    scroll,
  );
  dom.page.append(panel);
  const urls: string[] = [];
  let source: BrowserTab | undefined;
  const request = latestAnswer();
  toggle.setAttribute('aria-pressed', 'false');
  toggle.disabled = true;

  function close(focus = false) {
    if (!source) return;
    source = undefined;
    request.drop();
    panel.hidden = true;
    toggle.setAttribute('aria-pressed', 'false');
    article.replaceChildren();
    for (const url of urls) URL.revokeObjectURL(url);
    urls.length = 0;
    layout();
    if (focus) toggle.focus();
  }

  function show(data: ReaderArticle) {
    if (!data.blocks.length) {
      status.textContent =
        'No article found on this page. Try a story or a blog post.';
      return;
    }
    status.hidden = true;
    controls.hidden = false;
    fillArticle(article, data, urls);
  }

  async function open(tab: BrowserTab) {
    options.findBar.close(false);
    source = tab;
    toggle.setAttribute('aria-pressed', 'true');
    status.hidden = false;
    controls.hidden = true;
    status.textContent = 'Finding the article…';
    panel.hidden = false;
    scroll.scrollTop = 0;
    layout();
    scroll.focus();
    const asked = request.ask();
    const data = await api.readArticle(tab.id).catch(() => undefined);
    if (asked.stale()) return;
    if (data) show(data);
    else
      status.textContent =
        'Couldn’t read this page. Return to the page and try again.';
  }
  function run() {
    const tab = options.active();
    if (source) close(true);
    else if (tab && !toggle.disabled) void open(tab);
  }
  commands.add({
    id: 'browser.reader',
    title: 'Reader view',
    key: 'shift+y',
    enabled: () => options.visible() && !toggle.disabled,
    run,
  });
  toggle.addEventListener('click', run);
  dom.page.closest('section')?.addEventListener('keydown', (event) => {
    if (source && event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      close(true);
    }
  });
  return {
    get open() {
      return !!source;
    },
    close,
    render(tab: BrowserTab | undefined) {
      toggle.disabled = !tab?.url || !!tab.error || tab.loading || tab.asleep;
      // Loading alone (a hash change starts one) keeps it open; leaving the
      // page, an error or sleep closes it.
      if (
        source &&
        (!tab?.url ||
          tab.error ||
          tab.asleep ||
          source.id !== tab.id ||
          withoutHash(source.url) !== withoutHash(tab.url))
      )
        close();
    },
  };
}

/** A page's address without its `#fragment`: a hash change is the same page. */
function withoutHash(url: string): string {
  const at = url.indexOf('#');
  return at === -1 ? url : url.slice(0, at);
}

function fillArticle(
  article: HTMLElement,
  data: ReaderArticle,
  urls: string[],
) {
  if (data.title) article.append(el('h1', {}, data.title));
  if (data.author)
    article.append(el('p', { className: 'reader-author' }, data.author));
  let list: HTMLElement | undefined;
  for (const item of data.blocks) {
    // Consecutive items share one list, so screen readers hear it as one.
    if (item.kind !== 'li') list = undefined;
    if (item.kind === 'img') {
      const src = thumbnailUrl(item.jpeg);
      if (src) {
        urls.push(src);
        article.append(el('img', { src, alt: item.text }));
      } else if (item.text) article.append(el('figcaption', {}, item.text));
    } else if (item.kind === 'li') {
      if (!list) article.append((list = el('ul')));
      list.append(el('li', {}, item.text));
    } else article.append(el(item.kind, {}, item.text));
  }
  if (data.truncated)
    article.append(
      el(
        'p',
        { className: 'reader-author' },
        'This article is long. Return to the page to keep reading.',
      ),
    );
}
