import React from 'react';
import {
  Search,
  Star,
  Trash2,
  RotateCcw,
  FileText,
  ArrowUpDown,
  X,
} from 'lucide-react';
import type { DocumentSummaryDto } from '../../shared/types';
import { formatRelativeTime } from '../lib/markdown';

interface DocumentListProps {
  title: string;
  documents: DocumentSummaryDto[];
  selectedId: string | null;
  isTrashView: boolean;
  searchQuery: string;
  sortBy: string;
  loading: boolean;
  onSearchChange: (q: string) => void;
  onSortChange: (sort: string) => void;
  onSelect: (id: string) => void;
  onToggleStar: (doc: DocumentSummaryDto) => void;
  onTrash: (id: string) => void;
  onRestore: (id: string) => void;
  onDeleteForever: (id: string) => void;
  onReorder?: (orderedIds: string[]) => void;
}

export function DocumentList({
  title,
  documents,
  selectedId,
  isTrashView,
  searchQuery,
  sortBy,
  loading,
  onSearchChange,
  onSortChange,
  onSelect,
  onToggleStar,
  onTrash,
  onRestore,
  onDeleteForever,
  onReorder,
}: DocumentListProps) {
  const [draggingId, setDraggingId] = React.useState<string | null>(null);
  const canDrag = !isTrashView && sortBy === 'manual' && !searchQuery.trim() && Boolean(onReorder);

  const handleDropOn = (targetId: string) => {
    if (!canDrag || !draggingId || draggingId === targetId || !onReorder) return;
    const ids = documents.map((d) => d.id);
    const fromIdx = ids.indexOf(draggingId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, moved);
    setDraggingId(null);
    onReorder(ids);
  };
  return (
    <section
      className="no-print w-[254px] shrink-0 h-full flex flex-col border-r"
      style={{
        backgroundColor: 'var(--bg-list)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* 头部标题 + 搜索 */}
      <div className="px-3.5 pt-4 pb-2.5 border-b space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold truncate">{title}</h2>
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {documents.length} 篇
          </span>
        </div>

        <div
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="搜索标题、正文、标签…"
            className="flex-1 min-w-0 bg-transparent text-xs outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <span className="inline-flex items-center gap-1">
            <ArrowUpDown className="w-3 h-3" />
            <select
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value)}
              className="bg-transparent outline-none cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <option value="updated_desc">最近编辑</option>
              <option value="manual">手动排章（可拖拽）</option>
              <option value="created_desc">最近创建</option>
              <option value="words_desc">字数最多</option>
              <option value="title_asc">标题排序</option>
            </select>
          </span>
          {canDrag && <span style={{ color: 'var(--accent)' }}>拖拽调整顺序</span>}
          {isTrashView && <span style={{ color: 'var(--warning)' }}>已移入回收站</span>}
        </div>
      </div>

      {/* 列表项 */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {loading && documents.length === 0 ? (
          <div className="py-12 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
            加载中…
          </div>
        ) : documents.length === 0 ? (
          <div className="py-14 px-4 text-center space-y-2">
            <FileText className="w-7 h-7 mx-auto opacity-35" style={{ color: 'var(--text-muted)' }} />
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {searchQuery ? '没有找到匹配的文章' : isTrashView ? '回收站空空如也' : '还没有文章，点击左上角新建吧'}
            </p>
          </div>
        ) : (
          documents.map((doc) => {
            const active = doc.id === selectedId;
            return (
              <div
                key={doc.id}
                draggable={canDrag}
                onDragStart={() => setDraggingId(doc.id)}
                onDragOver={(e) => {
                  if (canDrag) e.preventDefault();
                }}
                onDrop={() => handleDropOn(doc.id)}
                onDragEnd={() => setDraggingId(null)}
                onClick={() => onSelect(doc.id)}
                className="group relative rounded-xl p-3 cursor-pointer transition-all border"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-strong)',
                        boxShadow: '0 2px 10px rgba(0,0,0,0.04)',
                        opacity: draggingId === doc.id ? 0.5 : 1,
                      }
                    : {
                        backgroundColor: 'transparent',
                        borderColor: 'transparent',
                        opacity: draggingId === doc.id ? 0.5 : 1,
                      }
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-[13.5px] font-medium leading-snug line-clamp-1 flex items-center gap-1.5">
                    {doc.status === 'done' && (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        title="已定稿"
                        style={{ backgroundColor: 'var(--accent)' }}
                      />
                    )}
                    {doc.status === 'revising' && (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        title="精修中"
                        style={{ backgroundColor: 'var(--warning)' }}
                      />
                    )}
                    <span className="truncate">{doc.title || '无标题文档'}</span>
                  </h3>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {!isTrashView ? (
                      <>
                        <button
                          type="button"
                          title={doc.isStarred ? '取消星标' : '设为星标'}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleStar(doc);
                          }}
                          className={`p-0.5 rounded cursor-pointer transition-opacity ${
                            doc.isStarred ? 'opacity-100' : 'opacity-0 group-hover:opacity-70 hover:opacity-100'
                          }`}
                          style={{ color: doc.isStarred ? '#d49a35' : 'var(--text-muted)' }}
                        >
                          <Star className="w-3.5 h-3.5" fill={doc.isStarred ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          type="button"
                          title="移入回收站"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTrash(doc.id);
                          }}
                          className="p-0.5 rounded cursor-pointer opacity-0 group-hover:opacity-70 hover:opacity-100"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          title="恢复文章"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRestore(doc.id);
                          }}
                          className="p-0.5 rounded cursor-pointer"
                          style={{ color: 'var(--accent)' }}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="彻底删除"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (window.confirm(`确定彻底删除「${doc.title}」吗？删除后无法恢复。`)) {
                              onDeleteForever(doc.id);
                            }
                          }}
                          className="p-0.5 rounded cursor-pointer"
                          style={{ color: 'var(--danger)' }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <p
                  className="text-[11.5px] leading-relaxed line-clamp-2 mt-1"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {doc.excerpt}
                </p>

                <div className="flex items-center justify-between gap-2 mt-2">
                  <div className="flex items-center gap-1 min-w-0 overflow-hidden">
                    {doc.tags.slice(0, 2).map((tag) => (
                      <span
                        key={tag}
                        className="px-1.5 py-0.2 rounded text-[10px] truncate"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--accent)',
                        }}
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                  <div
                    className="text-[10.5px] whitespace-nowrap shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {doc.wordCount} 字 · {formatRelativeTime(doc.updatedAt)}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
