import { Pool, types, type PoolClient, type QueryResultRow } from "pg";

// Server-only. Never import this from client code.

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL,
  username      TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_admin      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS users_username_key ON users (lower(username));
-- Profile picture: a small WebP or JPEG (see avatar.ts), or NULL. avatar_updated_at
-- versions its URL so browsers can cache it. Added later, so not part of CREATE TABLE.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar BYTEA CHECK (octet_length(avatar) <= 32768);
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_updated_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);

-- A bank account, card or cash wallet. Private to its user: batches and
-- transactions are scoped to a user only through their account.
-- currency is only a fallback, for imported rows that don't have their own.
-- import_script is JavaScript run in the user's browser to read files.
CREATE TABLE IF NOT EXISTS accounts (
  id            SERIAL PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  currency      TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  import_script TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS accounts_user_name_key ON accounts (user_id, lower(name));

-- One imported file. Deleting a batch undoes the import.
CREATE TABLE IF NOT EXISTS import_batches (
  id              SERIAL PRIMARY KEY,
  account_id      INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  file_name       TEXT NOT NULL,
  file_hash       TEXT NOT NULL,
  row_count       INTEGER NOT NULL,
  imported_count  INTEGER NOT NULL,
  duplicate_count INTEGER NOT NULL,
  period_start    DATE,
  period_end      DATE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS import_batches_account_id_idx ON import_batches (account_id);

-- amount is signed, in the currency's minor units (-4550 = 45.50 spent).
-- date, amount, currency, description and raw are as the bank sent them and
-- never change; note and adjusted_amount are the user's. batch_id, raw and fingerprint are NULL
-- for transactions not imported from a file.
CREATE TABLE IF NOT EXISTS transactions (
  id          SERIAL PRIMARY KEY,
  account_id  INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  batch_id    INTEGER REFERENCES import_batches(id) ON DELETE CASCADE,
  date        DATE NOT NULL,
  amount      BIGINT NOT NULL,
  currency    TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  description TEXT NOT NULL,
  raw         JSONB,
  fingerprint TEXT,
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- What counts instead of amount, for when the user paid for others who paid
-- them back. NULL if it isn't reduced. Closer to 0 than amount, and never on
-- the other side of it. Added later, so it isn't part of CREATE TABLE.
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS adjusted_amount BIGINT
  CHECK (
    adjusted_amount BETWEEN LEAST(amount, 0) AND GREATEST(amount, 0) AND adjusted_amount <> amount
  );
CREATE UNIQUE INDEX IF NOT EXISTS transactions_account_fingerprint_key
  ON transactions (account_id, fingerprint);
CREATE INDEX IF NOT EXISTS transactions_account_date_idx ON transactions (account_id, date DESC, id DESC);
CREATE INDEX IF NOT EXISTS transactions_batch_id_idx ON transactions (batch_id);

-- Private to its user. The API makes sure that a transaction only gets tags
-- from the user who owns it.
CREATE TABLE IF NOT EXISTS tags (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Added later, so these aren't part of CREATE TABLE. Tags from before colors are gray.
ALTER TABLE tags ADD COLUMN IF NOT EXISTS color TEXT NOT NULL DEFAULT '#757575'
  CHECK (color ~ '^#[0-9a-f]{6}$');
-- Makes it a sub-tag, which can't have sub-tags (checked by the API). Sub-tags
-- become top-level tags when their parent is deleted.
ALTER TABLE tags ADD COLUMN IF NOT EXISTS parent_id INTEGER REFERENCES tags(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS tags_parent_id_idx ON tags (parent_id);
-- Sub-tags used to be able to have sub-tags. Moves those to the top-level tag above them.
WITH RECURSIVE roots AS (
  SELECT id, id AS root_id FROM tags WHERE parent_id IS NULL
  UNION ALL
  SELECT g.id, r.root_id FROM tags g JOIN roots r ON g.parent_id = r.id
)
UPDATE tags g SET parent_id = r.root_id
  FROM roots r
 WHERE r.id = g.id AND g.parent_id <> r.root_id;
-- Which imported transactions get the tag: a list of TagRules (see
-- validation.ts). They're only ever read and replaced together.
ALTER TABLE tags ADD COLUMN IF NOT EXISTS rules JSONB NOT NULL DEFAULT '[]';
-- Rules used to be a single { type, text }. Makes each a rule with one condition.
UPDATE tags SET rules = (
  SELECT jsonb_agg(
    CASE WHEN jsonb_exists(rule, 'conditions') THEN rule
    ELSE jsonb_build_object('conditions', jsonb_build_array(jsonb_build_object(
      'type', CASE rule->>'type' WHEN 'equals' THEN 'descriptionEquals' ELSE 'descriptionIncludes' END,
      'value', rule->>'text'
    ))) END
    ORDER BY n
  )
  FROM jsonb_array_elements(rules) WITH ORDINALITY AS r(rule, n)
)
WHERE EXISTS (
  SELECT 1 FROM jsonb_array_elements(rules) AS r(rule) WHERE NOT jsonb_exists(rule, 'conditions')
);
-- Conditions used to have a single value. Makes it a list of one.
UPDATE tags SET rules = (
  SELECT jsonb_agg(
    jsonb_build_object('conditions', (
      SELECT COALESCE(jsonb_agg(
        CASE WHEN jsonb_exists(c, 'value')
          THEN (c - 'value') || jsonb_build_object('values', jsonb_build_array(c->'value'))
          ELSE c END
        ORDER BY m
      ), '[]')
      FROM jsonb_array_elements(rule->'conditions') WITH ORDINALITY AS cs(c, m)
    ))
    ORDER BY n
  )
  FROM jsonb_array_elements(rules) WITH ORDINALITY AS r(rule, n)
)
WHERE EXISTS (
  SELECT 1 FROM jsonb_array_elements(rules) AS r(rule),
                jsonb_array_elements(rule->'conditions') AS cs(c)
   WHERE jsonb_exists(c, 'value')
);
CREATE UNIQUE INDEX IF NOT EXISTS tags_user_name_key ON tags (user_id, lower(name));

CREATE TABLE IF NOT EXISTS transaction_tags (
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  tag_id         INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (transaction_id, tag_id)
);
-- Whether a rule added the tag, rather than the user. Re-running rules only
-- removes these. Added later; unknown for older rows, so they count as the user's.
ALTER TABLE transaction_tags ADD COLUMN IF NOT EXISTS automatic BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS transaction_tags_tag_id_idx ON transaction_tags (tag_id);
`;

// DATE columns come back as "YYYY-MM-DD" strings. The default turns them into
// a Date at local midnight, which shifts the day when converted to UTC.
types.setTypeParser(types.builtins.DATE, (value) => value);

/**
 * ready: the current or finished attempt to create the tables; null after a
 * failed one. schema: the SCHEMA it ran, so a dev hot reload that changes it
 * runs the new one.
 */
type DbState = { pool: Pool; ready: Promise<void> | null; schema: string };

// Kept on globalThis so dev hot reloads reuse one pool instead of leaking connections.
const globalForDb = globalThis as typeof globalThis & { __db?: DbState };

async function createTables(pool: Pool) {
  const client = await pool.connect();
  try {
    // Serialize schema creation across processes starting at the same time.
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(727274)");
    await client.query(SCHEMA);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function init(): DbState {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
  }
  const pool = new Pool({ connectionString });
  // Idle connections drop when the database restarts. The pool replaces them,
  // but without a listener the error would crash the server.
  pool.on("error", (err) => console.error("Lost a database connection:", err.message));
  return { pool, ready: createTables(pool), schema: SCHEMA };
}

/**
 * Runs fn once the tables exist. If one turns out to be missing, the database
 * was reset while the server was running (npm run db:reset), so the tables are
 * created again and fn is retried once.
 */
async function withTables<T>(fn: (pool: Pool) => Promise<T>): Promise<T> {
  const db = (globalForDb.__db ??= init());
  if (db.schema !== SCHEMA) {
    db.schema = SCHEMA;
    db.ready = null;
  }
  const ready = (db.ready ??= createTables(db.pool));
  try {
    await ready;
  } catch (err) {
    // Allow a retry on the next request if the database was unreachable.
    if (db.ready === ready) db.ready = null;
    throw err;
  }
  try {
    return await fn(db.pool);
  } catch (err) {
    if (!isUndefinedTable(err)) throw err;
    // Requests failing at the same time share one attempt.
    if (db.ready === ready) db.ready = createTables(db.pool);
    await db.ready;
    return await fn(db.pool);
  }
}

export async function query<T extends QueryResultRow>(text: string, params: unknown[] = []) {
  return withTables((pool) => pool.query<T>(text, params));
}

/** Runs fn in a transaction. fn may run twice (see withTables), so it should only use the database. */
export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  return withTables(async (pool) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  });
}

/** True when err means a table doesn't exist. */
function isUndefinedTable(err: unknown) {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "42P01";
}

/** True when err is a Postgres unique-constraint violation. */
export function isUniqueViolation(err: unknown): err is { constraint?: string } {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}
