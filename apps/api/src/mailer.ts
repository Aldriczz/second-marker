import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { createTransport } from 'nodemailer';

/**
 * Sends through SMTP_URL, or writes text files into the folder MAIL_OUTBOX, which is what the demo does.
 * The address of the app comes from APP_URL and never from a request, because a request can lie about it.
 */
@Injectable()
export class Mailer {
  readonly appUrl = process.env.APP_URL ?? 'http://localhost:3100';
  private readonly smtpUrl = process.env.SMTP_URL;
  private readonly outbox = process.env.MAIL_OUTBOX;
  private readonly from = process.env.MAIL_FROM ?? 'Second Marker <no-reply@localhost>';

  constructor() {
    if (!this.smtpUrl && !this.outbox) {
      new Logger('Mailer').warn('Mails cannot be sent. Set SMTP_URL, or MAIL_OUTBOX for a folder.');
    }
  }

  async send(to: string, subject: string, text: string): Promise<void> {
    if (this.smtpUrl) {
      const transport = createTransport(this.smtpUrl);
      await transport.sendMail({ from: this.from, to, subject, text });
    } else if (this.outbox) {
      await mkdir(this.outbox, { recursive: true });
      const time = new Date().toISOString().replace(/[:.]/g, '-');
      const content = `From: ${this.from}\nTo: ${to}\nSubject: ${subject}\n\n${text}`;
      await writeFile(join(this.outbox, `${time}-${randomUUID().slice(0, 8)}.txt`), content);
    } else {
      throw new Error('No way to send mail. Set SMTP_URL or MAIL_OUTBOX.');
    }
  }
}
