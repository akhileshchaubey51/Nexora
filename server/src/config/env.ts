import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const parseCsv = (val: string | undefined, fallback: string[]): string[] => {
  if (!val) return fallback;
  return val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
};

const rawDatabaseUrl =
  process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/nexora?schema=public';
const isRemoteDatabase =
  /^postgres(ql)?:\/\//i.test(rawDatabaseUrl) &&
  !rawDatabaseUrl.includes('localhost') &&
  !rawDatabaseUrl.includes('127.0.0.1');

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 4000),
  clientUrl: process.env.CLIENT_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:5173',
  serverUrl: process.env.SERVER_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:4000',
  allowedOrigins: Array.from(
    new Set(
      [
        process.env.CLIENT_URL,
        process.env.SERVER_URL,
        process.env.RENDER_EXTERNAL_URL,
        'http://localhost:5173',
      ].filter((v): v is string => Boolean(v && v.trim()))
    )
  ),

  usePglite:
    process.env.USE_PGLITE !== 'false' &&
    process.env.NODE_ENV !== 'production' &&
    !isRemoteDatabase,
  pgliteDataDir: path.resolve(process.cwd(), process.env.PGLITE_DATA_DIR || './data/pglite'),
  databaseUrl: rawDatabaseUrl,

  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET || 'nexora-dev-access-secret-change-in-production-32ch',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET || 'nexora-dev-refresh-secret-change-in-production-32ch',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresDays: Number(process.env.JWT_REFRESH_EXPIRES_DAYS || 7),
  cookieSecure: process.env.COOKIE_SECURE === 'true',

  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || './storage/uploads'),
  maxFileSizeBytes: Number(process.env.MAX_FILE_SIZE_MB || 25) * 1024 * 1024,

  stunUrls: parseCsv(process.env.STUN_URLS, [
    'stun:stun.l.google.com:19302',
    'stun:stun1.l.google.com:19302',
  ]),
  turnUrl: process.env.TURN_URL || '',
  turnUsername: process.env.TURN_USERNAME || '',
  turnCredential: process.env.TURN_CREDENTIAL || '',

  livekitUrl: process.env.LIVEKIT_URL || '',
  livekitApiKey: process.env.LIVEKIT_API_KEY || '',
  livekitApiSecret: process.env.LIVEKIT_API_SECRET || '',

  aiProvider: (process.env.AI_PROVIDER || 'none').toLowerCase() as 'gemini' | 'openai' | 'groq' | 'none',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqBaseUrl: process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1',
  groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openaiBaseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
};

export const isLiveKitConfigured = () =>
  Boolean(env.livekitUrl && env.livekitApiKey && env.livekitApiSecret);

export const isAiConfigured = () => {
  if (env.aiProvider === 'gemini') return Boolean(env.geminiApiKey);
  if (env.aiProvider === 'groq') return Boolean(env.groqApiKey);
  if (env.aiProvider === 'openai') return Boolean(env.openaiApiKey);
  if (env.geminiApiKey || env.groqApiKey || env.openaiApiKey) return true;
  return false;
};
