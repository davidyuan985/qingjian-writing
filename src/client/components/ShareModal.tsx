import React, { useEffect, useState } from 'react';
import { Share2, X, Copy, Check, Trash2, Lock, Plus } from 'lucide-react';
import type { ShareLinkDto } from '../../shared/types';
import { api } from '../lib/api';

interface ShareModalProps {
  open: boolean;
  documentId: string | null;
  documentTitle: string;
  onClose: () => void;
  onToast: (text: string, type?: 'info' | 'error') => void;
}

export function ShareModal({ open, documentId, documentTitle, onClose, onToast }: ShareModalProps) {
  const [shares, setShares] = useState<ShareLinkDto[]>([]);
  const [password, setPassword] = useState('');
  const [expiresDays, setExpiresDays] = useState('7');
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !documentId) return;
    api.delivery
      .listShares(documentId)
      .then(({ shares: list }) => setShares(list))
      .catch(() => setShares([]));
  }, [open, documentId]);

  if (!open || !documentId) return null;

  const buildShareUrl = (token: string) => {
    const base = window.location.pathname.startsWith('/write') ? '/write' : '';
    return `${window.location.origin}${base}/?share=${encodeURIComponent(token)}`;
  };

  const handleCreate = async () => {
    setCreating(true);
    try {
      const { share } = await api.delivery.createShare(documentId, {
        password: password.trim() || undefined,
        expiresDays: Number(expiresDays) || 0,
      });
      setShares((prev) => [share, ...prev]);
      setPassword('');
      onToast('已生成只读分享链接');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '生成分享链接失败', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async (share: ShareLinkDto) => {
    try {
      await navigator.clipboard.writeText(buildShareUrl(share.token));
      setCopiedId(share.id);
      setTimeout(() => setCopiedId(null), 1500);
      onToast('已复制分享链接');
    } catch {
      onToast('复制失败，请手动复制', 'error');
    }
  };

  const handleRevoke = async (id: string) => {
    await api.delivery.deleteShare(id);
    setShares((prev) => prev.filter((s) => s.id !== id));
    onToast('已撤销分享链接');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(18, 28, 23, 0.42)', backdropFilter: 'blur(3px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-[500px] rounded-2xl border overflow-hidden animate-fade-up"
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
            <Share2 className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            分享《{documentTitle || '无标题文档'}》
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

        <div className="p-5 space-y-4">
          <div className="p-3.5 rounded-xl border space-y-3" style={{ backgroundColor: 'var(--bg-list)', borderColor: 'var(--border-subtle)' }}>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                  访问密码（可选）
                </label>
                <input
                  type="text"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="留空则公开只读"
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs border outline-none"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                />
              </div>
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                  有效期
                </label>
                <select
                  value={expiresDays}
                  onChange={(e) => setExpiresDays(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs border outline-none cursor-pointer"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  <option value="1">1 天</option>
                  <option value="7">7 天</option>
                  <option value="30">30 天</option>
                  <option value="0">永久有效</option>
                </select>
              </div>
            </div>
            <button
              type="button"
              disabled={creating}
              onClick={() => void handleCreate()}
              className="w-full py-2 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              <Plus className="w-3.5 h-3.5" /> 生成只读分享链接
            </button>
          </div>

          <div className="space-y-2 max-h-[240px] overflow-y-auto">
            {shares.length === 0 ? (
              <div className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                暂无生效中的分享链接
              </div>
            ) : (
              shares.map((s) => (
                <div
                  key={s.id}
                  className="p-3 rounded-xl border flex items-center justify-between gap-2"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-mono truncate">{buildShareUrl(s.token)}</div>
                    <div className="text-[10.5px] flex items-center gap-2" style={{ color: 'var(--text-muted)' }}>
                      {s.hasPassword && (
                        <span className="inline-flex items-center gap-0.5" style={{ color: 'var(--warning)' }}>
                          <Lock className="w-2.5 h-2.5" /> 需密码
                        </span>
                      )}
                      <span>
                        {s.expiresAt ? `至 ${s.expiresAt.slice(0, 10)}` : '永久有效'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopy(s)}
                      className="px-2 py-1 rounded-lg text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      {copiedId === s.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      复制
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRevoke(s.id)}
                      className="p-1.5 rounded-lg cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                      title="撤销链接"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
