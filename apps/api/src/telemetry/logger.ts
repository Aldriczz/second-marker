import { ConsoleLogger } from '@nestjs/common';
import { trace } from '@opentelemetry/api';

/** One JSON object in each line, with the trace it belongs to. */
class JsonLogger extends ConsoleLogger {
  constructor() {
    super({ json: true, colors: false, flattenParams: true });
  }

  protected override getJsonLogObject(...input: Parameters<ConsoleLogger['getJsonLogObject']>) {
    const traceId = trace.getActiveSpan()?.spanContext().traceId;
    return { ...super.getJsonLogObject(...input), ...(traceId && { traceId }) };
  }

  protected override serializeError(...input: Parameters<ConsoleLogger['serializeError']>) {
    // PostgreSQL quotes the row here, for example the mail address that exists already.
    const { detail: _, where: __, ...error } = super.serializeError(...input);
    return error as ReturnType<ConsoleLogger['serializeError']>;
  }
}

/** The images set LOG_FORMAT=json. In a terminal, text is easier to read, without a line for each request. */
export const createLogger = (): ConsoleLogger =>
  process.env.LOG_FORMAT === 'json' ? new JsonLogger() : new ConsoleLogger({ logLevels: ['log', 'warn', 'error', 'fatal'] });
