// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { flush, makeRun, RUN, setup } from './runs-test-setup.ts';

async function open(missing = true) {
  const t = setup({ run: makeRun({ status: 'done' }) });
  t.state.missing = missing;
  await t.view.show();
  await flush();
  const notice = t.q('.run-missing-folder');
  return {
    ...t,
    notice,
    find: t.q('.run-missing-folder button'),
    remove: t.q('.run-missing-folder .danger'),
  };
}

it('shows recovery on open, allows cancellation and updates the header after a pick', async () => {
  const t = await open();
  expect(t.notice.hidden).toBe(false);
  expect(t.notice.textContent).toContain('This run’s folder is gone');
  t.find.click();
  await flush();
  expect(t.notice.hidden).toBe(false);
  expect(t.calls.some((c) => c.method === 'runs.findFolder')).toBe(false);
  t.api.pickFolders.mockResolvedValueOnce(['/moved']);
  t.find.click();
  await flush();
  expect(t.q('.run-folder').textContent).toContain('/moved');
  expect(t.notice.hidden).toBe(true);
  expect(document.activeElement).toBe(t.q('.run-reply-input'));
});

it('keeps the draft and offers recovery if the folder disappears before Send', async () => {
  const t = await open(false);
  expect(t.notice.hidden).toBe(true);
  t.state.missing = true;
  const input = t.q<HTMLTextAreaElement>('.run-reply-input');
  input.value = 'Keep going';
  input.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }),
  );
  await flush();
  expect(t.errors).toEqual([]);
  expect(t.notice.hidden).toBe(false);
  expect(input.value).toBe('Keep going');
});

it('confirms removal and closes the run when the host broadcasts its removal', async () => {
  const t = await open();
  t.remove.click();
  expect(t.remove.textContent).toBe('Confirm removal');
  expect(t.view.shownRun).toBe(RUN);
  t.remove.click();
  await flush();
  expect(t.view.shownRun).toBeUndefined();
  expect(t.root.querySelector('[data-run-id]')).toBeNull();
  expect(document.activeElement).toBe(t.q('.runs-new'));
});
