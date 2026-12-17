/** A tool's answer in words. */
export const text = (value: string) => ({
  content: [{ type: 'text' as const, text: value }],
});

/** A tool's answer for a call it refused, in words for the caller. */
export const failure = (message: string) => ({
  ...text(message),
  isError: true,
});

/** What a workspace tool answers. */
export type ToolResult = ReturnType<typeof text> & { isError?: boolean };

/** True for an error whose words are for the caller (`bad_request`). */
export const isBadRequest = (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  (error as { code: unknown }).code === 'bad_request';

/** Who asks the user a question, in words. */
export const askerOf = (actor: { kind: string }): string =>
  actor.kind === 'assistant' ? 'The assistant' : 'An agent';
