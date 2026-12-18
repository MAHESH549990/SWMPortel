import { readSecret } from './read-secret.mjs';
import { z } from 'zod';
import { hashPassword } from '../backend/src/auth/passwords.js';
import { pool } from '../backend/src/db/pool.js';

const [rawName = '', rawEmail = ''] = process.argv.slice(2);
const input = z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(190).transform((value) => value.toLowerCase()) }).safeParse({ name: rawName, email: rawEmail });

if (!input.success) {
  process.stderr.write('Usage: npm run create-admin -- "Organization Admin" admin@example.org\n');
  process.exitCode = 2;
} else {
  try {
    const [admins] = await pool.execute("SELECT id FROM users WHERE role='admin' AND status='active' LIMIT 1");
    if (admins.length) throw new Error('An active administrator already exists. Refusing to create another bootstrap administrator.');
    const password = await readSecret('Administrator password (12+ characters): ');
    const confirmation = await readSecret('Confirm password: ');
    if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72 || password !== confirmation) {
      throw new Error('Passwords must match, contain at least 12 characters, and be no more than 72 UTF-8 bytes.');
    }
    await pool.execute("INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, 'admin', 'active')", [input.data.name, input.data.email, await hashPassword(password)]);
    process.stdout.write('Administrator created. Sign in at /login.\n');
  } catch (error) {
    process.stderr.write(`${error.code === 'ER_DUP_ENTRY' ? 'An account already exists for this email.' : error.message || 'Administrator creation failed.'}\n`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
