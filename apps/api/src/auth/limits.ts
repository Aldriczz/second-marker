import { createHash } from 'node:crypto';
import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Db } from '../db.ts';
import { Redis } from '../redis.ts';

const WINDOW_MINUTES = 15;

// Two statements would lower a count that has just ended, and that count would then stay for ever.
const GIVE_BACK = `if tonumber(redis.call('get', KEYS[1]) or 0) > 0 then return redis.call('decr', KEYS[1]) end`;

/** A hash, so that nobody finds a list of who signed in from where. */
const redisKey = (key: string) => `second-marker:limit:${key}`;

const keyOf = (kind: string, value: string) => `${kind}:${createHash('sha256').update(value).digest('base64url')}`;

/**
 * Counts tries in a window that starts with the first one. All API servers share the counts. They are in
 * Redis, and in PostgreSQL when Redis does not answer.
 */
@Injectable()
export class Limits {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(Redis) private readonly redis: Redis,
  ) {}

  /** Counts one more try, and refuses it above the maximum. Tries sent together each get their own number. */
  async take(kind: string, value: string, max: number, message: string): Promise<void> {
    const key = keyOf(kind, value);
    const tries = (await this.countInRedis(key)) ?? (await this.countInDatabase(key));
    if (tries > max) throw new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
  }

  private async countInRedis(key: string): Promise<number | undefined> {
    const answers = await this.redis.attempt((client) =>
      client
        .multi()
        .incr(redisKey(key))
        // NX: only the first try starts the window.
        .expire(redisKey(key), WINDOW_MINUTES * 60, 'NX')
        .execTyped(),
    );
    return answers?.[0];
  }

  private async countInDatabase(key: string): Promise<number> {
    const [row] = await this.db.rows<{ tries: number }>(
      `insert into rate_limit as l (key, tries, resets_at)
       values ($1, 1, now() + make_interval(mins => $2))
       on conflict (key) do update set
         tries = case when l.resets_at < now() then 1 else l.tries + 1 end,
         resets_at = case when l.resets_at < now() then excluded.resets_at else l.resets_at end
       returning tries`,
      [key, WINDOW_MINUTES],
    );
    return row!.tries;
  }

  /** Takes one try back, because it was a good one. */
  async giveBack(kind: string, value: string): Promise<void> {
    const key = keyOf(kind, value);
    const done = await this.redis.attempt((client) => client.eval(GIVE_BACK, { keys: [redisKey(key)] }));
    if (done === undefined) {
      await this.db.rows('update rate_limit set tries = tries - 1 where key = $1 and tries > 0', [key]);
    }
  }

  async forget(kind: string, value: string): Promise<void> {
    const key = keyOf(kind, value);
    const done = await this.redis.attempt((client) => client.del(redisKey(key)));
    if (done === undefined) await this.db.rows('delete from rate_limit where key = $1 or resets_at < now()', [key]);
  }
}
