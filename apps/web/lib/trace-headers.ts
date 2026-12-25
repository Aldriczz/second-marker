import { context, propagation } from '@opentelemetry/api';

/** Lets the API continue the trace of this request. Does nothing when nobody collects traces. */
export function addTrace(headers: Headers): void {
  propagation.inject(context.active(), headers, { set: (target, name, value) => target.set(name, value) });
}
