/**
 * Колонки модерации и таблица банов по telegramId.
 * В проде synchronize выключен — тот же приём, что у isBanned: идемпотентный
 * ALTER/CREATE на старте процесса. Это не ручной прогон миграции по базе.
 */
export async function ensureUserModerationSchema(
  query: (sql: string) => Promise<unknown>,
): Promise<void> {
  await query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS "isBanned" boolean NOT NULL DEFAULT false;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS "banReason" text;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS "bannedAt" timestamptz;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS "identityFirstName" character varying(255);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS "identityLastName" character varying(255);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS "identityUsername" character varying(255);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS "identityCompanyName" character varying(255);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS "deletedAt" timestamptz;
    CREATE INDEX IF NOT EXISTS idx_users_is_banned ON users ("isBanned");
    CREATE INDEX IF NOT EXISTS idx_users_deleted_at ON users ("deletedAt");

    CREATE TABLE IF NOT EXISTS telegram_bans (
      id uuid PRIMARY KEY,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      "telegramId" character varying(255) NOT NULL,
      reason text,
      "bannedAt" timestamptz NOT NULL DEFAULT now(),
      "userId" character varying(255),
      username character varying(255),
      "firstName" character varying(255),
      "lastName" character varying(255)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_telegram_bans_telegram_id ON telegram_bans ("telegramId");
  `);
}
