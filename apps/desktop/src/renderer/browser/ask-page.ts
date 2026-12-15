import {
  MAX_CLIP_TITLE,
  MAX_WEB_ATTACHMENT_CHARS,
  WebUrl,
} from '@ariadne/contracts';
import type { BrowserTab } from '../../browser-tabs/browser-state.ts';
import { iconButton, setIcon } from '../icons.ts';
import { latestAnswer } from '../latest-answer.ts';
import type { BrowserViewOptions } from './browser-view.ts';

const TITLE = 'Ask about this page';

export function wireAskPage(
  { api, assistant, onNotice, onError }: BrowserViewOptions,
  clip: HTMLButtonElement,
  active: () => BrowserTab | undefined,
) {
  const button = iconButton('chat', TITLE);
  clip.before(button);
  const requests = latestAnswer();
  let reading: BrowserTab | undefined;

  function render(): void {
    const tab = active();
    const ready =
      tab &&
      !tab.loading &&
      !tab.error &&
      !tab.asleep &&
      WebUrl.safeParse(tab.url).success;
    if (
      reading &&
      (!ready || tab.id !== reading.id || tab.url !== reading.url)
    ) {
      requests.drop();
      reading = undefined;
    }
    button.disabled = !ready;
    button.setAttribute('aria-disabled', String(!ready || !!reading));
    setIcon(button, 'chat', reading ? 'Reading this page…' : TITLE);
  }

  async function ask(): Promise<void> {
    const tab = active();
    if (!tab || button.disabled || reading) return;
    if (!assistant.connected) {
      onNotice('Reconnect to the host to ask about this page.');
      return;
    }
    const request = requests.ask();
    reading = tab;
    render();
    try {
      const page = await api.readClip({ id: tab.id, mode: 'article' });
      if (request.stale() || page.url !== tab.url) return;
      if (!page.markdown.trim()) {
        onNotice('No readable text on this page. Try another page.');
        return;
      }
      assistant.askAboutWebPage({
        kind: 'web',
        id: page.url,
        title: (page.title.trim() || page.url).slice(0, MAX_CLIP_TITLE),
        text: page.markdown.slice(0, MAX_WEB_ATTACHMENT_CHARS),
      });
      if (page.truncated || page.markdown.length > MAX_WEB_ATTACHMENT_CHARS)
        onNotice('Only the start of this long page was attached.');
    } catch (error) {
      if (!request.stale()) onError(error);
    } finally {
      if (!request.stale()) {
        reading = undefined;
        render();
      }
    }
  }

  const run = () => void ask();
  button.addEventListener('click', run);
  assistant.commands.add({
    id: 'browser.ask',
    title: TITLE,
    keywords: ['assistant', 'browser', 'web', 'chat'],
    enabled: () => !button.disabled && !reading && assistant.connected,
    run,
  });
  render();
  return { render };
}
