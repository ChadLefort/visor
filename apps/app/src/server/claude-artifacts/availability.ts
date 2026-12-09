import type { Models } from '@earendil-works/pi-ai';
import { getClaudeStatus } from '@earendil-works/pi-claude-code/src/claude-cli.ts';
import type { ClaudeStatus } from '@earendil-works/pi-claude-code/src/claude-cli.ts';
import { PROVIDER_ID as CLAUDE_CODE_PROVIDER_ID } from '@earendil-works/pi-claude-code/src/model-catalog.ts';
import { claudeCodeEnv } from '@earendil-works/pi-claude-code/src/provider.ts';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import { gateModelTool } from '~/server/models/tool-gate';

const CLAUDE_ARTIFACT_PROVIDERS = new Set<string>([CLAUDE_CODE_PROVIDER_ID, 'anthropic']);

const READY_TTL_MS = 60_000;
const MISSING_TTL_MS = 10_000;

export const isClaudeArtifactProvider = (provider: string | undefined) =>
  provider !== undefined && CLAUDE_ARTIFACT_PROVIDERS.has(provider);

export const createClaudeArtifactLogin = (
  readStatus: () => Promise<Pick<ClaudeStatus, 'available' | 'loggedIn'>> = () =>
    getClaudeStatus(claudeCodeEnv()),
  now = Date.now,
) => {
  let cached: { value: boolean; expires: number } | undefined;
  let inFlight: Promise<boolean> | undefined;

  return async () => {
    if (cached && cached.expires > now()) return cached.value;

    if (inFlight) return inFlight;

    inFlight = readStatus()
      .then((status) => status.available && status.loggedIn)
      .catch(() => false)
      .then((value) => {
        cached = { value, expires: now() + (value ? READY_TTL_MS : MISSING_TTL_MS) };

        return value;
      })
      .finally(() => {
        inFlight = undefined;
      });

    return inFlight;
  };
};

export const hasClaudeArtifactLogin = createClaudeArtifactLogin();

export const gateClaudeArtifactTool = (models: Models, signedIn: () => Promise<boolean>): Models =>
  gateModelTool(models, TOOL_NAMES.claude_artifact, (model) =>
    isClaudeArtifactProvider(model.provider) ? signedIn() : false,
  );
