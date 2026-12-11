import type { ChangeSpec, Text } from '@codemirror/state';

import { findChanges, revertChange } from '../git/changes';

export const lineChanges = (before: Text, after: Text): ChangeSpec[] =>
  findChanges(after.toJSON(), before.toJSON()).map((change) => revertChange(before, change));
