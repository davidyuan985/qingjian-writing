import React, { useState } from 'react';
import {
  Feather,
  FilePlus2,
  Files,
  Star,
  Trash2,
  FolderPlus,
  BookOpen,
  Tag,
  Settings,
  LogOut,
  Check,
  X,
  Pencil,
  Compass,
  HardDriveDownload,
  HardDriveUpload,
  Bookmark,
  Lightbulb,
  BarChart3,
} from 'lucide-react';
import type {
  NotebookCounts,
  NotebookDto,
  TagCount,
  ThemeId,
  UserDto,
} from '../../shared/types';

export type NavFilter =
  | { type: 'all' }
  | { type: 'starred' }
  | { type: 'trash' }
  | { type: 'lore' }
  | { type: 'threads' }
  | { type: 'insights' }
  | { type: 'notebook'; id: string }
  | { type: 'tag'; tag: string };

interface SidebarNavProps {
  user: UserDto;
  notebooks: NotebookDto[];
  counts: NotebookCounts;
  tags: TagCount[];
  activeFilter: NavFilter;
  theme: ThemeId;
  aiConfigured: boolean;
  onSelectFilter: (filter: NavFilter) => void;
  onCreateDocument: () => void;
  onCreateNotebook: (name: string, color: string) => Promise<void>;
  onRenameNotebook: (id: string, name: string) => Promise<void>;
  onDeleteNotebook: (id: string) => Promise<void>;
  onChangeTheme: (theme: ThemeId) => void;
  onOpenAiSettings: () => void;
  onOpenQuickNotes: () => void;
  onExportBackup: () => void;
  onImportBackup: (files: File[]) => void;
  onLogout: () => void;
}

const NOTEBOOK_COLORS = ['#2F7D65', '#4F7D9B', '#8E7AA8', '#B87A52', '#6B8E5C', '#9E6B7B'];

const THEMES: Array<{ id: ThemeId; label: string; swatch: string }> = [
  { id: 'mist', label: '晨雾白', swatch: '#FCFDFB' },
  { id: 'paper', label: '暖宣纸', swatch: '#F6EFE2' },
  { id: 'celadon', label: '青瓷绿', swatch: '#DCECE6' },
  { id: 'ink', label: '夜墨', swatch: '#1E2623' },
];

