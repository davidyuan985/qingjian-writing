import React, { useEffect, useState } from 'react';
import { Lightbulb, X, Plus, Trash2, ArrowDownToLine, FilePlus2 } from 'lucide-react';
import type { QuickNoteDto } from '../../shared/types';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/markdown';

interface QuickNotesModalProps {
  open: boolean;
  hasActiveDoc: boolean;
  onClose: () => void;
  onInsertIntoDoc: (text: string) => void;
  onConvertToDoc: (text: string) => void;
  onToast: (text: string, type?: 'info' | 'error') => void;
}

export function QuickNotesModal({
  open,
  hasActiveDoc,
  onClose,
  onInsertIntoDoc,
  onConvertToDoc,
  onToast,
}: QuickNotesModalProps) {
  const [notes, setNotes] = useState<QuickNoteDto[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api.quickNotes
      .list()
      .then(({ notes: list }) => setNotes(list))
      .catch(() => setNotes([]))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text) return;
    try {
      const { note } = await api.quickNotes.create({ content: text });
      setNotes((prev) => [note, ...prev]);
      setDraft('');
      onToast('闪念已收进灵感箱');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存闪念失败', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    await api.quickNotes.remove(id);
    setNotes((prev) => prev.filter((n) => n.id !== id));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] p-4"
      style={{ backgroundColor: 'rgba(18, 28, 23, 0.36)', backdropFilter: 'blur(3px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-[540px] max-h-[76vh] rounded-2xl border flex flex-col overflow-hidden animate-fade-up"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-float)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-4 py-3 border-b flex items-center justify-between"
          style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Lightbulb className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            闪念便签箱
            <span className="text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>
              Ctrl+Shift+I
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSave(e)}
          className="p-3.5 border-b space-y-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <textarea
            autoFocus
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleSave();
              }
            }}
            placeholder="记下一句刚闪过的念头、对白或画面…（Ctrl+Enter 保存）"
            className="w-full px-3 py-2 rounded-xl text-xs border outline-none resize-none leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!draft.trim()}
              className="px-3.5 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              <Plus className="w-3.5 h-3.5" /> 收下这条闪念
            </button>
          </div>
        </form>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
          {loading ? (
            <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              加载中…
            </div>
          ) : notes.length === 0 ? (
            <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              还没有闪念便签，随时按 Ctrl+Shift+I 记下一句灵感
            </div>
          ) : (
            notes.map((n) => (
              <div
                key={n.id}
                className="p-3 rounded-xl border space-y-2"
                style={{
                  backgroundColor: 'var(--bg-list)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <p className="text-xs leading-relaxed whitespace-pre-wrap">{n.content}</p>
                <div className="flex items-center justify-between text-[11px]">
                  <span style={{ color: 'var(--text-muted)' }}>
                    {formatRelativeTime(n.createdAt)}
                  </span>
                  <div className="flex items-center gap-2">
                    {hasActiveDoc && (
                      <button
                        type="button"
                        onClick={() => {
                          onInsertIntoDoc(n.content);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 cursor-pointer"
                        style={{ color: 'var(--accent)' }}
                      >
                        <ArrowDownToLine className="w-3 h-3" /> 插入文末
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onConvertToDoc(n.content);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 cursor-pointer"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <FilePlus2 className="w-3 h-3" /> 转为新文章
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(n.id)}
                      className="cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                      title="删除"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
