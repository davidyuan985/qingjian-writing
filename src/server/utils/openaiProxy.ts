export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface OpenAiRequestConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature?: number;
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('请填写 AI 接口地址（Base URL）');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Base URL 格式无效，请以 http:// 或 https:// 开头');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Base URL 仅支持 http:// 或 https:// 协议');
  }
  // 去掉末尾误填的 /chat/completions
  const cleaned = trimmed.replace(/\/chat\/completions$/i, '').replace(/\/+$/, '');
  return cleaned;
}

function buildChatCompletionsUrl(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl);
  // 若用户只填了域名根路径，自动补全 /v1；若已有 /v1、/v4、/openai 等路径则直接拼接
  const parsed = new URL(normalized);
  if (parsed.pathname === '' || parsed.pathname === '/') {
    return `${normalized}/v1/chat/completions`;
  }
  return `${normalized}/chat/completions`;
}

function parseUpstreamError(status: number, bodyText: string): string {
  let detail = '';
  try {
    const json = JSON.parse(bodyText);
    detail = json?.error?.message || json?.message || '';
  } catch {
    detail = bodyText.slice(0, 200);
  }
  if (status === 401 || status === 403) {
    return `AI 接口鉴权失败（HTTP ${status}），请检查 API Key 是否有效${detail ? `：${detail}` : ''}`;
  }
  if (status === 404) {
    return `AI 接口路径不存在（HTTP 404），请检查 Base URL 与模型名称${detail ? `：${detail}` : ''}`;
  }
  if (status === 429) {
    return `AI 接口触发限流或余额不足（HTTP 429）${detail ? `：${detail}` : ''}`;
  }
  return `AI 上游服务返回错误（HTTP ${status}）${detail ? `：${detail}` : ''}`;
}

export async function streamOpenAiChat(options: {
  config: OpenAiRequestConfig;
  messages: ChatMessage[];
  signal?: AbortSignal;
  onDelta: (delta: string) => void;
}): Promise<string> {
  const { config, messages, signal, onDelta } = options;
  const endpoint = buildChatCompletionsUrl(config.baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  };
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model: config.model.trim(),
      messages,
      temperature: typeof config.temperature === 'number' ? config.temperature : 0.7,
      stream: true,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(parseUpstreamError(response.status, errorText));
  }

  const contentType = response.headers.get('content-type') || '';
  // 兼容部分上游忽略 stream:true 直接返回 JSON
  if (contentType.includes('application/json')) {
    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string }; text?: string }>;
    };
    const text = json?.choices?.[0]?.message?.content ?? json?.choices?.[0]?.text ?? '';
    if (text) {
      onDelta(text);
    }
    return text;
  }

  if (!response.body) {
    throw new Error('AI 接口未返回可读响应流');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line || line.startsWith(':')) return;
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    try {
      const parsed = JSON.parse(data) as {
        choices?: Array<{
          delta?: { content?: string; reasoning_content?: string };
          message?: { content?: string };
        }>;
        error?: { message?: string };
      };
      if (parsed.error?.message) {
        throw new Error(`AI 流式响应异常：${parsed.error.message}`);
      }
      const delta =
        parsed.choices?.[0]?.delta?.content ??
        parsed.choices?.[0]?.message?.content ??
        '';
      if (typeof delta === 'string' && delta.length > 0) {
        fullText += delta;
        onDelta(delta);
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('AI 流式响应异常')) {
        throw err;
      }
      // 忽略上游非 JSON 心跳行
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      processLine(line);
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    for (const line of buffer.split(/\r?\n/)) {
      processLine(line);
    }
  }

  return fullText;
}

export async function testOpenAiConnection(config: OpenAiRequestConfig): Promise<{
  ok: boolean;
  latencyMs: number;
  reply: string;
  model: string;
}> {
  const endpoint = buildChatCompletionsUrl(config.baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  const start = Date.now();

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model.trim(),
        messages: [{ role: 'user', content: '请只回复：连接成功' }],
        temperature: 0,
        max_tokens: 32,
        stream: false,
      }),
    });
    const latencyMs = Date.now() - start;
    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(parseUpstreamError(response.status, errorText));
    }
    const json = (await response.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string }; text?: string }>;
    };
    const reply = (
      json?.choices?.[0]?.message?.content ??
      json?.choices?.[0]?.text ??
      '连接成功'
    ).trim();

    return {
      ok: true,
      latencyMs,
      reply: reply.slice(0, 100),
      model: json?.model || config.model,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('连接超时（20s），请检查 Base URL 与网络连通性');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
