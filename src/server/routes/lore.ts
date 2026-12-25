import { Router, type Response } from 'express';
import type {
  LoreCardDto,
  LoreCategory,
  LoreDiscussMode,
  LoreDiscussionMessageDto,
} from '../../shared/types.js';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { decryptSecret, generateId } from '../utils/crypto.js';
import { streamOpenAiChat, type ChatMessage, type OpenAiRequestConfig } from '../utils/openaiProxy.js';

interface LoreCardRow {
  id: string;
  user_id: string;
  notebook_id: string | null;
  category: string;
  name: string;
  aliases_json: string;
  summary: string;
  content: string;
  created_at: string;
  updated_at: string;
}

interface LoreMessageRow {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode: string | null;
  created_at: string;
}

interface AiConfigRow {
  user_id: string;
  base_url: string;
  api_key_encrypted: string;
  model: string;
  temperature: number;
  system_prompt: string;
}

const VALID_CATEGORIES = new Set<LoreCategory>([
  'character',
  'place',
  'rule',
  'org',
  'item',
  'term',
]);

const CATEGORY_LABELS: Record<LoreCategory, string> = {
  character: '角色',
  place: '地点',
  rule: '规则/体系',
  org: '组织/势力',
  item: '物品',
  term: '专有名词',
};

const MODE_PROMPTS: Record<LoreDiscussMode, string> = {
  brainstorm:
    '当前处于【设定发散头脑风暴】模式：积极提供有创意、具象且相互关联的设定方案，给出 2～3 个不同走向供作者挑选，保持克制有质感。',
  critique:
    '当前处于【逻辑找茬与自洽体检】模式：重点审视作者设定中的因果漏洞、动机矛盾、规则冲突、边界模糊之处，直接指出风险并给出可落地的补丁建议。',
  interview:
    '当前处于【角色深度访谈】模式：若讨论涉及具体角色，请以该角色的口吻、性格与认知局限回应作者提问，并顺带展现其潜意识动机与口癖；否则以资深编辑口吻追问核心矛盾。',
  timeline:
    '当前处于【因果与时间线推演】模式：帮作者梳理事件先后顺序、伏笔埋设点、各方势力的信息差与连锁反应。',
};

function parseAliases(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim().slice(0, 30))
          .filter(Boolean),
      ),
    ).slice(0, 12);
  } catch {
    return [];
  }
}

function normalizeCategory(raw: unknown): LoreCategory {
  return typeof raw === 'string' && VALID_CATEGORIES.has(raw as LoreCategory)
    ? (raw as LoreCategory)
    : 'term';
}

