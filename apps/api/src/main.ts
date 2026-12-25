import { SwaggerModule } from '@nestjs/swagger';
import { createApp } from './app.ts';
import { openApiDocument } from './openapi.ts';
import { startTelemetry } from './telemetry/telemetry.ts';

startTelemetry('second-marker-api');
const app = await createApp();
// A page to read and try the API. The demo turns it on.
if (process.env.API_DOCS === 'true') SwaggerModule.setup('api/docs', app, () => openApiDocument(app));
await app.listen(Number(process.env.API_PORT ?? 3101), process.env.API_HOST ?? '127.0.0.1');
