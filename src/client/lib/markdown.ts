import { marked } from 'marked';
import TurndownService from 'turndown';

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
  emDelimiter: '*',
});

// 支持 Tiptap taskList 转 Markdown
turndown.addRule('taskListItem', {
  filter(node) {
    return node.nodeName === 'LI' && node.getAttribute('data-type') === 'taskItem';
  },
  replacement(content, node) {
    const checked = (node as HTMLElement).getAttribute('data-checked') === 'true';
    const text = content.replace(/^\n+|\n+$/g, '').replace(/\n/gm, '\n  ');
    return `- [${checked ? 'x' : ' '}] ${text}\n`;
  },
});

export function htmlToMarkdown(html: string): string {
  return turndown.turndown(html || '').trim();
}

export function markdownToHtml(markdown: string): string {
  if (!markdown.trim()) return '';
  const result = marked.parse(markdown, {
    async: false,
    gfm: true,
    breaks: true,
  });
  return typeof result === 'string' ? result : '';
}

function safeFileName(title: string, ext: string): string {
  const cleaned = (title || '无标题文档')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return `${cleaned || '无标题文档'}.${ext}`;
}

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportAsMarkdown(title: string, contentHtml: string) {
  const mdBody = htmlToMarkdown(contentHtml);
  const full = title?.trim() ? `# ${title.trim()}\n\n${mdBody}\n` : `${mdBody}\n`;
  triggerDownload(full, safeFileName(title, 'md'), 'text/markdown;charset=utf-8');
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportAsHtml(title: string, contentHtml: string) {
  const safeTitle = escapeHtml(title?.trim() || '无标题文档');
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    body {
      margin: 0;
      padding: 48px 20px;
      background: #f5f7f5;
      color: #1e2a24;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
      line-height: 1.85;
    }
    article {
      max-width: 740px;
      margin: 0 auto;
      background: #fcfdfb;
      padding: 52px 56px;
      border-radius: 16px;
      box-shadow: 0 12px 36px rgba(24, 42, 34, 0.06);
      border: 1px solid #e4ece7;
    }
    h1.doc-title {
      font-size: 2rem;
      margin: 0 0 1.2em;
      letter-spacing: -0.02em;
      border-bottom: 1px solid #e4ece7;
      padding-bottom: 0.45em;
    }
    blockquote {
      border-left: 3px solid #2f7d65;
      background: #e9f3ee;
      margin: 1.2em 0;
      padding: 0.65em 1em;
      border-radius: 0 8px 8px 0;
      color: #4a5e54;
    }
    code {
      background: #edf3ef;
      color: #2f7d65;
      padding: 0.12em 0.4em;
      border-radius: 5px;
      font-size: 0.9em;
    }
    pre {
      background: #f0f4f1;
      padding: 14px 16px;
      border-radius: 10px;
      overflow-x: auto;
    }
    pre code { background: transparent; color: #1e2a24; padding: 0; }
    hr { border: none; border-top: 1px solid #d5e0d9; margin: 2em 0; }
    footer {
      text-align: center;
      color: #7f9288;
      font-size: 12px;
      margin-top: 28px;
    }
  </style>
</head>
<body>
  <article>
    <h1 class="doc-title">${safeTitle}</h1>
    ${contentHtml}
  </article>
  <footer>由 清笺 QingJian 导出</footer>
</body>
</html>`;
  triggerDownload(html, safeFileName(title, 'html'), 'text/html;charset=utf-8');
}

export function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} 天前`;
  const date = new Date(ts);
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  if (date.getFullYear() === new Date().getFullYear()) {
    return `${m}-${d}`;
  }
  return `${date.getFullYear()}-${m}-${d}`;
}

export function formatFullDateTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const h = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${h}:${min}`;
}
