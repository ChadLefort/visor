// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- Only the editors use this, and they already load CodeMirror.
import { EditorState } from '@codemirror/state';
import type { AnnotationType } from '@codemirror/state';

export const lengthLimit = (maxLength: () => number, fromProps: AnnotationType<boolean>) =>
  EditorState.transactionFilter.of((transaction) =>
    transaction.newDoc.length > maxLength() &&
    transaction.newDoc.length > transaction.startState.doc.length &&
    !transaction.annotation(fromProps)
      ? []
      : transaction,
  );
