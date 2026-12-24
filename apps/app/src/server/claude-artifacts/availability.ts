import type { Models } from '@earendil-works/pi-ai';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { gateModelTool } from '~/server/models/tool-gate';

const CLAUDE_ARTIFACT_PROVIDERS = new Set<string>(['claude-code', 'anthropic']);

export const isClaudeArtifactProvider = (provider: string | undefined) =>
  provider !== undefined && CLAUDE_ARTIFACT_PROVIDERS.has(provider);

export const hasClaudeArtifactLogin = async () => {
  try {
    const [{ claudeLogin }, { claudeCodeEnv }] = await Promise.all([
      import('@earendil-works/pi-claude-code/src/claude-cli.ts'),
      import('@earendil-works/pi-claude-code/src/provider.ts'),
    ]);

    return (await claudeLogin(claudeCodeEnv())).loggedIn;
  } catch {
    return false;
  }
};

export const canPublishClaudeArtifact =
  (signedIn: () => Promise<boolean>) => (provider: string | undefined) =>
    isClaudeArtifactProvider(provider) ? signedIn() : false;

export const gateClaudeArtifactTool = (
  models: Models,
  signedIn: () => Promise<boolean>,
): Models => {
  const allowed = canPublishClaudeArtifact(signedIn);

  return gateModelTool(models, TOOL_NAMES.claude_artifact, ({ provider }) => allowed(provider));
};
