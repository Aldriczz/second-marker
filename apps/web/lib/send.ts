import createClient from 'openapi-fetch';
import type { paths, Problem } from './api-schema';
import { problemText } from './problem';

/** The API for the browser. Paths, bodies and answers are checked by the compiler. */
export const api = createClient<paths>();

/** The status is null when there was no answer. */
export type Sent<Data> = { ok: true; data: Data } | { ok: false; message: string; status: number | null };

/** Turns every problem into a sentence that a form can show: send(api.POST('/api/assignments', { body })). */
export async function send<Data>(
  request: Promise<{ data?: Data; error?: Problem; response: Response }>,
): Promise<Sent<Data>> {
  let answer: Awaited<typeof request>;
  try {
    answer = await request;
  } catch {
    const message = 'The server did not answer, so it is not known whether this was saved. Load the page again.';
    return { ok: false, message, status: null };
  }
  const { data, error, response } = answer;
  if (response.ok) return { ok: true, data: data as Data };
  const { status } = response;
  if (status === 401 && !response.url.endsWith('/auth/login')) {
    return { ok: false, message: 'Your session has ended. Sign in in another tab, then try again here.', status };
  }
  return { ok: false, message: problemText(error) ?? 'Something failed. Try again.', status };
}
