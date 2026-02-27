import type { AiNoteMetadata, DropItem } from '../types';
import type { OpenAiChatMessage } from './openaiClient';

export function buildMetadataPrompt(params: {
  item: DropItem;
  extractedText: string;
  maxChars: number;
  notesCategory: string;
}): OpenAiChatMessage[] {
  const text = params.extractedText.slice(0, Math.max(0, params.maxChars));

  const system = `You are a meticulous assistant that extracts structured note metadata for a markdown knowledge base.\n\nReturn ONLY valid JSON (no markdown, no code fences). The JSON must match this TypeScript type:\n\ninterface AiNoteMetadata {\n  title: string;\n  summary: string;\n  tags: string[];\n  fixed_fields: Record<string,string>;\n  suggested_links: string[];\n}\n\nRules:\n- title: concise, file-like, no slashes.\n- tags: short, lowercase, no spaces when possible.\n- fixed_fields: include at least { source_type, category }.\n- suggested_links: list existing concept/note titles you think should be linked, 0-10 items.`;

  const user = `File:\n- name: ${params.item.name}${params.item.ext}\n- path: ${params.item.sourcePath}\n\nTarget category (subfolder): ${params.notesCategory}\n\nExtracted text (may be truncated):\n${text}`;

  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ];
}

export function fallbackMetadata(item: DropItem, reason: string): AiNoteMetadata {
  return {
    title: item.name || 'Untitled',
    summary: reason,
    tags: [],
    fixed_fields: {
      source_type: item.ext.replace('.', '') || 'file',
      category: 'WorkKB/Inbox'
    },
    suggested_links: []
  };
}
