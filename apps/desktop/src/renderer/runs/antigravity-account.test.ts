// @vitest-environment happy-dom
import {
  DEFAULT_LIMITS,
  NO_GIT,
  OWN_CONNECTIONS,
  type IdentitySetup,
} from '@ariadne/contracts';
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
  setup,
  WORK_ID,
} from './runs-test-setup.ts';

const work = { id: WORK_ID, name: 'Work' };
const identities: IdentitySetup = {
  defaultId: PERSONAL_ID,
  identities: [{ id: PERSONAL_ID, name: 'Personal' }, work].map((identity) => ({
    ...identity,
    connections: OWN_CONNECTIONS,
    git: NO_GIT,
    browserProfile: null,
    limits: DEFAULT_LIMITS,
  })),
};
afterEach(resetIdentities);

it('explains the shared Google sign-in under Agent and still starts the run', async () => {
  useIdentitySetup(identities);
  const t = setup({ remembered: '', identityId: WORK_ID });
  await t.view.show();
  await flush();
  const notice = t.q('.new-run-agent + .antigravity-account');
  expect(notice.hidden).toBe(true);
  const harness = t.q<Picker>('.new-run-harness');
  harness.value = 'antigravity';
  harness.dispatchEvent(new Event('change'));
  expect(notice.hidden).toBe(false);
  expect(notice.textContent).toContain(
    'Antigravity CLI signs in as this computer’s Google account',
  );
  notice.querySelector('button')!.click();
  expect(t.openSettings).toHaveBeenCalledWith('assistant#connection-gemini');
  expect(t.calls.some((c) => c.method === 'runs.start')).toBe(false);
  useIdentitySetup({ ...identities, defaultId: WORK_ID });
  expect(notice.hidden).toBe(true);
  useIdentitySetup(identities);
  expect(notice.hidden).toBe(false);
  t.state.run = makeRun({
    id: NEW_RUN,
    harness: 'antigravity',
    identity: work,
  });
  t.q<HTMLTextAreaElement>('.new-run-prompt').value = 'Check the game';
  t.q<HTMLFormElement>('.new-run').requestSubmit();
  await flush();
  expect(t.calls.find((c) => c.method === 'runs.start')?.params).toMatchObject({
    harness: 'antigravity',
  });
});

it('explains a second Antigravity run only while it will run on this computer', async () => {
  useIdentitySetup(identities);
  const t = setup({ remembered: '', identityId: WORK_ID, cloudReady: true });
  await t.view.show();
  await flush();
  const notice = t.q('.new-run .antigravity-account');
  const second = t.q<Picker>('.new-run-also');
  second.value = 'antigravity';
  second.dispatchEvent(new Event('change'));
  expect(notice.hidden).toBe(false);
  const worksAs = t.q<Picker>('.new-run-identity');
  worksAs.value = PERSONAL_ID;
  worksAs.dispatchEvent(new Event('change'));
  expect(notice.hidden).toBe(true);
  worksAs.value = '';
  worksAs.dispatchEvent(new Event('change'));
  expect(notice.hidden).toBe(false);
  const where = t.q<Picker>('.new-run-where');
  where.value = 'cloud';
  where.dispatchEvent(new Event('change'));
  expect(notice.hidden).toBe(true);
});

it('uses the recorded run identity even when the project now uses the default', async () => {
  const t = setup({ run: makeRun({ harness: 'antigravity', identity: work }) });
  await t.view.show();
  await flush();
  const notice = t.q('.run-identity + .antigravity-account');
  expect(notice.hidden).toBe(true);
  useIdentitySetup(identities);
  expect(notice.hidden).toBe(false);
  expect(t.q('.run-identity').textContent).toContain('Works as Work');
  notice.querySelector('button')!.click();
  expect(t.openSettings).toHaveBeenCalledWith('assistant#connection-gemini');
  useIdentitySetup({ ...identities, defaultId: WORK_ID });
  expect(notice.hidden).toBe(true);
});
