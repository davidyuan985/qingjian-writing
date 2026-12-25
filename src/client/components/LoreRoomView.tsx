import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Compass,
  Plus,
  Trash2,
  Send,
  Square,
  Sparkles,
  BookmarkPlus,
  X,
  Check,
  Search,
  Pencil,
  ShieldAlert,
  Users,
  GitBranch,
  Lightbulb,
} from 'lucide-react';
import type {
  AiModelProfileDto,
  LoreCardDto,
  LoreCategory,
  LoreDiscussMode,
  LoreDiscussionMessageDto,
} from '../../shared/types';
import { api } from '../lib/api';

interface LoreRoomViewProps {
  modelLabel: string;
  profiles?: AiModelProfileDto[];
  activeProfileId?: string;
  onActivateProfile?: (profileId: string) => void;
  onNeedAiConfig: () => void;
  onToast: (text: string, type?: 'info' | 'error') => void;
}

const CATEGORY_META: Array<{ id: LoreCategory; label: string }> = [
  { id: 'character', label: '角色' },
  { id: 'place', label: '地点' },
  { id: 'rule', label: '规则/体系' },
  { id: 'org', label: '组织/势力' },
  { id: 'item', label: '物品' },
  { id: 'term', label: '专有名词' },
];

const DISCUSS_MODES: Array<{
  id: LoreDiscussMode;
  label: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'brainstorm',
    label: '发散构思',
    desc: '扩展世界观、给出多个设定走向',
    icon: <Lightbulb className="w-3.5 h-3.5" />,
  },
  {
    id: 'critique',
    label: '逻辑找茬',
    desc: '排查因果漏洞、规则与动机冲突',
    icon: <ShieldAlert className="w-3.5 h-3.5" />,
  },
  {
    id: 'interview',
    label: '角色访谈',
    desc: '以角色口吻对话，打磨人物性格',
    icon: <Users className="w-3.5 h-3.5" />,
  },
  {
    id: 'timeline',
    label: '因果推演',
    desc: '梳理时间线、伏笔与连锁反应',
    icon: <GitBranch className="w-3.5 h-3.5" />,
  },
];

