import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { loadConfig, type AppConfig } from './config.js';
import { createDatabase, type AppDatabase } from './db.js';
import { attachOptionalUser } from './middleware/auth.js';
import { createAiRouter } from './routes/ai.js';
import { createAuthRouter } from './routes/auth.js';
import { createBackupRouter } from './routes/backup.js';
import { createDocumentsRouter } from './routes/documents.js';
import { createLoreRouter } from './routes/lore.js';
import { createNotebooksRouter } from './routes/notebooks.js';
import { createQuickNotesRouter, createThreadsRouter } from './routes/notesAndThreads.js';
import { createPhase3Router } from './routes/workspace.js';
import { createPhase4Router } from './routes/delivery.js';

export interface CreateAppResult {
  app: Express;
  db: AppDatabase;
  config: AppConfig;
}

function normalizeBasePath(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === '/') return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function createApp(overrides: Partial<AppConfig> = {}): CreateAppResult {
  const config = loadConfig(overrides);
  const db = createDatabase(config.dbPath);
  const basePath = normalizeBasePath(process.env.BASE_PATH);

  const app = express();
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(express.json({ limit: '16mb' }));
  app.use(cookieParser());
  app.use(attachOptionalUser(db));

  const apiRouter = express.Router();

  // 健康检查
  apiRouter.get('/health', (_req, res) => {
    res.json({
      ok: true,
      name: 'qingjian-writing',
      timestamp: new Date().toISOString(),
    });
  });

  // 业务路由
  apiRouter.use('/auth', createAuthRouter(db, config));
  apiRouter.use('/notebooks', createNotebooksRouter(db));
  apiRouter.use('/documents', createDocumentsRouter(db));
  apiRouter.use('/ai', createAiRouter(db, config));
  apiRouter.use('/lore', createLoreRouter(db, config));
  apiRouter.use('/backup', createBackupRouter(db));
  apiRouter.use('/threads', createThreadsRouter(db));
  apiRouter.use('/notes', createQuickNotesRouter(db));
  apiRouter.use('/workspace', createPhase3Router(db, config));
  apiRouter.use('/delivery', createPhase4Router(db));

  // 未知 API 404
  apiRouter.use((_req, res) => {
    res.status(404).json({ error: 'API 接口不存在' });
  });

  app.use(`${basePath}/api`, apiRouter);
  if (basePath) {
    app.use('/api', apiRouter);
  }

  // 生产环境托管构建后的前端静态资源
  const clientDir = path.resolve(process.cwd(), 'dist', 'client');
  if (fs.existsSync(clientDir)) {
    if (basePath) {
      app.use(basePath, express.static(clientDir, { index: false }));
      app.get(`${basePath}*`, (req, res, next) => {
        if (req.path.startsWith(`${basePath}/api`)) return next();
        res.sendFile(path.join(clientDir, 'index.html'));
      });
    }
    app.use(express.static(clientDir, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(clientDir, 'index.html'));
    });
  }

  // 全局错误处理
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[qingjian-server error]', err);
    if (res.headersSent) return;
    res.status(500).json({ error: '服务器内部错误，请稍后重试' });
  });

  return { app, db, config };
}