function rowToCard(row: LoreCardRow): LoreCardDto {
  return {
    id: row.id,
    notebookId: row.notebook_id,
    category: normalizeCategory(row.category),
    name: row.name,
    aliases: parseAliases(row.aliases_json),
    summary: row.summary,
    content: row.content,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function resolveUserAiConfig(
  db: AppDatabase,
  userId: string,
  config: AppConfig,
): { requestConfig: OpenAiRequestConfig; systemPrompt: string } | null {
  const row = db
    .prepare('SELECT * FROM ai_configs WHERE user_id = ?')
    .get(userId) as unknown as AiConfigRow | undefined;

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
      systemPrompt: row.system_prompt?.trim() || '',
    };
  }

  if (config.defaultAi.baseUrl && config.defaultAi.model) {
    return {
      requestConfig: {
        baseUrl: config.defaultAi.baseUrl,
        apiKey: config.defaultAi.apiKey,
        model: config.defaultAi.model,
        temperature: row?.temperature ?? 0.7,
      },
      systemPrompt: row?.system_prompt?.trim() || '',
    };
  }
  return null;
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

export function formatMatchedLoreContext(
  db: AppDatabase,
  userId: string,
  textToScan: string,
  maxCards = 8,
): string {
  if (!textToScan.trim()) return '';
  const rows = db
    .prepare('SELECT * FROM lore_cards WHERE user_id = ? ORDER BY updated_at DESC')
    .all(userId) as unknown as LoreCardRow[];
  if (rows.length === 0) return '';

  const lower = textToScan.toLowerCase();
  const matched: LoreCardRow[] = [];
  for (const row of rows) {
    const terms = [row.name, ...parseAliases(row.aliases_json)].filter((t) => t.trim().length > 0);
    if (terms.some((t) => lower.includes(t.toLowerCase()))) {
      matched.push(row);
      if (matched.length >= maxCards) break;
    }
  }
  if (matched.length === 0) return '';

  return matched
    .map((r) => {
      const cat = CATEGORY_LABELS[normalizeCategory(r.category)];
      const body = [r.summary, r.content].filter(Boolean).join('；').slice(0, 600);
      return `- [${cat}] ${r.name}${body ? `：${body}` : ''}`;
    })
    .join('\n');
}

export function createLoreRouter(db: AppDatabase, config: AppConfig): Router {
  const router = Router();
  router.use(requireAuth);

  // 设定卡片 CRUD
  router.get('/cards', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const rows = db
      .prepare('SELECT * FROM lore_cards WHERE user_id = ? ORDER BY updated_at DESC')
      .all(userId) as unknown as LoreCardRow[];

    let cards = rows.map(rowToCard);
    if (category && VALID_CATEGORIES.has(category as LoreCategory)) {
      cards = cards.filter((c) => c.category === category);
    }
    if (q) {
      cards = cards.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.summary.toLowerCase().includes(q) ||
          c.content.toLowerCase().includes(q) ||
          c.aliases.some((a) => a.toLowerCase().includes(q)),
      );
    }

    res.json({ cards });
  });

  router.post('/cards', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 60) : '';
    if (!name) {
      res.status(400).json({ error: '请输入设定名称' });
      return;
    }

    let notebookId: string | null =
      typeof req.body?.notebookId === 'string' && req.body.notebookId.trim()
        ? req.body.notebookId.trim()
        : null;
    if (notebookId) {
      const nb = db
        .prepare('SELECT id FROM notebooks WHERE id = ? AND user_id = ?')
        .get(notebookId, userId) as { id: string } | undefined;
      if (!nb) notebookId = null;
    }

    const category = normalizeCategory(req.body?.category);
    const aliases = Array.isArray(req.body?.aliases)
      ? parseAliases(JSON.stringify(req.body.aliases))
      : [];
    const summary =
      typeof req.body?.summary === 'string' ? req.body.summary.trim().slice(0, 300) : '';
    const content =
      typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 12000) : '';

    const id = generateId();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO lore_cards (
        id, user_id, notebook_id, category, name, aliases_json, summary, content, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, userId, notebookId, category, name, JSON.stringify(aliases), summary, content, now, now);

    const created = db
      .prepare('SELECT * FROM lore_cards WHERE id = ? AND user_id = ?')
      .get(id, userId) as unknown as LoreCardRow;

    res.status(201).json({ card: rowToCard(created) });
  });

  router.patch('/cards/:id', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const existing = db
      .prepare('SELECT * FROM lore_cards WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as unknown as LoreCardRow | undefined;
    if (!existing) {
      res.status(404).json({ error: '未找到该设定卡片' });
      return;
    }

    const name =
      typeof req.body?.name === 'string'
        ? req.body.name.trim().slice(0, 60) || existing.name
        : existing.name;
    const category =
      req.body?.category !== undefined
        ? normalizeCategory(req.body.category)
        : normalizeCategory(existing.category);
    const aliases =
      req.body?.aliases !== undefined
        ? parseAliases(JSON.stringify(req.body.aliases))
        : parseAliases(existing.aliases_json);
    const summary =
      typeof req.body?.summary === 'string'
        ? req.body.summary.trim().slice(0, 300)
        : existing.summary;
    const content =
      typeof req.body?.content === 'string'
        ? req.body.content.trim().slice(0, 12000)
        : existing.content;
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE lore_cards
       SET category = ?, name = ?, aliases_json = ?, summary = ?, content = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    ).run(category, name, JSON.stringify(aliases), summary, content, now, existing.id, userId);

    const updated = db
      .prepare('SELECT * FROM lore_cards WHERE id = ? AND user_id = ?')
      .get(existing.id, userId) as unknown as LoreCardRow;

    res.json({ card: rowToCard(updated) });
  });

  router.delete('/cards/:id', (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const existing = db
      .prepare('SELECT id FROM lore_cards WHERE id = ? AND user_id = ?')
      .get(req.params.id, userId) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: '未找到该设定卡片' });
      return;
    }
    db.prepare('DELETE FROM lore_cards WHERE id = ? AND user_id = ?').run(existing.id, userId);
    res.json({ ok: true });
  });

  // 设定讨论室对话历史
  router.get('/messages', (req: AuthRequest, res) => {
    const rows = db
      .prepare(
        `SELECT id, role, content, mode, created_at
         FROM lore_messages
         WHERE user_id = ?
         ORDER BY created_at ASC`,
      )
      .all(req.user!.id) as unknown as LoreMessageRow[];

    const messages: LoreDiscussionMessageDto[] = rows.map((r) => ({
      id: r.id,
      role: r.role,
      content: r.content,
      mode: (r.mode as LoreDiscussMode | null) ?? null,
      createdAt: r.created_at,
    }));

    res.json({ messages });
  });

  router.delete('/messages', (req: AuthRequest, res) => {
    db.prepare('DELETE FROM lore_messages WHERE user_id = ?').run(req.user!.id);
    res.json({ ok: true });
  });

  // 设定讨论室 SSE 对话
  router.post('/discuss', async (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const resolved = resolveUserAiConfig(db, userId, config);
    if (!resolved) {
      res.status(400).json({ error: '尚未配置 AI 模型，请先点击左下角「AI 模型设置」填写接口信息' });
      return;
    }

    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const mode: LoreDiscussMode =
      req.body?.mode === 'critique' ||
      req.body?.mode === 'interview' ||
      req.body?.mode === 'timeline'
        ? req.body.mode
        : 'brainstorm';
    const selectedCardIds: string[] = Array.isArray(req.body?.cardIds)
      ? req.body.cardIds.filter((x: unknown): x is string => typeof x === 'string')
      : [];

    if (!prompt) {
      res.status(400).json({ error: '请输入要讨论的设定问题或想法' });
      return;
    }

    // 注入用户选中的设定卡片（未勾选时默认带入最近更新的前 12 张）
    const allCards = db
      .prepare('SELECT * FROM lore_cards WHERE user_id = ? ORDER BY updated_at DESC')
      .all(userId) as unknown as LoreCardRow[];

    const contextCards =
      selectedCardIds.length > 0
        ? allCards.filter((c) => selectedCardIds.includes(c.id))
        : allCards.slice(0, 12);

    const cardContextText =
      contextCards.length > 0
        ? contextCards
            .map((c) => {
              const cat = CATEGORY_LABELS[normalizeCategory(c.category)];
              const aliases = parseAliases(c.aliases_json);
              const aliasStr = aliases.length ? `（别名：${aliases.join('、')}）` : '';
              const detail = [c.summary, c.content].filter(Boolean).join('\n').slice(0, 900);
              return `### [${cat}] ${c.name}${aliasStr}\n${detail || '（暂无详情）'}`;
            })
            .join('\n\n')
        : '（当前尚未建立设定卡片）';

    const historyRows = db
      .prepare(
        `SELECT role, content FROM lore_messages
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 16`,
      )
      .all(userId) as unknown as Array<{ role: 'user' | 'assistant'; content: string }>;
    historyRows.reverse();

    const userMsgId = generateId();
    const userCreatedAt = new Date().toISOString();
    db.prepare(
      `INSERT INTO lore_messages (id, user_id, role, content, mode, created_at)
       VALUES (?, ?, 'user', ?, ?, ?)`,
    ).run(userMsgId, userId, prompt, mode, userCreatedAt);

    const systemContent = [
      '你是「清笺 · 设定讨论室」的世界观与故事架构搭档，擅长和作者一起推演角色、势力、规则、时间线与伏笔。',
      MODE_PROMPTS[mode],
      resolved.systemPrompt ? `作者偏好风格：${resolved.systemPrompt}` : '',
      `【当前参考设定集】\n${cardContextText}`,
      '输出要求：结构清晰、分点简洁，方便作者一键沉淀为新的设定卡片。',
    ]
      .filter(Boolean)
      .join('\n\n');

    const messages: ChatMessage[] = [
      { role: 'system', content: systemContent },
      ...historyRows.map((h) => ({ role: h.role, content: h.content })),
      { role: 'user', content: prompt },
    ];

    initSse(res);
    writeSse(res, {
      userMessage: {
        id: userMsgId,
        role: 'user',
        content: prompt,
        mode,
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
        messages,
        signal: controller.signal,
        onDelta: (delta) => writeSse(res, { delta }),
      });

      if (fullReply.trim()) {
        const assistantId = generateId();
        const assistantCreatedAt = new Date().toISOString();
        db.prepare(
          `INSERT INTO lore_messages (id, user_id, role, content, mode, created_at)
           VALUES (?, ?, 'assistant', ?, ?, ?)`,
        ).run(assistantId, userId, fullReply, mode, assistantCreatedAt);

        writeSse(res, {
          done: true,
          assistantMessage: {
            id: assistantId,
            role: 'assistant',
            content: fullReply,
            mode,
            createdAt: assistantCreatedAt,
          },
        });
      } else {
        writeSse(res, { done: true });
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        writeSse(res, { error: err instanceof Error ? err.message : '设定讨论生成失败' });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  return router;
}
