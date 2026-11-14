import { defineConfig } from 'drizzle-kit';

// Generate and check need no database. Studio opens the one `bun run db:studio` names, and there's
// no default, so it never lands on the live profile by accident.
const studioDatabase = process.env.VISOR_STUDIO_DATABASE;

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/server/database/schema.ts',
  out: './src/server/database/migrations',
  migrations: { table: 'durable_drizzle_migrations' },
  ...(studioDatabase ? { dbCredentials: { url: studioDatabase } } : {}),
});
