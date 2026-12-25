import React, { useEffect, useRef, useState } from 'react';
import { List } from 'lucide-react';
import type { Editor } from '@tiptap/react';
import type { HeadingItem } from '../../shared/types';

interface OutlinePopoverProps {
  editor: Editor | null;
}

export function OutlinePopover({ editor }: OutlinePopoverProps) {
  const [open, setOpen] = useState(false);
  const [headings, setHeadings] = useState<HeadingItem[]>([]);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !editor) return;
    const list: HeadingItem[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading') {
        const level = Math.min(3, Math.max(1, Number(node.attrs.level || 1))) as 1 | 2 | 3;
        const text = node.textContent.trim();
        if (text) {
          list.push({ id: `${pos}-${text}`, level, text, pos });
        }
      }
    });
    setHeadings(list);
  }, [open, editor]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [open]);

  const jumpTo = (pos: number) => {
    if (!editor) return;
    editor.chain().focus().setTextSelection(pos + 1).run();
    const dom = editor.view.nodeDOM(pos);
    if (dom instanceof HTMLElement) {
      dom.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="文档大纲目录"
        className="px-2 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer transition-colors hover:opacity-80"
        style={{
          backgroundColor: open ? 'var(--accent-soft)' : 'transparent',
          color: open ? 'var(--accent)' : 'var(--text-secondary)',
        }}
      >
        <List className="w-3.5 h-3.5" />
        <span className="hidden md:inline">大纲</span>
      </button>

      {open && (
        <div
          className="absolute right-0 top-full mt-1.5 w-[240px] max-h-[320px] overflow-y-auto rounded-xl border p-2 z-30 animate-fade-up"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-float)',
          }}
        >
          <div className="px-2 py-1 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            文章目录
          </div>
          {headings.length === 0 ? (
            <div className="px-2 py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              使用 H1–H3 标题即可自动生成目录
            </div>
          ) : (
            <div className="space-y-0.5 mt-1">
              {headings.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => jumpTo(h.pos)}
                  className="w-full text-left py-1.5 px-2 rounded-lg text-xs truncate cursor-pointer transition-colors hover:opacity-85"
                  style={{
                    paddingLeft: `${(h.level - 1) * 14 + 8}px`,
                    color: h.level === 1 ? 'var(--text-primary)' : 'var(--text-secondary)',
                    fontWeight: h.level === 1 ? 600 : 400,
                  }}
                >
                  {h.text}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
