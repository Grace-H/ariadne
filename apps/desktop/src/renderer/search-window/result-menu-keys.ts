/** What a key does to the open menu. */
export type MenuKey =
  /** The action the keys go to, from the one they are on (round the ends). */
  | { to: 'move'; from(at: number): number }
  | { to: 'run' | 'open' | 'back' }
  /** The key is the menu's, and does nothing. */
  | { to: 'none' }
  /** Typing: the menu closes and the key goes on into the box. */
  | { to: 'close' };

const MOVES: Partial<Record<string, MenuKey>> = {
  ArrowDown: { to: 'move', from: (at) => at + 1 },
  ArrowUp: { to: 'move', from: (at) => at - 1 },
  Home: { to: 'move', from: () => 0 },
  End: { to: 'move', from: () => -1 },
  Enter: { to: 'run' },
  ArrowRight: { to: 'open' },
  ArrowLeft: { to: 'back' },
  Escape: { to: 'back' },
  Tab: { to: 'none' },
};

/** What `event` asks of the menu; none for a key it leaves to the window. */
export function menuKey(event: KeyboardEvent): MenuKey | undefined {
  // Ctrl, Alt or Shift with a key is another key's business (Ctrl+Enter
  // opens the row's second action); so is a key inside an IME's composing.
  if (event.isComposing) return undefined;
  if (event.altKey || event.ctrlKey || event.metaKey) return undefined;
  const move =
    event.shiftKey && event.key !== 'Tab' ? undefined : MOVES[event.key];
  if (move) return move;
  const typing =
    event.key.length === 1 ||
    event.key === 'Backspace' ||
    event.key === 'Delete';
  return typing ? { to: 'close' } : undefined;
}

/** The hints while the menu shows; `press` sends a key to the box. */
export function menuHints(
  mod: string,
  parts: {
    deep: boolean;
    press(key: string): () => void;
    back(): void;
    close(): void;
  },
) {
  return [
    { keys: '↑↓', label: 'Move', run: parts.press('ArrowDown') },
    { keys: '↵', label: 'Run', run: parts.press('Enter') },
    { keys: '←', label: parts.deep ? 'Back' : 'Results', run: parts.back },
    { keys: `${mod} K`, label: 'Close', run: parts.close },
  ];
}

/** Sends `key` to the box, as pressing it there would. */
export function pressKey(input: HTMLInputElement, key: string): void {
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
}
