import { randomBytes } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import pg from 'pg';
import { AuthService, hashToken } from '../auth/auth.service.ts';
import { Limits } from '../auth/limits.ts';
import { hashPassword } from '../auth/password.ts';
import type { CurrentUser, Person } from '../contract.ts';
import { Db } from '../db.ts';
import { JobQueue } from '../queue.ts';
import type { InvitationInput } from './accounts.schemas.ts';

const UNIQUE_VIOLATION = '23505';
const MAX_REQUESTS_PER_IP = 20;
const LINK_IS_DEAD = 'This link does not work any more. Ask for a new one.';

@Injectable()
export class AccountsService {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(JobQueue) private readonly queue: JobQueue,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(Limits) private readonly limits: Limits,
  ) {}

  people(): Promise<Person[]> {
    return this.db.rows<Person>(
      `select id, name, email, role, case when password_hash is null then 'invited' else 'active' end as state
       from app_user order by role, name`,
    );
  }

  async invite(input: InvitationInput): Promise<{ id: string }> {
    try {
      return await this.db.transaction(async (client) => {
        const { rows } = await client.query<{ id: string }>(
          'insert into app_user (name, email, role) values ($1, $2, $3) returning id',
          [input.name, input.email, input.role],
        );
        const id = rows[0]!.id;
        await this.queue.sendMail({ kind: 'invitation', userId: id }, { client });
        return { id };
      });
    } catch (error) {
      if (error instanceof pg.DatabaseError && error.code === UNIQUE_VIOLATION) {
        throw new ConflictException(`${input.email} already has an account.`);
      }
      throw error;
    }
  }

  async inviteAgain(userId: string): Promise<void> {
    const [person] = await this.db.rows<{ is_active: boolean }>(
      'select password_hash is not null as is_active from app_user where id = $1',
      [userId],
    );
    if (!person) throw new NotFoundException('Person not found.');
    if (person.is_active) throw new ConflictException('This person has already accepted the invitation.');
    await this.queue.sendMail({ kind: 'invitation', userId });
  }

  /** Does not look the address up. The worker does, so nobody can learn from here who has an account. */
  async askForReset(email: string, ip: string): Promise<void> {
    await this.limits.take('reset-ip', ip, MAX_REQUESTS_PER_IP, 'Too many requests. Wait 15 minutes and try again.');
    await this.queue.sendMail({ kind: 'reset', email }, { oncePer: hashToken(email) });
  }

  /** For the invitation and the reset. Whoever has the link can read the mail of the account. */
  async useLink(token: string, password: string): Promise<void> {
    const tokenHash = hashToken(token);
    // Asked first, so that an invented token does not cost us the slow hash of a password.
    const alive = await this.db.rows(
      'select 1 from account_link where token_hash = $1 and expires_at > now()',
      [tokenHash],
    );
    if (alive.length === 0) throw new GoneException(LINK_IS_DEAD);
    const passwordHash = await hashPassword(password);

    const email = await this.db.transaction(async (client) => {
      // The person before the link, in the same order as changePassword(), so that the two cannot block each other.
      await client.query(
        `select 1 from app_user where id = (select user_id from account_link where token_hash = $1) for update`,
        [tokenHash],
      );
      // Only one of two requests can delete the row, so a link works once.
      const { rows } = await client.query<{ user_id: string }>(
        'delete from account_link where token_hash = $1 and expires_at > now() returning user_id',
        [tokenHash],
      );
      const userId = rows[0]?.user_id;
      if (!userId) throw new GoneException(LINK_IS_DEAD);
      const changed = await client.query<{ email: string }>(
        'update app_user set password_hash = $2 where id = $1 returning email',
        [userId, passwordHash],
      );
      await client.query('delete from session where user_id = $1', [userId]);
      await this.queue.sendMail({ kind: 'password-changed', userId }, { client });
      return changed.rows[0]!.email;
    });
    // Somebody who was locked out by wrong tries can sign in now.
    await this.limits.forget('login-email', email);
  }

  async changePassword(
    user: CurrentUser,
    sessionToken: string,
    input: { current: string; password: string },
    ip: string,
  ): Promise<void> {
    const checked = await this.auth.checkPassword(user.email, input.current, ip);
    if (!checked) throw new ForbiddenException('The present password is not correct.');
    const passwordHash = await hashPassword(input.password);
    await this.db.transaction(async (client) => {
      const { rowCount } = await client.query(
        'update app_user set password_hash = $2 where id = $1 and password_hash = $3',
        [user.id, passwordHash, checked.passwordHash],
      );
      if (rowCount === 0) {
        throw new ConflictException('Your password was changed in the meantime. Sign in with the newest one.');
      }
      await client.query('delete from session where user_id = $1 and token_hash <> $2', [
        user.id,
        hashToken(sessionToken),
      ]);
      await client.query('delete from account_link where user_id = $1', [user.id]);
      await this.queue.sendMail({ kind: 'password-changed', userId: user.id }, { client });
    });
  }
}

export function newLinkToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}
