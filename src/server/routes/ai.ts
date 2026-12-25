import { Router, type Response } from 'express';
import type {
  AiConfigDto,
  AiContinueMode,
  AiMessageDto,
  AiRewriteAction,
  AiTone,
} from '../../shared/types.js';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { decryptSecret, encryptSecret, generateId, maskApiKey } from '../utils/crypto.js';
import { formatMatchedLoreContext } from './lore.js';
import {
  normalizeBaseUrl,
  streamOpenAiChat,
  testOpenAiConnection,
  type ChatMessage,
  type OpenAiRequestConfig,
} from '../utils/openaiProxy.js';

interface AiConfigRow {
  user_id: string;
  base_url: string;
  api_key_encrypted: string;
  model: string;
  temperature: number;
  system_prompt: string;
  updated_at: string;
}

interface AiMessageRow {
  id: string;
  document_id: string;
  role: 'user' | 'assistant';
  content: string;
  action_type: string | null;
  created_at: string;
}

const DEFAULT_WRITING_SYSTEM =
  '你是「清笺」的 AI 写作助手，擅长中文散文、评论、随笔、技术文章与实用文案的打磨。语言克制、自然、清新、有温度，避免空洞套话与夸张堆砌。';

const TONE_LABELS: Record<AiTone, string> = {
  formal: '正式专业、沉稳得体',
  casual: '轻松自然、亲切平实',
  poetic: '细腻诗意、富有画面感',
  academic: '严谨客观、逻辑清晰',
};

function getServerDefaultAvailable(config: AppConfig): boolean {
  return Boolean(config.defaultAi.baseUrl && config.defaultAi.model);
}

function resolveUserAiConfig(
  db: AppDatabase,
  userId: string,
  config: AppConfig,
): { requestConfig: OpenAiRequestConfig; systemPrompt: string } | null {
  const row = db
    .prepare('SELECT * FROM ai_configs WHERE user_id = ?')
    .get(userId) as AiConfigRow | undefined;

  if (row && row.base_url.trim() && row.model.trim()) {
    let apiKey = '';
    if (row.api_key_encrypted) {
      try {
        apiKey = decryptSecret(row.api_key_encrypted, config.appSecret);
      } catch {
        apiKey = '';
      }
    }
    return {
      requestConfig: {
        baseUrl: row.base_url.trim(),
        apiKey,
        model: row.model.trim(),
        temperature: typeof row.temperature === 'number' ? row.temperature : 0.7,
      },
      systemPrompt: row.system_prompt?.trim() || DEFAULT_WRITING_SYSTEM,
    };
  }

  if (getServerDefaultAvailable(config)) {
    return {
      requestConfig: {
        baseUrl: config.defaultAi.baseUrl,
        apiKey: config.defaultAi.apiKey,
        model: config.defaultAi.model,
        temperature: row?.temperature ?? 0.7,
      },
      systemPrompt: row?.system_prompt?.trim() || DEFAULT_WRITING_SYSTEM,
    };
  }

  return null;
}

function toAiConfigDto(
  row: AiConfigRow | undefined,
  config: AppConfig,
): AiConfigDto {
  let apiKeyMasked = '';
  let hasApiKey = false;
  if (row?.api_key_encrypted) {
    try {
      const plain = decryptSecret(row.api_key_encrypted, config.appSecret);
      hasApiKey = Boolean(plain);
      apiKeyMasked = maskApiKey(plain);
    } catch {
      hasApiKey = false;
      apiKeyMasked = '';
    }
  }
  const serverDefaultAvailable = getServerDefaultAvailable(config);
  const usingServerDefault = !(row && row.base_url.trim() && row.model.trim()) && serverDefaultAvailable;

  return {
    baseUrl: row?.base_url ?? '',
    model: row?.model ?? '',
    temperature: typeof row?.temperature === 'number' ? row.temperature : 0.7,
    systemPrompt: row?.system_prompt ?? '',
    hasApiKey,
    apiKeyMasked,
    usingServerDefault,
    serverDefaultAvailable,
    serverDefaultModel: serverDefaultAvailable ? config.defaultAi.model : '',
    updatedAt: row?.updated_at ?? null,
  };
}

