import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Migrations need a direct connection: Neon's pooled one (DATABASE_URL in
    // production) goes through PgBouncer, which has no session state.
    // Not env(): that throws when DATABASE_URL is unset, which would break
    // `prisma generate` in the Docker build where no database is configured.
    url: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || '',
  },
});
