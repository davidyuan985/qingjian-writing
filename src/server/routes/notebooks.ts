import { Router } from 'express';
import type { NotebookCounts, NotebookDto, TagCount } from '../../shared/types.js';
import type { AppDatabase } from '../db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { generateId } from '../utils/crypto.js';

interface NotebookRow {
  id: string;
  name: string;
  color: string;
  sort_order: number;
  document_count: number;
  created_at: string;
  updated_at: string;
}

const ALLOWED_COLORS = new Set([
  '#2F7D65',
  '#4F7D9B',
  '#8E7AA8',
  '#B87A52',
  '#6B8E5C',
  '#9E6B7B',
  '#6B7B8C',
]);

export function createNotebooksRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', (req: AuthRequest, res) => {
    const userId = req.user!.id;

    const rows = db
      .prepare(
        `SELECT n.id, n.name, n.color, n.sort_order, n.created_at, n.updated_at,
                COUNT(d.id) AS document_count
         FROM notebooks n
         LEFT JOIN documents d
           ON d.notebook_id = n.id AND d.user_id = n.user_id AND d.is_trashed = 0
         WHERE n.user_id = ?
         GROUP BY n.id
         ORDER BY n.sort_order ASC, n.created_at ASC`,
      )
      .all(userId) as unknown as NotebookRow[];

    const notebooks: NotebookDto[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      sortOrder: r.sort_order,
      documentCount: Number(r.document_count || 0),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));

    const countsRow = db
      .prepare(
        `SELECT
           SUM(CASE WHEN is_trashed = 0 THEN 1 ELSE 0 END) AS all_count,
           SUM(CASE WHEN is_trashed = 0 AND is_starred = 1 THEN 1 ELSE 0 END) AS starred_count,
           SUM(CASE WHEN is_trashed = 1 THEN 1 ELSE 0 END) AS trash_count,
           SUM(CASE WHEN is_trashed = 0 AND notebook_id IS NULL THEN 1 ELSE 0 END) AS uncategorized_count
         FROM documents
         WHERE user_id = ?`,
      )
      .get(userId) as {
      all_count: number | null;
      starred_count: number | null;
      trash_count: number | null;
      uncategorized_count: number | null;
    };

    const counts: NotebookCounts = {
      all: Number(countsRow?.all_count || 0),
      starred: Number(countsRow?.starred_count || 0),
      trash: Number(countsRow?.trash_count || 0),
      uncategorized: Number(countsRow?.uncategorized_count || 0),
    };

    const tagRows = db
      .prepare('SELECT tags_json FROM documents WHERE user_id = ? AND is_trashed = 0')
      .all(userId) as unknown as Array<{ tags_json: string }>;

    const tagMap = new Map<string, number>();
    for (const row of tagRows) {
      try {
        const list = JSON.parse(row.tags_json) as unknown[];
        if (Array.isArray(list)) {
          for (const t of list) {
            if (typeof t === 'string' && t.trim()) {
              const key = t.trim();
              tagMap.set(key, (tagMap.get(key) || 0) + 1);
            }
          }
        }
      } catch {
        // ignore invalid json
      }
    }

    const tags: TagCount[] = Array.from(tagMap.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));

    res.json({ notebooks, counts, tags });
  });

  router.post('/', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 40) : '';
    const color =
      typeof req.body?.color === 'string' && ALLOWED_COLORS.has(req.body.color)
        ? req.body.color
        : '#2F7D65';

    if (!name) {
      res.status(400).json({ error: '请输入笔记本名称' });
      return;
    }

    const maxOrderRow = db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM notebooks WHERE user_id = ?')
      .get(userId) as { max_order: number };

    const id = generateId();
    const now = new Date().toISOString();
    const sortOrder = Number(maxOrderRow?.max_order ?? -1) + 1;

    db.prepare(
      `INSERT INTO notebooks (id, user_id, name, color, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, userId, name, color, sortOrder, now, now);

    const notebook: NotebookDto = {
      id,
      name,
      color,
      sortOrder,
      documentCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    res.status(201).json({ notebook });
  });

  router.patch('/:id', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const id = req.params.id;
    const existing = db
      .prepare('SELECT id, name, color, sort_order, created_at, updated_at FROM notebooks WHERE id = ? AND user_id = ?')
      .get(id, userId) as Omit<NotebookRow, 'document_count'> | undefined;

    if (!existing) {
      res.status(404).json({ error: '未找到该笔记本' });
      return;
    }

    const name =
      typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 40) : existing.name;
    if (!name) {
      res.status(400).json({ error: '笔记本名称不能为空' });
      return;
    }
    const color =
      typeof req.body?.color === 'string' && ALLOWED_COLORS.has(req.body.color)
        ? req.body.color
        : existing.color;
    const now = new Date().toISOString();

    db.prepare('UPDATE notebooks SET name = ?, color = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
      name,
      color,
      now,
      id,
      userId,
    );

    const docCountRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM documents WHERE notebook_id = ? AND user_id = ? AND is_trashed = 0')
      .get(id, userId) as { cnt: number };

    res.json({
      notebook: {
        id,
        name,
        color,
        sortOrder: existing.sort_order,
        documentCount: Number(docCountRow?.cnt || 0),
        createdAt: existing.created_at,
        updatedAt: now,
      },
    });
  });

  router.delete('/:id', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const id = req.params.id;
    const existing = db
      .prepare('SELECT id FROM notebooks WHERE id = ? AND user_id = ?')
      .get(id, userId) as { id: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: '未找到该笔记本' });
      return;
    }

    // 所属文档自动转为未分类（FOREIGN KEY ON DELETE SET NULL 同样保障）
    db.prepare('UPDATE documents SET notebook_id = NULL WHERE notebook_id = ? AND user_id = ?').run(
      id,
      userId,
    );
    db.prepare('DELETE FROM notebooks WHERE id = ? AND user_id = ?').run(id, userId);

    res.json({ ok: true });
  });

  return router;
}
