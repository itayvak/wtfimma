import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { query } from "./db";

// Server-only.

/** A user as sent to the browser (never includes the password hash). */
export type PublicUser = {
  id: number;
  email: string;
  username: string;
  isAdmin: boolean;
  createdAt: string;
  /** The profile picture, or null if there isn't one. Changes when the picture does. */
  avatarUrl: string | null;
};

export type UserRow = {
  id: number;
  email: string;
  username: string;
  is_admin: boolean;
  created_at: Date;
  avatar_updated_at: Date | null;
};

export const USER_COLUMNS = "id, email, username, is_admin, created_at, avatar_updated_at";

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    isAdmin: row.is_admin,
    createdAt: row.created_at.toISOString(),
    avatarUrl: row.avatar_updated_at
      ? `/api/users/${row.id}/avatar?v=${row.avatar_updated_at.getTime()}`
      : null,
  };
}

// --- Passwords: scrypt, stored as "scrypt$N$r$p$salt$hash" (base64) ---

const SCRYPT = { N: 16384, r: 8, p: 1, keyLength: 64 };

function scrypt(password: string, salt: Buffer, keyLength: number, options: ScryptOptions) {
  return new Promise<Buffer>((resolve, reject) =>
    scryptCb(password, salt, keyLength, options, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const { N, r, p, keyLength } = SCRYPT;
  const hash = await scrypt(password, salt, keyLength, { N, r, p });
  return ["scrypt", N, r, p, salt.toString("base64"), hash.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, salt, hash] = stored.split("$");
  if (algo !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await scrypt(password, Buffer.from(salt, "base64"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return timingSafeEqual(actual, expected);
}

// A real hash to compare against when the user doesn't exist, so a login for an
// unknown name takes as long as one with a wrong password.
let dummyHash: Promise<string> | undefined;
export function getDummyHash() {
  return (dummyHash ??= hashPassword(randomBytes(16).toString("hex")));
}

// --- Queries ---

export async function countUsers(): Promise<number> {
  const { rows } = await query<{ count: string }>("SELECT count(*) FROM users");
  return Number(rows[0].count);
}

/** Message for a unique violation on users, based on which index it hit. */
export function duplicateMessage(constraint: string | undefined) {
  return constraint === "users_email_key"
    ? "A user with this email already exists."
    : "A user with this username already exists.";
}
