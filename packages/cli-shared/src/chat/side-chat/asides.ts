import * as z from 'zod/mini';

import type { ByChat } from '../screen/drafts';

export const ParentChatSchema = z.object({ key: z.string(), summary: z.string() });

type ParentChat = z.infer<typeof ParentChatSchema>;

export type AsideState = {
  asides: ByChat<ParentChat>;
  aside: (key: string, parent: ParentChat) => void;
  restoreAsides: (kept: ByChat<ParentChat>) => void;
};

type SetAsides = (change: (state: AsideState) => Partial<AsideState>) => void;

export const createAsides = (set: SetAsides): AsideState => ({
  asides: {},
  aside: (key, parent) => set(({ asides }) => ({ asides: { ...asides, [key]: parent } })),
  restoreAsides: (kept) => set(({ asides }) => ({ asides: { ...kept, ...asides } })),
});
