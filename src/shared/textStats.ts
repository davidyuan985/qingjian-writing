/**
 * 中英文混合字数统计：
 * - 每个中日韩表意字符（含全角数字/字母以外的汉字与假名/谚文）计 1 字
 * - 连续的英文单词或数字序列计 1 词
 */
const CJK_REGEX = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g;
const LATIN_WORD_REGEX = /[A-Za-z0-9]+(?:['’.-][A-Za-z0-9]+)*/g;

export function countWords(text: string): number {
  if (!text) return 0;
  const cjkMatches = text.match(CJK_REGEX);
  const withoutCjk = text.replace(CJK_REGEX, ' ');
  const latinMatches = withoutCjk.match(LATIN_WORD_REGEX);
  return (cjkMatches ? cjkMatches.length : 0) + (latinMatches ? latinMatches.length : 0);
}

export function countChars(text: string): number {
  if (!text) return 0;
  return text.replace(/\s+/g, '').length;
}

export function estimateReadingMinutes(wordCount: number): number {
  if (wordCount <= 0) return 0;
  return Math.max(1, Math.ceil(wordCount / 350));
}

export function extractPlainText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/blockquote|\/pre)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function buildExcerpt(plainText: string, maxLength = 96): string {
  const singleLine = plainText.replace(/\s+/g, ' ').trim();
  if (!singleLine) return '暂无正文内容…';
  if (singleLine.length <= maxLength) return singleLine;
  return `${singleLine.slice(0, maxLength).trimEnd()}…`;
}

export function normalizeTags(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim().slice(0, 24);
    if (!cleaned || seen.has(cleaned.toLowerCase())) continue;
    seen.add(cleaned.toLowerCase());
    result.push(cleaned);
    if (result.length >= 12) break;
  }
  return result;
}
