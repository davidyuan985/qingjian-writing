import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/server/app.js';

function startMockOpenAiServer(): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      if (req.method !== 'POST' || !req.url?.endsWith('/chat/completions')) {
        res.writeHead(404);
        res.end();
        return;
      }

      let rawBody = '';
      for await (const chunk of req) {
        rawBody += chunk;
      }
      const body = JSON.parse(rawBody || '{}') as {
        stream?: boolean;
        model?: string;
        messages?: Array<{ role: string; content: string }>;
      };

      if (!body.stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            model: body.model || 'mock-model',
            choices: [{ message: { content: '连接成功' } }],
          }),
        );
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      const chunks = ['清风', '拂过', '纸面，', '文字渐次舒展。'];
      for (const piece of chunks) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
      }
      res.write('data: [DONE]\n\n');
      res.end();
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      assert(addr && typeof addr !== 'string');
      resolve({
        url: `http://127.0.0.1:${addr.port}/v1`,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

class CookieClient {
  private baseUrl: string;
  private cookie = '';

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  async fetch(pathUrl: string, init: RequestInit = {}) {
    const headers: Record<string, string> = {
      ...(init.headers as Record<string, string> | undefined),
    };
    if (this.cookie) headers.Cookie = this.cookie;
    if (init.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${this.baseUrl}${pathUrl}`, {
      ...init,
      headers,
    });
    const setCookie = res.headers.getSetCookie?.() ?? [];
    if (setCookie.length > 0) {
      const first = setCookie[0].split(';')[0];
      if (first.endsWith('=')) {
        this.cookie = '';
      } else {
        this.cookie = first;
      }
    }
    return res;
  }
}

async function readSseDeltas(res: Response): Promise<{ text: string; done: boolean }> {
  const raw = await res.text();
  let text = '';
  let done = false;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    const data = JSON.parse(line.slice(5).trim()) as { delta?: string; done?: boolean; error?: string };
    assert.equal(data.error, undefined, `Unexpected SSE error: ${data.error}`);
    if (data.delta) text += data.delta;
    if (data.done) done = true;
  }
  return { text, done };
}

describe('清笺 QingJian API 集成测试', () => {
  let tmpDir = '';
  let apiServer: http.Server;
  let apiBaseUrl = '';
  let dbHandle: { close: () => void };
  let mockAi: { url: string; close: () => Promise<void> };

  let alice: CookieClient;
  let bob: CookieClient;
  let aliceDocId = '';
  let aliceNotebookId = '';

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qingjian-test-'));
    mockAi = await startMockOpenAiServer();

    const { app, db } = createApp({
      dataDir: tmpDir,
      dbPath: path.join(tmpDir, 'test.db'),
      appSecret: 'test-secret-key-at-least-32-chars-long',
      nodeEnv: 'test',
    });
    dbHandle = db;

    await new Promise<void>((resolve) => {
      apiServer = app.listen(0, '127.0.0.1', () => {
        const addr = apiServer.address();
        assert(addr && typeof addr !== 'string');
        apiBaseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    alice = new CookieClient(apiBaseUrl);
    bob = new CookieClient(apiBaseUrl);
  });

  after(async () => {
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    await mockAi.close();
    dbHandle.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('健康检查与未登录拦截', async () => {
    const health = await fetch(`${apiBaseUrl}/api/health`);
    assert.equal(health.status, 200);
    const body = (await health.json()) as { ok: boolean };
    assert.equal(body.ok, true);

    const me = await alice.fetch('/api/auth/me');
    assert.equal(me.status, 401);
  });

  it('多用户注册、登录、偏好设置', async () => {
    const regA = await alice.fetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: '林间客',
        email: 'alice@example.com',
        password: 'password123',
      }),
    });
    assert.equal(regA.status, 201);
    const dataA = (await regA.json()) as { user: { username: string } };
    assert.equal(dataA.user.username, '林间客');

    // 新用户应有欢迎文档
    const docsRes = await alice.fetch('/api/documents');
    assert.equal(docsRes.status, 200);
    const docsJson = (await docsRes.json()) as { documents: Array<{ id: string; title: string }> };
    assert.ok(docsJson.documents.length >= 1);

    // 登出后用用户名重新登录
    const logoutRes = await alice.fetch('/api/auth/logout', { method: 'POST' });
    assert.equal(logoutRes.status, 200);

    const meAfterLogout = await alice.fetch('/api/auth/me');
    assert.equal(meAfterLogout.status, 401);

    const loginRes = await alice.fetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: '林间客', password: 'password123' }),
    });
    assert.equal(loginRes.status, 200);

    // 切换主题偏好
    const prefRes = await alice.fetch('/api/auth/preferences', {
      method: 'PATCH',
      body: JSON.stringify({ theme: 'paper', fontFamily: 'serif' }),
    });
    assert.equal(prefRes.status, 200);
    const prefData = (await prefRes.json()) as { user: { preferences: { theme: string } } };
    assert.equal(prefData.user.preferences.theme, 'paper');

    // 注册第二个用户 Bob
    const regB = await bob.fetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: 'bob',
        email: 'bob@example.com',
        password: 'password456',
      }),
    });
    assert.equal(regB.status, 201);
  });

  it('笔记本与文档 CRUD、搜索、星标、回收站与多用户隔离', async () => {
    const nbRes = await alice.fetch('/api/notebooks', {
      method: 'POST',
      body: JSON.stringify({ name: '散文集', color: '#4F7D9B' }),
    });
    assert.equal(nbRes.status, 201);
    const nbData = (await nbRes.json()) as { notebook: { id: string } };
    aliceNotebookId = nbData.notebook.id;

    const createDocRes = await alice.fetch('/api/documents', {
      method: 'POST',
      body: JSON.stringify({
        notebookId: aliceNotebookId,
        title: '春夜读雨',
        contentHtml: '<p>窗外细雨如丝，案头一盏清茶。</p>',
        tags: ['春雨', '随笔'],
      }),
    });
    assert.equal(createDocRes.status, 201);
    const docData = (await createDocRes.json()) as { document: { id: string; wordCount: number } };
    aliceDocId = docData.document.id;
    assert.ok(docData.document.wordCount > 10);

    // 搜索匹配
    const searchRes = await alice.fetch('/api/documents?q=' + encodeURIComponent('清茶'));
    const searchJson = (await searchRes.json()) as { documents: Array<{ id: string }> };
    assert.equal(searchJson.documents.length, 1);
    assert.equal(searchJson.documents[0].id, aliceDocId);

    // Bob 无法读取/修改/删除 Alice 的文档与笔记本
    assert.equal((await bob.fetch(`/api/documents/${aliceDocId}`)).status, 404);
    assert.equal(
      (
        await bob.fetch(`/api/documents/${aliceDocId}`, {
          method: 'PATCH',
          body: JSON.stringify({ title: '越权修改' }),
        })
      ).status,
      404,
    );
    assert.equal((await bob.fetch(`/api/notebooks/${aliceNotebookId}`, { method: 'DELETE' })).status, 404);
    assert.equal((await bob.fetch(`/api/ai/chat/${aliceDocId}`)).status, 404);

    // 星标 + 软删除 + 恢复
    await alice.fetch(`/api/documents/${aliceDocId}`, {
      method: 'PATCH',
      body: JSON.stringify({ isStarred: true }),
    });
    await alice.fetch(`/api/documents/${aliceDocId}/trash`, { method: 'POST' });
    const trashJson = (await (await alice.fetch('/api/documents?scope=trash')).json()) as {
      documents: Array<{ id: string }>;
    };
    assert.equal(trashJson.documents.some((d) => d.id === aliceDocId), true);

    await alice.fetch(`/api/documents/${aliceDocId}/restore`, { method: 'POST' });
    const restoredJson = (await (await alice.fetch(`/api/documents/${aliceDocId}`)).json()) as {
      document: { isTrashed: boolean };
    };
    assert.equal(restoredJson.document.isTrashed, false);
  });

  it('历史快照创建与恢复（自动留存恢复前备份）', async () => {
    const snapRes = await alice.fetch(`/api/documents/${aliceDocId}/snapshots`, {
      method: 'POST',
      body: JSON.stringify({ label: '初稿备份' }),
    });
    assert.equal(snapRes.status, 201);
    const { snapshot } = (await snapRes.json()) as { snapshot: { id: string } };

    // 修改正文
    await alice.fetch(`/api/documents/${aliceDocId}`, {
      method: 'PATCH',
      body: JSON.stringify({ contentHtml: '<p>这是修改后的新正文内容。</p>' }),
    });

    // 恢复初稿
    const restoreRes = await alice.fetch(
      `/api/documents/${aliceDocId}/snapshots/${snapshot.id}/restore`,
      { method: 'POST' },
    );
    assert.equal(restoreRes.status, 200);
    const { document } = (await restoreRes.json()) as { document: { contentText: string } };
    assert.ok(document.contentText.includes('窗外细雨如丝'));

    // 检查是否自动生成「恢复前备份」
    const listRes = await alice.fetch(`/api/documents/${aliceDocId}/snapshots`);
    const listJson = (await listRes.json()) as { snapshots: Array<{ label: string }> };
    assert.ok(listJson.snapshots.some((s) => s.label === '恢复前备份'));
  });

  it('AI 配置加密保存、连通性测试与 SSE 流式改写/续写/对话持久化', async () => {
    const saveRes = await alice.fetch('/api/ai/config', {
      method: 'PUT',
      body: JSON.stringify({
        baseUrl: mockAi.url,
        apiKey: 'mock-' + 'key-for-unit-test-123456',
        model: 'mock-writer-v1',
        temperature: 0.6,
        systemPrompt: '保持清新简净。',
      }),
    });
    assert.equal(saveRes.status, 200);
    const saved = (await saveRes.json()) as {
      config: { hasApiKey: boolean; apiKeyMasked: string };
    };
    assert.equal(saved.config.hasApiKey, true);
    assert.ok(!saved.config.apiKeyMasked.includes('123456'));

    const testRes = await alice.fetch('/api/ai/test', { method: 'POST', body: JSON.stringify({}) });
    assert.equal(testRes.status, 200);
    const testJson = (await testRes.json()) as { ok: boolean; reply: string };
    assert.equal(testJson.ok, true);
    assert.equal(testJson.reply, '连接成功');

    // 流式改写
    const rewriteRes = await alice.fetch('/api/ai/rewrite', {
      method: 'POST',
      body: JSON.stringify({ action: 'polish', text: '今天天气不错。' }),
    });
    assert.equal(rewriteRes.status, 200);
    const rewriteOut = await readSseDeltas(rewriteRes);
    assert.equal(rewriteOut.done, true);
    assert.equal(rewriteOut.text, '清风拂过纸面，文字渐次舒展。');

    // 流式续写
    const continueRes = await alice.fetch('/api/ai/continue', {
      method: 'POST',
      body: JSON.stringify({ mode: 'continue', contextBefore: '窗外下起小雨', title: '春夜读雨' }),
    });
    assert.equal(continueRes.status, 200);
    const continueOut = await readSseDeltas(continueRes);
    assert.equal(continueOut.done, true);
    assert.ok(continueOut.text.length > 0);

    // 伴侣对话 SSE 并验证历史持久化
    const chatRes = await alice.fetch(`/api/ai/chat/${aliceDocId}`, {
      method: 'POST',
      body: JSON.stringify({
        prompt: '请帮我总结这篇文字',
        includeDocument: true,
        documentTitle: '春夜读雨',
        documentContent: '窗外细雨如丝，案头一盏清茶。',
      }),
    });
    assert.equal(chatRes.status, 200);
    const chatOut = await readSseDeltas(chatRes);
    assert.equal(chatOut.done, true);

    const historyRes = await alice.fetch(`/api/ai/chat/${aliceDocId}`);
    const historyJson = (await historyRes.json()) as {
      messages: Array<{ role: string; content: string }>;
    };
    assert.equal(historyJson.messages.length, 2);
    assert.equal(historyJson.messages[0].role, 'user');
    assert.equal(historyJson.messages[1].role, 'assistant');
  });

  it('Phase 1：章节元信息、AI 摘要生成、设定一致性巡检与多模型档位切换', async () => {
    // 更新章节目标与状态
    const patchRes = await alice.fetch(`/api/documents/${aliceDocId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        chapterGoal: '在雨夜茶馆交代怀表线索',
        status: 'revising',
      }),
    });
    assert.equal(patchRes.status, 200);
    const patched = (await patchRes.json()) as {
      document: { chapterGoal: string; status: string };
    };
    assert.equal(patched.document.chapterGoal, '在雨夜茶馆交代怀表线索');
    assert.equal(patched.document.status, 'revising');

    // AI 一键生成并保存前情摘要
    const sumRes = await alice.fetch(`/api/ai/summarize/${aliceDocId}`, {
      method: 'POST',
      body: JSON.stringify({
        documentTitle: '春夜读雨',
        documentContent: '窗外细雨如丝，案头一盏清茶，主角摩挲着旧怀表。',
      }),
    });
    assert.equal(sumRes.status, 200);
    const sumJson = (await sumRes.json()) as { summary: string };
    assert.equal(sumJson.summary, '清风拂过纸面，文字渐次舒展。');

    // 确认摘要已持久化到文档
    const docCheck = (await (await alice.fetch(`/api/documents/${aliceDocId}`)).json()) as {
      document: { summary: string };
    };
    assert.equal(docCheck.document.summary, '清风拂过纸面，文字渐次舒展。');

    // 新建设定卡并执行一致性巡检 SSE
    const cardRes = await alice.fetch('/api/lore/cards', {
      method: 'POST',
      body: JSON.stringify({
        category: 'character',
        name: '沈清言',
        aliases: ['清言'],
        summary: '沉默寡言的古籍修复师',
        content: '从不喝咖啡，只喝绿茶。',
      }),
    });
    assert.equal(cardRes.status, 201);

    const checkRes = await alice.fetch(`/api/ai/consistency-check/${aliceDocId}`, {
      method: 'POST',
      body: JSON.stringify({
        documentTitle: '春夜读雨',
        documentContent: '沈清言端起一杯清茶，望着窗外细雨。',
      }),
    });
    assert.equal(checkRes.status, 200);
    const checkOut = await readSseDeltas(checkRes);
    assert.equal(checkOut.done, true);
    assert.ok(checkOut.text.length > 0);

    // 多模型档位创建、切换与删除
    const profRes = await alice.fetch('/api/ai/profiles', {
      method: 'POST',
      body: JSON.stringify({
        name: '深度推理档',
        baseUrl: mockAi.url,
        reuseCurrentKey: true,
        model: 'mock-reasoning-v2',
        temperature: 0.4,
        systemPrompt: '严谨分析逻辑。',
      }),
    });
    assert.equal(profRes.status, 201);
    const profJson = (await profRes.json()) as {
      config: { activeProfileId: string; profiles: Array<{ id: string; name: string }> };
    };
    assert.equal(profJson.config.profiles.length, 1);
    const profileId = profJson.config.profiles[0].id;
    assert.equal(profJson.config.activeProfileId, profileId);

    // 切回默认配置
    const resetRes = await alice.fetch('/api/ai/profiles/default/activate', { method: 'POST' });
    assert.equal(resetRes.status, 200);
    const resetJson = (await resetRes.json()) as { config: { activeProfileId: string } };
    assert.equal(resetJson.config.activeProfileId, '');

    // 删除档位
    const delRes = await alice.fetch(`/api/ai/profiles/${profileId}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const delJson = (await delRes.json()) as { config: { profiles: unknown[] } };
    assert.equal(delJson.config.profiles.length, 0);
  });

  it('Phase 2：章节拖拽排序、伏笔清单 CRUD、闪念便签 CRUD 与用户隔离', async () => {
    // 伏笔清单 CRUD
    const thRes = await alice.fetch('/api/threads', {
      method: 'POST',
      body: JSON.stringify({
        title: '旧怀表内盖刻字',
        note: '计划在第 5 章揭晓是母亲留下的暗号',
        documentId: aliceDocId,
      }),
    });
    assert.equal(thRes.status, 201);
    const { thread } = (await thRes.json()) as { thread: { id: string; status: string } };
    assert.equal(thread.status, 'planted');

    // Bob 无法修改 Alice 的伏笔
    assert.equal(
      (
        await bob.fetch(`/api/threads/${thread.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'resolved' }),
        })
      ).status,
      404,
    );

    const thPatch = await alice.fetch(`/api/threads/${thread.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'resolved' }),
    });
    assert.equal(thPatch.status, 200);
    const patchedThread = (await thPatch.json()) as { thread: { status: string } };
    assert.equal(patchedThread.thread.status, 'resolved');

    // 闪念便签 CRUD
    const noteRes = await alice.fetch('/api/notes', {
      method: 'POST',
      body: JSON.stringify({ content: '雨声停在第三声更鼓之后，檐角滴下一滴冷光。' }),
    });
    assert.equal(noteRes.status, 201);
    const { note } = (await noteRes.json()) as { note: { id: string } };
    assert.equal((await bob.fetch(`/api/notes/${note.id}`, { method: 'DELETE' })).status, 404);
    assert.equal((await alice.fetch(`/api/notes/${note.id}`, { method: 'DELETE' })).status, 200);

    // 章节手动排序
    const doc2Res = await alice.fetch('/api/documents', {
      method: 'POST',
      body: JSON.stringify({ title: '第二章 雾散', contentHtml: '<p>清晨。</p>' }),
    });
    const { document: doc2 } = (await doc2Res.json()) as { document: { id: string } };
    const reorderRes = await alice.fetch('/api/documents/reorder', {
      method: 'POST',
      body: JSON.stringify({ orderedIds: [doc2.id, aliceDocId] }),
    });
    assert.equal(reorderRes.status, 200);
    const listManual = (await (await alice.fetch('/api/documents?sort=manual')).json()) as {
      documents: Array<{ id: string }>;
    };
    const posDoc2 = listManual.documents.findIndex((d) => d.id === doc2.id);
    const posAlice = listManual.documents.findIndex((d) => d.id === aliceDocId);
    assert.ok(posDoc2 !== -1 && posAlice !== -1 && posDoc2 < posAlice);
  });

  it('Phase 3：文风样张库、写作统计热力图、每日目标与图片上传', async () => {
    // 文风样张 CRUD
    const styleRes = await alice.fetch('/api/workspace/styles', {
      method: 'POST',
      body: JSON.stringify({
        name: '清冷白描',
        description: '短句为主，少形容词',
        excerpt: '雨停时，石阶上的水痕还亮着。',
      }),
    });
    assert.equal(styleRes.status, 201);
    const { style } = (await styleRes.json()) as { style: { id: string } };
    assert.equal((await bob.fetch(`/api/workspace/styles/${style.id}`, { method: 'DELETE' })).status, 404);
    assert.equal((await alice.fetch(`/api/workspace/styles/${style.id}`, { method: 'DELETE' })).status, 200);

    // 写作统计与每日目标
    const goalRes = await alice.fetch('/api/workspace/stats/goal', {
      method: 'PATCH',
      body: JSON.stringify({ dailyGoal: 1500 }),
    });
    assert.equal(goalRes.status, 200);
    const statsRes = await alice.fetch('/api/workspace/stats');
    assert.equal(statsRes.status, 200);
    const stats = (await statsRes.json()) as { dailyGoal: number; days: unknown[] };
    assert.equal(stats.dailyGoal, 1500);
    assert.equal(stats.days.length, 84);

    // 图片上传（1x1 透明 PNG）
    const tinyPngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const upRes = await alice.fetch('/api/workspace/uploads', {
      method: 'POST',
      body: JSON.stringify({ mimeType: 'image/png', dataBase64: tinyPngB64 }),
    });
    assert.equal(upRes.status, 201);
    const { url } = (await upRes.json()) as { url: string };
    const imgRes = await fetch(`${apiBaseUrl}${url}`);
    assert.equal(imgRes.status, 200);
  });

  it('Phase 4：Word (.docx) 导出、整本笔记本合并导出与只读分享链接（含密码保护）', async () => {
    // 单篇导出 docx
    const docxRes = await alice.fetch('/api/delivery/export/docx', {
      method: 'POST',
      body: JSON.stringify({
        title: '导出测试',
        contentHtml: '<p>第一段正文。</p><p>第二段正文。</p>',
      }),
    });
    assert.equal(docxRes.status, 200);
    const docxBuf = await docxRes.arrayBuffer();
    assert.ok(docxBuf.byteLength > 1000);

    // 整本笔记本导出 Markdown / HTML / docx
    const nbMdRes = await alice.fetch(`/api/delivery/export/notebook/${aliceNotebookId}?format=md`);
    assert.equal(nbMdRes.status, 200);
    const nbMdText = await nbMdRes.text();
    assert.ok(nbMdText.includes('散文集'));

    // 创建带密码的只读分享链接
    const createShare = await alice.fetch(`/api/delivery/shares/${aliceDocId}`, {
      method: 'POST',
      body: JSON.stringify({ password: 'secret-pass', expiresDays: 7 }),
    });
    assert.equal(createShare.status, 201);
    const { share } = (await createShare.json()) as { share: { id: string; token: string } };

    // 无密码访问应被拦截
    const denyRes = await fetch(`${apiBaseUrl}/api/delivery/public/share/${share.token}`);
    assert.equal(denyRes.status, 401);

    // 正确密码访问应返回文章
    const okRes = await fetch(
      `${apiBaseUrl}/api/delivery/public/share/${share.token}?password=secret-pass`,
    );
    assert.equal(okRes.status, 200);
    const sharedData = (await okRes.json()) as { title: string };
    assert.equal(sharedData.title, '春夜读雨');

    // 撤销分享后 404
    const delRes = await alice.fetch(`/api/delivery/shares/${share.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const afterDel = await fetch(`${apiBaseUrl}/api/delivery/public/share/${share.token}`);
    assert.equal(afterDel.status, 404);
  });
});
