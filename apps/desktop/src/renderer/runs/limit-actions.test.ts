// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { RUN, flush, makeRun, resetClock, setup } from './runs-test-setup.ts';

// The Continue on… menu floats as a popover, which this DOM may lack.
HTMLElement.prototype.showPopover ??= function show() {};
HTMLElement.prototype.hidePopover ??= function hide() {};

const waiting = () =>
  makeRun({
    status: 'limited',
    limitResumesAt: '2099-12-16T15:40:00.000Z',
    limitWait: {
      retryAt: '2099-12-16T15:40:30.000Z',
      since: '2026-12-16T11:00:00.000Z',
      tries: 0,
      replyWaits: false,
    },
  });

describe('a run waiting for its limit', () => {
  beforeEach(resetClock);

  it('offers Resume now, Continue on… and Stop waiting in its header', async () => {
    const t = setup({ run: waiting() });
    await t.view.show();
    await flush();
    expect(t.q('.run-status').textContent).toMatch(
      /^Waiting for limit · resumes /,
    );
    expect(t.q('.run-stop').textContent).toBe('Stop waiting');
    expect(t.q('.run-continue-on').hidden).toBe(false);
    t.q('.run-resume').click();
    await flush();
    expect(t.calls.at(-1)).toEqual({
      method: 'runs.resumeNow',
      params: { id: RUN },
    });
    expect(t.q('.run-resume').hidden).toBe(true);
  });

  it('continues on another tool from the header menu', async () => {
    const t = setup({ run: waiting() });
    await t.view.show();
    await flush();
    t.q('.run-continue-on').click();
    const items = [
      ...t.root.querySelectorAll<HTMLElement>(
        '.run-continue-menu [role="menuitem"], .run-continue-menu [role="menuitemradio"]',
      ),
    ];
    const codex = items.find((item) => item.textContent.startsWith('Codex'));
    expect(codex).toBeDefined();
    codex?.click();
    await flush();
    expect(t.calls.at(-1)).toEqual({
      method: 'runs.continueOn',
      params: { id: RUN, connection: 'codex' },
    });
  });

  it('offers the same from the row menu, by the keyboard', async () => {
    const t = setup({ run: waiting() });
    await t.view.show();
    await flush();
    const row = t.q<HTMLElement>(`.runs-item[data-run-id="${RUN}"]`);
    row.focus();
    row.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'F10',
        shiftKey: true,
        bubbles: true,
      }),
    );
    const menu = t.q('.runs-row-menu');
    expect(menu.hidden).toBe(false);
    const labels = [...menu.querySelectorAll('[role="menuitem"]')].map(
      (item) => item.textContent,
    );
    expect(labels[0]).toBe('Resume now');
    expect(labels.at(-1)).toBe('Stop waiting');
    expect(labels).toContain('Codex');
    [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .at(-1)
      ?.click();
    await flush();
    expect(t.calls.at(-1)).toEqual({
      method: 'runs.stop',
      params: { id: RUN },
    });
  });

  it('opens no row menu for a run that is working', async () => {
    const t = setup({ run: makeRun({ status: 'running' }) });
    await t.view.show();
    await flush();
    const row = t.q<HTMLElement>(`.runs-item[data-run-id="${RUN}"]`);
    row.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    );
    expect(t.q('.runs-row-menu').hidden).toBe(true);
  });
});