function initSse(res: Response) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
}

function writeSse(res: Response, payload: Record<string, unknown>) {
  if (res.writableEnded) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function buildRewriteMessages(params: {
  action: AiRewriteAction;
  text: string;
  tone?: AiTone;
  customInstruction?: string;
  contextBefore?: string;
  contextAfter?: string;
  systemPrompt: string;
}): ChatMessage[] {
  const { action, text, tone, customInstruction, contextBefore, contextAfter, systemPrompt } = params;

  let taskInstruction = '';
  switch (action) {
    case 'polish':
      taskInstruction = '请对下面选中的文字进行润色：保留原意与核心信息，使表达更流畅、精炼、自然有质感。';
      break;
    case 'expand':
      taskInstruction = '请对下面选中的文字进行自然扩写：补充恰当的细节、例子或逻辑层次，使内容更丰满但保持简洁克制，不偏题。';
      break;
    case 'shorten':
      taskInstruction = '请精简压缩下面选中的文字：删去冗余修饰与重复表达，保留全部关键信息，尽量控制在原长度的 50%～70%。';
      break;
    case 'tone': {
      const toneDesc = tone && TONE_LABELS[tone] ? TONE_LABELS[tone] : TONE_LABELS.formal;
      taskInstruction = `请改写下面选中的文字，保留核心意思，将语气调整为：${toneDesc}。`;
      break;
    }
    case 'fix':
      taskInstruction = '请修正下面文字中的错别字、标点符号与病句问题，尽量不改变原有用词风格与句意。';
      break;
    case 'translate': {
      const hasChinese = /[\u4e00-\u9fff]/.test(text);
      taskInstruction = hasChinese
        ? '请将下面选中的中文自然、地道地翻译为英文。'
        : '请将下面选中的外文自然、流畅地翻译为中文。';
      break;
    }
    case 'custom':
      taskInstruction = `请按以下要求改写下面选中的文字：${(customInstruction || '').trim() || '使其更清晰流畅'}`;
      break;
  }

  const contextParts: string[] = [];
  if (contextBefore?.trim()) {
    contextParts.push(`【前文参考（勿重复输出）】\n${contextBefore.trim().slice(-400)}`);
  }
  if (contextAfter?.trim()) {
    contextParts.push(`【后文参考（勿重复输出）】\n${contextAfter.trim().slice(0, 300)}`);
  }

  const userContent = [
    taskInstruction,
    ...contextParts,
    `【待处理原文】\n${text}`,
    '要求：直接输出改写/翻译后的正文结果，不要添加任何解释、引号、标题前缀或寒暄语。',
  ].join('\n\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userContent },
  ];
}

function buildContinueMessages(params: {
  mode: AiContinueMode;
  contextBefore: string;
  instruction?: string;
  title?: string;
  systemPrompt: string;
}): ChatMessage[] {
  const { mode, contextBefore, instruction, title, systemPrompt } = params;
  const header = title?.trim() ? `文档标题：《${title.trim()}》\n\n` : '';

  if (mode === 'outline') {
    const prompt = [
      `${header}请基于以下内容或主题，生成一份清晰、可落笔的结构化文章提纲（使用简洁的 Markdown 列表或小标题）。`,
      instruction?.trim() ? `补充要求：${instruction.trim()}` : '',
      contextBefore.trim() ? `已有内容：\n${contextBefore.trim().slice(-3000)}` : '',
      '要求：直接输出提纲正文，不要寒暄。',
    ]
      .filter(Boolean)
      .join('\n\n');
    return [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: prompt },
    ];
  }

  if (mode === 'paragraph') {
    const prompt = [
      `${header}请根据以下指令撰写一段自然、贴合全文风格的文字。`,
      `写作指令：${instruction?.trim() || '结合上下文撰写下一段核心内容'}`,
      contextBefore.trim() ? `上文参考：\n${contextBefore.trim().slice(-2500)}` : '',
      '要求：直接输出正文段落，不要标题前缀或解释说明。',
    ]
      .filter(Boolean)
      .join('\n\n');
    return [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: prompt },
    ];
  }

  // continue
  const prompt = [
    `${header}请紧接下方「上文结尾」，保持一致的语气、人称和叙事节奏，自然续写 120～260 字。`,
    instruction?.trim() ? `续写方向提示：${instruction.trim()}` : '',
    `【上文内容】\n${contextBefore.trim().slice(-3000)}`,
    '要求：直接输出紧接着的续写正文，不要重复上文末尾句子，也不要添加任何解释或引号。',
  ]
    .filter(Boolean)
    .join('\n\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: prompt },
  ];
}

