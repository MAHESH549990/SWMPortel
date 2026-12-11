import readline from 'node:readline';
import { z } from 'zod';
import { hashPassword } from '../backend/src/auth/passwords.js';
import { pool } from '../backend/src/db/pool.js';

function readSecret(prompt) {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== 'function') throw new Error('Run this command in an interactive terminal.');
  readline.emitKeypressEvents(input);
  process.stdout.write(prompt);
  input.setRawMode(true);
  input.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error) => {
      input.off('keypress', onKeypress);
      input.setRawMode(false);
      process.stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onKeypress = (character, key = {}) => {
      if (key.ctrl && key.name === 'c') return finish(new Error('Cancelled.'));
      if (key.name === 'return' || key.name === 'enter') return finish();
      if (key.name === 'backspace') {
        if (value.length) { value = value.slice(0, -1); process.stdout.write('\b \b'); }
        return;
      }
      if (character && !key.ctrl && !key.meta) {
        value += character;
        process.stdout.write('*');
      }
    };
    input.on('keypress', onKeypress);
  });
}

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
