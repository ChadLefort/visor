// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- Only the editors use this, and they already load CodeMirror.
import { EditorState } from '@codemirror/state';
import type { AnnotationType } from '@codemirror/state';

/**
 * Typing can't grow the text past its limit, but text already over it can still be cut down. A
 * value set from props always lands.
 */
export const lengthLimit = (maxLength: () => number, fromProps: AnnotationType<boolean>) =>
  EditorState.transactionFilter.of((transaction) =>
    transaction.newDoc.length > maxLength() &&
    transaction.newDoc.length > transaction.startState.doc.length &&
    !transaction.annotation(fromProps)
      ? []
      : transaction,
  );
