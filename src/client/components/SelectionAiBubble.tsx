import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Wand2,
  Maximize2,
  Minimize2,
  ChevronDown,
  SpellCheck,
  Languages,
  Send,
  X,
  Check,
  ArrowDownToLine,
  RotateCcw,
  Square,
} from 'lucide-react';
import type { Editor } from '@tiptap/react';
import type { AiRewriteAction, AiTone } from '../../shared/types';
import { api } from '../lib/api';
import { computeWordDiff } from '../lib/diff';

interface SelectionAiBubbleProps {
  editor: Editor | null;
  onNeedAiConfig: () => void;
}

interface SelectionState {
  from: number;
  to: number;
  text: string;
  top: number;
  left: number;
}

const TONE_OPTIONS: Array<{ value: AiTone; label: string }> = [
  { value: 'formal', label: '正式专业' },
  { value: 'casual', label: '轻松自然' },
  { value: 'poetic', label: '细腻诗意' },
  { value: 'academic', label: '学术严谨' },
];

export function SelectionAiBubble({ editor, onNeedAiConfig }: SelectionAiBubbleProps) {
  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [lockedSelection, setLockedSelection] = useState<SelectionState | null>(null);
  const [showToneMenu, setShowToneMenu] = useState(false);
  const [showCustomInput, setShowCustomInput] = useState(false);
  const [customInstruction, setCustomInstruction] = useState('');

  const [streaming, setStreaming] = useState(false);
  const [resultText, setResultText] = useState('');
  const [errorText, setErrorText] = useState('');
  const [viewMode, setViewMode] = useState<'preview' | 'diff'>('preview');
  const [lastRequest, setLastRequest] = useState<{
    action: AiRewriteAction;
    tone?: AiTone;
    instruction?: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const activeSel = lockedSelection || selection;

  useEffect(() => {
    if (!editor) return;

    const updateSelection = () => {
      if (lockedSelection) return;
      const { from, to, empty } = editor.state.selection;
      if (empty || to - from < 2) {
        setSelection(null);
        setShowToneMenu(false);
        return;
      }
      const text = editor.state.doc.textBetween(from, to, '\n').trim();
      if (!text) {
        setSelection(null);
        return;
      }
      try {
        const startCoords = editor.view.coordsAtPos(from);
        const endCoords = editor.view.coordsAtPos(to);
        const centerX = (startCoords.left + endCoords.right) / 2;
        const clampedLeft = Math.max(200, Math.min(window.innerWidth - 200, centerX));
        const top = Math.max(16, Math.min(window.innerHeight - 160, Math.min(startCoords.top, endCoords.top) - 10));
        setSelection({ from, to, text, top, left: clampedLeft });
      } catch {
        setSelection(null);
      }
    };

    const handleBlur = () => {
      // 点击浮窗按钮时不清空选区
      setTimeout(() => {
        if (!lockedSelection && !panelRef.current?.contains(document.activeElement)) {
          const { empty } = editor.state.selection;
          if (empty) setSelection(null);
        }
      }, 150);
    };

    editor.on('selectionUpdate', updateSelection);
    editor.on('blur', handleBlur);
    return () => {
      editor.off('selectionUpdate', updateSelection);
      editor.off('blur', handleBlur);
    };
  }, [editor, lockedSelection]);

  const closeAll = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setLockedSelection(null);
    setResultText('');
    setErrorText('');
    setShowToneMenu(false);
    setShowCustomInput(false);
    setCustomInstruction('');
    setLastRequest(null);
  };

  const runRewrite = async (action: AiRewriteAction, tone?: AiTone, instruction?: string) => {
    if (!editor || !activeSel) return;
    const targetSel = lockedSelection || activeSel;
    setLockedSelection(targetSel);
    setShowToneMenu(false);
    setShowCustomInput(false);
    setResultText('');
    setErrorText('');
    setLastRequest({ action, tone, instruction });
    setStreaming(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const contextBefore = editor.state.doc.textBetween(
      Math.max(0, targetSel.from - 400),
      targetSel.from,
      '\n',
    );
    const contextAfter = editor.state.doc.textBetween(
      targetSel.to,
      Math.min(editor.state.doc.content.size, targetSel.to + 300),
      '\n',
    );

    try {
      await api.ai.rewrite(
        {
          action,
          text: targetSel.text,
          tone,
          instruction,
          contextBefore,
          contextAfter,
        },
        (event) => {
          if (event.error) {
            setErrorText(event.error);
          }
          if (event.delta) {
            setResultText((prev) => prev + event.delta);
          }
        },
        controller.signal,
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      const message = err instanceof Error ? err.message : 'AI 改写失败';
      setErrorText(message);
      if (message.includes('尚未配置 AI 模型')) {
        onNeedAiConfig();
      }
    } finally {
      setStreaming(false);
    }
  };

  const handleReplace = () => {
    if (!editor || !lockedSelection || !resultText.trim()) return;
    editor
      .chain()
      .focus()
      .insertContentAt(
        { from: lockedSelection.from, to: lockedSelection.to },
        resultText.trim(),
      )
      .run();
    closeAll();
  };

  const handleInsertBelow = () => {
    if (!editor || !lockedSelection || !resultText.trim()) return;
    const paragraphs = resultText
      .trim()
      .split(/\n{2,}|\n/)
      .filter((p) => p.trim())
      .map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p.trim() }] }));
    editor
      .chain()
      .focus()
      .insertContentAt(lockedSelection.to, paragraphs)
      .run();
    closeAll();
  };

  if (!activeSel || !editor) return null;

  const showResultCard = Boolean(lockedSelection);
  const clampedTop = showResultCard
    ? Math.min(Math.max(56, activeSel.top), window.innerHeight - 310)
    : Math.max(52, activeSel.top);

  return (
    <div
      ref={panelRef}
      className="no-print fixed z-40 animate-fade-up"
      style={{
        top: showResultCard ? `${clampedTop}px` : `${clampedTop}px`,
        left: `${activeSel.left}px`,
        transform: showResultCard ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
      }}
      onMouseDown={(e) => {
        // 阻止点击浮窗时丢失输入框焦点
        if ((e.target as HTMLElement).tagName !== 'INPUT') {
          e.preventDefault();
        }
      }}
    >
      {/* 快捷操作条 */}
      <div
        className="flex items-center gap-0.5 px-1.5 py-1 rounded-xl border"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-float)',
        }}
      >
        <span
          className="px-1.5 text-[11px] font-medium inline-flex items-center gap-1"
          style={{ color: 'var(--accent)' }}
        >
          <Sparkles className="w-3 h-3" />
          AI
        </span>
        <div className="w-px h-4 mx-0.5" style={{ backgroundColor: 'var(--border-subtle)' }} />

        <BubbleBtn icon={<Wand2 className="w-3 h-3" />} label="润色" onClick={() => void runRewrite('polish')} />
        <BubbleBtn icon={<Maximize2 className="w-3 h-3" />} label="扩写" onClick={() => void runRewrite('expand')} />
        <BubbleBtn icon={<Minimize2 className="w-3 h-3" />} label="精简" onClick={() => void runRewrite('shorten')} />

        <div className="relative">
          <BubbleBtn
            icon={<ChevronDown className="w-3 h-3" />}
            label="语气"
            onClick={() => {
              setShowToneMenu((v) => !v);
              setShowCustomInput(false);
            }}
          />
          {showToneMenu && (
            <div
              className="absolute top-full left-0 mt-1.5 w-28 py-1 rounded-xl border z-50 animate-fade-up"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                boxShadow: 'var(--shadow-soft)',
              }}
            >
              {TONE_OPTIONS.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => void runRewrite('tone', t.value)}
                  className="w-full text-left px-3 py-1.5 text-xs cursor-pointer transition-colors hover:opacity-80"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <BubbleBtn icon={<SpellCheck className="w-3 h-3" />} label="纠错" onClick={() => void runRewrite('fix')} />
        <BubbleBtn icon={<Languages className="w-3 h-3" />} label="译" onClick={() => void runRewrite('translate')} />
        <BubbleBtn
          label="自定义"
          onClick={() => {
            setShowCustomInput((v) => !v);
            setShowToneMenu(false);
          }}
        />
      </div>

      {/* 自定义指令输入框 */}
      {showCustomInput && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (customInstruction.trim()) {
              void runRewrite('custom', undefined, customInstruction.trim());
            }
          }}
          className="mt-1.5 p-1.5 rounded-xl border flex items-center gap-1.5 w-[340px] animate-fade-up"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-float)',
          }}
        >
          <input
            autoFocus
            type="text"
            value={customInstruction}
            onChange={(e) => setCustomInstruction(e.target.value)}
            placeholder="例如：改成更温暖有画面感的结尾…"
            className="flex-1 bg-transparent px-2 py-1 text-xs outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          <button
            type="submit"
            disabled={!customInstruction.trim()}
            className="p-1.5 rounded-lg cursor-pointer disabled:opacity-40"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            <Send className="w-3 h-3" />
          </button>
        </form>
      )}

      {/* 流式预览卡片 */}
      {showResultCard && (
        <div
          className="mt-2 w-[390px] max-w-[90vw] rounded-2xl border overflow-hidden animate-fade-up"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-float)',
          }}
        >
          <div
            className="flex items-center justify-between px-3.5 py-2 border-b text-[11.5px]"
            style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-sidebar)' }}
          >
            <span className="font-medium flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
              <Sparkles className="w-3.5 h-3.5" />
              {streaming ? 'AI 正在思考与改写…' : errorText ? '生成遇到问题' : '改写结果'}
            </span>
            <div className="flex items-center gap-1.5">
              {resultText && !errorText && (
                <div
                  className="inline-flex rounded-lg p-0.5 text-[10.5px]"
                  style={{ backgroundColor: 'var(--bg-hover)' }}
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('preview')}
                    className="px-1.5 py-0.5 rounded-md cursor-pointer transition-colors"
                    style={
                      viewMode === 'preview'
                        ? { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }
                        : { color: 'var(--text-muted)' }
                    }
                  >
                    预览
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('diff')}
                    className="px-1.5 py-0.5 rounded-md cursor-pointer transition-colors"
                    style={
                      viewMode === 'diff'
                        ? { backgroundColor: 'var(--bg-elevated)', color: 'var(--accent)' }
                        : { color: 'var(--text-muted)' }
                    }
                  >
                    Diff 对比
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={closeAll}
                className="p-0.5 rounded cursor-pointer hover:opacity-75"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-3.5 max-h-[220px] overflow-y-auto text-[13px] leading-relaxed whitespace-pre-wrap">
            {errorText ? (
              <div
                className="p-2.5 rounded-lg text-xs"
                style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                {errorText}
              </div>
            ) : viewMode === 'diff' && resultText && lockedSelection ? (
              <div>
                {computeWordDiff(lockedSelection.text, resultText).map((chunk, idx) => {
                  if (chunk.type === 'del') {
                    return (
                      <del
                        key={idx}
                        className="px-0.5 rounded no-underline line-through opacity-80"
                        style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                      >
                        {chunk.text}
                      </del>
                    );
                  }
                  if (chunk.type === 'add') {
                    return (
                      <ins
                        key={idx}
                        className="px-0.5 rounded no-underline font-medium"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        {chunk.text}
                      </ins>
                    );
                  }
                  return <span key={idx}>{chunk.text}</span>;
                })}
                {streaming && <span className="ai-cursor" />}
              </div>
            ) : (
              <>
                {resultText}
                {streaming && <span className="ai-cursor" />}
                {!resultText && !streaming && (
                  <span style={{ color: 'var(--text-muted)' }}>等待输出…</span>
                )}
              </>
            )}
          </div>

          <div
            className="flex items-center justify-between px-3 py-2 border-t gap-2"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-1">
              {streaming ? (
                <button
                  type="button"
                  onClick={() => {
                    abortRef.current?.abort();
                    setStreaming(false);
                  }}
                  className="px-2.5 py-1 rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                  style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
                >
                  <Square className="w-3 h-3" /> 停止
                </button>
              ) : (
                lastRequest && (
                  <button
                    type="button"
                    onClick={() =>
                      void runRewrite(lastRequest.action, lastRequest.tone, lastRequest.instruction)
                    }
                    className="px-2.5 py-1 rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                    style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}
                  >
                    <RotateCcw className="w-3 h-3" /> 重试
                  </button>
                )
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={streaming || !resultText.trim()}
                onClick={handleInsertBelow}
                className="px-2.5 py-1 rounded-lg text-xs flex items-center gap-1 cursor-pointer disabled:opacity-45"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <ArrowDownToLine className="w-3 h-3" /> 插入下方
              </button>
              <button
                type="button"
                disabled={streaming || !resultText.trim()}
                onClick={handleReplace}
                className="px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer disabled:opacity-45"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                <Check className="w-3 h-3" /> 替换原文
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function BubbleBtn({
  icon,
  label,
  onClick,
}: {
  icon?: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="px-2 py-1 rounded-lg text-[12px] flex items-center gap-1 transition-colors cursor-pointer hover:opacity-80 whitespace-nowrap"
      style={{ color: 'var(--text-primary)' }}
    >
      {icon}
      {label}
    </button>
  );
}
