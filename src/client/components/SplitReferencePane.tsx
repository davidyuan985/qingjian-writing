import React, { useEffect, useState } from 'react';
import { X, Compass, FileText, Search, ArrowDownToLine } from 'lucide-react';
import type { DocumentDto, DocumentSummaryDto, LoreCardDto } from '../../shared/types';
import { api } from '../lib/api';

interface SplitReferencePaneProps {
  documents: DocumentSummaryDto[];
  currentDocumentId: string | null;
  onInsertText: (text: string) => void;
  onClose: () => void;
}

export function SplitReferencePane({
  documents,
  currentDocumentId,
  onInsertText,
  onClose,
}: SplitReferencePaneProps) {
  const [tab, setTab] = useState<'lore' | 'doc'>('lore');
  const [loreCards, setLoreCards] = useState<LoreCardDto[]>([]);
  const [loreQuery, setLoreQuery] = useState('');
  const [refDocId, setRefDocId] = useState<string>('');
  const [refDoc, setRefDoc] = useState<DocumentDto | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);

  useEffect(() => {
    api.lore
      .listCards()
      .then(({ cards }) => setLoreCards(cards))
      .catch(() => setLoreCards([]));
  }, []);

  const otherDocs = documents.filter((d) => d.id !== currentDocumentId && !d.isTrashed);

  useEffect(() => {
    if (tab !== 'doc') return;
    if (!refDocId && otherDocs.length > 0) {
      setRefDocId(otherDocs[0].id);
      return;
    }
    if (!refDocId) {
      setRefDoc(null);
      return;
    }
    let cancelled = false;
    setLoadingDoc(true);
    api.documents
      .get(refDocId)
      .then(({ document }) => {
        if (!cancelled) setRefDoc(document);
      })
      .catch(() => {
        if (!cancelled) setRefDoc(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingDoc(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, refDocId]);

  const filteredLore = loreQuery.trim()
    ? loreCards.filter(
        (c) =>
          c.name.toLowerCase().includes(loreQuery.trim().toLowerCase()) ||
          c.summary.toLowerCase().includes(loreQuery.trim().toLowerCase()) ||
          c.content.toLowerCase().includes(loreQuery.trim().toLowerCase()) ||
          c.aliases.some((a) => a.toLowerCase().includes(loreQuery.trim().toLowerCase())),
      )
    : loreCards;

  return (
    <aside
      className="no-print w-[330px] shrink-0 h-full flex flex-col border-r"
      style={{
        backgroundColor: 'var(--bg-list)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div
        className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="inline-flex p-0.5 rounded-lg text-xs"
          style={{ backgroundColor: 'var(--bg-hover)' }}
        >
          <button
            type="button"
            onClick={() => setTab('lore')}
            className="px-2.5 py-1 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors"
            style={
              tab === 'lore'
                ? { backgroundColor: 'var(--bg-elevated)', color: 'var(--accent)', fontWeight: 550 }
                : { color: 'var(--text-secondary)' }
            }
          >
            <Compass className="w-3.5 h-3.5" /> 设定参考
          </button>
          <button
            type="button"
            onClick={() => setTab('doc')}
            className="px-2.5 py-1 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors"
            style={
              tab === 'doc'
                ? { backgroundColor: 'var(--bg-elevated)', color: 'var(--accent)', fontWeight: 550 }
                : { color: 'var(--text-secondary)' }
            }
          >
            <FileText className="w-3.5 h-3.5" /> 文章对照
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="关闭分屏对照"
          className="p-1 rounded-lg cursor-pointer hover:opacity-75"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {tab === 'lore' ? (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
            <div
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <Search className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={loreQuery}
                onChange={(e) => setLoreQuery(e.target.value)}
                placeholder="筛选设定卡…"
                className="flex-1 min-w-0 bg-transparent text-xs outline-none"
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {filteredLore.length === 0 ? (
              <div className="py-12 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                暂无设定卡片，前往左侧「设定讨论室」添加吧
              </div>
            ) : (
              filteredLore.map((card) => (
                <div
                  key={card.id}
                  className="p-3 rounded-xl border space-y-1.5"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold truncate">{card.name}</span>
                    <button
                      type="button"
                      title="引用插入文末"
                      onClick={() =>
                        onInsertText(
                          `${card.name}：${[card.summary, card.content].filter(Boolean).join(' ')}`,
                        )
                      }
                      className="p-1 rounded cursor-pointer hover:opacity-80 shrink-0"
                      style={{ color: 'var(--accent)' }}
                    >
                      <ArrowDownToLine className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {card.aliases.length > 0 && (
                    <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                      别名：{card.aliases.join(' / ')}
                    </div>
                  )}
                  {card.summary && (
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {card.summary}
                    </p>
                  )}
                  {card.content && (
                    <p
                      className="text-[11.5px] leading-relaxed whitespace-pre-wrap pt-1 border-t"
                      style={{ color: 'var(--text-primary)', borderColor: 'var(--border-subtle)' }}
                    >
                      {card.content}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
            <select
              value={refDocId}
              onChange={(e) => setRefDocId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg text-xs border outline-none cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              {otherDocs.length === 0 ? (
                <option value="">暂无其他文章</option>
              ) : (
                otherDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title || '无标题文档'} ({d.wordCount}字)
                  </option>
                ))
              )}
            </select>
          </div>
          <div className="flex-1 overflow-y-auto p-4 text-[13px] leading-relaxed">
            {loadingDoc ? (
              <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                加载中…
              </div>
            ) : !refDoc ? (
              <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                请选择一篇对照参考的文章
              </div>
            ) : (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold">{refDoc.title}</h3>
                {refDoc.summary && (
                  <div
                    className="p-2.5 rounded-lg text-xs leading-relaxed"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <strong>摘要：</strong>
                    {refDoc.summary}
                  </div>
                )}
                <div className="whitespace-pre-wrap" style={{ color: 'var(--text-secondary)' }}>
                  {refDoc.contentText || '（空白正文）'}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
