import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import type { StyleSampleDto, WritingStatsDto } from '../../shared/types.js';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { generateId } from '../utils/crypto.js';

interface StyleSampleRow {
  id: string;
  name: string;
  description: string;
  excerpt: string;
  created_at: string;
  updated_at: string;
}

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function rowToStyle(row: StyleSampleRow): StyleSampleDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    excerpt: row.excerpt,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createPhase3Router(db: AppDatabase, config: AppConfig): Router {
  const router = Router();
  const uploadsDir = path.join(config.dataDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });

  // 公开但不可猜测 UUID 文件名的图片读取（仅限白名单扩展名防路径穿越）
  router.get('/uploads/:filename', (req, res) => {
    const raw = req.params.filename || '';
    if (!/^[a-f0-9-]{36}\.(png|jpg|webp|gif)$/i.test(raw)) {
      res.status(404).json({ error: '图片不存在' });
      return;
    }
    const fullPath = path.join(uploadsDir, raw);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: '图片不存在' });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(fullPath);
  });

  // 以下接口需要登录
  router.use(requireAuth);

  // 图片 Base64 上传（单张最大 6MB）
  router.post('/uploads', (req: AuthRequest, res) => {
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.toLowerCase() : '';
    const dataBase64 = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64.trim() : '';
    const ext = ALLOWED_IMAGE_MIME[mimeType];
    if (!ext || !dataBase64) {
      res.status(400).json({ error: '仅支持 PNG / JPG / WebP / GIF 图片上传' });
      return;
    }

    const buffer = Buffer.from(dataBase64, 'base64');
    if (buffer.length === 0 || buffer.length > 6 * 1024 * 1024) {
      res.status(400).json({ error: '图片大小需在 1B～6MB 之间' });
      return;
    }

    const filename = `${generateId()}.${ext}`;
    fs.writeFileSync(path.join(uploadsDir, filename), buffer);
    res.status(201).json({
      filename,
      url: `/api/workspace/uploads/${filename}`,
    });
  });

  // 个人文风样张库 CRUD
  router.get('/styles', (req: AuthRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM style_samples WHERE user_id = ? ORDER BY updated_at DESC')
      .all(req.user!.id) as unknown as StyleSampleRow[];
    res.json({ styles: rows.map(rowToStyle) });
  });

  router.post('/styles', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 40) : '';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 200) : '';
    const excerpt =
      typeof req.body?.excerpt === 'string' ? req.body.excerpt.trim().slice(0, 4000) : '';

    if (!name || !excerpt) {
      res.status(400).json({ error: '请填写文风名称与样张正文' });
      return;
    }

    const id = generateId();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO style_samples (id, user_id, name, description, excerpt, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, userId, name, description, excerpt, now, now);

    const created = db
      .prepare('SELECT * FROM style_samples WHERE id = ? AND user_id = ?')
      .get(id, userId) as unknown as StyleSampleRow;
    res.status(201).json({ style: rowToStyle(created) });
  });

  router.delete('/styles/:id', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const existing = db
      .prepare('SELECT id FROM style_samples WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: '未找到该文风样张' });
      return;
    }
    db.prepare('DELETE FROM style_samples WHERE id = ? AND user_id = ?').run(existing.id, userId);
    res.json({ ok: true });
  });

  // 写作热力图与每日字数目标
  router.get('/stats', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const userRow = db
      .prepare('SELECT daily_goal FROM users WHERE id = ?')
      .get(userId) as unknown as { daily_goal?: number } | undefined;
    const dailyGoal = Math.max(100, Number(userRow?.daily_goal || 1000));

    const activityRows = db
      .prepare(
        `SELECT date_key, words_written FROM writing_activity
         WHERE user_id = ?
         ORDER BY date_key DESC
         LIMIT 90`,
      )
      .all(userId) as unknown as Array<{ date_key: string; words_written: number }>;

    const map = new Map(activityRows.map((r) => [r.date_key, Number(r.words_written || 0)]));
    const days: Array<{ date: string; words: number }> = [];
    const today = new Date();
    for (let i = 83; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      days.push({ date: key, words: map.get(key) || 0 });
    }

    const todayKey = today.toISOString().slice(0, 10);
    const todayWords = map.get(todayKey) || 0;

    let streakDays = 0;
    for (let i = 0; i < 90; i += 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      if ((map.get(key) || 0) > 0) {
        streakDays += 1;
      } else if (i > 0) {
        break;
      }
    }

    const payload: WritingStatsDto = {
      dailyGoal,
      todayWords,
      streakDays,
      days,
    };
    res.json(payload);
  });

  router.patch('/stats/goal', (req: AuthRequest, res) => {
    const rawGoal = Number(req.body?.dailyGoal);
    const dailyGoal = Number.isFinite(rawGoal)
      ? Math.min(20000, Math.max(100, Math.round(rawGoal)))
      : 1000;
    db.prepare('UPDATE users SET daily_goal = ?, updated_at = ? WHERE id = ?').run(
      dailyGoal,
      new Date().toISOString(),
      req.user!.id,
    );
    res.json({ dailyGoal });
  });

  return router;
}
