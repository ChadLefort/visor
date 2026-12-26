import type { ToolCheck } from './setup';
import { SETUP_TOOL_COPY } from './tool-copy';

export type ToolTone = 'ready' | 'signed-out' | 'missing' | 'optional';

export const toolState = (check: ToolCheck): { tone: ToolTone; text: string } => {
  if (!check.installed) {
    return {
      tone: SETUP_TOOL_COPY[check.tool].optional ? 'optional' : 'missing',
      text: 'Not installed',
    };
  }

  if (check.signedIn === false) return { tone: 'signed-out', text: 'Signed out' };

  return { tone: 'ready', text: check.bundled ? 'From the app' : 'Ready' };
};

export const neededTools = (checks: readonly ToolCheck[]) => {
  const needed = checks.filter((check) => !SETUP_TOOL_COPY[check.tool].optional);

  return {
    total: needed.length,
    ready: needed.filter((check) => toolState(check).tone === 'ready').length,
  };
};

export const NEEDED_TOOLS = '{ready} of {total} required tools ready';

export const neededText = ({ ready, total }: ReturnType<typeof neededTools>) =>
  NEEDED_TOOLS.replace('{ready}', String(ready)).replace('{total}', String(total));
