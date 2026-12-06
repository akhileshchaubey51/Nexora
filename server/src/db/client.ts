import fs from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

let prismaInstance: PrismaClient | null = null;
let pgliteDb: PGlite | null = null;
let pgliteSocket: PGLiteSocketServer | null = null;
let activeDatabaseUrl: string = env.databaseUrl;

export function getActiveDatabaseUrl(): string {
  return activeDatabaseUrl;
}

export async function startLocalPglite(options?: {
  dataDir?: string;
  port?: number;
  inMemory?: boolean;
}): Promise<string> {
  if (pgliteSocket) {
    return activeDatabaseUrl;
  }

  const inMemory = options?.inMemory ?? false;
  const dir = options?.dataDir ?? env.pgliteDataDir;
  if (!inMemory) {
    fs.mkdirSync(dir, { recursive: true });
  }

  pgliteDb = inMemory ? new PGlite() : new PGlite(dir);
  await pgliteDb.waitReady;

  pgliteSocket = new PGLiteSocketServer({
    db: pgliteDb,
    host: '127.0.0.1',
    port: options?.port ?? 5432,
    maxConnections: 25,
  });

  await pgliteSocket.start();
  const conn = pgliteSocket.getServerConn(); // e.g. 127.0.0.1:5432
  activeDatabaseUrl = `postgresql://postgres:postgres@${conn}/postgres?sslmode=disable&connection_limit=1&pgbouncer=true`;
  process.env.DATABASE_URL = activeDatabaseUrl;

  logger.info(
    { conn, mode: inMemory ? 'memory' : dir },
    'Local PGlite PostgreSQL socket server started'
  );
  return activeDatabaseUrl;
}

export async function initDatabase(options?: {
  inMemory?: boolean;
  port?: number;
  forceUrl?: string;
}): Promise<PrismaClient> {
  if (prismaInstance) return prismaInstance;

  if (options?.forceUrl) {
    activeDatabaseUrl = options.forceUrl;
  } else if (env.usePglite || options?.inMemory) {
    await startLocalPglite({
      inMemory: options?.inMemory,
      port: options?.port ?? (options?.inMemory ? 0 : 5432),
    });
  }

  prismaInstance = new PrismaClient({
    datasources: {
      db: { url: activeDatabaseUrl },
    },
  });

  await prismaInstance.$connect();
  return prismaInstance;
}

export function getPrisma(): PrismaClient {
  if (!prismaInstance) {
    prismaInstance = new PrismaClient({
      datasources: { db: { url: activeDatabaseUrl } },
    });
  }
  return prismaInstance;
}

export async function closeDatabase(): Promise<void> {
  if (prismaInstance) {
    await prismaInstance.$disconnect().catch(() => undefined);
    prismaInstance = null;
  }
  if (pgliteSocket) {
    await pgliteSocket.stop().catch(() => undefined);
    pgliteSocket = null;
  }
  if (pgliteDb) {
    await pgliteDb.close().catch(() => undefined);
    pgliteDb = null;
  }
}
