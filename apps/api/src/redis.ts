import { setTimeout as wait } from 'node:timers/promises';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { createClient } from 'redis';

const ANSWER_WITHIN = 250;

const connect = (url: string) =>
  createClient({
    url,
    // A command fails at once while there is no connection, so the caller goes on without Redis.
    disableOfflineQueue: true,
    socket: { connectTimeout: 2000, reconnectStrategy: 2000 },
  });
type Client = ReturnType<typeof connect>;

/** Redis holds nothing that cannot be lost, and every caller has another way. */
@Injectable()
export class Redis implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(Redis.name);
  private readonly client = process.env.REDIS_URL ? connect(process.env.REDIS_URL) : null;
  private isAway = false;

  onModuleInit() {
    if (!this.client) {
      this.logger.log('No REDIS_URL: nothing is cached, and the login limits are counted in PostgreSQL.');
      return;
    }
    this.client.on('error', (error: Error) => this.away(error));
    this.client.on('ready', () => {
      this.isAway = false;
      this.logger.log('Redis answers.');
    });
    // The client tries again by itself, so the start does not wait for it.
    this.client.connect().catch((error: Error) => this.away(error));
  }

  get isReady(): boolean {
    return this.client?.isReady ?? false;
  }

  /** Returns undefined when Redis is not there, fails, or takes too long. */
  async attempt<Answer>(work: (client: Client) => Promise<Answer>): Promise<Answer | undefined> {
    if (!this.client?.isReady) return undefined;
    try {
      const answer = await Promise.race([
        work(this.client),
        wait(ANSWER_WITHIN, null, { ref: false }).then(() => {
          throw new Error(`no answer in ${ANSWER_WITHIN} ms`);
        }),
      ]);
      this.isAway = false;
      return answer;
    } catch (error) {
      this.away(error as Error);
      return undefined;
    }
  }

  /** Says it once, and not with every request. */
  private away(error: Error): void {
    if (this.isAway) return;
    this.isAway = true;
    this.logger.warn(`Redis is away, and everything goes on without it: ${error.message}`);
  }

  onModuleDestroy() {
    if (this.client?.isOpen) this.client.destroy();
  }
}
