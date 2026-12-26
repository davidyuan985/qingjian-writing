import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { Router } from 'express';
import { extractPlainText } from '../../shared/textStats.js';
import type { ShareLinkDto } from '../../shared/types.js';
import type { AppDatabase } from '../db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { generateId, generateToken, hashPassword, verifyPassword } from '../utils/crypto.js';

interface ShareLinkRow {
  id: string;
  user_id: string;
  document_id: string;
  token: string;
  password_hash: string;
  expires_at: string | null;
  created_at: string;
}

interface DocForExport {
  id: string;
  title: string;
  content_html: string;
  content_text: string;
  word_count: number;
  updated_at: string;
}

function rowToShareDto(row: ShareLinkRow): ShareLinkDto {
  return {
    id: row.id,
    documentId: row.document_id,
    token: row.token,
    hasPassword: Boolean(row.password_hash),
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeDownloadName(name: string, ext: string): string {
  const cleaned = (name || '清笺导出')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return `${cleaned || '清笺导出'}.${ext}`;
}

export function createPhase4Router(db: AppDatabase): Router {
  const router = Router();

  // ========== 公开只读分享访问（无需登录） ==========
  router.get('/public/share/:token', (req, res) => {
    const token = req.params.token;
    const link = db
      .prepare('SELECT * FROM share_links WHERE token = ?')
      .get(token) as unknown as ShareLinkRow | undefined;

    if (!link) {
      res.status(404).json({ error: '分享链接不存在或已失效' });
      return;
    }
    if (link.expires_at && new Date(link.expires_at).getTime() <= Date.now()) {
      res.status(410).json({ error: '该分享链接已过期' });
      return;
    }

    const doc = db
      .prepare('SELECT id, title, content_html, word_count, updated_at FROM documents WHERE id = ? AND is_trashed = 0')
      .get(link.document_id) as unknown as DocForExport | undefined;

    if (!doc) {
      res.status(404).json({ error: '关联文章已被删除或移入回收站' });
      return;
    }

    if (link.password_hash) {
      const provided = typeof req.query.password === 'string' ? req.query.password : '';
      if (!provided || !verifyPassword(provided, link.password_hash)) {
        res.status(401).json({
          requiresPassword: true,
          title: doc.title,
          error: provided ? '访问密码不正确' : '该文章已开启密码保护',
        });
        return;
      }
    }

    res.json({
      title: doc.title,
      contentHtml: doc.content_html,
      wordCount: doc.word_count,
      updatedAt: doc.updated_at,
    });
  });

  // ========== 需登录接口 ==========
  router.use(requireAuth);

  // 导出单篇 Word (.docx)
  router.post('/export/docx', async (req: AuthRequest, res) => {
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 120)
        : '无标题文档';
    const contentHtml = typeof req.body?.contentHtml === 'string' ? req.body.contentHtml : '';
    const plainText = extractPlainText(contentHtml);

    const children: Paragraph[] = [
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { after: 280 },
        children: [new TextRun({ text: title, bold: true, size: 36 })],
      }),
    ];

    for (const rawBlock of plainText.split(/\n+/)) {
      const line = rawBlock.trim();
      if (!line) continue;
      children.push(
        new Paragraph({
          spacing: { after: 180, line: 360 },
          children: [new TextRun({ text: line, size: 24 })],
        }),
      );
    }

    const doc = new Document({
      sections: [{ properties: {}, children }],
    });
    const buffer = await Packer.toBuffer(doc);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(safeDownloadName(title, 'docx'))}`,
    );
    res.send(buffer);
  });

  // 整本笔记本合并导出（支持 markdown / html / docx）
  router.get('/export/notebook/:notebookId', async (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const notebookId = req.params.notebookId;
    const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'md';

    const nb = db
      .prepare('SELECT id, name FROM notebooks WHERE id = ? AND user_id = ?')
      .get(notebookId, userId) as unknown as { id: string; name: string } | undefined;
    if (!nb) {
      res.status(404).json({ error: '未找到该笔记本' });
      return;
    }

    const docs = db
      .prepare(
        `SELECT id, title, content_html, content_text, word_count, updated_at
         FROM documents
         WHERE user_id = ? AND notebook_id = ? AND is_trashed = 0
         ORDER BY sort_order ASC, created_at ASC`,
      )
      .all(userId, notebookId) as unknown as DocForExport[];

    if (format === 'docx') {
      const children: Paragraph[] = [
        new Paragraph({
          heading: HeadingLevel.TITLE,
          spacing: { after: 360 },
          children: [new TextRun({ text: nb.name, bold: true, size: 42 })],
        }),
      ];
      for (const d of docs) {
        children.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 320, after: 200 },
            children: [new TextRun({ text: d.title || '无标题章节', bold: true, size: 32 })],
          }),
        );
        for (const line of (d.content_text || '').split(/\n+/)) {
          if (!line.trim()) continue;
          children.push(
            new Paragraph({
              spacing: { after: 160, line: 360 },
              children: [new TextRun({ text: line.trim(), size: 24 })],
            }),
          );
        }
      }
      const wordDoc = new Document({ sections: [{ properties: {}, children }] });
      const buffer = await Packer.toBuffer(wordDoc);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(safeDownloadName(nb.name, 'docx'))}`,
      );
      res.send(buffer);
      return;
    }

    if (format === 'html') {
      const chapters = docs
        .map(
          (d) =>
            `<section style="margin-bottom:3em;"><h2 style="border-bottom:1px solid #e2eae4;padding-bottom:.4em;">${escapeHtml(
              d.title || '无标题章节',
            )}</h2>${d.content_html}</section>`,
        )
        .join('\n');
      const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(nb.name)}</title>
  <style>
    body{margin:0;padding:48px 20px;background:#f4f7f5;color:#1e2a24;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;line-height:1.85;}
    main{max-width:780px;margin:0 auto;background:#fcfdfb;padding:56px;border-radius:16px;border:1px solid #e2eae4;}
    h1.book-title{font-size:2.2rem;margin:0 0 1.5em;text-align:center;}
    blockquote{border-left:3px solid #2f7d65;background:#e6f2ed;padding:.6em 1em;border-radius:0 8px 8px 0;color:#53665c;}
  </style>
</head>
<body>
  <main>
    <h1 class="book-title">${escapeHtml(nb.name)}</h1>
    ${chapters || '<p>暂无章节内容</p>'}
  </main>
</body>
</html>`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(safeDownloadName(nb.name, 'html'))}`,
      );
      res.send(html);
      return;
    }

    // 默认合并为 Markdown
    const md = [
      `# ${nb.name}`,
      '',
      ...docs.map((d) => `## ${d.title || '无标题章节'}\n\n${d.content_text || ''}\n`),
    ].join('\n');
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(safeDownloadName(nb.name, 'md'))}`,
    );
    res.send(md);
  });

  // 管理单篇文章只读分享链接
  router.get('/shares/:documentId', (req: AuthRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM share_links WHERE document_id = ? AND user_id = ? ORDER BY created_at DESC')
      .all(req.params.documentId, req.user!.id) as unknown as ShareLinkRow[];
    res.json({ shares: rows.map(rowToShareDto) });
  });

  router.post('/shares/:documentId', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const docId = req.params.documentId;
    const doc = db
      .prepare('SELECT id FROM documents WHERE id = ? AND user_id = ?')
      .get(docId, userId) as { id: string } | undefined;
    if (!doc) {
      res.status(404).json({ error: '未找到该文档' });
      return;
    }

    const rawPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    const passwordHash = rawPassword ? hashPassword(rawPassword) : '';
    const expiresDays = Number(req.body?.expiresDays);
    const expiresAt =
      Number.isFinite(expiresDays) && expiresDays > 0
        ? new Date(Date.now() + expiresDays * 24 * 60 * 60 * 1000).toISOString()
        : null;

    const id = generateId();
    const token = generateToken().slice(0, 24);
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO share_links (id, user_id, document_id, token, password_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, userId, docId, token, passwordHash, expiresAt, now);

    const created = db
      .prepare('SELECT * FROM share_links WHERE id = ?')
      .get(id) as unknown as ShareLinkRow;
    res.status(201).json({ share: rowToShareDto(created) });
  });

  router.delete('/shares/:shareId', (req: AuthRequest, res) => {
    const existing = db
      .prepare('SELECT id FROM share_links WHERE id = ? AND user_id = ?')
      .get(req.params.shareId, req.user!.id) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: '未找到该分享链接' });
      return;
    }
    db.prepare('DELETE FROM share_links WHERE id = ? AND user_id = ?').run(
      existing.id,
      req.user!.id,
    );
    res.json({ ok: true });
  });

  return router;
}
