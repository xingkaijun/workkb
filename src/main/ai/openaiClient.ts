import type { OpenAiEndpointMode, OpenAiSettings } from '../types';

/** OpenAI 多模态 content part */
export type OpenAiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'low' | 'high' | 'auto' } };

export type OpenAiChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string | OpenAiContentPart[];
};

type CallOk<T> = { ok: true; data: T };
type CallErr = { ok: false; error: string };

type EndpointKind = 'responses' | 'chat_completions';

type EndpointAttempt = {
  kind: EndpointKind;
  url: string;
  body: any;
};

function normalizeBaseUrl(input: string): string {
  const trimmed = (input || '').trim();
  return trimmed.replace(/\/$/, '');
}

function buildAttempts(
  baseUrl: string,
  settings: OpenAiSettings,
  params: { messages: OpenAiChatMessage[]; temperature?: number }
): EndpointAttempt[] {
  const temp = params.temperature ?? settings.temperature;

  const responsesAttempt: EndpointAttempt = {
    kind: 'responses',
    url: `${baseUrl}/responses`,
    body: {
      model: settings.model,
      input: params.messages.map((m) => ({ role: m.role, content: m.content })),
      // JSON mode (not JSON schema). Keep behavior: still parse JSON ourselves.
      text: { format: { type: 'json_object' } },
      temperature: temp
    }
  };

  const chatAttempt: EndpointAttempt = {
    kind: 'chat_completions',
    url: `${baseUrl}/chat/completions`,
    body: {
      model: settings.model,
      temperature: temp,
      messages: params.messages,
      response_format: { type: 'json_object' }
    }
  };

  const mode: OpenAiEndpointMode = settings.endpointMode ?? 'auto';
  if (mode === 'responses') return [responsesAttempt];
  if (mode === 'chat_completions') return [chatAttempt];
  // auto
  return [responsesAttempt, chatAttempt];
}

function shouldFallback(res: Response, bodyText: string): boolean {
  // Only fallback for "endpoint not supported" flavors; keep other errors as-is.
  if (res.status === 404 || res.status === 501) return true;
  if (res.status === 400 || res.status === 405) {
    const t = (bodyText || '').toLowerCase();
    if (t.includes('not implemented')) return true;
    if (t.includes('unknown endpoint')) return true;
    if (t.includes('unsupported')) return true;
    if (t.includes('invalid url')) return true;
    if (t.includes('unrecognized request url')) return true;
  }
  return false;
}

function extractTextFromResponsesJson(json: any): string | undefined {
  // Responses API output is an array of items; pull first output_text.text.
  const output = json?.output;
  if (!Array.isArray(output)) return undefined;

  let out = '';
  for (const item of output) {
    if (item?.type !== 'message') continue;
    const content = item?.content;
    if (!Array.isArray(content)) continue;
    for (const c of content) {
      if (c?.type === 'output_text' && typeof c?.text === 'string') {
        out += c.text;
      }
      if (c?.type === 'refusal' && typeof c?.refusal === 'string') {
        // Prefer surfacing refusals as errors.
        return '';
      }
    }
  }

  return out;
}

