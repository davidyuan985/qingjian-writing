import React, { useEffect, useRef, useState } from 'react';
import { Download, FileCode2, FileText, Printer, Upload, BookOpen } from 'lucide-react';
import { api } from '../lib/api';
import { exportAsHtml, exportAsMarkdown } from '../lib/markdown';

interface ExportMenuProps {
  title: string;
  contentHtml: string;
  notebookId?: string | null;
  hasDocument: boolean;
  onImportMarkdown: (title: string, markdown: string) => void;
}

export function ExportMenu({
  title,
  contentHtml,
  notebookId,
  hasDocument,
  onImportMarkdown,
}: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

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

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const baseName = file.name.replace(/\.(md|markdown|txt)$/i, '').trim() || '导入文章';
    onImportMarkdown(baseName, text);
    e.target.value = '';
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <input
        ref={fileRef}
        type="file"
        accept=".md,.markdown,.txt,.html,.htm"
        onChange={(e) => void handleFileChange(e)}
        className="hidden"
      />
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="导出或导入文章"
        className="px-2 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer transition-colors hover:opacity-80"
        style={{
          backgroundColor: open ? 'var(--accent-soft)' : 'transparent',
          color: open ? 'var(--accent)' : 'var(--text-secondary)',
        }}
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden md:inline">导出</span>
      </button>

      {open && (
        <div
          className="absolute right-0 top-full mt-1.5 w-[188px] rounded-xl border p-1.5 z-30 animate-fade-up"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-float)',
          }}
        >
          <button
            type="button"
            disabled={!hasDocument}
            onClick={() => {
              exportAsMarkdown(title, contentHtml);
              setOpen(false);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer disabled:opacity-40 hover:opacity-85"
            style={{ color: 'var(--text-primary)' }}
          >
            <FileText className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            导出为 Markdown
          </button>
          <button
            type="button"
            disabled={!hasDocument}
            onClick={() => {
              exportAsHtml(title, contentHtml);
              setOpen(false);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer disabled:opacity-40 hover:opacity-85"
            style={{ color: 'var(--text-primary)' }}
          >
            <FileCode2 className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            导出为 HTML
          </button>
          <button
            type="button"
            disabled={!hasDocument}
            onClick={() => {
              void api.delivery.downloadDocx(title, contentHtml);
              setOpen(false);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer disabled:opacity-40 hover:opacity-85"
            style={{ color: 'var(--text-primary)' }}
          >
            <FileText className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            导出为 Word (.docx)
          </button>
          {notebookId && (
            <button
              type="button"
              onClick={() => {
                window.open(api.delivery.getNotebookExportUrl(notebookId, 'docx'), '_blank');
                setOpen(false);
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer hover:opacity-85"
              style={{ color: 'var(--text-primary)' }}
            >
              <BookOpen className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              整本笔记本导出 (.docx)
            </button>
          )}
          <button
            type="button"
            disabled={!hasDocument}
            onClick={() => {
              setOpen(false);
              setTimeout(() => window.print(), 100);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer disabled:opacity-40 hover:opacity-85"
            style={{ color: 'var(--text-primary)' }}
          >
            <Printer className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            打印 / 导出 PDF
          </button>
          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer hover:opacity-85"
            style={{ color: 'var(--text-primary)' }}
          >
            <Upload className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
            导入文章（MD/TXT/HTML）
          </button>
        </div>
      )}
    </div>
  );
}
