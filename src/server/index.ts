import { createApp } from './app.js';

const { app, db, config } = createApp();

const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(
    `[清笺 QingJian] 服务已启动: http://127.0.0.1:${config.port} (env=${config.nodeEnv}, db=${config.dbPath})`,
  );
});

function shutdown(signal: string) {
  console.log(`[清笺 QingJian] 收到 ${signal}，正在优雅关闭…`);
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore close error
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
