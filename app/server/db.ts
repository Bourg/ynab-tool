import '@tanstack/react-start/server-only';
import { PrismaPg } from '@prisma/adapter-pg';
import { attachDatabasePool } from '@vercel/functions';
import { Pool } from 'pg';

import config from './config';

import { PrismaClient } from '~/generated/prisma/client';

function createPrismaClient() {
  const pool = new Pool({ connectionString: config.database.url });
  // On Vercel, keeps the function awake just long enough to close idle
  // connections before it is suspended. Does nothing elsewhere.
  attachDatabasePool(pool);
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

// Vite re-evaluates this module on every edit in development. Reuse one
// client across reloads so each edit doesn't open another connection pool.
const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient;
};

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
