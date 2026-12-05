import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { GetServerSidePropsContext, GetServerSidePropsResult } from "next";
import { query } from "./db";
import { countUsers, toPublicUser, type PublicUser, type UserRow } from "./users";

// Server-only. Sessions are random tokens in an HttpOnly cookie; the database
// stores only their SHA-256, so a leaked database can't be used to log in.

export const SESSION_COOKIE = "session";
const SESSION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

type Req = IncomingMessage & { cookies: Partial<Record<string, string>> };

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Secure cookies only over HTTPS, so a plain-HTTP LAN install still works. */
function isHttps(req: IncomingMessage) {
  const proto = req.headers["x-forwarded-proto"];
  const first = (Array.isArray(proto) ? proto[0] : proto)?.split(",")[0].trim();
  return first === "https" || Boolean((req.socket as { encrypted?: boolean }).encrypted);
}

function setCookie(req: IncomingMessage, res: ServerResponse, value: string, maxAgeSeconds: number) {
  const parts = [
    `${SESSION_COOKIE}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps(req)) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

export async function createSession(req: IncomingMessage, res: ServerResponse, userId: number) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * DAY_MS);
  await query("INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)", [
    hashToken(token),
    userId,
    expires,
  ]);
  // Opportunistic cleanup of expired sessions.
  await query("DELETE FROM sessions WHERE expires_at < now()");
  setCookie(req, res, token, SESSION_DAYS * 24 * 60 * 60);
}

export async function destroySession(req: Req, res: ServerResponse) {
  const token = req.cookies[SESSION_COOKIE];
  if (token) await query("DELETE FROM sessions WHERE id = $1", [hashToken(token)]);
  setCookie(req, res, "", 0);
}

/**
 * The logged-in user, or null. Sessions slide: once less than half the
 * lifetime is left, the expiry is pushed out again.
 */
export async function getSessionUser(req: Req, res: ServerResponse): Promise<PublicUser | null> {
  const token = req.cookies[SESSION_COOKIE];
  if (!token) return null;
  const id = hashToken(token);
  const { rows } = await query<UserRow & { expires_at: Date }>(
    `SELECT u.id, u.email, u.username, u.is_admin, u.created_at, u.avatar_updated_at, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = $1 AND s.expires_at > now()`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  if (row.expires_at.getTime() - Date.now() < (SESSION_DAYS / 2) * DAY_MS) {
    const expires = new Date(Date.now() + SESSION_DAYS * DAY_MS);
    await query("UPDATE sessions SET expires_at = $2 WHERE id = $1", [id, expires]);
    setCookie(req, res, token, SESSION_DAYS * 24 * 60 * 60);
  }
  return toPublicUser(row);
}

/** Log out every session of a user, optionally keeping the current one. */
export async function destroyUserSessions(userId: number, keepReq?: Req) {
  const keep = keepReq?.cookies[SESSION_COOKIE];
  await query("DELETE FROM sessions WHERE user_id = $1 AND id <> $2", [
    userId,
    keep ? hashToken(keep) : "",
  ]);
}

const redirect = (destination: string) => ({ redirect: { destination, permanent: false } }) as const;

/**
 * getServerSideProps guard for app pages: sends visitors to /setup when there
 * are no users yet, and to /login when they aren't logged in.
 */
export async function requireUser(
  ctx: GetServerSidePropsContext,
): Promise<GetServerSidePropsResult<{ user: PublicUser }>> {
  const user = await getSessionUser(ctx.req, ctx.res);
  if (user) return { props: { user } };
  return redirect((await countUsers()) === 0 ? "/setup" : "/login");
}

/** getServerSideProps guard for /login: skips it when already logged in or not set up. */
export async function requireLoggedOut(
  ctx: GetServerSidePropsContext,
): Promise<GetServerSidePropsResult<Record<string, never>>> {
  if ((await countUsers()) === 0) return redirect("/setup");
  if (await getSessionUser(ctx.req, ctx.res)) return redirect("/");
  return { props: {} };
}

/** getServerSideProps guard for /setup: only reachable while there are no users. */
export async function requireNoUsers(): Promise<GetServerSidePropsResult<Record<string, never>>> {
  if ((await countUsers()) > 0) return redirect("/login");
  return { props: {} };
}
