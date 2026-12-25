import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';
import { COLLECTOR_PORT } from '../playwright.config.ts';
import { signIn } from './helpers.ts';

interface Sent {
  resourceSpans: {
    resource: { attributes: { key: string; value: { stringValue: string } }[] };
    scopeSpans: { spans: { traceId: string; name: string }[] }[];
  }[];
}

test('one trace goes through every program, and has no search and no name in it', async ({ page }) => {
  const programs = new Map<string, Set<string>>();
  const python: Buffer[] = [];
  let text = '';
  const collector = createServer((request, response) => {
    const parts: Buffer[] = [];
    request.on('data', (part: Buffer) => parts.push(part));
    request.on('end', () => {
      const body = Buffer.concat(parts);
      text += body.toString('latin1');
      // The Python library sends protobuf, where a trace id is 16 plain bytes.
      if (request.headers['content-type'] !== 'application/json') python.push(body);
      else {
        for (const { resource, scopeSpans } of (JSON.parse(body.toString()) as Sent).resourceSpans) {
          const program = resource.attributes.find(({ key }) => key === 'service.name')!.value.stringValue;
          for (const { traceId } of scopeSpans.flatMap((scope) => scope.spans)) {
            programs.set(traceId, (programs.get(traceId) ?? new Set()).add(program));
          }
        }
      }
      response.end(request.headers['content-type'] === 'application/json' ? '{}' : undefined);
    });
  });
  await new Promise<void>((resolve) => collector.listen(COLLECTOR_PORT, '127.0.0.1', resolve));
  try {
    await signIn(page, 'ratna');
    const passes = (names: string[]) =>
      [...programs.values()].some((seen) => names.every((name) => seen.has(`second-marker-${name}`)));

    await page.getByRole('link', { name: 'Midterm: sorting and graphs' }).click();
    await page.getByRole('link', { name: 'Marker analysis' }).click();
    await expect(page.getByRole('heading', { name: 'How to read this' })).toBeVisible();
    await expect.poll(() => passes(['web', 'api']), { timeout: 15_000 }).toBe(true);
    const isInPython = (traceId: string) => python.some((body) => body.includes(Buffer.from(traceId, 'hex')));
    await expect.poll(() => [...programs.keys()].some(isInPython), { timeout: 15_000 }).toBe(true);

    await page.getByRole('link', { name: 'People' }).click();
    await page.getByLabel('Name').fill('Sari Telemetry');
    await page.getByLabel('Email').fill('sari.telemetry@example.com');
    await page.getByRole('button', { name: 'Send invitation' }).click();
    await expect(page.getByText('The invitation to sari.telemetry@example.com is on its way.')).toBeVisible();
    await expect.poll(() => passes(['web', 'api', 'worker']), { timeout: 15_000 }).toBe(true);

    for (const secret of ['Sari', 'sari.telemetry', 'Ratna', 'demo-password']) expect(text).not.toContain(secret);
  } finally {
    collector.closeAllConnections();
    collector.close();
  }
});
