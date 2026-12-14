/**
 * Reloads a window after saving what it holds (#1388). `flush` resolves to
 * whether everything was saved; if not, `confirm` asks whether to reload
 * anyway. A reload already waiting for the save absorbs a second request
 * (a held key). Resolves true when the window reloaded.
 */
export async function reloadAfterSave(
  waiting: Set<object>,
  key: object,
  steps: {
    flush(): Promise<boolean>;
    confirm(): Promise<boolean>;
    reload(): void;
  },
): Promise<boolean> {
  if (waiting.has(key)) return false;
  waiting.add(key);
  try {
    if (!(await steps.flush()) && !(await steps.confirm())) return false;
  } finally {
    waiting.delete(key);
  }
  steps.reload();
  return true;
}
