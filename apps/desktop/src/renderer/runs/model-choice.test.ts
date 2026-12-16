// @vitest-environment happy-dom
import { DEFAULT_LIMITS, NO_GIT, OWN_CONNECTIONS } from '@ariadne/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { useConnectionNames } from '../connection-names.ts';
import {
  resetIdentities,
  useIdentitySetup,
} from '../identities/identity-setup.ts';
import type { Picker } from '../picker/picker.ts';
import { WORK_ID, flush, resetClock, setup } from './runs-test-setup.ts';

// The project commands menu floats as a popover, which this DOM may lack.
HTMLElement.prototype.showPopover ??= function show() {};
HTMLElement.prototype.hidePopover ??= function hide() {};

describe('the model choice in the new run form', () => {
  beforeEach(resetClock);

  it('keeps the model the user picked when an identity or name event arrives', async () => {
    const t = setup({ remembered: '' });
    await t.view.show();
    await flush();
    const model = t.q<Picker>('.new-run-model');
    model.value = 'opus';
    model.dispatchEvent(new Event('change'));
    // The host sends the same setup again, and the connection names.
    useIdentitySetup({
      defaultId: WORK_ID,
      identities: [
        {
          id: WORK_ID,
          name: 'Work',
          git: NO_GIT,
          browserProfile: null,
          limits: DEFAULT_LIMITS,
          connections: OWN_CONNECTIONS,
        },
      ],
    });
    useConnectionNames({});
    await flush();
    expect(model.value).toBe('opus');
    resetIdentities();
  });

  it('asks again for the models when the identity changes the connection while a list is on its way', async () => {
    const work = 'copilot-0a1b2c3d';
    const setupOf = (copilot: 'copilot' | `copilot-${string}`) => ({
      defaultId: WORK_ID,
      identities: [
        {
          id: WORK_ID,
          name: 'Work',
          git: NO_GIT,
          browserProfile: null,
          limits: DEFAULT_LIMITS,
          connections: { ...OWN_CONNECTIONS, copilot },
        },
      ],
    });
    useIdentitySetup(setupOf(work));
    const t = setup({ remembered: '' });
    await t.view.show();
    const harness = t.q<Picker>('.new-run-harness');
    harness.value = 'copilot';
    let late!: () => void;
    t.gates['runs.models'] = new Promise((resolve) => (late = resolve));
    harness.dispatchEvent(new Event('change'));
    await flush();
    // The identity changes while the first answer is still on its way.
    delete t.gates['runs.models'];
    useIdentitySetup(setupOf('copilot'));
    await flush();
    late();
    await flush();
    const calls = t.calls.filter((call) => call.method === 'runs.models');
    expect(calls.at(-1)?.params).toEqual({ harness: 'copilot' });
    resetIdentities();
  });
});
