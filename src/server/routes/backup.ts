import { Router } from 'express';
import mammoth from 'mammoth';
import {
  buildExcerpt,
  countChars,
  countWords,
  estimateReadingMinutes,
  extractPlainText,
  normalizeTags,
} from '../../shared/textStats.js';
import type {
  BackupDocumentItem,
  BackupLoreItem,
  LoreCategory,
  WorkspaceBackupPayload,
} from '../../shared/types.js';
import type { AppDatabase } from '../db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { generateId } from '../utils/crypto.js';

const VALID_CATEGORIES = new Set<LoreCategory>([
  'character',
  'place',
  'rule',
  'org',
  'item',
  'term',
]);

export function createBackupRouter(db: AppDatabase): Router {
  const router = Router();
  router.use(requireAuth);

  // 导出整库 JSON 备份（笔记本 + 未删除文档 + 设定卡片）
  router.get('/export', (req: AuthRequest, res) => {
    const userId = req.user!.id;

    const notebooks = db
      .prepare('SELECT id, name, color, sort_order FROM notebooks WHERE user_id = ? ORDER BY sort_order ASC')
      .all(userId) as unknown as Array<{ id: string; name: string; color: string; sort_order: number }>;

    const nbIdToName = new Map(notebooks.map((n) => [n.id, n.name]));

    const docs = db
      .prepare(
        `SELECT notebook_id, title, content_html, tags_json, is_starred, created_at, updated_at
         FROM documents
         WHERE user_id = ? AND is_trashed = 0
         ORDER BY updated_at DESC`,
      )
      .all(userId) as unknown as Array<{
      notebook_id: string | null;
      title: string;
      content_html: string;
      tags_json: string;
      is_starred: number;
      created_at: string;
      updated_at: string;
    }>;

    const loreRows = db
      .prepare(
        `SELECT notebook_id, category, name, aliases_json, summary, content
         FROM lore_cards
         WHERE user_id = ?
         ORDER BY updated_at DESC`,
      )
      .all(userId) as unknown as Array<{
      notebook_id: string | null;
      category: string;
      name: string;
      aliases_json: string;
      summary: string;
      content: string;
    }>;

    const payload: WorkspaceBackupPayload = {
      format: 'qingjian-backup-v1',
      exportedAt: new Date().toISOString(),
      notebooks: notebooks.map((n) => ({
        name: n.name,
        color: n.color,
        sortOrder: n.sort_order,
      })),
      documents: docs.map((d): BackupDocumentItem => {
        let tags: string[] = [];
        try {
          tags = normalizeTags(JSON.parse(d.tags_json));
        } catch {
          tags = [];
        }
        return {
          notebookName: d.notebook_id ? nbIdToName.get(d.notebook_id) ?? null : null,
          title: d.title,
          contentHtml: d.content_html,
          tags,
          isStarred: Boolean(d.is_starred),
          createdAt: d.created_at,
          updatedAt: d.updated_at,
        };
      }),
      loreCards: loreRows.map((c): BackupLoreItem => {
        let aliases: string[] = [];
        try {
          const parsed = JSON.parse(c.aliases_json) as unknown;
          if (Array.isArray(parsed)) {
            aliases = parsed.filter((x): x is string => typeof x === 'string');
          }
        } catch {
          aliases = [];
        }
        const category = VALID_CATEGORIES.has(c.category as LoreCategory)
          ? (c.category as LoreCategory)
          : 'term';
        return {
          notebookName: c.notebook_id ? nbIdToName.get(c.notebook_id) ?? null : null,
          category,
          name: c.name,
          aliases,
          summary: c.summary,
          content: c.content,
        };
      }),
    };

    res.json(payload);
  });

  // 导入整库 JSON 备份（增量合并，不删除现有数据）
  router.post('/import', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const body = req.body as Partial<WorkspaceBackupPayload>;
    if (!body || body.format !== 'qingjian-backup-v1') {
      res.status(400).json({ error: '备份文件格式不正确，请选择由清笺导出的 JSON 备份文件' });
      return;
    }

    const existingNotebooks = db
      .prepare('SELECT id, name FROM notebooks WHERE user_id = ?')
      .all(userId) as unknown as Array<{ id: string; name: string }>;
    const nbNameToId = new Map(existingNotebooks.map((n) => [n.name.trim().toLowerCase(), n.id]));

    let importedNotebooks = 0;
    let importedDocuments = 0;
    let importedLore = 0;
    const now = new Date().toISOString();

    if (Array.isArray(body.notebooks)) {
      for (const nb of body.notebooks) {
        if (!nb || typeof nb.name !== 'string' || !nb.name.trim()) continue;
        const name = nb.name.trim().slice(0, 40);
        const key = name.toLowerCase();
        if (nbNameToId.has(key)) continue;
        const id = generateId();
        const color = typeof nb.color === 'string' ? nb.color : '#2F7D65';
        const sortOrder = Number.isFinite(nb.sortOrder) ? Number(nb.sortOrder) : importedNotebooks;
        db.prepare(
          `INSERT INTO notebooks (id, user_id, name, color, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(id, userId, name, color, sortOrder, now, now);
        nbNameToId.set(key, id);
        importedNotebooks += 1;
      }
    }

    if (Array.isArray(body.documents)) {
      for (const doc of body.documents) {
        if (!doc || typeof doc.title !== 'string') continue;
        const notebookId =
          typeof doc.notebookName === 'string' && doc.notebookName.trim()
            ? nbNameToId.get(doc.notebookName.trim().toLowerCase()) ?? null
            : null;
        const title = doc.title.trim().slice(0, 120) || '无标题文档';
        const contentHtml = typeof doc.contentHtml === 'string' ? doc.contentHtml : '';
        const contentText = extractPlainText(contentHtml);
        const wordCount = countWords(contentText);
        const charCount = countChars(contentText);
        const readingMinutes = estimateReadingMinutes(wordCount);
        const excerpt = buildExcerpt(contentText);
        const tags = normalizeTags(doc.tags);

        db.prepare(
          `INSERT INTO documents (
            id, user_id, notebook_id, title, content_html, content_text, excerpt,
            tags_json, is_starred, is_trashed, trashed_at, word_count, char_count,
            reading_minutes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?, ?, ?)`,
        ).run(
          generateId(),
          userId,
          notebookId,
          title,
          contentHtml,
          contentText,
          excerpt,
          JSON.stringify(tags),
          doc.isStarred ? 1 : 0,
          wordCount,
          charCount,
          readingMinutes,
          now,
          now,
        );
        importedDocuments += 1;
      }
    }

    if (Array.isArray(body.loreCards)) {
      for (const card of normalizeBackupLoreCards(body.loreCards)) {
        const notebookId =
          typeof card.notebookName === 'string' && card.notebookName.trim()
            ? nbNameToId.get(card.notebookName.trim().toLowerCase()) ?? null
            : null;
        db.prepare(
          `INSERT INTO lore_cards (
            id, user_id, notebook_id, category, name, aliases_json, summary, content, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          generateId(),
          userId,
          notebookId,
          card.category,
          card.name,
          JSON.stringify(card.aliases),
          card.summary,
          card.content,
          now,
          now,
        );
        importedLore += 1;
      }
    }

    res.status(201).json({
      ok: true,
      importedNotebooks,
      importedDocuments,
      importedLore,
    });
  });

  // 解析 Word (.docx) 文件（Base64 上传，避免新增 multipart 依赖）
  router.post('/import-docx', async (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const rawBase64 = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64.trim() : '';
    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
    const notebookId =
      typeof req.body?.notebookId === 'string' && req.body.notebookId.trim()
        ? req.body.notebookId.trim()
        : null;

    if (!rawBase64) {
      res.status(400).json({ error: '缺少 Word 文件内容' });
      return;
    }

    let validNbId: string | null = null;
    if (notebookId) {
      const nb = db
        .prepare('SELECT id FROM notebooks WHERE id = ? AND user_id = ?')
        .get(notebookId, userId) as { id: string } | undefined;
      if (nb) validNbId = nb.id;
    }

    try {
      const buffer = Buffer.from(rawBase64, 'base64');
      if (buffer.length === 0) {
        res.status(400).json({ error: 'Word 文件为空' });
        return;
      }
      const { value: html } = await mammoth.convertToHtml({ buffer });
      const contentHtml = html || '';
      const contentText = extractPlainText(contentHtml);
      const wordCount = countWords(contentText);
      const charCount = countChars(contentText);
      const readingMinutes = estimateReadingMinutes(wordCount);
      const excerpt = buildExcerpt(contentText);
      const title = rawTitle || '导入的 Word 文档';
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
        validNbId,
        title,
        contentHtml,
        contentText,
        excerpt,
        JSON.stringify(['Word']),
        wordCount,
        charCount,
        readingMinutes,
        now,
        now,
      );

      res.status(201).json({
        document: {
          id,
          notebookId: validNbId,
          title,
          contentHtml,
          contentText,
          excerpt,
          tags: ['Word'],
          isStarred: false,
          isTrashed: false,
          trashedAt: null,
          wordCount,
          charCount,
          readingMinutes,
          createdAt: now,
          updatedAt: now,
        },
      });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? `解析 Word 文档失败：${err.message}（仅支持 .docx 格式，旧版 .doc 请先另存为 .docx）`
            : '解析 Word 文档失败',
      });
    }
  });

  return router;
}

function normalizeBackupLoreCards(cards: unknown[]): BackupLoreItem[] {
  const result: BackupLoreItem[] = [];
  for (const c of cards) {
    if (!c || typeof c !== 'object') continue;
    const item = c as Partial<BackupLoreItem>;
    if (typeof item.name !== 'string' || !item.name.trim()) continue;
    result.push({
      notebookName: typeof item.notebookName === 'string' ? item.notebookName : null,
      category: VALID_CATEGORIES.has(item.category as LoreCategory)
        ? (item.category as LoreCategory)
        : 'term',
      name: item.name.trim().slice(0, 60),
      aliases: Array.isArray(item.aliases)
        ? item.aliases.filter((x): x is string => typeof x === 'string').slice(0, 12)
        : [],
      summary: typeof item.summary === 'string' ? item.summary.trim().slice(0, 300) : '',
      content: typeof item.content === 'string' ? item.content.trim().slice(0, 12000) : '',
    });
  }
  return result;
}
