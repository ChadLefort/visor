type Place = { line: number; character: number };

export type Range = { start: Place; end: Place };

type Docs = string | { kind: 'markdown' | 'plaintext'; value: string };

export type CompletionItem = {
  label: string;
  kind?: number;
  detail?: string;
  labelDetails?: { description?: string };
  documentation?: Docs;
  filterText?: string;
  sortText?: string;
  insertText?: string;
  insertTextFormat?: 1 | 2;
  textEditText?: string;
  textEdit?: { newText: string; range?: Range; insert?: Range };
  additionalTextEdits?: { range: Range; newText: string }[];
  data?: { autoImport?: unknown };
};

export const describeItem = ({ detail, documentation, data }: CompletionItem) => {
  const docs = typeof documentation === 'string' ? documentation : documentation?.value;
  // An auto-import's detail is a sentence, not a signature.
  const heading = detail && !data?.autoImport ? `\`\`\`\n${detail}\n\`\`\`` : detail;

  return [heading, docs].filter(Boolean).join('\n\n');
};
