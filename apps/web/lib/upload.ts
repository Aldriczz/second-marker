import type { Upload } from '@contract';
import type { Sent } from './send';

/** Sends a file straight to the storage. fetch() cannot report how much is sent, so this is the older way. */
export function sendFile(
  { url, contentType }: Upload,
  file: File,
  onProgress: (percent: number) => void = () => undefined,
): Promise<Sent<null>> {
  return new Promise((resolve) => {
    const fail = (status: number | null) =>
      resolve({ ok: false, message: 'The file did not reach the storage. Try again.', status });
    const request = new XMLHttpRequest();
    request.upload.onprogress = (event) => onProgress(Math.round((event.loaded / event.total) * 100));
    request.onerror = () => fail(null);
    request.onload = () => (request.status === 200 ? resolve({ ok: true, data: null }) : fail(request.status));
    request.open('PUT', url);
    request.setRequestHeader('Content-Type', contentType);
    request.send(file);
  });
}
