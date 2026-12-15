/** Whether a drag carries files from outside the window. */
const carriesFiles = (event: DragEvent) =>
  event.dataTransfer?.types.includes('Files') === true;

export function attachFiles(
  input: HTMLTextAreaElement,
  area: HTMLElement,
  add: (files: File[]) => void,
): void {
  input.addEventListener('paste', (event) => {
    const data = event.clipboardData;
    if (!data || data.getData('text/plain')) return;
    const files = [...data.files];
    if (files.length === 0) return;
    event.preventDefault();
    add(files);
  });
  area.addEventListener('dragover', (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    area.dataset['dropping'] = '';
  });
  area.addEventListener('dragleave', (event) => {
    if (!area.contains(event.relatedTarget as Node | null))
      delete area.dataset['dropping'];
  });
  area.addEventListener('drop', (event) => {
    delete area.dataset['dropping'];
    if (!carriesFiles(event)) return;
    event.preventDefault();
    add([...(event.dataTransfer?.files ?? [])]);
    input.focus();
  });
}
