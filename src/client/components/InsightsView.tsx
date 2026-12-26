import React, { useEffect, useState } from 'react';
import { BarChart3, Flame, Plus, Sparkles, Trash2, Check } from 'lucide-react';
import type { StyleSampleDto, WritingStatsDto } from '../../shared/types';
import { api } from '../lib/api';
import { analyzeLocalStyle } from '../lib/styleAudit';

interface InsightsViewProps {
  currentText: string;
  currentTitle: string;
  onApplyStylePrompt: (prompt: string) => void;
  onToast: (text: string, type?: 'info' | 'error') => void;
}

export function InsightsView({
  currentText,
  currentTitle,
  onApplyStylePrompt,
  onToast,
}: InsightsViewProps) {
  const [stats, setStats] = useState<WritingStatsDto | null>(null);
  const [goalInput, setGoalInput] = useState('1000');
  const [styles, setStyles] = useState<StyleSampleDto[]>([]);
  const [styleName, setStyleName] = useState('');
  const [styleDesc, setStyleDesc] = useState('');
  const [styleExcerpt, setStyleExcerpt] = useState('');

  useEffect(() => {
    api.workspace
      .getStats()
      .then((s) => {
        setStats(s);
        setGoalInput(String(s.dailyGoal));
      })
      .catch(() => setStats(null));
    api.workspace
      .listStyles()
      .then(({ styles: list }) => setStyles(list))
      .catch(() => setStyles([]));
  }, []);

  const report = analyzeLocalStyle(currentText);

  const handleSaveGoal = async () => {
    const val = Math.max(100, Math.min(20000, Number(goalInput) || 1000));
    const { dailyGoal } = await api.workspace.updateGoal(val);
    setStats((prev) => (prev ? { ...prev, dailyGoal } : prev));
    setGoalInput(String(dailyGoal));
    onToast(`每日写作微目标已更新为 ${dailyGoal} 字`);
  };

  const handleAddStyle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!styleName.trim() || !styleExcerpt.trim()) return;
    try {
      const { style } = await api.workspace.createStyle({
        name: styleName.trim(),
        description: styleDesc.trim(),
        excerpt: styleExcerpt.trim(),
      });
      setStyles((prev) => [style, ...prev]);
      setStyleName('');
      setStyleDesc('');
      setStyleExcerpt('');
      onToast(`已收藏文风样张「${style.name}」`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存样张失败', 'error');
    }
  };

  const handleDeleteStyle = async (id: string) => {
    await api.workspace.deleteStyle(id);
    setStyles((prev) => prev.filter((s) => s.id !== id));
  };

  const heatColor = (words: number) => {
    if (words <= 0) return 'var(--bg-hover)';
    if (words < 200) return 'var(--accent-soft)';
    if (words < 600) return '#9bcab7';
    if (words < 1200) return '#56a388';
    return 'var(--accent)';
  };

  const progress = stats
    ? Math.min(100, Math.round((stats.todayWords / Math.max(1, stats.dailyGoal)) * 100))
    : 0;

  return (
    <div
      className="flex-1 min-w-0 h-full overflow-y-auto px-6 sm:px-10 py-8"
      style={{ backgroundColor: 'var(--bg-surface)' }}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="text-lg font-semibold flex items-center gap-2">
            <BarChart3 className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            写作统计 · 本地体检 · 文风样张
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            轻量记录每日节奏，零 Token 体检行文套话，并维护你的个人文风样张库
          </p>
        </div>

        {/* 热力图与每日微目标 */}
        <section
          className="p-5 rounded-2xl border space-y-4"
          style={{ backgroundColor: 'var(--bg-list)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  今日新增
                </div>
                <div className="text-xl font-semibold">
                  {stats?.todayWords ?? 0} <span className="text-xs font-normal">字</span>
                </div>
              </div>
              <div className="w-px h-8" style={{ backgroundColor: 'var(--border-subtle)' }} />
              <div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  连续创作
                </div>
                <div className="text-xl font-semibold flex items-center gap-1">
                  <Flame className="w-4 h-4" style={{ color: '#d48d3b' }} />
                  {stats?.streakDays ?? 0} <span className="text-xs font-normal">天</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span style={{ color: 'var(--text-secondary)' }}>每日目标</span>
              <input
                type="number"
                min={100}
                max={20000}
                step={100}
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
                className="w-20 px-2 py-1 rounded-lg border text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              />
              <button
                type="button"
                onClick={() => void handleSaveGoal()}
                className="px-2.5 py-1 rounded-lg text-xs cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                保存
              </button>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
              <span>今日进度 {progress}%</span>
              <span>
                {stats?.todayWords ?? 0} / {stats?.dailyGoal ?? 1000} 字
              </span>
            </div>
            <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-hover)' }}>
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${progress}%`, backgroundColor: 'var(--accent)' }}
              />
            </div>
          </div>

          <div>
            <div className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>
              近 12 周写作热力图
            </div>
            <div className="grid grid-flow-col grid-rows-7 gap-1 overflow-x-auto pb-1">
              {(stats?.days ?? []).map((d) => (
                <div
                  key={d.date}
                  title={`${d.date}：+${d.words} 字`}
                  className="w-3.5 h-3.5 rounded-[3px] shrink-0"
                  style={{ backgroundColor: heatColor(d.words) }}
                />
              ))}
            </div>
          </div>
        </section>

        {/* 纯本地 AI 味与节奏体检 */}
        <section
          className="p-5 rounded-2xl border space-y-3"
          style={{ backgroundColor: 'var(--bg-list)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              本地文风体检（当前：《{currentTitle || '未打开文章'}》）
            </h2>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              共 {report.sentenceCount} 句 · 平均句长 {report.avgSentenceLen} 字 · 零 Token 消耗
            </span>
          </div>

          {!currentText.trim() ? (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              先在编辑器中打开或写下一篇文章，即可即时查看套话、长句与重复词提示。
            </p>
          ) : report.issues.length === 0 ? (
            <div
              className="p-3 rounded-xl text-xs flex items-center gap-2"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Check className="w-4 h-4" />
              行文清爽自然，未发现明显套话、超长难句或高频重复词。
            </div>
          ) : (
            <div className="space-y-2.5">
              {report.issues.map((issue) => (
                <div
                  key={issue.category}
                  className="p-3 rounded-xl border space-y-1.5"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span>{issue.label}</span>
                    <span style={{ color: 'var(--warning)' }}>{issue.count} 处</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {issue.examples.map((ex, i) => (
                      <span
                        key={i}
                        className="px-2 py-0.5 rounded-md text-[11px]"
                        style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
                      >
                        {ex}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 个人文风样张库 */}
        <section
          className="p-5 rounded-2xl border space-y-4"
          style={{ backgroundColor: 'var(--bg-list)', borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              个人文风样张库（去 AI 味）
            </h2>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              贴入你最满意的代表作片段，点击「套用到 AI 默认风格」即可让改写与续写贴近你的笔触
            </p>
          </div>

          <form onSubmit={handleAddStyle} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={styleName}
                onChange={(e) => setStyleName(e.target.value)}
                placeholder="文风名称（如：清冷白描 / 温润随笔）"
                className="px-3 py-2 rounded-xl text-xs border outline-none"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              />
              <input
                type="text"
                value={styleDesc}
                onChange={(e) => setStyleDesc(e.target.value)}
                placeholder="一句话特点（如：短句为主，少形容词，多留白）"
                className="px-3 py-2 rounded-xl text-xs border outline-none"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              />
            </div>
            <textarea
              rows={3}
              value={styleExcerpt}
              onChange={(e) => setStyleExcerpt(e.target.value)}
              placeholder="粘贴 1～2 段你最喜欢的文字样张…"
              className="w-full px-3 py-2 rounded-xl text-xs border outline-none resize-none leading-relaxed"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!styleName.trim() || !styleExcerpt.trim()}
                className="px-3.5 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                <Plus className="w-3.5 h-3.5" /> 收藏文风样张
              </button>
            </div>
          </form>

          {styles.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {styles.map((s) => (
                <div
                  key={s.id}
                  className="p-3.5 rounded-xl border space-y-2"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-semibold">{s.name}</div>
                      {s.description && (
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {s.description}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteStyle(s.id)}
                      className="p-1 cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-xs leading-relaxed line-clamp-3" style={{ color: 'var(--text-secondary)' }}>
                    {s.excerpt}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      onApplyStylePrompt(
                        `请模仿以下个人文风样张的句式节奏、用词克制度与留白感${
                          s.description ? `（特点：${s.description}）` : ''
                        }：\n「${s.excerpt.slice(0, 600)}」`,
                      )
                    }
                    className="w-full py-1.5 rounded-lg text-[11.5px] font-medium cursor-pointer"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    套用到 AI 写作风格
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
