import type { NextApiRequest, NextApiResponse } from "next";
import { isDate } from "./date-range";
import { getSessionUser } from "./session";
import type { PublicUser } from "./users";

// Server-only helpers for API routes.

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";
type Handler = (req: NextApiRequest, res: NextApiResponse) => Promise<void>;
type AuthedHandler = (req: NextApiRequest, res: NextApiResponse, user: PublicUser) => Promise<void>;

/**
 * Routes requests by method and turns thrown ApiErrors into JSON `{ error }`.
 * Requests with a body must be JSON: browsers can't send that cross-site
 * without a CORS preflight, which (with SameSite=Lax cookies) blocks CSRF.
 */
export function apiRoute(handlers: Partial<Record<Method, Handler>>) {
  return async (req: NextApiRequest, res: NextApiResponse) => {
    const handler = handlers[req.method as Method];
    if (!handler) {
      res.setHeader("Allow", Object.keys(handlers).join(", "));
      return res.status(405).json({ error: "Method not allowed." });
    }
    if (req.method !== "GET" && !req.headers["content-type"]?.startsWith("application/json")) {
      return res.status(415).json({ error: "Expected a JSON body." });
    }
    try {
      await handler(req, res);
    } catch (err) {
      if (err instanceof ApiError) return res.status(err.status).json({ error: err.message });
      console.error(err);
      res.status(500).json({ error: "Something went wrong." });
    }
  };
}

export function withUser(handler: AuthedHandler): Handler {
  return async (req, res) => {
    const user = await getSessionUser(req, res);
    if (!user) throw new ApiError(401, "You are not logged in.");
    await handler(req, res, user);
  };
}

export function withAdmin(handler: AuthedHandler): Handler {
  return withUser(async (req, res, user) => {
    if (!user.isAdmin) throw new ApiError(403, "Only admins can do this.");
    await handler(req, res, user);
  });
}

/** A numeric route param (`[id]` by default), or a 404 with the given message. */
export function parseId(req: NextApiRequest, notFoundMessage: string, param = "id"): number {
  const id = Number(req.query[param]);
  if (!Number.isInteger(id) || id <= 0) throw new ApiError(404, notFoundMessage);
  return id;
}

export const parseUserId = (req: NextApiRequest) => parseId(req, "User not found.");

/** An optional positive-integer query param (`?name=12`), or a 400. */
export function queryInt(req: NextApiRequest, name: string): number | undefined {
  const value = req.query[name];
  if (value === undefined || value === "") return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new ApiError(400, `${name} must be a whole number.`);
  return n;
}

/** An optional `"YYYY-MM-DD"` query param (`?from=2026-11-06`), or a 400. */
export function queryDate(req: NextApiRequest, name: string): string | undefined {
  const value = req.query[name];
  if (value === undefined || value === "") return undefined;
  if (!isDate(value)) throw new ApiError(400, `${name} must be a date in YYYY-MM-DD format.`);
  return value;
}

/** Throws a 400 with the first validation message that isn't null. */
export function check(...messages: (string | null)[]) {
  const message = messages.find((m) => m !== null);
  if (message) throw new ApiError(400, message);
}
