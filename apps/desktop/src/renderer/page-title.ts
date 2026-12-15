import { MAX_PAGE_TITLE_CHARS } from '@ariadne/contracts';
import { refreshEditorLabel } from '@ariadne/editor';
import type { Shell } from './shell.ts';

/** Enforce the same limit on native edits and renames queued by other views. */
export function bindPageTitle(
  shell: Shell,
  titleInput: HTMLTextAreaElement,
  onTitleTyped: () => void,
  onTitleStored: () => void,
) {
  limitPageTitle(titleInput, shell);

  /** A row edit can reach the same queue without going through the title field. */
  function repairTitle(id: string, original: string): string {
    if (original.length <= MAX_PAGE_TITLE_CHARS) return original;
    const title = shortenTitle(original);
    shell.pendingRenames.set(id, title);
    const page = shell.pages.find((p) => p.id === id);
    if (page) page.title = title;
    if (shell.current?.id === id) {
      // Never move the caret of a field the user is typing in.
      if (document.activeElement !== titleInput) titleInput.value = title;
      onTitleTyped();
      refreshEditorLabel(shell.current.editor);
    }
    shell.renderTree();
    titleNotice(shell, original);
    return title;
  }

  return async function saveTitle(id: string, original: string): Promise<void> {
    const { pendingRenames } = shell;
    const title = repairTitle(id, original);
    try {
      await shell.api.call('pages.rename', { id, title });
    } catch (error) {
      // Only a validation refusal is permanent. Keep retrying offline edits.
      if (
        !(error instanceof Error) ||
        !/(^|: )invalid_params: /.test(error.message)
      ) {
        throw error;
      }
      if (pendingRenames.get(id) !== title) return;
      pendingRenames.delete(id);
      // The title is capped before sending, so a validation refusal is a title
      // problem in practice; the notice words it that way.
      titleNotice(shell, original, true);
      shell.run(
        shell.refresh().then(() => {
          // Show the saved name again, unless the user is typing in the field.
          const page = shell.pages.find((p) => p.id === id);
          if (
            page &&
            shell.current?.id === id &&
            document.activeElement !== titleInput &&
            !pendingRenames.has(id)
          ) {
            titleInput.value = page.title;
            onTitleTyped();
          }
        }),
      );
      return;
    }
    shell.renames.drop();
    onTitleStored();
    // Keep a newer title typed while this one was on its way.
    if (pendingRenames.get(id) === title) pendingRenames.delete(id);
  };
}

// Keep native paste and undo. Chromium clips before firing input (and fires
// no input at all when the title is already full).
function limitPageTitle(field: HTMLTextAreaElement, shell: Shell): void {
  field.maxLength = MAX_PAGE_TITLE_CHARS;
  field.addEventListener('paste', (event) => {
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    const before = field.value.slice(0, field.selectionStart);
    const after = field.value.slice(field.selectionEnd);
    if (before.length + text.length + after.length > field.maxLength) {
      titleNotice(shell, before + text + after);
    }
  });
  // Programmatic input can bypass maxlength.
  field.addEventListener('input', () => {
    if (field.value.length <= field.maxLength) return;
    titleNotice(shell, field.value);
    field.value = shortenTitle(field.value);
  });
}

function shortenTitle(title: string): string {
  // Don't leave half of a supplementary character at the cut.
  return title.slice(0, MAX_PAGE_TITLE_CHARS).replace(/[\uD800-\uDBFF]$/, '');
}

function titleNotice(shell: Shell, original: string, rejected = false): void {
  const name =
    original.length > 40 ? original.slice(0, 40).trimEnd() + '…' : original;
  shell.showNotice(
    rejected
      ? `Couldn’t save “${name}”. Copy the title and edit it on the page.`
      : `“${name}” was shortened. Page titles can have up to ${MAX_PAGE_TITLE_CHARS} characters.`,
    {
      label: 'Copy full title',
      run: () => shell.run(shell.api.copyText(original)),
    },
  );
}
