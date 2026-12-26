import { Router } from 'express';
import {
  buildExcerpt,
  countChars,
  countWords,
  estimateReadingMinutes,
  extractPlainText,
  normalizeTags,
} from '../../shared/textStats.js';
import type {
  DocumentDto,
  DocumentStatus,
  DocumentSummaryDto,
  SnapshotDto,
  SnapshotSummaryDto,
} from '../../shared/types.js';
import type { AppDatabase } from '../db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { generateId } from '../utils/crypto.js';

interface DocumentRow {
  id: string;
  user_id: string;
  notebook_id: string | null;
  title: string;
  content_html: string;
  content_text: string;
  excerpt: string;
  summary: string;
  chapter_goal: string;
  status: string;
  sort_order: number;
  tags_json: string;
  is_starred: number;
  is_trashed: number;
  trashed_at: string | null;
  word_count: number;
  char_count: number;
  reading_minutes: number;
  created_at: string;
  updated_at: string;
}

interface SnapshotRow {
  id: string;
  document_id: string;
  title: string;
  content_html: string;
  content_text: string;
  word_count: number;
  label: string;
  created_at: string;
}

function parseTagsJson(raw: string): string[] {
  try {
    return normalizeTags(JSON.parse(raw));
  } catch {
    return [];
  }
}

function normalizeDocStatus(raw: unknown): DocumentStatus {
  return raw === 'revising' || raw === 'done' ? raw : 'draft';
}

