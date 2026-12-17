import { joinCall } from '../calendars/event-details.ts';
import type { PaletteHit } from '../palette-hits.ts';
import type { SecondAction } from '../palette-types.ts';
import type { Shell } from '../shell.ts';

/** A row's second action (Ctrl+Enter): a page in a new window, a call joined. */
export function secondAction(
  shell: Shell,
  hit: PaletteHit,
): SecondAction | undefined {
  if (hit.kind === 'page')
    return {
      label: 'New window',
      run: () => {
        // The other window loads the page from the host: send edits first.
        void shell
          .saveAll()
          .then(() => shell.api.openPageWindow(hit.id))
          .catch(shell.showError);
      },
    };
  const event = hit.event;
  if (event?.callUrl)
    return {
      label: 'Join call',
      run: () => joinCall(shell.api, event, shell.showError),
    };
  return undefined;
}
