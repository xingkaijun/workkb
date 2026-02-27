import type { AiNoteMetadata, DropItem } from '../types';
import type { OpenAiChatMessage } from './openaiClient';

export function buildMetadataPrompt(params: {
  item: DropItem;
  extractedText: string;
  maxChars: number;
  notesCategory: string;
  userDescription?: string;
  ruleContent?: string;
}): OpenAiChatMessage[] {
  const text = params.extractedText.slice(0, Math.max(0, params.maxChars));

  const system = `You are a meticulous assistant that extracts structured note metadata for a markdown knowledge base.\n\nReturn ONLY valid JSON (no markdown, no code fences). The JSON must match this TypeScript type:\n\ninterface AiNoteMetadata {\n  title: string;\n  summary: string;\n  tags: string[];\n  fixed_fields: Record<string,string>;\n  suggested_links: string[];\n}\n\nRules:\n- title: concise, file-like, no slashes.\n- summary: a concise multi-line summary using bullet points. Extract key points ONLY. Do NOT quote or reproduce the original text. Keep it short and informative.\n- tags: short, lowercase, no spaces when possible.\n- fixed_fields: include at least { source_type, category }.\n- suggested_links: list existing concept/note titles you think should be linked, 0-10 items.`;

  let systemContent = system;
  if (params.ruleContent) {
    systemContent += `\n\n--- AI Behavior Rules (from rule.md) ---\n${params.ruleContent}`;
  }

  let user = `File:\n- name: ${params.item.name}${params.item.ext}\n- path: ${params.item.sourcePath}\n\nTarget category (subfolder): ${params.notesCategory}\n\nExtracted text (may be truncated):\n${text}`;

  if (params.userDescription?.trim()) {
    user += `\n\nUser description / additional notes:\n${params.userDescription.trim()}`;
  }

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: user }
  ];
}

export function buildTextOnlyPrompt(params: {
  text: string;
  maxChars: number;
  notesCategory: string;
  ruleContent?: string;
}): OpenAiChatMessage[] {
  const text = params.text.slice(0, Math.max(0, params.maxChars));

  const system = `You are a meticulous assistant that creates structured note metadata for a markdown knowledge base.\n\nReturn ONLY valid JSON (no markdown, no code fences). The JSON must match this TypeScript type:\n\ninterface AiNoteMetadata {\n  title: string;\n  summary: string;\n  tags: string[];\n  fixed_fields: Record<string,string>;\n  suggested_links: string[];\n}\n\nRules:\n- title: concise, file-like, no slashes.\n- summary: multi-line summary of the content in bullet points.\n- tags: short, lowercase, no spaces when possible.\n- fixed_fields: include at least { source_type: "text_input", category }.\n- suggested_links: list existing concept/note titles you think should be linked, 0-10 items.`;

  let systemContent = system;
  if (params.ruleContent) {
    systemContent += `\n\n--- AI Behavior Rules (from rule.md) ---\n${params.ruleContent}`;
  }

  const user = `Target category (subfolder): ${params.notesCategory}\n\nUser input text:\n${text}`;

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: user }
  ];
}

export function fallbackMetadata(title: string, reason: string): AiNoteMetadata {
  return {
    title: title || 'Untitled',
    summary: reason,
    tags: [],
    fixed_fields: {
      source_type: 'file',
      category: 'WorkKB/Inbox'
    },
    suggested_links: []
  };
}
