import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import createClient from 'openapi-fetch';
import type { paths, Problem } from './api-schema';
import { API_URL } from './api-url';
import { problemText } from './problem';
import { addTrace } from './trace-headers';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The API for pages on the server. It asks as the person who opened the page. */
export const api = createClient<paths>({
  baseUrl: API_URL,
  fetch: async (request) => {
    request.headers.set('cookie', (await cookies()).toString());
    addTrace(request.headers);
    return fetch(request, { cache: 'no-store' });
  },
});

/** The answer, or the page that belongs to the refusal: read(api.GET('/api/queue')). */
export async function read<Data>(
  request: Promise<{ data?: Data; error?: Problem; response: Response }>,
): Promise<Data> {
  const { data, error, response } = await request;
  if (response.status === 401) redirect('/login');
  // A page of the other role, a wrong id and a missing record all look the same from outside.
  if ([400, 403, 404].includes(response.status)) notFound();
  if (!response.ok) throw new ApiError(response.status, problemText(error) ?? `The API answered ${response.status}.`);
  return data as Data;
}
