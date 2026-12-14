import {
  DisplaySettings,
  type GeneralSettings,
  sameSetting,
  type MeetingAlertSetting,
  type SettingChange,
} from '@ariadne/contracts';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import type { CalendarTools } from '../calendars/mcp.ts';
import { RpcError } from '../rpc.ts';

const defaults: DisplaySettings = {
  theme: 'system',
  accent: 'monochrome',
  contrast: 'standard',
  textSize: 'standard',
  pageFont: 'sans',
};

export class Settings {
  readonly #file: string | undefined;
  readonly #alerts: Pick<CalendarTools, 'alertSetting' | 'setAlertSetting'>;
  readonly #publish: (display: DisplaySettings) => void;
  #saved: Partial<DisplaySettings> = {};

  constructor(
    folder: string | undefined,
    alerts: Pick<CalendarTools, 'alertSetting' | 'setAlertSetting'>,
    publish: (display: DisplaySettings) => void,
  ) {
    this.#alerts = alerts;
    this.#publish = publish;
    if (folder) {
      this.#file = join(folder, 'appearance.json');
      try {
        const raw = readFileSync(this.#file, 'utf8');
        this.#saved = DisplaySettings.partial().parse(
          JSON.parse(raw),
        ) as Partial<DisplaySettings>;
      } catch (error) {
        if (!(
          error instanceof Error &&
          'code' in error &&
          error.code === 'ENOENT'
        ))
          console.warn('[settings] Could not load appearance', error);
      }
    }
  }

  /**
   * Takes an older desktop's theme.json choices for every setting the host
   * has none for yet; what it already holds always wins, so a second window
   * with other values changes nothing.
   */
  adopt(initial: DisplaySettings): void {
    if (!DisplaySettings.safeParse(this.#saved).success)
      this.#save({ ...initial, ...this.#saved });
  }

  get(): GeneralSettings {
    return {
      ...defaults,
      ...this.#saved,
      meetingAlert: this.#alerts.alertSetting().minutes,
    };
  }

  change({ setting, value }: SettingChange): GeneralSettings {
    if (sameSetting(this.get()[setting], value)) return this.get();
    if (setting === 'meetingAlert') this.#setAlert(value);
    else {
      this.#save({ ...this.#saved, [setting]: value });
      this.#publish({ ...defaults, ...this.#saved });
    }
    return this.get();
  }

  #setAlert(minutes: MeetingAlertSetting) {
    try {
      this.#alerts.setAlertSetting({ minutes });
    } catch (error) {
      if (error instanceof RpcError) throw error;
      throw new RpcError(
        'bad_request',
        'Could not save the meeting alert. Check the workspace folder and free disk space.',
      );
    }
  }

  #save(next: Partial<DisplaySettings>) {
    if (this.#file) {
      try {
        const temp = this.#file + '.tmp';
        writeFileSync(temp, JSON.stringify(next));
        renameSync(temp, this.#file);
      } catch {
        throw new RpcError(
          'bad_request',
          'Could not save appearance. Check the workspace folder and free disk space.',
        );
      }
    }
    this.#saved = next;
  }
}
