import {
  MAX_FILE_BYTES,
  MAX_PICTURE_BYTES,
  MAX_RUN_PICTURES,
  RunPictureType,
  sniffImageType,
  type RunPicture,
} from '@ariadne/contracts';
import { toBase64 } from '@ariadne/editor';
import { attachFiles } from '../../attach-files.ts';
import { button, el } from '../../dom.ts';
import { iconButton } from '../../icons.ts';

interface Chip {
  element: HTMLElement;
  note: HTMLElement;
  size: number;
  picture?: RunPicture;
}

async function readPicture(file: File): Promise<RunPicture | undefined> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = RunPictureType.safeParse(sniffImageType(bytes));
  if (!type.success) return undefined;
  return { mediaType: type.data, data: toBase64(bytes) };
}

/** Pictures stay with this draft until the host accepts it. */
export function createRunPictures(
  input: HTMLTextAreaElement,
  form: HTMLElement,
  changed: () => void,
) {
  const chips = new Set<Chip>();
  const picker = el('input', {
    type: 'file',
    hidden: true,
    multiple: true,
    accept: RunPictureType.options.join(','),
  });
  const attach = button('Add pictures', () => picker.click(), {
    className: 'quiet small',
    title: 'Pick, paste or drop PNG, JPEG or WebP pictures',
  });
  const status = el('span', { className: 'run-picture-error', role: 'status' });
  const element = el(
    'div',
    { className: 'run-pictures' },
    picker,
    attach,
    status,
  );

  function remove(chip: Chip) {
    chips.delete(chip);
    chip.element.remove();
    status.textContent = '';
  }

  function tryAdd(file: File) {
    const total = [...chips].reduce((sum, chip) => sum + chip.size, 0);
    if (chips.size >= MAX_RUN_PICTURES) return 'Add up to four pictures.';
    if (file.size > MAX_PICTURE_BYTES) return 'Choose a picture up to 3.75 MB.';
    if (total + file.size > MAX_FILE_BYTES)
      return 'Pictures can total up to 5 MiB.';
    const name = file.name || 'Pasted picture';
    const close = iconButton('close', 'Remove ' + name);
    // The shared status below is the one live region; chip notes are plain text.
    const note = el('span', { className: 'run-picture-note' });
    const chip: Chip = {
      element: el(
        'span',
        { className: 'run-picture' },
        el('span', { textContent: name, title: name }),
        note,
        close,
      ),
      note,
      size: file.size,
    };
    close.addEventListener('click', () => {
      remove(chip);
      input.focus();
      changed();
    });
    chips.add(chip);
    element.insertBefore(chip.element, status);
    void readPicture(file).then(
      (picture) => {
        if (!chips.has(chip)) return;
        if (picture) chip.picture = picture;
        else {
          remove(chip);
          status.textContent = 'Choose a PNG, JPEG or WebP picture.';
        }
        changed();
      },
      () => {
        if (!chips.has(chip)) return;
        remove(chip);
        status.textContent = 'Couldn’t read this picture. Try another file.';
        changed();
      },
    );
    return undefined;
  }

  function addFiles(files: File[]) {
    status.textContent = '';
    for (const file of files) {
      const problem = tryAdd(file);
      if (problem) {
        status.textContent = problem;
        break;
      }
    }
    changed();
  }

  attachFiles(input, form, addFiles);
  picker.addEventListener('change', () => {
    addFiles([...(picker.files ?? [])]);
    picker.value = '';
    input.focus();
  });
  return {
    element,
    ready(problem: string | undefined) {
      for (const chip of chips) {
        const text = problem ?? (chip.picture ? '' : 'Reading…');
        if (chip.note.textContent !== text) chip.note.textContent = text;
      }
      return (
        !chips.size || (!problem && [...chips].every((chip) => chip.picture))
      );
    },
    values: () => [...chips].flatMap((chip) => chip.picture ?? []),
    clear(sent?: RunPicture[]) {
      for (const chip of chips)
        if (!sent || (chip.picture && sent.includes(chip.picture)))
          remove(chip);
      if (!sent) status.textContent = '';
    },
  };
}