function rowToSummary(row: DocumentRow): DocumentSummaryDto {
  return {
    id: row.id,
    notebookId: row.notebook_id,
    title: row.title,
    excerpt: row.excerpt,
    summary: row.summary || '',
    chapterGoal: row.chapter_goal || '',
    status: normalizeDocStatus(row.status),
    sortOrder: Number(row.sort_order || 0),
    tags: parseTagsJson(row.tags_json),
    isStarred: Boolean(row.is_starred),
    isTrashed: Boolean(row.is_trashed),
    trashedAt: row.trashed_at,
    wordCount: row.word_count,
    charCount: row.char_count,
    readingMinutes: row.reading_minutes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToDoc(row: DocumentRow): DocumentDto {
  return {
    ...rowToSummary(row),
    contentHtml: row.content_html,
    contentText: row.content_text,
  };
}

function insertSnapshot(
  db: AppDatabase,
  userId: string,
  doc: { id: string; title: string; content_html: string; content_text: string; word_count: number },
  label: string,
): SnapshotDto {
  const id = generateId();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO document_snapshots (
      id, document_id, user_id, title, content_html, content_text, word_count, label, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, doc.id, userId, doc.title, doc.content_html, doc.content_text, doc.word_count, label, now);

  // 每篇文档最多保留 30 条自动快照，避免占用过多空间
  if (label === '自动快照') {
    const oldRows = db
      .prepare(
        `SELECT id FROM document_snapshots
         WHERE document_id = ? AND user_id = ? AND label = '自动快照'
         ORDER BY created_at DESC
         LIMIT -1 OFFSET 30`,
      )
      .all(doc.id, userId) as unknown as Array<{ id: string }>;
    for (const old of oldRows) {
      db.prepare('DELETE FROM document_snapshots WHERE id = ?').run(old.id);
    }
  }

  return {
    id,
    documentId: doc.id,
    title: doc.title,
    label,
    wordCount: doc.word_count,
    contentHtml: doc.content_html,
    contentText: doc.content_text,
    createdAt: now,
  };
}

export function createDocumentsRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';
    const notebookId = typeof req.query.notebookId === 'string' ? req.query.notebookId.trim() : '';
    const tag = typeof req.query.tag === 'string' ? req.query.tag.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'updated_desc';

    const where: string[] = ['user_id = ?'];
    const params: Array<string | number> = [userId];

    if (scope === 'trash') {
      where.push('is_trashed = 1');
    } else {
      where.push('is_trashed = 0');
      if (scope === 'starred') {
        where.push('is_starred = 1');
      } else if (scope === 'uncategorized') {
        where.push('notebook_id IS NULL');
      } else if (notebookId) {
        where.push('notebook_id = ?');
        params.push(notebookId);
      }
    }

    if (q) {
      const like = `%${q.toLowerCase()}%`;
      where.push('(LOWER(title) LIKE ? OR LOWER(content_text) LIKE ? OR LOWER(tags_json) LIKE ?)');
      params.push(like, like, like);
    }

    let orderBy = 'updated_at DESC';
    if (sort === 'created_desc') orderBy = 'created_at DESC';
    else if (sort === 'title_asc') orderBy = 'LOWER(title) ASC, updated_at DESC';
    else if (sort === 'words_desc') orderBy = 'word_count DESC, updated_at DESC';
    else if (sort === 'manual') orderBy = 'sort_order ASC, created_at ASC';

    const rows = db
      .prepare(
        `SELECT * FROM documents
         WHERE ${where.join(' AND ')}
         ORDER BY ${orderBy}`,
      )
      .all(...params) as unknown as DocumentRow[];

    let documents = rows.map(rowToSummary);
    if (tag) {
      const targetTag = tag.toLowerCase();
      documents = documents.filter((d) => d.tags.some((t) => t.toLowerCase() === targetTag));
    }

    res.json({ documents });
  });

  // 批量拖拽排序（更新 sort_order）
  router.post('/reorder', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const orderedIds = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds.filter((x: unknown): x is string => typeof x === 'string')
      : [];
    if (orderedIds.length === 0) {
      res.status(400).json({ error: '缺少排序列表' });
      return;
    }

    const stmt = db.prepare(
      'UPDATE documents SET sort_order = ? WHERE id = ? AND user_id = ?',
    );
    orderedIds.forEach((docId: string, idx: number) => {
      stmt.run(idx, docId, userId);
    });
    res.json({ ok: true });
  });

  router.post('/', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    let notebookId: string | null =
      typeof req.body?.notebookId === 'string' && req.body.notebookId.trim()
        ? req.body.notebookId.trim()
        : null;

    if (notebookId) {
      const nb = db
        .prepare('SELECT id FROM notebooks WHERE id = ? AND user_id = ?')
        .get(notebookId, userId) as { id: string } | undefined;
      if (!nb) {
        res.status(400).json({ error: '所选笔记本不存在' });
        return;
      }
    }

    const title =
      typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
    const contentHtml = typeof req.body?.contentHtml === 'string' ? req.body.contentHtml : '';
    const plainText = extractPlainText(contentHtml);
    const wordCount = countWords(plainText);
    const charCount = countChars(plainText);
    const readingMinutes = estimateReadingMinutes(wordCount);
    const excerpt = buildExcerpt(plainText);
    const tags = normalizeTags(req.body?.tags);

    const id = generateId();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO documents (
        id, user_id, notebook_id, title, content_html, content_text, excerpt,
        tags_json, is_starred, is_trashed, trashed_at, word_count, char_count,
        reading_minutes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      userId,
      notebookId,
      title || '无标题文档',
      contentHtml,
      plainText,
      excerpt,
      JSON.stringify(tags),
      wordCount,
      charCount,
      readingMinutes,
      now,
      now,
    );

    const created = db
      .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
      .get(id, userId) as unknown as DocumentRow;

    res.status(201).json({ document: rowToDoc(created) });
  });

  router.get('/:id', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const row = db
      .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as DocumentRow | undefined;

    if (!row) {
      res.status(404).json({ error: '未找到该文档' });
      return;
    }

    res.json({ document: rowToDoc(row) });
  });

  router.patch('/:id', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const existing = db
      .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as DocumentRow | undefined;

    if (!existing) {
      res.status(404).json({ error: '未找到该文档' });
      return;
    }

    let notebookId = existing.notebook_id;
    if (Object.prototype.hasOwnProperty.call(req.body ?? {}, 'notebookId')) {
      const nextNb =
        typeof req.body.notebookId === 'string' && req.body.notebookId.trim()
          ? req.body.notebookId.trim()
          : null;
      if (nextNb) {
        const nb = db
          .prepare('SELECT id FROM notebooks WHERE id = ? AND user_id = ?')
          .get(nextNb, userId) as { id: string } | undefined;
        if (!nb) {
          res.status(400).json({ error: '目标笔记本不存在' });
          return;
        }
      }
      notebookId = nextNb;
    }

    const title =
      typeof req.body?.title === 'string'
        ? req.body.title.trim().slice(0, 120) || '无标题文档'
        : existing.title;

    const contentChanged = typeof req.body?.contentHtml === 'string';
    const contentHtml = contentChanged ? req.body.contentHtml : existing.content_html;
    const contentText = contentChanged ? extractPlainText(contentHtml) : existing.content_text;
    const wordCount = contentChanged ? countWords(contentText) : existing.word_count;
    const charCount = contentChanged ? countChars(contentText) : existing.char_count;
    const readingMinutes = contentChanged ? estimateReadingMinutes(wordCount) : existing.reading_minutes;
    const excerpt = contentChanged ? buildExcerpt(contentText) : existing.excerpt;
    const tags = Object.prototype.hasOwnProperty.call(req.body ?? {}, 'tags')
      ? normalizeTags(req.body.tags)
      : parseTagsJson(existing.tags_json);
    const isStarred =
      typeof req.body?.isStarred === 'boolean' ? (req.body.isStarred ? 1 : 0) : existing.is_starred;
    const summary =
      typeof req.body?.summary === 'string'
        ? req.body.summary.trim().slice(0, 600)
        : existing.summary || '';
    const chapterGoal =
      typeof req.body?.chapterGoal === 'string'
        ? req.body.chapterGoal.trim().slice(0, 300)
        : existing.chapter_goal || '';
    const status =
      req.body?.status !== undefined
        ? normalizeDocStatus(req.body.status)
        : normalizeDocStatus(existing.status);

    // 自动快照策略：正文变化且距上次快照超过 10 分钟、字数变化 >= 30 时存一份旧版本
    if (contentChanged && existing.content_html !== contentHtml && existing.content_text.trim()) {
      const wordDiff = Math.abs(wordCount - existing.word_count);
      if (wordDiff >= 30) {
        const lastSnap = db
          .prepare(
            `SELECT created_at FROM document_snapshots
             WHERE document_id = ? AND user_id = ?
             ORDER BY created_at DESC LIMIT 1`,
          )
          .get(existing.id, userId) as { created_at: string } | undefined;
        const elapsedMs = lastSnap ? Date.now() - new Date(lastSnap.created_at).getTime() : Infinity;
        if (elapsedMs >= 10 * 60 * 1000) {
          insertSnapshot(db, userId, existing, '自动快照');
        }
      }
    }

    // 记录今日新增字数用于写作热力图（仅计净增）
    if (contentChanged && wordCount > existing.word_count) {
      const delta = wordCount - existing.word_count;
      const dateKey = new Date().toISOString().slice(0, 10);
      db.prepare(
        `INSERT INTO writing_activity (user_id, date_key, words_written, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, date_key) DO UPDATE SET
           words_written = words_written + excluded.words_written,
           updated_at = excluded.updated_at`,
      ).run(userId, dateKey, delta, new Date().toISOString());
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE documents
       SET notebook_id = ?, title = ?, content_html = ?, content_text = ?, excerpt = ?,
           summary = ?, chapter_goal = ?, status = ?,
           tags_json = ?, is_starred = ?, word_count = ?, char_count = ?, reading_minutes = ?,
           updated_at = ?
       WHERE id = ? AND user_id = ?`,
    ).run(
      notebookId,
      title,
      contentHtml,
      contentText,
      excerpt,
      summary,
      chapterGoal,
      status,
      JSON.stringify(tags),
      isStarred,
      wordCount,
      charCount,
      readingMinutes,
      now,
      existing.id,
      userId,
    );

    const updated = db
      .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
      .get(existing.id, userId) as unknown as DocumentRow;

    res.json({ document: rowToDoc(updated) });
  });

  router.post('/:id/trash', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const existing = db
      .prepare('SELECT id FROM documents WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: '未找到该文档' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(
      'UPDATE documents SET is_trashed = 1, trashed_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    ).run(now, now, existing.id, userId);
    res.json({ ok: true });
  });

  router.post('/:id/restore', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const existing = db
      .prepare('SELECT id FROM documents WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: '未找到该文档' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(
      'UPDATE documents SET is_trashed = 0, trashed_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?',
    ).run(now, existing.id, userId);
    const doc = db
      .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
      .get(existing.id, userId) as unknown as DocumentRow;
    res.json({ document: rowToDoc(doc) });
  });

  router.delete('/:id', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const existing = db
      .prepare('SELECT id FROM documents WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: '未找到该文档' });
      return;
    }
    db.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?').run(existing.id, userId);
    res.json({ ok: true });
  });

  // 历史快照
  router.get('/:id/snapshots', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const doc = db
      .prepare('SELECT id FROM documents WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as { id: string } | undefined;
    if (!doc) {
      res.status(404).json({ error: '未找到该文档' });
      return;
    }

    const rows = db
      .prepare(
        `SELECT id, document_id, title, content_html, content_text, word_count, label, created_at
         FROM document_snapshots
         WHERE document_id = ? AND user_id = ?
         ORDER BY created_at DESC`,
      )
      .all(doc.id, userId) as unknown as SnapshotRow[];

    const snapshots: SnapshotSummaryDto[] = rows.map((r) => ({
      id: r.id,
      documentId: r.document_id,
      title: r.title,
      label: r.label,
      wordCount: r.word_count,
      createdAt: r.created_at,
    }));

    res.json({ snapshots });
  });

  router.post('/:id/snapshots', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const doc = db
      .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as DocumentRow | undefined;
    if (!doc) {
      res.status(404).json({ error: '未找到该文档' });
      return;
    }
    const label =
      typeof req.body?.label === 'string' && req.body.label.trim()
        ? req.body.label.trim().slice(0, 40)
        : '手动快照';

    const snapshot = insertSnapshot(db, userId, doc, label);
    res.status(201).json({ snapshot });
  });

  router.get('/:id/snapshots/:snapshotId', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const row = db
      .prepare(
        `SELECT id, document_id, title, content_html, content_text, word_count, label, created_at
         FROM document_snapshots
         WHERE id = ? AND document_id = ? AND user_id = ?`,
      )
      .get(req.params.snapshotId, req.params.id, userId) as SnapshotRow | undefined;

    if (!row) {
      res.status(404).json({ error: '未找到该快照' });
      return;
    }

    const snapshot: SnapshotDto = {
      id: row.id,
      documentId: row.document_id,
      title: row.title,
      label: row.label,
      wordCount: row.word_count,
      contentHtml: row.content_html,
      contentText: row.content_text,
      createdAt: row.created_at,
    };
    res.json({ snapshot });
  });

  router.post('/:id/snapshots/:snapshotId/restore', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const doc = db
      .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as DocumentRow | undefined;
    if (!doc) {
      res.status(404).json({ error: '未找到该文档' });
      return;
    }

    const snap = db
      .prepare(
        `SELECT id, document_id, title, content_html, content_text, word_count, label, created_at
         FROM document_snapshots
         WHERE id = ? AND document_id = ? AND user_id = ?`,
      )
      .get(req.params.snapshotId, doc.id, userId) as SnapshotRow | undefined;
    if (!snap) {
      res.status(404).json({ error: '未找到该快照' });
      return;
    }

    // 恢复前自动保存当前版本，确保可逆
    insertSnapshot(db, userId, doc, '恢复前备份');

    const contentText = extractPlainText(snap.content_html);
    const wordCount = countWords(contentText);
    const charCount = countChars(contentText);
    const readingMinutes = estimateReadingMinutes(wordCount);
    const excerpt = buildExcerpt(contentText);
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE documents
       SET title = ?, content_html = ?, content_text = ?, excerpt = ?,
           word_count = ?, char_count = ?, reading_minutes = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    ).run(
      snap.title,
      snap.content_html,
      contentText,
      excerpt,
      wordCount,
      charCount,
      readingMinutes,
      now,
      doc.id,
      userId,
    );

    const updated = db
      .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
      .get(doc.id, userId) as unknown as DocumentRow;

    res.json({ document: rowToDoc(updated) });
  });

  return router;
}
