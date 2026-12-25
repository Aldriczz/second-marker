import type { Problem } from './api-schema';

/** The reason of a refusal as one text. Null when the answer is not from our API, but from something in front of it. */
export function problemText(problem: Problem | undefined): string | null {
  const message: unknown = problem?.message;
  if (Array.isArray(message)) return message.join('. ');
  return typeof message === 'string' ? message : null;
}
