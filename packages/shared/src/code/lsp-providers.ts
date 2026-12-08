import * as z from 'zod/mini';

export const LSP_REQUEST_TIMEOUT_MS = 30_000;

const INLAY_SETTINGS = {
  parameterNames: { enabled: 'literals' },
  parameterTypes: { enabled: true },
  variableTypes: { enabled: false },
  propertyDeclarationTypes: { enabled: true },
  functionLikeReturnTypes: { enabled: true },
  enumMemberValues: { enabled: true },
};

const LspProviderSchema = z.enum(['typescript', 'css', 'copilot', 'standard']);

export type LspProvider = z.infer<typeof LspProviderSchema>;

export const LspSessionSchema = z.object({ id: z.string(), provider: LspProviderSchema });

export const providerSettings = (
  provider: LspProvider,
  items: readonly { section?: string }[] = [],
) =>
  items.map(({ section }) => {
    if (provider === 'typescript' && section === 'js/ts') return { inlayHints: INLAY_SETTINGS };

    // The CSS server fails on every check when these sections are null.
    if (provider === 'css' && ['css', 'scss', 'less'].includes(section ?? '')) return {};

    return null;
  });
