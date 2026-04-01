import type { AiNoteMetadata, DropItem } from '../types';
import type { OpenAiChatMessage, OpenAiContentPart } from './openaiClient';

export function buildMetadataPrompt(params: {
  item: DropItem;
  extractedText: string;
  maxChars: number;
  notesCategory: string;
  userDescription?: string;
  ruleContent?: string;
  /** 图片 base64 data URI，当 requiresVision 为 true 时传入 */
  imageBase64?: string;
}): OpenAiChatMessage[] {
  const text = params.extractedText.slice(0, Math.max(0, params.maxChars));

  const system = `You are a meticulous assistant that extracts structured note metadata for a markdown knowledge base.\n\nReturn ONLY valid JSON (no markdown, no code fences). The JSON must match this TypeScript type:\n\ninterface AiNoteMetadata {\n  title: string;\n  summary: string;\n  tags: string[];\n  fixed_fields: Record<string,string>;\n  suggested_links: string[];\n}\n\nRules:\n- title: concise, file-like, no slashes.\n- summary: (default) concise multi-line summary using bullet points. This behavior can be overridden by AI Behavior Rules below.\n- tags: short, lowercase, no spaces when possible.\n- fixed_fields: include at least { source_type, category }. optionally add { subfolder } ONLY IF rules specify a further subdirectory. DO NOT duplicate the Base category name in subfolder.\n- suggested_links: list existing concept/note titles you think should be linked, 0-10 items.`;

  let systemContent = system;
  if (params.ruleContent) {
    systemContent += `\n\n--- AI Behavior Rules (OVERRIDE DEFAULTS) ---\nThe following rules take precedence over any conflicting default instructions above.\n\n${params.ruleContent}`;
  }

  let userText = `File:\n- name: ${params.item.name}${params.item.ext}\n- path: ${params.item.sourcePath}\n\nBase category: ${params.notesCategory}\n\nExtracted text (may be truncated):\n${text}`;

  if (params.userDescription?.trim()) {
    userText += `\n\n--- User Instructions (HIGHEST PRIORITY - OVERRIDE ALL RULES) ---\nThe following user instructions MUST be followed and take precedence over any conflicting rules or default behaviors:\n\n${params.userDescription.trim()}`;
  }

  // 多模态：当有图片 base64 时使用 content parts 数组
  if (params.imageBase64) {
    const userContent: OpenAiContentPart[] = [
      { type: 'text', text: userText },
      { type: 'image_url', image_url: { url: params.imageBase64, detail: 'high' } }
    ];
    return [
      { role: 'system', content: systemContent },
      { role: 'user', content: userContent }
    ];
  }

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userText }
  ];
}

export function buildTextOnlyPrompt(params: {
  text: string;
  maxChars: number;
  notesCategory: string;
  ruleContent?: string;
}): OpenAiChatMessage[] {
  const text = params.text.slice(0, Math.max(0, params.maxChars));

  const system = `You are a meticulous assistant that creates structured note metadata for a markdown knowledge base.\n\nReturn ONLY valid JSON (no markdown, no code fences). The JSON must match this TypeScript type:\n\ninterface AiNoteMetadata {\n  title: string;\n  summary: string;\n  tags: string[];\n  fixed_fields: Record<string,string>;\n  suggested_links: string[];\n}\n\nRules:\n- title: concise, file-like, no slashes.\n- summary: (default) concise multi-line summary using bullet points. This behavior can be overridden by AI Behavior Rules below.\n- tags: short, lowercase, no spaces when possible.\n- fixed_fields: include at least { source_type: "text_input", category }. optionally add { subfolder } ONLY IF rules specify a further subdirectory. DO NOT duplicate the Base category name in subfolder.\n- suggested_links: list existing concept/note titles you think should be linked, 0-10 items.`;

  let systemContent = system;
  if (params.ruleContent) {
    systemContent += `\n\n--- AI Behavior Rules (OVERRIDE DEFAULTS) ---\nThe following rules take precedence over any conflicting default instructions above.\n\n${params.ruleContent}`;
  }

  const user = `Base category: ${params.notesCategory}\n\nUser input text:\n${text}`;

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

export function buildBatchPrompt(params: {
  items: { item: DropItem; extractedText: string }[];
  maxChars: number;
  notesCategory: string;
  userDescription?: string;
  ruleContent?: string;
}): OpenAiChatMessage[] {
  const system = `You are a meticulous assistant that extracts structured note metadata for a markdown knowledge base.\n\nReturn ONLY valid JSON (no markdown, no code fences). The JSON must match this TypeScript type:\n\ninterface AiNoteMetadata {\n  title: string;\n  summary: string;\n  tags: string[];\n  fixed_fields: Record<string,string>;\n  suggested_links: string[];\n}\n\nRules:\n- title: concise, file-like, no slashes.\n- summary: (default) concise multi-line summary using bullet points. This behavior can be overridden by AI Behavior Rules below.\n- tags: short, lowercase, no spaces when possible.\n- fixed_fields: include at least { source_type, category }. optionally add { subfolder } ONLY IF rules specify a further subdirectory. DO NOT duplicate the Base category name in subfolder.\n- suggested_links: list existing concept/note titles you think should be linked, 0-10 items.`;

  let systemContent = system;
  if (params.ruleContent) {
    systemContent += `\n\n--- AI Behavior Rules (OVERRIDE DEFAULTS) ---\nThe following rules take precedence over any conflicting default instructions above.\n\n${params.ruleContent}`;
  }

  let user = `Batch of Multiple Files:\n\n`;
  for (const { item, extractedText } of params.items) {
    const text = extractedText.slice(0, Math.max(0, params.maxChars));
    user += `File: ${item.name}${item.ext}\nPath: ${item.sourcePath}\n--- extracted text ---\n${text}\n\n`;
  }

  user += `Base category: ${params.notesCategory}`;

  if (params.userDescription?.trim()) {
    user += `\n\nUser instructions (MUST follow):\n${params.userDescription.trim()}`;
  }

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: user }
  ];
}
