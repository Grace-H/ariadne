// @vitest-environment happy-dom
import { beforeEach, expect, it } from 'vitest';
import type { Picker } from '../picker/picker.ts';
import { flush, resetClock, setup } from './runs-test-setup.ts';

beforeEach(resetClock);

const shot = () =>
  new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'shot.png', {
    type: 'image/png',
  });

async function form() {
  const t = setup({ remembered: '' });
  await t.view.show();
  await flush();
  const input = t.q<HTMLTextAreaElement>('.new-run-prompt');
  input.value = 'Look';
  const submit = () => t.q<HTMLFormElement>('.new-run').requestSubmit();
  const sent = () => t.calls.find((c) => c.method === 'runs.start')?.params;
  return { ...t, input, submit, sent };
}

it('pastes a screenshot, warns for other agents and sends it after switching back', async () => {
  const t = await form();
  const paste = (text: string) =>
    t.input.dispatchEvent(
      Object.assign(new Event('paste', { cancelable: true }), {
        clipboardData: { files: [shot()], getData: () => text },
      }),
    );
  expect(paste('Words')).toBe(true);
  expect(paste('')).toBe(false);
  await flush();
  const agent = t.q<Picker>('.new-run-harness');
  agent.value = 'gemini';
  agent.dispatchEvent(new Event('change'));
  expect(t.q('.run-picture').textContent).toContain(
    'Gemini CLI can’t take pictures',
  );
  t.submit();
  expect(t.sent()).toBeUndefined();
  agent.value = 'claude';
  agent.dispatchEvent(new Event('change'));
  t.submit();
  await flush();
  expect(t.sent()).toMatchObject({
    prompt: 'Look',
    harness: 'claude',
    pictures: [{ mediaType: 'image/png', data: 'iVBORw0KGgo=' }],
  });
  expect(t.root.querySelector('.run-picture')).toBeNull();
});

it('takes a drop and a picked file, and removes only the chosen chip', async () => {
  const t = await form();
  t.q('.new-run').dispatchEvent(
    Object.assign(new Event('drop'), {
      dataTransfer: { types: ['Files'], files: [shot()] },
    }),
  );
  const picker = t.q<HTMLInputElement>('.run-pictures input');
  Object.defineProperty(picker, 'files', {
    value: [new File([new Uint8Array([255, 216, 255])], 'pic.jpg')],
  });
  picker.dispatchEvent(new Event('change'));
  await flush();
  expect(t.root.querySelectorAll('.run-picture')).toHaveLength(2);
  t.q('.run-picture button').click();
  t.submit();
  await flush();
  expect(t.sent()).toMatchObject({
    pictures: [{ mediaType: 'image/jpeg', data: '/9j/' }],
  });
});

it('rejects oversized drops before reading and caps repeated drops', async () => {
  const t = await form();
  function drop(...files: File[]) {
    t.q('.new-run').dispatchEvent(
      Object.assign(new Event('drop'), {
        dataTransfer: { types: ['Files'], files },
      }),
    );
  }
  drop(new File([new Uint8Array(3_750_001)], 'large.png'));
  expect(t.q('.run-picture-error').textContent).toContain('3.75 MB');
  expect(t.root.querySelector('.run-picture')).toBeNull();
  drop(shot(), shot());
  drop(shot(), shot(), shot());
  await flush();
  expect(t.root.querySelectorAll('.run-picture')).toHaveLength(4);
  expect(t.q('.run-picture-error').textContent).toContain('four pictures');
});
