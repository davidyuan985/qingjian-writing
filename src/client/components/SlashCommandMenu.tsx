import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Heading1,
  Heading2,
  Heading3,
  Quote,
  List,
  ListOrdered,
  ListTodo,
  Code2,
  Minus,
  PenLine,
  ListTree,
  X,
  Check,
  RotateCcw,
  Square,
} from 'lucide-react';
import type { Editor } from '@tiptap/react';
import type { AiContinueMode } from '../../shared/types';
import { api } from '../lib/api';

interface SlashCommandMenuProps {
  editor: Editor | null;
  documentId?: string;
  documentTitle: string;
  onNeedAiConfig: () => void;
  continueTriggerSeq: number;
}

interface CommandItem {
  id: string;
  title: string;
  desc: string;
  keywords: string;
  group: 'ai' | 'format';
  icon: React.ReactNode;
  run: (editor: Editor) => void;
}

export function SlashCommandMenu({
  editor,
  documentId,
  documentTitle,
  onNeedAiConfig,
  continueTriggerSeq,
}: SlashCommandMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [slashRange, setSlashRange] = useState<{ from: number; to: number } | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 160, left: 320 });
  const [activeIndex, setActiveIndex] = useState(0);

  // AI 续写浮窗
  const [aiMode, setAiMode] = useState<AiContinueMode | null>(null);
  const [aiInstruction, setAiInstruction] = useState('');
  const [aiOutput, setAiOutput] = useState('');
  const [aiError, setAiError] = useState('');
  const [aiStreaming, setAiStreaming] = useState(false);
  const [aiAnchorPos, setAiAnchorPos] = useState<number>(0);
  const [aiCoords, setAiCoords] = useState<{ top: number; left: number }>({ top: 180, left: 320 });
  const abortRef = useRef<AbortController | null>(null);
  const lastSeqRef = useRef(continueTriggerSeq);

  const startAiPanel = useCallback(
    (mode: AiContinueMode, autoRun: boolean) => {
      if (!editor) return;
      const pos = editor.state.selection.from;
      setAiAnchorPos(pos);
      try {
        const c = editor.view.coordsAtPos(pos);
        setAiCoords({
          top: Math.min(window.innerHeight - 280, Math.max(64, c.bottom + 8)),
          left: Math.min(window.innerWidth - 420, Math.max(24, c.left)),
        });
      } catch {
        setAiCoords({ top: 180, left: 320 });
      }
      setAiMode(mode);
      setAiOutput('');
      setAiError('');
      setAiInstruction('');
      setMenuOpen(false);
      if (autoRun) {
        void runAiGenerate(mode, pos, '');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor, documentTitle],
  );

  const runAiGenerate = async (mode: AiContinueMode, pos: number, instruction: string) => {
    if (!editor) return;
    setAiStreaming(true);
    setAiOutput('');
    setAiError('');
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const contextBefore = editor.state.doc.textBetween(Math.max(0, pos - 3000), pos, '\n');

    try {
      await api.ai.continueWrite(
        {
          mode,
          contextBefore,
          instruction,
          title: documentTitle,
          documentId,
        },
        (event) => {
          if (event.error) setAiError(event.error);
          if (event.delta) setAiOutput((prev) => prev + event.delta);
        },
        controller.signal,
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'AI 生成失败';
      setAiError(msg);
      if (msg.includes('尚未配置 AI 模型')) {
        onNeedAiConfig();
      }
    } finally {
      setAiStreaming(false);
    }
  };

  // 响应 Ctrl+J 触发续写
  useEffect(() => {
    if (continueTriggerSeq !== lastSeqRef.current) {
      lastSeqRef.current = continueTriggerSeq;
      startAiPanel('continue', true);
    }
  }, [continueTriggerSeq, startAiPanel]);

  const commands = useMemo<CommandItem[]>(
    () => [
      {
        id: 'ai-continue',
        title: 'AI 智能续写',
        desc: '顺着上下文自然续写一段内容（Ctrl+J）',
        keywords: 'ai xuxie continue 续写',
        group: 'ai',
        icon: <Sparkles className="w-4 h-4" />,
        run: () => startAiPanel('continue', true),
      },
      {
        id: 'ai-paragraph',
        title: 'AI 生成段落',
        desc: '输入一句话要求，自动生成贴合风格的段落',
        keywords: 'ai duanluo paragraph 段落 写作',
        group: 'ai',
        icon: <PenLine className="w-4 h-4" />,
        run: () => startAiPanel('paragraph', false),
      },
      {
        id: 'ai-outline',
        title: 'AI 拟定提纲',
        desc: '基于当前主题或草稿生成结构化大纲',
        keywords: 'ai tigang outline 提纲 大纲',
        group: 'ai',
        icon: <ListTree className="w-4 h-4" />,
        run: () => startAiPanel('outline', true),
      },
      {
        id: 'h1',
        title: '一级标题',
        desc: '章节大标题（# + 空格）',
        keywords: 'h1 heading 标题',
        group: 'format',
        icon: <Heading1 className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 1 }).run(),
      },
      {
        id: 'h2',
        title: '二级标题',
        desc: '小节标题（## + 空格）',
        keywords: 'h2 heading 标题',
        group: 'format',
        icon: <Heading2 className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run(),
      },
      {
        id: 'h3',
        title: '三级标题',
        desc: '细分小标题（### + 空格）',
        keywords: 'h3 heading 标题',
        group: 'format',
        icon: <Heading3 className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run(),
      },
      {
        id: 'quote',
        title: '引用块',
        desc: '突出金句或引文（> + 空格）',
        keywords: 'quote blockquote 引用',
        group: 'format',
        icon: <Quote className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleBlockquote().run(),
      },
      {
        id: 'bullet',
        title: '无序列表',
        desc: '项目符号清单（- + 空格）',
        keywords: 'list bullet ul 列表',
        group: 'format',
        icon: <List className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleBulletList().run(),
      },
      {
        id: 'ordered',
        title: '有序列表',
        desc: '数字编号步骤（1. + 空格）',
        keywords: 'list ordered ol 有序 编号',
        group: 'format',
        icon: <ListOrdered className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleOrderedList().run(),
      },
      {
        id: 'task',
        title: '待办清单',
        desc: '可勾选的任务列表',
        keywords: 'task todo checkbox 待办 清单',
        group: 'format',
        icon: <ListTodo className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleTaskList().run(),
      },
      {
        id: 'code',
        title: '代码块',
        desc: '等宽格式代码片段（```）',
        keywords: 'code pre 代码',
        group: 'format',
        icon: <Code2 className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleCodeBlock().run(),
      },
      {
        id: 'hr',
        title: '分割线',
        desc: '分隔不同段落与主题（---）',
        keywords: 'hr divider 分割线',
        group: 'format',
        icon: <Minus className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().setHorizontalRule().run(),
      },
    ],
    [startAiPanel],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.desc.toLowerCase().includes(q) ||
        c.keywords.toLowerCase().includes(q),
    );
  }, [commands, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [filtered.length, query]);

  // 监听 `/` 触发
  useEffect(() => {
    if (!editor) return;

    const handleUpdate = () => {
      const { from, empty } = editor.state.selection;
      if (!empty) {
        setMenuOpen(false);
        return;
      }
      const $from = editor.state.selection.$from;
      const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\0', '\0');
      const match = /(?:^|\s)\/([^\s/]{0,20})$/.exec(textBefore);
      if (match) {
        const rawQuery = match[1] ?? '';
        const slashOffset = match[0].lastIndexOf('/');
        const removeLen = match[0].length - slashOffset;
        setSlashRange({ from: from - removeLen, to: from });
        setQuery(rawQuery);
        try {
          const c = editor.view.coordsAtPos(from);
          setCoords({
            top: Math.min(window.innerHeight - 360, Math.max(56, c.bottom + 6)),
            left: Math.min(window.innerWidth - 290, Math.max(24, c.left)),
          });
        } catch {
          // ignore
        }
        setMenuOpen(true);
      } else {
        setMenuOpen(false);
      }
    };

    editor.on('update', handleUpdate);
    editor.on('selectionUpdate', handleUpdate);
    return () => {
      editor.off('update', handleUpdate);
      editor.off('selectionUpdate', handleUpdate);
    };
  }, [editor]);

  const executeCommand = useCallback(
    (cmd: CommandItem) => {
      if (!editor || !slashRange) return;
      editor.chain().focus().deleteRange(slashRange).run();
      setMenuOpen(false);
      cmd.run(editor);
    },
    [editor, slashRange],
  );

  // 键盘上下与回车选择
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenuOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (e.key === 'Enter') {
        if (filtered[activeIndex]) {
          e.preventDefault();
          e.stopPropagation();
          executeCommand(filtered[activeIndex]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [menuOpen, filtered, activeIndex, executeCommand]);

  const handleInsertAiOutput = () => {
    if (!editor || !aiOutput.trim()) return;
    const lines = aiOutput.trim().split(/\n{2,}/);
    const content = lines.map((block) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: block.replace(/\n/g, ' ').trim() }],
    }));
    editor.chain().focus().insertContentAt(aiAnchorPos, content).run();
    closeAiPanel();
  };

  const closeAiPanel = () => {
    abortRef.current?.abort();
    setAiStreaming(false);
    setAiMode(null);
    setAiOutput('');
    setAiError('');
    setAiInstruction('');
  };

  return (
    <>
      {menuOpen && (
        <div
          className="no-print fixed z-40 w-[272px] max-h-[340px] overflow-y-auto rounded-2xl border p-1.5 animate-fade-up"
          style={{
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-float)',
          }}
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              没有匹配的命令
            </div>
          ) : (
            filtered.map((item, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    executeCommand(item);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                  }}
                >
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor:
                        item.group === 'ai' ? 'var(--accent)' : 'var(--bg-sidebar)',
                      color: item.group === 'ai' ? 'var(--accent-text)' : 'var(--text-secondary)',
                    }}
                  >
                    {item.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium truncate">{item.title}</div>
                    <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                      {item.desc}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}

      {aiMode && (
        <div
          className="no-print fixed z-40 w-[400px] max-w-[92vw] rounded-2xl border overflow-hidden animate-fade-up"
          style={{
            top: `${aiCoords.top}px`,
            left: `${aiCoords.left}px`,
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-float)',
          }}
        >
          <div
            className="flex items-center justify-between px-3.5 py-2 border-b text-xs"
            style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
          >
            <span className="font-medium flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
              <Sparkles className="w-3.5 h-3.5" />
              {aiMode === 'continue'
                ? 'AI 智能续写'
                : aiMode === 'outline'
                  ? 'AI 拟定提纲'
                  : 'AI 生成段落'}
            </span>
            <button
              type="button"
              onClick={closeAiPanel}
              className="p-0.5 rounded cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {aiMode === 'paragraph' && !aiOutput && !aiStreaming && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAiGenerate('paragraph', aiAnchorPos, aiInstruction.trim());
              }}
              className="p-3 flex items-center gap-2"
            >
              <input
                autoFocus
                type="text"
                value={aiInstruction}
                onChange={(e) => setAiInstruction(e.target.value)}
                placeholder="告诉 AI 这一段想写什么…"
                className="flex-1 px-3 py-1.5 rounded-lg border text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="submit"
                disabled={!aiInstruction.trim()}
                className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-45"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                生成
              </button>
            </form>
          )}

          {(aiOutput || aiStreaming || aiError) && (
            <>
              <div className="p-3.5 max-h-[210px] overflow-y-auto text-[13px] leading-relaxed whitespace-pre-wrap">
                {aiError ? (
                  <div
                    className="p-2.5 rounded-lg text-xs"
                    style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                  >
                    {aiError}
                  </div>
                ) : (
                  <>
                    {aiOutput}
                    {aiStreaming && <span className="ai-cursor" />}
                  </>
                )}
              </div>
              <div
                className="flex items-center justify-between px-3 py-2 border-t"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div>
                  {aiStreaming ? (
                    <button
                      type="button"
                      onClick={() => {
                        abortRef.current?.abort();
                        setAiStreaming(false);
                      }}
                      className="px-2.5 py-1 rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                      style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
                    >
                      <Square className="w-3 h-3" /> 停止
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void runAiGenerate(aiMode, aiAnchorPos, aiInstruction.trim())}
                      className="px-2.5 py-1 rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                      style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
                    >
                      <RotateCcw className="w-3 h-3" /> 重试
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={closeAiPanel}
                    className="px-2.5 py-1 rounded-lg text-xs cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={aiStreaming || !aiOutput.trim()}
                    onClick={handleInsertAiOutput}
                    className="px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer disabled:opacity-45"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                  >
                    <Check className="w-3 h-3" /> 插入光标处
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
