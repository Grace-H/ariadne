import { el } from '../../dom.ts';
import { $, type Shell } from '../../shell.ts';

export interface ArchivedNote {
  /** Shows or hides the mark for the open page. */
  render(): void;
  setConnected(connected: boolean): void;
}

/**
 * The open page's header says when it is archived and offers Restore, since
 * search and links open archived pages that the tree doesn't show (#1226).
 */
export function createArchivedNote(
  shell: Shell,
  restore: (id: string) => Promise<void>,
): ArchivedNote {
  const note = $('#page-archived');
  const text = el('span', { textContent: 'Archived' });
  const button = el('button', {
    type: 'button',
    className: 'quiet small',
    textContent: 'Restore',
    title: 'Put this page back in the tree',
  });
  note.append(text, button);
  button.addEventListener('click', () => {
    const id = shell.current?.id;
    if (id) shell.run(restore(id));
  });
  return {
    render() {
      const page = shell.pages.find((p) => p.id === shell.current?.id);
      note.hidden = page?.archivedAt == null;
    },
    setConnected(connected) {
      button.disabled = !connected;
    },
  };
}
