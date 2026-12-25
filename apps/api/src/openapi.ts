import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { SESSION_COOKIE } from './auth/auth.service.ts';
import { Problem } from './contract.ts';

/** The document of the whole API. Every shape in it comes from the zod schemas that check the requests and answers. */
export function openApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Second Marker API')
    .setDescription('Blind double marking. Every route except the sign-in routes needs the session cookie.')
    .setVersion('1')
    .addCookieAuth(SESSION_COOKIE)
    .addGlobalResponse({ status: 'default', description: 'Refused, with a reason', standardSchema: Problem })
    .build();
  return SwaggerModule.createDocument(app, config, {
    operationIdFactory: (controller, method) => `${controller.replace('Controller', '').toLowerCase()}_${method}`,
  });
}
