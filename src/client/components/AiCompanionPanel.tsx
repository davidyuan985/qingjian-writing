import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Sparkles,
  Send,
  Trash2,
  X,
  Copy,
  Check,
  ArrowDownToLine,
  Square,
  FileText,
} from 'lucide-react';
import type { AiMessageDto, AiModelProfileDto } from '../../shared/types';
import { api } from '../lib/api';

interface AiCompanionPanelProps {
  documentId: string | null;
  documentTitle: string;
  documentText: string;
  wordCount: number;
  modelLabel: string;
  profiles?: AiModelProfileDto[];
  activeProfileId?: string;
  onActivateProfile?: (profileId: string) => void;
  onInsertAtEnd: (text: string) => void;
  onClose: () => void;
  onNeedAiConfig: () => void;
}

const QUICK_PROMPTS = [
  { label: '生成大纲', action: 'outline', prompt: '请结合当前文章标题和已有内容，为我梳理一份逻辑清晰、可落笔的写作大纲。' },
  { label: '起 5 个标题', action: 'titles', prompt: '请为这篇文章拟定 5 个不同风格的标题（含文艺清新、直击主题、引发好奇等），并简述各自亮点。' },
  { label: '文章诊断', action: 'review', prompt: '请从结构节奏、论证/情感张力、用词表达三个维度点评这篇文章，并给出 3 条具体可执行的修改建议。' },
  { label: '提炼摘要', action: 'summary', prompt: '请用 100 字左右提炼这篇文字的核心主旨与摘要。' },
  { label: '拓展观点', action: 'ideas', prompt: '围绕当前主题，帮我头脑风暴 3 个有新意的延展角度或切入点。' },
];

