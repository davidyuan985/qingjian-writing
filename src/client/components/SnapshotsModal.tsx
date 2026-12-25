import React, { useEffect, useState } from 'react';
import { History, X, Plus, RotateCcw, Loader2, Clock } from 'lucide-react';
import type { DocumentDto, SnapshotDto, SnapshotSummaryDto } from '../../shared/types';
import { api } from '../lib/api';
import { formatFullDateTime } from '../lib/markdown';

interface SnapshotsModalProps {
  open: boolean;
  documentId: string | null;
  onClose: () => void;
  onRestored: (doc: DocumentDto) => void;
}

export function SnapshotsModal({ open, documentId, onClose, onRestored }: SnapshotsModalProps) {
  const [snapshots, setSnapshots] = useState<SnapshotSummaryDto[]>([]);
  const [selectedSnap, setSelectedSnap] = useState<SnapshotDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [creating, setCreating] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [label, setLabel] = useState('');

  const loadList = async (docId: string) => {
    setLoading(true);
    try {
      const { snapshots: list } = await api.documents.snapshots.list(docId);
      setSnapshots(list);
      if (list.length > 0) {
        await loadDetail(docId, list[0].id);
      } else {
        setSelectedSnap(null);
      }
    } finally {
      setLoading(false);
    }
  };

  const loadDetail = async (docId: string, snapId: string) => {
    setLoadingDetail(true);
    try {
      const { snapshot } = await api.documents.snapshots.get(docId, snapId);
      setSelectedSnap(snapshot);
    } finally {
      setLoadingDetail(false);
    }
  };

  useEffect(() => {
    if (open && documentId) {
      void loadList(documentId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, documentId]);

  if (!open || !documentId) return null;

  const handleCreate = async () => {
    setCreating(true);
    try {
      const { snapshot } = await api.documents.snapshots.create(
        documentId,
        label.trim() || '手动快照',
      );
      setLabel('');
      setSnapshots((prev) => [
        {
          id: snapshot.id,
          documentId: snapshot.documentId,
          title: snapshot.title,
          label: snapshot.label,
          wordCount: snapshot.wordCount,
          createdAt: snapshot.createdAt,
        },
        ...prev,
      ]);
      setSelectedSnap(snapshot);
    } finally {
      setCreating(false);
    }
  };

  const handleRestore = async () => {
    if (!selectedSnap) return;
    if (!window.confirm('恢复此快照后，系统会自动先为当前版本留存一份「恢复前备份」。确定继续吗？')) {
      return;
    }
    setRestoring(true);
    try {
      const { document } = await api.documents.snapshots.restore(documentId, selectedSnap.id);
      onRestored(document);
      onClose();
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(18, 28, 23, 0.42)', backdropFilter: 'blur(3px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-[780px] h-[540px] max-h-[85vh] rounded-2xl border flex flex-col overflow-hidden animate-fade-up"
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
          <div className="flex items-center gap-2 text-sm font-semibold">
            <History className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            历史快照与版本回溯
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

        <div className="flex-1 flex min-h-0">
          {/* 左侧时间线 */}
          <div
            className="w-[260px] shrink-0 border-r flex flex-col"
            style={{ backgroundColor: 'var(--bg-list)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="p-3 border-b space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="快照备注（可选，如：初稿）"
                className="w-full px-2.5 py-1.5 rounded-lg text-xs border outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                disabled={creating}
                onClick={() => void handleCreate()}
                className="w-full py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1 cursor-pointer disabled:opacity-55"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                保存当前版本快照
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {loading ? (
                <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  加载中…
                </div>
              ) : snapshots.length === 0 ? (
                <div className="py-10 px-3 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  暂无快照记录。每次大幅修改时系统也会自动帮你留存。
                </div>
              ) : (
                snapshots.map((snap) => {
                  const active = selectedSnap?.id === snap.id;
                  return (
                    <button
                      key={snap.id}
                      type="button"
                      onClick={() => void loadDetail(documentId, snap.id)}
                      className="w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer"
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--accent)',
                            }
                          : {
                              backgroundColor: 'transparent',
                              borderColor: 'transparent',
                            }
                      }
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="text-[11px] font-medium px-1.5 py-0.5 rounded"
                          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                        >
                          {snap.label}
                        </span>
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {snap.wordCount} 字
                        </span>
                      </div>
                      <div className="text-xs font-medium truncate mt-1.5">{snap.title}</div>
                      <div
                        className="text-[10.5px] flex items-center gap-1 mt-1"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Clock className="w-2.5 h-2.5" />
                        {formatFullDateTime(snap.createdAt)}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* 右侧正文预览 */}
          <div className="flex-1 flex flex-col min-w-0">
            {loadingDetail ? (
              <div className="flex-1 flex items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
                <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> 加载快照预览…
              </div>
            ) : !selectedSnap ? (
              <div className="flex-1 flex items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
                请在左侧选择一个快照查看内容
              </div>
            ) : (
              <>
                <div
                  className="px-5 py-3 border-b flex items-center justify-between gap-3"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="min-w-0">
                    <h4 className="text-sm font-semibold truncate">{selectedSnap.title}</h4>
                    <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {formatFullDateTime(selectedSnap.createdAt)} · {selectedSnap.wordCount} 字
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => void handleRestore()}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-55"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    恢复此版本
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto px-6 py-5 text-[14px] leading-relaxed whitespace-pre-wrap">
                  {selectedSnap.contentText || '（空白正文）'}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
