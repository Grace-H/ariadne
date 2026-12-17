// @vitest-environment happy-dom
import { DEFAULT_LIMITS, NO_GIT, OWN_CONNECTIONS } from '@ariadne/contracts';
import { afterEach, expect, it } from 'vitest';
import {
  resetIdentities,
  useIdentitySetup,
} from '../identities/identity-setup.ts';
import type { Picker } from '../picker/picker.ts';
import {
  flush,
  makeRun,
  NEW_RUN,
  PERSONAL_ID,
  WORK_ID,
  setup,
} from './runs-test-setup.ts';

afterEach(resetIdentities);

it('switches the model list and queues one run as Work', async () => {
  const personal = {
    id: PERSONAL_ID,
    name: 'Personal',
    connections: OWN_CONNECTIONS,
    git: NO_GIT,
    browserProfile: null,
    limits: DEFAULT_LIMITS,
  };
  const claude = 'claude-0a1b2c3d';
  useIdentitySetup({
    defaultId: PERSONAL_ID,
    identities: [
      personal,
      {
        ...personal,
        id: WORK_ID,
        name: 'Work',
        connections: { ...OWN_CONNECTIONS, claude },
      },
    ],
  });
  const t = setup({ remembered: '' });
  await t.view.show();
  await flush();
  const picker = t.q<Picker>('.new-run-identity');
  expect(picker.choices[0]?.text).toBe('Personal (project)');
  picker.value = WORK_ID;
  picker.dispatchEvent(new Event('change'));
  await flush();
  expect(
    t.calls.filter((c) => c.method === 'runs.models').at(-1)?.params,
  ).toEqual({ harness: 'claude', connection: claude });
  t.state.run = makeRun({
    id: NEW_RUN,
    status: 'queued',
    updatedAt: '2026-12-10T12:00:00.000Z',
    identity: { id: WORK_ID, name: 'Work', chosen: true },
  });
  t.q<HTMLTextAreaElement>('.new-run-prompt').value = 'Jump';
  t.q('.new-run-queue').click();
  await flush();
  expect(t.calls.find((c) => c.method === 'runs.start')?.params).toMatchObject({
    queue: true,
    identityId: WORK_ID,
  });
  expect(picker.value).toBe('');
  t.emit({ type: 'event', event: 'runs.changed', data: { run: t.state.run } });
  expect(t.q('.runs-item-meta').textContent).toContain('Works as Work');
  await t.view.show({ run: NEW_RUN });
  await flush();
  expect(t.q('.run-identity').textContent).toContain(
    'Works as Work (chosen for this run)',
  );
});
