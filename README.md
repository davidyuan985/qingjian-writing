# 清笺 · QingJian

> 简约清新、轻量可自托管的云端多用户 AI 写作空间

## 核心特性

- **纯净清新纸面**：四套低饱和护眼主题（晨雾白 / 暖宣纸 / 青瓷绿 / 夜墨）、无衬线/衬线纸感字体切换、专注写作模式（`Ctrl+Shift+F`）。
- **轻量多用户架构**：单进程 Node.js 24（内置 `node:sqlite`，零原生编译依赖）+ Express + React 18 + Tiptap；注册/登录与多用户数据完全隔离，密码采用 `scrypt` 加盐哈希，用户自定义 AI Key 采用 AES-256-GCM 加密存储。
- **全能 AI 写作协同**（兼容所有 OpenAI `/chat/completions` 协议：DeepSeek、OpenAI、硅基流动、Ollama 本地等）：
  - **划词浮窗 AI 改写**：润色、扩写、精简、改语气（正式 / 自然 / 诗意 / 学术）、纠错、中英互译、自定义指令，流式预览并支持替换或插入下方。
  - **行内 `/` 斜杠命令 & `Ctrl+J` 续写**：快速插入排版块，或触发 AI 续写下文、按指令生成段落、拟定提纲。
  - **侧边 AI 写作伴侣**（`Ctrl+Shift+A`）：自动感知当前文章全文，内置快捷指令（生成大纲、起标题、文章诊断、提炼摘要、拓展观点），对话按文档持久化并支持一键插入文末。
- **安心写作套件**：笔记本分类、标签云、实时全文检索、星标收藏、回收站软删除与恢复、自动/手动历史快照回溯（恢复前自动备份原版）、文档大纲目录、Markdown / HTML / 打印 PDF 导出及 Markdown 导入。

## 本地开发

要求：Node.js `>= 22.5`（推荐 Node.js 24）。

```bash
npm install
npm run dev
```

- 前端开发地址：`http://127.0.0.1:5173`
- 后端 API 地址：`http://127.0.0.1:3001`（Vite 自动代理 `/api`）

> Windows PowerShell 若禁止 `.ps1` 脚本执行，请将 `npm` 替换为 `npm.cmd`。

## 运行测试与构建

```bash
npm run typecheck   # 前后端 TypeScript 类型检查
npm test            # 端到端集成测试（含多用户隔离与 Mock OpenAI SSE）
npm run build       # 构建前端 dist/client 与后端 dist/server
npm start           # 启动生产单进程服务（默认端口 3000）
```

## 云服务器（VPS）部署

### 方式一：Docker Compose（推荐）

```bash
cp .env.example .env
# 可按需编辑 .env 中的 APP_SECRET、AUTH_COOKIE_SECURE、DEFAULT_AI_* 等变量
docker compose up -d --build
```

数据会持久化在宿主机 `./data/` 目录（含 `qingjian.db` 与自动生成的 `.secret`）。

### 方式二：systemd + Nginx

1. 在服务器上执行 `npm ci && npm run build`，将项目放置于 `/opt/qingjian` 并配置 `.env`。
2. 复制 `deploy/qingjian.service` 到 `/etc/systemd/system/`，执行：
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now qingjian
   ```
3. 参考 `deploy/nginx.conf.example` 配置 Nginx 反向代理（注意保留 `proxy_buffering off;` 以确保 AI 流式输出顺滑），并建议搭配 Certbot 启用 HTTPS 后将 `.env` 中 `AUTH_COOKIE_SECURE` 设为 `true`。

## 环境变量说明

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `3000`（开发 `3001`） | 服务监听端口 |
| `DATA_DIR` | `./data` | SQLite 数据库与密钥目录 |
| `APP_SECRET` | 自动生成 | AES-256-GCM 加密用户 AI Key 的主密钥；留空自动生成到 `data/.secret` |
| `AUTH_COOKIE_SECURE` | `false` | 启用 HTTPS 时设为 `true` |
| `DEFAULT_AI_BASE_URL` | 空 | 可选：公共默认 OpenAI 兼容接口地址 |
| `DEFAULT_AI_API_KEY` | 空 | 可选：公共默认 API Key |
| `DEFAULT_AI_MODEL` | 空 | 可选：公共默认模型名 |
