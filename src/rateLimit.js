import { HttpError } from './http.js';

const MAX_ATTEMPTS = 5;
const WINDOW = 900;
const BLOCK_TIME = 900;

const now = () => Math.floor(Date.now() / 1000);

export async function checkLoginLimit(db, email) {
  const row = await db.prepare(`
    SELECT blocked_until
    FROM login_attempts
    WHERE email = ?
  `).bind(email).first();

  if (row && row.blocked_until > now()) {
    throw new HttpError(
      429,
      'Too many login attempts. Try again later.'
    );
  }
}

export async function recordFailedLogin(db, email) {
  const time = now();

  await db.prepare(`
    INSERT INTO login_attempts
      (email, attempts, first_attempt_at, blocked_until)
    VALUES (?, 1, ?, 0)
    ON CONFLICT(email) DO UPDATE SET
      attempts = CASE
        WHEN first_attempt_at <= ? THEN 1
        ELSE attempts + 1
      END,
      first_attempt_at = CASE
        WHEN first_attempt_at <= ? THEN ?
        ELSE first_attempt_at
      END,
      blocked_until = CASE
        WHEN blocked_until > ? THEN blocked_until
        WHEN first_attempt_at <= ? THEN 0
        WHEN attempts + 1 >= ? THEN ?
        ELSE 0
      END
  `).bind(
    email,
    time,
    time - WINDOW,
    time - WINDOW,
    time,
    time,
    time - WINDOW,
    MAX_ATTEMPTS,
    time + BLOCK_TIME
  ).run();
}

export async function clearLoginAttempts(db, email) {
  await db.prepare(`
    DELETE FROM login_attempts
    WHERE email = ?
  `).bind(email).run();
}