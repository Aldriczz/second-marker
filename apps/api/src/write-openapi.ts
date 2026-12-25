// Writes the OpenAPI document that the web app gets its types from: npm run client
import { writeFile } from 'node:fs/promises';
import { createApp } from './app.ts';
import { openApiDocument } from './openapi.ts';

const [target] = process.argv.slice(2);
if (!target) throw new Error('Usage: node dist/write-openapi.js <file>');
const app = await createApp({ logger: ['error', 'warn'] });
await writeFile(target, `${JSON.stringify(openApiDocument(app), null, 2)}\n`);
