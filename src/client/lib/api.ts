import type {
  AiConfigDto,
  AiContinueMode,
  AiMessageDto,
  AiRewriteAction,
  AiTone,
  DocumentDto,
  DocumentStatus,
  DocumentSummaryDto,
  LoreCardDto,
  LoreCategory,
  LoreDiscussMode,
  LoreDiscussionMessageDto,
  NotebookCounts,
  NotebookDto,
  PlotThreadDto,
  QuickNoteDto,
  ShareLinkDto,
  SnapshotDto,
  SnapshotSummaryDto,
  StyleSampleDto,
  TagCount,
  ThreadStatus,
  UserDto,
  UserPreferences,
  WorkspaceBackupPayload,
  WritingStatsDto,
} from '../../shared/types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const API_BASE = window.location.pathname.startsWith('/write') ? '/write' : '';

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const fullUrl = url.startsWith('/api') ? `${API_BASE}${url}` : url;
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(fullUrl, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    let message = `请求失败（HTTP ${res.status}）`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // ignore json parse error
    }
    throw new ApiError(message, res.status);
  }

  if (res.status === 204) {
    return {} as T;
  }
  return (await res.json()) as T;
}

export interface SseEvent {
  delta?: string;
  done?: boolean;
  error?: string;
  userMessage?: AiMessageDto | LoreDiscussionMessageDto;
  assistantMessage?: AiMessageDto | LoreDiscussionMessageDto;
}

async function streamPost(
  url: string,
  body: Record<string, unknown>,
  onEvent: (event: SseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const fullUrl = url.startsWith('/api') ? `${API_BASE}${url}` : url;
  const res = await fetch(fullUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    let message = `AI 请求失败（HTTP ${res.status}）`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // ignore
    }
    throw new ApiError(message, res.status);
  }

  if (!res.body) {
    throw new Error('服务端未返回流式数据');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const handleChunk = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data) return;
    try {
      const parsed = JSON.parse(data) as SseEvent;
      onEvent(parsed);
    } catch {
      // ignore malformed chunk
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      handleChunk(line);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) {
    for (const line of buffer.split(/\r?\n/)) {
      handleChunk(line);
    }
  }
}

