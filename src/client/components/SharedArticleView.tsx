import React, { useEffect, useState } from 'react';
import { Feather, Lock, Loader2 } from 'lucide-react';

interface SharedArticleViewProps {
  token: string;
}

export function SharedArticleView({ token }: SharedArticleViewProps) {
  const [loading, setLoading] = useState(true);
  const [requiresPassword, setRequiresPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [article, setArticle] = useState<{
    title: string;
    contentHtml: string;
    wordCount: number;
    updatedAt: string;
  } | null>(null);

  const load = async (pwd?: string) => {
    setLoading(true);
    setError('');
    try {
      const base = window.location.pathname.startsWith('/write') ? '/write' : '';
      const qs = pwd ? `?password=${encodeURIComponent(pwd)}` : '';
      const res = await fetch(`${base}/api/delivery/public/share/${encodeURIComponent(token)}${qs}`);
      const data = await res.json();
      if (res.status === 401 && data.requiresPassword) {
        setRequiresPassword(true);
        if (pwd) setError(data.error || '访问密码不正确');
        return;
      }
      if (!res.ok) {
        setError(data.error || '无法打开分享文章');
        return;
      }
      setRequiresPassword(false);
      setArticle(data);
    } catch {
      setError('网络异常，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (loading && !requiresPassword) {
    return (
      <div className="min-h-screen flex items-center justify-center gap-2 text-sm" style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-muted)' }}>
        <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--accent)' }} />
        正在打开清笺分享…
      </div>
    );
  }

  if (requiresPassword) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6" style={{ backgroundColor: 'var(--bg-app)' }}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void load(password);
          }}
          className="w-full max-w-[360px] p-6 rounded-2xl border space-y-4 text-center"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', boxShadow: 'var(--shadow-soft)' }}
        >
          <div className="w-10 h-10 rounded-xl mx-auto flex items-center justify-center" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold">需要访问密码</h1>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>作者为这篇分享文章设置了访问密码</p>
          </div>
          <input
            autoFocus
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="请输入密码"
            className="w-full px-3.5 py-2 rounded-xl text-sm border outline-none"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          />
          {error && <div className="text-xs" style={{ color: 'var(--danger)' }}>{error}</div>}
          <button type="submit" className="w-full py-2 rounded-xl text-sm font-medium cursor-pointer" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}>
            查看文章
          </button>
        </form>
      </div>
    );
  }

  if (error || !article) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-center" style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-secondary)' }}>
        <div>
          <p className="text-sm font-medium">{error || '文章不存在'}</p>
          <a href="./" className="inline-block mt-4 text-xs underline" style={{ color: 'var(--accent)' }}>
            返回清笺首页
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen py-12 px-5" style={{ backgroundColor: 'var(--bg-app)' }}>
      <article
        className="max-w-[760px] mx-auto px-8 sm:px-14 py-12 rounded-2xl border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', boxShadow: 'var(--shadow-soft)' }}
      >
        <div className="flex items-center gap-2 text-xs mb-6" style={{ color: 'var(--text-muted)' }}>
          <Feather className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          <span>清笺只读分享</span>
          <span>·</span>
          <span>{article.wordCount} 字</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold mb-6 leading-snug">{article.title}</h1>
        <div
          className="qingjian-editor"
          style={{ minHeight: 'auto', fontSize: '16px', lineHeight: 1.85 }}
          dangerouslySetInnerHTML={{ __html: article.contentHtml }}
        />
      </article>
    </div>
  );
}
