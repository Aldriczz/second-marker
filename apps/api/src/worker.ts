// The second process of the API: it has no HTTP port and does the slow work.
import { NestFactory } from '@nestjs/core';
import { createLogger } from './telemetry/logger.ts';
import { startTelemetry } from './telemetry/telemetry.ts';
import { WorkerModule } from './worker.module.ts';

startTelemetry('second-marker-worker');
const app = await NestFactory.createApplicationContext(WorkerModule, { logger: createLogger() });
app.enableShutdownHooks();
