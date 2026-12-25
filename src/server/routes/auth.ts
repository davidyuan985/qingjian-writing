import { Router, type Response } from 'express';
import {
  buildExcerpt,
  countChars,
  countWords,
  estimateReadingMinutes,
  extractPlainText,
} from '../../shared/textStats.js';
import { DEFAULT_USER_PREFERENCES, type UserDto } from '../../shared/types.js';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db.js';
import {
  parsePreferences,
  requireAuth,
  SESSION_COOKIE_NAME,
  type AuthRequest,
} from '../middleware/auth.js';
import {
  generateId,
  generateToken,
  hashPassword,
  sha256,
  verifyPassword,
} from '../utils/crypto.js';

interface UserRow {
  id: string;
  username: string;
  email: string;
  password_hash: string;
  preferences_json: string;
  created_at: string;
}

const WELCOME_HTML = `<h2>欢迎来到清笺，把纷杂思绪落于澄明纸面</h2>
<p>这是一片为你准备的轻量云端写作空间。你可以像写纸质笔记本一样自由记录，也可以随时唤醒温柔克制的 AI 助手协同创作。</p>
<h3>试试这些顺手的交互</h3>
<ul>
  <li><strong>划词 AI 改写</strong>：用鼠标选中任意一句话，浮窗即可一键润色、扩写、精简、切换语气或中英互译。</li>
  <li><strong>斜杠命令与智能续写</strong>：在空行输入 <code>/</code> 呼出排版与 AI 菜单，或随时按 <code>Ctrl+J</code> 让 AI 顺着上下文续写。</li>
  <li><strong>AI 写作伴侣</strong>：点击右上角「伴侣」图标（或按 <code>Ctrl+Shift+A</code>），让它基于全文为你生成大纲、起标题或提供修改建议。</li>
  <li><strong>纯净专注模式</strong>：点击「专注」图标隐藏所有侧栏，只留一页柔和纸面。</li>
</ul>
<blockquote>好文章往往不是一口气写完的，而是在一次次轻量打磨中慢慢浮现。</blockquote>
<h3>今日写作小清单</h3>
<ul data-type="taskList">
  <li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>点击左下角「AI 设置」，填入你的 OpenAI 兼容接口（如 DeepSeek、OpenAI、硅基流动或本地 Ollama）</p></div></li>
  <li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>选中上面任意一段文字，体验流式润色与一键替换</p></div></li>
  <li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>试着切换「晨雾白 / 暖宣纸 / 青瓷绿 / 夜墨」四套护眼主题</p></div></li>
</ul>`;

function setSessionCookie(res: Response, token: string, config: AppConfig) {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.authCookieSecure,
    maxAge: config.sessionTtlDays * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

function createSession(db: AppDatabase, userId: string, config: AppConfig): string {
  const token = generateToken();
  const tokenHash = sha256(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.sessionTtlDays * 24 * 60 * 60 * 1000);
  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(generateId(), userId, tokenHash, expiresAt.toISOString(), now.toISOString());
  return token;
}

function seedStarterContent(db: AppDatabase, userId: string) {
  const now = new Date().toISOString();
  const notebookId = generateId();
  db.prepare(
    `INSERT INTO notebooks (id, user_id, name, color, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(notebookId, userId, '日常随笔', '#2F7D65', 0, now, now);

  const plainText = extractPlainText(WELCOME_HTML);
  const wordCount = countWords(plainText);
  const charCount = countChars(plainText);
  const readingMinutes = estimateReadingMinutes(wordCount);
  const excerpt = buildExcerpt(plainText);
  const docId = generateId();

  db.prepare(
    `INSERT INTO documents (
      id, user_id, notebook_id, title, content_html, content_text, excerpt,
      tags_json, is_starred, is_trashed, trashed_at, word_count, char_count,
      reading_minutes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?, ?, ?)`,
  ).run(
    docId,
    userId,
    notebookId,
    '欢迎使用清笺',
    WELCOME_HTML,
    plainText,
    excerpt,
    JSON.stringify(['指南', '灵感']),
    1,
    wordCount,
    charCount,
    readingMinutes,
    now,
    now,
  );
}

function rowToUserDto(row: UserRow): UserDto {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    preferences: parsePreferences(row.preferences_json),
    createdAt: row.created_at,
  };
}

export function createAuthRouter(db: AppDatabase, config: AppConfig): Router {
  const router = Router();

  router.post('/register', (req, res) => {
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (rawUsername.length < 2 || rawUsername.length > 32) {
      res.status(400).json({ error: '用户名长度需在 2 到 32 个字符之间' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      res.status(400).json({ error: '请输入有效的邮箱地址' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: '密码长度需至少 6 位' });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?')
      .get(rawEmail, rawUsername.toLowerCase()) as { id: string } | undefined;
    if (existing) {
      res.status(409).json({ error: '该用户名或邮箱已被注册' });
      return;
    }

    const userId = generateId();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);
    const prefsJson = JSON.stringify(DEFAULT_USER_PREFERENCES);

    db.prepare(
      `INSERT INTO users (id, username, email, password_hash, preferences_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(userId, rawUsername, rawEmail, passwordHash, prefsJson, now, now);

    seedStarterContent(db, userId);

    const token = createSession(db, userId, config);
    setSessionCookie(res, token, config);

    res.status(201).json({
      user: {
        id: userId,
        username: rawUsername,
        email: rawEmail,
        preferences: { ...DEFAULT_USER_PREFERENCES },
        createdAt: now,
      },
    });
  });

  router.post('/login', (req, res) => {
    const identifier =
      typeof req.body?.identifier === 'string'
        ? req.body.identifier.trim()
        : typeof req.body?.email === 'string'
          ? req.body.email.trim()
          : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!identifier || !password) {
      res.status(400).json({ error: '请输入邮箱/用户名与密码' });
      return;
    }

    const row = db
      .prepare(
        `SELECT id, username, email, password_hash, preferences_json, created_at
         FROM users
         WHERE LOWER(email) = ? OR LOWER(username) = ?`,
      )
      .get(identifier.toLowerCase(), identifier.toLowerCase()) as UserRow | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: '账号或密码不正确' });
      return;
    }

    const token = createSession(db, row.id, config);
    setSessionCookie(res, token, config);

    res.json({ user: rowToUserDto(row) });
  });

  router.post('/logout', (req: AuthRequest, res) => {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof rawToken === 'string' && rawToken.trim()) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(rawToken));
    }
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: req.user });
  });

  router.patch('/preferences', requireAuth, (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const current = req.user!.preferences;
    const merged = parsePreferences(
      JSON.stringify({
        theme: req.body?.theme ?? current.theme,
        fontFamily: req.body?.fontFamily ?? current.fontFamily,
        fontSize: req.body?.fontSize ?? current.fontSize,
        lineHeight: req.body?.lineHeight ?? current.lineHeight,
      }),
    );
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET preferences_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(merged),
      now,
      userId,
    );
    res.json({
      user: {
        ...req.user!,
        preferences: merged,
      },
    });
  });

  return router;
}
