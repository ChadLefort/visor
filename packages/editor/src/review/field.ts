import { StateEffect, StateField } from '@codemirror/state';
import type { ChangeDesc, EditorState, Text } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';

import { revertChange } from '../git/changes';
import type { GitChange } from '../git/changes';
import { reviewChanges } from './changes';
import type { ReviewChange } from './changes';

export type ReviewRegion = {
  id: string;
  kind: GitChange['kind'];
  from: number;
  to: number;
  pastEnd: boolean;
  old: readonly string[];
};

export type ReviewMode = 'review' | 'compare';

type Review = {
  mode: ReviewMode;
  baseline?: Text;
  by?: string;
  regions: readonly ReviewRegion[];
  marks: DecorationSet;
};

const NO_REVIEW: Review = { mode: 'review', regions: [], marks: Decoration.none };

const LINE_MARK = Decoration.line({ class: 'cm-review-line' });

const regionOf = (doc: Text, { id, kind, first, last, old }: ReviewChange): ReviewRegion => {
  if (first > doc.lines) return { id, kind, from: doc.length, to: doc.length, pastEnd: true, old };

  const { from } = doc.line(first);

  return {
    id,
    kind,
    from,
    to: kind === 'removed' ? from : doc.line(last).to,
    pastEnd: false,
    old,
  };
};

const marksFor = (doc: Text, regions: readonly ReviewRegion[]) =>
  Decoration.set(
    regions.flatMap(({ kind, from, to }) => {
      if (kind === 'removed') return [];

      const marks = [];

      for (let line = doc.lineAt(from); ; line = doc.line(line.number + 1)) {
        marks.push(LINE_MARK.range(line.from));

        if (line.to >= to || line.number === doc.lines) return marks;
      }
    }),
    true,
  );

type ShownReview = {
  mode?: ReviewMode;
  baseline?: Text;
  by?: string;
  changes: readonly ReviewChange[];
};

export const setReview = StateEffect.define<ShownReview>();
export const dropRegions = StateEffect.define<readonly string[]>();
export const setBaseline = StateEffect.define<Text | undefined>();

// Your typing beside a change isn't part of it, so its edges stay put rather than growing.
const moved = (region: ReviewRegion, changes: ChangeDesc) => {
  const from = changes.mapPos(region.from, 1);

  return { ...region, from, to: Math.max(from, changes.mapPos(region.to, -1)) };
};

const applyEffect = (value: Review, effect: StateEffect<unknown>, doc: Text): Review => {
  if (effect.is(setReview)) {
    const regions = effect.value.changes.map((change) => regionOf(doc, change));

    return {
      mode: effect.value.mode ?? 'review',
      baseline: effect.value.baseline,
      by: effect.value.by,
      regions,
      marks: marksFor(doc, regions),
    };
  }

  if (effect.is(setBaseline)) return { ...value, baseline: effect.value };

  if (effect.is(dropRegions)) {
    const regions = value.regions.filter(({ id }) => !effect.value.includes(id));

    return { ...value, regions, marks: marksFor(doc, regions) };
  }

  return value;
};

export const reviewField = StateField.define<Review>({
  create: () => NO_REVIEW,
  update: (value, { changes, docChanged, effects, newDoc }) => {
    const mapped = docChanged
      ? {
          ...value,
          regions: value.regions.map((region) => moved(region, changes)),
          marks: value.marks.map(changes),
        }
      : value;

    return effects.reduce((next, effect) => applyEffect(next, effect, newDoc), mapped);
  },
  provide: (field) => EditorView.decorations.from(field, ({ marks }) => marks),
});

export const reviewOf = (state: EditorState) => state.field(reviewField);

export const regionChange = (doc: Text, { kind, from, to, pastEnd, old }: ReviewRegion) => {
  if (pastEnd) return { kind, first: doc.lines + 1, last: doc.lines, old };

  const line = doc.lineAt(from);
  const emptied = from === to && line.length > 0;

  if (kind === 'removed' || emptied) {
    return { kind: 'removed' as const, first: line.number, last: line.number - 1, old };
  }

  return { kind, first: line.number, last: doc.lineAt(to).number, old };
};

export const revertedChanges = (doc: Text, regions: readonly ReviewRegion[]) =>
  regions.map((region) => revertChange(doc, regionChange(doc, region)));

export const reviewLines = (state: EditorState) =>
  reviewOf(state).regions.map(({ id, from, pastEnd }) => ({
    id,
    line: pastEnd ? state.doc.lines : state.doc.lineAt(from).number - 1,
  }));

export const ownSaveEffect = (state: EditorState) => {
  const { regions, mode, by } = reviewOf(state);

  if (!regions.length || mode === 'compare') return setReview.of({ changes: [] });

  const baseline = state.changes(revertedChanges(state.doc, regions)).apply(state.doc);
  const changes = reviewChanges(linesOf(baseline), linesOf(state.doc));

  return setReview.of({ baseline: changes.length ? baseline : undefined, by, changes });
};

export const baselineOf = (state: EditorState, saved: Text) => reviewOf(state).baseline ?? saved;

export const linesOf = (doc: Text) => doc.toString().split('\n');

export type ReviewStatus = {
  mode: ReviewMode;
  by?: string;
  regions: readonly Pick<ReviewRegion, 'id' | 'kind' | 'old'>[];
  key: string;
};

export const reviewStatus = (state: EditorState): ReviewStatus | undefined => {
  const { mode, by, regions } = reviewOf(state);

  if (!regions.length) return undefined;

  const shape = regions.map(({ id, kind, old }) => `${id}:${kind}:${old.length}`).join();

  return { mode, by, regions, key: `${mode}/${by ?? ''}/${shape}` };
};
