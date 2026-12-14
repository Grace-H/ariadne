import {
  sameSetting,
  SettingChange,
  type GeneralSettings,
} from '@ariadne/contracts';
import { z } from 'zod';
import type { Settings } from '../settings/store.ts';
import { RpcError } from '../rpc.ts';
import type { NewChange } from './changes.ts';

export const SettingUndo = z.object({
  kind: z.literal('setting-changed'),
  before: SettingChange,
  after: SettingChange,
});

const labels: Record<keyof GeneralSettings, string> = {
  theme: 'Theme',
  accent: 'Accent',
  contrast: 'Contrast',
  pageFont: 'Page font',
  textSize: 'Text size',
  meetingAlert: 'Notify before meetings',
};

/** A setting's value in words, for the line under the reply. */
function wording(value: SettingChange['value']): string {
  if (value === null) return 'Off';
  if (typeof value === 'object') return value.installed;
  return typeof value === 'number' ? value + ' min' : value;
}

export function watchSetting(
  { settings }: { settings?: Settings | undefined },
  args: unknown,
) {
  const parsed = SettingChange.safeParse(args);
  if (!settings || !parsed.success) return () => undefined;
  const { setting } = parsed.data;
  const read = () =>
    SettingChange.parse({ setting, value: settings.get()[setting] });
  const before = read();
  return (): NewChange | undefined => {
    const after = read();
    if (sameSetting(before, after)) return undefined;
    const choice = wording(after.value);
    return {
      summary: 'Changed',
      ref: {
        kind: 'settings',
        id: setting === 'meetingAlert' ? 'notifications' : 'appearance',
        title: labels[setting] + ' to ' + choice,
      },
      undo: { kind: 'setting-changed', before, after },
    };
  };
}

export function undoSetting(
  settings: Settings | undefined,
  { before, after }: z.infer<typeof SettingUndo>,
) {
  if (!settings || before.setting !== after.setting)
    throw new RpcError('bad_request', 'This setting is unavailable.');
  if (!sameSetting(settings.get()[after.setting], after.value))
    throw new RpcError('bad_request', 'This setting has changed since.');
  settings.change(before);
}