export function SidebarNav({
  user,
  notebooks,
  counts,
  tags,
  activeFilter,
  theme,
  aiConfigured,
  onSelectFilter,
  onCreateDocument,
  onCreateNotebook,
  onRenameNotebook,
  onDeleteNotebook,
  onChangeTheme,
  onOpenAiSettings,
  onOpenQuickNotes,
  onExportBackup,
  onImportBackup,
  onLogout,
}: SidebarNavProps) {
  const backupFileRef = React.useRef<HTMLInputElement>(null);
  const [creatingNb, setCreatingNb] = useState(false);
  const [newNbName, setNewNbName] = useState('');
  const [newNbColor, setNewNbColor] = useState(NOTEBOOK_COLORS[0]);
  const [editingNbId, setEditingNbId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const handleAddNotebook = async () => {
    const trimmed = newNbName.trim();
    if (!trimmed) return;
    await onCreateNotebook(trimmed, newNbColor);
    setNewNbName('');
    setCreatingNb(false);
  };

  const handleConfirmRename = async () => {
    if (!editingNbId) return;
    const trimmed = editingName.trim();
    if (trimmed) {
      await onRenameNotebook(editingNbId, trimmed);
    }
    setEditingNbId(null);
    setEditingName('');
  };

  const navItemStyle = (active: boolean): React.CSSProperties =>
    active
      ? { backgroundColor: 'var(--bg-active)', color: 'var(--accent)', fontWeight: 550 }
      : { color: 'var(--text-secondary)' };

  return (
    <aside
      className="no-print w-[204px] shrink-0 h-full flex flex-col border-r select-none"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* 品牌与新建 */}
      <div className="px-3.5 pt-4 pb-3">
        <div className="flex items-center gap-2 px-1 mb-3.5">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            <Feather className="w-3.5 h-3.5" />
          </div>
          <span className="font-semibold text-[15px] tracking-tight">清笺</span>
        </div>
        <button
          type="button"
          onClick={onCreateDocument}
          className="w-full py-2 px-3 rounded-xl text-sm font-medium flex items-center justify-center gap-1.5 transition-opacity hover:opacity-92 cursor-pointer"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
        >
          <FilePlus2 className="w-4 h-4" />
          新建文章
        </button>
      </div>

      {/* 中部可滚动菜单 */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-5">
        {/* 主视图 */}
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => onSelectFilter({ type: 'all' })}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer hover:opacity-90"
            style={navItemStyle(activeFilter.type === 'all')}
          >
            <span className="flex items-center gap-2">
              <Files className="w-3.5 h-3.5" /> 全部文章
            </span>
            <span className="text-[11px] opacity-70">{counts.all}</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectFilter({ type: 'starred' })}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer hover:opacity-90"
            style={navItemStyle(activeFilter.type === 'starred')}
          >
            <span className="flex items-center gap-2">
              <Star className="w-3.5 h-3.5" /> 星标收藏
            </span>
            <span className="text-[11px] opacity-70">{counts.starred}</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectFilter({ type: 'trash' })}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer hover:opacity-90"
            style={navItemStyle(activeFilter.type === 'trash')}
          >
            <span className="flex items-center gap-2">
              <Trash2 className="w-3.5 h-3.5" /> 回收站
            </span>
            <span className="text-[11px] opacity-70">{counts.trash}</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectFilter({ type: 'lore' })}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer hover:opacity-90"
            style={navItemStyle(activeFilter.type === 'lore')}
          >
            <span className="flex items-center gap-2">
              <Compass className="w-3.5 h-3.5" /> 设定讨论室
            </span>
          </button>
          <button
            type="button"
            onClick={() => onSelectFilter({ type: 'threads' })}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer hover:opacity-90"
            style={navItemStyle(activeFilter.type === 'threads')}
          >
            <span className="flex items-center gap-2">
              <Bookmark className="w-3.5 h-3.5" /> 伏笔清单
            </span>
          </button>
          <button
            type="button"
            onClick={() => onSelectFilter({ type: 'insights' })}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer hover:opacity-90"
            style={navItemStyle(activeFilter.type === 'insights')}
          >
            <span className="flex items-center gap-2">
              <BarChart3 className="w-3.5 h-3.5" /> 统计与文风
            </span>
          </button>
          <button
            type="button"
            onClick={onOpenQuickNotes}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer hover:opacity-90"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="flex items-center gap-2">
              <Lightbulb className="w-3.5 h-3.5" /> 闪念便签
            </span>
            <span className="text-[10px] opacity-55">^⇧I</span>
          </button>
        </div>

        {/* 笔记本 */}
        <div>
          <div className="flex items-center justify-between px-2.5 mb-1.5">
            <span className="text-[11px] font-medium tracking-wide" style={{ color: 'var(--text-muted)' }}>
              笔记本
            </span>
            <button
              type="button"
              onClick={() => setCreatingNb((v) => !v)}
              title="新建笔记本"
              className="p-0.5 rounded hover:opacity-80 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>

          {creatingNb && (
            <div
              className="p-2 mb-2 rounded-xl border space-y-2 animate-fade-up"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <input
                autoFocus
                type="text"
                value={newNbName}
                onChange={(e) => setNewNbName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleAddNotebook();
                  if (e.key === 'Escape') setCreatingNb(false);
                }}
                placeholder="笔记本名称…"
                className="w-full px-2 py-1 text-xs rounded-lg border outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1">
                  {NOTEBOOK_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewNbColor(c)}
                      className="w-3.5 h-3.5 rounded-full cursor-pointer transition-transform"
                      style={{
                        backgroundColor: c,
                        transform: newNbColor === c ? 'scale(1.25)' : 'scale(1)',
                        outline: newNbColor === c ? '2px solid var(--border-strong)' : 'none',
                      }}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCreatingNb(false)}
                    className="p-1 rounded cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAddNotebook()}
                    className="p-1 rounded cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                  >
                    <Check className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-0.5">
            {notebooks.map((nb) => {
              const active = activeFilter.type === 'notebook' && activeFilter.id === nb.id;
              if (editingNbId === nb.id) {
                return (
                  <div key={nb.id} className="flex items-center gap-1 px-1.5 py-1">
                    <input
                      autoFocus
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleConfirmRename();
                        if (e.key === 'Escape') setEditingNbId(null);
                      }}
                      className="flex-1 min-w-0 px-2 py-0.5 text-xs rounded border outline-none"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => void handleConfirmRename()}
                      className="p-0.5 cursor-pointer"
                      style={{ color: 'var(--accent)' }}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              }
              return (
                <div
                  key={nb.id}
                  className="group flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer"
                  style={navItemStyle(active)}
                  onClick={() => onSelectFilter({ type: 'notebook', id: nb.id })}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: nb.color }}
                    />
                    <span className="truncate">{nb.name}</span>
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title="重命名"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingNbId(nb.id);
                        setEditingName(nb.name);
                      }}
                      className="opacity-0 group-hover:opacity-75 hover:opacity-100 p-0.5 rounded cursor-pointer"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                    </button>
                    <button
                      type="button"
                      title="删除笔记本"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`确定删除笔记本「${nb.name}」吗？其中的文章将保留为未分类。`)) {
                          void onDeleteNotebook(nb.id);
                        }
                      }}
                      className="opacity-0 group-hover:opacity-75 hover:opacity-100 p-0.5 rounded cursor-pointer"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                    <span className="text-[11px] opacity-65 ml-0.5">{nb.documentCount}</span>
                  </div>
                </div>
              );
            })}

            {notebooks.length === 0 && (
              <div className="px-2.5 py-2 text-xs flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                <BookOpen className="w-3.5 h-3.5" /> 暂无笔记本
              </div>
            )}
          </div>
        </div>

        {/* 标签 */}
        {tags.length > 0 && (
          <div>
            <div className="px-2.5 mb-1.5 text-[11px] font-medium tracking-wide" style={{ color: 'var(--text-muted)' }}>
              标签
            </div>
            <div className="flex flex-wrap gap-1.5 px-2">
              {tags.slice(0, 18).map((item) => {
                const active = activeFilter.type === 'tag' && activeFilter.tag === item.tag;
                return (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => onSelectFilter({ type: 'tag', tag: item.tag })}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] transition-colors cursor-pointer"
                    style={
                      active
                        ? { backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }
                        : {
                            backgroundColor: 'var(--bg-hover)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    <Tag className="w-2.5 h-2.5" />
                    {item.tag}
                    <span className="opacity-70">{item.count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 底部主题、设置与账号 */}
      <div
        className="px-3 py-3 border-t space-y-2.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {/* 护眼主题快捷切换 */}
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            纸面主题
          </span>
          <div className="flex items-center gap-1.5">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                title={t.label}
                onClick={() => onChangeTheme(t.id)}
                className="w-4 h-4 rounded-full cursor-pointer transition-transform border"
                style={{
                  backgroundColor: t.swatch,
                  borderColor: theme === t.id ? 'var(--accent)' : 'var(--border-strong)',
                  transform: theme === t.id ? 'scale(1.18)' : 'scale(1)',
                  boxShadow: theme === t.id ? '0 0 0 2px var(--accent-soft)' : 'none',
                }}
              />
            ))}
          </div>
        </div>

        {/* 本地备份导入导出 */}
        <input
          ref={backupFileRef}
          type="file"
          multiple
          accept=".docx,.json,.md,.markdown,.txt,.html,.htm,.csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/json,text/markdown,text/plain,text/html"
          className="hidden"
          onChange={(e) => {
            const files = e.target.files ? Array.from(e.target.files) : [];
            if (files.length > 0) onImportBackup(files);
            e.target.value = '';
          }}
        />
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => backupFileRef.current?.click()}
            title="支持批量导入 .docx、.json 备份、.md、.txt、.html、.csv"
            className="flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] border cursor-pointer transition-colors hover:opacity-85"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <HardDriveUpload className="w-3 h-3" /> 本地导入
          </button>
          <button
            type="button"
            onClick={onExportBackup}
            title="导出全部文章与设定为本地 JSON 备份"
            className="flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] border cursor-pointer transition-colors hover:opacity-85"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <HardDriveDownload className="w-3 h-3" /> 本地备份
          </button>
        </div>

        {/* AI 设置入口 */}
        <button
          type="button"
          onClick={onOpenAiSettings}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[12.5px] transition-colors cursor-pointer hover:opacity-90"
          style={{
            backgroundColor: aiConfigured ? 'var(--bg-hover)' : 'var(--accent-soft)',
            color: aiConfigured ? 'var(--text-primary)' : 'var(--accent)',
          }}
        >
          <span className="flex items-center gap-2">
            <Settings className="w-3.5 h-3.5" />
            AI 模型设置
          </span>
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: aiConfigured ? 'var(--accent)' : 'var(--warning)' }}
          />
        </button>

        {/* 用户信息 */}
        <div className="flex items-center justify-between px-1.5 pt-0.5">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              {user.username.slice(0, 1).toUpperCase()}
            </div>
            <span className="text-xs truncate font-medium" style={{ color: 'var(--text-secondary)' }}>
              {user.username}
            </span>
          </div>
          <button
            type="button"
            onClick={onLogout}
            title="退出登录"
            className="p-1 rounded-md transition-colors cursor-pointer hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
}
