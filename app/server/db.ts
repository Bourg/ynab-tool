import '@tanstack/react-start/server-only';
import { PrismaPg } from '@prisma/adapter-pg';

import config from './config';

import { PrismaClient } from '~/generated/prisma/client';

function createPrismaClient() {
  const adapter = new PrismaPg({ connectionString: config.database.url });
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
