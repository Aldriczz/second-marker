import {
  type NestApplicationOptions,
  StandardSchemaSerializerInterceptor,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module.ts';
import { createLogger } from './telemetry/logger.ts';
import { observeRequests } from './telemetry/requests.ts';

/** Builds the application without listening, so the tests run exactly what production runs. */
export async function createApp(options: NestApplicationOptions = {}): Promise<NestExpressApplication> {
  // An open event stream never ends by itself, so a server that stops has to close it.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: createLogger(),
    ...options,
    forceCloseConnections: true,
    // Without this, Nest also reads forms, which a page of another site can send without asking first.
    bodyParser: false,
  });
  // One proxy stands in front of the API (Next.js or the load balancer). The address it reports is
  // used by the login limit, so the API port itself must not be reachable from outside.
  app.set('trust proxy', 1);
  app.use(observeRequests);
  app.useBodyParser('json', { limit: '256kb' });
  app.use(helmet(), cookieParser());
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  // Sends only the fields that the schema of the route names, see answer.ts.
  app.useGlobalInterceptors(new StandardSchemaSerializerInterceptor(app.get(Reflector)));
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  return app;
}
