import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { startMetrics } from './metrics.ts';
import { startTracing } from './tracing.ts';

let stop: () => Promise<void> = () => Promise.resolve();

/** Traces and metrics are both off until a setting turns them on, see .env.example. */
export function startTelemetry(service: string): void {
  const stopTracing = startTracing(service);
  const metrics = startMetrics();
  stop = async () => {
    metrics?.close();
    await stopTracing();
  };
}

/** Sends the last traces when the process ends. */
@Injectable()
export class Telemetry implements OnApplicationShutdown {
  onApplicationShutdown() {
    return stop();
  }
}