export function AiCompanionPanel({
  documentId,
  documentTitle,
  documentText,
  wordCount,
  modelLabel,
  profiles = [],
  activeProfileId = '',
  onActivateProfile,
  onInsertAtEnd,
  onClose,
  onNeedAiConfig,
}: AiCompanionPanelProps) {
  const [messages, setMessages] = useState<AiMessageDto[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [input, setInput] = useState('');
  const [includeDoc, setIncludeDoc] = useState(true);
  const [streaming, setStreaming] = useState(false);
  const [streamingReply, setStreamingReply] = useState('');
  const [errorText, setErrorText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    abortRef.current?.abort();
    setStreaming(false);
    setStreamingReply('');
    setErrorText('');

    if (!documentId) {
      setMessages([]);
      return;
    }

    let cancelled = false;
    setLoadingHistory(true);
    api.ai
      .getChatHistory(documentId)
      .then(({ messages: history }) => {
        if (!cancelled) setMessages(history);
      })
      .catch(() => {
        if (!cancelled) setMessages([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });

    return () => {
      cancelled = true;
    };
  }, [documentId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingReply]);

  const sendMessage = async (promptText: string, actionType?: string) => {
    const trimmed = promptText.trim();
    if (!documentId || !trimmed || streaming) return;

    setInput('');
    setErrorText('');
    setStreaming(true);
    setStreamingReply('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await api.ai.sendChat(
        documentId,
        {
          prompt: trimmed,
          actionType,
          includeDocument: includeDoc,
          documentTitle,
          documentContent: documentText,
        },
        (event) => {
          if (event.userMessage) {
            setMessages((prev) => [...prev, event.userMessage as AiMessageDto]);
          }
          if (event.delta) {
            setStreamingReply((prev) => prev + event.delta);
          }
          if (event.error) {
            setErrorText(event.error);
          }
          if (event.assistantMessage) {
            setMessages((prev) => [...prev, event.assistantMessage as AiMessageDto]);
            setStreamingReply('');
          }
        },
        controller.signal,
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      const message = err instanceof Error ? err.message : '对话请求失败';
      setErrorText(message);
      if (message.includes('尚未配置 AI 模型')) {
        onNeedAiConfig();
      }
    } finally {
      setStreaming(false);
      setStreamingReply('');
    }
  };

  const handleClear = async () => {
    if (!documentId) return;
    if (!window.confirm('清空当前文章的 AI 对话记录？')) return;
    await api.ai.clearChatHistory(documentId);
    setMessages([]);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <aside
      className="no-print w-[348px] shrink-0 h-full flex flex-col border-l"
      style={{
        backgroundColor: 'var(--bg-list)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* 头部 */}
      <div
        className="px-4 py-3 border-b flex items-center justify-between"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-semibold">
            <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            AI 写作伴侣
          </div>
          <div className="text-[11px] truncate mt-0.5 flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
            {profiles.length > 0 && onActivateProfile ? (
              <select
                value={activeProfileId || 'default'}
                onChange={(e) => onActivateProfile(e.target.value)}
                className="bg-transparent border rounded px-1.5 py-0.5 text-[11px] outline-none cursor-pointer max-w-[190px] truncate"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <option value="default">默认模型{modelLabel && !activeProfileId ? ` (${modelLabel})` : ''}</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.model})
                  </option>
                ))}
              </select>
            ) : modelLabel ? (
              `当前模型：${modelLabel}`
            ) : (
              '尚未配置模型'
            )}
          </div>
        </div>
        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <button
              type="button"
              title="清空对话"
              onClick={() => void handleClear()}
              className="p-1.5 rounded-lg cursor-pointer hover:opacity-80"
              style={{ color: 'var(--text-muted)' }}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            title="收起伴侣"
            onClick={onClose}
            className="p-1.5 rounded-lg cursor-pointer hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 上下文开关与快捷指令 */}
      <div
        className="px-3.5 py-2.5 border-b space-y-2"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <label className="inline-flex items-center gap-1.5 text-[11.5px] cursor-pointer select-none" style={{ color: 'var(--text-secondary)' }}>
          <input
            type="checkbox"
            checked={includeDoc}
            onChange={(e) => setIncludeDoc(e.target.checked)}
            className="accent-[#2f7d65]"
          />
          <FileText className="w-3 h-3" style={{ color: 'var(--accent)' }} />
          自动感知当前文章（{wordCount} 字）
        </label>

        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q.action}
              type="button"
              disabled={!documentId || streaming}
              onClick={() => void sendMessage(q.prompt, q.action)}
              className="px-2.5 py-1 rounded-full text-[11px] border transition-colors cursor-pointer disabled:opacity-45 hover:opacity-85"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>

      {/* 对话区 */}
      <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-4">
        {!documentId ? (
          <div className="text-center py-12 text-xs" style={{ color: 'var(--text-muted)' }}>
            请先选择或新建一篇文章
          </div>
        ) : loadingHistory ? (
          <div className="text-center py-12 text-xs" style={{ color: 'var(--text-muted)' }}>
            加载对话记录…
          </div>
        ) : messages.length === 0 && !streamingReply ? (
          <div className="py-10 px-3 text-center space-y-2">
            <div
              className="w-10 h-10 rounded-2xl mx-auto flex items-center justify-center"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Sparkles className="w-5 h-5" />
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              我可以阅读当前文章，为你梳理提纲、推敲标题、提出修改建议，或陪你把灵感写下去。
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : ''}>
              {msg.role === 'user' ? (
                <div
                  className="max-w-[85%] px-3.5 py-2 rounded-2xl rounded-tr-sm text-[12.5px] leading-relaxed whitespace-pre-wrap"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-text)',
                  }}
                >
                  {msg.content}
                </div>
              ) : (
                <div
                  className="rounded-2xl rounded-tl-sm border p-3.5 space-y-2"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="ai-markdown">
                    <ReactMarkdown>{msg.content}</ReactMarkdown>
                  </div>
                  <div
                    className="flex items-center justify-end gap-2 pt-1 border-t"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <button
                      type="button"
                      onClick={() => void handleCopy(msg.id, msg.content)}
                      className="text-[11px] flex items-center gap-1 cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {copiedId === msg.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedId === msg.id ? '已复制' : '复制'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onInsertAtEnd(msg.content)}
                      className="text-[11px] flex items-center gap-1 cursor-pointer"
                      style={{ color: 'var(--accent)' }}
                    >
                      <ArrowDownToLine className="w-3 h-3" /> 插入文末
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))
        )}

        {streamingReply && (
          <div
            className="rounded-2xl rounded-tl-sm border p-3.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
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
            className="p-2.5 rounded-xl text-xs"
            style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
          >
            {errorText}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* 输入区 */}
      <div
        className="p-3 border-t"
        style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}
      >
        <div
          className="rounded-xl border p-2 flex flex-col gap-1.5"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(input);
              }
            }}
            placeholder="聊聊这篇文章，按 Enter 发送…"
            className="w-full resize-none bg-transparent text-xs leading-relaxed outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          <div className="flex items-center justify-between">
            <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
              Shift + Enter 换行
            </span>
            {streaming ? (
              <button
                type="button"
                onClick={() => {
                  abortRef.current?.abort();
                  setStreaming(false);
                }}
                className="px-2.5 py-1 rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
              >
                <Square className="w-3 h-3" /> 停止
              </button>
            ) : (
              <button
                type="button"
                disabled={!documentId || !input.trim()}
                onClick={() => void sendMessage(input)}
                className="px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer disabled:opacity-45"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                <Send className="w-3 h-3" /> 发送
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
