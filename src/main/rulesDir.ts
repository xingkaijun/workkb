import path from 'node:path';

export const RULES_DIR_NAME = '_rules';

export function getRulesDir(notesRoot: string): string {
  return path.join(notesRoot, RULES_DIR_NAME);
}

export function getRulePath(notesRoot: string, ruleFile: string): string {
  return path.join(getRulesDir(notesRoot), ruleFile);
}
