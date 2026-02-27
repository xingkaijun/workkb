import type { OpenAiSettings } from '../types';

export type OpenAiChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export async function callOpenAiJson<T>(
  settings: OpenAiSettings,
  params: {
    messages: OpenAiChatMessage[];
    temperature?: number;
    responseSchemaHint?: string;
    signal?: AbortSignal;
  }
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const baseUrl = (settings.baseUrl || '').replace(/\/$/, '');
  if (!baseUrl) return { ok: false, error: 'OpenAI baseUrl is empty' };
  if (!settings.apiKey) return { ok: false, error: 'OpenAI apiKey is empty (configure in Settings)' };

  const url = `${baseUrl}/chat/completions`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey}`
      },
      body: JSON.stringify({
        model: settings.model,
        temperature: params.temperature ?? settings.temperature,
        messages: params.messages,
        response_format: { type: 'json_object' }
      }),
      signal: params.signal
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, error: `OpenAI HTTP ${res.status}: ${text.slice(0, 400)}` };
    }

    const json = (await res.json()) as any;
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      return { ok: false, error: 'OpenAI response missing choices[0].message.content' };
    }

    try {
      const data = JSON.parse(content) as T;
      return { ok: true, data };
    } catch (error) {
      return { ok: false, error: `Failed to parse JSON from model content: ${error instanceof Error ? error.message : 'unknown'}` };
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'OpenAI request failed' };
  }
}