export function createAiRouter(db: AppDatabase, config: AppConfig): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/config', (req: AuthRequest, res) => {
    const row = db
      .prepare('SELECT * FROM ai_configs WHERE user_id = ?')
      .get(req.user!.id) as AiConfigRow | undefined;
    res.json({ config: toAiConfigDto(row, config) });
  });

  router.put('/config', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const existing = db
      .prepare('SELECT * FROM ai_configs WHERE user_id = ?')
      .get(userId) as AiConfigRow | undefined;

    const rawBaseUrl = typeof req.body?.baseUrl === 'string' ? req.body.baseUrl.trim() : '';
    let baseUrl = '';
    if (rawBaseUrl) {
      try {
        baseUrl = normalizeBaseUrl(rawBaseUrl);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Base URL 无效' });
        return;
      }
    }

    const model = typeof req.body?.model === 'string' ? req.body.model.trim().slice(0, 120) : '';
    const tempNum = Number(req.body?.temperature);
    const temperature =
      Number.isFinite(tempNum) && tempNum >= 0 && tempNum <= 2
        ? Math.round(tempNum * 100) / 100
        : existing?.temperature ?? 0.7;
    const systemPrompt =
      typeof req.body?.systemPrompt === 'string'
        ? req.body.systemPrompt.trim().slice(0, 2000)
        : existing?.system_prompt ?? '';

    const clearApiKey = req.body?.clearApiKey === true;
    const incomingApiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    let apiKeyEncrypted = existing?.api_key_encrypted ?? '';
    if (clearApiKey) {
      apiKeyEncrypted = '';
    } else if (incomingApiKey) {
      apiKeyEncrypted = encryptSecret(incomingApiKey, config.appSecret);
    }

    const now = new Date().toISOString();
    if (existing) {
      db.prepare(
        `UPDATE ai_configs
         SET base_url = ?, api_key_encrypted = ?, model = ?, temperature = ?, system_prompt = ?, updated_at = ?
         WHERE user_id = ?`,
      ).run(baseUrl, apiKeyEncrypted, model, temperature, systemPrompt, now, userId);
    } else {
      db.prepare(
        `INSERT INTO ai_configs (user_id, base_url, api_key_encrypted, model, temperature, system_prompt, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(userId, baseUrl, apiKeyEncrypted, model, temperature, systemPrompt, now);
    }

    const updated = db
      .prepare('SELECT * FROM ai_configs WHERE user_id = ?')
      .get(userId) as unknown as AiConfigRow;
    res.json({ config: toAiConfigDto(updated, config) });
  });

  router.post('/test', async (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const existing = db
      .prepare('SELECT * FROM ai_configs WHERE user_id = ?')
      .get(userId) as AiConfigRow | undefined;

    const rawBaseUrl = typeof req.body?.baseUrl === 'string' ? req.body.baseUrl.trim() : '';
    const rawModel = typeof req.body?.model === 'string' ? req.body.model.trim() : '';
    const rawApiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';

    let testConfig: OpenAiRequestConfig | null = null;

    if (rawBaseUrl && rawModel) {
      let apiKey = rawApiKey;
      if (!apiKey && existing?.api_key_encrypted) {
        try {
          apiKey = decryptSecret(existing.api_key_encrypted, config.appSecret);
        } catch {
          apiKey = '';
        }
      }
      testConfig = {
        baseUrl: rawBaseUrl,
        apiKey,
        model: rawModel,
      };
    } else {
      const resolved = resolveUserAiConfig(db, userId, config);
      if (resolved) testConfig = resolved.requestConfig;
    }

    if (!testConfig) {
      res.status(400).json({ error: '请先填写 Base URL 和模型名称' });
      return;
    }

    try {
      const result = await testOpenAiConnection(testConfig);
      res.json(result);
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : '连接测试失败',
      });
    }
  });

  router.post('/rewrite', async (req: AuthRequest, res) => {
    const resolved = resolveUserAiConfig(db, req.user!.id, config);
    if (!resolved) {
      res.status(400).json({ error: '尚未配置 AI 模型，请先点击左下角「AI 设置」填写接口信息' });
      return;
    }

    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const action = (req.body?.action as AiRewriteAction) || 'polish';
    if (!text) {
      res.status(400).json({ error: '请先选中需要改写的文字' });
      return;
    }

    const messages = buildRewriteMessages({
      action,
      text: text.slice(0, 6000),
      tone: req.body?.tone as AiTone | undefined,
      customInstruction: typeof req.body?.instruction === 'string' ? req.body.instruction : undefined,
      contextBefore: typeof req.body?.contextBefore === 'string' ? req.body.contextBefore : undefined,
      contextAfter: typeof req.body?.contextAfter === 'string' ? req.body.contextAfter : undefined,
      systemPrompt: resolved.systemPrompt,
    });

    initSse(res);
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      await streamOpenAiChat({
        config: resolved.requestConfig,
        messages,
        signal: controller.signal,
        onDelta: (delta) => writeSse(res, { delta }),
      });
      writeSse(res, { done: true });
    } catch (err) {
      if (!controller.signal.aborted) {
        writeSse(res, { error: err instanceof Error ? err.message : 'AI 生成失败' });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  router.post('/continue', async (req: AuthRequest, res) => {
    const resolved = resolveUserAiConfig(db, req.user!.id, config);
    if (!resolved) {
      res.status(400).json({ error: '尚未配置 AI 模型，请先点击左下角「AI 设置」填写接口信息' });
      return;
    }

    const mode: AiContinueMode =
      req.body?.mode === 'paragraph' || req.body?.mode === 'outline'
        ? req.body.mode
        : 'continue';
    const contextBefore =
      typeof req.body?.contextBefore === 'string' ? req.body.contextBefore : '';
    const instruction =
      typeof req.body?.instruction === 'string' ? req.body.instruction : '';
    const title = typeof req.body?.title === 'string' ? req.body.title : '';

    if (mode === 'continue' && !contextBefore.trim() && !title.trim()) {
      res.status(400).json({ error: '请先写下一两句话或标题，再使用 AI 续写' });
      return;
    }

    const messages = buildContinueMessages({
      mode,
      contextBefore,
      instruction,
      title,
      systemPrompt: resolved.systemPrompt,
    });

    initSse(res);
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      await streamOpenAiChat({
        config: resolved.requestConfig,
        messages,
        signal: controller.signal,
        onDelta: (delta) => writeSse(res, { delta }),
      });
      writeSse(res, { done: true });
    } catch (err) {
      if (!controller.signal.aborted) {
        writeSse(res, { error: err instanceof Error ? err.message : 'AI 续写失败' });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  router.get('/chat/:documentId', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const docId = req.params.documentId;
    const doc = db
      .prepare('SELECT id FROM documents WHERE id = ? AND user_id = ?')
      .get(docId, userId) as { id: string } | undefined;
    if (!doc) {
      res.status(404).json({ error: '未找到该文档' });
      return;
    }

    const rows = db
      .prepare(
        `SELECT id, document_id, role, content, action_type, created_at
         FROM ai_messages
         WHERE document_id = ? AND user_id = ?
         ORDER BY created_at ASC`,
      )
      .all(docId, userId) as unknown as AiMessageRow[];

    const messages: AiMessageDto[] = rows.map((r) => ({
      id: r.id,
      documentId: r.document_id,
      role: r.role,
      content: r.content,
      actionType: r.action_type,
      createdAt: r.created_at,
    }));

    res.json({ messages });
  });

  router.delete('/chat/:documentId', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const docId = req.params.documentId;
    const doc = db
      .prepare('SELECT id FROM documents WHERE id = ? AND user_id = ?')
      .get(docId, userId) as { id: string } | undefined;
    if (!doc) {
      res.status(404).json({ error: '未找到该文档' });
      return;
    }

    db.prepare('DELETE FROM ai_messages WHERE document_id = ? AND user_id = ?').run(docId, userId);
    res.json({ ok: true });
  });

  router.post('/chat/:documentId', async (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const docId = req.params.documentId;
    const doc = db
      .prepare('SELECT id, title, content_text FROM documents WHERE id = ? AND user_id = ?')
      .get(docId, userId) as { id: string; title: string; content_text: string } | undefined;
    if (!doc) {
      res.status(404).json({ error: '未找到该文档' });
      return;
    }

    const resolved = resolveUserAiConfig(db, userId, config);
    if (!resolved) {
      res.status(400).json({ error: '尚未配置 AI 模型，请先点击左下角「AI 设置」填写接口信息' });
      return;
    }

    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const actionType =
      typeof req.body?.actionType === 'string' ? req.body.actionType.trim().slice(0, 40) : null;
    const includeDocument = req.body?.includeDocument !== false;
    const liveTitle =
      typeof req.body?.documentTitle === 'string' ? req.body.documentTitle.trim() : doc.title;
    const liveContent =
      typeof req.body?.documentContent === 'string' ? req.body.documentContent : doc.content_text;

    if (!prompt) {
      res.status(400).json({ error: '请输入您的问题或指令' });
      return;
    }

    const historyRows = db
      .prepare(
        `SELECT role, content FROM ai_messages
         WHERE document_id = ? AND user_id = ?
         ORDER BY created_at DESC
         LIMIT 12`,
      )
      .all(docId, userId) as unknown as Array<{ role: 'user' | 'assistant'; content: string }>;
    historyRows.reverse();

    const userMsgId = generateId();
    const userCreatedAt = new Date().toISOString();
    db.prepare(
      `INSERT INTO ai_messages (id, user_id, document_id, role, content, action_type, created_at)
       VALUES (?, ?, ?, 'user', ?, ?, ?)`,
    ).run(userMsgId, userId, docId, prompt, actionType, userCreatedAt);

    let systemContent = resolved.systemPrompt;
    if (includeDocument) {
      const clipped = liveContent.trim().slice(0, 12000);
      systemContent += `\n\n你正在协助用户写作当前文档。\n文档标题：《${liveTitle || '无标题文档'}》\n${
        clipped ? `文档正文：\n---\n${clipped}\n---` : '（当前正文尚为空）'
      }\n请紧扣上述内容给出实用、清晰、可直接用于文章的建议或文字。`;
      const matchedLore = formatMatchedLoreContext(db, userId, `${liveTitle}\n${clipped}\n${prompt}`);
      if (matchedLore) {
        systemContent += `\n\n【自动关联的相关设定卡片】\n${matchedLore}`;
      }
    }

    const chatMessages: ChatMessage[] = [
      { role: 'system', content: systemContent },
      ...historyRows.map((h) => ({ role: h.role, content: h.content })),
      { role: 'user', content: prompt },
    ];

    initSse(res);
    writeSse(res, {
      userMessage: {
        id: userMsgId,
        documentId: docId,
        role: 'user',
        content: prompt,
        actionType,
        createdAt: userCreatedAt,
      },
    });

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const fullReply = await streamOpenAiChat({
        config: resolved.requestConfig,
        messages: chatMessages,
        signal: controller.signal,
        onDelta: (delta) => writeSse(res, { delta }),
      });

      if (fullReply.trim()) {
        const assistantId = generateId();
        const assistantCreatedAt = new Date().toISOString();
        db.prepare(
          `INSERT INTO ai_messages (id, user_id, document_id, role, content, action_type, created_at)
           VALUES (?, ?, ?, 'assistant', ?, ?, ?)`,
        ).run(assistantId, userId, docId, fullReply, actionType, assistantCreatedAt);

        writeSse(res, {
          done: true,
          assistantMessage: {
            id: assistantId,
            documentId: docId,
            role: 'assistant',
            content: fullReply,
            actionType,
            createdAt: assistantCreatedAt,
          },
        });
      } else {
        writeSse(res, { done: true });
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        writeSse(res, { error: err instanceof Error ? err.message : 'AI 对话生成失败' });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  return router;
}
