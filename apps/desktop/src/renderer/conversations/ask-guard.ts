import type { Composer } from './parts/composer.ts';

/**
 * Whether the composer can take a question from outside now: not while one
 * is being edited (it would be thrown away) or still on its way.
 */
export function askable(
  composer: Pick<Composer, 'editing' | 'sending'>,
  showNotice: ((text: string) => void) | undefined,
): boolean {
  if (composer.editing !== undefined) {
    showNotice?.('Finish editing your question before asking another.');
    return false;
  }
  if (composer.sending) {
    showNotice?.(
      'Your last question is still being sent. Try again in a moment.',
    );
    return false;
  }
  return true;
}
