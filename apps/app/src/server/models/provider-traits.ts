import { antigravityProvider, signOutAntigravity } from '@visor/antigravity/provider';
import { TOOL_NAMES, type ToolName } from '@visor/shared/tool-catalog';

/** What a provider Visor ships does differently from one Pi drives through its own loop. */
type ProviderTraits = {
  /** Its own tools run where the provider does, outside any sandbox. */
  ownTools?: true;
  /**
   * It is the agent: each message is handed to it through this tool in place of a model's reply,
   * and it keeps and summarizes its own conversation.
   */
  turnTool?: ToolName;
  /** What signing out takes beyond the login Pi saved. */
  signOut?: () => Promise<void>;
};

const TRAITS: Readonly<Record<string, ProviderTraits>> = {
  [antigravityProvider.id]: {
    ownTools: true,
    turnTool: TOOL_NAMES.antigravity,
    signOut: signOutAntigravity,
  },
};

const NONE: ProviderTraits = {};

export const providerTraits = (provider: string | undefined): ProviderTraits =>
  (provider !== undefined && Object.hasOwn(TRAITS, provider) && TRAITS[provider]) || NONE;

/** Every tool a provider asks for in place of a reply, so a conversation leaving one loses its tool. */
export const TURN_TOOLS: readonly ToolName[] = Object.values(TRAITS).flatMap(
  ({ turnTool }) => turnTool ?? [],
);

/** What signing out of each provider takes beyond the login Pi saved, by provider id. */
export const PROVIDER_SIGN_OUTS: Readonly<Record<string, () => Promise<void>>> = Object.fromEntries(
  Object.entries(TRAITS).flatMap(([id, { signOut }]) => (signOut ? [[id, signOut]] : [])),
);
