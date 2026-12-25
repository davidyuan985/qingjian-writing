import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { ShieldCheck, X, RotateCcw, Square, Copy, Check } from 'lucide-react';
import { api } from '../lib/api';

interface ConsistencyCheckModalProps {
  open: boolean;
  documentId: string | null;
  documentTitle: string;
  documentContent: string;
  onClose: () => void;
  onNeedAiConfig: () => void;
}

export function ConsistencyCheckModal({
  open,
  documentId,
  documentTitle,
  documentContent,
  onClose,
  onNeedAiConfig,
}: ConsistencyCheckModalProps) {
  const [report, setReport] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const runCheck = async () => {
    if (!documentId) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setReport('');
    setError('');
    setStreaming(true);

    try {
      await api.ai.consistencyCheck(
        documentId,
        { documentTitle, documentContent },
        (event) => {
          if (event.delta) setReport((prev) => prev + event.delta);
          if (event.error) setError(event.error);
        },
        controller.signal,
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : '一致性巡检失败';
      setError(msg);
      if (msg.includes('尚未配置 AI 模型')) {
        onNeedAiConfig();
      }
    } finally {
      setStreaming(false);
    }
  };

  useEffect(() => {
    if (open && documentId) {
      void runCheck();
    }
    return () => {
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, documentId]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!report.trim()) return;
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(18, 28, 23, 0.42)', backdropFilter: 'blur(3px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-[660px] max-h-[82vh] rounded-2xl border flex flex-col overflow-hidden animate-fade-up"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-float)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between"
          style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <div>
              <h3 className="text-sm font-semibold">设定与剧情一致性巡检</h3>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                对照设定集卡片与同笔记本前文摘要，排查吃设定与逻辑冲突
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg cursor-pointer hover:opacity-75"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {error ? (
            <div
              className="p-3.5 rounded-xl text-xs leading-relaxed"
              style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              {error}
            </div>
          ) : (
            <div className="ai-markdown">
              {report ? (
                <ReactMarkdown>{report}</ReactMarkdown>
              ) : (
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  正在对照设定集与前文脉络审阅《{documentTitle || '无标题文档'}》…
                </span>
              )}
              {streaming && <span className="ai-cursor" />}
            </div>
          )}
        </div>

        <div
          className="px-5 py-3 border-t flex items-center justify-between"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            {streaming ? (
              <button
                type="button"
                onClick={() => {
                  abortRef.current?.abort();
                  setStreaming(false);
                }}
                className="px-3 py-1.5 rounded-xl text-xs inline-flex items-center gap-1 cursor-pointer"
                style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
              >
                <Square className="w-3 h-3" /> 停止巡检
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void runCheck()}
                className="px-3 py-1.5 rounded-xl text-xs inline-flex items-center gap-1 cursor-pointer"
                style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
              >
                <RotateCcw className="w-3 h-3" /> 重新巡检
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!report.trim()}
              onClick={() => void handleCopy()}
              className="px-3 py-1.5 rounded-xl text-xs inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? '已复制报告' : '复制报告'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              完成
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
