import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type {
  AiConfigDto,
  DocumentDto,
  DocumentStatus,
  DocumentSummaryDto,
  NotebookCounts,
  NotebookDto,
  TagCount,
  ThemeId,
  UserDto,
} from '../shared/types';
import { api, ApiError } from './lib/api';
import { markdownToHtml } from './lib/markdown';
import { AuthPage } from './components/AuthPage';
import { SidebarNav, type NavFilter } from './components/SidebarNav';
import { DocumentList } from './components/DocumentList';
import {
  EditorCanvas,
  type EditorCanvasHandle,
  type SaveStatus,
} from './components/EditorCanvas';
import { AiCompanionPanel } from './components/AiCompanionPanel';
import { AiSettingsModal } from './components/AiSettingsModal';
import { SnapshotsModal } from './components/SnapshotsModal';
import { LoreRoomView } from './components/LoreRoomView';
import { ConsistencyCheckModal } from './components/ConsistencyCheckModal';
import { SplitReferencePane } from './components/SplitReferencePane';
import { ThreadsView } from './components/ThreadsView';
import { QuickNotesModal } from './components/QuickNotesModal';
import { InsightsView } from './components/InsightsView';
import { ShareModal } from './components/ShareModal';
import { SharedArticleView } from './components/SharedArticleView';
import type { WorkspaceBackupPayload } from '../shared/types';

interface PendingDraft {
  title: string;
  contentHtml: string;
  tags: string[];
}