export const api = {
  auth: {
    me: () => request<{ user: UserDto }>('/api/auth/me'),
    login: (identifier: string, password: string) =>
      request<{ user: UserDto }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      }),
    register: (username: string, email: string, password: string) =>
      request<{ user: UserDto }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ username, email, password }),
      }),
    logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
    updatePreferences: (patch: Partial<UserPreferences>) =>
      request<{ user: UserDto }>('/api/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
  },

  notebooks: {
    list: () =>
      request<{ notebooks: NotebookDto[]; counts: NotebookCounts; tags: TagCount[] }>(
        '/api/notebooks',
      ),
    create: (name: string, color?: string) =>
      request<{ notebook: NotebookDto }>('/api/notebooks', {
        method: 'POST',
        body: JSON.stringify({ name, color }),
      }),
    update: (id: string, patch: { name?: string; color?: string }) =>
      request<{ notebook: NotebookDto }>(`/api/notebooks/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/notebooks/${id}`, { method: 'DELETE' }),
  },

  documents: {
    list: (params: {
      scope?: string;
      notebookId?: string;
      tag?: string;
      q?: string;
      sort?: string;
    }) => {
      const qs = new URLSearchParams();
      if (params.scope) qs.set('scope', params.scope);
      if (params.notebookId) qs.set('notebookId', params.notebookId);
      if (params.tag) qs.set('tag', params.tag);
      if (params.q) qs.set('q', params.q);
      if (params.sort) qs.set('sort', params.sort);
      const query = qs.toString();
      return request<{ documents: DocumentSummaryDto[] }>(
        `/api/documents${query ? `?${query}` : ''}`,
      );
    },
    get: (id: string) => request<{ document: DocumentDto }>(`/api/documents/${id}`),
    create: (payload: {
      title?: string;
      contentHtml?: string;
      notebookId?: string | null;
      tags?: string[];
    }) =>
      request<{ document: DocumentDto }>('/api/documents', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (
      id: string,
      patch: {
        title?: string;
        contentHtml?: string;
        notebookId?: string | null;
        summary?: string;
        chapterGoal?: string;
        status?: DocumentStatus;
        tags?: string[];
        isStarred?: boolean;
      },
    ) =>
      request<{ document: DocumentDto }>(`/api/documents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    trash: (id: string) =>
      request<{ ok: boolean }>(`/api/documents/${id}/trash`, { method: 'POST' }),
    restore: (id: string) =>
      request<{ document: DocumentDto }>(`/api/documents/${id}/restore`, { method: 'POST' }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/documents/${id}`, { method: 'DELETE' }),
    reorder: (orderedIds: string[]) =>
      request<{ ok: boolean }>('/api/documents/reorder', {
        method: 'POST',
        body: JSON.stringify({ orderedIds }),
      }),
    snapshots: {
      list: (docId: string) =>
        request<{ snapshots: SnapshotSummaryDto[] }>(`/api/documents/${docId}/snapshots`),
      create: (docId: string, label?: string) =>
        request<{ snapshot: SnapshotDto }>(`/api/documents/${docId}/snapshots`, {
          method: 'POST',
          body: JSON.stringify({ label }),
        }),
      get: (docId: string, snapshotId: string) =>
        request<{ snapshot: SnapshotDto }>(`/api/documents/${docId}/snapshots/${snapshotId}`),
      restore: (docId: string, snapshotId: string) =>
        request<{ document: DocumentDto }>(
          `/api/documents/${docId}/snapshots/${snapshotId}/restore`,
          { method: 'POST' },
        ),
    },
  },

  ai: {
    getConfig: () => request<{ config: AiConfigDto }>('/api/ai/config'),
    saveConfig: (payload: {
      baseUrl: string;
      apiKey?: string;
      clearApiKey?: boolean;
      model: string;
      temperature: number;
      systemPrompt: string;
    }) =>
      request<{ config: AiConfigDto }>('/api/ai/config', {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    createProfile: (payload: {
      name: string;
      baseUrl: string;
      apiKey?: string;
      reuseCurrentKey?: boolean;
      model: string;
      temperature: number;
      systemPrompt: string;
    }) =>
      request<{ config: AiConfigDto }>('/api/ai/profiles', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    activateProfile: (profileId: string) =>
      request<{ config: AiConfigDto }>(`/api/ai/profiles/${encodeURIComponent(profileId)}/activate`, {
        method: 'POST',
      }),
    deleteProfile: (profileId: string) =>
      request<{ config: AiConfigDto }>(`/api/ai/profiles/${encodeURIComponent(profileId)}`, {
        method: 'DELETE',
      }),
    test: (payload?: { baseUrl?: string; apiKey?: string; model?: string }) =>
      request<{ ok: boolean; latencyMs: number; reply: string; model: string }>('/api/ai/test', {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      }),
    rewrite: (
      payload: {
        action: AiRewriteAction;
        text: string;
        tone?: AiTone;
        instruction?: string;
        contextBefore?: string;
        contextAfter?: string;
      },
      onEvent: (event: SseEvent) => void,
      signal?: AbortSignal,
    ) => streamPost('/api/ai/rewrite', payload, onEvent, signal),
    continueWrite: (
      payload: {
        mode: AiContinueMode;
        contextBefore: string;
        instruction?: string;
        title?: string;
        documentId?: string;
      },
      onEvent: (event: SseEvent) => void,
      signal?: AbortSignal,
    ) => streamPost('/api/ai/continue', payload, onEvent, signal),
    summarize: (
      documentId: string,
      payload: { documentTitle: string; documentContent: string },
    ) =>
      request<{ summary: string }>(`/api/ai/summarize/${documentId}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    consistencyCheck: (
      documentId: string,
      payload: { documentTitle: string; documentContent: string },
      onEvent: (event: SseEvent) => void,
      signal?: AbortSignal,
    ) => streamPost(`/api/ai/consistency-check/${documentId}`, payload, onEvent, signal),
    getChatHistory: (documentId: string) =>
      request<{ messages: AiMessageDto[] }>(`/api/ai/chat/${documentId}`),
    clearChatHistory: (documentId: string) =>
      request<{ ok: boolean }>(`/api/ai/chat/${documentId}`, { method: 'DELETE' }),
    sendChat: (
      documentId: string,
      payload: {
        prompt: string;
        actionType?: string;
        includeDocument: boolean;
        documentTitle: string;
        documentContent: string;
      },
      onEvent: (event: SseEvent) => void,
      signal?: AbortSignal,
    ) => streamPost(`/api/ai/chat/${documentId}`, payload, onEvent, signal),
  },

  lore: {
    listCards: (params?: { category?: string; q?: string }) => {
      const qs = new URLSearchParams();
      if (params?.category) qs.set('category', params.category);
      if (params?.q) qs.set('q', params.q);
      const query = qs.toString();
      return request<{ cards: LoreCardDto[] }>(`/api/lore/cards${query ? `?${query}` : ''}`);
    },
    createCard: (payload: {
      category: LoreCategory;
      name: string;
      aliases?: string[];
      summary?: string;
      content?: string;
      notebookId?: string | null;
    }) =>
      request<{ card: LoreCardDto }>('/api/lore/cards', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateCard: (
      id: string,
      patch: {
        category?: LoreCategory;
        name?: string;
        aliases?: string[];
        summary?: string;
        content?: string;
      },
    ) =>
      request<{ card: LoreCardDto }>(`/api/lore/cards/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    deleteCard: (id: string) =>
      request<{ ok: boolean }>(`/api/lore/cards/${id}`, { method: 'DELETE' }),
    getMessages: () => request<{ messages: LoreDiscussionMessageDto[] }>('/api/lore/messages'),
    clearMessages: () => request<{ ok: boolean }>('/api/lore/messages', { method: 'DELETE' }),
    discuss: (
      payload: {
        prompt: string;
        mode: LoreDiscussMode;
        cardIds: string[];
      },
      onEvent: (event: SseEvent) => void,
      signal?: AbortSignal,
    ) => streamPost('/api/lore/discuss', payload, onEvent, signal),
  },

  backup: {
    exportAll: () => request<WorkspaceBackupPayload>('/api/backup/export'),
    importAll: (payload: WorkspaceBackupPayload) =>
      request<{
        ok: boolean;
        importedNotebooks: number;
        importedDocuments: number;
        importedLore: number;
      }>('/api/backup/import', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    importDocx: (payload: { title: string; dataBase64: string; notebookId?: string | null }) =>
      request<{ document: DocumentDto }>('/api/backup/import-docx', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },

  threads: {
    list: (status?: string) =>
      request<{ threads: PlotThreadDto[] }>(
        `/api/threads${status ? `?status=${encodeURIComponent(status)}` : ''}`,
      ),
    create: (payload: {
      title: string;
      note?: string;
      status?: ThreadStatus;
      notebookId?: string | null;
      documentId?: string | null;
    }) =>
      request<{ thread: PlotThreadDto }>('/api/threads', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (
      id: string,
      patch: { title?: string; note?: string; status?: ThreadStatus },
    ) =>
      request<{ thread: PlotThreadDto }>(`/api/threads/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/threads/${id}`, { method: 'DELETE' }),
  },

  quickNotes: {
    list: () => request<{ notes: QuickNoteDto[] }>('/api/notes'),
    create: (payload: { content: string; tags?: string[] }) =>
      request<{ note: QuickNoteDto }>('/api/notes', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    remove: (id: string) =>
      request<{ ok: boolean }>(`/api/notes/${id}`, { method: 'DELETE' }),
  },

  workspace: {
    uploadImage: (mimeType: string, dataBase64: string) =>
      request<{ filename: string; url: string }>('/api/workspace/uploads', {
        method: 'POST',
        body: JSON.stringify({ mimeType, dataBase64 }),
      }),
    listStyles: () => request<{ styles: StyleSampleDto[] }>('/api/workspace/styles'),
    createStyle: (payload: { name: string; description?: string; excerpt: string }) =>
      request<{ style: StyleSampleDto }>('/api/workspace/styles', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    deleteStyle: (id: string) =>
      request<{ ok: boolean }>(`/api/workspace/styles/${id}`, { method: 'DELETE' }),
    getStats: () => request<WritingStatsDto>('/api/workspace/stats'),
    updateGoal: (dailyGoal: number) =>
      request<{ dailyGoal: number }>('/api/workspace/stats/goal', {
        method: 'PATCH',
        body: JSON.stringify({ dailyGoal }),
      }),
  },

  delivery: {
    listShares: (documentId: string) =>
      request<{ shares: ShareLinkDto[] }>(`/api/delivery/shares/${documentId}`),
    createShare: (documentId: string, payload: { password?: string; expiresDays?: number }) =>
      request<{ share: ShareLinkDto }>(`/api/delivery/shares/${documentId}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    deleteShare: (shareId: string) =>
      request<{ ok: boolean }>(`/api/delivery/shares/${shareId}`, { method: 'DELETE' }),
    downloadDocx: async (title: string, contentHtml: string) => {
      const fullUrl = `${API_BASE}/api/delivery/export/docx`;
      const res = await fetch(fullUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title, contentHtml }),
      });
      if (!res.ok) throw new Error('导出 Word 失败');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(title || '无标题文档').replace(/[\\/:*?"<>|]+/g, ' ').trim()}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    getNotebookExportUrl: (notebookId: string, format: 'md' | 'html' | 'docx') =>
      `${API_BASE}/api/delivery/export/notebook/${encodeURIComponent(notebookId)}?format=${format}`,
  },
};
