import { Logger } from '@nestjs/common';
import { SpanStatusCode } from '@opentelemetry/api';
import type { NextFunction, Request, Response } from 'express';
import { requestSeconds } from './metrics.ts';
import { startRequestSpan } from './tracing.ts';

const logger = new Logger('Request');

/**
 * One span, one measurement and one log line for each request. All of them name the pattern of the route
 * and not the address, because a search in an address can be about a student.
 */
export function observeRequests(request: Request, response: Response, next: NextFunction): void {
  const start = performance.now();
  const { span, run } = startRequestSpan(request.method, request.headers);
  run(() => {
    response.once('close', () => {
      const route = (request.route as { path: string } | undefined)?.path ?? 'unknown';
      const { method } = request;
      const status = response.statusCode;
      const milliseconds = Math.round(performance.now() - start);
      span.updateName(`${method} ${route}`);
      span.setAttributes({ 'http.request.method': method, 'http.route': route, 'http.response.status_code': status });
      if (status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
      span.end();
      // An open event stream is not a slow request.
      if (route !== '/api/events') requestSeconds.observe({ method, route, status }, milliseconds / 1000);
      run(() => logger.debug('Request', { method, route, status, milliseconds }));
    });
    next();
  });
}