export function LoreRoomView({
  modelLabel,
  profiles = [],
  activeProfileId = '',
  onActivateProfile,
  onNeedAiConfig,
  onToast,
}: LoreRoomViewProps) {
  const [cards, setCards] = useState<LoreCardDto[]>([]);
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<'all' | LoreCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingCards, setLoadingCards] = useState(false);

  // 编辑/新建卡片表单
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formCategory, setFormCategory] = useState<LoreCategory>('character');
  const [formName, setFormName] = useState('');
  const [formAliases, setFormAliases] = useState('');
  const [formSummary, setFormSummary] = useState('');
  const [formContent, setFormContent] = useState('');

  // 讨论室对话
  const [mode, setMode] = useState<LoreDiscussMode>('brainstorm');
  const [messages, setMessages] = useState<LoreDiscussionMessageDto[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamingReply, setStreamingReply] = useState('');
  const [errorText, setErrorText] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadCards = async () => {
    setLoadingCards(true);
    try {
      const { cards: list } = await api.lore.listCards({
        category: categoryFilter === 'all' ? undefined : categoryFilter,
        q: searchQuery.trim() || undefined,
      });
      setCards(list);
    } finally {
      setLoadingCards(false);
    }
  };

  useEffect(() => {
    void loadCards();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryFilter, searchQuery]);

  useEffect(() => {
    api.lore
      .getMessages()
      .then(({ messages: list }) => setMessages(list))
      .catch(() => setMessages([]));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingReply]);

  const openCreateCard = (prefillContent = '') => {
    setEditingId(null);
    setFormCategory('character');
    setFormName('');
    setFormAliases('');
    setFormSummary('');
    setFormContent(prefillContent);
    setEditorOpen(true);
  };

  const openEditCard = (card: LoreCardDto) => {
    setEditingId(card.id);
    setFormCategory(card.category);
    setFormName(card.name);
    setFormAliases(card.aliases.join('，'));
    setFormSummary(card.summary);
    setFormContent(card.content);
    setEditorOpen(true);
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = formName.trim();
    if (!name) return;
    const aliases = formAliases
      .split(/[,，、;；]/)
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      if (editingId) {
        await api.lore.updateCard(editingId, {
          category: formCategory,
          name,
          aliases,
          summary: formSummary.trim(),
          content: formContent.trim(),
        });
        onToast(`已更新设定卡「${name}」`);
      } else {
        await api.lore.createCard({
          category: formCategory,
          name,
          aliases,
          summary: formSummary.trim(),
          content: formContent.trim(),
        });
        onToast(`已沉淀设定卡「${name}」`);
      }
      setEditorOpen(false);
      await loadCards();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存设定卡失败', 'error');
    }
  };

  const handleDeleteCard = async (card: LoreCardDto) => {
    if (!window.confirm(`确定删除设定卡「${card.name}」吗？`)) return;
    await api.lore.deleteCard(card.id);
    setSelectedCardIds((prev) => prev.filter((id) => id !== card.id));
    await loadCards();
    onToast(`已删除设定卡「${card.name}」`);
  };

  const toggleSelectCard = (id: string) => {
    setSelectedCardIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSend = async (promptText?: string) => {
    const trimmed = (promptText ?? input).trim();
    if (!trimmed || streaming) return;
    setInput('');
    setErrorText('');
    setStreaming(true);
    setStreamingReply('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await api.lore.discuss(
        {
          prompt: trimmed,
          mode,
          cardIds: selectedCardIds,
        },
        (event) => {
          if (event.userMessage) {
            setMessages((prev) => [...prev, event.userMessage as LoreDiscussionMessageDto]);
          }
          if (event.delta) {
            setStreamingReply((prev) => prev + event.delta);
          }
          if (event.error) {
            setErrorText(event.error);
          }
          if (event.assistantMessage) {
            setMessages((prev) => [...prev, event.assistantMessage as LoreDiscussionMessageDto]);
            setStreamingReply('');
          }
        },
        controller.signal,
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : '设定讨论请求失败';
      setErrorText(msg);
      if (msg.includes('尚未配置 AI 模型')) {
        onNeedAiConfig();
      }
    } finally {
      setStreaming(false);
      setStreamingReply('');
    }
  };

  const handleClearMessages = async () => {
    if (!window.confirm('清空设定讨论室的对话记录？（已沉淀的设定卡片不会删除）')) return;
    await api.lore.clearMessages();
    setMessages([]);
  };

  return (
    <div
      className="flex-1 min-w-0 h-full flex overflow-hidden"
      style={{ backgroundColor: 'var(--bg-surface)' }}
    >
      {/* 左栏：设定集卡片库 */}
      <section
        className="w-[310px] shrink-0 h-full flex flex-col border-r"
        style={{ backgroundColor: 'var(--bg-list)', borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="px-4 py-3.5 border-b space-y-2.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Compass className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              设定集卡片
            </h2>
            <button
              type="button"
              onClick={() => openCreateCard('')}
              className="px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              <Plus className="w-3.5 h-3.5" /> 新建
            </button>
          </div>

          <div
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <Search className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索角色、规则、别名…"
              className="flex-1 min-w-0 bg-transparent text-xs outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className="px-2 py-0.5 rounded-full text-[11px] cursor-pointer"
              style={
                categoryFilter === 'all'
                  ? { backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }
                  : { backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }
              }
            >
              全部
            </button>
            {CATEGORY_META.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className="px-2 py-0.5 rounded-full text-[11px] cursor-pointer"
                style={
                  categoryFilter === cat.id
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }
                    : { backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }
                }
              >
                {cat.label}
              </button>
            ))}
          </div>
          {selectedCardIds.length > 0 && (
            <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--accent)' }}>
              <span>已勾选 {selectedCardIds.length} 张作为讨论上下文</span>
              <button
                type="button"
                onClick={() => setSelectedCardIds([])}
                className="underline cursor-pointer"
              >
                清除
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
          {loadingCards && cards.length === 0 ? (
            <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              加载中…
            </div>
          ) : cards.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              还没有设定卡片。你可以点击「新建」，或者在右侧讨论室聊出灵感后一键沉淀。
            </div>
          ) : (
            cards.map((card) => {
              const checked = selectedCardIds.includes(card.id);
              const catLabel =
                CATEGORY_META.find((c) => c.id === card.category)?.label ?? '设定';
              return (
                <div
                  key={card.id}
                  onClick={() => toggleSelectCard(card.id)}
                  className="group p-3 rounded-xl border transition-all cursor-pointer"
                  style={{
                    backgroundColor: checked ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: checked ? 'var(--accent)' : 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-1.5">
                      <span
                        className="w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0"
                        style={{
                          borderColor: checked ? 'var(--accent)' : 'var(--border-strong)',
                          backgroundColor: checked ? 'var(--accent)' : 'transparent',
                          color: '#fff',
                        }}
                      >
                        {checked && <Check className="w-2.5 h-2.5" />}
                      </span>
                      <span className="text-[13px] font-semibold truncate">{card.name}</span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px]"
                        style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
                      >
                        {catLabel}
                      </span>
                      <button
                        type="button"
                        title="编辑"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditCard(card);
                        }}
                        className="p-1 opacity-0 group-hover:opacity-80 hover:opacity-100 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="删除"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteCard(card);
                        }}
                        className="p-1 opacity-0 group-hover:opacity-80 hover:opacity-100 cursor-pointer"
                        style={{ color: 'var(--danger)' }}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  {card.summary && (
                    <p
                      className="text-[11.5px] mt-1.5 line-clamp-2 leading-relaxed"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {card.summary}
                    </p>
                  )}
                  {card.aliases.length > 0 && (
                    <div className="mt-1.5 text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                      别名：{card.aliases.join(' / ')}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* 右栏：AI 设定讨论室 */}
      <section className="flex-1 min-w-0 h-full flex flex-col">
        <header
          className="px-5 py-3 border-b flex flex-wrap items-center justify-between gap-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              设定讨论室
            </h2>
            <div className="text-[11px] mt-0.5 flex items-center gap-2 flex-wrap" style={{ color: 'var(--text-muted)' }}>
              <span>
                {selectedCardIds.length > 0
                  ? `正在围绕已勾选的 ${selectedCardIds.length} 张设定卡讨论`
                  : '未勾选时自动参考最近 12 张设定卡'}
              </span>
              {profiles.length > 0 && onActivateProfile ? (
                <select
                  value={activeProfileId || 'default'}
                  onChange={(e) => onActivateProfile(e.target.value)}
                  className="bg-transparent border rounded px-1.5 py-0.5 text-[11px] outline-none cursor-pointer"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  <option value="default">默认模型</option>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.model})
                    </option>
                  ))}
                </select>
              ) : (
                modelLabel && <span>· 模型：{modelLabel}</span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {DISCUSS_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                title={m.desc}
                onClick={() => setMode(m.id)}
                className="px-2.5 py-1.5 rounded-lg text-xs inline-flex items-center gap-1 border cursor-pointer transition-colors"
                style={
                  mode === m.id
                    ? {
                        backgroundColor: 'var(--accent)',
                        borderColor: 'var(--accent)',
                        color: 'var(--accent-text)',
                      }
                    : {
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }
                }
              >
                {m.icon}
                {m.label}
              </button>
            ))}
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClearMessages()}
                title="清空讨论记录"
                className="p-1.5 rounded-lg cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </header>

        {/* 消息流 */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {messages.length === 0 && !streamingReply ? (
            <div className="max-w-lg mx-auto py-14 text-center space-y-4">
              <div
                className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <Compass className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-medium">把脑海里的零碎设定摊开聊聊</h3>
                <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  无论是世界观法则、人物核心动机、势力冲突还是时间线伏笔，都可以先在这里推演打磨；聊满意了点击回复底部的「沉淀为设定卡」，写作时 AI 伴侣会自动根据关键词关联引用。
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {[
                  '帮我设计一个外冷内热、背负秘密的主角小传',
                  '检查这套力量体系有没有容易崩坏的漏洞',
                  '如果反派提前得知主角身份，剧情可以怎么反转？',
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void handleSend(q)}
                    className="px-3 py-1.5 rounded-full text-xs border cursor-pointer hover:opacity-85"
                    style={{
                      backgroundColor: 'var(--bg-list)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-4">
              {messages.map((msg) => (
                <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : ''}>
                  {msg.role === 'user' ? (
                    <div
                      className="max-w-[82%] px-4 py-2.5 rounded-2xl rounded-tr-sm text-[13px] leading-relaxed whitespace-pre-wrap"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                    >
                      {msg.content}
                    </div>
                  ) : (
                    <div
                      className="rounded-2xl rounded-tl-sm border p-4 space-y-2.5"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="ai-markdown">
                        <ReactMarkdown>{msg.content}</ReactMarkdown>
                      </div>
                      <div
                        className="flex items-center justify-between pt-2 border-t text-[11px]"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <span style={{ color: 'var(--text-muted)' }}>
                          {DISCUSS_MODES.find((m) => m.id === msg.mode)?.label ?? '讨论回复'}
                        </span>
                        <button
                          type="button"
                          onClick={() => openCreateCard(msg.content)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium cursor-pointer"
                          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          沉淀为设定卡
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {streamingReply && (
                <div
                  className="rounded-2xl rounded-tl-sm border p-4"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="ai-markdown">
                    <ReactMarkdown>{streamingReply}</ReactMarkdown>
                  </div>
                  <span className="ai-cursor" />
                </div>
              )}

              {errorText && (
                <div
                  className="p-3 rounded-xl text-xs"
                  style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                >
                  {errorText}
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          )}
        </div>

        {/* 输入区 */}
        <div
          className="px-6 py-3.5 border-t"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-list)' }}
        >
          <div
            className="max-w-3xl mx-auto rounded-2xl border p-2.5 flex items-end gap-2"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
          >
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="输入你想推演的设定、人物困境或逻辑疑问…（Enter 发送）"
              className="flex-1 resize-none bg-transparent text-[13px] leading-relaxed outline-none px-1"
            />
            {streaming ? (
              <button
                type="button"
                onClick={() => {
                  abortRef.current?.abort();
                  setStreaming(false);
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1 cursor-pointer shrink-0"
                style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
              >
                <Square className="w-3.5 h-3.5" /> 停止
              </button>
            ) : (
              <button
                type="button"
                disabled={!input.trim()}
                onClick={() => void handleSend()}
                className="px-4 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 shrink-0"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                <Send className="w-3.5 h-3.5" /> 发送
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 新建/编辑设定卡片弹窗 */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(18, 28, 23, 0.42)', backdropFilter: 'blur(3px)' }}
          onClick={() => setEditorOpen(false)}
        >
          <form
            onSubmit={handleSaveCard}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[520px] rounded-2xl border overflow-hidden animate-fade-up"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-float)',
            }}
          >
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between"
              style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
            >
              <h3 className="text-sm font-semibold">
                {editingId ? '编辑设定卡片' : '新建 / 沉淀设定卡片'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1 cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    设定名称
                  </label>
                  <input
                    autoFocus
                    required
                    type="text"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="例如：沈清言 / 镜海市"
                    className="w-full px-3 py-2 rounded-xl text-xs border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    分类
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as LoreCategory)}
                    className="w-full px-2.5 py-2 rounded-xl text-xs border outline-none cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {CATEGORY_META.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  别名 / 触发关键词（逗号分隔，正文出现时 AI 自动引用）
                </label>
                <input
                  type="text"
                  value={formAliases}
                  onChange={(e) => setFormAliases(e.target.value)}
                  placeholder="例如：清言，沈先生，老沈"
                  className="w-full px-3 py-2 rounded-xl text-xs border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  一句话定位
                </label>
                <input
                  type="text"
                  value={formSummary}
                  onChange={(e) => setFormSummary(e.target.value)}
                  placeholder="简洁概括这个设定的核心特征"
                  className="w-full px-3 py-2 rounded-xl text-xs border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  详细设定
                </label>
                <textarea
                  rows={6}
                  value={formContent}
                  onChange={(e) => setFormContent(e.target.value)}
                  placeholder="记录背景、规则限制、性格弧光、伏笔或关系…"
                  className="w-full px-3 py-2 rounded-xl text-xs border outline-none resize-y leading-relaxed"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              </div>
            </div>

            <div
              className="px-5 py-3 border-t flex items-center justify-end gap-2"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-3.5 py-1.5 rounded-xl text-xs cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                保存设定卡
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