export async function callOpenAiJson<T>(
  settings: OpenAiSettings,
  params: {
    messages: OpenAiChatMessage[];
    temperature?: number;
    responseSchemaHint?: string;
    signal?: AbortSignal;
  }
): Promise<CallOk<T> | CallErr> {
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  if (!baseUrl) return { ok: false, error: 'OpenAI baseUrl is empty' };
  if (!settings.apiKey) return { ok: false, error: 'OpenAI apiKey is empty (configure in Settings)' };

  const attempts = buildAttempts(baseUrl, settings, { messages: params.messages, temperature: params.temperature });
  let lastErr: string | undefined;

  for (let i = 0; i < attempts.length; i++) {
    const a = attempts[i]!;

    try {
      const res = await fetch(a.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.apiKey}`
        },
        body: JSON.stringify(a.body),
        signal: params.signal
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const err = `OpenAI ${a.kind} HTTP ${res.status}: ${text.slice(0, 400)}`;

        // If auto mode (multiple attempts), only fallback for endpoint-not-supported-like errors.
        const moreAttempts = i < attempts.length - 1;
        if (moreAttempts && shouldFallback(res, text)) {
          lastErr = err;
          continue;
        }

        return { ok: false, error: err };
      }

      const json = (await res.json()) as any;

      let content: string | undefined;
      if (a.kind === 'chat_completions') {
        content = json?.choices?.[0]?.message?.content;
      } else {
        content = extractTextFromResponsesJson(json);
      }

      if (typeof content !== 'string' || !content.trim()) {
        // If responses endpoint returns empty/unknown structure, allow fallback in auto.
        const moreAttempts = i < attempts.length - 1;
        if (moreAttempts && a.kind === 'responses') {
          lastErr = 'OpenAI responses response missing output_text';
          continue;
        }
        return {
          ok: false,
          error:
            a.kind === 'responses'
              ? 'OpenAI responses response missing output_text'
              : 'OpenAI response missing choices[0].message.content'
        };
      }

      try {
        const data = JSON.parse(content) as T;
        return { ok: true, data };
      } catch (error) {
        return {
          ok: false,
          error: `Failed to parse JSON from model content: ${error instanceof Error ? error.message : 'unknown'}`
        };
      }
    } catch (error) {
      lastErr = error instanceof Error ? error.message : 'OpenAI request failed';
      // network failures shouldn't fallback to another endpoint; just break.
      break;
    }
  }

  return { ok: false, error: lastErr || 'OpenAI request failed' };
}

export async function callOpenAiText(
  settings: OpenAiSettings,
  params: {
    messages: OpenAiChatMessage[];
    temperature?: number;
    signal?: AbortSignal;
  }
): Promise<CallOk<string> | CallErr> {
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  if (!baseUrl) return { ok: false, error: 'OpenAI baseUrl is empty' };
  if (!settings.apiKey) return { ok: false, error: 'OpenAI apiKey is empty (configure in Settings)' };

  // Remove response_format for text generation
  const textSettings = { ...settings };
  const temp = params.temperature ?? settings.temperature;
  const attempts: EndpointAttempt[] = [];

  const responsesAttempt: EndpointAttempt = {
    kind: 'responses',
    url: `${baseUrl}/responses`,
    body: {
      model: textSettings.model,
      input: params.messages.map((m) => ({ role: m.role, content: m.content })),
      temperature: temp
    }
  };

  const chatAttempt: EndpointAttempt = {
    kind: 'chat_completions',
    url: `${baseUrl}/chat/completions`,
    body: {
      model: textSettings.model,
      temperature: temp,
      messages: params.messages
    }
  };

  const mode: OpenAiEndpointMode = textSettings.endpointMode ?? 'auto';
  if (mode === 'responses') attempts.push(responsesAttempt);
  else if (mode === 'chat_completions') attempts.push(chatAttempt);
  else attempts.push(responsesAttempt, chatAttempt);

  let lastErr: string | undefined;

  for (let i = 0; i < attempts.length; i++) {
    const a = attempts[i]!;

    try {
      const res = await fetch(a.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.apiKey}`
        },
        body: JSON.stringify(a.body),
        signal: params.signal
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const err = `OpenAI ${a.kind} HTTP ${res.status}: ${text.slice(0, 400)}`;
        const moreAttempts = i < attempts.length - 1;
        if (moreAttempts && shouldFallback(res, text)) {
          lastErr = err;
          continue;
        }
        return { ok: false, error: err };
      }

      const json = (await res.json()) as any;

      let content: string | undefined;
      if (a.kind === 'chat_completions') {
        content = json?.choices?.[0]?.message?.content;
      } else {
        content = extractTextFromResponsesJson(json);
      }

      if (typeof content !== 'string' || !content.trim()) {
        const moreAttempts = i < attempts.length - 1;
        if (moreAttempts && a.kind === 'responses') {
          lastErr = 'OpenAI responses response missing output_text';
          continue;
        }
        return {
          ok: false,
          error:
            a.kind === 'responses'
              ? 'OpenAI responses response missing output_text'
              : 'OpenAI response missing choices[0].message.content'
        };
      }

      return { ok: true, data: content };
    } catch (error) {
      lastErr = error instanceof Error ? error.message : 'OpenAI request failed';
      break;
    }
  }

  return { ok: false, error: lastErr || 'OpenAI request failed' };
}

/** 流式调用 OpenAI，逐块推送 partial text，完成后解析 JSON */
export async function callOpenAiJsonStreaming<T>(
  settings: OpenAiSettings,
  params: {
    messages: OpenAiChatMessage[];
    temperature?: number;
    onChunk: (partialText: string) => void;
    signal?: AbortSignal;
  }
): Promise<CallOk<T> | CallErr> {
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  if (!baseUrl) return { ok: false, error: 'OpenAI baseUrl is empty' };
  if (!settings.apiKey) return { ok: false, error: 'OpenAI apiKey is empty' };

  const temp = params.temperature ?? settings.temperature;
  const url = `${baseUrl}/chat/completions`;
  const body = {
    model: settings.model,
    temperature: temp,
    messages: params.messages,
    response_format: { type: 'json_object' },
    stream: true
  };

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey}`
      },
      body: JSON.stringify(body),
      signal: params.signal
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, error: `OpenAI streaming HTTP ${res.status}: ${text.slice(0, 400)}` };
    }

    if (!res.body) {
      return { ok: false, error: 'Response body is null (streaming not supported)' };
    }

    // 逐行读取 SSE
    let accumulated = '';
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data: ')) continue;
        const data = trimmed.slice(6);
        if (data === '[DONE]') continue;

        try {
          const parsed = JSON.parse(data);
          const delta = parsed?.choices?.[0]?.delta?.content;
          if (typeof delta === 'string') {
            accumulated += delta;
            params.onChunk(accumulated);
          }
        } catch {
          // 忽略解析失败的行
        }
      }
    }

    if (!accumulated.trim()) {
      return { ok: false, error: 'Streaming response produced no content' };
    }

    try {
      const parsed = JSON.parse(accumulated) as T;
      return { ok: true, data: parsed };
    } catch (error) {
      return {
        ok: false,
        error: `Failed to parse streaming JSON: ${error instanceof Error ? error.message : 'unknown'}`
      };
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Streaming request failed' };
  }
}
