import * as z from 'zod/mini';

export type ReplyInline =
  | { kind: 'text' | 'code'; text: string }
  | { kind: 'strong' | 'em' | 'strike'; children: ReplyInline[] }
  | { kind: 'link'; href: string; children: ReplyInline[] }
  | { kind: 'break' };

export type ReplyCell = {
  align?: 'left' | 'center' | 'right' | undefined;
  children: ReplyInline[];
};

export type ReplyBlock =
  | { kind: 'paragraph'; children: ReplyInline[] }
  | { kind: 'heading'; level: number; children: ReplyInline[] }
  | { kind: 'code'; text: string }
  | { kind: 'list'; ordered: boolean; start: number; items: ReplyBlock[][] }
  | { kind: 'quote'; blocks: ReplyBlock[] }
  | { kind: 'rule' }
  | { kind: 'table'; head: ReplyCell[]; rows: ReplyCell[][] };

const InlineSchema: z.ZodMiniType<ReplyInline> = z.lazy(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.enum(['text', 'code']), text: z.string() }),
    z.object({ kind: z.enum(['strong', 'em', 'strike']), children }),
    z.object({ kind: z.literal('link'), href: z.string(), children }),
    z.object({ kind: z.literal('break') }),
  ]),
);

const children = z.array(InlineSchema);

const CellSchema = z.object({ align: z.optional(z.enum(['left', 'center', 'right'])), children });

export const ReplyBlockSchema: z.ZodMiniType<ReplyBlock> = z.lazy(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('paragraph'), children }),
    z.object({ kind: z.literal('heading'), level: z.int(), children }),
    z.object({ kind: z.literal('code'), text: z.string() }),
    z.object({
      kind: z.literal('list'),
      ordered: z.boolean(),
      start: z.int(),
      items: z.array(z.array(ReplyBlockSchema)),
    }),
    z.object({ kind: z.literal('quote'), blocks: z.array(ReplyBlockSchema) }),
    z.object({ kind: z.literal('rule') }),
    z.object({
      kind: z.literal('table'),
      head: z.array(CellSchema),
      rows: z.array(z.array(CellSchema)),
    }),
  ]),
);
