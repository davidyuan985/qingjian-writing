import React, { useEffect, useImperativeHandle, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Typography from '@tiptap/extension-typography';
import Highlight from '@tiptap/extension-highlight';
import {
  PanelLeft,
  Sparkles,
  History,
  Maximize2,
  Minimize2,
  Plus,
  X,
  Star,
  Check,
  Loader2,
  BookOpen,
  RotateCcw,
  ShieldCheck,
  ChevronDown,
  ChevronRight,
  Columns2,
  Share2,
} from 'lucide-react';
import type {
  DocumentDto,
  DocumentStatus,
  FontFamilyId,
  NotebookDto,
} from '../../shared/types';
import {
  countChars,
  countWords,
  estimateReadingMinutes,
  extractPlainText,
} from '../../shared/textStats';
import { OutlinePopover } from './OutlinePopover';
import { ExportMenu } from './ExportMenu';
import { SelectionAiBubble } from './SelectionAiBubble';
import { SlashCommandMenu } from './SlashCommandMenu';

export type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'error';

export interface EditorCanvasHandle {
  insertAtEnd: (text: string) => void;
  getCurrentDraft: () => { title: string; contentHtml: string; contentText: string };
}

interface EditorCanvasProps {
  document: DocumentDto | null;
  notebooks: NotebookDto[];
  saveStatus: SaveStatus;
  focusMode: boolean;
  sidebarVisible: boolean;
  splitOpen: boolean;
  companionOpen: boolean;
  fontFamily: FontFamilyId;
  fontSize: number;
  lineHeight: number;
  continueTriggerSeq: number;
  onToggleSidebar: () => void;
  onToggleSplit: () => void;
  onToggleFocusMode: () => void;
  onToggleCompanion: () => void;
  onToggleFontFamily: () => void;
  onOpenSnapshots: () => void;
  onOpenShare: () => void;
  onOpenConsistencyCheck: () => void;
  onOpenAiSettings: () => void;
  onDraftChange: (docId: string, draft: { title: string; contentHtml: string; tags: string[] }) => void;
  onUpdateChapterMeta: (
    docId: string,
    patch: { summary?: string; chapterGoal?: string; status?: DocumentStatus },
  ) => void;
  onGenerateSummary: (docId: string, title: string, text: string) => Promise<string | null>;
  onChangeNotebook: (docId: string, notebookId: string | null) => void;
  onToggleStar: (docId: string, nextStar: boolean) => void;
  onRestoreTrashed: (docId: string) => void;
  onImportMarkdown: (title: string, markdown: string) => void;
  onCreateDocument: () => void;
}

export const EditorCanvas = React.forwardRef<EditorCanvasHandle, EditorCanvasProps>(
  function EditorCanvas(
    {
      document,
      notebooks,
      saveStatus,
      focusMode,
      sidebarVisible,
      splitOpen,
      companionOpen,
      fontFamily,
      fontSize,
      lineHeight,
      continueTriggerSeq,
      onToggleSidebar,
      onToggleSplit,
      onToggleFocusMode,
      onToggleCompanion,
      onToggleFontFamily,
      onOpenSnapshots,
      onOpenShare,
      onOpenConsistencyCheck,
      onOpenAiSettings,
      onDraftChange,
      onUpdateChapterMeta,
      onGenerateSummary,
      onChangeNotebook,
      onToggleStar,
      onRestoreTrashed,
      onImportMarkdown,
      onCreateDocument,
    },
    ref,
  ) {
    const [title, setTitle] = useState(document?.title ?? '');
    const [tags, setTags] = useState<string[]>(document?.tags ?? []);
    const [tagInput, setTagInput] = useState('');
    const [addingTag, setAddingTag] = useState(false);
    const [liveHtml, setLiveHtml] = useState(document?.contentHtml ?? '');
    const [liveText, setLiveText] = useState(document?.contentText ?? '');
    const [metaExpanded, setMetaExpanded] = useState(false);
    const [summaryText, setSummaryText] = useState(document?.summary ?? '');
    const [goalText, setGoalText] = useState(document?.chapterGoal ?? '');
    const [docStatus, setDocStatus] = useState<DocumentStatus>(document?.status ?? 'draft');
    const [summarizing, setSummarizing] = useState(false);

    const docIdRef = React.useRef<string | null>(document?.id ?? null);
    const titleRef = React.useRef(title);
    const tagsRef = React.useRef(tags);
    const htmlRef = React.useRef(liveHtml);
    const textRef = React.useRef(liveText);
    const suppressingUpdateRef = React.useRef(false);

    titleRef.current = title;
    tagsRef.current = tags;
    htmlRef.current = liveHtml;
    textRef.current = liveText;

    const editor = useEditor({
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
        }),
        Placeholder.configure({
          placeholder: '开始写点什么吧… 输入 / 呼出排版与 AI 命令，或按 Ctrl+J 智能续写',
        }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Typography,
        Highlight,
      ],
      content: document?.contentHtml ?? '',
      editable: Boolean(document && !document.isTrashed),
      editorProps: {
        attributes: {
          class: `qingjian-editor ${fontFamily === 'serif' ? 'editor-font-serif' : 'editor-font-sans'}`,
          style: `font-size: ${fontSize}px; line-height: ${lineHeight};`,
        },
      },
      onUpdate: ({ editor: ed }) => {
        if (suppressingUpdateRef.current || !docIdRef.current) return;
        const html = ed.getHTML();
        const plain = ed.getText({ blockSeparator: '\n' });
        setLiveHtml(html);
        setLiveText(plain);
        htmlRef.current = html;
        textRef.current = plain;
        onDraftChange(docIdRef.current, {
          title: titleRef.current,
          contentHtml: html,
          tags: tagsRef.current,
        });
      },
    });

    // 同步编辑器字体和排版样式
    useEffect(() => {
      if (!editor) return;
      editor.setOptions({
        editorProps: {
          attributes: {
            class: `qingjian-editor ${fontFamily === 'serif' ? 'editor-font-serif' : 'editor-font-sans'}`,
            style: `font-size: ${fontSize}px; line-height: ${lineHeight};`,
          },
        },
      });
    }, [editor, fontFamily, fontSize, lineHeight]);

    // 切换文档或从快照恢复时同步内容
    useEffect(() => {
      const nextId = document?.id ?? null;
      const nextHtml = document?.contentHtml ?? '';
      const nextTitle = document?.title ?? '';
      const nextTags = document?.tags ?? [];

      docIdRef.current = nextId;
      setTitle(nextTitle);
      setTags(nextTags);
      setLiveHtml(nextHtml);
      setLiveText(document?.contentText ?? extractPlainText(nextHtml));
      setSummaryText(document?.summary ?? '');
      setGoalText(document?.chapterGoal ?? '');
      setDocStatus(document?.status ?? 'draft');
      setAddingTag(false);
      setTagInput('');

      if (!editor) return;
      editor.setEditable(Boolean(document && !document.isTrashed));

      if (editor.getHTML() !== nextHtml) {
        suppressingUpdateRef.current = true;
        editor.commands.setContent(nextHtml, false);
        suppressingUpdateRef.current = false;
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [document?.id, document?.contentHtml, document?.updatedAt, document?.isTrashed, editor]);

    useImperativeHandle(ref, () => ({
      insertAtEnd: (rawText: string) => {
        if (!editor || !docIdRef.current) return;
        const blocks = rawText
          .trim()
          .split(/\n{2,}/)
          .filter((b) => b.trim())
          .map((block) => ({
            type: 'paragraph',
            content: [{ type: 'text', text: block.trim() }],
          }));
        if (blocks.length === 0) return;
        editor.chain().focus('end').insertContent(blocks).run();
      },
      getCurrentDraft: () => ({
        title: titleRef.current,
        contentHtml: htmlRef.current,
        contentText: textRef.current,
      }),
    }));

    const handleTitleChange = (nextTitle: string) => {
      setTitle(nextTitle);
      titleRef.current = nextTitle;
      if (document) {
        onDraftChange(document.id, {
          title: nextTitle,
          contentHtml: htmlRef.current,
          tags: tagsRef.current,
        });
      }
    };

    const handleAddTag = () => {
      const cleaned = tagInput.trim().slice(0, 24);
      setTagInput('');
      setAddingTag(false);
      if (!cleaned || !document) return;
      if (tags.some((t) => t.toLowerCase() === cleaned.toLowerCase())) return;
      const nextTags = [...tags, cleaned].slice(0, 12);
      setTags(nextTags);
      tagsRef.current = nextTags;
      onDraftChange(document.id, {
        title: titleRef.current,
        contentHtml: htmlRef.current,
        tags: nextTags,
      });
    };

    const handleRemoveTag = (target: string) => {
      if (!document) return;
      const nextTags = tags.filter((t) => t !== target);
      setTags(nextTags);
      tagsRef.current = nextTags;
      onDraftChange(document.id, {
        title: titleRef.current,
        contentHtml: htmlRef.current,
        tags: nextTags,
      });
    };

    const wordCount = countWords(liveText);
    const charCount = countChars(liveText);
    const readMinutes = estimateReadingMinutes(wordCount);

    return (
      <main
        className="flex-1 min-w-0 h-full flex flex-col relative"
        style={{ backgroundColor: 'var(--bg-surface)' }}
      >
        {/* 顶部轻量工具条 */}
        {!focusMode ? (
          <header
            className="no-print h-[50px] shrink-0 px-4 border-b flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={onToggleSidebar}
                title={sidebarVisible ? '收起侧栏' : '展开侧栏'}
                className="p-1.5 rounded-lg cursor-pointer hover:opacity-80"
                style={{ color: 'var(--text-secondary)' }}
              >
                <PanelLeft className="w-4 h-4" />
              </button>

              {document && (
                <>
                  <div
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs"
                    style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
                  >
                    <BookOpen className="w-3 h-3 opacity-70" />
                    <select
                      value={document.notebookId ?? ''}
                      disabled={document.isTrashed}
                      onChange={(e) =>
                        onChangeNotebook(document.id, e.target.value || null)
                      }
                      className="bg-transparent outline-none cursor-pointer max-w-[120px] truncate"
                    >
                      <option value="">未分类</option>
                      {notebooks.map((nb) => (
                        <option key={nb.id} value={nb.id}>
                          {nb.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <span
                    className="text-[11px] flex items-center gap-1 whitespace-nowrap"
                    style={{ color: saveStatus === 'error' ? 'var(--danger)' : 'var(--text-muted)' }}
                  >
                    {saveStatus === 'saving' && (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" /> 同步中…
                      </>
                    )}
                    {saveStatus === 'saved' && (
                      <>
                        <Check className="w-3 h-3" style={{ color: 'var(--accent)' }} /> 已同步
                      </>
                    )}
                    {saveStatus === 'unsaved' && '待保存…'}
                    {saveStatus === 'error' && '保存失败'}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {document && !document.isTrashed && (
                <button
                  type="button"
                  title={document.isStarred ? '取消星标' : '收藏星标'}
                  onClick={() => onToggleStar(document.id, !document.isStarred)}
                  className="p-1.5 rounded-lg cursor-pointer hover:opacity-80"
                  style={{ color: document.isStarred ? '#d49a35' : 'var(--text-secondary)' }}
                >
                  <Star className="w-3.5 h-3.5" fill={document.isStarred ? 'currentColor' : 'none'} />
                </button>
              )}

              <OutlinePopover editor={editor} />

              {document && (
                <button
                  type="button"
                  onClick={onToggleSplit}
                  title="分屏对照写作（设定卡 / 其他文章）"
                  className="px-2 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer hover:opacity-80"
                  style={{
                    backgroundColor: splitOpen ? 'var(--accent-soft)' : 'transparent',
                    color: splitOpen ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <Columns2 className="w-3.5 h-3.5" />
                  <span className="hidden lg:inline">对照</span>
                </button>
              )}

              {document && !document.isTrashed && (
                <button
                  type="button"
                  onClick={onOpenConsistencyCheck}
                  title="设定与剧情一致性巡检"
                  className="px-2 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer hover:opacity-80"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">巡检</span>
                </button>
              )}

              {document && (
                <button
                  type="button"
                  onClick={onOpenSnapshots}
                  title="历史快照"
                  className="px-2 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer hover:opacity-80"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <History className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">快照</span>
                </button>
              )}

              <ExportMenu
                title={title}
                contentHtml={liveHtml}
                notebookId={document?.notebookId}
                hasDocument={Boolean(document)}
                onImportMarkdown={onImportMarkdown}
              />

              {document && !document.isTrashed && (
                <button
                  type="button"
                  onClick={onOpenShare}
                  title="生成只读分享链接"
                  className="p-1.5 rounded-lg cursor-pointer hover:opacity-80"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Share2 className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={onToggleFocusMode}
                title="专注写作模式 (Ctrl+Shift+F)"
                className="p-1.5 rounded-lg cursor-pointer hover:opacity-80"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={onToggleCompanion}
                title="AI 写作伴侣 (Ctrl+Shift+A)"
                className="ml-1 px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors"
                style={
                  companionOpen
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }
                    : { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }
                }
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>伴侣</span>
              </button>
            </div>
          </header>
        ) : (
          <button
            type="button"
            onClick={onToggleFocusMode}
            title="退出专注模式 (Esc 或 Ctrl+Shift+F)"
            className="no-print fixed top-4 right-5 z-30 px-3 py-1.5 rounded-full text-xs border flex items-center gap-1.5 opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
              boxShadow: 'var(--shadow-soft)',
            }}
          >
            <Minimize2 className="w-3.5 h-3.5" /> 退出专注
          </button>
        )}

        {/* 纸面编辑主体 */}
        {!document ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center mb-4"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Sparkles className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-medium mb-1.5">安静落笔，所思皆成文章</h2>
            <p className="text-xs max-w-xs leading-relaxed mb-5" style={{ color: 'var(--text-muted)' }}>
              从左侧选择一篇稿件，或开启一张全新的澄明纸面。随时选中文字润色，或输入 / 唤醒 AI 助手。
            </p>
            <button
              type="button"
              onClick={onCreateDocument}
              className="px-4 py-2 rounded-xl text-sm font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              新建第一篇文章
            </button>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto">
            {document.isTrashed && (
              <div
                className="no-print max-w-[780px] mx-auto mt-4 px-4 py-2.5 rounded-xl flex items-center justify-between text-xs"
                style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                <span>这篇文章当前位于回收站中，处于只读预览状态。</span>
                <button
                  type="button"
                  onClick={() => onRestoreTrashed(document.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium cursor-pointer"
                  style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--accent)' }}
                >
                  <RotateCcw className="w-3 h-3" /> 恢复编辑
                </button>
              </div>
            )}

            <article
              className="print-paper mx-auto px-7 sm:px-12 pt-10 pb-28 transition-all"
              style={{ maxWidth: focusMode ? '780px' : '790px' }}
            >
              {/* 文章标题 */}
              <input
                type="text"
                value={title}
                disabled={document.isTrashed}
                onChange={(e) => handleTitleChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    editor?.commands.focus('start');
                  }
                }}
                placeholder="无标题文章"
                className={`w-full bg-transparent text-[28px] sm:text-[32px] font-bold tracking-tight outline-none border-none leading-snug mb-3 ${
                  fontFamily === 'serif' ? 'editor-font-serif' : 'editor-font-sans'
                }`}
                style={{ color: 'var(--text-primary)' }}
              />

              {/* 标签行 */}
              <div className="no-print flex flex-wrap items-center gap-1.5 mb-7 min-h-[24px]">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px]"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent)',
                    }}
                  >
                    #{tag}
                    {!document.isTrashed && (
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(tag)}
                        className="hover:opacity-70 cursor-pointer"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </span>
                ))}

                {!document.isTrashed &&
                  (addingTag ? (
                    <input
                      autoFocus
                      type="text"
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTag();
                        }
                        if (e.key === 'Escape') {
                          setTagInput('');
                          setAddingTag(false);
                        }
                      }}
                      onBlur={handleAddTag}
                      placeholder="输入标签回车"
                      className="w-24 px-2 py-0.5 rounded-full text-[11px] border outline-none"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--accent)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAddingTag(true)}
                      className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] cursor-pointer transition-opacity hover:opacity-90"
                      style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-hover)' }}
                    >
                      <Plus className="w-2.5 h-2.5" /> 添加标签
                    </button>
                  ))}
              </div>

              {/* 可折叠章节元信息条（状态 / 本章目标 / 前情摘要） */}
              {!document.isTrashed && (
                <div className="no-print mb-6">
                  <button
                    type="button"
                    onClick={() => setMetaExpanded((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] cursor-pointer transition-colors hover:opacity-90"
                    style={{
                      backgroundColor: metaExpanded ? 'var(--accent-soft)' : 'var(--bg-list)',
                      color: metaExpanded ? 'var(--accent)' : 'var(--text-muted)',
                    }}
                  >
                    {metaExpanded ? (
                      <ChevronDown className="w-3 h-3" />
                    ) : (
                      <ChevronRight className="w-3 h-3" />
                    )}
                    <span>
                      {docStatus === 'done'
                        ? '已定稿'
                        : docStatus === 'revising'
                          ? '精修中'
                          : '草稿'}
                    </span>
                    <span className="opacity-50">·</span>
                    <span className="truncate max-w-[360px]">
                      {summaryText
                        ? `摘要：${summaryText}`
                        : goalText
                          ? `目标：${goalText}`
                          : '展开章节摘要与写作目标（供 AI 跨章记忆）'}
                    </span>
                  </button>

                  {metaExpanded && (
                    <div
                      className="mt-2 p-3.5 rounded-xl border space-y-2.5 animate-fade-up"
                      style={{
                        backgroundColor: 'var(--bg-list)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          {(
                            [
                              { id: 'draft', label: '草稿' },
                              { id: 'revising', label: '精修中' },
                              { id: 'done', label: '已定稿' },
                            ] as const
                          ).map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => {
                                setDocStatus(st.id);
                                onUpdateChapterMeta(document.id, { status: st.id });
                              }}
                              className="px-2 py-0.5 rounded-md text-[11px] cursor-pointer transition-colors"
                              style={
                                docStatus === st.id
                                  ? {
                                      backgroundColor: 'var(--accent)',
                                      color: 'var(--accent-text)',
                                    }
                                  : {
                                      backgroundColor: 'var(--bg-surface)',
                                      color: 'var(--text-secondary)',
                                    }
                              }
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={summarizing}
                          onClick={async () => {
                            setSummarizing(true);
                            try {
                              const generated = await onGenerateSummary(
                                document.id,
                                titleRef.current,
                                textRef.current,
                              );
                              if (generated !== null) {
                                setSummaryText(generated);
                              }
                            } finally {
                              setSummarizing(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent)',
                          }}
                        >
                          {summarizing ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Sparkles className="w-3 h-3" />
                          )}
                          AI 一键生成前情摘要
                        </button>
                      </div>

                      <input
                        type="text"
                        value={goalText}
                        onChange={(e) => setGoalText(e.target.value)}
                        onBlur={() =>
                          onUpdateChapterMeta(document.id, { chapterGoal: goalText })
                        }
                        placeholder="本章目标 / 核心冲突（例如：主角在茶馆发现怀表来历，与线人决裂）"
                        className="w-full px-3 py-1.5 rounded-lg text-xs border outline-none"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      />

                      <textarea
                        rows={2}
                        value={summaryText}
                        onChange={(e) => setSummaryText(e.target.value)}
                        onBlur={() =>
                          onUpdateChapterMeta(document.id, { summary: summaryText })
                        }
                        placeholder="本章前情摘要（写下一章时，AI 续写与伴侣会自动读取同笔记本前文摘要）"
                        className="w-full px-3 py-1.5 rounded-lg text-xs border outline-none resize-none leading-relaxed"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* 富文本编辑器 */}
              <EditorContent editor={editor} />
            </article>
          </div>
        )}

        {/* 划词 AI 浮窗 & 斜杠命令 */}
        {document && !document.isTrashed && (
          <>
            <SelectionAiBubble editor={editor} onNeedAiConfig={onOpenAiSettings} />
            <SlashCommandMenu
              editor={editor}
              documentId={document.id}
              documentTitle={title}
              onNeedAiConfig={onOpenAiSettings}
              continueTriggerSeq={continueTriggerSeq}
            />
          </>
        )}

        {/* 底部极简状态条 */}
        {document && (
          <footer
            className="no-print h-[34px] shrink-0 px-5 border-t flex items-center justify-between text-[11px]"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            <div className="flex items-center gap-3.5">
              <span>{wordCount} 字</span>
              <span>{charCount} 字符</span>
              <span>约 {readMinutes} 分钟读完</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="hidden sm:inline opacity-80">
                / 命令 · Ctrl+J 续写 · Ctrl+Shift+F 专注
              </span>
              <button
                type="button"
                onClick={onToggleFontFamily}
                className="px-2 py-0.5 rounded cursor-pointer hover:opacity-85"
                style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
              >
                {fontFamily === 'serif' ? '衬线 · 纸感' : '无衬线 · 清晰'}
              </button>
            </div>
          </footer>
        )}
      </main>
    );
  },
);
