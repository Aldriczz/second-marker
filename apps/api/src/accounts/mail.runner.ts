import { Inject, Injectable } from '@nestjs/common';
import { Db } from '../db.ts';
import { Mailer } from '../mailer.ts';
import type { MailJob } from '../queue.ts';
import { newLinkToken } from './accounts.service.ts';

const HOURS = { invitation: 7 * 24, reset: 1 };

interface Receiver {
  id: string;
  name: string;
  email: string;
  is_active: boolean;
}

/** Runs in the worker. A repeated job sends a second mail with a new link, and the first link dies. */
@Injectable()
export class MailRunner {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(Mailer) private readonly mailer: Mailer,
  ) {}

  async run(job: MailJob): Promise<void> {
    const [person] = await this.db.rows<Receiver>(
      'select id, name, email, password_hash is not null as is_active from app_user where id = $1 or email = $2',
      'email' in job ? [null, job.email] : [job.userId, null],
    );
    // Nobody has this address. Whoever asked does not hear about it.
    if (!person) return;
    if (job.kind === 'password-changed') {
      await this.mailer.send(
        person.email,
        'Your password was changed',
        `Hello ${person.name},\n\nthe password of your Second Marker account was changed.\n\n` +
          `If it was not you, ask for a new password now:\n${this.mailer.appUrl}/forgot-password\n`,
      );
      return;
    }
    // Somebody who has not accepted yet gets the invitation again, and not a link that ends sooner.
    const kind = person.is_active ? job.kind : 'invitation';
    const link = `${this.mailer.appUrl}/set-password#${await this.newLink(person.id, HOURS[kind])}`;
    if (kind === 'invitation') {
      await this.mailer.send(
        person.email,
        'Your invitation to Second Marker',
        `Hello ${person.name},\n\nyou can now mark in Second Marker. Choose a password here:\n${link}\n\n` +
          'The link works once, for seven days.\n',
      );
    } else {
      await this.mailer.send(
        person.email,
        'Choose a new password',
        `Hello ${person.name},\n\nchoose a new password for Second Marker here:\n${link}\n\n` +
          'The link works once, for one hour. If you did not ask for it, you can ignore this mail.\n',
      );
    }
  }

  private async newLink(userId: string, hours: number): Promise<string> {
    const { token, hash } = newLinkToken();
    await this.db.rows('delete from account_link where expires_at < now()');
    await this.db.rows(
      `insert into account_link (user_id, token_hash, expires_at) values ($1, $2, now() + make_interval(hours => $3))
       on conflict (user_id) do update set token_hash = excluded.token_hash, expires_at = excluded.expires_at`,
      [userId, hash, hours],
    );
    return token;
  }
}
