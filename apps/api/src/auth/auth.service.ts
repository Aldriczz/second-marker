import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { CurrentUser } from '../contract.ts';
import { Db } from '../db.ts';
import { Limits } from './limits.ts';
import { hashPassword, verifyPassword } from './password.ts';

export const SESSION_COOKIE = 'second_marker_session';
export const SESSION_HOURS = 12;

const MAX_FAILURES_PER_EMAIL = 5;
// Higher, because a whole lab can share one address.
const MAX_FAILURES_PER_IP = 50;
const TOO_MANY = 'Too many failed attempts. Wait 15 minutes and try again.';

// Compared when the address is unknown or has no password yet, so all cases take the same time.
const UNKNOWN_USER_HASH = await hashPassword(randomBytes(16).toString('hex'));

/** For values that are random already. A password needs the slow hash in password.ts. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class AuthService {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(Limits) private readonly limits: Limits,
  ) {}

  async login(email: string, password: string, ip: string): Promise<{ user: CurrentUser; token: string }> {
    const checked = await this.checkPassword(email, password, ip);
    const token = checked && (await this.createSession(checked.user.id, checked.passwordHash));
    if (!token) throw new UnauthorizedException('Email or password is not correct.');
    return { user: checked.user, token };
  }

  /**
   * Null when the address or the password is wrong. The attempt is counted before the password is
   * checked. Checking first would let many guesses sent together all pass.
   * Checking is slow, and the password can change meanwhile. The hash says which one was right.
   */
  async checkPassword(
    email: string,
    password: string,
    ip: string,
  ): Promise<{ user: CurrentUser; passwordHash: string } | null> {
    await this.limits.take('login-email', email, MAX_FAILURES_PER_EMAIL, TOO_MANY);
    await this.limits.take('login-ip', ip, MAX_FAILURES_PER_IP, TOO_MANY);
    const [row] = await this.db.rows<CurrentUser & { password_hash: string | null }>(
      'select id, name, email, role, password_hash from app_user where email = $1',
      [email],
    );
    const valid = await verifyPassword(password, row?.password_hash ?? UNKNOWN_USER_HASH);
    if (!row?.password_hash || !valid) return null;

    await this.limits.forget('login-email', email);
    await this.limits.giveBack('login-ip', ip);
    const { password_hash: passwordHash, ...user } = row;
    return { user, passwordHash };
  }

  /** Null when the password is not the checked one any more. */
  async createSession(userId: string, passwordHash: string): Promise<string | null> {
    const token = randomBytes(32).toString('base64url');
    await this.db.rows('delete from session where expires_at < now()');
    // "for share" waits for a reset that is under way, which ends all sessions, and then compares again.
    const added = await this.db.rows(
      `insert into session (token_hash, user_id, expires_at)
       select $1, id, now() + make_interval(hours => $3) from app_user
       where id = $2 and password_hash = $4 for share
       returning user_id`,
      [hashToken(token), userId, SESSION_HOURS, passwordHash],
    );
    return added.length > 0 ? token : null;
  }

  async findUser(token: string): Promise<CurrentUser | null> {
    const [user] = await this.db.rows<CurrentUser>(
      `select u.id, u.name, u.email, u.role from session s join app_user u on u.id = s.user_id
       where s.token_hash = $1 and s.expires_at > now()`,
      [hashToken(token)],
    );
    return user ?? null;
  }

  async logout(token: string): Promise<void> {
    await this.db.rows('delete from session where token_hash = $1', [hashToken(token)]);
  }
}
