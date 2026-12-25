// Adds an account and prints its password once. For the first coordinator, who can then invite the others:
//   node dist/create-user.js coordinator name@example.com "Full Name"
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { hashPassword } from './auth/password.ts';

const [role, email, name] = process.argv.slice(2);
if (!role || !email || !name) {
  throw new Error('Usage: node dist/create-user.js <coordinator|marker> <email> <full name>');
}
const password = randomBytes(12).toString('base64url');
const client = new pg.Client();
await client.connect();
try {
  await client.query(
    'insert into app_user (email, name, role, password_hash) values ($1, $2, $3, $4)',
    [email.trim().toLowerCase(), name, role, await hashPassword(password)],
  );
  console.log(`Created ${role} ${email}. Password: ${password}`);
} finally {
  await client.end();
}
