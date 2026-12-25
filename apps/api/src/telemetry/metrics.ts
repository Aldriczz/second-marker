import { createServer, type Server } from 'node:http';
import { Counter, collectDefaultMetrics, Histogram, Registry } from 'prom-client';

const registry = new Registry();
const registers = [registry];

export const requestSeconds = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'How long a request took, by the pattern of its route',
  labelNames: ['method', 'route', 'status'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers,
});

export const jobSeconds = new Histogram({
  name: 'job_duration_seconds',
  help: 'How long one try of a job took',
  labelNames: ['queue', 'outcome'] as const,
  buckets: [0.05, 0.1, 0.5, 1, 5, 10, 30, 60, 300],
  registers,
});

export const analyses = new Counter({
  name: 'analysis_answers_total',
  help: 'Where the answer of the marker analysis came from',
  labelNames: ['source'] as const,
  registers,
});

/** For Prometheus, on a port of its own, so the metrics can never be reached through the web app. */
export function startMetrics(): Server | null {
  if (!process.env.METRICS_PORT) return null;
  collectDefaultMetrics({ register: registry });
  const server = createServer((request, response) => {
    if (request.url !== '/metrics') return void response.writeHead(404).end();
    registry.metrics().then(
      (text) => response.setHeader('Content-Type', registry.contentType).end(text),
      () => response.writeHead(500).end(),
    );
  });
  return server.listen(Number(process.env.METRICS_PORT), process.env.METRICS_HOST ?? '127.0.0.1');
}
