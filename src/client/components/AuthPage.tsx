import React, { useState } from 'react';
import { Feather, Loader2, Sparkles, ShieldCheck, Cloud } from 'lucide-react';
import type { UserDto } from '../../shared/types';
import { api } from '../lib/api';

interface AuthPageProps {
  onSuccess: (user: UserDto) => void;
}

export function AuthPage({ onSuccess }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const { user } = await api.auth.login(identifier.trim(), password);
        onSuccess(user);
      } else {
        const { user } = await api.auth.register(username.trim(), email.trim(), password);
        onSuccess(user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-6 relative overflow-hidden"
      style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}
    >
      {/* 柔和的背景光晕 */}
      <div
        className="pointer-events-none absolute -top-32 -left-32 w-96 h-96 rounded-full opacity-40 blur-3xl"
        style={{ background: 'var(--accent-soft)' }}
      />
      <div
        className="pointer-events-none absolute -bottom-40 -right-24 w-[28rem] h-[28rem] rounded-full opacity-35 blur-3xl"
        style={{ background: 'var(--selection-bg)' }}
      />

      <div className="relative z-10 w-full max-w-[420px]">
        <div className="text-center mb-8">
          <div
            className="inline-flex items-center justify-center w-12 h-12 rounded-2xl mb-4"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-text)',
              boxShadow: '0 8px 24px rgba(47, 125, 101, 0.22)',
            }}
          >
            <Feather className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">清笺 · QingJian</h1>
          <p className="text-sm mt-1.5" style={{ color: 'var(--text-secondary)' }}>
            落笔澄明纸面，与克制温柔的 AI 同行写作
          </p>
        </div>

        <div
          className="rounded-2xl p-7 border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            boxShadow: 'var(--shadow-soft)',
          }}
        >
          <div
            className="grid grid-cols-2 p-1 rounded-xl mb-6"
            style={{ backgroundColor: 'var(--bg-sidebar)' }}
          >
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className="py-2 text-sm font-medium rounded-lg transition-all cursor-pointer"
              style={
                mode === 'login'
                  ? {
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--text-primary)',
                      boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
                    }
                  : { color: 'var(--text-secondary)' }
              }
            >
              登录账号
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className="py-2 text-sm font-medium rounded-lg transition-all cursor-pointer"
              style={
                mode === 'register'
                  ? {
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--text-primary)',
                      boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
                    }
                  : { color: 'var(--text-secondary)' }
              }
            >
              创建新账号
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'login' ? (
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  邮箱或用户名
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="请输入邮箱或用户名"
                  autoComplete="username"
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm border outline-none transition-colors"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                    昵称 / 用户名
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={32}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="例如：林间客"
                    autoComplete="username"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm border outline-none transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                    邮箱地址
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    autoComplete="email"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm border outline-none transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                密码
              </label>
              <input
                type="password"
                required
                minLength={mode === 'register' ? 6 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? '至少 6 位字符' : '请输入密码'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                className="w-full px-3.5 py-2.5 rounded-xl text-sm border outline-none transition-colors"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {error && (
              <div
                className="px-3.5 py-2.5 rounded-xl text-xs leading-relaxed"
                style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-xl text-sm font-medium flex items-center justify-center gap-2 transition-opacity cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === 'login' ? '进入写作空间' : '注册并开始写作'}
            </button>
          </form>
        </div>

        <div
          className="flex items-center justify-center gap-5 mt-6 text-xs"
          style={{ color: 'var(--text-muted)' }}
        >
          <span className="inline-flex items-center gap-1">
            <Cloud className="w-3.5 h-3.5" /> 多用户云端隔离
          </span>
          <span className="inline-flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5" /> OpenAI 兼容协议
          </span>
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" /> 密钥加密存储
          </span>
        </div>
      </div>
    </div>
  );
}
