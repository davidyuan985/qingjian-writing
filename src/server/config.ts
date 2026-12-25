import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  isProd: boolean;
  dataDir: string;
  dbPath: string;
  appSecret: string;
  authCookieSecure: boolean;
  sessionTtlDays: number;
  defaultAi: {
    baseUrl: string;
    apiKey: string;
    model: string;
  };
}

function loadOrCreateSecret(dataDir: string): string {
  const envSecret = process.env.APP_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const secretPath = path.join(dataDir, '.secret');
  if (fs.existsSync(secretPath)) {
    const saved = fs.readFileSync(secretPath, 'utf8').trim();
    if (saved.length >= 32) {
      return saved;
    }
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretPath, `${generated}\n`, { mode: 0o600 });
  return generated;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const isProd = nodeEnv === 'production';
  const dataDir = path.resolve(overrides.dataDir ?? process.env.DATA_DIR ?? './data');
  const dbPath = overrides.dbPath ?? path.join(dataDir, 'qingjian.db');
  const port = Number(overrides.port ?? process.env.PORT ?? (isProd ? 3000 : 3001));
  const authCookieSecure =
    overrides.authCookieSecure ??
    (process.env.AUTH_COOKIE_SECURE?.toLowerCase() === 'true');

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    nodeEnv,
    isProd,
    dataDir,
    dbPath,
    appSecret: overrides.appSecret ?? loadOrCreateSecret(dataDir),
    authCookieSecure,
    sessionTtlDays: overrides.sessionTtlDays ?? 30,
    defaultAi: overrides.defaultAi ?? {
      baseUrl: (process.env.DEFAULT_AI_BASE_URL ?? '').trim(),
      apiKey: (process.env.DEFAULT_AI_API_KEY ?? '').trim(),
      model: (process.env.DEFAULT_AI_MODEL ?? '').trim(),
    },
  };
}