export function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [user, setUser] = useState<UserDto | null>(null);

  const [notebooks, setNotebooks] = useState<NotebookDto[]>([]);
  const [counts, setCounts] = useState<NotebookCounts>({
    all: 0,
    starred: 0,
    trash: 0,
    uncategorized: 0,
  });
  const [tags, setTags] = useState<TagCount[]>([]);

  const [activeFilter, setActiveFilter] = useState<NavFilter>({ type: 'all' });
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('updated_desc');

  const [docList, setDocList] = useState<DocumentSummaryDto[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [activeDoc, setActiveDoc] = useState<DocumentDto | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');

  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [splitOpen, setSplitOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [companionOpen, setCompanionOpen] = useState(false);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [consistencyOpen, setConsistencyOpen] = useState(false);
  const [quickNotesOpen, setQuickNotesOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const shareToken = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('share') || '';
  }, []);
  const [aiConfig, setAiConfig] = useState<AiConfigDto | null>(null);
  const [continueTriggerSeq, setContinueTriggerSeq] = useState(0);
  const [toast, setToast] = useState<{ text: string; type?: 'error' | 'info' } | null>(null);

  const editorRef = useRef<EditorCanvasHandle>(null);
  const pendingDraftRef = useRef<{ docId: string; draft: PendingDraft } | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const activeDocIdRef = useRef<string | null>(null);
  activeDocIdRef.current = activeDoc?.id ?? null;

  const showToast = useCallback((text: string, type: 'error' | 'info' = 'info') => {
    setToast({ text, type });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  }, []);

  // 应用主题
  const theme = user?.preferences.theme ?? 'mist';
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // 初次检查登录态
  useEffect(() => {
    api.auth
      .me()
      .then(({ user: u }) => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setAuthChecking(false));
  }, []);

  const refreshSidebarMeta = useCallback(async () => {
    const data = await api.notebooks.list();
    setNotebooks(data.notebooks);
    setCounts(data.counts);
    setTags(data.tags);
  }, []);

  const refreshAiConfig = useCallback(async () => {
    try {
      const { config } = await api.ai.getConfig();
      setAiConfig(config);
    } catch {
      // ignore
    }
  }, []);

  const fetchDocuments = useCallback(
    async (filter: NavFilter, q: string, sort: string) => {
      setLoadingDocs(true);
      try {
        const params: {
          scope?: string;
          notebookId?: string;
          tag?: string;
          q?: string;
          sort?: string;
        } = { q: q.trim() || undefined, sort };

        if (filter.type === 'all') params.scope = 'all';
        else if (filter.type === 'starred') params.scope = 'starred';
        else if (filter.type === 'trash') params.scope = 'trash';
        else if (filter.type === 'notebook') {
          params.scope = 'all';
          params.notebookId = filter.id;
        } else if (filter.type === 'tag') {
          params.scope = 'all';
          params.tag = filter.tag;
        }

        const { documents } = await api.documents.list(params);
        setDocList(documents);
        return documents;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setUser(null);
        }
        return [];
      } finally {
        setLoadingDocs(false);
      }
    },
    [],
  );

  // 登录成功后加载初始数据
  useEffect(() => {
    if (!user) return;
    void refreshSidebarMeta();
    void refreshAiConfig();
  }, [user, refreshSidebarMeta, refreshAiConfig]);

  // 筛选 / 搜索 / 排序变更时拉取列表（搜索轻微防抖）
  useEffect(() => {
    if (
      !user ||
      activeFilter.type === 'lore' ||
      activeFilter.type === 'threads' ||
      activeFilter.type === 'insights'
    ) {
      return;
    }
    const delay = searchQuery.trim() ? 220 : 0;
    const timer = window.setTimeout(() => {
      void fetchDocuments(activeFilter, searchQuery, sortBy).then((list) => {
        if (!activeDocIdRef.current && list.length > 0 && activeFilter.type !== 'trash') {
          void api.documents.get(list[0].id).then(({ document }) => setActiveDoc(document));
        }
      });
    }, delay);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, activeFilter, searchQuery, sortBy]);

  // 立即保存指定文档的草稿（防切换竞态串写）
  const flushSave = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingDraftRef.current;
    if (!pending) return;
    pendingDraftRef.current = null;
    setSaveStatus('saving');
    try {
      const { document: updated } = await api.documents.update(pending.docId, {
        title: pending.draft.title,
        contentHtml: pending.draft.contentHtml,
        tags: pending.draft.tags,
      });
      setSaveStatus('saved');
      setDocList((prev) =>
        prev.map((item) =>
          item.id === updated.id
            ? {
                ...item,
                title: updated.title,
                excerpt: updated.excerpt,
                tags: updated.tags,
                wordCount: updated.wordCount,
                charCount: updated.charCount,
                readingMinutes: updated.readingMinutes,
                updatedAt: updated.updatedAt,
              }
            : item,
        ),
      );
      if (activeDocIdRef.current === updated.id) {
        setActiveDoc((prev) =>
          prev && prev.id === updated.id
            ? {
                ...prev,
                wordCount: updated.wordCount,
                charCount: updated.charCount,
                readingMinutes: updated.readingMinutes,
                excerpt: updated.excerpt,
                tags: updated.tags,
                updatedAt: prev.updatedAt, // 不覆盖编辑器光标
              }
            : prev,
        );
      }
      void refreshSidebarMeta();
    } catch {
      setSaveStatus('error');
      showToast('自动保存失败，请检查网络连接', 'error');
    }
  }, [refreshSidebarMeta, showToast]);

  const handleDraftChange = useCallback(
    (docId: string, draft: PendingDraft) => {
      pendingDraftRef.current = { docId, draft };
      setSaveStatus('unsaved');
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        void flushSave();
      }, 800);
    },
    [flushSave],
  );

  // 关闭页面前尽力保存
  useEffect(() => {
    const onBeforeUnload = () => {
      const pending = pendingDraftRef.current;
      if (!pending) return;
      const apiBase = window.location.pathname.startsWith('/write') ? '/write' : '';
      void fetch(`${apiBase}/api/documents/${pending.docId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        keepalive: true,
        body: JSON.stringify(pending.draft),
      });
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // 全局快捷键：Ctrl+Shift+F 专注模式，Ctrl+Shift+A 伴侣，Ctrl+J 续写，Esc 退出专注
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFocusMode((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setCompanionOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setQuickNotesOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'j') {
        if (activeDocIdRef.current) {
          e.preventDefault();
          setContinueTriggerSeq((s) => s + 1);
        }
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flushSave();
        showToast('已同步保存到云端');
      } else if (e.key === 'Escape' && focusMode) {
        setFocusMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flushSave, focusMode, showToast]);

  const handleSelectDocument = async (id: string) => {
    if (id === activeDoc?.id) return;
    await flushSave();
    try {
      const { document } = await api.documents.get(id);
      setActiveDoc(document);
      setSaveStatus('saved');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '读取文章失败', 'error');
    }
  };

  const handleCreateDocument = async () => {
    await flushSave();
    const notebookId = activeFilter.type === 'notebook' ? activeFilter.id : null;
    try {
      const { document } = await api.documents.create({
        title: '无标题文档',
        contentHtml: '',
        notebookId,
      });
      if (activeFilter.type === 'trash' || activeFilter.type === 'starred') {
        setActiveFilter({ type: 'all' });
      }
      setActiveDoc(document);
      setSaveStatus('saved');
      await Promise.all([
        fetchDocuments(
          activeFilter.type === 'trash' || activeFilter.type === 'starred'
            ? { type: 'all' }
            : activeFilter,
          searchQuery,
          sortBy,
        ),
        refreshSidebarMeta(),
      ]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新建文章失败', 'error');
    }
  };

  const handleImportMarkdown = async (title: string, markdown: string) => {
    await flushSave();
    const contentHtml = markdownToHtml(markdown);
    const notebookId = activeFilter.type === 'notebook' ? activeFilter.id : null;
    try {
      const { document } = await api.documents.create({
        title,
        contentHtml,
        notebookId,
      });
      setActiveDoc(document);
      setSaveStatus('saved');
      showToast(`已导入《${title}》`);
      await Promise.all([fetchDocuments(activeFilter, searchQuery, sortBy), refreshSidebarMeta()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入失败', 'error');
    }
  };

  const handleToggleStarById = async (docId: string, nextStar: boolean) => {
    try {
      await api.documents.update(docId, { isStarred: nextStar });
      setDocList((prev) =>
        prev.map((d) => (d.id === docId ? { ...d, isStarred: nextStar } : d)),
      );
      if (activeDoc?.id === docId) {
        setActiveDoc((prev) => (prev ? { ...prev, isStarred: nextStar } : prev));
      }
      void refreshSidebarMeta();
      if (activeFilter.type === 'starred' && !nextStar) {
        void fetchDocuments(activeFilter, searchQuery, sortBy);
      }
    } catch {
      showToast('更新星标状态失败', 'error');
    }
  };

  const handleTrashDoc = async (docId: string) => {
    if (pendingDraftRef.current?.docId === docId) {
      pendingDraftRef.current = null;
    }
    await api.documents.trash(docId);
    showToast('已移入回收站');
    const updatedList = await fetchDocuments(activeFilter, searchQuery, sortBy);
    await refreshSidebarMeta();
    if (activeDoc?.id === docId) {
      if (updatedList.length > 0) {
        const { document } = await api.documents.get(updatedList[0].id);
        setActiveDoc(document);
      } else {
        setActiveDoc(null);
      }
    }
  };

  const handleRestoreDoc = async (docId: string) => {
    const { document } = await api.documents.restore(docId);
    showToast('文章已恢复');
    await Promise.all([fetchDocuments(activeFilter, searchQuery, sortBy), refreshSidebarMeta()]);
    if (activeDoc?.id === docId) {
      setActiveDoc(document);
    }
  };

  const handleDeleteForever = async (docId: string) => {
    await api.documents.remove(docId);
    showToast('文章已永久删除');
    await Promise.all([fetchDocuments(activeFilter, searchQuery, sortBy), refreshSidebarMeta()]);
    if (activeDoc?.id === docId) setActiveDoc(null);
  };

  const handleChangeNotebook = async (docId: string, notebookId: string | null) => {
    try {
      await api.documents.update(docId, { notebookId });
      setActiveDoc((prev) => (prev && prev.id === docId ? { ...prev, notebookId } : prev));
      await Promise.all([fetchDocuments(activeFilter, searchQuery, sortBy), refreshSidebarMeta()]);
    } catch {
      showToast('切换笔记本失败', 'error');
    }
  };

  const handleUpdateChapterMeta = async (
    docId: string,
    patch: { summary?: string; chapterGoal?: string; status?: DocumentStatus },
  ) => {
    try {
      const { document: updated } = await api.documents.update(docId, patch);
      setActiveDoc((prev) =>
        prev && prev.id === docId
          ? {
              ...prev,
              summary: updated.summary,
              chapterGoal: updated.chapterGoal,
              status: updated.status,
            }
          : prev,
      );
      setDocList((prev) =>
        prev.map((d) =>
          d.id === docId
            ? {
                ...d,
                summary: updated.summary,
                chapterGoal: updated.chapterGoal,
                status: updated.status,
              }
            : d,
        ),
      );
    } catch {
      showToast('更新章节元信息失败', 'error');
    }
  };

  const handleGenerateSummary = async (
    docId: string,
    title: string,
    text: string,
  ): Promise<string | null> => {
    try {
      const { summary } = await api.ai.summarize(docId, {
        documentTitle: title,
        documentContent: text,
      });
      setActiveDoc((prev) => (prev && prev.id === docId ? { ...prev, summary } : prev));
      setDocList((prev) => prev.map((d) => (d.id === docId ? { ...d, summary } : d)));
      showToast('已生成并保存本章前情摘要');
      return summary;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '生成摘要失败';
      showToast(msg, 'error');
      if (msg.includes('尚未配置 AI 模型')) setAiSettingsOpen(true);
      return null;
    }
  };

  const handleReorderDocuments = async (orderedIds: string[]) => {
    const idToDoc = new Map(docList.map((d) => [d.id, d]));
    const reordered = orderedIds
      .map((id) => idToDoc.get(id))
      .filter((d): d is DocumentSummaryDto => Boolean(d));
    setDocList(reordered);
    try {
      await api.documents.reorder(orderedIds);
      showToast('已保存章节顺序');
    } catch {
      showToast('保存排序失败', 'error');
      void fetchDocuments(activeFilter, searchQuery, sortBy);
    }
  };

  const handleConvertNoteToDoc = async (text: string) => {
    await flushSave();
    const firstLine = text.split('\n')[0]?.trim().slice(0, 28) || '灵感草稿';
    const html = text
      .split(/\n{2,}/)
      .map((p) => `<p>${p.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`)
      .join('');
    try {
      const { document } = await api.documents.create({
        title: firstLine,
        contentHtml: html,
        tags: ['灵感'],
      });
      setActiveFilter({ type: 'all' });
      setActiveDoc(document);
      setQuickNotesOpen(false);
      showToast(`已转为新文章《${firstLine}》`);
      await Promise.all([fetchDocuments({ type: 'all' }, '', sortBy), refreshSidebarMeta()]);
    } catch {
      showToast('创建文章失败', 'error');
    }
  };

  const handleApplyStylePrompt = async (stylePrompt: string) => {
    try {
      const { config } = await api.ai.saveConfig({
        baseUrl: aiConfig?.baseUrl ?? '',
        model: aiConfig?.model ?? '',
        temperature: aiConfig?.temperature ?? 0.7,
        systemPrompt: stylePrompt,
      });
      setAiConfig(config);
      showToast('已套用该文风样张到 AI 默认写作风格');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '套用文风失败', 'error');
    }
  };

  const handleActivateProfile = async (profileId: string) => {
    try {
      const { config } = await api.ai.activateProfile(profileId);
      setAiConfig(config);
      const active = config.profiles.find((p) => p.id === config.activeProfileId);
      showToast(active ? `已切换模型档位：${active.name}` : '已切回默认模型配置');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '切换模型失败', 'error');
    }
  };

  const handleCreateNotebook = async (name: string, color: string) => {
    await api.notebooks.create(name, color);
    await refreshSidebarMeta();
  };

  const handleRenameNotebook = async (id: string, name: string) => {
    await api.notebooks.update(id, { name });
    await refreshSidebarMeta();
  };

  const handleDeleteNotebook = async (id: string) => {
    await api.notebooks.remove(id);
    if (activeFilter.type === 'notebook' && activeFilter.id === id) {
      setActiveFilter({ type: 'all' });
    }
    await Promise.all([fetchDocuments(activeFilter, searchQuery, sortBy), refreshSidebarMeta()]);
  };

  const handleChangeTheme = async (nextTheme: ThemeId) => {
    if (!user) return;
    setUser({ ...user, preferences: { ...user.preferences, theme: nextTheme } });
    try {
      const { user: updated } = await api.auth.updatePreferences({ theme: nextTheme });
      setUser(updated);
    } catch {
      // ignore
    }
  };

  const handleToggleFontFamily = async () => {
    if (!user) return;
    const nextFont = user.preferences.fontFamily === 'serif' ? 'sans' : 'serif';
    setUser({ ...user, preferences: { ...user.preferences, fontFamily: nextFont } });
    try {
      const { user: updated } = await api.auth.updatePreferences({ fontFamily: nextFont });
      setUser(updated);
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    await flushSave();
    await api.auth.logout();
    setUser(null);
    setActiveDoc(null);
    setDocList([]);
    setNotebooks([]);
    setAiConfig(null);
  };

  const handleExportBackup = async () => {
    await flushSave();
    try {
      const payload = await api.backup.exportAll();
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `qingjian-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`已导出 ${payload.documents.length} 篇文章与 ${payload.loreCards.length} 张设定卡`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导出备份失败', 'error');
    }
  };

  const handleImportBackup = async (files: File[]) => {
    await flushSave();
    let importedDocs = 0;
    let importedLore = 0;
    let lastCreatedDoc: DocumentDto | null = null;
    const targetNb = activeFilter.type === 'notebook' ? activeFilter.id : null;

    const escapePlain = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    try {
      for (const file of files) {
        const nameLower = file.name.toLowerCase();
        const baseTitle = file.name.replace(/\.[^.]+$/, '').trim() || '导入文章';

        if (nameLower.endsWith('.docx')) {
          const buf = await file.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let binary = '';
          for (let i = 0; i < bytes.byteLength; i += 1) {
            binary += String.fromCharCode(bytes[i]);
          }
          const dataBase64 = btoa(binary);
          const { document } = await api.backup.importDocx({
            title: baseTitle,
            dataBase64,
            notebookId: targetNb,
          });
          lastCreatedDoc = document;
          importedDocs += 1;
          continue;
        }

        if (nameLower.endsWith('.doc')) {
          showToast('暂不支持旧版 .doc 二进制格式，请先在 Word 中另存为 .docx', 'error');
          continue;
        }

        const rawText = await file.text();

        if (nameLower.endsWith('.json')) {
          const parsed = JSON.parse(rawText) as Partial<WorkspaceBackupPayload>;
          if (parsed && parsed.format === 'qingjian-backup-v1') {
            const res = await api.backup.importAll(parsed as WorkspaceBackupPayload);
            importedDocs += res.importedDocuments;
            importedLore += res.importedLore;
          } else {
            // 兼容通用 JSON 数组或单对象（自动识别为文章或设定）
            const contentHtml = `<pre><code>${escapePlain(JSON.stringify(parsed, null, 2))}</code></pre>`;
            const { document } = await api.documents.create({
              title: baseTitle,
              contentHtml,
              notebookId: targetNb,
              tags: ['导入'],
            });
            lastCreatedDoc = document;
            importedDocs += 1;
          }
        } else if (nameLower.endsWith('.md') || nameLower.endsWith('.markdown')) {
          const contentHtml = markdownToHtml(rawText);
          const { document } = await api.documents.create({
            title: baseTitle,
            contentHtml,
            notebookId: targetNb,
            tags: ['Markdown'],
          });
          lastCreatedDoc = document;
          importedDocs += 1;
        } else if (nameLower.endsWith('.html') || nameLower.endsWith('.htm')) {
          const parser = new DOMParser();
          const parsedDoc = parser.parseFromString(rawText, 'text/html');
          parsedDoc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());
          const htmlTitle = parsedDoc.title?.trim() || baseTitle;
          const articleEl = parsedDoc.querySelector('article') || parsedDoc.body;
          const contentHtml = articleEl ? articleEl.innerHTML.trim() : rawText;
          const { document } = await api.documents.create({
            title: htmlTitle.slice(0, 120),
            contentHtml,
            notebookId: targetNb,
            tags: ['HTML'],
          });
          lastCreatedDoc = document;
          importedDocs += 1;
        } else if (nameLower.endsWith('.csv')) {
          const rows = rawText
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => `<p>${escapePlain(line)}</p>`)
            .join('');
          const { document } = await api.documents.create({
            title: baseTitle,
            contentHtml: rows,
            notebookId: targetNb,
            tags: ['CSV'],
          });
          lastCreatedDoc = document;
          importedDocs += 1;
        } else {
          // .txt 或其他纯文本格式：按空行拆分为段落
          const paragraphs = rawText
            .replace(/\r\n/g, '\n')
            .split(/\n{2,}/)
            .map((p) => p.trim())
            .filter(Boolean)
            .map((p) => `<p>${escapePlain(p).replace(/\n/g, '<br>')}</p>`)
            .join('');
          const { document } = await api.documents.create({
            title: baseTitle,
            contentHtml: paragraphs,
            notebookId: targetNb,
            tags: ['文本'],
          });
          lastCreatedDoc = document;
          importedDocs += 1;
        }
      }

      if (lastCreatedDoc) {
        setActiveDoc(lastCreatedDoc);
        setSaveStatus('saved');
        if (activeFilter.type === 'lore' || activeFilter.type === 'trash') {
          setActiveFilter({ type: 'all' });
        }
      }

      showToast(
        importedLore > 0
          ? `导入完成：${importedDocs} 篇文章、${importedLore} 张设定卡`
          : `已成功导入 ${importedDocs} 篇文章`,
      );
      await Promise.all([
        refreshSidebarMeta(),
        fetchDocuments(
          activeFilter.type === 'lore' || activeFilter.type === 'trash'
            ? { type: 'all' }
            : activeFilter,
          searchQuery,
          sortBy,
        ),
      ]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入失败，请确认文件格式', 'error');
    }
  };

  const listTitle = useMemo(() => {
    if (activeFilter.type === 'all') return '全部文章';
    if (activeFilter.type === 'starred') return '星标收藏';
    if (activeFilter.type === 'trash') return '回收站';
    if (activeFilter.type === 'lore') return '设定讨论室';
    if (activeFilter.type === 'threads') return '伏笔清单';
    if (activeFilter.type === 'insights') return '统计与文风';
    if (activeFilter.type === 'tag') return `# ${activeFilter.tag}`;
    const nb = notebooks.find((n) => n.id === activeFilter.id);
    return nb ? nb.name : '笔记本';
  }, [activeFilter, notebooks]);

  const activeProfile = aiConfig?.profiles?.find((p) => p.id === aiConfig.activeProfileId);
  const aiConfigured = Boolean(
    activeProfile || (aiConfig?.baseUrl && aiConfig?.model) || aiConfig?.serverDefaultAvailable,
  );
  const modelLabel = activeProfile
    ? `${activeProfile.name} · ${activeProfile.model}`
    : aiConfig?.baseUrl && aiConfig?.model
      ? aiConfig.model
      : aiConfig?.serverDefaultModel || '';

  if (shareToken) {
    return <SharedArticleView token={shareToken} />;
  }

  if (authChecking) {
    return (
      <div
        className="h-screen flex items-center justify-center gap-2 text-sm"
        style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-muted)' }}
      >
        <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--accent)' }} />
        正在开启清笺…
      </div>
    );
  }

  if (!user) {
    return <AuthPage onSuccess={(u) => setUser(u)} />;
  }

  return (
    <div className="h-screen w-screen flex overflow-hidden">
      {!focusMode && sidebarVisible && (
        <SidebarNav
          user={user}
          notebooks={notebooks}
          counts={counts}
          tags={tags}
          activeFilter={activeFilter}
          theme={theme}
          aiConfigured={aiConfigured}
          onSelectFilter={(filter) => setActiveFilter(filter)}
          onCreateDocument={() => void handleCreateDocument()}
          onCreateNotebook={handleCreateNotebook}
          onRenameNotebook={handleRenameNotebook}
          onDeleteNotebook={handleDeleteNotebook}
          onChangeTheme={(t) => void handleChangeTheme(t)}
          onOpenAiSettings={() => setAiSettingsOpen(true)}
          onOpenQuickNotes={() => setQuickNotesOpen(true)}
          onExportBackup={() => void handleExportBackup()}
          onImportBackup={(files) => void handleImportBackup(files)}
          onLogout={() => void handleLogout()}
        />
      )}

      {activeFilter.type === 'lore' ? (
        <LoreRoomView
          modelLabel={modelLabel}
          profiles={aiConfig?.profiles ?? []}
          activeProfileId={aiConfig?.activeProfileId ?? ''}
          onActivateProfile={(id) => void handleActivateProfile(id)}
          onNeedAiConfig={() => setAiSettingsOpen(true)}
          onToast={showToast}
        />
      ) : activeFilter.type === 'threads' ? (
        <ThreadsView
          documents={docList}
          onOpenDocument={(docId) => {
            setActiveFilter({ type: 'all' });
            void handleSelectDocument(docId);
          }}
          onToast={showToast}
        />
      ) : activeFilter.type === 'insights' ? (
        <InsightsView
          currentTitle={editorRef.current?.getCurrentDraft().title ?? activeDoc?.title ?? ''}
          currentText={editorRef.current?.getCurrentDraft().contentText ?? activeDoc?.contentText ?? ''}
          onApplyStylePrompt={(p) => void handleApplyStylePrompt(p)}
          onToast={showToast}
        />
      ) : (
        <>
          {!focusMode && sidebarVisible && (
            <DocumentList
              title={listTitle}
              documents={docList}
              selectedId={activeDoc?.id ?? null}
              isTrashView={activeFilter.type === 'trash'}
              searchQuery={searchQuery}
              sortBy={sortBy}
              loading={loadingDocs}
              onSearchChange={setSearchQuery}
              onSortChange={setSortBy}
              onSelect={(id) => void handleSelectDocument(id)}
              onToggleStar={(doc) => void handleToggleStarById(doc.id, !doc.isStarred)}
              onTrash={(id) => void handleTrashDoc(id)}
              onRestore={(id) => void handleRestoreDoc(id)}
              onDeleteForever={(id) => void handleDeleteForever(id)}
              onReorder={(ids) => void handleReorderDocuments(ids)}
            />
          )}

          {!focusMode && splitOpen && (
            <SplitReferencePane
              documents={docList}
              currentDocumentId={activeDoc?.id ?? null}
              onInsertText={(text) => {
                editorRef.current?.insertAtEnd(text);
                showToast('已引用插入文末');
              }}
              onClose={() => setSplitOpen(false)}
            />
          )}

          <EditorCanvas
            ref={editorRef}
            document={activeDoc}
            notebooks={notebooks}
            saveStatus={saveStatus}
            focusMode={focusMode}
            sidebarVisible={sidebarVisible}
            splitOpen={splitOpen}
            companionOpen={companionOpen}
            fontFamily={user.preferences.fontFamily}
            fontSize={user.preferences.fontSize}
            lineHeight={user.preferences.lineHeight}
            continueTriggerSeq={continueTriggerSeq}
            onToggleSidebar={() => setSidebarVisible((v) => !v)}
            onToggleSplit={() => setSplitOpen((v) => !v)}
            onToggleFocusMode={() => setFocusMode((v) => !v)}
            onToggleCompanion={() => setCompanionOpen((v) => !v)}
            onToggleFontFamily={() => void handleToggleFontFamily()}
            onOpenSnapshots={() => {
              void flushSave().then(() => setSnapshotsOpen(true));
            }}
            onOpenShare={() => {
              void flushSave().then(() => setShareOpen(true));
            }}
            onOpenConsistencyCheck={() => {
              void flushSave().then(() => setConsistencyOpen(true));
            }}
            onOpenAiSettings={() => setAiSettingsOpen(true)}
            onDraftChange={handleDraftChange}
            onUpdateChapterMeta={(id, patch) => void handleUpdateChapterMeta(id, patch)}
            onGenerateSummary={handleGenerateSummary}
            onChangeNotebook={(id, nbId) => void handleChangeNotebook(id, nbId)}
            onToggleStar={(id, star) => void handleToggleStarById(id, star)}
            onRestoreTrashed={(id) => void handleRestoreDoc(id)}
            onImportMarkdown={(t, md) => void handleImportMarkdown(t, md)}
            onCreateDocument={() => void handleCreateDocument()}
          />

          {!focusMode && companionOpen && (
            <AiCompanionPanel
              documentId={activeDoc?.id ?? null}
              documentTitle={editorRef.current?.getCurrentDraft().title ?? activeDoc?.title ?? ''}
              documentText={
                editorRef.current?.getCurrentDraft().contentText ?? activeDoc?.contentText ?? ''
              }
              wordCount={activeDoc?.wordCount ?? 0}
              modelLabel={modelLabel}
              profiles={aiConfig?.profiles ?? []}
              activeProfileId={aiConfig?.activeProfileId ?? ''}
              onActivateProfile={(id) => void handleActivateProfile(id)}
              onInsertAtEnd={(text) => {
                editorRef.current?.insertAtEnd(text);
                showToast('已插入文末');
              }}
              onClose={() => setCompanionOpen(false)}
              onNeedAiConfig={() => setAiSettingsOpen(true)}
            />
          )}
        </>
      )}

      <AiSettingsModal
        open={aiSettingsOpen}
        onClose={() => setAiSettingsOpen(false)}
        onSaved={(cfg) => {
          setAiConfig(cfg);
          showToast('AI 模型设置已保存');
        }}
      />

      <ShareModal
        open={shareOpen}
        documentId={activeDoc?.id ?? null}
        documentTitle={editorRef.current?.getCurrentDraft().title ?? activeDoc?.title ?? ''}
        onClose={() => setShareOpen(false)}
        onToast={showToast}
      />

      <QuickNotesModal
        open={quickNotesOpen}
        hasActiveDoc={Boolean(activeDoc && !activeDoc.isTrashed)}
        onClose={() => setQuickNotesOpen(false)}
        onInsertIntoDoc={(text) => {
          editorRef.current?.insertAtEnd(text);
          showToast('已插入文末');
        }}
        onConvertToDoc={(text) => void handleConvertNoteToDoc(text)}
        onToast={showToast}
      />

      <ConsistencyCheckModal
        open={consistencyOpen}
        documentId={activeDoc?.id ?? null}
        documentTitle={editorRef.current?.getCurrentDraft().title ?? activeDoc?.title ?? ''}
        documentContent={
          editorRef.current?.getCurrentDraft().contentText ?? activeDoc?.contentText ?? ''
        }
        onClose={() => setConsistencyOpen(false)}
        onNeedAiConfig={() => setAiSettingsOpen(true)}
      />

      <SnapshotsModal
        open={snapshotsOpen}
        documentId={activeDoc?.id ?? null}
        onClose={() => setSnapshotsOpen(false)}
        onRestored={(restoredDoc) => {
          pendingDraftRef.current = null;
          setActiveDoc(restoredDoc);
          setSaveStatus('saved');
          showToast('已恢复到指定版本，原内容已自动备份');
          void fetchDocuments(activeFilter, searchQuery, sortBy);
        }}
      />

      {toast && (
        <div
          className="no-print fixed bottom-10 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full text-xs font-medium border animate-fade-up"
          style={{
            backgroundColor: toast.type === 'error' ? 'var(--danger-soft)' : 'var(--bg-elevated)',
            color: toast.type === 'error' ? 'var(--danger)' : 'var(--text-primary)',
            borderColor: toast.type === 'error' ? 'var(--danger)' : 'var(--border-strong)',
            boxShadow: 'var(--shadow-float)',
          }}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
