import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { parseRequest, RequestError } from '@visor/shared/responses';
import { moveRow, MoveRowSchema, placeRows } from '@visor/shared/sections/section-order';
import type { RowMove, SavedOrder } from '@visor/shared/sections/section-order';

import { readBoardKeys } from '~/server/dashboard/board';
import { ownerDoc } from '~/server/database/owner-doc';
import type { FeatureContext } from '~/server/runtime/feature-context';

const sectionOrderDoc = ownerDoc<{ sections: Record<string, string[]> }>(
  'durable.section-order',
  () => ({ sections: {} }),
);

export const readSectionOrder = async (feature: FeatureContext): Promise<SavedOrder> =>
  // oxlint-disable-next-line visor/comments -- Pi Durable snapshots stop reading once settled
  // A plain copy, so it still reads once the snapshot settles.
  structuredClone((await sectionOrderDoc.read(feature))?.sections ?? {});

export const createSectionContext = (
  store: FeatureContext,
  dashboard: () => Promise<Pick<Dashboard, 'tickets' | 'chats'>>,
) => ({
  ...store,
  rows: async () => conversationsOf(await dashboard()),
});

export type SectionContext = ReturnType<typeof createSectionContext>;

export const parseRowMove = (input: unknown) =>
  parseRequest(MoveRowSchema, input, 'Choose a chat or ticket and where it goes.');

const withoutGone = (saved: SavedOrder, existing: ReadonlySet<string>) =>
  Object.fromEntries(
    Object.entries(saved).flatMap(([id, keys]) => {
      const live = keys.filter((key) => existing.has(key));

      return live.length ? [[id, live]] : [];
    }),
  );

export const moveSectionRow = async (options: SectionContext, move: RowMove) => {
  const [rows, existing] = await Promise.all([
    options.rows(),
    readBoardKeys(options.harness(), options.root()),
  ]);

  const shown = new Set(rows.map((row) => row.key));

  if (!shown.has(move.key) || !shown.has(move.target)) {
    throw new RequestError('stale', 'That chat or ticket is gone.');
  }

  await sectionOrderDoc.write(options, (doc) => {
    const moved = moveRow(placeRows(rows, doc.sections), move)?.find((section) =>
      section.keys.includes(move.key),
    );

    if (!moved) {
      throw new RequestError(
        'invalid-request',
        'Move a chat or ticket within its own section, or drag it into Pinned.',
      );
    }

    doc.sections = withoutGone({ ...doc.sections, [moved.id]: moved.keys }, existing);
  });

  return { ok: true as const };
};
