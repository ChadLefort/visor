import type { Models } from '@earendil-works/pi-ai';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { gateModelTool } from '~/server/models/tool-gate';

const CLAUDE_ARTIFACT_PROVIDERS = new Set<string>(['claude-code', 'anthropic']);

const READY_TTL_MS = 60_000;
const MISSING_TTL_MS = 10_000;

export const isClaudeArtifactProvider = (provider: string | undefined) =>
  provider !== undefined && CLAUDE_ARTIFACT_PROVIDERS.has(provider);

let cached: { value: boolean; expires: number } | undefined;
let inFlight: Promise<boolean> | undefined;

export const hasClaudeArtifactLogin = async () => {
  if (cached && cached.expires > Date.now()) return cached.value;

  if (inFlight) return inFlight;

  inFlight = Promise.all([
    import('@earendil-works/pi-claude-code/src/claude-cli.ts'),
    import('@earendil-works/pi-claude-code/src/provider.ts'),
  ])
    .then(([{ getClaudeStatus }, { claudeCodeEnv }]) => getClaudeStatus(claudeCodeEnv()))
    .then((status) => status.available && status.loggedIn)
    .catch(() => false)
    .then((value) => {
      cached = { value, expires: Date.now() + (value ? READY_TTL_MS : MISSING_TTL_MS) };

      return value;
    })
    .finally(() => {
      inFlight = undefined;
    });

  return inFlight;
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
