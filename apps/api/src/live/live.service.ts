import { setTimeout as sleep } from 'node:timers/promises';
import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type MessageEvent,
  type OnApplicationBootstrap,
  ServiceUnavailableException,
} from '@nestjs/common';
import pg from 'pg';
import { BehaviorSubject, concatMap, filter, interval, map, merge, type Observable, of, Subject, takeUntil, takeWhile } from 'rxjs';
import { AuthService } from '../auth/auth.service.ts';
import type { LiveEvent } from '../contract.ts';
import { CHANNEL, type Notice } from './notify.ts';

const REFRESH: LiveEvent = { type: 'refresh' };

/** Listens to PostgreSQL once for each API process, and passes every notice to the person it is for. */
@Injectable()
export class LiveService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  /** How often an open stream checks that its session still exists. Tests make these shorter. */
  checkEvery = 15_000;
  checkDatabaseEvery = 10_000;
  databaseTimeout = 5000;
  retryAfter = 1000;

  /** False while this server cannot hear the database. Then no stream is open, so no page claims to be live. */
  readonly isLive = new BehaviorSubject(false);
  private readonly logger = new Logger(LiveService.name);
  private readonly notices = new Subject<Notice>();
  private client: pg.Client | null = null;
  private isStopping = false;

  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  /**
   * The first message is always "refresh". A stream ends when the server loses the database, and the
   * browser connects again, so nothing that happened before or in a gap is missed.
   */
  stream(userId: string, token: string): Observable<MessageEvent> {
    if (!this.isLive.value) throw new ServiceUnavailableException('There are no live updates now.');
    const events = this.notices.pipe(
      filter((notice) => notice.userId === userId),
      map((notice) => notice.event),
    );
    const checks = interval(this.checkEvery).pipe(
      concatMap(async () => ((await this.auth.findUser(token)) ? ('still signed in' as const) : null)),
    );
    return merge(of(REFRESH), events, checks).pipe(
      takeWhile((message) => message !== null),
      takeUntil(this.isLive.pipe(filter((isLive) => !isLive))),
      // The check also keeps proxies from closing a quiet connection. The browser ignores it.
      map((message) => (message === 'still signed in' ? { type: 'ping', data: '' } : { data: message })),
    );
  }

  onApplicationBootstrap() {
    void this.listenAlways();
  }

  /** One loop, so there is never more than one listener. */
  private async listenAlways(): Promise<void> {
    while (!this.isStopping) {
      try {
        await this.listenUntilLost();
      } catch (error) {
        if (!this.isStopping) this.logger.error('The live updates lost the database. Trying again.', error);
      }
      this.isLive.next(false);
      await sleep(this.retryAfter, undefined, { ref: false });
    }
  }

  private async listenUntilLost(): Promise<void> {
    // Not from the pool: a subscription belongs to one connection, and must stay open.
    const client = new pg.Client({
      connectionTimeoutMillis: this.databaseTimeout,
      query_timeout: this.databaseTimeout,
    });
    this.client = client;
    const ended = new AbortController();
    client.on('error', () => {}); // The next query fails too, and ends the loop below.
    client.once('end', () => ended.abort());
    client.on('notification', ({ payload }) => this.notices.next(JSON.parse(payload!) as Notice));
    try {
      await client.connect();
      await client.query(`listen ${CHANNEL}`);
      this.isLive.next(true);
      for (;;) {
        await sleep(this.checkDatabaseEvery, undefined, { ref: false, signal: ended.signal }).catch(() => {});
        // A network can swallow a connection without closing it. Only a question shows that.
        await client.query('select 1');
      }
    } finally {
      await client.end();
    }
  }

  async beforeApplicationShutdown() {
    this.isStopping = true;
    this.isLive.next(false);
    await this.client?.end();
  }
}
