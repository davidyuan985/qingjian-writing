export interface LocalStyleIssue {
  category: 'cliche' | 'long_sentence' | 'repeat';
  label: string;
  count: number;
  examples: string[];
}

export interface LocalStyleReport {
  sentenceCount: number;
  avgSentenceLen: number;
  issues: LocalStyleIssue[];
}

const AI_CLICHES = [
  '值得注意的是',
  '总而言之',
  '综上所述',
  '毋庸置疑',
  '不可否认',
  '显而易见',
  '宛如',
  '仿佛',
  '不由自主',
  '心中涌起',
  '五味杂陈',
  '划破了',
  '静静地',
  '缓缓地',
  '深深地',
  '轻轻地',
];

export function analyzeLocalStyle(text: string): LocalStyleReport {
  const cleaned = text.trim();
  if (!cleaned) {
    return { sentenceCount: 0, avgSentenceLen: 0, issues: [] };
  }

  const sentences = cleaned
    .split(/[。！？!?;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  const avgSentenceLen = sentences.length
    ? Math.round(
        sentences.reduce((sum, s) => sum + s.replace(/\s+/g, '').length, 0) / sentences.length,
      )
    : 0;

  const issues: LocalStyleIssue[] = [];

  // 1. 常见 AI 套话 / 高频副词
  const clicheHits: string[] = [];
  let clicheTotal = 0;
  for (const phrase of AI_CLICHES) {
    const matches = cleaned.match(new RegExp(phrase, 'g'));
    if (matches && matches.length > 0) {
      clicheTotal += matches.length;
      clicheHits.push(`「${phrase}」×${matches.length}`);
    }
  }
  if (clicheTotal > 0) {
    issues.push({
      category: 'cliche',
      label: '常见 AI 套话 / 弱副词',
      count: clicheTotal,
      examples: clicheHits.slice(0, 8),
    });
  }

  // 2. 过长难读句（> 68 字）
  const longSentences = sentences.filter((s) => s.replace(/\s+/g, '').length > 68);
  if (longSentences.length > 0) {
    issues.push({
      category: 'long_sentence',
      label: '偏长句子（建议拆短以提升节奏）',
      count: longSentences.length,
      examples: longSentences.slice(0, 4).map((s) => `${s.slice(0, 32)}…`),
    });
  }

  // 3. 高频重复双字/三字词（纯前端简易统计）
  const freq = new Map<string, number>();
  const cjkBlocks = cleaned.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  const stopWords = new Set([
    '我们', '你们', '他们', '自己', '这个', '那个', '一个', '一些', '可以', '没有', '不是',
    '已经', '因为', '所以', '但是', '如果', '还是', '这样', '那样', '时候', '什么', '怎么',
    '觉得', '知道', '开始', '现在', '出来', '起来', '进去', '过来', '一下', '一起', '这里',
  ]);
  for (const block of cjkBlocks) {
    for (let i = 0; i <= block.length - 2; i += 1) {
      const bi = block.slice(i, i + 2);
      if (stopWords.has(bi) || bi[0] === bi[1]) continue;
      freq.set(bi, (freq.get(bi) || 0) + 1);
    }
  }
  const repeated = Array.from(freq.entries())
    .filter(([, count]) => count >= 4)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  if (repeated.length > 0) {
    issues.push({
      category: 'repeat',
      label: '高频重复词（>= 4 次）',
      count: repeated.length,
      examples: repeated.map(([word, count]) => `「${word}」×${count}`),
    });
  }

  return { sentenceCount: sentences.length, avgSentenceLen, issues };
}
