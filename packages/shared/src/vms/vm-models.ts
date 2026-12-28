import type { ModelChoice } from '../models/model-options';

// oxlint-disable-next-line visor/comments -- how Antigravity works
/**
 * Providers that VMs don't get yet, and the one that has the same models under the same IDs.
 * Antigravity's agent runs its own tools, so it would have to run inside the VM, and there's no safe
 * way to give it the owner's Google sign-in there.
 */
const SAME_MODELS: Readonly<Record<string, string>> = { antigravity: 'google' };

export const NOT_IN_VMS: readonly string[] = Object.keys(SAME_MODELS);

export const NOT_IN_VM = 'Antigravity isn’t available in VMs yet';

export const PACKAGE_NOT_IN_VM = 'VMs don’t get models from a Pi package';

export const GEMINI_IN_VMS = 'Gemini works in VMs with a Google API key.';

export const REPLACED_BY = {
  same: 'Gemini through your Google API key, in place of Antigravity',
  chat: 'This chat’s own model, in place of Antigravity, which isn’t available in VMs yet',
} as const;

export const leftOutOfVm = (member: string, modelId: string) =>
  `${member} on ${modelId} left out, because ${NOT_IN_VM}`;

type Asked = { provider: string; notInVm?: boolean };

export const refusalInVm = ({ provider, notInVm }: Asked) => {
  if (NOT_IN_VMS.includes(provider)) return NOT_IN_VM;

  return notInVm ? PACKAGE_NOT_IN_VM : undefined;
};

export const runsInVm = (model: Asked) => refusalInVm(model) === undefined;

export const sameModelIn = ({ provider, modelId }: Pick<ModelChoice, 'provider' | 'modelId'>) => {
  const other = Object.hasOwn(SAME_MODELS, provider) ? SAME_MODELS[provider] : undefined;

  return other ? { provider: other, modelId } : undefined;
};
