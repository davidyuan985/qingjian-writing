import { Router, type Response } from 'express';
import type {
  AiConfigDto,
  AiContinueMode,
  AiMessageDto,
  AiModelProfileDto,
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

interface StoredAiProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKeyEncrypted: string;
  model: string;
  temperature: number;
  systemPrompt: string;
}

interface AiConfigRow {
  user_id: string;
  base_url: string;
  api_key_encrypted: string;
  model: string;
  temperature: number;
  system_prompt: string;
  profiles_json?: string;
  active_profile_id?: string;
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

function parseStoredProfiles(raw: string | undefined): StoredAiProfile[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is StoredAiProfile => Boolean(x && typeof x === 'object' && typeof (x as StoredAiProfile).id === 'string'))
      .slice(0, 12);
  } catch {
    return [];
  }
}

export function resolveUserAiConfig(
  db: AppDatabase,
  userId: string,
  config: AppConfig,
): { requestConfig: OpenAiRequestConfig; systemPrompt: string } | null {
  const row = db
    .prepare('SELECT * FROM ai_configs WHERE user_id = ?')
    .get(userId) as unknown as AiConfigRow | undefined;

  if (row) {
    const profiles = parseStoredProfiles(row.profiles_json);
    const activeProfileId = row.active_profile_id?.trim() || '';
    if (activeProfileId) {
      const matched = profiles.find((p) => p.id === activeProfileId);
      if (matched && matched.baseUrl.trim() && matched.model.trim()) {
        let apiKey = '';
        if (matched.apiKeyEncrypted) {
          try {
            apiKey = decryptSecret(matched.apiKeyEncrypted, config.appSecret);
          } catch {
            apiKey = '';
          }
        }
        return {
          requestConfig: {
            baseUrl: matched.baseUrl.trim(),
            apiKey,
            model: matched.model.trim(),
            temperature: typeof matched.temperature === 'number' ? matched.temperature : 0.7,
          },
          systemPrompt: matched.systemPrompt?.trim() || row.system_prompt?.trim() || DEFAULT_WRITING_SYSTEM,
        };
      }
    }

    if (row.base_url.trim() && row.model.trim()) {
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

  const storedProfiles = parseStoredProfiles(row?.profiles_json);
  const profiles: AiModelProfileDto[] = storedProfiles.map((p) => {
    let pHasKey = false;
    let pMasked = '';
    if (p.apiKeyEncrypted) {
      try {
        const plain = decryptSecret(p.apiKeyEncrypted, config.appSecret);
        pHasKey = Boolean(plain);
        pMasked = maskApiKey(plain);
      } catch {
        pHasKey = false;
      }
    }
    return {
      id: p.id,
      name: p.name,
      baseUrl: p.baseUrl,
      model: p.model,
      temperature: typeof p.temperature === 'number' ? p.temperature : 0.7,
      systemPrompt: p.systemPrompt || '',
      hasApiKey: pHasKey,
      apiKeyMasked: pMasked,
    };
  });

  const activeProfileId = row?.active_profile_id?.trim() || '';
  const hasActiveProfile = Boolean(activeProfileId && profiles.some((p) => p.id === activeProfileId));
  const serverDefaultAvailable = getServerDefaultAvailable(config);
  const usingServerDefault =
    !hasActiveProfile && !(row && row.base_url.trim() && row.model.trim()) && serverDefaultAvailable;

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
    activeProfileId: hasActiveProfile ? activeProfileId : '',
    profiles,
    updatedAt: row?.updated_at ?? null,
  };
}

function buildChapterMemoryContext(
  db: AppDatabase,
  userId: string,
  documentId?: string,
): string {
  if (!documentId) return '';
  const current = db
    .prepare('SELECT id, notebook_id, chapter_goal, created_at FROM documents WHERE id = ? AND user_id = ?')
    .get(documentId, userId) as
    | { id: string; notebook_id: string | null; chapter_goal: string; created_at: string }
    | undefined;
  if (!current) return '';

  const parts: string[] = [];
  if (current.chapter_goal?.trim()) {
    parts.push(`【本章写作目标】\n${current.chapter_goal.trim()}`);
  }

  if (current.notebook_id) {
    const siblings = db
      .prepare(
        `SELECT title, summary, excerpt FROM documents
         WHERE user_id = ? AND notebook_id = ? AND is_trashed = 0 AND id != ?
         ORDER BY updated_at DESC
         LIMIT 2`,
      )
      .all(userId, current.notebook_id, current.id) as unknown as Array<{
      title: string;
      summary: string;
      excerpt: string;
    }>;

    if (siblings.length > 0) {
      const lines = siblings
        .reverse()
        .map((s) => `- 《${s.title}》：${(s.summary?.trim() || s.excerpt || '').slice(0, 260)}`);
      parts.push(`【同笔记本前文脉络】\n${lines.join('\n')}`);
    }
  }

  return parts.join('\n\n');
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

  // 保存多模型档位
  router.post('/profiles', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 40) : '';
    const rawBaseUrl = typeof req.body?.baseUrl === 'string' ? req.body.baseUrl.trim() : '';
    const model = typeof req.body?.model === 'string' ? req.body.model.trim().slice(0, 120) : '';
    if (!name || !rawBaseUrl || !model) {
      res.status(400).json({ error: '请填写档位名称、Base URL 和模型名称' });
      return;
    }

    let baseUrl = '';
    try {
      baseUrl = normalizeBaseUrl(rawBaseUrl);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Base URL 无效' });
      return;
    }

    const existing = db
      .prepare('SELECT * FROM ai_configs WHERE user_id = ?')
      .get(userId) as unknown as AiConfigRow | undefined;
    const profiles = parseStoredProfiles(existing?.profiles_json);

    const tempNum = Number(req.body?.temperature);
    const temperature =
      Number.isFinite(tempNum) && tempNum >= 0 && tempNum <= 2
        ? Math.round(tempNum * 100) / 100
        : 0.7;
    const systemPrompt =
      typeof req.body?.systemPrompt === 'string' ? req.body.systemPrompt.trim().slice(0, 2000) : '';
    const incomingApiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    const reuseCurrentKey = req.body?.reuseCurrentKey === true;

    let apiKeyEncrypted = '';
    if (incomingApiKey) {
      apiKeyEncrypted = encryptSecret(incomingApiKey, config.appSecret);
    } else if (reuseCurrentKey && existing?.api_key_encrypted) {
      apiKeyEncrypted = existing.api_key_encrypted;
    }

    const profileId = generateId();
    const nextProfiles: StoredAiProfile[] = [
      ...profiles.slice(0, 11),
      {
        id: profileId,
        name,
        baseUrl,
        apiKeyEncrypted,
        model,
        temperature,
        systemPrompt,
      },
    ];

    const now = new Date().toISOString();
    if (existing) {
      db.prepare(
        `UPDATE ai_configs SET profiles_json = ?, active_profile_id = ?, updated_at = ? WHERE user_id = ?`,
      ).run(JSON.stringify(nextProfiles), profileId, now, userId);
    } else {
      db.prepare(
        `INSERT INTO ai_configs (user_id, base_url, api_key_encrypted, model, temperature, system_prompt, profiles_json, active_profile_id, updated_at)
         VALUES (?, '', '', '', 0.7, '', ?, ?, ?)`,
      ).run(userId, JSON.stringify(nextProfiles), profileId, now);
    }

    const updated = db
      .prepare('SELECT * FROM ai_configs WHERE user_id = ?')
      .get(userId) as unknown as AiConfigRow;
    res.status(201).json({ config: toAiConfigDto(updated, config) });
  });

  // 切换当前激活模型档位（id='default' 恢复默认配置）
  router.post('/profiles/:id/activate', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const targetId = req.params.id;
    const existing = db
      .prepare('SELECT * FROM ai_configs WHERE user_id = ?')
      .get(userId) as unknown as AiConfigRow | undefined;

    const now = new Date().toISOString();
    if (!existing) {
      res.json({ config: toAiConfigDto(undefined, config) });
      return;
    }

    if (targetId === 'default') {
      db.prepare('UPDATE ai_configs SET active_profile_id = ?, updated_at = ? WHERE user_id = ?').run(
        '',
        now,
        userId,
      );
    } else {
      const profiles = parseStoredProfiles(existing.profiles_json);
      if (!profiles.some((p) => p.id === targetId)) {
        res.status(404).json({ error: '未找到该模型档位' });
        return;
      }
      db.prepare('UPDATE ai_configs SET active_profile_id = ?, updated_at = ? WHERE user_id = ?').run(
        targetId,
        now,
        userId,
      );
    }

    const updated = db
      .prepare('SELECT * FROM ai_configs WHERE user_id = ?')
      .get(userId) as unknown as AiConfigRow;
    res.json({ config: toAiConfigDto(updated, config) });
  });

  // 删除模型档位
  router.delete('/profiles/:id', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const targetId = req.params.id;
    const existing = db
      .prepare('SELECT * FROM ai_configs WHERE user_id = ?')
      .get(userId) as unknown as AiConfigRow | undefined;
    if (!existing) {
      res.status(404).json({ error: '未找到该模型档位' });
      return;
    }
    const profiles = parseStoredProfiles(existing.profiles_json).filter((p) => p.id !== targetId);
    const nextActive = existing.active_profile_id === targetId ? '' : existing.active_profile_id || '';
    const now = new Date().toISOString();
    db.prepare(
      'UPDATE ai_configs SET profiles_json = ?, active_profile_id = ?, updated_at = ? WHERE user_id = ?',
    ).run(JSON.stringify(profiles), nextActive, now, userId);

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
    const documentId = typeof req.body?.documentId === 'string' ? req.body.documentId : undefined;

    if (mode === 'continue' && !contextBefore.trim() && !title.trim()) {
      res.status(400).json({ error: '请先写下一两句话或标题，再使用 AI 续写' });
      return;
    }

    const chapterMemory = buildChapterMemoryContext(db, req.user!.id, documentId);
    const matchedLore = formatMatchedLoreContext(db, req.user!.id, `${title}\n${contextBefore}`);
    const enrichedSystem = [
      resolved.systemPrompt,
      chapterMemory,
      matchedLore ? `【自动关联的设定卡片】\n${matchedLore}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const messages = buildContinueMessages({
      mode,
      contextBefore,
      instruction,
      title,
      systemPrompt: enrichedSystem,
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
      const chapterMemory = buildChapterMemoryContext(db, userId, docId);
      if (chapterMemory) {
        systemContent += `\n\n${chapterMemory}`;
      }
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

  // 一键生成章节前情摘要并自动写入 documents.summary
  router.post('/summarize/:documentId', async (req: AuthRequest, res) => {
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
      res.status(400).json({ error: '尚未配置 AI 模型，请先前往「AI 模型设置」' });
      return;
    }

    const liveTitle =
      typeof req.body?.documentTitle === 'string' ? req.body.documentTitle.trim() : doc.title;
    const liveContent =
      typeof req.body?.documentContent === 'string' ? req.body.documentContent : doc.content_text;
    if (!liveContent.trim()) {
      res.status(400).json({ error: '当前文章内容为空，请先写一段文字再生成摘要' });
      return;
    }

    try {
      let summary = '';
      await streamOpenAiChat({
        config: resolved.requestConfig,
        messages: [
          {
            role: 'system',
            content:
              '你是专业的中文文学与内容编辑，请为当前章节提炼精炼的前情摘要，保留关键人物、事件推进与埋下的伏笔，控制在 100～160 字内。只输出纯文本摘要，不要加标题或引号。',
          },
          {
            role: 'user',
            content: `标题：《${liveTitle || '无标题文档'}》\n\n正文：\n${liveContent.trim().slice(0, 12000)}`,
          },
        ],
        onDelta: (delta) => {
          summary += delta;
        },
      });
      const cleaned = summary.trim().slice(0, 600);
      db.prepare('UPDATE documents SET summary = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
        cleaned,
        new Date().toISOString(),
        docId,
        userId,
      );
      res.json({ summary: cleaned });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : '生成摘要失败' });
    }
  });

  // 设定一致性巡检（SSE 流式）
  router.post('/consistency-check/:documentId', async (req: AuthRequest, res) => {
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
      res.status(400).json({ error: '尚未配置 AI 模型，请先前往「AI 模型设置」' });
      return;
    }

    const liveTitle =
      typeof req.body?.documentTitle === 'string' ? req.body.documentTitle.trim() : doc.title;
    const liveContent =
      typeof req.body?.documentContent === 'string' ? req.body.documentContent : doc.content_text;
    if (!liveContent.trim()) {
      res.status(400).json({ error: '当前正文为空，无需巡检' });
      return;
    }

    const chapterMemory = buildChapterMemoryContext(db, userId, docId);
    const allLoreRows = db
      .prepare('SELECT category, name, aliases_json, summary, content FROM lore_cards WHERE user_id = ? ORDER BY updated_at DESC LIMIT 20')
      .all(userId) as unknown as Array<{
      category: string;
      name: string;
      aliases_json: string;
      summary: string;
      content: string;
    }>;

    const loreContext =
      allLoreRows.length > 0
        ? allLoreRows
            .map((r) => `- [${r.category}] ${r.name}：${[r.summary, r.content].filter(Boolean).join('；').slice(0, 500)}`)
            .join('\n')
        : '（作者暂未建立设定卡片，请重点检查本章内部逻辑、人物称呼与时间线自洽性）';

    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: [
          '你是「清笺」的资深剧情校对与设定一致性审计编辑。请严格对照设定集与前文脉络，审查当前章节是否存在「吃设定」或逻辑矛盾。',
          '请按以下清晰的 Markdown 结构输出：',
          '1. **总体自洽度结论**（一句话概括）',
          '2. **发现的潜在冲突 / 疑点**（按「高风险 / 轻度留意」标注，引用原文片段 + 违背了哪条设定/前文 + 建议修法；若未发现明显冲突请明确说明）',
          '3. **细节与伏笔提醒**（1～3 条可顺手强化的衔接建议）',
        ].join('\n'),
      },
      {
        role: 'user',
        content: [
          `【当前待检章节】《${liveTitle || '无标题文档'}》`,
          chapterMemory,
          `【设定集参考】\n${loreContext}`,
          `【本章正文】\n${liveContent.trim().slice(0, 12000)}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
    ];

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
        writeSse(res, { error: err instanceof Error ? err.message : '一致性巡检失败' });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  return router;
}
