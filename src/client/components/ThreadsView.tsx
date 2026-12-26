import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Plus,
  Trash2,
  CheckCircle2,
  Circle,
  Clock3,
  FileText,
} from 'lucide-react';
import type { DocumentSummaryDto, PlotThreadDto, ThreadStatus } from '../../shared/types';
import { api } from '../lib/api';

interface ThreadsViewProps {
  documents: DocumentSummaryDto[];
  onOpenDocument: (docId: string) => void;
  onToast: (text: string, type?: 'info' | 'error') => void;
}

const STATUS_META: Array<{
  id: ThreadStatus;
  label: string;
  icon: React.ReactNode;
  color: string;
}> = [
  { id: 'planted', label: '已埋下', icon: <Circle className="w-3.5 h-3.5" />, color: '#b5832f' },
  { id: 'progress', label: '推进中', icon: <Clock3 className="w-3.5 h-3.5" />, color: '#4F7D9B' },
  { id: 'resolved', label: '已回收', icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: '#2F7D65' },
];

export function ThreadsView({ documents, onOpenDocument, onToast }: ThreadsViewProps) {
  const [threads, setThreads] = useState<PlotThreadDto[]>([]);
  const [filter, setFilter] = useState<'all' | ThreadStatus>('all');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [docId, setDocId] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { threads: list } = await api.threads.list();
      setThreads(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      const { thread } = await api.threads.create({
        title: title.trim(),
        note: note.trim(),
        status: 'planted',
        documentId: docId || null,
      });
      setThreads((prev) => [thread, ...prev]);
      setTitle('');
      setNote('');
      setDocId('');
      onToast('已记下伏笔线索');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '添加失败', 'error');
    }
  };

  const handleCycleStatus = async (item: PlotThreadDto, next: ThreadStatus) => {
    try {
      const { thread } = await api.threads.update(item.id, { status: next });
      setThreads((prev) => prev.map((t) => (t.id === thread.id ? thread : t)));
    } catch {
      onToast('更新状态失败', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    await api.threads.remove(id);
    setThreads((prev) => prev.filter((t) => t.id !== id));
    onToast('已删除伏笔记录');
  };

  const visible =
    filter === 'all' ? threads : threads.filter((t) => t.status === filter);

  const docMap = new Map(documents.map((d) => [d.id, d.title]));

  return (
    <div
      className="flex-1 min-w-0 h-full overflow-y-auto px-6 sm:px-10 py-8"
      style={{ backgroundColor: 'var(--bg-surface)' }}
    >
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold flex items-center gap-2">
              <Bookmark className="w-5 h-5" style={{ color: 'var(--accent)' }} />
              伏笔与待办回收清单
            </h1>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              记录埋下的线索、悬念或待补考据，随写随勾，不怕写到后半段忘记回收
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="px-2.5 py-1 rounded-full cursor-pointer"
              style={
                filter === 'all'
                  ? { backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }
                  : { backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }
              }
            >
              全部 ({threads.length})
            </button>
            {STATUS_META.map((st) => {
              const cnt = threads.filter((t) => t.status === st.id).length;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setFilter(st.id)}
                  className="px-2.5 py-1 rounded-full cursor-pointer"
                  style={
                    filter === st.id
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }
                      : { backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }
                  }
                >
                  {st.label} ({cnt})
                </button>
              );
            })}
          </div>
        </div>

        {/* 新增表单 */}
        <form
          onSubmit={handleAdd}
          className="p-4 rounded-2xl border space-y-3"
          style={{ backgroundColor: 'var(--bg-list)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="伏笔 / 待办标题（如：旧怀表刻字来源）"
              className="sm:col-span-2 px-3 py-2 rounded-xl text-xs border outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            />
            <select
              value={docId}
              onChange={(e) => setDocId(e.target.value)}
              className="px-2.5 py-2 rounded-xl text-xs border outline-none cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <option value="">关联章节（可选）</option>
              {documents
                .filter((d) => !d.isTrashed)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title || '无标题文档'}
                  </option>
                ))}
            </select>
          </div>
          <div className="flex items-center gap-2.5">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="补充说明或计划回收位置（可选）"
              className="flex-1 px-3 py-2 rounded-xl text-xs border outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            />
            <button
              type="submit"
              disabled={!title.trim()}
              className="px-4 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 shrink-0"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              <Plus className="w-3.5 h-3.5" /> 记录伏笔
            </button>
          </div>
        </form>

        {/* 列表 */}
        <div className="space-y-2.5">
          {loading && threads.length === 0 ? (
            <div className="py-12 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              加载中…
            </div>
          ) : visible.length === 0 ? (
            <div className="py-14 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              当前筛选下没有伏笔记录
            </div>
          ) : (
            visible.map((item) => {
              const linkedTitle = item.documentId ? docMap.get(item.documentId) : undefined;
              return (
                <div
                  key={item.id}
                  className="p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    opacity: item.status === 'resolved' ? 0.78 : 1,
                  }}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-sm font-medium ${
                          item.status === 'resolved' ? 'line-through' : ''
                        }`}
                      >
                        {item.title}
                      </span>
                      {linkedTitle && item.documentId && (
                        <button
                          type="button"
                          onClick={() => onOpenDocument(item.documentId!)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] cursor-pointer hover:opacity-80"
                          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                        >
                          <FileText className="w-2.5 h-2.5" />
                          {linkedTitle}
                        </button>
                      )}
                    </div>
                    {item.note && (
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {item.note}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {STATUS_META.map((st) => {
                      const active = item.status === st.id;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => void handleCycleStatus(item, st.id)}
                          className="px-2 py-1 rounded-lg text-[11px] inline-flex items-center gap-1 border cursor-pointer transition-colors"
                          style={
                            active
                              ? {
                                  backgroundColor: `${st.color}18`,
                                  borderColor: st.color,
                                  color: st.color,
                                  fontWeight: 550,
                                }
                              : {
                                  backgroundColor: 'transparent',
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--text-muted)',
                                }
                          }
                        >
                          {st.icon}
                          {st.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      title="删除"
                      onClick={() => void handleDelete(item.id)}
                      className="p-1.5 rounded-lg cursor-pointer hover:opacity-80"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
