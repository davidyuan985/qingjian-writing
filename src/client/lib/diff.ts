export interface DiffChunk {
  type: 'equal' | 'del' | 'add';
  text: string;
}

function tokenizeFine(text: string): string[] {
  return text.match(/[\u3400-\u9fff\uf900-\ufaff]|[A-Za-z0-9_]+|\s+|[^\s]/g) ?? [];
}

function tokenizeCoarse(text: string): string[] {
  return text.split(/([，。！？；：、,.!?;:\n]+)/).filter((t) => t.length > 0);
}

export function computeWordDiff(original: string, revised: string): DiffChunk[] {
  if (original === revised) {
    return original ? [{ type: 'equal', text: original }] : [];
  }

  let a = tokenizeFine(original);
  let b = tokenizeFine(revised);

  // 超长段落自动降级为句段级 Diff，保证 UI 丝滑零卡顿
  if (a.length * b.length > 140_000) {
    a = tokenizeCoarse(original);
    b = tokenizeCoarse(revised);
  }

  const m = a.length;
  const n = b.length;

  // 极端超大文本安全兜底
  if (m * n > 250_000) {
    const out: DiffChunk[] = [];
    if (original) out.push({ type: 'del', text: original });
    if (revised) out.push({ type: 'add', text: revised });
    return out;
  }

  const dp: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i];
    const nextRow = dp[i + 1];
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        row[j] = nextRow[j + 1] + 1;
      } else {
        row[j] = nextRow[j] >= row[j + 1] ? nextRow[j] : row[j + 1];
      }
    }
  }

  const chunks: DiffChunk[] = [];
  const push = (type: DiffChunk['type'], text: string) => {
    if (!text) return;
    const prev = chunks[chunks.length - 1];
    if (prev && prev.type === type) {
      prev.text += text;
    } else {
      chunks.push({ type, text });
    }
  };

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      push('equal', a[i]);
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push('del', a[i]);
      i += 1;
    } else {
      push('add', b[j]);
      j += 1;
    }
  }
  while (i < m) {
    push('del', a[i]);
    i += 1;
  }
  while (j < n) {
    push('add', b[j]);
    j += 1;
  }

  return chunks;
}
