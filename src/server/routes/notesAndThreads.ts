import { Router } from 'express';
import { normalizeTags } from '../../shared/textStats.js';
import type { PlotThreadDto, QuickNoteDto, ThreadStatus } from '../../shared/types.js';
import type { AppDatabase } from '../db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { generateId } from '../utils/crypto.js';

interface PlotThreadRow {
  id: string;
  notebook_id: string | null;
  document_id: string | null;
  title: string;
  note: string;
  status: string;
  created_at: string;
  updated_at: string;
}

interface QuickNoteRow {
  id: string;
  content: string;
  tags_json: string;
  created_at: string;
  updated_at: string;
}

function normalizeThreadStatus(raw: unknown): ThreadStatus {
  if (raw === 'progress' || raw === 'resolved') return raw;
  return 'planted';
}

function rowToThread(row: PlotThreadRow): PlotThreadDto {
  return {
    id: row.id,
    notebookId: row.notebook_id,
    documentId: row.document_id,
    title: row.title,
    note: row.note,
    status: normalizeThreadStatus(row.status),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToNote(row: QuickNoteRow): QuickNoteDto {
  let tags: string[] = [];
  try {
    tags = normalizeTags(JSON.parse(row.tags_json));
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    content: row.content,
    tags,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createThreadsRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
    const rows = db
      .prepare('SELECT * FROM plot_threads WHERE user_id = ? ORDER BY updated_at DESC')
      .all(userId) as unknown as PlotThreadRow[];

    let threads = rows.map(rowToThread);
    if (statusFilter === 'planted' || statusFilter === 'progress' || statusFilter === 'resolved') {
      threads = threads.filter((t) => t.status === statusFilter);
    }
    res.json({ threads });
  });

  router.post('/', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
    if (!title) {
      res.status(400).json({ error: '请输入伏笔或待办标题' });
      return;
    }
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 2000) : '';
    const status = normalizeThreadStatus(req.body?.status);
    const notebookId =
      typeof req.body?.notebookId === 'string' && req.body.notebookId.trim()
        ? req.body.notebookId.trim()
        : null;
    const documentId =
      typeof req.body?.documentId === 'string' && req.body.documentId.trim()
        ? req.body.documentId.trim()
        : null;

    const id = generateId();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO plot_threads (id, user_id, notebook_id, document_id, title, note, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, userId, notebookId, documentId, title, note, status, now, now);

    const created = db
      .prepare('SELECT * FROM plot_threads WHERE id = ? AND user_id = ?')
      .get(id, userId) as unknown as PlotThreadRow;
    res.status(201).json({ thread: rowToThread(created) });
  });

  router.patch('/:id', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const existing = db
      .prepare('SELECT * FROM plot_threads WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as unknown as PlotThreadRow | undefined;
    if (!existing) {
      res.status(404).json({ error: '未找到该伏笔记录' });
      return;
    }

    const title =
      typeof req.body?.title === 'string'
        ? req.body.title.trim().slice(0, 120) || existing.title
        : existing.title;
    const note =
      typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 2000) : existing.note;
    const status =
      req.body?.status !== undefined
        ? normalizeThreadStatus(req.body.status)
        : normalizeThreadStatus(existing.status);
    const now = new Date().toISOString();

    db.prepare(
      'UPDATE plot_threads SET title = ?, note = ?, status = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    ).run(title, note, status, now, existing.id, userId);

    const updated = db
      .prepare('SELECT * FROM plot_threads WHERE id = ? AND user_id = ?')
      .get(existing.id, userId) as unknown as PlotThreadRow;
    res.json({ thread: rowToThread(updated) });
  });

  router.delete('/:id', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const existing = db
      .prepare('SELECT id FROM plot_threads WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: '未找到该伏笔记录' });
      return;
    }
    db.prepare('DELETE FROM plot_threads WHERE id = ? AND user_id = ?').run(existing.id, userId);
    res.json({ ok: true });
  });

  return router;
}

export function createQuickNotesRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', (req: AuthRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM quick_notes WHERE user_id = ? ORDER BY created_at DESC LIMIT 200')
      .all(req.user!.id) as unknown as QuickNoteRow[];
    res.json({ notes: rows.map(rowToNote) });
  });

  router.post('/', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const content =
      typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 4000) : '';
    if (!content) {
      res.status(400).json({ error: '写下一点灵感再保存吧' });
      return;
    }
    const tags = normalizeTags(req.body?.tags);
    const id = generateId();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO quick_notes (id, user_id, content, tags_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, userId, content, JSON.stringify(tags), now, now);

    const created = db
      .prepare('SELECT * FROM quick_notes WHERE id = ? AND user_id = ?')
      .get(id, userId) as unknown as QuickNoteRow;
    res.status(201).json({ note: rowToNote(created) });
  });

  router.delete('/:id', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const existing = db
      .prepare('SELECT id FROM quick_notes WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: '未找到该闪念便签' });
      return;
    }
    db.prepare('DELETE FROM quick_notes WHERE id = ? AND user_id = ?').run(existing.id, userId);
    res.json({ ok: true });
  });

  return router;
}
